import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createAuthorizer, isSameOrigin, readCookie, startWeb, stripPrefix } from '../src/web.ts';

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

describe('web helpers', () => {
  it('strips the /gphotos mount path', () => {
    assert.equal(stripPrefix('/gphotos'), '/');
    assert.equal(stripPrefix('/gphotos/'), '/');
    assert.equal(stripPrefix('/gphotos/status?x=1'), '/status');
    assert.equal(stripPrefix('/sync'), '/sync');
    assert.equal(stripPrefix('/gphotosx'), '/gphotosx');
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

describe('status page server', () => {
  let users: Awaited<ReturnType<typeof startFakeUsers>>;
  let web: Server;
  let url: string;
  const syncs: unknown[] = [];
  let busy = false;

  before(async () => {
    users = await startFakeUsers();
    web = await startWeb({
      port: 0,
      immichUrl: users.url,
      status: () => ({ imported: 3, syncing: false }),
      checkLogin: async () => true,
      sync: (range) => {
        if (busy) {
          return false;
        }
        syncs.push(range);
        return true;
      },
      preview: async (range) => (range.to ? 2 : 7),
      stats: async () => ({ at: '2026-01-01T00:00:00.000Z', days: [{ day: '2025-03-01', count: 2, videos: 0, imported: 1, bytes: 125, estimated: 1 }] }),
      scan: () => !busy,
    });
    url = `http://127.0.0.1:${(web.address() as AddressInfo).port}/gphotos`;
  });

  after(() => {
    web.close();
    users.close();
  });

  const admin = { cookie: 'immich_access_token=valid-admin' };
  const post = (path: string, origin = new URL(url).origin, body?: unknown) =>
    fetch(`${url}/${path}`, {
      method: 'POST',
      headers: { ...admin, origin, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it('refuses visitors without an admin session', async () => {
    assert.equal((await fetch(`${url}/`)).status, 401);
    assert.equal((await fetch(`${url}/status`, { headers: { cookie: 'immich_access_token=valid-user' } })).status, 401);
    const page = await fetch(`${url}/`, { headers: admin });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /node src\/main\.ts login/);
  });

  it('serves the status as JSON', async () => {
    assert.deepEqual(await (await fetch(`${url}/status`, { headers: admin })).json(), { imported: 3, syncing: false });
  });

  it('refuses cross-origin posts and runs check and sync otherwise', async () => {
    assert.equal((await post('sync', 'https://evil.example')).status, 403);
    assert.equal(syncs.length, 0);
    assert.equal((await post('sync')).status, 202);
    assert.deepEqual(syncs, [undefined]);
    assert.deepEqual(await (await post('check')).json(), { loggedIn: true });
  });

  it('syncs a chosen window, previews what it removes and refuses bad or overlapping requests', async () => {
    const origin = new URL(url).origin;
    assert.deepEqual(await (await post('preview', origin, { from: '2025-01-01' })).json(), { remove: 7 });
    assert.deepEqual(await (await post('preview', origin, { from: '2025-01-01', to: '2025-03-01' })).json(), { remove: 2 });
    assert.equal((await post('preview', origin, { from: 'yesterday' })).status, 400);

    syncs.length = 0;
    assert.equal((await post('sync', origin, { from: '2025-01-01', to: '2025-03-01' })).status, 202);
    assert.deepEqual(syncs, [{ from: '2025-01-01', to: '2025-03-01' }]);
    const bad = await post('sync', origin, { from: '2025-03-01', to: '2025-01-01' });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /before/);
    busy = true;
    assert.equal((await post('sync', origin, { from: '2025-01-01' })).status, 409);
    busy = false;
    assert.equal(syncs.length, 1);
  });

  it('serves monthly stats to admins only and ships the treemap layout in the page', async () => {
    assert.equal((await fetch(`${url}/stats`)).status, 401);
    assert.deepEqual((await (await fetch(`${url}/stats`, { headers: admin })).json()).days[0].day, '2025-03-01');
    const origin = new URL(url).origin;
    assert.equal((await post('scan', origin)).status, 202);
    busy = true;
    assert.equal((await post('scan', origin)).status, 409);
    busy = false;
    assert.match(await (await fetch(`${url}/`, { headers: admin })).text(), /function squarify\(values\s*,/);
  });

  it('serves the Immich UI font to admins', async () => {
    assert.equal((await fetch(`${url}/fonts/GoogleSans.ttf`)).status, 401);
    const font = await fetch(`${url}/fonts/GoogleSans.ttf`, { headers: admin });
    assert.equal(font.status, 200);
    assert.equal(font.headers.get('content-type'), 'font/ttf');
    assert.ok((await font.arrayBuffer()).byteLength > 100_000);
  });

  it('has no screen relay routes', async () => {
    assert.equal((await post('open')).status, 404);
    assert.equal((await post('input')).status, 404);
    assert.equal((await fetch(`${url}/events`, { headers: admin })).status, 404);
  });
});
