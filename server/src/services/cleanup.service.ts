import { BadRequestException, Injectable } from '@nestjs/common';
import { CronTime } from 'cron';
import { ASSET_VISIBILITY_DEPENDENT_PATHS } from 'src/constants.js';
import { OnEvent, OnJob } from 'src/decorators.js';
import { BulkIdsDto } from 'src/dtos/asset-ids.response.dto.js';
import { AuthDto } from 'src/dtos/auth.dto.js';
import {
  CleanupDeckQueryDto,
  CleanupDeckResponseDto,
  CleanupQueueQueryDto,
  CleanupQueueResponseDto,
  CleanupQueueResultsDto,
  CleanupRunDto,
  CleanupScopeResponseDto,
  mapCleanupAsset,
  mapCleanupQueueItem,
} from 'src/dtos/cleanup.dto.js';
import {
  AssetStatus,
  CleanupQueueStatus,
  CleanupScopeType,
  ImmichWorker,
  JobName,
  JobStatus,
  Permission,
  QueueName,
} from 'src/enum.js';
import { CleanupCursor, CleanupOptions } from 'src/repositories/cleanup.repository.js';
import type { ArgOf } from 'src/repositories/event.repository.js';
import { Resource } from 'src/resource-paths.js';
import { BaseService } from 'src/services/base.service.js';
import type { JobOf } from 'src/types.js';
import { handlePromiseError } from 'src/utils/misc.js';

const encodeCursor = ({ score, id }: CleanupCursor) => `${score}_${id}`;

const decodeCursor = (cursor?: string): CleanupCursor | undefined => {
  if (!cursor) {
    return;
  }
  const [score, id] = cursor.split('_', 2);
  if (!id || Number.isNaN(Number(score))) {
    throw new BadRequestException('Invalid cursor');
  }
  return { score: Number(score), id };
};

@Injectable()
export class CleanupService extends BaseService {
  private hasCron = false;

  @OnEvent({ name: 'ConfigInit', workers: [ImmichWorker.Microservices] })
  onConfigInit({ newConfig: { cleanup } }: ArgOf<'ConfigInit'>) {
    this.hasCron = true;
    this.cronRepository.create({
      name: 'cleanupQueue',
      expression: cleanup.cronExpression,
      onTick: () => handlePromiseError(this.jobRepository.queue({ name: JobName.CleanupQueueRun }), this.logger),
      start: cleanup.enabled,
    });
  }

  @OnEvent({ name: 'ConfigUpdate', server: true })
  onConfigUpdate({ newConfig: { cleanup } }: ArgOf<'ConfigUpdate'>) {
    if (!this.hasCron) {
      return;
    }
    this.cronRepository.update({ name: 'cleanupQueue', expression: cleanup.cronExpression, start: cleanup.enabled });
  }

  async runNow(auth: AuthDto, { ids }: CleanupRunDto = {}): Promise<void> {
    if (ids) {
      await this.requireAccess({ auth, permission: Permission.AssetDelete, ids });
    }
    await this.jobRepository.queue({ name: JobName.CleanupQueueRun, data: ids ? { ids } : undefined });
  }

  @OnJob({ name: JobName.CleanupQueueRun, queue: QueueName.BackgroundTask })
  async handleQueueRun({ ids }: JobOf<JobName.CleanupQueueRun> = {}): Promise<JobStatus> {
    const { cleanup } = await this.getConfig({ withCache: false });
    if (!cleanup.enabled) {
      return JobStatus.Skipped;
    }

    const batch = await this.cleanupRepository.getRunBatch(cleanup.runLimit, ids);
    const google = batch.filter((item) => item.google);
    const local = batch.filter((item) => !item.google);

    await this.cleanupRepository.setStatus(
      google.map(({ assetId }) => assetId),
      CleanupQueueStatus.Due,
    );

    if (cleanup.dryRun) {
      this.logger.log(
        `Cleanup dry run: would trash ${local.length} local asset(s), ${google.length} asset(s) wait for Google Photos`,
      );
      return JobStatus.Success;
    }

    await this.trash(local);
    this.logger.log(`Cleanup run: trashed ${local.length} asset(s), ${google.length} asset(s) wait for Google Photos`);
    return JobStatus.Success;
  }

  async reportResults(auth: AuthDto, { results }: CleanupQueueResultsDto): Promise<void> {
    const ids = results.map(({ assetId }) => assetId);
    await this.requireAccess({ auth, permission: Permission.AssetDelete, ids });

    const deleted = results.filter(({ success }) => success).map(({ assetId }) => assetId);
    const { cleanup } = await this.getConfig({ withCache: false });
    if (cleanup.dryRun) {
      await this.cleanupRepository.setStatus(deleted, CleanupQueueStatus.Pending);
    } else {
      await this.trash(deleted.map((assetId) => ({ assetId, ownerId: auth.user.id })));
    }

    for (const { assetId, success, error = 'Unknown error' } of results) {
      if (!success) {
        await this.cleanupRepository.recordFailure(assetId, error);
      }
    }
  }

