import {
  CleanupQueueStatus,
  CleanupScopeType,
  LoginResponseDto,
  getAdminConfig,
  getAssetInfo,
  getCleanupDeck,
  getCleanupQueue,
  getCleanupScopes,
  updateAdminConfig,
  updateBulkAssetMetadata,
} from '@immich/sdk';
import { app, asBearerAuth, utils } from 'src/utils.js';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

const at = (iso: string) => ({ fileCreatedAt: iso, fileModifiedAt: iso });

const waitFor = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 50; i++) {
    if (await check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Timed out');
};

describe('/cleanup', () => {
  let admin: LoginResponseDto;
  let user: LoginResponseDto;
  let ids: { burst: string[]; old: string; recent: string; other: string };

  const headers = () => asBearerAuth(admin.accessToken);

  const setDryRun = async (dryRun: boolean) => {
    const config = await getAdminConfig({ headers: headers() });
    await updateAdminConfig(
      { adminConfigDto: { ...config, cleanup: { ...config.cleanup, dryRun } } },
      { headers: headers() },
    );
  };

  const isTrashed = async (id: string) => {
    const asset = await getAssetInfo({ id }, { headers: headers() });
    return asset.isTrashed;
  };

  const queueItems = async () => {
    const queue = await getCleanupQueue({}, { headers: headers() });
    return queue.items;
  };

  beforeAll(async () => {
    await utils.resetDatabase();
    admin = await utils.adminSetup({ onboarding: false });
    user = await utils.userSetup(admin.accessToken, {
      email: 'cleanup@immich.cloud',
      name: 'Cleanup',
      password: 'password',
    });

    const burst = await Promise.all(
      ['10', '11', '12'].map((hour) => utils.createAsset(admin.accessToken, at(`2019-08-14T${hour}:00:00.000Z`))),
    );
    const old = await utils.createAsset(admin.accessToken, at('2012-03-01T09:00:00.000Z'));
    const recent = await utils.createAsset(admin.accessToken, at('2024-06-01T09:00:00.000Z'));
    const other = await utils.createAsset(user.accessToken, at('2019-08-14T13:00:00.000Z'));
    ids = { burst: burst.map(({ id }) => id), old: old.id, recent: recent.id, other: other.id };
    await utils.waitForQueueFinish(admin.accessToken, 'metadataExtraction');
  });

  it('requires authentication', async () => {
    const { status } = await request(app).get('/cleanup/scopes');
    expect(status).toBe(401);
  });

  it('suggests the busiest day and the oldest month', async () => {
    const scopes = await getCleanupScopes({ headers: headers() });
    expect(scopes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: CleanupScopeType.Day, value: '2019-08-14', count: 3 }),
        expect.objectContaining({ type: CleanupScopeType.Month, value: '2012-03-01', count: 1 }),
      ]),
    );
  });

  it('returns only the owner assets of a day, highest priority first, with a cursor', async () => {
    const first = await getCleanupDeck(
      { $type: CleanupScopeType.Day, value: '2019-08-14', limit: 2 },
      { headers: headers() },
    );
    expect(first.cards).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();

    const second = await getCleanupDeck(
      { $type: CleanupScopeType.Day, value: '2019-08-14', limit: 2, cursor: first.nextCursor! },
      { headers: headers() },
    );
    const seen = [...first.cards, ...second.cards].map(({ assets }) => assets[0].id);
    expect(new Set(seen)).toEqual(new Set(ids.burst));
    expect(seen).not.toContain(ids.other);
  });

  it('rejects queueing assets of another user', async () => {
    const { status } = await request(app)
      .put('/cleanup/queue')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ ids: [ids.other] });
    expect(status).toBe(400);
  });

  it('hides kept assets and brings them back on undo', async () => {
    const keep = await request(app)
      .put('/cleanup/keep')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ ids: [ids.old] });
    expect(keep.status).toBe(204);
    const scopes = await getCleanupScopes({ headers: headers() });
    expect(scopes.find(({ type }) => type === CleanupScopeType.Month)?.value).not.toBe('2012-03-01');

    await request(app)
      .delete('/cleanup/keep')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ ids: [ids.old] });
    const deck = await getCleanupDeck({ $type: CleanupScopeType.Month, value: '2012-03-01' }, { headers: headers() });
    expect(deck.cards[0].assets[0]).toMatchObject({ id: ids.old, keepCount: 0 });
  });

  it('keeps everything during a dry run', async () => {
    await request(app)
      .put('/cleanup/queue')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ ids: [ids.burst[0]] });
    const queue = await getCleanupQueue({}, { headers: headers() });
    expect(queue).toMatchObject({ dryRun: true, items: [expect.objectContaining({ assetId: ids.burst[0] })] });
    expect(queue.nextRunAt).not.toBeNull();

    await request(app).post('/cleanup/run').set('Authorization', `Bearer ${admin.accessToken}`).expect(204);
    await new Promise((resolve) => setTimeout(resolve, 1500));

    const asset = await getAssetInfo({ id: ids.burst[0] }, { headers: headers() });
    expect(asset.isTrashed).toBe(false);
    expect(await queueItems()).toHaveLength(1);
  });

  it('trashes local assets and waits for Google results for linked ones', async () => {
    await setDryRun(false);
    await updateBulkAssetMetadata(
      {
        assetMetadataBulkUpsertDto: { items: [{ assetId: ids.burst[1], key: 'gphotos', value: { id: 'AF1Qip-e2e' } }] },
      },
      { headers: headers() },
    );
    await request(app)
      .put('/cleanup/queue')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ ids: [ids.burst[1], ids.burst[2]] });

    await request(app).post('/cleanup/run').set('Authorization', `Bearer ${admin.accessToken}`).expect(204);
    await waitFor(async () => await isTrashed(ids.burst[0]));

    const due = await getCleanupQueue({ status: CleanupQueueStatus.Due }, { headers: headers() });
    expect(due.items.map(({ assetId }) => assetId)).toEqual([ids.burst[1]]);
    expect(await isTrashed(ids.burst[2])).toBe(true);

    await request(app)
      .post('/cleanup/queue/results')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ results: [{ assetId: ids.burst[1], success: false, error: 'not found' }] })
      .expect(204);
    const failed = await getCleanupQueue({}, { headers: headers() });
    expect(failed.items).toEqual([expect.objectContaining({ assetId: ids.burst[1], attempts: 1, error: 'not found' })]);

    await request(app)
      .post('/cleanup/queue/results')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ results: [{ assetId: ids.burst[1], success: true }] })
      .expect(204);
    expect(await isTrashed(ids.burst[1])).toBe(true);
    expect(await queueItems()).toEqual([]);
  });

  it('only lets admins trigger a run', async () => {
    const { status } = await request(app).post('/cleanup/run').set('Authorization', `Bearer ${user.accessToken}`);
    expect(status).toBe(403);
  });
});
