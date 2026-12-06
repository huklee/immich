import { Kysely } from 'kysely';
import { AssetType, AssetVisibility, CleanupQueueStatus, CleanupScopeType } from 'src/enum.js';
import { CleanupOptions, CleanupRepository, GOOGLE_METADATA_KEY } from 'src/repositories/cleanup.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { DB } from 'src/schema/index.js';
import { BaseService } from 'src/services/base.service.js';
import { newMediumService } from 'test/medium.factory.js';
import { getKyselyDB } from 'test/utils.js';

let defaultDatabase: Kysely<DB>;

const weights = { age: 0.35, burst: 0.25, size: 0.2, duplicate: 0.2 };

const setup = async () => {
  const { ctx } = newMediumService(BaseService, {
    database: defaultDatabase,
    real: [],
    mock: [LoggingRepository],
  });
  const { user } = await ctx.newUser();
  const options: CleanupOptions = { userId: user.id, weights, excludeAlbums: true };
  const newAsset = async (localDateTime: string, fileSizeInByte = 1000, extra: Record<string, unknown> = {}) => {
    const { asset } = await ctx.newAsset({
      ownerId: user.id,
      localDateTime: new Date(localDateTime),
      fileCreatedAt: new Date(localDateTime),
      ...extra,
    });
    await ctx.newExif({ assetId: asset.id, fileSizeInByte });
    return asset;
  };
  return { ctx, sut: ctx.get(CleanupRepository), user, options, newAsset };
};

const ids = (rows: { id: string }[]) => rows.map(({ id }) => id).toSorted();

beforeAll(async () => {
  defaultDatabase = await getKyselyDB();
});

