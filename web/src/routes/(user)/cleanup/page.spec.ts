import { Route } from '#lib/route.ts';
import { test } from '#test/unit/fixtures.ts';
import { AssetTypeEnum, CleanupScopeType, type CleanupAssetDto, type CleanupCardDto } from '@immich/sdk';
import { expect } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import Page from './+page.svelte';
import { load } from './+page.ts';

const asset = (id: string, overrides: Partial<CleanupAssetDto> = {}): CleanupAssetDto => ({
  id,
  type: AssetTypeEnum.Image,
  localDateTime: '2020-01-01T10:00:00.000Z',
  originalFileName: `${id}.jpg`,
  duplicateId: null,
  duration: null,
  fileSize: 2048,
  keepCount: 0,
  dayCount: 40,
  age: 0.2,
  burst: 0.9,
  size: 0.1,
  duplicate: 0,
  score: 0.5,
  ...overrides,
});

const ids = {
  a: '00000000-0000-4000-8000-00000000000a',
  b: '00000000-0000-4000-8000-00000000000b',
  c: '00000000-0000-4000-8000-00000000000c',
  group: '00000000-0000-4000-8000-0000000000ff',
};

const single = (id: string): CleanupCardDto => ({ duplicateId: null, keepAssetId: null, assets: [asset(id)] });

test('lists one start choice per scope type', async ({ api, render }) => {
  api.on({
    getCleanupScopes: () => ({
      json: [
        { type: CleanupScopeType.Day, value: '2019-08-14', count: 412, bytes: 1_000_000 },
        { type: CleanupScopeType.Video, value: null, count: 3, bytes: 5_000_000 },
      ],
    }),
  });

  await render(Page, load);

  await expect
    .element(page.getByTestId('cleanup-scope-day'))
    .toHaveAttribute('href', Route.cleanup({ type: 'day', value: '2019-08-14' }));
  await expect
    .element(page.getByTestId('cleanup-scope-video'))
    .toHaveAttribute('href', Route.cleanup({ type: 'video' }));
  await expect.element(page.getByTestId('cleanup-scope-month')).not.toBeInTheDocument();
});

test('shows an empty state when there is nothing to clean up', async ({ render }) => {
  await render(Page, load);
  await expect.element(page.getByText('cleanup_nothing')).toBeVisible();
});

test('links to the Google Photos login page in a new tab', async ({ render }) => {
  await render(Page, load);
  const link = page.getByTestId('cleanup-google-photos');
  await expect.element(link).toHaveAttribute('href', Route.googlePhotos());
  await expect.element(link).toHaveAttribute('target', '_blank');
});

test('swiping queues, keeps and undoes in order', async ({ api, router, render, settle }) => {
  api.on({
    getCleanupDeck: () => ({ json: { cards: [single(ids.a), single(ids.b), single(ids.c)], nextCursor: null } }),
  });
  await router.goto(Route.cleanup({ type: 'day', value: '2020-01-01' }));
  await render(Page, load);
  await settle();

  expect(api.getCleanupDeck).toHaveBeenCalledWith(
    expect.objectContaining({ params: expect.objectContaining({ $type: 'day', value: '2020-01-01', limit: 20 }) }),
  );
  await expect.element(page.getByTestId('cleanup-card')).toHaveAccessibleName(`${ids.a}.jpg`);

  await page.getByRole('button', { name: 'delete', exact: true }).click();
  await settle();
  expect(api.enqueueCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.a] } });
  await expect.element(page.getByTestId('cleanup-card')).toHaveAccessibleName(`${ids.b}.jpg`);

  await userEvent.keyboard('{ArrowRight}');
  await settle();
  expect(api.keepCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.b] } });

  await userEvent.keyboard('{ArrowUp}');
  await expect.element(page.getByText('cleanup_all_done')).toBeVisible();

  await page.getByRole('button', { name: 'undo' }).click();
  await page.getByRole('button', { name: 'undo' }).click();
  await settle();
  expect(api.unkeepCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.b] } });
  await expect.element(page.getByTestId('cleanup-card')).toHaveAccessibleName(`${ids.b}.jpg`);

  await page.getByRole('button', { name: 'undo' }).click();
  await settle();
  expect(api.dequeueCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.a] } });
  await expect.element(page.getByTestId('cleanup-card')).toHaveAccessibleName(`${ids.a}.jpg`);
});

test('loads the next page with the cursor', async ({ api, router, render, settle }) => {
  api.on({
    getCleanupDeck: ({ params }) => ({
      json: params?.cursor
        ? { cards: [single(ids.c)], nextCursor: null }
        : { cards: [single(ids.a), single(ids.b)], nextCursor: 'next-page' },
    }),
  });
  await router.goto(Route.cleanup({ type: 'video' }));
  await render(Page, load);
  await settle();

  expect(api.getCleanupDeck).toHaveBeenCalledWith(
    expect.objectContaining({ params: expect.objectContaining({ cursor: 'next-page' }) }),
  );
  await userEvent.keyboard('{ArrowUp}');
  await userEvent.keyboard('{ArrowUp}');
  await expect.element(page.getByTestId('cleanup-card')).toHaveAccessibleName(`${ids.c}.jpg`);
});

test('a group card keeps the chosen copy and deletes the rest', async ({ api, router, render, settle }) => {
  const group: CleanupCardDto = {
    duplicateId: ids.group,
    keepAssetId: ids.a,
    assets: [asset(ids.a, { duplicateId: ids.group }), asset(ids.b, { duplicateId: ids.group, duplicate: 1 })],
  };
  api.on({ getCleanupDeck: () => ({ json: { cards: [group], nextCursor: null } }) });
  await router.goto(Route.cleanup({ type: 'duplicate' }));
  await render(Page, load);
  await settle();

  const copies = page.getByTestId('cleanup-group-asset');
  await expect.element(copies.nth(0)).toHaveAttribute('aria-pressed', 'true');

  await copies.nth(1).click();
  await expect.element(copies.nth(1)).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'cleanup_delete_others' }).click();
  await settle();
  expect(api.enqueueCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.a] } });
});

test('one by one splits a group into single cards and back', async ({ api, router, render, settle }) => {
  const group: CleanupCardDto = {
    duplicateId: ids.group,
    keepAssetId: ids.a,
    assets: [asset(ids.a, { duplicateId: ids.group }), asset(ids.b, { duplicateId: ids.group, duplicate: 1 })],
  };
  api.on({ getCleanupDeck: () => ({ json: { cards: [group], nextCursor: null } }) });
  await router.goto(Route.cleanup({ type: 'duplicate' }));
  await render(Page, load);
  await settle();

  await page.getByRole('button', { name: 'cleanup_one_by_one' }).click();
  await expect.element(page.getByTestId('cleanup-group-asset')).not.toBeInTheDocument();
  await expect.element(page.getByTestId('cleanup-card')).toHaveAccessibleName(`${ids.a}.jpg`);

  await page.getByRole('button', { name: 'delete', exact: true }).click();
  await settle();
  expect(api.enqueueCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.a] } });
  await expect.element(page.getByTestId('cleanup-card')).toHaveAccessibleName(`${ids.b}.jpg`);

  await page.getByRole('button', { name: 'cleanup_show_groups' }).click();
  await expect.element(page.getByTestId('cleanup-card')).toHaveAccessibleName(`${ids.b}.jpg`);
});
