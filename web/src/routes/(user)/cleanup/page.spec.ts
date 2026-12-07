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
  d: '00000000-0000-4000-8000-00000000000d',
  group: '00000000-0000-4000-8000-0000000000ff',
  other: '00000000-0000-4000-8000-0000000000ee',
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

const groupOf = (...members: string[]): CleanupCardDto => ({
  duplicateId: ids.group,
  keepAssetId: members[0],
  assets: members.map((id, i) => asset(id, { duplicateId: ids.group, duplicate: i === 0 ? 0 : 1 })),
});

type Context = Parameters<Parameters<typeof test>[1]>[0];

const openGroup = async ({ api, router, render, settle }: Context, card: CleanupCardDto) => {
  api.on({ getCleanupDeck: () => ({ json: { cards: [card], nextCursor: null } }) });
  await router.goto(Route.cleanup({ type: 'duplicate' }));
  await render(Page, load);
  await settle();
};

const button = (name: string) => page.getByRole('button', { name, exact: true });

test('a group starts with only the recommended copy kept and keeps the selection', async ({
  api,
  router,
  render,
  settle,
}) => {
  await openGroup({ api, router, render, settle } as Context, groupOf(ids.a, ids.b, ids.c));

  const copies = page.getByTestId('cleanup-group-asset');
  await expect.element(copies.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect.element(copies.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect.element(page.getByText('cleanup_group_recommended')).toBeVisible();

  // Keep a second copy as well: 2 kept, 1 queued, and the kept ones are recorded as kept.
  await copies.nth(2).click();
  await expect.element(copies.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await button('cleanup_group_keep_selected').click();
  await settle();
  expect(api.enqueueCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.b] } });
  expect(api.keepCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.a, ids.c] } });

  // Undo reverts both sides.
  await page.getByRole('button', { name: 'undo' }).first().click();
  await settle();
  expect(api.dequeueCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.b] } });
  expect(api.unkeepCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.a, ids.c] } });
});

test('keep selected is only offered when some copies are kept and some deleted', async ({
  api,
  router,
  render,
  settle,
}) => {
  await openGroup({ api, router, render, settle } as Context, groupOf(ids.a, ids.b));

  await expect.element(button('cleanup_group_keep_selected')).toBeEnabled();
  await button('cleanup_group_select_all').click();
  await expect.element(button('cleanup_group_keep_selected')).toBeDisabled();
  await button('cleanup_group_clear').click();
  await expect.element(page.getByTestId('cleanup-group-asset').nth(0)).toHaveAttribute('aria-pressed', 'false');
  await expect.element(button('cleanup_group_keep_selected')).toBeDisabled();
  await button('cleanup_group_best_only').click();
  await expect.element(page.getByTestId('cleanup-group-asset').nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect.element(button('cleanup_group_keep_selected')).toBeEnabled();
});

test('delete all queues every copy and keep all keeps every copy', async ({ api, router, render, settle }) => {
  api.on({
    getCleanupDeck: () => ({
      json: {
        cards: [groupOf(ids.a, ids.b), { ...groupOf(ids.c, ids.d), duplicateId: ids.other }],
        nextCursor: null,
      },
    }),
  });
  await router.goto(Route.cleanup({ type: 'duplicate' }));
  await render(Page, load);
  await settle();

  await button('cleanup_group_delete_all').click();
  await settle();
  expect(api.enqueueCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.a, ids.b] } });
  expect(api.keepCleanupAssets).not.toHaveBeenCalled();

  await button('cleanup_group_keep_all').click();
  await settle();
  expect(api.keepCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.c, ids.d] } });
});

const firstHelpSection = () =>
  document.querySelector<HTMLElement>('[data-testid="cleanup-help"] section')?.dataset.testid;

test('the help button explains the group choices first on a group card', async ({ api, router, render, settle }) => {
  await openGroup({ api, router, render, settle } as Context, groupOf(ids.a, ids.b));
  await page.getByTestId('cleanup-help-button').click();
  await expect.element(page.getByText('cleanup_help_group_delete_all_detail')).toBeVisible();
  expect(firstHelpSection()).toBe('cleanup-help-group');
  await userEvent.keyboard('{Escape}');
});

