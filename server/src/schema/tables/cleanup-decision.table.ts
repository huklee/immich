import { Column, ForeignKeyColumn, Table, Timestamp, UpdateDateColumn, type Generated } from '@immich/sql-tools';
import { AssetTable } from 'src/schema/tables/asset.table.js';

@Table('cleanup_decision')
export class CleanupDecisionTable {
  @ForeignKeyColumn(() => AssetTable, { onDelete: 'CASCADE', onUpdate: 'CASCADE', primary: true })
  assetId!: string;

  @Column({ type: 'integer', default: 0 })
  keepCount!: Generated<number>;

  @Column({ type: 'timestamp with time zone', nullable: true })
  hiddenUntil!: Timestamp | null;

  @UpdateDateColumn()
  updatedAt!: Generated<Timestamp>;
}
