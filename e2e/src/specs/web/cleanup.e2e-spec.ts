import { LoginResponseDto } from '@immich/sdk';
import { expect, test } from '@playwright/test';
import { utils } from 'src/utils.js';

const at = (iso: string) => ({ fileCreatedAt: iso, fileModifiedAt: iso });

test.describe('Cleanup', () => {
  let admin: LoginResponseDto;

  test.beforeAll(async () => {
    utils.initSdk();
    await utils.resetDatabase();
    admin = await utils.adminSetup();
    for (const hour of ['10', '11', '12']) {
      await utils.createAsset(admin.accessToken, at(`2019-08-14T${hour}:00:00.000Z`));
    }
    await utils.waitForQueueFinish(admin.accessToken, 'thumbnailGeneration');
  });

  test('swipe to queue, undo, keep, then cancel from the queue page', async ({ page, context }) => {
    await utils.setAuthCookies(context, admin.accessToken);
    await page.goto('/cleanup');

    await page.getByTestId('cleanup-scope-day').click();
    const card = page.getByTestId('cleanup-card');
    await expect(card).toBeVisible();
    const first = await card.getAttribute('data-asset-id');

    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 200, box.y + box.height / 2, { steps: 10 });
    await page.mouse.up();
    await expect(card).not.toHaveAttribute('data-asset-id', first!);

    await page.keyboard.press('Backspace');
    await expect(card).toHaveAttribute('data-asset-id', first!);

    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    await expect(page.getByText('Nothing left to clean up here')).toBeVisible();

    await page.getByRole('link', { name: 'Deletion queue' }).click();
    await expect(page.getByTestId('cleanup-queue-item')).toHaveCount(1);
    await expect(page.getByText('Dry run: scheduled runs only log what they would delete')).toBeVisible();

    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByText('The deletion queue is empty')).toBeVisible();
  });

  test('the sidebar links to the cleanup page', async ({ page, context }) => {
    await utils.setAuthCookies(context, admin.accessToken);
    await page.goto('/photos');
    await page.getByRole('link', { name: 'Cleanup' }).first().click();
    await expect(page).toHaveURL(/\/cleanup$/);
  });
});
