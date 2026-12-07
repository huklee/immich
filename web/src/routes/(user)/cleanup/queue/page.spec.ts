import { test } from '#test/unit/fixtures.ts';
import { AssetTypeEnum, CleanupQueueStatus, type CleanupQueueItemDto } from '@immich/sdk';
import { expect } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import Page from './+page.svelte';
import { load } from './+page.ts';

const item = (assetId: string, overrides: Partial<CleanupQueueItemDto> = {}): CleanupQueueItemDto => ({
  assetId,
  queuedAt: '2026-12-06T00:00:00.000Z',
  status: CleanupQueueStatus.Pending,
  attempts: 0,
  error: null,
  originalFileName: `${assetId}.jpg`,
  localDateTime: '2020-01-01T10:00:00.000Z',
  type: AssetTypeEnum.Image,
  fileSize: 1024,
  ...overrides,
});

const a = '00000000-0000-4000-8000-00000000000a';
const b = '00000000-0000-4000-8000-00000000000b';
const c = '00000000-0000-4000-8000-00000000000c';

test('lists queued items with status, next run and dry-run notice', async ({ api, render }) => {
  api.on({
    getCleanupQueue: () => ({
      json: {
        items: [item(a), item(b, { status: CleanupQueueStatus.Failed, attempts: 3, error: 'not found' })],
        nextRunAt: '2026-12-06T06:00:00.000Z',
        dryRun: true,
      },
    }),
  });

  await render(Page, load);

  await expect.element(page.getByTestId('cleanup-queue-item')).toHaveLength(2);
  await expect.element(page.getByText('not found')).toBeVisible();
  await expect.element(page.getByText('cleanup_dry_run_notice')).toBeVisible();
  await expect.element(page.getByTestId('cleanup-next-run')).toBeVisible();
});

test('cancels one item or all items', async ({ api, render, settle }) => {
  api.on({ getCleanupQueue: () => ({ json: { items: [item(a), item(b)], nextRunAt: null, dryRun: false } }) });

  await render(Page, load);

  await page.getByRole('button', { name: 'cancel', exact: true }).first().click();
  await settle();
  expect(api.dequeueCleanupAssets).toHaveBeenCalledWith({ body: { ids: [a] } });

  await page.getByRole('button', { name: 'cleanup_cancel_all' }).click();
  await settle();
  expect(api.dequeueCleanupAssets).toHaveBeenCalledWith({ body: { ids: [a, b] } });
  await expect.element(page.getByText('cleanup_dry_run_notice')).not.toBeInTheDocument();
});

test('shows an empty queue', async ({ render }) => {
  await render(Page, load);
  await expect.element(page.getByText('cleanup_queue_empty')).toBeVisible();
});

test('deletes now after confirmation', async ({ api, app, render, settle }) => {
  api.on({ getCleanupQueue: () => ({ json: { items: [item(a)], nextRunAt: null, dryRun: false } }) });

  await render(Page, load);

  await page.getByRole('button', { name: 'cleanup_delete_now' }).click();
  await app.cancelButton.click();
  await settle();
  expect(api.runCleanup).not.toHaveBeenCalled();

  api.on({
    getCleanupQueue: () => ({
      json: { items: [item(a, { status: CleanupQueueStatus.Due })], nextRunAt: null, dryRun: false },
    }),
  });
  await page.getByRole('button', { name: 'cleanup_delete_now' }).click();
  await app.dialogButton('delete').click();
  await settle();
  expect(api.runCleanup).toHaveBeenCalledWith({ body: {} });
  expect(api.dequeueCleanupAssets).not.toHaveBeenCalled();
  await expect.element(page.getByText('cleanup_queue_status_due', { exact: false })).toBeVisible();
});

test('hides delete now from non-admins', async ({ api, data, render }) => {
  data.user.isAdmin = false;
  api.on({ getCleanupQueue: () => ({ json: { items: [item(a)], nextRunAt: null, dryRun: false } }) });

  await render(Page, load);

  await expect.element(page.getByTestId('cleanup-queue-item')).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'cleanup_delete_now' })).not.toBeInTheDocument();
});

test('shows Google progress while items are due', async ({ api, render }) => {
  api.on({
    getCleanupQueue: () => ({
      json: { items: [item(a, { status: CleanupQueueStatus.Due }), item(b)], nextRunAt: null, dryRun: false },
    }),
  });

  await render(Page, load);

  await expect.element(page.getByTestId('cleanup-google-progress')).toBeVisible();
});

