import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { chromium, type Browser } from 'playwright-core';
import { serialize } from '../src/chrome.ts';
import { deleteDue } from '../src/cleanup.ts';
import { defaults, syncCutoff } from '../src/config.ts';
import { GooglePhotos, LoginRequiredError } from '../src/google.ts';
import { Immich } from '../src/immich.ts';
import { parseItem, urls } from '../src/selectors.ts';
import type { State } from '../src/state.ts';
import { parseRange, pruneOutside, rangeBounds, syncRecent, toDay } from '../src/sync.ts';
import { dailyStats, squarify } from '../src/treemap.ts';
import { startFakeGoogle, startFakeImmich } from './fakes.ts';

describe('parseItem', () => {
  it('reads id, capture time and type from a timeline link', () => {
    assert.deepEqual(parseItem('./photo/AF1Qip-abc_1', 'Photo - Landscape - Dec 4, 2026, 7:41:15 PM'), {
      id: 'AF1Qip-abc_1',
      takenAt: new Date('Dec 4, 2026, 7:41:15 PM'),
      video: false,
    });
  });

  it('accepts labels without orientation and narrow no-break spaces', () => {
    const item = parseItem('https://photos.google.com/photo/X1', 'Video - Nov 3, 2026, 9:05:00 AM');
    assert.equal(item?.video, true);
    assert.equal(item?.takenAt.getMonth(), 10);
    assert.equal(item?.takenAt.getHours(), 9);
  });

  it('ignores links that are not photos', () => {
    assert.equal(parseItem('./album/123', 'Album - Trip'), null);
    assert.equal(parseItem(null, null), null);
  });
});

describe('urls.isLogin', () => {
  it('detects the sign-in and logged-out landing pages', () => {
    assert.equal(urls.isLogin('https://accounts.google.com/v3/signin/identifier?continue=x'), true);
    assert.equal(urls.isLogin('https://www.google.com/photos/about/?hl=en'), true);
    assert.equal(urls.isLogin('https://photos.google.com/?hl=en'), false);
  });
});

describe('syncCutoff', () => {
  it('defaults to the last 365 days', () => {
    const now = new Date('2026-12-06T00:00:00Z');
    assert.deepEqual(syncCutoff(defaults, now), new Date('2025-12-06T00:00:00Z'));
  });

  it('uses an explicit start date', () => {
    assert.deepEqual(syncCutoff({ syncFrom: '2026-01-01', syncDays: 365 }), new Date('2026-01-01'));
  });
});

describe('sync range', () => {
  it('accepts a start day with an optional end day and rejects anything else', () => {
    assert.deepEqual(parseRange({ from: '2025-01-01' }), { from: '2025-01-01' });
    assert.deepEqual(parseRange({ from: '2025-01-01', to: '' }), { from: '2025-01-01' });
    assert.deepEqual(parseRange({ from: '2025-01-01', to: '2025-06-30' }), { from: '2025-01-01', to: '2025-06-30' });
    for (const bad of [undefined, {}, { from: '2025-1-1' }, { from: '2025-13-40' }, { from: 5 }, { from: '2025-06-30', to: '2025-01-01' }, { from: '2025-01-01', to: 'x' }]) {
      assert.throws(() => parseRange(bad));
    }
  });

  it('turns days into a local-midnight window with an exclusive end', () => {
    const { from, until } = rangeBounds({ from: '2025-01-01', to: '2025-01-31' });
    assert.equal(from.getTime(), new Date(2025, 0, 1).getTime());
    assert.equal(until?.getTime(), new Date(2025, 1, 1).getTime());
    assert.equal(rangeBounds({ from: '2025-01-01' }).until, undefined);
    assert.equal(toDay(new Date(2025, 0, 9, 23, 59)), '2025-01-09');
  });
});

