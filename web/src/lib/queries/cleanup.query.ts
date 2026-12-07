import { asMutation, queryClient } from '#lib/queries/client.ts';
import { QueryKeys } from '#lib/queries/query-keys.ts';
import {
  CleanupQueueStatus,
  dequeueCleanupAssets,
  enqueueCleanupAssets,
  getCleanupQueue,
  getCleanupScopes,
  keepCleanupAssets,
  runCleanup,
  unkeepCleanupAssets,
} from '@immich/sdk';
import { queryOptions } from '@tanstack/svelte-query';

export const getCleanupScopesQuery = () =>
  queryOptions({
    queryKey: QueryKeys.cleanupScopes(),
    queryFn: ({ signal }) => getCleanupScopes({ signal }),
  });

export const getCleanupQueueQuery = () =>
  queryOptions({
    queryKey: QueryKeys.cleanupQueue(),
    queryFn: ({ signal }) => getCleanupQueue({}, { signal }),
    // Poll while the sidecar works through due items so progress shows live.
    refetchInterval: ({ state }) =>
      state.data?.items.some(({ status }) => status === CleanupQueueStatus.Due) ? 5000 : false,
  });

const invalidateCleanup = () => queryClient.invalidateQueries({ queryKey: QueryKeys.cleanup() });

export const keepCleanupMutation = () =>
  asMutation(keepCleanupAssets, { onSuccess: invalidateCleanup, meta: { error: { toast: 'errors.unable_to_keep' } } });

export const unkeepCleanupMutation = () =>
  asMutation(unkeepCleanupAssets, {
    onSuccess: invalidateCleanup,
    meta: { error: { toast: 'errors.unable_to_undo' } },
  });

export const enqueueCleanupMutation = () =>
  asMutation(enqueueCleanupAssets, {
    onSuccess: invalidateCleanup,
    meta: { error: { toast: 'errors.unable_to_queue_for_deletion' } },
  });

export const runCleanupMutation = () =>
  asMutation(runCleanup, {
    onSuccess: invalidateCleanup,
    meta: { success: { toast: 'cleanup_delete_now_started' }, error: { toast: 'errors.unable_to_run_cleanup' } },
  });

export const dequeueCleanupMutation = () =>
  asMutation(dequeueCleanupAssets, {
    onSuccess: invalidateCleanup,
    meta: { error: { toast: 'errors.unable_to_remove_from_cleanup_queue' } },
  });
