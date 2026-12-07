import { mkdirSync, rmSync, statfsSync } from 'node:fs';
import { dirname } from 'node:path';
import type { GooglePhotos } from './google.ts';
import type { Immich } from './immich.ts';
import { urls } from './selectors.ts';
import type { State, SyncRange } from './state.ts';

type SyncDeps = {
  google: GooglePhotos;
  immich: Immich;
  state: State;
  save: () => void;
  log: (entry: Record<string, unknown>) => void;
  cutoff: Date;
  /** Exclusive end of the window; unset = up to now. */
  until?: Date;
  limit: number;
  minFreeBytes?: number;
  downloadDir: string;
  googleBase: string;
};

export const syncRecent = async ({ google, immich, state, save, log, cutoff, until, limit, minFreeBytes = 0, downloadDir, googleBase }: SyncDeps) => {
  mkdirSync(downloadDir, { recursive: true });
  const items = (await google.listSince(cutoff)).filter(({ takenAt }) => !until || takenAt < until);
  const todo = items.filter(({ id }) => !state.imported[id]).slice(0, limit);
  let ok = 0;
  let failed = 0;
  let stopped = false;

  for (const item of todo) {
    const { bavail, bsize } = statfsSync(downloadDir);
    if (bavail * bsize < minFreeBytes) {
      stopped = true;
      log({ action: 'sync-stopped', reason: 'low disk space', freeBytes: bavail * bsize });
      break;
    }
    try {
      const files = await google.download(item.id, downloadDir).catch(() => google.download(item.id, downloadDir, true));
      let primary: string | undefined;
      for (const file of files) {
        const { id, status } = await immich.upload(file, item.id, item.takenAt);
        if (status === 'duplicate') {
          // Back in range after an earlier prune put it in the Immich trash.
          await immich.restore([id]);
        }
        primary ??= id;
      }
      if (!primary) {
        throw new Error('download produced no files');
      }
      await immich.setGoogleId(primary, item.id, urls.photo(googleBase, item.id));
      state.imported[item.id] = primary;
      save();
      rmSync(dirname(files[0]), { recursive: true, force: true });
      log({ action: 'import', googleId: item.id, assetId: primary, files: files.length });
      ok++;
    } catch (error) {
      failed++;
      log({ action: 'import', googleId: item.id, error: String(error) });
    }
  }

  return { found: items.length, pending: items.filter(({ id }) => !state.imported[id]).length, ok, failed, stopped };
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const isDay = (value: unknown): value is string =>
  typeof value === 'string' && DAY.test(value) && !Number.isNaN(new Date(`${value}T00:00:00`).getTime());

/** Validates a `{ from, to? }` window from the web page; throws a user-facing message. */
export const parseRange = (value: unknown): SyncRange => {
  const { from, to } = (value ?? {}) as Record<string, unknown>;
  if (!isDay(from)) {
    throw new Error('from must be a date (YYYY-MM-DD)');
  }
  if (to === undefined || to === null || to === '') {
    return { from };
  }
  if (!isDay(to)) {
    throw new Error('to must be a date (YYYY-MM-DD)');
  }
  if (to < from) {
    throw new Error('to must not be before from');
  }
  return { from, to };
};

export const toDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Local-midnight start and exclusive end (the day after `to`). */
export const rangeBounds = ({ from, to }: SyncRange) => {
  const until = to ? new Date(`${to}T00:00:00`) : undefined;
  until?.setDate(until.getDate() + 1);
  return { from: new Date(`${from}T00:00:00`), until };
};

type PruneDeps = Pick<SyncDeps, 'immich' | 'state' | 'save' | 'log'> & { range: SyncRange };

// shortcut: scope is the sidecar's own import record; an upload Immich matched to a photo from another device would count too. Upgrade when the API exposes the uploading device.
export const findOutside = async ({ immich, state, range }: Omit<PruneDeps, 'save' | 'log'>) => {
  const { from, until } = rangeBounds(range);
  const mine = new Set(Object.values(state.imported));
  const ids = [
    ...(await immich.searchTaken({ takenBefore: new Date(from.getTime() - 1) })),
    ...(until ? await immich.searchTaken({ takenAfter: until }) : []),
  ];
  return [...new Set(ids)].filter((id) => mine.has(id));
};

/** Moves imported photos outside the window to the Immich trash. Google Photos is not touched. */
export const pruneOutside = async ({ immich, state, save, log, range }: PruneDeps) => {
  const ids = await findOutside({ immich, state, range });
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    // Out of the queue first, so a trashed photo can never become a Google delete.
    await immich.dequeueCleanup(chunk);
    await immich.trash(chunk);
  }
  const gone = new Set(ids);
  for (const [googleId, assetId] of Object.entries(state.imported)) {
    if (gone.has(assetId)) {
      delete state.imported[googleId];
    }
  }
  save();
  log({ action: 'prune', count: ids.length, ...range });
  return ids.length;
};