test('hides Google progress when nothing is due', async ({ api, render }) => {
  api.on({ getCleanupQueue: () => ({ json: { items: [item(a)], nextRunAt: null, dryRun: false } }) });

  await render(Page, load);

  await expect.element(page.getByTestId('cleanup-queue-item')).toBeVisible();
  await expect.element(page.getByTestId('cleanup-google-progress')).not.toBeInTheDocument();
});

test('deletes only the selected items and skips items already in progress', async ({ api, app, render, settle }) => {
  api.on({
    getCleanupQueue: () => ({
      json: { items: [item(a), item(b), item(c, { status: CleanupQueueStatus.Due })], nextRunAt: null, dryRun: false },
    }),
  });

  await render(Page, load);

  await expect.element(page.getByRole('checkbox', { name: `${c}.jpg` })).toBeDisabled();
  await page.getByRole('checkbox', { name: `${b}.jpg` }).click();
  await page.getByRole('button', { name: 'cleanup_delete_selected_now' }).click();
  await app.dialogButton('delete').click();
  await settle();

  expect(api.runCleanup).toHaveBeenCalledWith({ body: { ids: [b] } });
  await expect.element(page.getByRole('button', { name: 'cleanup_delete_now', exact: true })).toBeVisible();
});

test('select all picks every pending item', async ({ api, app, render, settle }) => {
  api.on({
    getCleanupQueue: () => ({
      json: { items: [item(a), item(b), item(c, { status: CleanupQueueStatus.Due })], nextRunAt: null, dryRun: false },
    }),
  });

  await render(Page, load);

  await page.getByRole('checkbox', { name: 'select_all' }).click();
  await page.getByRole('button', { name: 'cleanup_delete_selected_now' }).click();
  await app.dialogButton('delete').click();
  await settle();

  expect(api.runCleanup).toHaveBeenCalledWith({ body: { ids: [a, b] } });
});

test('turns dry run off only after confirmation and back on without one', async ({ api, app, render, settle }) => {
  api.on({ getCleanupQueue: () => ({ json: { items: [item(a)], nextRunAt: null, dryRun: true } }) });

  await render(Page, load);

  const toggle = page.getByRole('switch');
  await toggle.click();
  await app.cancelButton.click();
  await settle();
  expect(api.updateAdminConfig).not.toHaveBeenCalled();
  await expect.element(toggle).toBeChecked();

  await toggle.click();
  await app.dialogButton('cleanup_dry_run_off').click();
  await settle();
  expect(api.updateAdminConfig).toHaveBeenCalledWith({
    body: expect.objectContaining({ cleanup: expect.objectContaining({ dryRun: false }) }),
  });
});

test('turns dry run on without confirmation', async ({ api, data, render, settle }) => {
  data.adminConfig = { ...data.adminConfig, cleanup: { ...data.adminConfig.cleanup, dryRun: false } };
  api.on({ getCleanupQueue: () => ({ json: { items: [item(a)], nextRunAt: null, dryRun: false } }) });

  await render(Page, load);

  await page.getByRole('switch').click();
  await settle();
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  expect(api.updateAdminConfig).toHaveBeenCalledWith({
    body: expect.objectContaining({ cleanup: expect.objectContaining({ dryRun: true }) }),
  });
});

test('hides the dry run switch from non-admins', async ({ api, data, render }) => {
  data.user.isAdmin = false;
  api.on({ getCleanupQueue: () => ({ json: { items: [item(a)], nextRunAt: null, dryRun: true } }) });

  await render(Page, load);

  await expect.element(page.getByText('cleanup_dry_run_notice')).toBeVisible();
  await expect.element(page.getByRole('switch')).not.toBeInTheDocument();
});

test('the help button explains the queue first', async ({ render }) => {
  await render(Page, load);
  await page.getByTestId('cleanup-help-button').click();
  await expect.element(page.getByText('cleanup_help_queue_retry_detail')).toBeVisible();
  expect(document.querySelector<HTMLElement>('[data-testid="cleanup-help"] section')?.dataset.testid).toBe(
    'cleanup-help-queue',
  );
  await userEvent.keyboard('{Escape}');
});
