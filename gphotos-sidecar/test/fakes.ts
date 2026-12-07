import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const listen = async (server: Server) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

const readBody = async (req: IncomingMessage) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
};

export type FakeItem = { id: string; label: string; zip?: boolean };

export const startFakeGoogle = async (items: FakeItem[]) => {
  const state = { loggedIn: true, deleted: [] as string[], downloads: [] as string[], photoLoads: [] as string[] };
  const live = () => items.filter(({ id }) => !state.deleted.includes(id));

  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x');
    if (!state.loggedIn && !url.pathname.startsWith('/ServiceLogin')) {
      res.writeHead(302, { location: '/ServiceLogin' }).end();
      return;
    }
    if (url.pathname === '/ServiceLogin') {
      res.end('<h1>Sign in</h1>');
      return;
    }
    if (url.pathname === '/') {
      const links = live().map(({ id, label }) => `<a href="./photo/${id}" aria-label="${label}">${id}</a>`);
      res.end(`<html><body style="height:200vh">${links[0] ?? ''}<script>
let more = ${JSON.stringify(links.slice(1).join('<br>'))};
addEventListener('wheel', (e) => { if (more && e.clientX > 0 && e.clientY > 0) { document.body.insertAdjacentHTML('beforeend', '<br>' + more); more = ''; } });
</script></body></html>`);
      return;
    }
    const photo = url.pathname.match(/^\/photo\/([\w-]+)$/);
    if (photo) {
      const index = live().findIndex(({ id }) => id === photo[1]);
      const item = live()[index];
      const next = live()[index + 1]?.id ?? null;
      state.photoLoads.push(url.searchParams.get('via') ?? 'direct');
      if (!item) {
        res.end('<p>Photo not found</p>');
        return;
      }
      res.end(`<html><body><img alt="${item.id}"><video id="clip"></video>
<script>clip.muted = false; clip.dispatchEvent(new Event('play')); document.title = clip.muted ? 'muted' : 'loud';</script>
<div id="dialog" hidden><button onclick="fetch('/delete/${item.id}',{method:'POST'}).then(()=>location.href='/')">Move to trash</button></div>
<script>
document.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' && ${JSON.stringify(next)}) { location.href = '/photo/' + ${JSON.stringify(next)} + '?via=arrow'; }
  if (e.key === 'D' && e.shiftKey) { const a = document.createElement('a'); a.href = '/download/${item.id}'; a.download = ''; document.body.append(a); a.click(); }
  if (e.key === '#') { document.getElementById('dialog').hidden = false; }
});
</script></body></html>`);
      return;
    }
    const download = url.pathname.match(/^\/download\/([\w-]+)$/);
    if (download) {
      const item = items.find(({ id }) => id === download[1])!;
      state.downloads.push(item.id);
      if (item.zip) {
        res.writeHead(200, {
          'content-type': 'application/zip',
          'content-disposition': `attachment; filename="${item.id}.zip"`,
        });
        res.end(zipOf({ [`${item.id}.HEIC`]: 'heic', [`${item.id}.MOV`]: 'mov' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'image/jpeg', 'content-disposition': `attachment; filename="${item.id}.jpg"` });
      res.end(`jpeg-${item.id}`);
      return;
    }
    const remove = url.pathname.match(/^\/delete\/([\w-]+)$/);
    if (remove && req.method === 'POST') {
      state.deleted.push(remove[1]);
      res.end('ok');
      return;
    }
    res.writeHead(404).end();
  });

  return { url: await listen(server), state, close: () => { server.closeAllConnections(); server.close(); } };
};

