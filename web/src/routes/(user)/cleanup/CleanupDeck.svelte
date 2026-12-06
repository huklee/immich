<script lang="ts">
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import {
    dequeueCleanupMutation,
    enqueueCleanupMutation,
    keepCleanupMutation,
    unkeepCleanupMutation,
  } from '#lib/queries/cleanup.query.ts';
  import { executeMutation } from '#lib/queries/client.ts';
  import { Route } from '#lib/route.ts';
  import { getAssetMediaUrl, getAssetPlaybackUrl } from '#lib/utils.ts';
  import { getByteUnitString } from '#lib/utils/byte-units.ts';
  import {
    AssetMediaSize,
    AssetTypeEnum,
    CleanupScopeType,
    getCleanupDeck,
    getCleanupScopes,
    type CleanupAssetDto,
    type CleanupCardDto,
  } from '@immich/sdk';
  import { Button, IconButton, LoadingSpinner, Text } from '@immich/ui';
  import {
    mdiArrowLeft,
    mdiCheck,
    mdiChevronDoubleUp,
    mdiDeleteOutline,
    mdiTrayFull,
    mdiUndo,
    mdiViewDayOutline,
    mdiViewGridOutline,
  } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { locale, t } from 'svelte-i18n';
  import { goto } from '$app/navigation';

  type Action = 'keep' | 'delete' | 'skip';

  interface Props {
    type: CleanupScopeType;
    value?: string;
  }

  let { type, value }: Props = $props();

  const SWIPE_DISTANCE = 100;
  const PREFETCH_REMAINING = 5;

  let cards = $state<CleanupCardDto[]>([]);
  let cursor: string | undefined;
  let loading = $state(false);
  let exhausted = $state(false);
  let index = $state(0);
  let oneByOne = $state(false);
  let history = $state<{ action: Action; ids: string[] }[]>([]);
  let keepChoice = $state<Record<string, string>>({});
  let drag = $state({ active: false, startX: 0, startY: 0, x: 0, y: 0 });

  const current = $derived(cards[index]);
  const isGroup = $derived(!!current && current.assets.length > 1);

  const expand = (list: CleanupCardDto[]) =>
    list.flatMap((card) => card.assets.map((asset) => ({ duplicateId: null, keepAssetId: null, assets: [asset] })));

  const regroup = (list: CleanupCardDto[]) => {
    const groups: CleanupCardDto[] = [];
    for (const card of list) {
      const [asset] = card.assets;
      const last = groups.at(-1);
      if (asset.duplicateId && last?.duplicateId === asset.duplicateId) {
        last.assets.push(asset);
      } else {
        groups.push({ duplicateId: asset.duplicateId, keepAssetId: null, assets: [asset] });
      }
    }
    for (const group of groups) {
      group.keepAssetId =
        group.assets.length > 1 ? (group.assets.find((asset) => asset.duplicate === 0)?.id ?? null) : null;
    }
    return groups;
  };

  const loadMore = async () => {
    if (loading || exhausted) {
      return;
    }
    loading = true;
    try {
      const deck = await getCleanupDeck({ $type: type, value, cursor, limit: 20 });
      cards.push(...(oneByOne ? expand(deck.cards) : deck.cards));
      cursor = deck.nextCursor ?? undefined;
      exhausted = !deck.nextCursor;
    } finally {
      loading = false;
    }
  };

  $effect(() => {
    if (cards.length - index < PREFETCH_REMAINING) {
      void loadMore();
    }
  });

  const keepIdOf = (card: CleanupCardDto) =>
    card.assets.length > 1 ? (keepChoice[card.duplicateId ?? ''] ?? card.keepAssetId) : null;

  const act = (action: Action) => {
    const card = current;
    if (!card) {
      return;
    }

    let ids: string[] = [];
    if (action === 'delete') {
      const keepId = keepIdOf(card);
      ids = card.assets.filter((asset) => asset.id !== keepId).map((asset) => asset.id);
      if (ids.length > 0) {
        void executeMutation(enqueueCleanupMutation, [{ bulkIdsDto: { ids } }]);
      }
    } else if (action === 'keep') {
      ids = card.assets.map((asset) => asset.id);
      void executeMutation(keepCleanupMutation, [{ bulkIdsDto: { ids } }]);
    }

    history.push({ action, ids });
    index++;
  };

  const undo = () => {
    const last = history.pop();
    if (!last) {
      return;
    }
    if (last.action === 'delete' && last.ids.length > 0) {
      void executeMutation(dequeueCleanupMutation, [{ bulkIdsDto: { ids: last.ids } }]);
    } else if (last.action === 'keep') {
      void executeMutation(unkeepCleanupMutation, [{ bulkIdsDto: { ids: last.ids } }]);
    }
    index--;
  };

  const toggleOneByOne = () => {
    const remaining = cards.slice(index);
    cards = [...cards.slice(0, index), ...(oneByOne ? regroup(remaining) : expand(remaining))];
    oneByOne = !oneByOne;
  };

  const goToNextScope = async () => {
    if (type === CleanupScopeType.Day || type === CleanupScopeType.Month) {
      const scopes = await getCleanupScopes();
      const next = scopes.find((scope) => scope.type === type && scope.value !== value);
      if (next?.value) {
        await goto(Route.cleanup({ type, value: next.value }));
        return;
      }
    }
    await goto(Route.cleanup());
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    drag = { active: true, startX: event.clientX, startY: event.clientY, x: 0, y: 0 };
  };

  const onPointerMove = (event: PointerEvent) => {
    if (drag.active) {
      drag.x = event.clientX - drag.startX;
      drag.y = event.clientY - drag.startY;
    }
  };

  const onPointerUp = () => {
    if (!drag.active) {
      return;
    }
    const { x, y } = drag;
    drag = { active: false, startX: 0, startY: 0, x: 0, y: 0 };
    if (x <= -SWIPE_DISTANCE) {
      act('delete');
    } else if (x >= SWIPE_DISTANCE) {
      act('keep');
    } else if (y <= -SWIPE_DISTANCE && Math.abs(x) < SWIPE_DISTANCE) {
      act('skip');
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable="true"], [role="dialog"]')) {
      return;
    }
    if (event.key === 'Backspace' || ((event.metaKey || event.ctrlKey) && event.key === 'z')) {
      event.preventDefault();
      undo();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    const actions: Record<string, Action> = { ArrowLeft: 'delete', ArrowRight: 'keep', ArrowUp: 'skip' };
    const action = actions[event.key];
    if (action) {
      event.preventDefault();
      act(action);
    }
  };

  const formatDate = (asset: CleanupAssetDto) =>
    DateTime.fromISO(asset.localDateTime, { zone: 'utc' })
      .setLocale($locale ?? 'en')
      .toLocaleString(DateTime.DATETIME_MED);

  const reasonOf = (asset: CleanupAssetDto) => {
    if (asset.duplicate === 1) {
      return $t('cleanup_better_copy');
    }
    const factors = [
      { weight: asset.burst, text: $t('cleanup_day_count', { values: { count: asset.dayCount } }) },
      { weight: asset.age, text: $t('cleanup_old_photo') },
      { weight: asset.size, text: $t('cleanup_large_file') },
    ];
    let best = factors[0];
    for (const factor of factors) {
      if (factor.weight > best.weight) {
        best = factor;
      }
    }
    return best.text;
  };

  const hint = $derived(drag.x <= -40 ? 'delete' : drag.x >= 40 ? 'keep' : drag.y <= -40 ? 'skip' : null);
