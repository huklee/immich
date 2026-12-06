import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { parseItem, selectors, shortcuts, urls, type TimelineItem } from './selectors.ts';

export class LoginRequiredError extends Error {
  constructor() {
    super('Google login required');
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class GooglePhotos {
  private page: Page;
  private base: string;
  private delayMs: number;

  constructor(page: Page, base: string, delayMs: number) {
    this.page = page;
    this.base = base;
    this.delayMs = delayMs;
  }

  private async open(url: string) {
    await this.page.goto(url, { waitUntil: 'domcontentloaded' });
    if (urls.isLogin(this.page.url())) {
      throw new LoginRequiredError();
    }
  }

  async isLoggedIn() {
    try {
      await this.open(urls.home(this.base));
      return true;
    } catch (error) {
      if (error instanceof LoginRequiredError) {
        return false;
      }
      throw error;
    }
  }

  async listSince(cutoff: Date, maxStaleScrolls = 8): Promise<TimelineItem[]> {
    await this.open(urls.home(this.base));
    await this.page.waitForSelector(selectors.timelineItem, { timeout: 30_000 });
    const seen = new Map<string, TimelineItem>();
    let stale = 0;
    while (stale < maxStaleScrolls) {
      const found = await this.page.$$eval(selectors.timelineItem, (links) =>
        links.map((link) => [link.getAttribute('href'), link.getAttribute('aria-label')] as const),
      );
      const before = seen.size;
      let reachedCutoff = false;
      for (const [href, label] of found) {
        const item = parseItem(href, label);
        if (!item) {
          continue;
        }
        if (item.takenAt < cutoff) {
          reachedCutoff = true;
          continue;
        }
        seen.set(item.id, item);
      }
      if (reachedCutoff) {
        break;
      }
      stale = seen.size === before ? stale + 1 : 0;
      await this.page.mouse.wheel(0, 2500);
      await sleep(this.delayMs);
    }
    return [...seen.values()].toSorted((a, b) => b.takenAt.getTime() - a.takenAt.getTime());
  }

  async download(id: string, dir: string): Promise<string[]> {
    await this.open(urls.photo(this.base, id));
    if (await this.page.locator(selectors.missing).count()) {
      throw new Error(`Google item ${id} not found`);
    }
    await sleep(this.delayMs);
    const [download] = await Promise.all([
      this.page.waitForEvent('download', { timeout: 120_000 }),
      this.page.keyboard.press(shortcuts.download),
    ]);
    const target = mkdtempSync(join(dir, `${id}-`));
    const file = join(target, download.suggestedFilename());
    await download.saveAs(file);
    if (!file.toLowerCase().endsWith('.zip')) {
      return [file];
    }
    execFileSync('unzip', ['-qq', '-o', file, '-d', target]);
    rmSync(file);
    return readdirSync(target, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));
  }

  async exists(id: string) {
    await this.open(urls.photo(this.base, id));
    await sleep(this.delayMs);
    return (await this.page.locator(selectors.missing).count()) === 0;
  }

  async delete(id: string) {
    if (!(await this.exists(id))) {
      throw new Error(`Google item ${id} not found`);
    }
    await this.page.keyboard.press(shortcuts.delete);
    const confirm = this.page.locator(selectors.confirmDelete).first();
    await confirm.waitFor({ state: 'visible', timeout: 15_000 });
    await confirm.click();
    await this.page.waitForURL((url) => !url.pathname.includes(`/photo/${id}`), { timeout: 30_000 });
  }
}
