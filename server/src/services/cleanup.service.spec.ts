import { BadRequestException } from '@nestjs/common';
import { AssetStatus, AssetType, CleanupQueueStatus, CleanupScopeType, JobName, JobStatus } from 'src/enum.js';
import { CleanupAssetRow } from 'src/repositories/cleanup.repository.js';
import { CleanupService } from 'src/services/cleanup.service.js';
import { AuthFactory } from 'test/factories/auth.factory.js';
import { newUuid } from 'test/small.factory.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

const row = (overrides: Partial<CleanupAssetRow> = {}): CleanupAssetRow => ({
  id: newUuid(),
  type: AssetType.Image,
  localDateTime: new Date('2020-01-01T00:00:00Z'),
  originalFileName: 'a.jpg',
  duplicateId: null,
  duration: null,
  fileSize: 100,
  keepCount: 0,
  dayCount: 1,
  age: 0,
  burst: 0,
  size: 0,
  duplicate: 0,
  score: 0.5,
  ...overrides,
});

describe(CleanupService.name, () => {
  let sut: CleanupService;
  let mocks: ServiceMocks;
  const auth = AuthFactory.create();

  beforeEach(() => {
    ({ sut, mocks } = newTestService(CleanupService));
  });

  describe('getDeck', () => {
    it('returns single cards and a cursor when the page is full', async () => {
      const rows = [row({ score: 0.9 }), row({ score: 0.4 })];
      mocks.cleanup.getAssets.mockResolvedValue(rows);

      const deck = await sut.getDeck(auth, { type: CleanupScopeType.Day, value: '2020-01-01', limit: 2 });

      expect(mocks.cleanup.getAssets).toHaveBeenCalledWith(
        expect.objectContaining({ userId: auth.user.id, excludeAlbums: true }),
        { type: CleanupScopeType.Day, value: '2020-01-01' },
        undefined,
        2,
      );
      expect(deck.cards).toHaveLength(2);
      expect(deck.cards[0]).toMatchObject({ duplicateId: null, keepAssetId: null, assets: [{ id: rows[0].id }] });
      expect(deck.nextCursor).toBe(`0.4_${rows[1].id}`);
    });

    it('passes a decoded cursor and returns no cursor for the last page', async () => {
      const id = newUuid();
      mocks.cleanup.getAssets.mockResolvedValue([row()]);

      const deck = await sut.getDeck(auth, { type: CleanupScopeType.Video, cursor: `0.25_${id}`, limit: 20 });

      expect(mocks.cleanup.getAssets.mock.calls[0][2]).toEqual({ score: 0.25, id });
      expect(deck.nextCursor).toBeNull();
    });

    it('rejects a malformed cursor', async () => {
      await expect(
        sut.getDeck(auth, { type: CleanupScopeType.Video, cursor: 'garbage', limit: 20 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('builds group cards with the best copy suggested to keep', async () => {
      const duplicateId = newUuid();
      const best = row({ duplicateId, duplicate: 0, fileSize: 900 });
      const worse = row({ duplicateId, duplicate: 1, fileSize: 100 });
      mocks.cleanup.getDuplicateGroups.mockResolvedValue([{ duplicateId, score: 0.7, assetIds: [best.id, worse.id] }]);
      mocks.cleanup.getAssets.mockResolvedValue([worse, best]);

      const deck = await sut.getDeck(auth, { type: CleanupScopeType.Duplicate, limit: 20 });

      expect(mocks.cleanup.getAssets).toHaveBeenCalledWith(
        expect.anything(),
        { type: CleanupScopeType.Duplicate, assetIds: [best.id, worse.id] },
        undefined,
        2,
      );
      expect(deck.cards).toEqual([
        expect.objectContaining({
          duplicateId,
          keepAssetId: best.id,
          assets: [expect.objectContaining({ id: best.id }), expect.objectContaining({ id: worse.id })],
        }),
      ]);
      expect(deck.nextCursor).toBeNull();
    });

    it('suggests nothing to keep when the best copy is outside the cleanup', async () => {
      const duplicateId = newUuid();
      const only = row({ duplicateId, duplicate: 1 });
      mocks.cleanup.getDuplicateGroups.mockResolvedValue([{ duplicateId, score: 0.3, assetIds: [only.id] }]);
      mocks.cleanup.getAssets.mockResolvedValue([only]);

      const deck = await sut.getDeck(auth, { type: CleanupScopeType.Duplicate, limit: 20 });

      expect(deck.cards[0].keepAssetId).toBeNull();
    });

    it('skips the asset query when there are no groups', async () => {
      mocks.cleanup.getDuplicateGroups.mockResolvedValue([]);

      await expect(sut.getDeck(auth, { type: CleanupScopeType.Duplicate, limit: 20 })).resolves.toEqual({
        cards: [],
        nextCursor: null,
      });
      expect(mocks.cleanup.getAssets).not.toHaveBeenCalled();
    });
  });

  describe('keep / queue', () => {
    it('requires access before keeping', async () => {
      await expect(sut.keep(auth, { ids: [newUuid()] })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.cleanup.keep).not.toHaveBeenCalled();
    });

    it('requires access before queueing', async () => {
      await expect(sut.enqueue(auth, { ids: [newUuid()] })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.cleanup.enqueue).not.toHaveBeenCalled();
    });

    it('keeps, unkeeps, queues and dequeues owned assets', async () => {
      const ids = [newUuid()];
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set(ids));
      mocks.cleanup.keep.mockResolvedValue();
      mocks.cleanup.unkeep.mockResolvedValue();
      mocks.cleanup.enqueue.mockResolvedValue();
      mocks.cleanup.dequeue.mockResolvedValue();

      await sut.keep(auth, { ids });
      await sut.unkeep(auth, { ids });
      await sut.enqueue(auth, { ids });
      await sut.dequeue(auth, { ids });

      expect(mocks.cleanup.keep).toHaveBeenCalledWith(ids);
      expect(mocks.cleanup.unkeep).toHaveBeenCalledWith(ids);
      expect(mocks.cleanup.enqueue).toHaveBeenCalledWith(ids);
      expect(mocks.cleanup.dequeue).toHaveBeenCalledWith(ids);
    });
  });

  describe('getQueue', () => {
    it('returns the next run and dry-run flag', async () => {
      mocks.cleanup.getQueue.mockResolvedValue([]);

      const queue = await sut.getQueue(auth, {});

      expect(queue.items).toEqual([]);
      expect(queue.dryRun).toBe(true);
      expect(queue.nextRunAt).toBeInstanceOf(Date);
      expect(queue.nextRunAt!.getTime()).toBeGreaterThan(Date.now());
      expect(queue.nextRunAt!.getTime() - Date.now()).toBeLessThanOrEqual(6 * 60 * 60 * 1000);
    });

    it('returns no next run when disabled', async () => {
      mocks.cleanup.getQueue.mockResolvedValue([]);
      mocks.systemMetadata.get.mockResolvedValue({ cleanup: { enabled: false } });

      const { nextRunAt } = await sut.getQueue(auth, {});
      expect(nextRunAt).toBeNull();
    });
  });

  describe('cron', () => {
    it('registers the cleanup cron from config', () => {
      mocks.cron.create.mockReturnValue();
      sut.onConfigInit({ newConfig: { cleanup: { cronExpression: '0 */6 * * *', enabled: true } } } as never);
      expect(mocks.cron.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'cleanupQueue', expression: '0 */6 * * *', start: true }),
      );
    });

    it('ignores config changes in workers without the cron', () => {
      sut.onConfigUpdate({ newConfig: { cleanup: { cronExpression: '0 3 * * *', enabled: false } } } as never);
      expect(mocks.cron.update).not.toHaveBeenCalled();
    });

    it('updates the cron when config changes', () => {
      mocks.cron.create.mockReturnValue();
      mocks.cron.update.mockReturnValue();
      sut.onConfigInit({ newConfig: { cleanup: { cronExpression: '0 */6 * * *', enabled: true } } } as never);
      sut.onConfigUpdate({ newConfig: { cleanup: { cronExpression: '0 3 * * *', enabled: false } } } as never);
      expect(mocks.cron.update).toHaveBeenCalledWith({ name: 'cleanupQueue', expression: '0 3 * * *', start: false });
    });

    it('queues a run on demand', async () => {
      await sut.runNow(AuthFactory.create());
      expect(mocks.job.queue).toHaveBeenCalledWith({ name: JobName.CleanupQueueRun });
    });

    it('queues a run of selected assets after an access check', async () => {
      const auth = AuthFactory.create();
      const id = newUuid();
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([id]));

      await sut.runNow(auth, { ids: [id] });

      expect(mocks.access.asset.checkOwnerAccess).toHaveBeenCalledWith(auth.user.id, new Set([id]), undefined);
      expect(mocks.job.queue).toHaveBeenCalledWith({ name: JobName.CleanupQueueRun, data: { ids: [id] } });
    });

    it('refuses to run assets the user cannot delete', async () => {
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set());
      await expect(sut.runNow(AuthFactory.create(), { ids: [newUuid()] })).rejects.toThrow();
      expect(mocks.job.queue).not.toHaveBeenCalled();
    });
  });

  describe('handleQueueRun', () => {
    const local = { assetId: newUuid(), ownerId: newUuid(), google: false };
    const google = { assetId: newUuid(), ownerId: newUuid(), google: true };

    beforeEach(() => {
      mocks.cleanup.getRunBatch.mockResolvedValue([local, google]);
      mocks.cleanup.setStatus.mockResolvedValue();
      mocks.cleanup.dequeue.mockResolvedValue();
      mocks.asset.updateAll.mockResolvedValue();
    });

    it('runs only the selected assets', async () => {
      await expect(sut.handleQueueRun({ ids: [google.assetId] })).resolves.toBe(JobStatus.Success);
      expect(mocks.cleanup.getRunBatch).toHaveBeenCalledWith(300, [google.assetId]);
    });

    it('skips when disabled', async () => {
      mocks.systemMetadata.get.mockResolvedValue({ cleanup: { enabled: false } });
      await expect(sut.handleQueueRun()).resolves.toBe(JobStatus.Skipped);
      expect(mocks.cleanup.getRunBatch).not.toHaveBeenCalled();
    });

    it('only marks Google assets due during a dry run', async () => {
      await expect(sut.handleQueueRun()).resolves.toBe(JobStatus.Success);
      expect(mocks.cleanup.getRunBatch).toHaveBeenCalledWith(300, undefined);
      expect(mocks.cleanup.setStatus).toHaveBeenCalledWith([google.assetId], CleanupQueueStatus.Due);
      expect(mocks.asset.updateAll).not.toHaveBeenCalled();
      expect(mocks.cleanup.dequeue).not.toHaveBeenCalled();
    });

    it('trashes local assets and leaves Google assets to the sidecar', async () => {
      mocks.systemMetadata.get.mockResolvedValue({ cleanup: { dryRun: false, runLimit: 10 } });

      await expect(sut.handleQueueRun()).resolves.toBe(JobStatus.Success);

      expect(mocks.cleanup.getRunBatch).toHaveBeenCalledWith(10, undefined);
      expect(mocks.cleanup.setStatus).toHaveBeenCalledWith([google.assetId], CleanupQueueStatus.Due);
      expect(mocks.asset.updateAll).toHaveBeenCalledWith([local.assetId], {
        deletedAt: expect.any(Date),
        status: AssetStatus.Trashed,
      });
      expect(mocks.cleanup.dequeue).toHaveBeenCalledWith([local.assetId]);
      expect(mocks.event.emit).toHaveBeenCalledWith('AssetTrashAll', {
        assetIds: [local.assetId],
        userId: local.ownerId,
      });
    });
  });

  describe('reportResults', () => {
    const ok = newUuid();
    const bad = newUuid();

    beforeEach(() => {
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([ok, bad]));
      mocks.cleanup.setStatus.mockResolvedValue();
      mocks.cleanup.dequeue.mockResolvedValue();
      mocks.cleanup.recordFailure.mockResolvedValue();
      mocks.asset.updateAll.mockResolvedValue();
    });

    const results = [
      { assetId: ok, success: true },
      { assetId: bad, success: false, error: 'not found' },
    ];

    it('requires delete access', async () => {
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set());
      await expect(sut.reportResults(auth, { results })).rejects.toBeInstanceOf(BadRequestException);
      expect(mocks.asset.updateAll).not.toHaveBeenCalled();
    });

    it('returns successes to pending during a dry run', async () => {
      await sut.reportResults(auth, { results });
      expect(mocks.cleanup.setStatus).toHaveBeenCalledWith([ok], CleanupQueueStatus.Pending);
      expect(mocks.asset.updateAll).not.toHaveBeenCalled();
      expect(mocks.cleanup.recordFailure).toHaveBeenCalledWith(bad, 'not found');
    });

    it('trashes deleted assets and records failures', async () => {
      mocks.systemMetadata.get.mockResolvedValue({ cleanup: { dryRun: false } });

      await sut.reportResults(auth, { results });

      expect(mocks.asset.updateAll).toHaveBeenCalledWith([ok], {
        deletedAt: expect.any(Date),
        status: AssetStatus.Trashed,
      });
      expect(mocks.cleanup.dequeue).toHaveBeenCalledWith([ok]);
      expect(mocks.cleanup.recordFailure).toHaveBeenCalledWith(bad, 'not found');
      expect(mocks.cleanup.recordFailure).toHaveBeenCalledTimes(1);
    });
  });
});