  private async trash(items: { assetId: string; ownerId: string }[]) {
    const byOwner = Map.groupBy(items, ({ ownerId }) => ownerId);
    for (const [userId, ownerItems] of byOwner) {
      const assetIds = ownerItems.map(({ assetId }) => assetId);
      await this.assetRepository.updateAll(assetIds, { deletedAt: new Date(), status: AssetStatus.Trashed });
      await this.cleanupRepository.dequeue(assetIds);
      this.resourceRepository.send({
        userIds: [userId],
        changed: [Resource.assets(), ...ASSET_VISIBILITY_DEPENDENT_PATHS],
      });
      await this.eventRepository.emit('AssetTrashAll', { assetIds, userId });
    }
  }

  private async getOptions(auth: AuthDto): Promise<CleanupOptions> {
    const { cleanup } = await this.getConfig({ withCache: true });
    return { userId: auth.user.id, weights: cleanup.weights, excludeAlbums: cleanup.excludeAlbums };
  }

  async getScopes(auth: AuthDto): Promise<CleanupScopeResponseDto[]> {
    return this.cleanupRepository.getScopes(await this.getOptions(auth));
  }

  async getDeck(auth: AuthDto, dto: CleanupDeckQueryDto): Promise<CleanupDeckResponseDto> {
    const options = await this.getOptions(auth);
    const cursor = decodeCursor(dto.cursor);

    if (dto.type === CleanupScopeType.Duplicate) {
      const groups = await this.cleanupRepository.getDuplicateGroups(options, cursor, dto.limit);
      const assetIds = groups.flatMap((group) => group.assetIds);
      const rows =
        assetIds.length > 0
          ? await this.cleanupRepository.getAssets(options, { type: dto.type, assetIds }, undefined, assetIds.length)
          : [];
      const byId = new Map(rows.map((row) => [row.id, mapCleanupAsset(row)]));
      const cards = groups.map(({ duplicateId, assetIds }) => {
        const assets = assetIds.flatMap((id) => byId.get(id) ?? []);
        return { duplicateId, keepAssetId: assets.find((asset) => asset.duplicate === 0)?.id ?? null, assets };
      });
      const last = groups.at(-1);
      return {
        cards,
        nextCursor:
          last && groups.length === dto.limit ? encodeCursor({ score: last.score, id: last.duplicateId }) : null,
      };
    }

    const rows = await this.cleanupRepository.getAssets(
      options,
      { type: dto.type, value: dto.value },
      cursor,
      dto.limit,
    );
    const last = rows.at(-1);
    return {
      cards: rows.map((row) => ({ duplicateId: null, keepAssetId: null, assets: [mapCleanupAsset(row)] })),
      nextCursor: last && rows.length === dto.limit ? encodeCursor(last) : null,
    };
  }

  async keep(auth: AuthDto, { ids }: BulkIdsDto): Promise<void> {
    await this.requireAccess({ auth, permission: Permission.AssetUpdate, ids });
    await this.cleanupRepository.keep(ids);
  }

  async unkeep(auth: AuthDto, { ids }: BulkIdsDto): Promise<void> {
    await this.requireAccess({ auth, permission: Permission.AssetUpdate, ids });
    await this.cleanupRepository.unkeep(ids);
  }

  async enqueue(auth: AuthDto, { ids }: BulkIdsDto): Promise<void> {
    await this.requireAccess({ auth, permission: Permission.AssetDelete, ids });
    await this.cleanupRepository.enqueue(ids);
  }

  async dequeue(auth: AuthDto, { ids }: BulkIdsDto): Promise<void> {
    await this.requireAccess({ auth, permission: Permission.AssetDelete, ids });
    await this.cleanupRepository.dequeue(ids);
  }

  async getQueue(auth: AuthDto, dto: CleanupQueueQueryDto): Promise<CleanupQueueResponseDto> {
    const { cleanup } = await this.getConfig({ withCache: true });
    const rows = await this.cleanupRepository.getQueue(auth.user.id, dto.status);
    return {
      items: rows.map((row) => mapCleanupQueueItem(row)),
      nextRunAt: cleanup.enabled ? new CronTime(cleanup.cronExpression).sendAt().toJSDate() : null,
      dryRun: cleanup.dryRun,
    };
  }
}
