import { mkdirSync, rmSync, statfsSync } from 'node:fs';
import { dirname } from 'node:path';
import type { GooglePhotos } from './google.ts';
import type { Immich } from './immich.ts';
import { urls } from './selectors.ts';
import type { State } from './state.ts';

type SyncDeps = {
  google: GooglePhotos;
  immich: Immich;
  state: State;
  save: () => void;
  log: (entry: Record<string, unknown>) => void;
  cutoff: Date;
  limit: number;
  minFreeBytes?: number;
  downloadDir: string;
  googleBase: string;
};

export const syncRecent = async ({ google, immich, state, save, log, cutoff, limit, minFreeBytes = 0, downloadDir, googleBase }: SyncDeps) => {
  mkdirSync(downloadDir, { recursive: true });
  const items = await google.listSince(cutoff);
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
        const { id } = await immich.upload(file, item.id, item.takenAt);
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
