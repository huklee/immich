import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await sql`CREATE TABLE "cleanup_decision" (
  "assetId" uuid NOT NULL,
  "keepCount" integer NOT NULL DEFAULT 0,
  "hiddenUntil" timestamp with time zone,
  "updatedAt" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "cleanup_decision_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset" ("id") ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT "cleanup_decision_pkey" PRIMARY KEY ("assetId")
);`.execute(db);
  await sql`CREATE TABLE "cleanup_queue" (
  "assetId" uuid NOT NULL,
  "queuedAt" timestamp with time zone NOT NULL DEFAULT now(),
  "status" character varying NOT NULL DEFAULT 'pending',
  "attempts" integer NOT NULL DEFAULT 0,
  "error" character varying,
  CONSTRAINT "cleanup_queue_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "asset" ("id") ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT "cleanup_queue_pkey" PRIMARY KEY ("assetId")
);`.execute(db);
  await sql`CREATE INDEX "cleanup_queue_status_idx" ON "cleanup_queue" ("status");`.execute(db);
}

export async function down(db: Kysely<any>): Promise<void> {
  await sql`DROP TABLE "cleanup_decision";`.execute(db);
  await sql`DROP TABLE "cleanup_queue";`.execute(db);
}
