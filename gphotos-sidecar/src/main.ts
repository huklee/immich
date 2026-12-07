#!/usr/bin/env node
import { deleteDue } from './cleanup.ts';
import { connectChrome, serialize } from './chrome.ts';
import { loadConfig, paths, syncCutoff } from './config.ts';
import { GooglePhotos, LoginRequiredError } from './google.ts';
import { Immich } from './immich.ts';
import { urls } from './selectors.ts';
import { startWeb } from './web.ts';
import { loadLibrary, loadState, logAction, saveLibrary, saveState } from './state.ts';
import { findOutside, pruneOutside, rangeBounds, syncRecent, toDay } from './sync.ts';
import { dailyStats } from './treemap.ts';
import type { SyncRange } from './state.ts';
import { importTakeout } from './takeout.ts';

const config = loadConfig();
const state = loadState(paths.state);
const save = () => saveState(paths.state, state);
const log = (entry: Record<string, unknown>) => {
  logAction(paths.actions, entry);
  console.log(JSON.stringify(entry));
};

const oneAtATime = serialize();

const withGoogle = <T>(fn: (google: GooglePhotos) => Promise<T>) => oneAtATime(() => useGoogle(fn));

const useGoogle = async <T>(fn: (google: GooglePhotos) => Promise<T>) => {
  const browser = await connectChrome({ chromePath: config.chromePath, cdpPort: config.cdpPort, profileDir: paths.profile });
  const context = browser.contexts()[0] ?? (await browser.newContext());
  // Reuse the open Google Photos tab: Chrome throttles background tabs until they barely load.
  const existing = context.pages().find((page) => page.url().startsWith(config.googleBase));
  const page = existing ?? (await context.newPage());
  try {
    await page.bringToFront();
    return await fn(new GooglePhotos(page, config.googleBase, config.actionDelayMs));
  } finally {
    if (!existing) {
      await page.close();
    }
    await browser.close();
  }
};

const requireApiKey = () => {
  if (!config.apiKey) {
    throw new Error(`Set apiKey in ${paths.config}`);
  }
  return new Immich(config.immichUrl, config.apiKey);
};

let syncing = false;

const currentRange = (): SyncRange => state.range ?? { from: toDay(syncCutoff(config)) };
let lastLoginCheck: boolean | null = null;

const runSync = async () => {
  const immich = requireApiKey();
  const at = new Date().toISOString();
  try {
    const summary = await withGoogle((google) =>
      syncRecent({
        google,
        immich,
        state,
        save,
        log,
        cutoff: rangeBounds(currentRange()).from,
        until: rangeBounds(currentRange()).until,
        limit: config.syncLimit,
        minFreeBytes: config.minFreeGB * 1024 ** 3,
        downloadDir: paths.downloads,
        googleBase: config.googleBase,
      }),
    );
    state.loginRequired = false;
    state.lastSync = { at, ok: summary.ok, failed: summary.failed };
    log({ action: 'sync-done', ...summary });
    save();
    return summary;
  } catch (error) {
    state.loginRequired = error instanceof LoginRequiredError;
    state.lastSync = { at, ok: 0, failed: 0, error: String(error) };
    log({ action: 'sync-failed', error: String(error) });
  }
  save();
};

const syncAll = async (range?: SyncRange) => {
  if (syncing) {
    return;
  }
  syncing = true;
  try {
    if (range) {
      state.range = range;
      save();
      try {
        await pruneOutside({ immich: requireApiKey(), state, save, log, range });
      } catch (error) {
        state.lastSync = { at: new Date().toISOString(), ok: 0, failed: 0, error: `prune failed: ${String(error)}` };
        log({ action: 'prune-failed', error: String(error) });
        save();
        return;
      }
    }
    for (;;) {
      const summary = await runSync();
      await deleteIfDue();
      if (!summary || summary.stopped || summary.ok === 0 || summary.pending === 0) {
        return;
      }
    }
  } finally {
    syncing = false;
  }
};

let scanning: { seen: number } | null = null;

/** Reads the whole Google Photos timeline (labels only, nothing downloaded) for the per-period view. */
const scanLibrary = async () => {
  if (scanning) {
    return;
  }
  scanning = { seen: 0 };
  const at = new Date().toISOString();
  try {
    const items = await withGoogle((google) => google.listSince(new Date(0), 8, (seen) => (scanning!.seen = seen)));
    saveLibrary(paths.library, { at, items: items.map(({ id, takenAt, video }) => [id, takenAt.toISOString(), video ? 1 : 0]) });
    state.lastScan = { at, ok: items.length, failed: 0 };
    log({ action: 'scan-done', count: items.length });
  } catch (error) {
    state.loginRequired = error instanceof LoginRequiredError;
    state.lastScan = { at, ok: 0, failed: 0, error: String(error) };
    log({ action: 'scan-failed', error: String(error) });
  } finally {
    scanning = null;
    save();
  }
};

