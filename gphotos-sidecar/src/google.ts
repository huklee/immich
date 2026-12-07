import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { parseItem, selectors, shortcuts, urls, type TimelineItem } from './selectors.ts';

export class NotFoundError extends Error {}

export class LoginRequiredError extends Error {
  constructor() {
    super('Google login required');
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const muteMedia = () => {
  const mute = (event: Event) => {
    if (event.target instanceof HTMLMediaElement) {
      event.target.muted = true;
    }
  };
  for (const type of ['play', 'playing', 'loadedmetadata']) {
    document.addEventListener(type, mute, true);
  }
  for (const media of document.querySelectorAll('video, audio')) {
    (media as HTMLMediaElement).muted = true;
  }
};

export class GooglePhotos {
  private page: Page;
  private base: string;
  private delayMs: number;
  private muted?: Promise<void>;

  constructor(page: Page, base: string, delayMs: number) {
    this.page = page;
    this.base = base;
    this.delayMs = delayMs;
  }

  private mute() {
    this.muted ??= Promise.all([this.page.addInitScript(muteMedia), this.page.evaluate(muteMedia).catch(() => {})]).then(() => {});
    return this.muted;
  }

  private async open(url: string) {
    await this.mute();
    await this.page.goto(url, { waitUntil: 'commit', timeout: 60_000 });
    if (urls.isLogin(this.page.url())) {
      throw new LoginRequiredError();
    }
    await this.page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => {});
  }

  private async showPhoto(id: string, maxHops = 10) {
    await this.mute();
    if (this.page.url().includes('/photo/')) {
      for (let hop = 0; hop < maxHops; hop++) {
        const before = this.page.url();
        await this.page.keyboard.press('ArrowRight');
        const moved = await this.page
          .waitForURL((url) => url.href !== before && url.pathname.includes('/photo/'), { timeout: 5000 })
          .then(() => true, () => false);
        if (!moved) {
          break;
        }
        if (this.page.url().includes(`/photo/${id}`)) {
          return;
        }
      }
    }
    await this.open(urls.photo(this.base, id));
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

  async listSince(cutoff: Date, maxStaleScrolls = 8, onProgress?: (seen: number) => void): Promise<TimelineItem[]> {
    await this.open(urls.home(this.base));
    await this.page.waitForSelector(selectors.timelineItem, { state: 'attached', timeout: 60_000 });
    const { width, height } = await this.page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    await this.page.mouse.move(width / 2, height / 2);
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
      onProgress?.(seen.size);
      await this.page.mouse.wheel(0, 2500);
      await sleep(this.delayMs);
    }
    return [...seen.values()].toSorted((a, b) => b.takenAt.getTime() - a.takenAt.getTime());
  }

  async download(id: string, dir: string, fresh = false): Promise<string[]> {
    await (fresh ? this.open(urls.photo(this.base, id)) : this.showPhoto(id));
    if (await this.page.locator(selectors.missing).count()) {
      throw new Error(`Google item ${id} not found`);
    }
    await sleep(this.delayMs);
    const target = mkdtempSync(join(dir, `${id}-`));
    // Playwright's own download capture loses files on a Chrome it did not launch; let Chrome write to `target` directly.
    const cdp = await this.page.context().browser()!.newBrowserCDPSession();
    let file: string;
    let timer: NodeJS.Timeout | undefined;
    try {
      await cdp.send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: target, eventsEnabled: true });
      let name = '';
      const finished = new Promise<{ guid: string; state: string }>((resolve) => {
        timer = setTimeout(() => resolve({ guid: '', state: 'timed out' }), 120_000);
        cdp.on('Browser.downloadWillBegin', (event) => (name = event.suggestedFilename));
        cdp.on('Browser.downloadProgress', (event) => event.state !== 'inProgress' && resolve(event));
      });
      await this.page.keyboard.press(shortcuts.download);
      const result = await finished;
      if (result.state !== 'completed') {
        throw new Error(`Download of ${id} ${result.state}`);
      }
      renameSync(join(target, result.guid), join(target, name));
      file = join(target, name);
    } finally {
      clearTimeout(timer);
      await cdp.detach();
    }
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
      throw new NotFoundError(`Google item ${id} not found`);
    }
    await this.page.keyboard.press(shortcuts.delete);
    const confirm = this.page.locator(selectors.confirmDelete).first();
    await confirm.waitFor({ state: 'visible', timeout: 15_000 });
    await confirm.click();
    await this.page.waitForURL((url) => !url.pathname.includes(`/photo/${id}`), { timeout: 30_000 });
  }
}
