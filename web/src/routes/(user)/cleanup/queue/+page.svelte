<script lang="ts">
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import { dequeueCleanupMutation, getCleanupQueueQuery, runCleanupMutation } from '#lib/queries/cleanup.query.ts';
  import { createPreloadedQuery, executeMutation } from '#lib/queries/client.ts';
  import { Route } from '#lib/route.ts';
  import { getAssetMediaUrl } from '#lib/utils.ts';
  import { getByteUnitString } from '#lib/utils/byte-units.ts';
  import { AssetMediaSize, CleanupQueueStatus } from '@immich/sdk';
  import { Alert, Button, IconButton, Text } from '@immich/ui';
  import { mdiArrowLeft, mdiClose, mdiDeleteForeverOutline } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { locale, t } from 'svelte-i18n';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  const query = createPreloadedQuery(getCleanupQueueQuery);
  const items = $derived(query.data.items);
  const totalBytes = $derived(items.reduce((sum, item) => sum + item.fileSize, 0));
  const dueCount = $derived(items.filter(({ status }) => status === CleanupQueueStatus.Due).length);

  const statusLabel: Record<CleanupQueueStatus, string> = $derived({
    [CleanupQueueStatus.Pending]: $t('cleanup_queue_status_pending'),
    [CleanupQueueStatus.Due]: $t('cleanup_queue_status_due'),
    [CleanupQueueStatus.Failed]: $t('cleanup_queue_status_failed'),
  });

  const formatDate = (value: string, format: Intl.DateTimeFormatOptions, zone = 'utc') =>
    DateTime.fromISO(value, { zone })
      .setLocale($locale ?? 'en')
      .toLocaleString(format);

  const cancel = (ids: string[]) => executeMutation(dequeueCleanupMutation, [{ bulkIdsDto: { ids } }]);

  // Starts the same run the schedule does; Google-linked items are deleted by the sidecar on its next poll.
  const deleteNow = () =>
    executeMutation(runCleanupMutation, [], {
      confirm: {
        title: $t('cleanup_delete_now'),
        prompt: $t('cleanup_delete_now_confirmation', { values: { count: items.length } }),
        confirmText: $t('delete'),
        confirmColor: 'danger',
        icon: mdiDeleteForeverOutline,
      },
    });
</script>

<UserPageLayout title={data.meta.title}>
  {#snippet buttons()}
    <div class="flex items-center gap-1">
      {#if items.length > 0 && authManager.user.isAdmin}
        <Button size="small" color="danger" leadingIcon={mdiDeleteForeverOutline} onclick={deleteNow}>
          {$t('cleanup_delete_now')}
        </Button>
      {/if}
      {#if items.length > 0}
        <Button size="small" variant="ghost" color="danger" onclick={() => cancel(items.map(({ assetId }) => assetId))}>
          {$t('cleanup_cancel_all')}
        </Button>
      {/if}
      <Button href={Route.cleanup()} size="small" variant="ghost" color="secondary" leadingIcon={mdiArrowLeft}>
        {$t('back')}
      </Button>
    </div>
  {/snippet}

  <div class="m-auto flex w-full max-w-2xl flex-col gap-4 py-5">
    {#if query.data.dryRun}
      <Alert color="warning" size="small" title={$t('cleanup_dry_run_notice')} />
    {/if}

    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <Text fontWeight="semi-bold">
        {$t('cleanup_queued_count', { values: { count: items.length } })} · {getByteUnitString(
          totalBytes,
          $locale ?? undefined,
        )}
      </Text>
      {#if query.data.nextRunAt}
        <Text size="small" color="muted" data-testid="cleanup-next-run">
          {$t('cleanup_next_run', {
            values: { time: formatDate(query.data.nextRunAt, DateTime.DATETIME_MED, 'local') },
          })}
        </Text>
      {/if}
    </div>

    {#if dueCount > 0}
      <div data-testid="cleanup-google-progress">
        <Alert color="primary" size="small" title={$t('cleanup_google_progress', { values: { count: dueCount } })} />
      </div>
    {/if}

    {#if items.length === 0}
      <Text color="muted" class="py-16 text-center">{$t('cleanup_queue_empty')}</Text>
    {:else}
      <ul class="flex flex-col divide-y divide-gray-200 dark:divide-immich-dark-gray">
        {#each items as item (item.assetId)}
          <li class="flex items-center gap-3 py-2" data-testid="cleanup-queue-item">
            <img
              src={getAssetMediaUrl({ id: item.assetId, size: AssetMediaSize.Thumbnail })}
              alt={item.originalFileName}
              class="size-14 shrink-0 rounded-lg object-cover"
            />
            <div class="flex min-w-0 flex-1 flex-col">
              <Text class="truncate">{item.originalFileName}</Text>
              <Text size="small" color="muted">
                {formatDate(item.localDateTime, DateTime.DATE_MED)} · {getByteUnitString(
                  item.fileSize,
                  $locale ?? undefined,
                )} · {statusLabel[item.status]}
              </Text>
              {#if item.error}
                <Text size="tiny" color="danger" class="truncate">{item.error}</Text>
              {/if}
            </div>
            <IconButton
              icon={mdiClose}
              aria-label={$t('cancel')}
              shape="round"
              variant="ghost"
              color="secondary"
              onclick={() => cancel([item.assetId])}
            />
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</UserPageLayout>
