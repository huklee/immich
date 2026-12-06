import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Immich } from './immich.ts';
import type { State } from './state.ts';

type Sidecar = { title?: string; url?: string; photoTakenTime?: { timestamp?: string } };

export type TakeoutEntry = { file: string; googleId: string; url: string; takenAt: Date; companion?: boolean };

const GOOGLE_ID = /\/photo\/([\w-]+)/;

export const scanTakeout = (root: string) => {
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

  const sidecars = new Map<string, Sidecar>();
  for (const file of files.filter((file) => file.toLowerCase().endsWith('.json'))) {
    try {
      const data = JSON.parse(readFileSync(file, 'utf8')) as Sidecar;
      if (data.title && data.url) {
        sidecars.set(join(dirname(file), data.title), data);
      }
    } catch {
      continue;
    }
  }

  const entries: TakeoutEntry[] = [];
  const unmatched: string[] = [];
  for (const file of files.filter((file) => !file.toLowerCase().endsWith('.json'))) {
    const sidecar = sidecars.get(file);
    const googleId = sidecar?.url?.match(GOOGLE_ID)?.[1];
    if (!sidecar || !googleId) {
      unmatched.push(file);
      continue;
    }
    const seconds = Number(sidecar.photoTakenTime?.timestamp);
    entries.push({
      file,
      googleId,
      url: sidecar.url!,
      takenAt: Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date(0),
    });
  }
  const stem = (file: string) => file.replace(/\.[^./]+$/, '');
  const byStem = new Map(entries.map((entry) => [stem(entry.file), entry]));
  const leftover: string[] = [];
  for (const file of unmatched) {
    const main = byStem.get(stem(file));
    if (main) {
      entries.push({ ...main, file, companion: true });
    } else {
      leftover.push(file);
    }
  }
  return { entries, unmatched: leftover };
};

export const importTakeout = async ({
  root,
  immich,
  state,
  save,
  log,
}: {
  root: string;
  immich: Immich;
  state: State;
  save: () => void;
  log: (entry: Record<string, unknown>) => void;
}) => {
  const { entries, unmatched } = scanTakeout(root);
  let ok = 0;
  let failed = 0;
  for (const entry of entries) {
    try {
      const { id, status } = await immich.upload(entry.file, entry.googleId, entry.takenAt);
      if (!entry.companion) {
        await immich.setGoogleId(id, entry.googleId, entry.url);
        state.imported[entry.googleId] ??= id;
      }
      save();
      log({ action: 'takeout', googleId: entry.googleId, assetId: id, status, file: basename(entry.file) });
      ok++;
    } catch (error) {
      failed++;
      log({ action: 'takeout', googleId: entry.googleId, file: basename(entry.file), error: String(error) });
    }
  }
  return { ok, failed, unmatched: unmatched.length };
};
