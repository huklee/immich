import { createZodDto } from '@immich/nestjs-standard-schema/zod';
import z from 'zod';
import { AssetTypeSchema, CleanupQueueStatus, CleanupScopeType } from 'src/enum.js';
import { CleanupAssetRow, CleanupQueueRow } from 'src/repositories/cleanup.repository.js';
import { isoDatetimeToDate } from 'src/validation.js';

const CleanupScopeTypeSchema = z.enum(CleanupScopeType).describe('Cleanup scope type').meta({ id: 'CleanupScopeType' });
const CleanupQueueStatusSchema = z
  .enum(CleanupQueueStatus)
  .describe('Cleanup queue status')
  .meta({ id: 'CleanupQueueStatus' });
const double = (description: string) => z.number().describe(description).meta({ format: 'double' });

export class CleanupScopeResponseDto extends createZodDto(
  z
    .object({
      type: CleanupScopeTypeSchema,
      value: z.string().nullable().describe('Day or month start (YYYY-MM-DD) for day and month scopes'),
      count: z.int().describe('Number of assets, or duplicate groups for the duplicate scope'),
      bytes: double('Total size of the assets in bytes'),
    })
    .meta({ id: 'CleanupScopeResponseDto' }),
) {}

export class CleanupDeckQueryDto extends createZodDto(
  z
    .object({
      type: CleanupScopeTypeSchema,
      value: z.iso.date().optional().describe('Day or month (YYYY-MM-DD), required for day and month scopes'),
      cursor: z.string().optional().describe('Cursor returned by the previous page'),
      limit: z.coerce.number().int().min(1).max(100).default(20).describe('Number of cards to return'),
    })
    .refine(({ type, value }) => value || (type !== CleanupScopeType.Day && type !== CleanupScopeType.Month), {
      message: 'value is required for day and month scopes',
      path: ['value'],
    })
    .meta({ id: 'CleanupDeckQueryDto' }),
) {}

const CleanupAssetSchema = z
  .object({
    id: z.uuidv4().describe('Asset ID'),
    type: AssetTypeSchema,
    localDateTime: isoDatetimeToDate.describe('Local capture time'),
    originalFileName: z.string().describe('Original file name'),
    duplicateId: z.uuidv4().nullable().describe('Duplicate group ID'),
    duration: z.string().nullable().describe('Video duration'),
    fileSize: double('File size in bytes'),
    keepCount: z.int().describe('How many times the asset was kept'),
    dayCount: z.int().describe('Number of candidate assets captured on the same day'),
    age: double('Age factor (0-1)'),
    burst: double('Same-day volume factor (0-1)'),
    size: double('File size factor (0-1)'),
    duplicate: double('1 when a better copy of this asset exists'),
    score: double('Cleanup priority'),
  })
  .meta({ id: 'CleanupAssetDto' });

const CleanupCardSchema = z
  .object({
    duplicateId: z.uuidv4().nullable().describe('Duplicate group ID for group cards'),
    keepAssetId: z.uuidv4().nullable().describe('Suggested asset to keep in a group card'),
    assets: z.array(CleanupAssetSchema).describe('Assets on the card, best first'),
  })
  .meta({ id: 'CleanupCardDto' });

export class CleanupDeckResponseDto extends createZodDto(
  z
    .object({
      cards: z.array(CleanupCardSchema).describe('Cards ordered by cleanup priority'),
      nextCursor: z.string().nullable().describe('Cursor for the next page, null when the scope is exhausted'),
    })
    .meta({ id: 'CleanupDeckResponseDto' }),
) {}

export class CleanupQueueQueryDto extends createZodDto(
  z.object({ status: CleanupQueueStatusSchema.optional() }).meta({ id: 'CleanupQueueQueryDto' }),
) {}

const CleanupQueueItemSchema = z
  .object({
    assetId: z.uuidv4().describe('Asset ID'),
    queuedAt: isoDatetimeToDate.describe('When the asset was queued'),
    status: CleanupQueueStatusSchema,
    attempts: z.int().describe('Failed delete attempts'),
    error: z.string().nullable().describe('Last error'),
    originalFileName: z.string().describe('Original file name'),
    localDateTime: isoDatetimeToDate.describe('Local capture time'),
    type: AssetTypeSchema,
    fileSize: double('File size in bytes'),
  })
  .meta({ id: 'CleanupQueueItemDto' });

export class CleanupQueueResponseDto extends createZodDto(
  z
    .object({
      items: z.array(CleanupQueueItemSchema).describe('Queued assets, oldest first'),
      nextRunAt: isoDatetimeToDate.nullable().describe('Next scheduled run, null when disabled'),
      dryRun: z.boolean().describe('Runs only log what they would delete'),
    })
    .meta({ id: 'CleanupQueueResponseDto' }),
) {}

export const mapCleanupAsset = (row: CleanupAssetRow) => ({ ...row, localDateTime: new Date(row.localDateTime) });

export const mapCleanupQueueItem = (row: CleanupQueueRow) => ({
  ...row,
  queuedAt: new Date(row.queuedAt),
  localDateTime: new Date(row.localDateTime),
});

export class CleanupRunDto extends createZodDto(
  z
    .object({
      ids: z
        .array(z.uuidv4())
        .min(1)
        .optional()
        .describe('Queued asset IDs to delete now. Omit to run the whole queue'),
    })
    .meta({ id: 'CleanupRunDto' }),
) {}

export class CleanupQueueResultsDto extends createZodDto(
  z
    .object({
      results: z
        .array(
          z
            .object({
              assetId: z.uuidv4().describe('Asset ID'),
              success: z.boolean().describe('Whether the asset was deleted in Google Photos'),
              error: z.string().max(1000).optional().describe('Why the delete failed'),
            })
            .meta({ id: 'CleanupQueueResultItemDto' }),
        )
        .min(1)
        .max(1000)
        .describe('Results of the Google Photos deletes'),
    })
    .meta({ id: 'CleanupQueueResultsDto' }),
) {}