describe(CleanupRepository.name, () => {
  describe('getAssets', () => {
    it('ranks the older, larger and burst-day asset first', async () => {
      const { sut, options, newAsset } = await setup();
      const old = await newAsset('2012-03-01T10:00:00Z', 5000);
      await newAsset('2012-03-01T11:00:00Z', 4000);
      const recent = await newAsset('2024-06-01T10:00:00Z', 100);

      const rows = await sut.getAssets(options, { type: CleanupScopeType.Video }, undefined, 10);
      expect(rows).toEqual([]);

      const all = await sut.getAssets(
        { ...options, weights: { age: 1, burst: 1, size: 1, duplicate: 1 } },
        { type: CleanupScopeType.Month, value: '2012-03-01' },
        undefined,
        10,
      );
      expect(all[0].id).toBe(old.id);
      expect(all[0]).toMatchObject({ dayCount: 2, age: 1, burst: 1, size: 1, keepCount: 0 });
      expect(ids(all)).not.toContain(recent.id);
    });

    it('excludes favorites, trashed, locked, album and queued assets', async () => {
      const { ctx, sut, user, options, newAsset } = await setup();
      const visible = await newAsset('2020-01-01T00:00:00Z');
      await newAsset('2020-01-01T01:00:00Z', 1000, { isFavorite: true });
      await newAsset('2020-01-01T02:00:00Z', 1000, { deletedAt: new Date() });
      await newAsset('2020-01-01T03:00:00Z', 1000, { visibility: AssetVisibility.Locked });
      const inAlbum = await newAsset('2020-01-01T04:00:00Z');
      await ctx.newAlbum({ ownerId: user.id }, [inAlbum.id]);
      const queued = await newAsset('2020-01-01T05:00:00Z');
      await sut.enqueue([queued.id]);

      const scope = { type: CleanupScopeType.Day, value: '2020-01-01' };
      expect(ids(await sut.getAssets(options, scope, undefined, 10))).toEqual([visible.id]);
      expect(ids(await sut.getAssets({ ...options, excludeAlbums: false }, scope, undefined, 10))).toEqual(
        [visible.id, inAlbum.id].toSorted(),
      );
    });

    it('does not return assets of other users', async () => {
      const { ctx, sut, options } = await setup();
      const { user: other } = await ctx.newUser();
      const { asset } = await ctx.newAsset({ ownerId: other.id, localDateTime: new Date('2020-01-01T00:00:00Z') });

      const rows = await sut.getAssets(options, { type: CleanupScopeType.Day, value: '2020-01-01' }, undefined, 10);
      expect(ids(rows)).not.toContain(asset.id);
    });

    it('hides kept assets, then shows them again with a decayed score', async () => {
      const { sut, options, newAsset } = await setup();
      const asset = await newAsset('2020-01-01T00:00:00Z');
      await newAsset('2019-01-01T00:00:00Z');
      const scope = { type: CleanupScopeType.Month, value: '2020-01-01' };
      const [before] = await sut.getAssets(options, scope, undefined, 10);

      await sut.keep([asset.id]);
      expect(await sut.getAssets(options, scope, undefined, 10)).toEqual([]);

      await defaultDatabase
        .updateTable('cleanup_decision')
        .set({ hiddenUntil: new Date(Date.now() - 1000) })
        .where('assetId', '=', asset.id)
        .execute();
      const [after] = await sut.getAssets(options, scope, undefined, 10);
      expect(after.keepCount).toBe(1);
      expect(after.score).toBeCloseTo(before.score * 0.3);

      await sut.keep([asset.id]);
      const decision = await defaultDatabase
        .selectFrom('cleanup_decision')
        .selectAll()
        .where('assetId', '=', asset.id)
        .executeTakeFirstOrThrow();
      expect(decision.keepCount).toBe(2);

      await sut.unkeep([asset.id]);
      const [undone] = await sut.getAssets(options, scope, undefined, 10);
      expect(undone.keepCount).toBe(1);
    });

    it('pages with a score cursor', async () => {
      const { sut, options, newAsset } = await setup();
      for (let i = 0; i < 5; i++) {
        await newAsset(`2021-05-0${i + 1}T00:00:00Z`, 1000 * (i + 1));
      }
      const scope = { type: CleanupScopeType.Month, value: '2021-05-01' };
      const first = await sut.getAssets(options, scope, undefined, 2);
      const last = first.at(-1)!;
      const second = await sut.getAssets(options, scope, { score: last.score, id: last.id }, 10);

      expect(first).toHaveLength(2);
      expect(second).toHaveLength(3);
      expect(ids([...first, ...second])).toHaveLength(5);
      expect(new Set(ids([...first, ...second])).size).toBe(5);
    });
  });

  describe('getDuplicateGroups', () => {
    it('flags every member except the largest and returns the group largest first', async () => {
      const { sut, options, newAsset } = await setup();
      const duplicateId = crypto.randomUUID();
      const best = await newAsset('2022-01-01T00:00:00Z', 9000, { duplicateId });
      const worse = await newAsset('2022-01-01T00:01:00Z', 1000, { duplicateId });

      const [group] = await sut.getDuplicateGroups(options, undefined, 10);
      expect(group).toMatchObject({ duplicateId, assetIds: [best.id, worse.id] });

      const rows = await sut.getAssets(options, { type: CleanupScopeType.Duplicate }, undefined, 10);
      expect(rows.find(({ id }) => id === best.id)?.duplicate).toBe(0);
      expect(rows.find(({ id }) => id === worse.id)?.duplicate).toBe(1);
    });
  });

  describe('getScopes', () => {
    it('returns the top candidate of each scope type', async () => {
      const { sut, options, newAsset } = await setup();
      await newAsset('2015-02-10T00:00:00Z');
      await newAsset('2023-07-04T01:00:00Z');
      await newAsset('2023-07-04T02:00:00Z');
      await newAsset('2023-07-05T02:00:00Z', 5000, { type: AssetType.Video });
      const duplicateId = crypto.randomUUID();
      await newAsset('2023-08-01T00:00:00Z', 10, { duplicateId });
      await newAsset('2023-08-01T00:00:01Z', 20, { duplicateId });

      const scopes = await sut.getScopes(options);
      expect(scopes).toEqual([
        { type: CleanupScopeType.Day, value: '2023-07-04', count: 2, bytes: 2000 },
        { type: CleanupScopeType.Month, value: '2015-02-01', count: 1, bytes: 1000 },
        { type: CleanupScopeType.Video, value: null, count: 1, bytes: 5000 },
        { type: CleanupScopeType.Duplicate, value: null, count: 1, bytes: 30 },
      ]);
    });

    it('omits empty scope types', async () => {
      const { sut, options } = await setup();
      expect(await sut.getScopes(options)).toEqual([]);
    });
  });

  describe('queue', () => {
    it('enqueues once, lists and dequeues', async () => {
      const { sut, user, newAsset } = await setup();
      const asset = await newAsset('2020-01-01T00:00:00Z', 1234);
      await sut.enqueue([asset.id, asset.id]);
      await sut.enqueue([asset.id]);

      const queue = await sut.getQueue(user.id);
      expect(queue).toEqual([expect.objectContaining({ assetId: asset.id, status: 'pending', fileSize: 1234 })]);

      await sut.dequeue([asset.id]);
      expect(await sut.getQueue(user.id)).toEqual([]);
    });
  });

  describe('run batch', () => {
    it('returns pending live assets oldest first with a Google flag', async () => {
      const { ctx, sut, user, newAsset } = await setup();
      const first = await newAsset('2020-01-01T00:00:00Z');
      const second = await newAsset('2020-01-02T00:00:00Z');
      const trashed = await newAsset('2020-01-03T00:00:00Z');
      const due = await newAsset('2020-01-04T00:00:00Z');
      await ctx.newMetadata({ assetId: second.id, key: GOOGLE_METADATA_KEY, value: { id: 'g1' } });
      await sut.enqueue([first.id]);
      await sut.enqueue([second.id]);
      await sut.enqueue([trashed.id, due.id]);
      await sut.setStatus([due.id], CleanupQueueStatus.Due);
      await defaultDatabase.updateTable('asset').set({ deletedAt: new Date() }).where('id', '=', trashed.id).execute();

      const batch = await sut.getRunBatch(10);
      const mine = batch.filter(({ ownerId }) => ownerId === user.id);
      expect(mine).toEqual([
        { assetId: first.id, ownerId: user.id, google: false },
        { assetId: second.id, ownerId: user.id, google: true },
      ]);
      expect(await sut.getRunBatch(1)).toHaveLength(1);
    });

    it('counts failures and fails after three attempts', async () => {
      const { sut, user, newAsset } = await setup();
      const asset = await newAsset('2020-01-01T00:00:00Z');
      await sut.enqueue([asset.id]);
      await sut.setStatus([asset.id], CleanupQueueStatus.Due);

      await sut.recordFailure(asset.id, 'one');
      expect(await sut.getQueue(user.id)).toEqual([
        expect.objectContaining({ status: CleanupQueueStatus.Due, attempts: 1, error: 'one' }),
      ]);
      await sut.recordFailure(asset.id, 'two');
      await sut.recordFailure(asset.id, 'three');
      expect(await sut.getQueue(user.id, CleanupQueueStatus.Failed)).toEqual([
        expect.objectContaining({ assetId: asset.id, attempts: 3, error: 'three' }),
      ]);

      await sut.setStatus([asset.id], CleanupQueueStatus.Pending);
      expect(await sut.getQueue(user.id, CleanupQueueStatus.Pending)).toEqual([
        expect.objectContaining({ error: null }),
      ]);
    });
  });
});
