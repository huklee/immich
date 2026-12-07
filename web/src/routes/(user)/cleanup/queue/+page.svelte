<script lang="ts">
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import { authManager } from '#lib/managers/auth-manager.svelte.ts';
  import CleanupHelpModal from '#lib/modals/CleanupHelpModal.svelte';
  import { dequeueCleanupMutation, getCleanupQueueQuery, runCleanupMutation } from '#lib/queries/cleanup.query.ts';
  import { createPreloadedQuery, executeMutation, queryClient } from '#lib/queries/client.ts';
  import { updateAdminConfigMutation } from '#lib/queries/config-admin.query.ts';
  import { QueryKeys } from '#lib/queries/query-keys.ts';
  import { Route } from '#lib/route.ts';
  import { getAssetMediaUrl } from '#lib/utils.ts';
  import { getByteUnitString } from '#lib/utils/byte-units.ts';
  import { AssetMediaSize, CleanupQueueStatus, getAdminConfig } from '@immich/sdk';
  import { Alert, Button, Checkbox, IconButton, Switch, Text, modalManager } from '@immich/ui';
  import { mdiArrowLeft, mdiClose, mdiDeleteForeverOutline, mdiHelpCircleOutline } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { locale, t } from 'svelte-i18n';
  import { SvelteSet } from 'svelte/reactivity';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  const query = createPreloadedQuery(getCleanupQueueQuery);
  const items = $derived(query.data.items);
  const totalBytes = $derived(items.reduce((sum, item) => sum + item.fileSize, 0));
  const dueCount = $derived(items.filter(({ status }) => status === CleanupQueueStatus.Due).length);
  // Only pending items can be run; the selection drops items that left that state.
  const pendingIds = $derived(
    items.filter(({ status }) => status === CleanupQueueStatus.Pending).map(({ assetId }) => assetId),
  );
  const selected = new SvelteSet<string>();
  const selectedIds = $derived(pendingIds.filter((id) => selected.has(id)));
  const toggle = (id: string, checked: boolean) => (checked ? selected.add(id) : selected.delete(id));
  const toggleAll = (checked: boolean) => {
    if (!checked) {
      selected.clear();
      return;
    }
    for (const id of pendingIds) {
      selected.add(id);
    }
  };

  const statusLabel: Record<CleanupQueueStatus, string> = $derived({
    [CleanupQueueStatus.Pending]: $t('cleanup_queue_status_pending'),
    [CleanupQueueStatus.Due]: $t('cleanup_queue_status_due'),
    [CleanupQueueStatus.Failed]: $t('cleanup_queue_status_failed'),
  });

  const formatDate = (value: string, format: Intl.DateTimeFormatOptions, zone = 'utc') =>
    DateTime.fromISO(value, { zone })
      .setLocale($locale ?? 'en')
      .toLocaleString(format);

  // Follows the server value; a cancelled confirmation puts the switch back.
  let dryRun = $derived(query.data.dryRun);
  const setDryRun = async (value: boolean) => {
    const confirmed =
      value ||
      (await modalManager.showDialog({
        title: $t('cleanup_dry_run_off'),
        prompt: $t('cleanup_dry_run_off_confirmation'),
        confirmText: $t('cleanup_dry_run_off'),
        confirmColor: 'danger',
      }));
    if (!confirmed) {
      dryRun = query.data.dryRun;
      return;
    }
    const { cleanup } = await getAdminConfig();
    await executeMutation(
      updateAdminConfigMutation,
      { cleanup: { ...cleanup, dryRun: value } },
      {
        onSettled: () => void queryClient.invalidateQueries({ queryKey: QueryKeys.cleanup() }),
      },
    );
  };

  const cancel = (ids: string[]) => executeMutation(dequeueCleanupMutation, [{ bulkIdsDto: { ids } }]);

  // Starts the same run the schedule does; Google-linked items are deleted by the sidecar on its next poll.
  const deleteNow = () => {
    const ids = selectedIds.length > 0 ? selectedIds : undefined;
    return executeMutation(runCleanupMutation, [{ cleanupRunDto: { ids } }], {
      confirm: {
        title: $t('cleanup_delete_now'),
        prompt: $t('cleanup_delete_now_confirmation', { values: { count: ids?.length ?? pendingIds.length } }),
        confirmText: $t('delete'),
        confirmColor: 'danger',
        icon: mdiDeleteForeverOutline,
      },
      onSuccess: () => selected.clear(),
    });
  };
</script>

<UserPageLayout title={data.meta.title}>
  {#snippet buttons()}
    <div class="flex items-center gap-1">
      {#if pendingIds.length > 0 && authManager.user.isAdmin}
        <Button size="small" color="danger" leadingIcon={mdiDeleteForeverOutline} onclick={deleteNow}>
          {selectedIds.length > 0
            ? $t('cleanup_delete_selected_now', { values: { count: selectedIds.length } })
            : $t('cleanup_delete_now')}
        </Button>
      {/if}
      {#if items.length > 0}
        <Button size="small" variant="ghost" color="danger" onclick={() => cancel(items.map(({ assetId }) => assetId))}>
          {$t('cleanup_cancel_all')}
        </Button>
      {/if}
      <IconButton
        icon={mdiHelpCircleOutline}
        aria-label={$t('cleanup_help')}
        shape="round"
        size="small"
        variant="ghost"
        color="secondary"
        onclick={() => modalManager.show(CleanupHelpModal, { focus: 'queue' })}
        data-testid="cleanup-help-button"
      />
      <Button href={Route.cleanup()} size="small" variant="ghost" color="secondary" leadingIcon={mdiArrowLeft}>
        {$t('back')}
      </Button>
    </div>
  {/snippet}

  <div class="m-auto flex w-full max-w-2xl flex-col gap-4 py-5">
    {#if authManager.user.isAdmin}
      <label class="flex items-center justify-between gap-3">
        <span class="flex flex-col">
          <Text fontWeight="semi-bold">{$t('cleanup_dry_run')}</Text>
          <Text size="small" color="muted">{$t('cleanup_dry_run_description')}</Text>
        </span>
        <Switch bind:checked={dryRun} onCheckedChange={setDryRun} />
      </label>
    {/if}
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
      {#if authManager.user.isAdmin && pendingIds.length > 0}
        <label class="flex items-center gap-3 text-sm">
          <Checkbox
            size="small"
            checked={selectedIds.length === pendingIds.length}
            indeterminate={selectedIds.length > 0 && selectedIds.length < pendingIds.length}
            onCheckedChange={toggleAll}
          />
          {$t('select_all')}
        </label>
      {/if}
      <ul class="flex flex-col divide-y divide-gray-200 dark:divide-immich-dark-gray">
        {#each items as item (item.assetId)}
          <li class="flex items-center gap-3 py-2" data-testid="cleanup-queue-item">
            {#if authManager.user.isAdmin}
              <Checkbox
                size="small"
                aria-label={item.originalFileName}
                disabled={item.status !== CleanupQueueStatus.Pending}
                checked={selected.has(item.assetId)}
                onCheckedChange={(checked) => toggle(item.assetId, checked)}
              />
            {/if}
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