</script>

<svelte:window
  onkeydown={onKeyDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerUp}
/>

{#snippet media(asset: CleanupAssetDto, className: string)}
  {#if asset.type === AssetTypeEnum.Video}
    <video
      src={getAssetPlaybackUrl({ id: asset.id })}
      poster={getAssetMediaUrl({ id: asset.id, size: AssetMediaSize.Preview })}
      class={className}
      autoplay
      muted
      loop
      playsinline
      draggable="false"
    ></video>
  {:else}
    <img
      src={getAssetMediaUrl({ id: asset.id, size: AssetMediaSize.Preview })}
      alt={asset.originalFileName}
      class={className}
      draggable="false"
    />
  {/if}
{/snippet}

<UserPageLayout title={$t('cleanup')} scrollbar={false}>
  {#snippet buttons()}
    <div class="flex items-center gap-1">
      {#if type === CleanupScopeType.Duplicate}
        <Button
          size="small"
          variant="ghost"
          color="secondary"
          leadingIcon={oneByOne ? mdiViewGridOutline : mdiViewDayOutline}
          onclick={toggleOneByOne}
        >
          {oneByOne ? $t('cleanup_show_groups') : $t('cleanup_one_by_one')}
        </Button>
      {/if}
      <Button href={Route.cleanupQueue()} size="small" variant="ghost" color="secondary" leadingIcon={mdiTrayFull}>
        {$t('cleanup_queue')}
      </Button>
      <Button href={Route.cleanup()} size="small" variant="ghost" color="secondary" leadingIcon={mdiArrowLeft}>
        {$t('back')}
      </Button>
    </div>
  {/snippet}

  <div class="m-auto flex size-full max-w-2xl flex-col items-center gap-4 px-2 py-4 select-none">
    {#if current}
      {const keepId = $derived(keepIdOf(current))}
      <div
        class="relative flex min-h-0 w-full flex-1 touch-none flex-col overflow-hidden rounded-3xl border border-gray-300 bg-gray-50 dark:border-immich-dark-gray dark:bg-immich-dark-gray"
        style:transform="translate({drag.x}px, {Math.min(drag.y, 0)}px) rotate({drag.x / 25}deg)"
        style:transition={drag.active ? 'none' : 'transform 150ms ease-out'}
        onpointerdown={onPointerDown}
        data-testid="cleanup-card"
        data-asset-id={current.assets[0].id}
        role="group"
        aria-label={current.assets[0].originalFileName}
      >
        {#if isGroup}
          <div class="grid min-h-0 flex-1 auto-rows-fr grid-cols-2 gap-2 p-2">
            {#each current.assets as asset (asset.id)}
              <button
                type="button"
                class="relative min-h-0 overflow-hidden rounded-2xl border-4 {asset.id === keepId
                  ? 'border-green-500'
                  : 'border-transparent opacity-70'}"
                onclick={() => (keepChoice[current.duplicateId ?? ''] = asset.id)}
                aria-pressed={asset.id === keepId}
                data-testid="cleanup-group-asset"
              >
                {@render media(asset, 'h-full w-full object-cover')}
                <span class="absolute bottom-1 left-1 rounded-full bg-black/60 px-2 text-xs text-white">
                  {getByteUnitString(asset.fileSize, $locale ?? undefined)}
                </span>
              </button>
            {/each}
          </div>
          <div class="flex flex-col gap-1 border-t border-gray-300 p-3 dark:border-immich-dark-gray">
            <Text fontWeight="semi-bold">
              {$t('cleanup_group_count', { values: { count: current.assets.length } })}
            </Text>
            <Text size="small" color="muted">{$t('cleanup_tap_to_keep')}</Text>
          </div>
        {:else}
          {const asset = $derived(current.assets[0])}
          <div class="flex min-h-0 flex-1 items-center justify-center bg-black">
            {@render media(asset, 'max-h-full max-w-full object-contain')}
          </div>
          <div class="flex flex-col gap-1 border-t border-gray-300 p-3 dark:border-immich-dark-gray">
            <Text fontWeight="semi-bold" class="truncate">{formatDate(asset)}</Text>
            <Text size="small" color="muted">
              {getByteUnitString(asset.fileSize, $locale ?? undefined)} · {reasonOf(asset)}
            </Text>
          </div>
        {/if}

        {#if hint}
          <div
            class="pointer-events-none absolute top-6 rounded-xl border-4 px-4 py-1 text-2xl font-bold uppercase {hint ===
            'delete'
              ? 'right-6 border-red-500 text-red-500'
              : hint === 'keep'
                ? 'left-6 border-green-500 text-green-500'
                : 'left-1/2 -translate-x-1/2 border-gray-400 text-gray-400'}"
          >
            {hint === 'delete' ? $t('delete') : hint === 'keep' ? $t('keep') : $t('skip')}
          </div>
        {/if}
      </div>

      <div class="flex items-center gap-4">
        <IconButton
          icon={mdiUndo}
          aria-label={$t('undo')}
          shape="round"
          color="secondary"
          variant="outline"
          disabled={history.length === 0}
          onclick={undo}
        />
        <IconButton
          icon={mdiDeleteOutline}
          aria-label={isGroup ? $t('cleanup_delete_others') : $t('delete')}
          shape="round"
          color="danger"
          size="giant"
          onclick={() => act('delete')}
        />
        <IconButton
          icon={mdiChevronDoubleUp}
          aria-label={$t('skip')}
          shape="round"
          color="secondary"
          variant="outline"
          onclick={() => act('skip')}
        />
        <IconButton
          icon={mdiCheck}
          aria-label={$t('keep')}
          shape="round"
          color="success"
          size="giant"
          onclick={() => act('keep')}
        />
      </div>
      <Text size="tiny" color="muted" class="hidden text-center sm:block">{$t('cleanup_swipe_hint')}</Text>
    {:else if loading}
      <div class="flex flex-1 items-center justify-center"><LoadingSpinner /></div>
    {:else}
      <div class="flex flex-1 flex-col items-center justify-center gap-4">
        <Text color="muted">{$t('cleanup_all_done')}</Text>
        <div class="flex gap-2">
          {#if history.length > 0}
            <Button variant="outline" color="secondary" leadingIcon={mdiUndo} onclick={undo}>{$t('undo')}</Button>
          {/if}
          <Button onclick={goToNextScope}>{$t('cleanup_next_scope')}</Button>
        </div>
      </div>
    {/if}
  </div>
</UserPageLayout>
