<script lang="ts">
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import CleanupHelpModal from '#lib/modals/CleanupHelpModal.svelte';
  import { getCleanupScopesQuery } from '#lib/queries/cleanup.query.ts';
  import { createPreloadedQuery } from '#lib/queries/client.ts';
  import { Route } from '#lib/route.ts';
  import { getByteUnitString } from '#lib/utils/byte-units.ts';
  import { CleanupScopeType, type CleanupScopeResponseDto } from '@immich/sdk';
  import { Button, Icon, IconButton, Text, modalManager } from '@immich/ui';
  import {
    mdiCalendarAlert,
    mdiCalendarClock,
    mdiContentDuplicate,
    mdiGoogle,
    mdiHelpCircleOutline,
    mdiTrayFull,
    mdiVideoBox,
  } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { locale, t } from 'svelte-i18n';
  import { page } from '$app/state';
  import type { PageData } from './$types';
  import CleanupDeck from './CleanupDeck.svelte';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  const query = createPreloadedQuery(getCleanupScopesQuery);
  const type = $derived(page.url.searchParams.get('type') as CleanupScopeType | null);
  const value = $derived(page.url.searchParams.get('value') ?? undefined);

  const icons: Record<CleanupScopeType, string> = {
    [CleanupScopeType.Day]: mdiCalendarAlert,
    [CleanupScopeType.Month]: mdiCalendarClock,
    [CleanupScopeType.Video]: mdiVideoBox,
    [CleanupScopeType.Duplicate]: mdiContentDuplicate,
  };

  const formatDay = (value: string, format: string) =>
    DateTime.fromISO(value)
      .setLocale($locale ?? 'en')
      .toFormat(format);

  const describe = ({ type, value, count, bytes }: CleanupScopeResponseDto) => {
    const size = getByteUnitString(bytes, $locale ?? undefined);
    switch (type) {
      case CleanupScopeType.Day: {
        return {
          title: $t('cleanup_scope_day'),
          detail: $t('cleanup_scope_day_detail', { values: { date: formatDay(value!, 'DDD'), count } }),
        };
      }
      case CleanupScopeType.Month: {
        return {
          title: $t('cleanup_scope_month'),
          detail: $t('cleanup_scope_month_detail', { values: { date: formatDay(value!, 'LLLL yyyy'), count } }),
        };
      }
      case CleanupScopeType.Video: {
        return {
          title: $t('cleanup_scope_video'),
          detail: $t('cleanup_scope_video_detail', { values: { count, size } }),
        };
      }
      case CleanupScopeType.Duplicate: {
        return {
          title: $t('cleanup_scope_duplicate'),
          detail: $t('cleanup_scope_duplicate_detail', { values: { count, size } }),
        };
      }
    }
  };
</script>

{#if type}
  {#key `${type}:${value}`}
    <CleanupDeck {type} {value} />
  {/key}
{:else}
  <UserPageLayout title={data.meta.title}>
    {#snippet buttons()}
      <Button
        href={Route.googlePhotos()}
        target="_blank"
        rel="noopener"
        size="small"
        variant="ghost"
        color="secondary"
        leadingIcon={mdiGoogle}
        data-testid="cleanup-google-photos"
      >
        {$t('cleanup_google_photos')}
      </Button>
      <Button href={Route.cleanupQueue()} size="small" variant="ghost" color="secondary" leadingIcon={mdiTrayFull}>
        {$t('cleanup_queue')}
      </Button>
      <IconButton
        icon={mdiHelpCircleOutline}
        aria-label={$t('cleanup_help')}
        shape="round"
        size="small"
        variant="ghost"
        color="secondary"
        onclick={() => modalManager.show(CleanupHelpModal, { focus: 'start' })}
        data-testid="cleanup-help-button"
      />
    {/snippet}

    <div class="m-auto flex w-full max-w-xl flex-col gap-4 py-5">
      {#if query.data.length === 0}
        <Text color="muted" class="py-16 text-center">{$t('cleanup_nothing')}</Text>
      {:else}
        <Text size="small" color="muted">{$t('cleanup_choose_scope')}</Text>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {#each query.data as scope (scope.type)}
            {const { title, detail } = $derived(describe(scope))}
            <a
              href={Route.cleanup({ type: scope.type, value: scope.value ?? undefined })}
              class="flex items-center gap-4 rounded-2xl border border-gray-300 p-4 hover:bg-gray-100 focus-visible:outline-2 dark:border-immich-dark-gray dark:hover:bg-immich-dark-gray"
              data-testid="cleanup-scope-{scope.type}"
            >
              <Icon icon={icons[scope.type]} size="28" class="shrink-0 text-primary" />
              <span class="flex min-w-0 flex-col">
                <Text fontWeight="semi-bold">{title}</Text>
                <Text size="small" color="muted">{detail}</Text>
              </span>
            </a>
          {/each}
        </div>
      {/if}
    </div>
  </UserPageLayout>
{/if}
