import { getCleanupQueueQuery } from '#lib/queries/cleanup.query.ts';
import { CleanupQueueStatus } from '@immich/sdk';
import { describe, expect, it } from 'vitest';

const interval = (statuses: CleanupQueueStatus[] | undefined) => {
  const { refetchInterval } = getCleanupQueueQuery();
  const data = statuses && { items: statuses.map((status) => ({ status })), nextRunAt: null, dryRun: false };
  return (refetchInterval as (query: unknown) => number | false)({ state: { data } });
};

describe('getCleanupQueueQuery', () => {
  it('polls only while items wait for Google Photos', () => {
    expect(interval([CleanupQueueStatus.Pending, CleanupQueueStatus.Due])).toBe(5000);
    expect(interval([CleanupQueueStatus.Pending, CleanupQueueStatus.Failed])).toBe(false);
    expect(interval([])).toBe(false);
    expect(interval(undefined)).toBe(false);
  });
});
