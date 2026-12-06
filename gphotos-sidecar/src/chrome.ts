import { spawn } from 'node:child_process';
import { chromium, type Browser } from 'playwright-core';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const endpoint = (port: number) => `http://127.0.0.1:${port}`;

const isUp = async (port: number) => {
  try {
    return (await fetch(`${endpoint(port)}/json/version`)).ok;
  } catch {
    return false;
  }
};

export const connectChrome = async ({
  chromePath,
  cdpPort,
  profileDir,
}: {
  chromePath: string;
  cdpPort: number;
  profileDir: string;
}): Promise<Browser> => {
  if (!(await isUp(cdpPort))) {
    spawn(
      chromePath,
      [
        `--user-data-dir=${profileDir}`,
        `--remote-debugging-port=${cdpPort}`,
        '--remote-debugging-address=127.0.0.1',
        '--no-first-run',
        '--no-default-browser-check',
      ],
      { detached: true, stdio: 'ignore' },
    ).unref();
    for (let i = 0; i < 30 && !(await isUp(cdpPort)); i++) {
      await sleep(500);
    }
  }
  return chromium.connectOverCDP(endpoint(cdpPort));
};
