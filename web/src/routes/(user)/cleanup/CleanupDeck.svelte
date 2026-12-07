<script lang="ts">
  import UserPageLayout from '#lib/components/layouts/UserPageLayout.svelte';
  import CleanupHelpModal from '#lib/modals/CleanupHelpModal.svelte';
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
  import { Button, Icon, IconButton, LoadingSpinner, Text, modalManager } from '@immich/ui';
  import {
    mdiArrowLeft,
    mdiCheck,
    mdiCheckCircle,
    mdiChevronDoubleUp,
    mdiCloseCircle,
    mdiDeleteOutline,
    mdiHelpCircleOutline,
    mdiMagnifyMinusOutline,
    mdiMagnifyPlusOutline,
    mdiTrayFull,
    mdiUndo,
    mdiViewDayOutline,
    mdiViewGridOutline,
  } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { locale, t } from 'svelte-i18n';
  import { SvelteMap } from 'svelte/reactivity';
  import { goto } from '$app/navigation';

  type Action = 'keep' | 'delete' | 'deleteAll' | 'skip';

  interface Props {
    type: CleanupScopeType;
    value?: string;
  }

  let { type, value }: Props = $props();

  const SWIPE_DISTANCE = 100;
  const PREFETCH_REMAINING = 5;
  const MAX_ZOOM = 5;
  const ZOOM_STEP = 1.5;
  const DOUBLE_TAP_MS = 300;
  const WEB_IMAGE = /\.(jpe?g|png|webp|gif|avif)$/i;

  let cards = $state<CleanupCardDto[]>([]);
  let cursor: string | undefined;
  let loading = $state(false);
  let exhausted = $state(false);
  let index = $state(0);
  let oneByOne = $state(false);
  let history = $state<{ queued: string[]; kept: string[] }[]>([]);
  // Copies chosen to keep, per duplicate group; unset = the recommended copy.
  let keepChoice = $state<Record<string, string[]>>({});
  let drag = $state({ active: false, pan: false, startX: 0, startY: 0, x: 0, y: 0 });
  let zoom = $state({ scale: 1, x: 0, y: 0 });
  let viewport = $state<HTMLElement>();
  const pointers = new SvelteMap<number, { x: number; y: number }>();
  let pinch: { distance: number; scale: number } | undefined;
  let lastTap = 0;
  let pressedAt = { x: 0, y: 0 };

  const current = $derived(cards[index]);
  const isGroup = $derived(!!current && current.assets.length > 1);
  const canZoom = $derived(!!current && !isGroup && current.assets[0].type === AssetTypeEnum.Image);

  const clampPan = (value: number, size: number, scale: number) => {
    const limit = ((scale - 1) * size) / 2;
    return Math.min(Math.max(value, -limit), limit);
  };

  const setZoom = (scale: number, x = zoom.x, y = zoom.y) => {
    const next = Math.min(Math.max(scale, 1), MAX_ZOOM);
    const { width, height } = viewport?.getBoundingClientRect() ?? { width: 0, height: 0 };
    zoom =
      next === 1
        ? { scale: 1, x: 0, y: 0 }
        : { scale: next, x: clampPan(x, width, next), y: clampPan(y, height, next) };
  };

  const resetZoom = () => setZoom(1);

  const onWheel = (event: WheelEvent) => {
    if (!canZoom) {
      return;
    }
    event.preventDefault();
    setZoom(zoom.scale * Math.exp(-event.deltaY * 0.002));
  };

  $effect(() => {
    const element = viewport;
    element?.addEventListener('wheel', onWheel, { passive: false });
    return () => element?.removeEventListener('wheel', onWheel);
  });

  const distance = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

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

  const recommendedOf = (card: CleanupCardDto) => card.keepAssetId ?? card.assets[0].id;

  const keptIdsOf = (card: CleanupCardDto) =>
    card.assets.length > 1 ? (keepChoice[card.duplicateId ?? ''] ?? [recommendedOf(card)]) : [];

  const setKept = (card: CleanupCardDto, ids: string[]) => (keepChoice[card.duplicateId ?? ''] = ids);

  const toggleKept = (card: CleanupCardDto, id: string) => {
    const kept = keptIdsOf(card);
    setKept(card, kept.includes(id) ? kept.filter((keptId) => keptId !== id) : [...kept, id]);
  };

  const act = (action: Action) => {
    const card = current;
    if (!card) {
      return;
    }
    const all = card.assets.map((asset) => asset.id);
    const kept = action === 'keep' ? all : action === 'delete' ? keptIdsOf(card) : [];
    const queued = action === 'delete' || action === 'deleteAll' ? all.filter((id) => !kept.includes(id)) : [];
    if (action === 'delete' && card.assets.length > 1 && (queued.length === 0 || kept.length === 0)) {
      // "Keep selected" needs at least one copy on each side; Keep all / Delete all cover the rest.
      return;
    }
    if (queued.length > 0) {
      void executeMutation(enqueueCleanupMutation, [{ bulkIdsDto: { ids: queued } }]);
    }
    if (kept.length > 0) {
      void executeMutation(keepCleanupMutation, [{ bulkIdsDto: { ids: kept } }]);
    }
    history.push({ queued, kept });
    index++;
    resetZoom();
  };

  const undo = () => {
    const last = history.pop();
    if (!last) {
      return;
    }
    if (last.queued.length > 0) {
      void executeMutation(dequeueCleanupMutation, [{ bulkIdsDto: { ids: last.queued } }]);
    }
    if (last.kept.length > 0) {
      void executeMutation(unkeepCleanupMutation, [{ bulkIdsDto: { ids: last.kept } }]);
    }
    index--;
    resetZoom();
  };

  const showHelp = () => modalManager.show(CleanupHelpModal, { focus: isGroup ? 'group' : 'single' });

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

  const idle = { active: false, pan: false, startX: 0, startY: 0, x: 0, y: 0 };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    pressedAt = { x: event.clientX, y: event.clientY };
    if (canZoom && pointers.size === 2) {
      pinch = { distance: distance(), scale: zoom.scale };
      drag = { ...idle };
      return;
    }
    const pan = zoom.scale > 1;
    drag = {
      active: true,
      pan,
      startX: event.clientX - (pan ? zoom.x : 0),
      startY: event.clientY - (pan ? zoom.y : 0),
      x: 0,
      y: 0,
    };
  };

  const onPointerMove = (event: PointerEvent) => {
    if (pointers.has(event.pointerId)) {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (pinch && pointers.size === 2) {
      setZoom((pinch.scale * distance()) / pinch.distance);
      return;
    }
    if (drag.pan) {
      setZoom(zoom.scale, event.clientX - drag.startX, event.clientY - drag.startY);
    } else if (drag.active) {
      drag.x = event.clientX - drag.startX;
      drag.y = event.clientY - drag.startY;
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    if (pinch) {
      if (pointers.size < 2) {
        pinch = undefined;
      }
      return;
    }
    if (!drag.active) {
      return;
    }
    const { x, y, pan } = drag;
    drag = { ...idle };
    const tapped = Math.hypot(event.clientX - pressedAt.x, event.clientY - pressedAt.y) < 10;
    if (canZoom && tapped) {
      const now = event.timeStamp;
      if (now - lastTap < DOUBLE_TAP_MS) {
        setZoom(zoom.scale > 1 ? 1 : 2.5);
        lastTap = 0;
      } else {
        lastTap = now;
      }
      return;
    }
    if (pan) {
      return;
    }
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
    const zoomKeys: Record<string, number> = {
      '+': zoom.scale * ZOOM_STEP,
      '=': zoom.scale * ZOOM_STEP,
      '-': zoom.scale / ZOOM_STEP,
      '0': 1,
    };
    const zoomTo = zoomKeys[event.key] as number | undefined;
    if (canZoom && zoomTo !== undefined) {
      event.preventDefault();
      setZoom(zoomTo);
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
      <IconButton
        icon={mdiHelpCircleOutline}
        aria-label={$t('cleanup_help')}
        shape="round"
        size="small"
        variant="ghost"
        color="secondary"
        onclick={showHelp}
        data-testid="cleanup-help-button"
      />
      <Button href={Route.cleanup()} size="small" variant="ghost" color="secondary" leadingIcon={mdiArrowLeft}>
        {$t('back')}
      </Button>
    </div>
  {/snippet}

  <div class="m-auto flex size-full max-w-2xl flex-col items-center gap-4 px-2 py-4 select-none">
    {#if current}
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
          {const kept = $derived(keptIdsOf(current))}
          <div
            class="flex flex-wrap items-center justify-between gap-2 border-b border-gray-300 px-3 py-2 dark:border-immich-dark-gray"
          >
            <Text size="small" fontWeight="semi-bold" data-testid="cleanup-group-summary">
              {$t('cleanup_group_choose', { values: { kept: kept.length, count: current.assets.length } })}
            </Text>
            <div class="flex gap-1" onpointerdown={(event) => event.stopPropagation()} role="presentation">
              <Button
                size="tiny"
                variant="ghost"
                color="secondary"
                onclick={() => setKept(current, [recommendedOf(current)])}
              >
                {$t('cleanup_group_best_only')}
              </Button>
              <Button
                size="tiny"
                variant="ghost"
                color="secondary"
                onclick={() =>
                  setKept(
                    current,
                    current.assets.map((asset) => asset.id),
                  )}
              >
                {$t('cleanup_group_select_all')}
              </Button>
              <Button size="tiny" variant="ghost" color="secondary" onclick={() => setKept(current, [])}>
                {$t('cleanup_group_clear')}
              </Button>
            </div>
          </div>
          <div class="grid min-h-0 flex-1 auto-rows-fr grid-cols-2 gap-2 p-2">
            {#each current.assets as asset (asset.id)}
              {const keep = $derived(kept.includes(asset.id))}
              <button
                type="button"
                class="relative min-h-0 overflow-hidden rounded-2xl border-4 {keep
                  ? 'border-green-500'
                  : 'border-red-500/70 opacity-60'}"
                onclick={() => toggleKept(current, asset.id)}
                aria-pressed={keep}
                aria-label="{asset.originalFileName}: {keep
                  ? $t('cleanup_group_will_keep')
                  : $t('cleanup_group_will_delete')}"
                data-testid="cleanup-group-asset"
              >
                {@render media(asset, 'h-full w-full object-cover')}
                <span
                  class="absolute top-1 left-1 flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold text-white {keep
                    ? 'bg-green-600'
                    : 'bg-red-600'}"
                >
                  <Icon icon={keep ? mdiCheckCircle : mdiCloseCircle} size="14" />
                  {keep ? $t('cleanup_group_will_keep') : $t('cleanup_group_will_delete')}
                </span>
                {#if asset.id === recommendedOf(current)}
                  <span
                    class="absolute top-1 right-1 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-light"
                  >
                    {$t('cleanup_group_recommended')}
                  </span>
                {/if}
                <span class="absolute bottom-1 left-1 rounded-full bg-black/60 px-2 text-xs text-white">
                  {getByteUnitString(asset.fileSize, $locale ?? undefined)} · {formatDate(asset)}
                </span>
              </button>
            {/each}
          </div>
        {:else}
          {const asset = $derived(current.assets[0])}
          <div
            class="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black"
            bind:this={viewport}
          >
            {#if canZoom}
              <img
                src={getAssetMediaUrl({
                  id: asset.id,
                  size:
                    zoom.scale > 1
                      ? WEB_IMAGE.test(asset.originalFileName)
                        ? 'original'
                        : AssetMediaSize.Fullsize
                      : AssetMediaSize.Preview,
                })}
                alt={asset.originalFileName}
                class="max-h-full max-w-full object-contain"
                style:transform="translate({zoom.x}px, {zoom.y}px) scale({zoom.scale})"
                draggable="false"
                data-testid="cleanup-zoom-image"
              />
              <div class="absolute right-2 bottom-2 flex gap-1">
                <IconButton
                  icon={mdiMagnifyMinusOutline}
                  aria-label={$t('zoom_out')}
                  shape="round"
                  size="small"
                  color="secondary"
                  disabled={zoom.scale === 1}
                  onpointerdown={(event: PointerEvent) => event.stopPropagation()}
                  onclick={() => setZoom(zoom.scale / ZOOM_STEP)}
                />
                <IconButton
                  icon={mdiMagnifyPlusOutline}
                  aria-label={$t('zoom_in')}
                  shape="round"
                  size="small"
                  color="secondary"
                  disabled={zoom.scale === MAX_ZOOM}
                  onpointerdown={(event: PointerEvent) => event.stopPropagation()}
                  onclick={() => setZoom(zoom.scale * ZOOM_STEP)}
                />
              </div>
            {:else}
              {@render media(asset, 'max-h-full max-w-full object-contain')}
            {/if}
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

      {#if isGroup}
        {const kept = $derived(keptIdsOf(current))}
        {const total = $derived(current.assets.length)}
        <div class="flex w-full flex-wrap items-center justify-center gap-2" data-testid="cleanup-group-actions">
          <IconButton
            icon={mdiUndo}
            aria-label={$t('undo')}
            shape="round"
            color="secondary"
            variant="outline"
            disabled={history.length === 0}
            onclick={undo}
          />
          <Button
            color="danger"
            leadingIcon={mdiDeleteOutline}
            disabled={kept.length === 0 || kept.length === total}
            onclick={() => act('delete')}
          >
            {$t('cleanup_group_keep_selected', { values: { kept: kept.length, deleted: total - kept.length } })}
          </Button>
          <Button color="danger" variant="outline" onclick={() => act('deleteAll')}>
            {$t('cleanup_group_delete_all', { values: { count: total } })}
          </Button>
          <Button color="success" variant="outline" leadingIcon={mdiCheck} onclick={() => act('keep')}>
            {$t('cleanup_group_keep_all')}
          </Button>
          <Button color="secondary" variant="ghost" leadingIcon={mdiChevronDoubleUp} onclick={() => act('skip')}>
            {$t('skip')}
          </Button>
        </div>
        <Text size="tiny" color="muted" class="hidden text-center sm:block">{$t('cleanup_group_hint')}</Text>
      {:else}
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
            aria-label={$t('delete')}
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
      {/if}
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
