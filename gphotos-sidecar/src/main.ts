#!/usr/bin/env node
import { deleteDue } from './cleanup.ts';
import { connectChrome, serialize } from './chrome.ts';
import { loadConfig, paths, syncCutoff } from './config.ts';
import { GooglePhotos, LoginRequiredError } from './google.ts';
import { Immich } from './immich.ts';
import { urls } from './selectors.ts';
import { startWeb } from './web.ts';
import { loadState, logAction, saveState } from './state.ts';
import { syncRecent } from './sync.ts';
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
        cutoff: syncCutoff(config),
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

const syncAll = async () => {
  if (syncing) {
    return;
  }
  syncing = true;
  try {
    for (;;) {
      const summary = await runSync();
      await deleteIfDue();
      if (!summary || summary.stopped || summary.ok === 0 || summary.pending <= summary.ok + summary.failed) {
        return;
      }
    }
  } finally {
    syncing = false;
  }
};

const status = () => ({
  loggedIn: lastLoginCheck,
  loginRequired: state.loginRequired ?? false,
  syncing,
  imported: Object.keys(state.imported).length,
  cutoff: syncCutoff(config).toISOString(),
  lastSync: state.lastSync,
  lastDelete: state.lastDelete,
});

const checkLogin = async () => {
  lastLoginCheck = await withGoogle((google) => google.isLoggedIn());
  state.loginRequired = !lastLoginCheck;
  save();
  return lastLoginCheck;
};

const serve = () =>
  startWeb({ port: config.webPort, immichUrl: config.immichUrl, status, checkLogin, sync: () => void syncAll() }).then((server) => {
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