export const startFakeImmich = async () => {
  const state = {
    uploads: [] as { deviceAssetId: string; fileName: string; fileCreatedAt: string }[],
    metadata: [] as { assetId: string; key: string; value: { id: string } }[],
    due: [] as { assetId: string; originalFileName: string }[],
    dryRun: false,
    results: [] as { assetId: string; success: boolean; error?: string }[],
    reports: 0,
    apiKeys: new Set<string>(),
    assets: new Map<string, { deviceAssetId: string; fileCreatedAt: string; trashed: boolean; bytes?: number }>(),
    trashed: [] as string[],
    restored: [] as string[],
    dequeued: [] as string[],
  };
  let next = 0;

  const server = createServer(async (req, res) => {
    const json = (status: number, body?: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' }).end(body === undefined ? '' : JSON.stringify(body));
    };
    state.apiKeys.add(String(req.headers['x-api-key']));
    const url = new URL(req.url!, 'http://x');
    const body = await readBody(req);

    if (req.method === 'POST' && url.pathname === '/api/assets') {
      const form = await new Request('http://x', { method: 'POST', headers: req.headers as HeadersInit, body }).formData();
      const file = form.get('assetData') as File;
      state.uploads.push({
        deviceAssetId: String(form.get('deviceAssetId')),
        fileName: file.name,
        fileCreatedAt: String(form.get('fileCreatedAt')),
      });
      // Real Immich matches duplicates by checksum; id + file name stands in for that here.
      const deviceAssetId = `${String(form.get('deviceAssetId'))}/${file.name}`;
      const existing = [...state.assets].find(([, asset]) => asset.deviceAssetId === deviceAssetId);
      if (existing) {
        json(200, { id: existing[0], status: 'duplicate' });
        return;
      }
      const id = `asset-${++next}`;
      state.assets.set(id, { deviceAssetId, fileCreatedAt: String(form.get('fileCreatedAt')), trashed: false, bytes: file.size });
      json(201, { id, status: 'created' });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/search/metadata') {
      const { takenBefore, takenAfter, size, page } = JSON.parse(body.toString());
      const ids = [...state.assets]
        .filter(([, a]) => !a.trashed && (!takenBefore || a.fileCreatedAt <= takenBefore) && (!takenAfter || a.fileCreatedAt >= takenAfter))
        .map(([id, a]) => ({ id, fileCreatedAt: a.fileCreatedAt, exifInfo: { fileSizeInByte: a.bytes ?? 0 } }));
      const items = ids.slice((page - 1) * size, page * size);
      json(200, { assets: { items, nextPage: page * size < ids.length ? String(page + 1) : null } });
      return;
    }
    if (req.method === 'DELETE' && url.pathname === '/api/assets') {
      for (const id of JSON.parse(body.toString()).ids) {
        state.assets.get(id)!.trashed = true;
        state.trashed.push(id);
      }
      json(204);
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/trash/restore/assets') {
      for (const id of JSON.parse(body.toString()).ids) {
        state.assets.get(id)!.trashed = false;
        state.restored.push(id);
      }
      json(200, { count: 1 });
      return;
    }
    if (req.method === 'DELETE' && url.pathname === '/api/cleanup/queue') {
      state.dequeued.push(...JSON.parse(body.toString()).ids);
      json(204);
      return;
    }
    if (req.method === 'PUT' && url.pathname === '/api/assets/metadata') {
      state.metadata.push(...JSON.parse(body.toString()).items);
      json(200, []);
      return;
    }
    const metadata = url.pathname.match(/^\/api\/assets\/([\w-]+)\/metadata$/);
    if (req.method === 'GET' && metadata) {
      json(
        200,
        state.metadata.filter(({ assetId }) => assetId === metadata[1]),
      );
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/cleanup/queue') {
      json(200, { items: state.due, nextRunAt: null, dryRun: state.dryRun });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/cleanup/queue/results') {
      state.results.push(...JSON.parse(body.toString()).results);
      state.reports++;
      json(204);
      return;
    }
    json(404, { message: 'not found' });
  });

  return { url: await listen(server), state, close: () => { server.closeAllConnections(); server.close(); } };
};

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xed_b8_83_20 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

const crc32 = (data: Buffer) => {
  let c = 0xff_ff_ff_ff;
  for (const byte of data) {
    c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xff_ff_ff_ff) >>> 0;
};

const zipOf = (files: Record<string, string>) => {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const nameBuf = Buffer.from(name);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04_03_4b_50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02_01_4b_50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06_05_4b_50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
};