describe('treemap', () => {
  it('sums Google items per local day with exact Immich sizes and estimates for the rest', () => {
    const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);
    const stats = dailyStats(
      [
        { id: 'g1', takenAt: at(2025, 3, 31), video: false },
        { id: 'g2', takenAt: at(2025, 3, 31), video: false },
        { id: 'g3', takenAt: at(2024, 12, 1), video: true },
        { id: 'g4', takenAt: at(2024, 12, 1), video: false },
        { id: 'g5', takenAt: at(2024, 12, 1), video: true },
      ],
      { g1: 'a1', g3: 'a3', g4: 'gone' },
      new Map([
        ['a1', 100],
        ['a3', 1000],
      ]),
    );
    assert.deepEqual(stats, [
      // g4 was imported but is no longer in Immich (trashed), so it is estimated like the rest.
      { day: '2024-12-01', count: 3, videos: 2, imported: 1, bytes: 1000 + 100 + 1000, estimated: 2 },
      { day: '2025-03-31', count: 2, videos: 0, imported: 1, bytes: 100 + 100, estimated: 1 },
    ]);
  });

  it('tiles the whole box with areas in proportion and no overlaps', () => {
    const values = [500, 3, 120, 60, 60, 1, 900, 45];
    const rects = squarify(values, 10, 20, 640, 384);
    const total = values.reduce((a, b) => a + b, 0);
    let area = 0;
    for (const [i, r] of rects.entries()) {
      assert.ok(Math.abs(r.w * r.h - (values[i] / total) * 640 * 384) < 1e-6, `area of ${i}`);
      assert.ok(r.x >= 10 - 1e-9 && r.y >= 20 - 1e-9 && r.x + r.w <= 650 + 1e-6 && r.y + r.h <= 404 + 1e-6, `inside: ${i}`);
      for (const q of rects.slice(i + 1)) {
        const overlap = Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x) > 1e-6 && Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y) > 1e-6;
        assert.ok(!overlap, `no overlap with ${i}`);
      }
      area += r.w * r.h;
    }
    assert.ok(Math.abs(area - 640 * 384) < 1e-6);
    // Squarified, not sliced: the textbook example (Bruls et al.) stays under 1:3.
    assert.ok(squarify([6, 6, 4, 3, 2, 2, 1], 0, 0, 6, 4).every((r) => Math.max(r.w / r.h, r.h / r.w) < 3));
  });

  it('works as plain JS once inlined into the status page', () => {
    const inlined = new Function(`return ${squarify.toString()}`)() as typeof squarify;
    assert.deepEqual(inlined([1, 1], 0, 0, 2, 1), squarify([1, 1], 0, 0, 2, 1));
  });
});

