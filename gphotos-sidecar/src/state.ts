import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

export type RunSummary = { at: string; ok: number; failed: number; error?: string };

export type State = {
  imported: Record<string, string>;
  loginRequired: boolean;
  lastSync?: RunSummary;
  lastDelete?: RunSummary;
  /** Last full read of the Google Photos timeline (`ok` = items seen). */
  lastScan?: RunSummary;
  /** Chosen sync window as local YYYY-MM-DD days; unset = the configured default. */
  range?: SyncRange;
};

export type SyncRange = { from: string; to?: string };

export const loadState = (path: string): State =>
  existsSync(path)
    ? { imported: {}, loginRequired: false, ...JSON.parse(readFileSync(path, 'utf8')) }
    : { imported: {}, loginRequired: false };

export const saveState = (path: string, state: State) =>
  writeFileSync(path, JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });

export const logAction = (path: string, entry: Record<string, unknown>) =>
  appendFileSync(path, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n', { mode: 0o600 });

/** Every item on the Google Photos timeline: [Google id, taken at (ISO), 1 if video]. Kept apart from state.json, which is rewritten per import. */
export type Library = { at: string; items: [string, string, 0 | 1][] };

export const loadLibrary = (path: string): Library | undefined =>
  existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Library) : undefined;

export const saveLibrary = (path: string, library: Library) => writeFileSync(path, JSON.stringify(library) + '\n', { mode: 0o600 });
