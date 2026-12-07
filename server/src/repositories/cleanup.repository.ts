import { Injectable } from '@nestjs/common';
import { Kysely, sql } from 'kysely';
import { InjectKysely } from 'nestjs-kysely';
import { DummyValue, GenerateSql } from 'src/decorators.js';
import { AssetStatus, AssetType, AssetVisibility, CleanupQueueStatus, CleanupScopeType } from 'src/enum.js';
import { DB } from 'src/schema/index.js';

export const KEEP_DECAY = 0.3;
export const KEEP_HIDE_DAYS = 90;
export const MAX_DELETE_ATTEMPTS = 3;
export const GOOGLE_METADATA_KEY = 'gphotos';

export type CleanupWeights = { age: number; burst: number; size: number; duplicate: number };

export type CleanupOptions = { userId: string; weights: CleanupWeights; excludeAlbums: boolean };

export type CleanupScopeFilter = { type: CleanupScopeType; value?: string; assetIds?: string[] };

export type CleanupCursor = { score: number; id: string };

export type CleanupAssetRow = {
  id: string;
  type: AssetType;
  localDateTime: Date;
  originalFileName: string;
  duplicateId: string | null;
  duration: string | null;
  fileSize: number;
  keepCount: number;
  dayCount: number;
  age: number;
  burst: number;
  size: number;
  duplicate: number;
  score: number;
};

export type CleanupGroupRow = { duplicateId: string; score: number; assetIds: string[] };

export type CleanupScopeRow = { type: CleanupScopeType; value: string | null; count: number; bytes: number };

export type CleanupQueueRow = {
  assetId: string;
  queuedAt: Date;
  status: CleanupQueueStatus;
  attempts: number;
  error: string | null;
  originalFileName: string;
  localDateTime: Date;
  type: AssetType;
  fileSize: number;
};

const candidates = ({ userId, excludeAlbums }: CleanupOptions) => sql`
  select
    a."id", a."type", a."localDateTime", a."originalFileName", a."duplicateId", a."duration",
    coalesce(e."fileSizeInByte", 0)::float8 as "fileSize",
    coalesce(d."keepCount", 0)::int as "keepCount"
  from "asset" a
  left join "asset_exif" e on e."assetId" = a."id"
  left join "cleanup_decision" d on d."assetId" = a."id"
  where a."ownerId" = ${userId}
    and a."deletedAt" is null
    and a."status" = ${sql.lit(AssetStatus.Active)}
    and a."visibility" in (${sql.lit(AssetVisibility.Timeline)}, ${sql.lit(AssetVisibility.Archive)})
    and a."isFavorite" = false
    and (d."hiddenUntil" is null or d."hiddenUntil" < now())
    and not exists (select 1 from "cleanup_queue" q where q."assetId" = a."id")
    and (${!excludeAlbums} or not exists (select 1 from "album_asset" aa where aa."assetId" = a."id"))
`;

const scored = (options: CleanupOptions) => {
  const { age, burst, size, duplicate } = options.weights;
  return sql`
    with "c" as (${candidates(options)}),
    "days" as (
      select ("localDateTime")::date as "day", count(*)::int as "dayCount",
        percent_rank() over (order by count(*))::float8 as "burst"
      from "c"
      group by 1
    ),
    "d" as (
      select "c".*, "days"."dayCount", "days"."burst"
      from "c"
      inner join "days" on "days"."day" = ("c"."localDateTime")::date
    ),
    "f" as (
      select "d".*,
        coalesce(
          extract(epoch from max("localDateTime") over () - "localDateTime")
            / nullif(extract(epoch from max("localDateTime") over () - min("localDateTime") over ()), 0),
          0
        )::float8 as "age",
        percent_rank() over (order by "fileSize")::float8 as "size",
        (case when "duplicateId" is not null and exists (
          select 1 from "asset" o
          left join "asset_exif" oe on oe."assetId" = o."id"
          where o."duplicateId" = "d"."duplicateId" and o."id" <> "d"."id" and o."deletedAt" is null
            and (coalesce(oe."fileSizeInByte", 0) > "d"."fileSize"
              or (coalesce(oe."fileSizeInByte", 0) = "d"."fileSize" and o."id" < "d"."id"))
        ) then 1 else 0 end)::float8 as "duplicate"
      from "d"
    )
    select "f".*,
      ((${age}::float8 * "age" + ${burst}::float8 * "burst" + ${size}::float8 * "size" + ${duplicate}::float8 * "duplicate")
        * power(${KEEP_DECAY}::float8, "keepCount"))::float8 as "score"
    from "f"
  `;
};