describe('sidecar against fake Google Photos and Immich', () => {
  let launched: Browser;
  let browser: Browser;
  const recent = new Date();
  const label = (date: Date, kind = 'Photo') =>
    `${kind} - Landscape - ${date.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })}`;

  before(async () => {
    // Same path as production: drive the default profile of a Chrome reached over CDP.
    launched = await chromium.launch({ executablePath: defaults.chromePath, headless: true, args: ['--remote-debugging-port=9556'] });
    browser = await chromium.connectOverCDP('http://127.0.0.1:9556');
  });

  after(async () => {
    await browser.close();
    await launched.close();
  });

  const setup = async () => {
    const google = await startFakeGoogle([
      { id: 'new1', label: label(new Date(recent.getTime() - 60_000)) },
      { id: 'live2', label: label(new Date(recent.getTime() - 120_000)), zip: true },
      { id: 'old3', label: label(new Date('2020-01-01T10:00:00')) },
    ]);
    const immich = await startFakeImmich();
    const page = await browser.contexts()[0].newPage();
    const state: State = { imported: {}, loginRequired: false };
    const log: Record<string, unknown>[] = [];
    return {
      google,
      immich,
      state,
      log,
      page,
      driver: new GooglePhotos(page, google.url, 0),
      client: new Immich(immich.url, 'test-key'),
      close: async () => {
        await page.close();
        google.close();
        immich.close();
      },
    };
  };

  it('imports items newer than the cutoff, unzips live photos and records the Google id', async () => {
    const t = await setup();
    try {
      const summary = await syncRecent({
        google: t.driver,
        immich: t.client,
        state: t.state,
        save: () => {},
        log: (entry) => t.log.push(entry),
        cutoff: new Date(recent.getTime() - 24 * 60 * 60 * 1000),
        limit: 10,
        downloadDir: mkdtempSync(join(tmpdir(), 'sidecar-')),
        googleBase: t.google.url,
      });

      assert.deepEqual(summary, { found: 2, pending: 0, ok: 2, failed: 0, stopped: false });
      assert.deepEqual(t.google.state.downloads.toSorted(), ['live2', 'new1']);
      assert.deepEqual(t.google.state.photoLoads, ['direct', 'arrow'], 'only the first photo is opened by URL');
      assert.deepEqual(
        t.immich.state.uploads.map(({ deviceAssetId, fileName }) => `${deviceAssetId}:${fileName}`).toSorted(),
        ['live2:live2.HEIC', 'live2:live2.MOV', 'new1:new1.jpg'],
      );
      assert.equal(t.immich.state.metadata.length, 2);
      assert.deepEqual(t.immich.state.metadata.map(({ key }) => key), ['gphotos', 'gphotos']);
      assert.deepEqual(Object.keys(t.state.imported).toSorted(), ['live2', 'new1']);
      assert.ok(t.immich.state.apiKeys.has('test-key'));

      const again = await syncRecent({
        google: t.driver,
        immich: t.client,
        state: t.state,
        save: () => {},
        log: () => {},
        cutoff: new Date(recent.getTime() - 24 * 60 * 60 * 1000),
        limit: 10,
        downloadDir: mkdtempSync(join(tmpdir(), 'sidecar-')),
        googleBase: t.google.url,
      });
      assert.equal(again.ok, 0);
      assert.equal(t.google.state.downloads.length, 2);
    } finally {
      await t.close();
    }
  });

  const syncWith = (t: Awaited<ReturnType<typeof setup>>, cutoff: Date, until?: Date) =>
    syncRecent({
      google: t.driver,
      immich: t.client,
      state: t.state,
      save: () => {},
      log: () => {},
      cutoff,
      until,
      limit: 10,
      downloadDir: mkdtempSync(join(tmpdir(), 'sidecar-')),
      googleBase: t.google.url,
    });

  it('imports only photos inside a window with an end date', async () => {
    const t = await setup();
    try {
      const summary = await syncWith(t, new Date('2019-01-01T00:00:00'), new Date('2021-01-01T00:00:00'));
      assert.deepEqual(summary, { found: 1, pending: 0, ok: 1, failed: 0, stopped: false });
      assert.deepEqual(Object.keys(t.state.imported), ['old3']);
    } finally {
      await t.close();
    }
  });

  it('trashes imported photos outside the window in Immich only, and restores them when back in range', async () => {
    const t = await setup();
    try {
      await syncWith(t, new Date('2019-01-01T00:00:00'));
      assert.deepEqual(Object.keys(t.state.imported).toSorted(), ['live2', 'new1', 'old3']);
      const old = t.state.imported.old3;
      // A photo that did not come from the sidecar is never touched.
      t.immich.state.assets.set('phone-1', { deviceAssetId: 'phone', fileCreatedAt: '2018-05-05T00:00:00.000Z', trashed: false });

      const removed = await pruneOutside({
        immich: t.client,
        state: t.state,
        save: () => {},
        log: (entry) => t.log.push(entry),
        range: { from: toDay(new Date(recent.getTime() - 24 * 60 * 60 * 1000)) },
      });

      assert.equal(removed, 1);
      assert.deepEqual(t.immich.state.trashed, [old]);
      assert.deepEqual(t.immich.state.dequeued, [old], 'out of the deletion queue so it never becomes a Google delete');
      assert.deepEqual(Object.keys(t.state.imported).toSorted(), ['live2', 'new1']);
      assert.deepEqual(t.google.state.deleted, [], 'Google Photos is untouched');
      assert.equal(t.immich.state.assets.get('phone-1')!.trashed, false);

      await syncWith(t, new Date('2019-01-01T00:00:00'));
      assert.deepEqual(t.immich.state.restored, [old]);
      assert.equal(t.state.imported.old3, old);
      assert.equal(t.immich.state.assets.get(old)!.trashed, false);
    } finally {
      await t.close();
    }
  });

  it('reads every live asset with its taken date and file size for the treemap', async () => {
    const t = await setup();
    try {
      await syncWith(t, new Date('2019-01-01T00:00:00'));
      t.immich.state.assets.set('phone-1', { deviceAssetId: 'phone', fileCreatedAt: '2018-05-05T00:00:00.000Z', trashed: false, bytes: 7 });
      t.immich.state.assets.set('gone-1', { deviceAssetId: 'gone', fileCreatedAt: '2018-05-05T00:00:00.000Z', trashed: true, bytes: 9 });
      const assets = await t.client.assetSizes();
      assert.equal(assets.length, t.immich.state.assets.size - 1, 'trashed assets are left out');
      assert.ok(assets.every(({ bytes }) => bytes > 0));
      const sizes = new Map(assets.map(({ id, bytes }) => [id, bytes]));
      // The full timeline read behind the per-period view: everything, with progress.
      const progress: number[] = [];
      const items = await t.driver.listSince(new Date(0), 2, (seen) => progress.push(seen));
      assert.equal(items.length, 3);
      assert.equal(progress.at(-1), 3);
      const stats = dailyStats(items, t.state.imported, sizes);
      assert.equal(stats.reduce((n, d) => n + d.count, 0), 3);
      assert.equal(stats.reduce((n, d) => n + d.imported, 0), 3);
      assert.equal(stats.reduce((n, d) => n + d.estimated, 0), 0);
      assert.ok(stats.every((d) => d.bytes > 0));
    } finally {
      await t.close();
    }
  });

  it('keeps photos inside a closed window and trashes both sides of it', async () => {
    const t = await setup();
    try {
      await syncWith(t, new Date('2019-01-01T00:00:00'));
      const removed = await pruneOutside({
        immich: t.client,
        state: t.state,
        save: () => {},
        log: () => {},
        range: { from: '2019-06-01', to: '2020-06-01' },
      });
      assert.equal(removed, 2);
      assert.deepEqual(Object.keys(t.state.imported), ['old3']);
    } finally {
      await t.close();
    }
  });

  it('steps past already imported photos with the arrow key instead of reloading', async () => {
    const t = await setup();
    try {
      t.state.imported = { live2: 'asset-x' };
      const summary = await syncRecent({
        google: t.driver,
        immich: t.client,
        state: t.state,
        save: () => {},
        log: () => {},
        cutoff: new Date('2019-01-01'),
        limit: 10,
        downloadDir: mkdtempSync(join(tmpdir(), 'sidecar-')),
        googleBase: t.google.url,
      });
      assert.deepEqual(summary, { found: 3, pending: 0, ok: 2, failed: 0, stopped: false });
      assert.deepEqual(t.google.state.downloads, ['new1', 'old3']);
      assert.deepEqual(t.google.state.photoLoads, ['direct', 'arrow', 'arrow']);
    } finally {
      await t.close();
    }
  });

  it('mutes videos on every Google Photos page it opens, including reloads', async () => {
    const t = await setup();
    try {
      const dir = mkdtempSync(join(tmpdir(), 'sidecar-'));
      await t.driver.download('new1', dir);
      assert.equal(await t.page.title(), 'muted');
      await t.driver.download('live2', dir);
      assert.deepEqual(t.google.state.photoLoads, ['direct', 'arrow']);
      assert.equal(await t.page.title(), 'muted', 'a fully reloaded page is muted too');
      await t.driver.download('old3', dir, true);
      assert.equal(await t.page.title(), 'muted');
    } finally {
      await t.close();
    }
  });

  it('respects the per-run limit', async () => {
    const t = await setup();
    try {
      const summary = await syncRecent({
        google: t.driver,
        immich: t.client,
        state: t.state,
        save: () => {},
        log: () => {},
        cutoff: new Date('2019-01-01'),
        limit: 1,
        downloadDir: mkdtempSync(join(tmpdir(), 'sidecar-')),
        googleBase: t.google.url,
      });
      assert.deepEqual(summary, { found: 3, pending: 2, ok: 1, failed: 0, stopped: false });
      assert.deepEqual(t.google.state.downloads, ['new1']);
    } finally {
      await t.close();
    }
  });

  it('stops before downloading when the disk is nearly full', async () => {
    const t = await setup();
    try {
      const summary = await syncRecent({
        google: t.driver,
        immich: t.client,
        state: t.state,
        save: () => {},
        log: (entry) => t.log.push(entry),
        cutoff: new Date('2019-01-01'),
        limit: 10,
        minFreeBytes: Number.MAX_SAFE_INTEGER,
        downloadDir: mkdtempSync(join(tmpdir(), 'sidecar-')),
        googleBase: t.google.url,
      });
      assert.deepEqual(summary, { found: 3, pending: 3, ok: 0, failed: 0, stopped: true });
      assert.deepEqual(t.google.state.downloads, []);
      assert.equal(t.log.at(-1)?.reason, 'low disk space');
    } finally {
      await t.close();
    }
  });

  it('deletes due items in Google Photos and reports results', async () => {
    const t = await setup();
    try {
      t.state.imported = { new1: 'asset-a' };
      t.immich.state.metadata.push({ assetId: 'asset-b', key: 'gphotos', value: { id: 'live2' } });
      t.immich.state.due = [
        { assetId: 'asset-a', originalFileName: 'a.jpg' },
        { assetId: 'asset-b', originalFileName: 'b.jpg' },
        { assetId: 'asset-c', originalFileName: 'c.jpg' },
      ];

      const summary = await deleteDue({
        google: t.driver,
        immich: t.client,
        state: t.state,
        log: (entry) => t.log.push(entry),
        maxConsecutiveFailures: 5,
      });

      assert.deepEqual(summary, { dryRun: false, ok: 2, failed: 1, stopped: false });
      assert.deepEqual(t.google.state.deleted, ['new1', 'live2']);
      assert.deepEqual(t.immich.state.results, [
        { assetId: 'asset-a', success: true },
        { assetId: 'asset-b', success: true },
        { assetId: 'asset-c', success: false, error: 'No Google Photos id for this asset' },
      ]);
      assert.equal(t.immich.state.reports, 3, 'each item is reported as soon as it is done');
    } finally {
      await t.close();
    }
  });

  it('only checks existence during a dry run', async () => {
    const t = await setup();
    try {
      t.state.imported = { new1: 'asset-a', gone9: 'asset-z' };
      t.immich.state.dryRun = true;
      t.immich.state.due = [
        { assetId: 'asset-a', originalFileName: 'a.jpg' },
        { assetId: 'asset-z', originalFileName: 'z.jpg' },
      ];

      const summary = await deleteDue({ google: t.driver, immich: t.client, state: t.state, log: () => {}, maxConsecutiveFailures: 5 });

      assert.deepEqual(summary, { dryRun: true, ok: 1, failed: 1, stopped: false });
      assert.deepEqual(t.google.state.deleted, []);
      assert.deepEqual(t.immich.state.results, [
        { assetId: 'asset-a', success: true },
        { assetId: 'asset-z', success: false, error: 'Not found in Google Photos' },
      ]);
    } finally {
      await t.close();
    }
  });

  it('stops after repeated failures', async () => {
    const t = await setup();
    try {
      t.state.imported = { x1: 'a1', x2: 'a2', x3: 'a3' };
      t.immich.state.due = ['a1', 'a2', 'a3'].map((assetId) => ({ assetId, originalFileName: assetId }));

      const summary = await deleteDue({ google: t.driver, immich: t.client, state: t.state, log: () => {}, maxConsecutiveFailures: 2 });

      assert.equal(summary.stopped, true);
      assert.equal(t.immich.state.results.length, 3);
      assert.deepEqual(t.immich.state.results[2], {
        assetId: 'a3',
        success: false,
        error: 'Not deleted: Stopped after repeated failures',
      });
    } finally {
      await t.close();
    }
  });

  it('retries a flaky delete up to the attempt limit', async () => {
    const t = await setup();
    try {
      t.state.imported = { new1: 'asset-a', live2: 'asset-b' };
      t.immich.state.due = ['asset-a', 'asset-b'].map((assetId) => ({ assetId, originalFileName: assetId }));
      const calls: Record<string, number> = {};
      const google = Object.assign(Object.create(t.driver), {
        delete: async (id: string) => {
          calls[id] = (calls[id] ?? 0) + 1;
          // new1 recovers on the 3rd try; live2 never does
          if (id === 'live2' || calls[id] < 3) {
            throw new Error('timeout');
          }
          return t.driver.delete(id);
        },
      });

      const summary = await deleteDue({ google, immich: t.client, state: t.state, log: () => {}, maxConsecutiveFailures: 5, attempts: 5, retryDelayMs: 0 });

      assert.deepEqual(calls, { new1: 3, live2: 5 });
      assert.deepEqual(summary, { dryRun: false, ok: 1, failed: 1, stopped: false });
      assert.deepEqual(t.google.state.deleted, ['new1']);
      assert.deepEqual(t.immich.state.results, [
        { assetId: 'asset-a', success: true },
        { assetId: 'asset-b', success: false, error: 'Failed after 5 attempts: Error: timeout' },
      ]);
    } finally {
      await t.close();
    }
  });

  it('counts a delete that went through before timing out as done', async () => {
    const t = await setup();
    try {
      t.state.imported = { new1: 'asset-a' };
      t.immich.state.due = [{ assetId: 'asset-a', originalFileName: 'a.jpg' }];
      let first = true;
      const google = Object.assign(Object.create(t.driver), {
        delete: async (id: string) => {
          await t.driver.delete(id);
          if (first) {
            first = false;
            throw new Error('timeout after confirm');
          }
        },
      });

      await deleteDue({ google, immich: t.client, state: t.state, log: () => {}, maxConsecutiveFailures: 5, retryDelayMs: 0 });

      assert.deepEqual(t.immich.state.results, [{ assetId: 'asset-a', success: true }]);
    } finally {
      await t.close();
    }
  });

  it('hands every unfinished item back when the Google login is lost', async () => {
    const t = await setup();
    try {
      t.state.imported = { new1: 'asset-a', live2: 'asset-b' };
      t.immich.state.due = ['asset-a', 'asset-b'].map((assetId) => ({ assetId, originalFileName: assetId }));
      t.google.state.loggedIn = false;

      await assert.rejects(
        deleteDue({ google: t.driver, immich: t.client, state: t.state, log: () => {}, maxConsecutiveFailures: 5, retryDelayMs: 0 }),
        LoginRequiredError,
      );

      assert.deepEqual(t.google.state.deleted, []);
      assert.deepEqual(
        t.immich.state.results,
        ['asset-a', 'asset-b'].map((assetId) => ({ assetId, success: false, error: 'Not deleted: Google login required' })),
      );
    } finally {
      await t.close();
    }
  });

  it('detects a logged-out session', async () => {
    const t = await setup();
    try {
      t.google.state.loggedIn = false;
      assert.equal(await t.driver.isLoggedIn(), false);
      t.google.state.loggedIn = true;
      assert.equal(await t.driver.isLoggedIn(), true);
    } finally {
      await t.close();
    }
  });
});

