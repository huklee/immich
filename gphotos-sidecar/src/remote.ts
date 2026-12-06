import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Browser, CDPSession, Page } from 'playwright-core';
import { remotePage } from './remote-page.ts';

export const PREFIX = '/gphotos';

export type RemoteDeps = {
  port: number;
  immichUrl: string;
  loginUrl: string;
  connect: () => Promise<Browser>;
  status: () => Record<string, unknown>;
  checkLogin: () => Promise<boolean>;
  sync: () => void;
};

type Frame = { data: string; width: number; height: number };
export type ScreenInput =
  | { type: 'click'; x: number; y: number }
  | { type: 'scroll'; x: number; y: number; dy: number }
  | { type: 'key'; key: string }
  | { type: 'text'; text: string };

const KEYS: Record<string, [code: string, keyCode: number, text?: string]> = {
  Enter: ['Enter', 13, '\r'],
  Backspace: ['Backspace', 8],
  Tab: ['Tab', 9],
  Escape: ['Escape', 27],
  Delete: ['Delete', 46],
  ArrowLeft: ['ArrowLeft', 37],
  ArrowUp: ['ArrowUp', 38],
  ArrowRight: ['ArrowRight', 39],
  ArrowDown: ['ArrowDown', 40],
};

export const stripPrefix = (url: string) => {
  const path = url.split('?')[0];
  return path === PREFIX ? '/' : path.startsWith(PREFIX + '/') ? path.slice(PREFIX.length) : path;
};

export const toPoint = (input: { x: number; y: number }, frame: Pick<Frame, 'width' | 'height'>) => ({
  x: Math.round(Math.min(Math.max(input.x, 0), 1) * frame.width),
  y: Math.round(Math.min(Math.max(input.y, 0), 1) * frame.height),
});

export const keyEvents = (key: string) => {
  const known = KEYS[key];
  if (!known) {
    return null;
  }
  const [code, windowsVirtualKeyCode, text] = known;
  return [
    { type: 'keyDown', key, code, windowsVirtualKeyCode, ...(text ? { text } : {}) },
    { type: 'keyUp', key, code, windowsVirtualKeyCode },
  ];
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

const readJson = async (req: IncomingMessage) => {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) {
      throw new Error('body too large');
    }
  }
  return body ? JSON.parse(body) : {};
};

const send = (res: ServerResponse, status: number, body: unknown, type = 'application/json') => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : String(body));
};

const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(Math.max(value, min), max)) : fallback;

class Screen {
  private page?: Page;
  private cdp?: CDPSession;
  private frame?: Frame;
  private clients = new Set<ServerResponse>();
  private casting = false;
  private connect: () => Promise<Browser>;

  constructor(connect: () => Promise<Browser>) {
    this.connect = connect;
  }

  private async session() {
    if (this.page && !this.page.isClosed() && this.cdp) {
      return { page: this.page, cdp: this.cdp };
    }
    const browser = await this.connect();
    const context = browser.contexts()[0] ?? (await browser.newContext());
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      this.publish(data, page.viewportSize() ?? { width: metadata.deviceWidth, height: metadata.deviceHeight });
      void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
    page.once('close', () => {
      this.page = undefined;
      this.cdp = undefined;
      this.casting = false;
    });
    this.page = page;
    this.cdp = cdp;
    this.casting = false;
    if (this.clients.size > 0) {
      await this.start();
    }
    return { page, cdp };
  }

  private async start() {
    if (this.casting || !this.cdp) {
      return;
    }
    this.casting = true;
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: 1280, maxHeight: 1280 });
  }

  private async stop() {
    this.casting = false;
    await this.cdp?.send('Page.stopScreencast').catch(() => {});
  }

  private publish(data: string, size: { width: number; height: number }) {
    this.frame = { data, ...size };
    this.broadcast('frame', this.frame);
  }

  broadcast(event: string, data: unknown) {
    const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of this.clients) {
      client.write(message);
    }
  }

  async attach(res: ServerResponse) {
    this.clients.add(res);
    if (this.frame) {
      res.write(`event: frame\ndata: ${JSON.stringify(this.frame)}\n\n`);
    }
    await this.start();
    res.on('close', () => {
      this.clients.delete(res);
      if (this.clients.size === 0) {
        void this.stop();
      }
    });
  }

  async open(url: string, width: number, height: number) {
    const { page } = await this.session();
    await page.setViewportSize({ width, height });
    await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {});
    this.publish((await page.screenshot({ type: 'jpeg', quality: 70 })).toString('base64'), { width, height });
  }

  async input(input: ScreenInput) {
    const { cdp } = await this.session();
    if (input.type === 'text') {
      await cdp.send('Input.insertText', { text: String(input.text).slice(0, 1000) });
      return;
    }
    if (input.type === 'key') {
      for (const event of keyEvents(input.key) ?? []) {
        await cdp.send('Input.dispatchKeyEvent', event as never);
      }
      return;
    }
    if (!this.frame) {
      return;
    }
    const { x, y } = toPoint(input, this.frame);
    if (input.type === 'scroll') {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: clamp(input.dy, -2000, 2000, 0) });
      return;
    }
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
}

export const startRemote = async (deps: RemoteDeps): Promise<Server> => {
  const authorize = createAuthorizer(deps.immichUrl);
  const screen = new Screen(deps.connect);
  const statusTimer = setInterval(() => screen.broadcast('status', deps.status()), 2000);

  const server = createServer(async (req, res) => {
    try {
      const path = stripPrefix(req.url ?? '/');
      if (!(await authorize(req))) {
        if (req.method === 'GET' && path === '/') {
          send(res, 401, '<p>Log in to Immich as an admin first, then reload this page.</p>', 'text/html; charset=utf-8');
        } else {
          send(res, 401, { error: 'admin login required' });
        }
        return;
      }
      if (req.method === 'GET' && path === '/') {
        send(res, 200, remotePage, 'text/html; charset=utf-8');
        return;
      }
      if (req.method === 'GET' && path === '/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
        res.write(`event: status\ndata: ${JSON.stringify(deps.status())}\n\n`);
        await screen.attach(res);
        return;
      }
      if (req.method !== 'POST') {
        send(res, 404, { error: 'not found' });
        return;
      }
      if (!isSameOrigin(req)) {
        send(res, 403, { error: 'cross-origin request' });
        return;
      }
      const body = await readJson(req);
      switch (path) {
        case '/open': {
          await screen.open(deps.loginUrl, clamp(body.width, 360, 1280, 1024), clamp(body.height, 480, 1000, 800));
          send(res, 200, { ok: true });
          return;
        }
        case '/input': {
          await screen.input(body as ScreenInput);
          send(res, 200, { ok: true });
          return;
        }
        case '/check': {
          send(res, 200, { loggedIn: await deps.checkLogin() });
          return;
        }
        case '/sync': {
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
  server.on('close', () => clearInterval(statusTimer));
  await new Promise<void>((resolve) => server.listen(deps.port, '127.0.0.1', resolve));
  return server;
};
