import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type Config = {
  immichUrl: string;
  apiKey: string;
  googleBase: string;
  syncFrom: string | null;
  syncDays: number;
  syncLimit: number;
  minFreeGB: number;
  syncHour: number;
  deletePollMinutes: number;
  actionDelayMs: number;
  maxConsecutiveFailures: number;
  chromePath: string;
  cdpPort: number;
  webPort: number;
};

export const dataDir = process.env.GPHOTOS_SIDECAR_DIR ?? join(homedir(), 'Library', 'Application Support', 'gphotos-sidecar');

export const paths = {
  config: join(dataDir, 'config.json'),
  state: join(dataDir, 'state.json'),
  library: join(dataDir, 'library.json'),
  actions: join(dataDir, 'actions.log'),
  profile: join(dataDir, 'chrome-profile'),
  downloads: join(dataDir, 'downloads'),
};

export const defaults: Config = {
  immichUrl: 'http://127.0.0.1:2283',
  apiKey: '',
  googleBase: 'https://photos.google.com',
  syncFrom: null,
  syncDays: 365,
  syncLimit: 500,
  minFreeGB: 10,
  syncHour: 3,
  deletePollMinutes: 10,
  actionDelayMs: 1500,
  maxConsecutiveFailures: 5,
  chromePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  cdpPort: 9333,
  webPort: 58457,
};

export const loadConfig = (): Config => {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  if (!existsSync(paths.config)) {
    writeFileSync(paths.config, JSON.stringify(defaults, null, 2) + '\n', { mode: 0o600 });
  }
  return { ...defaults, ...JSON.parse(readFileSync(paths.config, 'utf8')) };
};

export const syncCutoff = (config: Pick<Config, 'syncFrom' | 'syncDays'>, now = new Date()) =>
  config.syncFrom ? new Date(config.syncFrom) : new Date(now.getTime() - config.syncDays * 24 * 60 * 60 * 1000);
