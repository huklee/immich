import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { webPage } from './web-page.ts';

export const PREFIX = '/gphotos';

export type WebDeps = {
  port: number;
  immichUrl: string;
  status: () => Record<string, unknown>;
  checkLogin: () => Promise<boolean>;
  sync: () => void;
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
        case 'GET /status': {
          send(res, 200, deps.status());
          return;
        }
        case 'POST /check': {
          send(res, 200, { loggedIn: await deps.checkLogin() });
          return;
        }
        case 'POST /sync': {
          deps.sync();
          send(res, 202, { ok: true });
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