describe('takeout import', () => {
  it('uploads media with their Google ids, keeps live photo companions and reports strays', async () => {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { importTakeout, scanTakeout } = await import('../src/takeout.ts');
    const root = mkdtempSync(join(tmpdir(), 'takeout-'));
    const album = join(root, 'Takeout', 'Google Photos', 'Photos from 2026');
    mkdirSync(album, { recursive: true });
    writeFileSync(join(album, 'IMG_1.JPG'), 'jpg');
    writeFileSync(
      join(album, 'IMG_1.JPG.supplemental-metadata.json'),
      JSON.stringify({ title: 'IMG_1.JPG', url: 'https://photos.google.com/photo/AF1QipOne', photoTakenTime: { timestamp: '1780000000' } }),
    );
    writeFileSync(join(album, 'IMG_2.HEIC'), 'heic');
    writeFileSync(join(album, 'IMG_2.MOV'), 'mov');
    writeFileSync(
      join(album, 'IMG_2.HEIC.json'),
      JSON.stringify({ title: 'IMG_2.HEIC', url: 'https://photos.google.com/photo/AF1QipTwo', photoTakenTime: { timestamp: '1780000100' } }),
    );
    writeFileSync(join(album, 'stray.png'), 'png');
    writeFileSync(join(album, 'metadata.json'), JSON.stringify({ title: 'Photos from 2026' }));

    const scan = scanTakeout(root);
    assert.equal(scan.entries.length, 3);
    assert.deepEqual(scan.unmatched.map((file) => file.split('/').at(-1)), ['stray.png']);

    const immich = await startFakeImmich();
    try {
      const state: State = { imported: {}, loginRequired: false };
      const summary = await importTakeout({ root, immich: new Immich(immich.url, 'k'), state, save: () => {}, log: () => {} });
      assert.deepEqual(summary, { ok: 3, failed: 0, unmatched: 1 });
      assert.deepEqual(
        immich.state.uploads.map(({ deviceAssetId, fileName, fileCreatedAt }) => [deviceAssetId, fileName, fileCreatedAt]).toSorted(),
        [
          ['AF1QipOne', 'IMG_1.JPG', new Date(1_780_000_000_000).toISOString()],
          ['AF1QipTwo', 'IMG_2.HEIC', new Date(1_780_000_100_000).toISOString()],
          ['AF1QipTwo', 'IMG_2.MOV', new Date(1_780_000_100_000).toISOString()],
        ],
      );
      assert.deepEqual(immich.state.metadata.map(({ value }) => value.id).toSorted(), ['AF1QipOne', 'AF1QipTwo']);
      assert.deepEqual(Object.keys(state.imported).toSorted(), ['AF1QipOne', 'AF1QipTwo']);
    } finally {
      immich.close();
    }
  });
});

describe('serialize', () => {
  it('runs Google tasks one at a time, in order, even when one fails', async () => {
    const run = serialize();
    const events: string[] = [];
    const task = (name: string, ms: number, fail = false) => () =>
      new Promise<string>((resolve, reject) => {
        events.push(`start ${name}`);
        setTimeout(() => {
          events.push(`end ${name}`);
          fail ? reject(new Error(name)) : resolve(name);
        }, ms);
      });
    const results = await Promise.allSettled([run(task('sync', 30)), run(task('delete', 5, true)), run(task('check', 1))]);
    assert.deepEqual(events, ['start sync', 'end sync', 'start delete', 'end delete', 'start check', 'end check']);
    assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected', 'fulfilled']);
  });
});
