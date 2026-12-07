<script lang="ts">
  import Thumbnail from '#lib/components/assets/thumbnail/Thumbnail.svelte';
  import { Route } from '#lib/route.ts';
  import { getFileSize } from '#lib/utils/asset-utils.ts';
  import { fromISODateTime, fromISODateTimeUTC, toTimelineAsset } from '#lib/utils/timeline-util.ts';
  import { type AssetResponseDto } from '@immich/sdk';
  import { Icon } from '@immich/ui';
  import { mdiCalendarOutline, mdiMapMarkerOutline } from '@mdi/js';
  import { DateTime } from 'luxon';
  import { t } from 'svelte-i18n';

  interface Props {
    asset: AssetResponseDto;
    onViewAsset: (asset: AssetResponseDto) => void;
  }

  let { asset, onViewAsset }: Props = $props();

  let assetData = $derived(JSON.stringify(asset, null, 2));

  let boxWidth = $state(300);

  // Same date and place rules as the slideshow overlay.
  const takenAt = $derived(
    asset.exifInfo?.timeZone && asset.exifInfo.dateTimeOriginal
      ? fromISODateTime(asset.exifInfo.dateTimeOriginal, asset.exifInfo.timeZone)
      : fromISODateTimeUTC(asset.localDateTime),
  );
  // The card is narrow: the city alone, the full place in the tooltip.
  const place = $derived(asset.exifInfo?.city || asset.exifInfo?.country || '');
  const fullPlace = $derived(
    [asset.exifInfo?.city, asset.exifInfo?.state, asset.exifInfo?.country].filter(Boolean).join(', '),
  );
  const point = $derived(
    typeof asset.exifInfo?.latitude === 'number' && typeof asset.exifInfo.longitude === 'number'
      ? { lat: asset.exifInfo.latitude, lng: asset.exifInfo.longitude }
      : null,
  );
</script>

<div
  class="flex w-full flex-col rounded-xl border-4 border-gray-200 bg-gray-200 text-xs font-semibold transition-colors dark:border-gray-800 dark:bg-gray-800"
  bind:clientWidth={boxWidth}
  title={assetData}
>
  <div class="relative aspect-square w-full overflow-hidden rounded-lg">
    <Thumbnail asset={toTimelineAsset(asset)} readonly onClick={() => onViewAsset(asset)} thumbnailSize={boxWidth} />

    {#if !!asset.libraryId}
      <div class="absolute inset-e-3 bottom-1 rounded-xl bg-red-500 px-4 py-1 text-xs transition-colors">
        {$t('external')}
      </div>
    {/if}
  </div>
  <div class="mt-3 truncate px-3 text-center text-sm font-normal" title={asset.originalFileName}>
    {asset.originalFileName}
  </div>
  <div class="flex flex-col gap-1 px-3 pt-2 text-xs font-normal text-gray-600 dark:text-gray-300">
    <span class="flex min-w-0 items-center gap-1" data-testid="large-asset-date">
      <Icon icon={mdiCalendarOutline} size="14" class="shrink-0" />
      <span class="truncate" title={takenAt.toLocaleString(DateTime.DATETIME_FULL)}>
        {takenAt.toLocaleString(DateTime.DATE_MED)}
      </span>
    </span>
    <span class="flex min-w-0 items-center gap-1" data-testid="large-asset-place">
      <Icon icon={mdiMapMarkerOutline} size="14" class="shrink-0" />
      {#if point}
        <a
          class="truncate hover:text-primary hover:underline"
          href={Route.map({ zoom: 14, ...point })}
          title={fullPlace || `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`}
        >
          {place || `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`}
        </a>
      {:else}
        <span class="truncate">{place || $t('unknown')}</span>
      {/if}
    </span>
  </div>
  <div class="text-center">
    <p class="py-3 text-xl font-semibold text-primary">{getFileSize(asset, 1)}</p>
  </div>
</div>