test('the start page help explains each place to start', async ({ render }) => {
  await render(Page, load);
  await page.getByTestId('cleanup-help-button').click();
  await expect.element(page.getByText('cleanup_help_start_duplicate_detail')).toBeVisible();
  expect(firstHelpSection()).toBe('cleanup-help-start');
  await userEvent.keyboard('{Escape}');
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

const pointer = (target: EventTarget, type: string, x: number) =>
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 300, pointerId: 1 }));

const swipeLeft = (card: Element) => {
  pointer(card, 'pointerdown', 300);
  pointer(globalThis, 'pointermove', 100);
  pointer(globalThis, 'pointerup', 100);
};

const zoomImage = () => page.getByTestId('cleanup-zoom-image');

test('zooms a photo with keys and buttons and loads the original while zoomed', async ({
  api,
  router,
  render,
  settle,
}) => {
  api.on({ getCleanupDeck: () => ({ json: { cards: [single(ids.a), single(ids.b)], nextCursor: null } }) });
  await router.goto(Route.cleanup({ type: 'day', value: '2020-01-01' }));
  await render(Page, load);
  await settle();

  await expect.element(zoomImage()).toHaveAttribute('src', expect.stringContaining('size=preview'));
  await expect.element(page.getByRole('button', { name: 'zoom_out' })).toBeDisabled();

  await userEvent.keyboard('+');
  await expect.element(zoomImage()).toHaveStyle({ transform: 'matrix(1.5, 0, 0, 1.5, 0, 0)' });
  await expect.element(zoomImage()).toHaveAttribute('src', expect.stringContaining('/original'));

  await page.getByRole('button', { name: 'zoom_in' }).click();
  await expect.element(zoomImage()).toHaveStyle({ transform: 'matrix(2.25, 0, 0, 2.25, 0, 0)' });
  await page.getByRole('button', { name: 'zoom_out' }).click();
  await userEvent.keyboard('0');
  await expect.element(zoomImage()).toHaveStyle({ transform: 'matrix(1, 0, 0, 1, 0, 0)' });
  await expect.element(zoomImage()).toHaveAttribute('src', expect.stringContaining('size=preview'));

  await userEvent.keyboard('+');
  await userEvent.keyboard('{ArrowUp}');
  await expect.element(page.getByTestId('cleanup-card')).toHaveAccessibleName(`${ids.b}.jpg`);
  await expect.element(zoomImage()).toHaveStyle({ transform: 'matrix(1, 0, 0, 1, 0, 0)' });
});

test('dragging pans a zoomed photo instead of swiping, and double-tap toggles zoom', async ({
  api,
  router,
  render,
  settle,
}) => {
  api.on({ getCleanupDeck: () => ({ json: { cards: [single(ids.a), single(ids.b)], nextCursor: null } }) });
  await router.goto(Route.cleanup({ type: 'day', value: '2020-01-01' }));
  await render(Page, load);
  await settle();
  const card = page.getByTestId('cleanup-card').element();

  pointer(card, 'pointerdown', 300);
  pointer(globalThis, 'pointerup', 300);
  pointer(card, 'pointerdown', 300);
  pointer(globalThis, 'pointerup', 300);
  await expect.element(zoomImage()).toHaveStyle({ transform: 'matrix(2.5, 0, 0, 2.5, 0, 0)' });

  swipeLeft(card);
  await settle();
  expect(api.enqueueCleanupAssets).not.toHaveBeenCalled();
  await expect.element(page.getByTestId('cleanup-card')).toHaveAccessibleName(`${ids.a}.jpg`);
  const transform = getComputedStyle(zoomImage().element()).transform;
  expect(transform).not.toBe('matrix(2.5, 0, 0, 2.5, 0, 0)');

  pointer(card, 'pointerdown', 300);
  pointer(globalThis, 'pointerup', 300);
  pointer(card, 'pointerdown', 300);
  pointer(globalThis, 'pointerup', 300);
  await expect.element(zoomImage()).toHaveStyle({ transform: 'matrix(1, 0, 0, 1, 0, 0)' });

  swipeLeft(card);
  await settle();
  expect(api.enqueueCleanupAssets).toHaveBeenCalledWith({ body: { ids: [ids.a] } });
  await expect.element(page.getByTestId('cleanup-card')).toHaveAccessibleName(`${ids.b}.jpg`);
});
