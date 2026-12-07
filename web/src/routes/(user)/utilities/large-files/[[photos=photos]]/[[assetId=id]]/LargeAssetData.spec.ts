import { factory } from '#test/unit/factories.ts';
import type { AssetResponseDto } from '@immich/sdk';
import { render } from 'vitest-browser-svelte';
import LargeAssetData from './LargeAssetData.svelte';

const show = async (exifInfo: Partial<NonNullable<AssetResponseDto['exifInfo']>>) => {
  const asset = factory.asset({
    localDateTime: '2026-06-04T16:29:07.000Z',
    exifInfo: {
      dateTimeOriginal: null,
      timeZone: null,
      city: null,
      state: null,
      country: null,
      latitude: null,
      longitude: null,
      ...exifInfo,
    },
  });
  const { container } = await render(LargeAssetData, { asset, onViewAsset: () => {} });
  return {
    date: container.querySelector('[data-testid="large-asset-date"]')!,
    place: container.querySelector('[data-testid="large-asset-place"]')!,
  };
};

describe('LargeAssetData', () => {
  it('shows when the file was taken and links its place to the map', async () => {
    const { date, place } = await show({
      city: 'Paris',
      state: 'Île-de-France',
      country: 'France',
      latitude: 48.8566,
      longitude: 2.3522,
    });

    expect(date.textContent).toContain('2026');
    expect(date.textContent).toMatch(/Jun/);
    const link = place.querySelector('a')!;
    expect(link.textContent?.trim()).toBe('Paris');
    expect(link.getAttribute('title')).toBe('Paris, Île-de-France, France');
    expect(link.getAttribute('href')).toBe('/map#14/48.8566/2.3522');
  });

  it('falls back to coordinates without a city and to unknown without GPS', async () => {
    const gpsOnly = await show({ latitude: 48.85661, longitude: 2.35222 });
    expect(gpsOnly.place.querySelector('a')!.textContent?.trim()).toBe('48.8566, 2.3522');

    const nothing = await show({});
    expect(nothing.place.querySelector('a')).toBeNull();
    expect(nothing.place.textContent?.trim()).toBe('unknown');
  });
});
