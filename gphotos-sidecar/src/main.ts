#!/usr/bin/env node
import { deleteDue } from './cleanup.ts';
import { connectChrome } from './chrome.ts';
import { loadConfig, paths, syncCutoff } from './config.ts';
import { GooglePhotos, LoginRequiredError } from './google.ts';
import { Immich } from './immich.ts';
import { urls } from './selectors.ts';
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

const withGoogle = async <T>(fn: (google: GooglePhotos) => Promise<T>) => {
  const browser = await connectChrome({ chromePath: config.chromePath, cdpPort: config.cdpPort, profileDir: paths.profile });
  const context = browser.contexts()[0] ?? (await browser.newContext());
  const page = await context.newPage();
  try {
    return await fn(new GooglePhotos(page, config.googleBase, config.actionDelayMs));
  } finally {
    await page.close();
    await browser.close();
  }
};

const requireApiKey = () => {
  if (!config.apiKey) {
    throw new Error(`Set apiKey in ${paths.config}`);
  }
  return new Immich(config.immichUrl, config.apiKey);
};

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
        downloadDir: paths.downloads,
        googleBase: config.googleBase,
      }),
    );
    state.loginRequired = false;
    state.lastSync = { at, ok: summary.ok, failed: summary.failed };
    log({ action: 'sync-done', ...summary });
  } catch (error) {
    state.loginRequired = error instanceof LoginRequiredError;
    state.lastSync = { at, ok: 0, failed: 0, error: String(error) };
    log({ action: 'sync-failed', error: String(error) });
  }
  save();
};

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

const daemon = async () => {
  let lastSyncDay = state.lastSync?.at.slice(0, 10);
  for (;;) {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    if (!state.lastSync || (now.getHours() >= config.syncHour && lastSyncDay !== today)) {
      await runSync();
      lastSyncDay = today;
    }
    const { items } = await requireApiKey().getDue().catch(() => ({ items: [] }));
    if (items.length > 0) {
      await runDelete();
    }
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
  sync: runSync,
  delete: runDelete,
  daemon,
  status: async () => {
    const loggedIn = await withGoogle((google) => google.isLoggedIn());
    console.log(
      JSON.stringify(
        { loggedIn, imported: Object.keys(state.imported).length, cutoff: syncCutoff(config), lastSync: state.lastSync, lastDelete: state.lastDelete },
        null,
        2,
      ),
    );
  },
};

const command = commands[process.argv[2] ?? ''];
if (!command) {
  console.error(`Usage: gphotos-sidecar <${Object.keys(commands).join('|')}>`);
  process.exit(1);
}
await command();