const scopeWhere = ({ type, value, assetIds }: CleanupScopeFilter) => {
  if (assetIds) {
    return sql`"id" = any(${assetIds}::uuid[])`;
  }
  switch (type) {
    case CleanupScopeType.Day: {
      return sql`("localDateTime")::date = ${value}::date`;
    }
    case CleanupScopeType.Month: {
      return sql`date_trunc('month', "localDateTime") = date_trunc('month', ${value}::date)`;
    }
    case CleanupScopeType.Video: {
      return sql`"type" = ${sql.lit(AssetType.Video)}`;
    }
    case CleanupScopeType.Duplicate: {
      return sql`"duplicateId" is not null`;
    }
  }
};

@Injectable()
export class CleanupRepository {
  constructor(@InjectKysely() private db: Kysely<DB>) {}

  @GenerateSql({
    params: [
      { userId: DummyValue.UUID, weights: { age: 1, burst: 1, size: 1, duplicate: 1 }, excludeAlbums: true },
      { type: CleanupScopeType.Day, value: '2024-01-01' },
      undefined,
      20,
    ],
  })
  async getAssets(
    options: CleanupOptions,
    scope: CleanupScopeFilter,
    cursor: CleanupCursor | undefined,
    limit: number,
  ) {
    const after = cursor ? sql`and ("score", "id") < (${cursor.score}::float8, ${cursor.id}::uuid)` : sql``;
    const { rows } = await sql<CleanupAssetRow>`
      select * from (${scored(options)}) "s"
      where ${scopeWhere(scope)} ${after}
      order by "score" desc, "id" desc
      limit ${limit}
    `.execute(this.db);
    return rows;
  }

  @GenerateSql({
    params: [
      { userId: DummyValue.UUID, weights: { age: 1, burst: 1, size: 1, duplicate: 1 }, excludeAlbums: true },
      undefined,
      20,
    ],
  })
  async getDuplicateGroups(options: CleanupOptions, cursor: CleanupCursor | undefined, limit: number) {
    const after = cursor
      ? sql`having (max("score"), "duplicateId") < (${cursor.score}::float8, ${cursor.id}::uuid)`
      : sql``;
    const { rows } = await sql<CleanupGroupRow>`
      select "duplicateId", max("score")::float8 as "score",
        array_agg("id" order by "fileSize" desc, "id") as "assetIds"
      from (${scored(options)}) "s"
      where "duplicateId" is not null
      group by "duplicateId"
      ${after}
      order by max("score") desc, "duplicateId" desc
      limit ${limit}
    `.execute(this.db);
    return rows;
  }

  @GenerateSql({
    params: [{ userId: DummyValue.UUID, weights: { age: 1, burst: 1, size: 1, duplicate: 1 }, excludeAlbums: true }],
  })
  async getScopes(options: CleanupOptions) {
    const { rows } = await sql<CleanupScopeRow>`
      with "c" as (${candidates(options)})
      (select ${CleanupScopeType.Day}::text as "type", ("localDateTime")::date::text as "value",
        count(*)::int as "count", sum("fileSize")::float8 as "bytes"
        from "c" group by 2 order by 3 desc, 2 limit 1)
      union all
      (select ${CleanupScopeType.Month}::text, to_char(date_trunc('month', "localDateTime"), 'YYYY-MM-DD'),
        count(*)::int, sum("fileSize")::float8
        from "c" group by 2 order by 2 limit 1)
      union all
      (select ${CleanupScopeType.Video}::text, null, count(*)::int, coalesce(sum("fileSize"), 0)::float8
        from "c" where "type" = ${sql.lit(AssetType.Video)} having count(*) > 0)
      union all
      (select ${CleanupScopeType.Duplicate}::text, null, count(distinct "duplicateId")::int, coalesce(sum("fileSize"), 0)::float8
        from "c" where "duplicateId" is not null having count(*) > 0)
    `.execute(this.db);
    return rows;
  }

  @GenerateSql({ params: [[DummyValue.UUID]] })
  async keep(assetIds: string[]) {
    if (assetIds.length === 0) {
      return;
    }
    await this.db
      .insertInto('cleanup_decision')
      .values(
        [...new Set(assetIds)].map((assetId) => ({
          assetId,
          keepCount: 1,
          hiddenUntil: sql<Date>`now() + make_interval(days => ${KEEP_HIDE_DAYS})`,
        })),
      )
      .onConflict((oc) =>
        oc.column('assetId').doUpdateSet({
          keepCount: sql`"cleanup_decision"."keepCount" + 1`,
          hiddenUntil: sql<Date>`now() + make_interval(days => ${KEEP_HIDE_DAYS})`,
        }),
      )
      .execute();
  }

