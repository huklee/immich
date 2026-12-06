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
    // Chrome is universal: from a Rosetta shell it would start as x86_64 and crawl, so force arm64 on Apple silicon.
    const native = process.platform === 'darwin' && process.arch === 'arm64';
    spawn(
      native ? '/usr/bin/arch' : chromePath,
      [
        ...(native ? ['-arm64', chromePath] : []),
        `--user-data-dir=${profileDir}`,
        `--remote-debugging-port=${cdpPort}`,
        '--remote-debugging-address=127.0.0.1',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--mute-audio',
      ],
      { detached: true, stdio: 'ignore' },
    ).unref();
    for (let i = 0; i < 30 && !(await isUp(cdpPort)); i++) {
      await sleep(500);
    }
  }
  return chromium.connectOverCDP(endpoint(cdpPort));
};

export const serialize = () => {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task, task);
    tail = run.catch(() => {});
    return run;
  };
};