const libraryIsFresh = () => {
  const library = loadLibrary(paths.library);
  return !!library && Date.now() - new Date(library.at).getTime() < 20 * 60 * 60 * 1000;
};

const status = () => ({
  loggedIn: lastLoginCheck,
  loginRequired: state.loginRequired ?? false,
  syncing,
  imported: Object.keys(state.imported).length,
  cutoff: rangeBounds(currentRange()).from.toISOString(),
  range: currentRange(),
  lastSync: state.lastSync,
  lastDelete: state.lastDelete,
  scan: { running: scanning?.seen ?? null, last: state.lastScan },
});

const checkLogin = async () => {
  lastLoginCheck = await withGoogle((google) => google.isLoggedIn());
  state.loginRequired = !lastLoginCheck;
  save();
  return lastLoginCheck;
};

const serve = () =>
  startWeb({
    port: config.webPort,
    immichUrl: config.immichUrl,
    status,
    checkLogin,
    sync: (range) => {
      if (syncing) {
        return false;
      }
      void syncAll(range);
      return true;
    },
    preview: async (range) => (await findOutside({ immich: requireApiKey(), state, range })).length,
    stats: async () => {
      const library = loadLibrary(paths.library);
      if (!library) {
        return { at: null, days: [] };
      }
      const sizes = new Map((await requireApiKey().assetSizes()).map(({ id, bytes }) => [id, bytes]));
      const items = library.items.map(([id, takenAt, video]) => ({ id, takenAt: new Date(takenAt), video: video === 1 }));
      return { at: library.at, days: dailyStats(items, state.imported, sizes) };
    },
    scan: () => {
      if (scanning) {
        return false;
      }
      void scanLibrary();
      return true;
    },
  }).then((server) => {
    console.log(`Status page on http://127.0.0.1:${config.webPort}/`);
    return server;
  });

const runDelete = async () => {
  const immich = requireApiKey();
  const at = new Date().toISOString();
  try {
    const summary = await withGoogle((google) =>
      deleteDue({ google, immich, state, log, maxConsecutiveFailures: config.maxConsecutiveFailures }),
    );
    state.lastDelete = { at, ok: summary.ok, failed: summary.failed, error: summary.stopped ? 'stopped after repeated failures' : undefined };
    log({ action: 'delete-done', ...summary });
  } catch (error) {
    state.loginRequired = error instanceof LoginRequiredError;
    state.lastDelete = { at, ok: 0, failed: 0, error: String(error) };
    log({ action: 'delete-failed', error: String(error) });
  }
  save();
};

const deleteIfDue = async () => {
  const { items } = await requireApiKey()
    .getDue()
    .catch(() => ({ items: [] }));
  if (items.length > 0) {
    await runDelete();
  }
};

const daemon = async () => {
  await serve();
  let lastSyncDay: string | undefined;
  for (;;) {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    if (lastSyncDay === undefined || (now.getHours() >= config.syncHour && lastSyncDay !== today)) {
      await syncAll();
      if (!libraryIsFresh()) {
        await scanLibrary();
      }
      lastSyncDay = today;
    }
    await deleteIfDue();
    await new Promise((resolve) => setTimeout(resolve, config.deletePollMinutes * 60_000));
  }
};

const commands: Record<string, () => Promise<unknown>> = {
  login: async () => {
    const browser = await connectChrome({ chromePath: config.chromePath, cdpPort: config.cdpPort, profileDir: paths.profile });
    const page = await (browser.contexts()[0] ?? (await browser.newContext())).newPage();
    await page.goto(urls.home(config.googleBase), { waitUntil: 'domcontentloaded' });
    console.log('Log in to Google Photos in the Chrome window that opened, then run `status`.');
    process.exit(0);
  },
  takeout: async () => {
    const root = process.argv[3];
    if (!root) {
      throw new Error('Usage: gphotos-sidecar takeout <unzipped Takeout folder>');
    }
    const summary = await importTakeout({ root, immich: requireApiKey(), state, save, log });
    log({ action: 'takeout-done', ...summary });
  },
  sync: syncAll,
  scan: scanLibrary,
  serve,
  delete: runDelete,
  daemon,
  status: async () => {
    await checkLogin();
    console.log(JSON.stringify(status(), null, 2));
  },
};

const command = commands[process.argv[2] ?? ''];
if (!command) {
  console.error(`Usage: gphotos-sidecar <${Object.keys(commands).join('|')}>`);
  process.exit(1);
}
await command();
