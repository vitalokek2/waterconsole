import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const baseDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(baseDir, 'public');
const docsRoot = path.join(baseDir, 'docs');
const catalogUrl = process.env.CATALOG_URL || 'https://www.airconsole.com/games';
const catalog = { at: 0, games: [], inflight: null };
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8',
};

async function games() {
  if (Date.now() - catalog.at < 10 * 60 * 1000) return catalog;
  if (catalog.inflight) return catalog.inflight;
  catalog.inflight = (async () => {
  try {
  const res = await fetch(catalogUrl, {
    headers: { 'user-agent': 'WaterConsole/1.0 (+https://vi2.hs.vc/abcd/waterconsole/)' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error('catalog ' + res.status);
  const raw = await res.json();
  const list = Object.entries(raw)
    .filter(([, g]) => g && g.name && g.is_available !== false && typeof g.live === 'string')
    .sort(([, a], [, b]) => (a.ranking ?? 1e9) - (b.ranking ?? 1e9))
    .map(([id, g]) => {
      const live = g.live.replace(/^http:/, 'https:');
      return {
        id,
        name: g.name,
        description: g.description || '',
        author: g.author || '',
        min: g.players_min || 1,
        max: g.players_max || null,
        category: g.category || '',
        cover: g.cover ? g.cover.replace(/^http:/, 'https:').replace(/^\/\//, 'https://') : '',
        screen: (live.endsWith('/') ? live : live + '/') + 'screen.html',
        landing: g.landing_url ? new URL(g.landing_url, 'https://www.airconsole.com').href : null,
      };
    });
  catalog.games = list;
  catalog.at = Date.now();
  return catalog;
  } finally {
    catalog.inflight = null;
  }
  })();
  return catalog.inflight;
}

async function localGames() {
  const list = [];
  const addDir = async (dir, prefix, author, desc) => {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isDirectory()) continue;
        try {
          await fs.access(path.join(dir, entry.name, 'screen.html'));
          const isDemo = prefix === '' && entry.name === 'demo';
          list.push({
            id: `${prefix}${entry.name}/screen.html`,
            name: isDemo ? 'Demo (Ping / Pong)' : entry.name,
            description: isDemo ? 'Встроенная демо-игра WaterConsole для проверки экрана и контроллеров.' : desc,
            author,
            min: 1,
            max: null,
            category: 'local',
            cover: '',
            screen: `${prefix}${entry.name}/screen.html`,
            landing: null,
          });
        } catch {}
      }
    } catch {}
  };
  await addDir(root, '', 'WaterConsole', 'Встроенная игра WaterConsole.');
  await addDir(path.join(root, 'games'), 'games/', 'WaterConsole', 'Локальная игра на сервере WaterConsole.');
  return list;
}

export function createServer() {
  const server = http.createServer(async (req, res) => {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === '/api/games') {
      try {
        const data = await games();
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=300',
        });
        res.end(JSON.stringify({ games: data.games }));
      } catch (e) {
        if (catalog.games.length) {
          res.writeHead(200, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'x-catalog-stale': '1',
          });
          res.end(JSON.stringify({ games: catalog.games }));
        } else {
          res.writeHead(502, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'catalog_unavailable' }));
        }
      }
      return;
    }
    if (pathname === '/api/local-games') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ games: await localGames() }));
      return;
    }
    if (pathname === '/docs' || pathname === '/docs/') pathname = '/docs.html';
    else if (pathname.startsWith('/docs/')) {
      const docFile = path.resolve(docsRoot, '.' + pathname.slice('/docs'.length));
      if (!docFile.startsWith(docsRoot + path.sep)) {
        res.writeHead(403).end('forbidden');
        return;
      }
      try {
        const body = await fs.readFile(docFile);
        res.writeHead(200, { 'content-type': types[path.extname(docFile)] || 'text/plain; charset=utf-8' });
        res.end(body);
      } catch {
        res.writeHead(404).end('not found');
      }
      return;
    }
    if (pathname === '/') pathname = '/screen.html';
    else if (pathname === '/p' || pathname === '/g') pathname = '/screen.html'; // short game link: /p?g=<id>
    else if (pathname === '/console' || pathname === '/tv') pathname = '/console.html';
    else if (pathname.endsWith('/')) pathname += 'index.html';
    const file = path.resolve(root, '.' + pathname);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    try {
      const body = await fs.readFile(file);
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  });

  const wss = new WebSocketServer({ server, path: '/signal' });
  const rooms = new Map();

  const sendJson = (sock, msg) => {
    if (sock && sock.readyState === 1) {
      try { sock.send(JSON.stringify(msg)); } catch {}
    }
  };

  wss.on('connection', (ws) => {
    let room, id, role;
    const send = (m) => sendJson(ws, m);

    const detach = () => {
      if (!room) return;
      if (room.screen === ws) {
        room.peers.forEach((peer) => sendJson(peer, { type: 'screen-left' }));
        rooms.delete(room.code);
      } else if (id) {
        room.peers.delete(id);
        sendJson(room.screen, { type: 'left', id });
        if (!room.screen && room.peers.size === 0) rooms.delete(room.code);
      }
      room = null;
      id = null;
      role = null;
    };

    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m !== 'object') return;

      if (m.type === 'hello') {
        const code = typeof m.code === 'string' ? m.code.trim().slice(0, 32) : '';
        if (!code || (m.role !== 'screen' && m.role !== 'controller')) return;
        if (room) detach();
        role = m.role;
        room = rooms.get(code) || { code, screen: null, peers: new Map() };
        rooms.set(code, room);
        if (role === 'screen') {
          if (room.screen && room.screen !== ws && room.screen.readyState === 1) {
            try { room.screen.close(4000, 'replaced'); } catch {}
          }
          room.screen = ws;
          room.peers.forEach((_, peerId) => send({ type: 'peer', id: peerId }));
        } else {
          id = Math.random().toString(36).slice(2, 9);
          room.peers.set(id, ws);
          sendJson(room.screen, { type: 'peer', id });
        }
        return;
      }

      if (m.type === 'signal' && room) {
        const target = role === 'screen' ? room.peers.get(m.to) : room.screen;
        sendJson(target, { type: 'signal', from: id, data: m.data });
        return;
      }

      if (m.type === 'relay' && room) {
        if (role === 'screen') {
          sendJson(room.peers.get(m.to), { type: 'relay', from: 'screen', data: m.data });
        } else {
          sendJson(room.screen, { type: 'relay', from: id, data: m.data });
        }
        return;
      }

      if (m.type === 'bye' && room && role !== 'screen') {
        room.peers.delete(id);
        sendJson(room.screen, { type: 'left', id });
        id = null;
      }
    });

    ws.on('close', detach);
  });

  return { server, wss };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server } = createServer();
  const port = Number(process.env.PORT || process.env.WATERCONSOLE_PORT || 4872);
  server.listen(port, () => console.log(`waterconsole: http://localhost:${port}`));
}
