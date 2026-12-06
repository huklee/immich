import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { chromium, type Browser } from 'playwright-core';
import { defaults } from '../src/config.ts';
import { createAuthorizer, isSameOrigin, keyEvents, readCookie, startRemote, stripPrefix, toPoint } from '../src/remote.ts';

const listen = async (server: Server) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

const fakeReq = (headers: Record<string, string>) => ({ headers }) as unknown as IncomingMessage;

const startFakeUsers = async () => {
  const calls: string[] = [];
  const server = createServer((req, res) => {
    const token = readCookie(req.headers.cookie, 'immich_access_token') ?? '';
    calls.push(token);
    if (req.url !== '/api/users/me' || !token.startsWith('valid')) {
      res.writeHead(401).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ isAdmin: token === 'valid-admin' }));
  });
  return { url: await listen(server), calls, close: () => server.close() };
};

describe('remote helpers', () => {
  it('strips the /gphotos mount path', () => {
    assert.equal(stripPrefix('/gphotos'), '/');
    assert.equal(stripPrefix('/gphotos/'), '/');
    assert.equal(stripPrefix('/gphotos/events?x=1'), '/events');
    assert.equal(stripPrefix('/input'), '/input');
    assert.equal(stripPrefix('/gphotosx'), '/gphotosx');
  });

  it('maps fractional clicks to CSS pixels and clamps them', () => {
    assert.deepEqual(toPoint({ x: 0.5, y: 0.25 }, { width: 800, height: 600 }), { x: 400, y: 150 });
    assert.deepEqual(toPoint({ x: -1, y: 2 }, { width: 800, height: 600 }), { x: 0, y: 600 });
  });

  it('builds key events for special keys only', () => {
    assert.deepEqual(keyEvents('Enter')?.[0], { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    assert.equal(keyEvents('Backspace')?.[1].type, 'keyUp');
    assert.equal(keyEvents('a'), null);
    assert.equal(keyEvents('F12'), null);
  });

  it('reads one cookie out of a header', () => {
    assert.equal(readCookie('a=1; immich_access_token=tok; b=2', 'immich_access_token'), 'tok');
    assert.equal(readCookie(undefined, 'immich_access_token'), undefined);
  });

  it('accepts only same-origin requests, honouring a proxy host', () => {
    assert.equal(isSameOrigin(fakeReq({ origin: 'https://box.example:8456', host: 'box.example:8456' })), true);
    assert.equal(isSameOrigin(fakeReq({ origin: 'https://box.example:8456', host: '127.0.0.1:58457', 'x-forwarded-host': 'box.example:8456' })), true);
    assert.equal(isSameOrigin(fakeReq({ origin: 'https://evil.example', host: 'box.example:8456' })), false);
    assert.equal(isSameOrigin(fakeReq({ host: 'box.example:8456' })), false);
  });

  it('lets only Immich admins in and caches the answer', async () => {
    const users = await startFakeUsers();
    try {
      const authorize = createAuthorizer(users.url);
      assert.equal(await authorize(fakeReq({})), false);
      assert.equal(await authorize(fakeReq({ cookie: 'immich_access_token=bogus' })), false);
      assert.equal(await authorize(fakeReq({ cookie: 'immich_access_token=valid-user' })), false);
      assert.equal(await authorize(fakeReq({ cookie: 'immich_access_token=valid-admin' })), true);
      assert.equal(await authorize(fakeReq({ cookie: 'immich_access_token=valid-admin' })), true);
      assert.equal(users.calls.filter((token) => token === 'valid-admin').length, 1);
    } finally {
      users.close();
    }
  });
});

describe('remote login server with a real Chrome', () => {
  let browser: Browser;
  let users: Awaited<ReturnType<typeof startFakeUsers>>;
  let site: Server;
  let siteUrl: string;
  let remote: Server;
  let remoteUrl: string;
  const submitted: string[] = [];
  let synced = 0;

  before(async () => {
    browser = await chromium.launch({ executablePath: defaults.chromePath, headless: true });
    users = await startFakeUsers();
    site = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      if (url.pathname === '/done') {
        submitted.push(url.searchParams.get('q') ?? '');
      }
      res.writeHead(200, { 'content-type': 'text/html' }).end(
        '<meta charset="utf-8"><form action="/done"><input name="q" style="position:fixed;left:0;top:0;width:100vw;height:50vh;font-size:40px"></form>',
      );
    });
    siteUrl = await listen(site);
    remote = await startRemote({
      port: 0,
      immichUrl: users.url,
      loginUrl: siteUrl,
      connect: async () => browser,
      status: () => ({ imported: 0 }),
      checkLogin: async () => true,
      sync: () => void synced++,
    });
    remoteUrl = `http://127.0.0.1:${(remote.address() as AddressInfo).port}/gphotos`;
  });

  after(async () => {
    remote.close();
    remote.closeAllConnections();
    site.close();
    users.close();
    await browser.close();
  });

  const admin = { cookie: 'immich_access_token=valid-admin' };
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${remoteUrl}/${path}`, {
      method: 'POST',
      headers: { ...admin, origin: new URL(remoteUrl).origin, 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });

  it('refuses visitors without an admin session', async () => {
    assert.equal((await fetch(`${remoteUrl}/`)).status, 401);
    assert.equal((await fetch(`${remoteUrl}/`, { headers: { cookie: 'immich_access_token=valid-user' } })).status, 401);
    assert.equal((await fetch(`${remoteUrl}/`, { headers: admin })).status, 200);
  });

  it('refuses cross-origin posts', async () => {
    assert.equal((await post('sync', {}, { origin: 'https://evil.example' })).status, 403);
    assert.equal(synced, 0);
    assert.equal((await post('sync', {})).status, 202);
    assert.equal(synced, 1);
    assert.deepEqual(await (await post('check', {})).json(), { loggedIn: true });
  });

  it('streams frames and drives the page with clicks, text and Enter', async () => {
    const controller = new AbortController();
    const events = await fetch(`${remoteUrl}/events`, { headers: admin, signal: controller.signal });
    const reader = events.body!.getReader();
    const firstFrame = (async () => {
      let text = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) throw new Error('stream ended');
        text += new TextDecoder().decode(value);
        for (const match of text.matchAll(/event: frame\ndata: (.+)\n\n/g)) {
          const frame = JSON.parse(match[1]) as { data: string; width: number; height: number };
          if (frame.width === 400) return frame;
        }
      }
    })();

    const opened = await post('open', { width: 400, height: 500 });
    assert.equal(opened.status, 200, await opened.clone().text());
    const frame = await firstFrame;
    assert.equal(frame.width, 400);
    assert.equal(frame.height, 500);
    assert.ok(Buffer.from(frame.data, 'base64').subarray(0, 2).equals(Buffer.from([0xff, 0xd8])), 'frame is a JPEG');

    await post('input', { type: 'click', x: 0.5, y: 0.2 });
    await post('input', { type: 'text', text: '사진hello' });
    await post('input', { type: 'key', key: 'Backspace' });
    await post('input', { type: 'key', key: 'Enter' });
    for (let i = 0; i < 50 && submitted.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    controller.abort();
    assert.deepEqual(submitted, ['사진hell']);
  });
});
