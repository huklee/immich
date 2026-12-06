import { BadRequestException, Injectable } from '@nestjs/common';
import { CronTime } from 'cron';
import { BulkIdsDto } from 'src/dtos/asset-ids.response.dto.js';
import { AuthDto } from 'src/dtos/auth.dto.js';
import {
  CleanupDeckQueryDto,
  CleanupDeckResponseDto,
  CleanupQueueQueryDto,
  CleanupQueueResponseDto,
  CleanupScopeResponseDto,
  mapCleanupAsset,
  mapCleanupQueueItem,
} from 'src/dtos/cleanup.dto.js';
import { CleanupScopeType, Permission } from 'src/enum.js';
import { CleanupCursor, CleanupOptions } from 'src/repositories/cleanup.repository.js';
import { BaseService } from 'src/services/base.service.js';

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
