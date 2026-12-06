import { Column, CreateDateColumn, ForeignKeyColumn, Table, Timestamp, type Generated } from '@immich/sql-tools';
import { CleanupQueueStatus } from 'src/enum.js';
import { AssetTable } from 'src/schema/tables/asset.table.js';

@Table('cleanup_queue')
export class CleanupQueueTable {
  @ForeignKeyColumn(() => AssetTable, { onDelete: 'CASCADE', onUpdate: 'CASCADE', primary: true })
  assetId!: string;

  @CreateDateColumn()
  queuedAt!: Generated<Timestamp>;

  @Column({ type: 'character varying', default: CleanupQueueStatus.Pending, index: true })
  status!: Generated<CleanupQueueStatus>;

  @Column({ type: 'integer', default: 0 })
  attempts!: Generated<number>;

  @Column({ type: 'character varying', nullable: true })
  error!: string | null;
}