  @GenerateSql({ params: [[DummyValue.UUID]] })
  async unkeep(assetIds: string[]) {
    if (assetIds.length === 0) {
      return;
    }
    await this.db
      .updateTable('cleanup_decision')
      .set({ keepCount: sql`greatest("keepCount" - 1, 0)`, hiddenUntil: null })
      .where('assetId', 'in', assetIds)
      .execute();
  }

  @GenerateSql({ params: [[DummyValue.UUID]] })
  async enqueue(assetIds: string[]) {
    if (assetIds.length === 0) {
      return;
    }
    await this.db
      .insertInto('cleanup_queue')
      .values([...new Set(assetIds)].map((assetId) => ({ assetId })))
      .onConflict((oc) => oc.column('assetId').doNothing())
      .execute();
  }

  @GenerateSql({ params: [[DummyValue.UUID]] })
  async dequeue(assetIds: string[]) {
    if (assetIds.length === 0) {
      return;
    }
    await this.db.deleteFrom('cleanup_queue').where('assetId', 'in', assetIds).execute();
  }

  @GenerateSql({ params: [DummyValue.UUID] })
  getQueue(userId: string, status?: CleanupQueueStatus) {
    return this.db
      .selectFrom('cleanup_queue')
      .innerJoin('asset', 'asset.id', 'cleanup_queue.assetId')
      .leftJoin('asset_exif', 'asset_exif.assetId', 'asset.id')
      .select([
        'cleanup_queue.assetId',
        'cleanup_queue.queuedAt',
        'cleanup_queue.status',
        'cleanup_queue.attempts',
        'cleanup_queue.error',
        'asset.originalFileName',
        'asset.localDateTime',
        'asset.type',
        sql<number>`coalesce("asset_exif"."fileSizeInByte", 0)::float8`.as('fileSize'),
      ])
      .where('asset.ownerId', '=', userId)
      .$if(!!status, (qb) => qb.where('cleanup_queue.status', '=', status!))
      .orderBy('cleanup_queue.queuedAt')
      .execute() as Promise<CleanupQueueRow[]>;
  }

  @GenerateSql({ params: [300], name: 'all' }, { params: [300, [DummyValue.UUID]], name: 'selected' })
  getRunBatch(limit: number, assetIds?: string[]) {
    return this.db
      .selectFrom('cleanup_queue')
      .innerJoin('asset', 'asset.id', 'cleanup_queue.assetId')
      .select(['cleanup_queue.assetId', 'asset.ownerId'])
      .select((eb) =>
        eb
          .exists(
            eb
              .selectFrom('asset_metadata')
              .whereRef('asset_metadata.assetId', '=', 'asset.id')
              .where('asset_metadata.key', '=', GOOGLE_METADATA_KEY),
          )
          .as('google'),
      )
      .where('cleanup_queue.status', '=', CleanupQueueStatus.Pending)
      .where('asset.deletedAt', 'is', null)
      .$if(!!assetIds, (qb) => qb.where('cleanup_queue.assetId', 'in', assetIds!))
      .orderBy('cleanup_queue.queuedAt')
      .limit(limit)
      .execute();
  }

  @GenerateSql({ params: [[DummyValue.UUID], CleanupQueueStatus.Due] })
  async setStatus(assetIds: string[], status: CleanupQueueStatus) {
    if (assetIds.length === 0) {
      return;
    }
    await this.db.updateTable('cleanup_queue').set({ status, error: null }).where('assetId', 'in', assetIds).execute();
  }

  @GenerateSql({ params: [DummyValue.UUID, DummyValue.STRING] })
  async recordFailure(assetId: string, error: string) {
    await this.db
      .updateTable('cleanup_queue')
      .set((eb) => ({
        attempts: eb('attempts', '+', 1),
        error,
        status: sql<CleanupQueueStatus>`case when "attempts" + 1 >= ${MAX_DELETE_ATTEMPTS} then ${CleanupQueueStatus.Failed} else ${CleanupQueueStatus.Due} end`,
      }))
      .where('assetId', '=', assetId)
      .execute();
  }
}
