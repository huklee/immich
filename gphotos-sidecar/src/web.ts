import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { SyncRange } from './state.ts';
import { parseRange } from './sync.ts';
import type { DayStat } from './treemap.ts';
import { webPage } from './web-page.ts';

export const PREFIX = '/gphotos';

// Immich's own UI font, read from the web app sources in this repo.
const FONT = new URL('../../web/src/lib/assets/fonts/GoogleSans/GoogleSans.ttf', import.meta.url);

export type WebDeps = {
  port: number;
  immichUrl: string;
  status: () => Record<string, unknown>;
  checkLogin: () => Promise<boolean>;
  /** Starts a sync (optionally with a new window); false while one is already running. */
  sync: (range?: SyncRange) => boolean;
  /** How many imported photos a window would move to the Immich trash. */
  preview: (range: SyncRange) => Promise<number>;
  /** Google Photos items per day (from the last full timeline read) with Immich sizes. */
  stats: () => Promise<{ at: string | null; days: DayStat[] }>;
  /** Starts a full read of the Google Photos timeline; false while one is running. */
  scan: () => boolean;
};

const readJson = async (req: IncomingMessage): Promise<unknown> => {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) {
      throw new Error('body too large');
    }
  }
  return body ? JSON.parse(body) : undefined;
};

const rangeOrError = (res: ServerResponse, body: unknown) => {
  try {
    return parseRange(body);
  } catch (error) {
    send(res, 400, { error: (error as Error).message });
  }
};

export const stripPrefix = (url: string) => {
  const path = url.split('?')[0];
  return path === PREFIX ? '/' : path.startsWith(PREFIX + '/') ? path.slice(PREFIX.length) : path;
};

export const readCookie = (header: string | undefined, name: string) =>
  header
    ?.split(';')
    .map((part) => part.trim().split('='))
    .find(([key]) => key === name)?.[1];

export const isSameOrigin = (req: IncomingMessage) => {
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] ?? req.headers.host;
  if (!origin || !host) {
    return false;
  }
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
};

export const createAuthorizer = (immichUrl: string, ttlMs = 60_000) => {
  const cache = new Map<string, number>();
  return async (req: IncomingMessage) => {
    const token = readCookie(req.headers.cookie, 'immich_access_token');
    if (!token) {
      return false;
    }
    if ((cache.get(token) ?? 0) > Date.now()) {
      return true;
    }
    const response = await fetch(`${immichUrl}/api/users/me`, { headers: { cookie: `immich_access_token=${token}` } });
    const isAdmin = response.ok && ((await response.json()) as { isAdmin?: boolean }).isAdmin === true;
    if (isAdmin) {
      cache.set(token, Date.now() + ttlMs);
    }
    return isAdmin;
  };
};

const send = (res: ServerResponse, status: number, body: unknown, type = 'application/json') => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : String(body));
};

export const startWeb = async (deps: WebDeps): Promise<Server> => {
  const authorize = createAuthorizer(deps.immichUrl);
  const server = createServer(async (req, res) => {
    try {
      const route = `${req.method} ${stripPrefix(req.url ?? '/')}`;
      if (!(await authorize(req))) {
        if (route === 'GET /') {
          send(res, 401, '<p>Log in to Immich as an admin first, then reload this page.</p>', 'text/html; charset=utf-8');
        } else {
          send(res, 401, { error: 'admin login required' });
        }
        return;
      }
      if (req.method === 'POST' && !isSameOrigin(req)) {
        send(res, 403, { error: 'cross-origin request' });
        return;
      }
      switch (route) {
        case 'GET /': {
          send(res, 200, webPage, 'text/html; charset=utf-8');
          return;
        }
        case 'GET /fonts/GoogleSans.ttf': {
          const font = await readFile(FONT).catch(() => undefined);
          res.writeHead(font ? 200 : 404, { 'content-type': 'font/ttf', 'cache-control': 'private, max-age=604800' });
          res.end(font);
          return;
        }
        case 'GET /status': {
          send(res, 200, deps.status());
          return;
        }
        case 'GET /stats': {
          send(res, 200, await deps.stats());
          return;
        }
        case 'POST /check': {
          send(res, 200, { loggedIn: await deps.checkLogin() });
          return;
        }
        case 'POST /sync': {
          const body = await readJson(req);
          const range = body === undefined ? undefined : rangeOrError(res, body);
          if (body !== undefined && !range) {
            return;
          }
          if (!deps.sync(range)) {
            send(res, 409, { error: 'a sync is already running' });
            return;
          }
          send(res, 202, { ok: true });
          return;
        }
        case 'POST /scan': {
          if (!deps.scan()) {
            send(res, 409, { error: 'a scan is already running' });
            return;
          }
          send(res, 202, { ok: true });
          return;
        }
        case 'POST /preview': {
          const range = rangeOrError(res, await readJson(req));
          if (range) {
            send(res, 200, { remove: await deps.preview(range) });
          }
          return;
        }
        default: {
          send(res, 404, { error: 'not found' });
        }
      }
    } catch (error) {
      if (!res.headersSent) {
        send(res, 500, { error: String(error) });
      }
    }
  });
  await new Promise<void>((resolve) => server.listen(deps.port, '127.0.0.1', resolve));
  return server;
};
