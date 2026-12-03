import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { buildWacMeta, loadWac, parseZip } from './wac.mjs';

const baseDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(baseDir, 'public');
const docsRoot = path.join(baseDir, 'docs');
const catalogUrl = process.env.CATALOG_URL || 'https://www.airconsole.com/games';
const catalog = { at: 0, games: [], inflight: null };
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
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
        icon: g.cover ? g.cover.replace(/^http:/, 'https:').replace(/^\/\//, 'https://') : '',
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
  const pickIcon = async (dir, urlPrefix) => {
    for (const f of ['icon.png', 'icon.svg', 'cover.png', 'cover.svg', 'cover.jpg', 'cover.jpeg', 'cover.webp']) {
      try { await fs.access(path.join(dir, f)); return urlPrefix + f; } catch {}
    }
    return '';
  };
  const addDir = async (dir, prefix, author, desc) => {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isDirectory()) continue;
        try {
          await fs.access(path.join(dir, entry.name, 'screen.html'));
          const isDemo = prefix === '' && entry.name === 'demo';
          const icon = await pickIcon(path.join(dir, entry.name), `${prefix}${entry.name}/`);
          list.push({
            id: `${prefix}${entry.name}/screen.html`,
            name: isDemo ? 'Demo (Ping / Pong)' : entry.name,
            description: isDemo ? 'Встроенная демо-игра WaterConsole для проверки экрана и контроллеров.' : desc,
            author,
            min: 1,
            max: null,
            category: 'local',
            icon,
            cover: icon,
            screen: `${prefix}${entry.name}/screen.html`,
            landing: null,
          });
        } catch {}
      }
    } catch {}
  };
  await addDir(root, '', 'WaterConsole', 'Built-in WaterConsole game.');
  const gamesDir = path.join(root, 'games');
  await addDir(gamesDir, 'games/', 'WaterConsole', 'Local game on WaterConsole.');
  try {
    const entries = await fs.readdir(gamesDir, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || !entry.name.endsWith('.wac')) continue;
      const slug = entry.name.slice(0, -4);
      if (!/^[a-z0-9_-]+$/i.test(slug)) continue;
      try {
        const wac = await loadWac(path.join(gamesDir, entry.name), slug);
        list.push(wac.meta);
      } catch {}
    }
  } catch {}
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
    if (pathname === '/api/wac' && req.method === 'POST') {
      try {
        const maxBytes = 50 * 1024 * 1024;
        const chunks = [];
        let total = 0;
        for await (const chunk of req) {
          total += chunk.length;
          if (total > maxBytes) {
            res.writeHead(413, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'too_large' }));
            return;
          }
          chunks.push(chunk);
        }
        const buf = Buffer.concat(chunks);
        const reqUrl = new URL(req.url, 'http://localhost');
        const rawName = (reqUrl.searchParams.get('name') || 'game').replace(/\.wac$/i, '');
        const slug = rawName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || ('game-' + Date.now());
        const entries = parseZip(buf);
        const meta = buildWacMeta(slug, entries);
        const gamesDir = path.join(root, 'games');
        await fs.mkdir(gamesDir, { recursive: true });
        await fs.writeFile(path.join(gamesDir, slug + '.wac'), buf);
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, game: meta }));
      } catch (e) {
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message || 'invalid_wac' }));
      }
      return;
    }
    if (pathname.startsWith('/wac/')) {
      const rest = pathname.slice('/wac/'.length);
      const slash = rest.indexOf('/');
      const slug = slash === -1 ? rest : rest.slice(0, slash);
      const rel = path.posix.normalize((slash === -1 ? 'screen.html' : rest.slice(slash + 1) || 'screen.html').replace(/^\/+/, ''));
      if (!/^[a-z0-9_-]+$/i.test(slug) || !rel || rel === '..' || rel.startsWith('../')) {
        res.writeHead(403).end('forbidden');
        return;
      }
      try {
        const wac = await loadWac(path.join(root, 'games', slug + '.wac'), slug);
        const body = wac.entries.get(rel);
        if (!body) { res.writeHead(404).end('not found'); return; }
        res.writeHead(200, {
          'content-type': types[path.posix.extname(rel).toLowerCase()] || 'application/octet-stream',
          'cache-control': 'no-cache',
        });
        res.end(body);
      } catch {
        res.writeHead(404).end('not found');
      }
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
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  });

  const SCREEN_GRACE_MS = Number(process.env.SCREEN_GRACE_MS ?? 8000);
  const PEER_GRACE_MS = Number(process.env.PEER_GRACE_MS ?? 6000);
  const wss = new WebSocketServer({ server, path: '/signal' });
  const rooms = new Map();

  const sendJson = (sock, msg) => {
    if (sock && sock.readyState === 1) {
      try { sock.send(JSON.stringify(msg)); } catch {}
    }
  };

  const cleanupPeerNow = (targetRoom, peerId) => {
    const p = targetRoom.peers.get(peerId);
    if (p && p.timer) clearTimeout(p.timer);
    targetRoom.peers.delete(peerId);
    sendJson(targetRoom.screen, { type: 'left', id: peerId });
    if (!targetRoom.screen && !targetRoom.screenTimer && targetRoom.peers.size === 0) {
      rooms.delete(targetRoom.code);
    }
  };

  const heartbeat = setInterval(() => {
    wss.clients.forEach((client) => {
      if (client.isAlive === false) {
        try { client.terminate(); } catch {}
        return;
      }
      client.isAlive = false;
      try { client.ping(); } catch {}
    });
  }, 25000);
  if (heartbeat.unref) heartbeat.unref();
  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', (ws) => {
    let room, id, role;
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    const send = (m) => sendJson(ws, m);

    const detach = (immediate = false) => {
      if (!room) return;
      if (ws.replaced) {
        room = null; id = null; role = null;
        return;
      }
      if (role === 'screen') {
        if (room.screen === ws) {
          room.screen = null;
          const targetRoom = room;
          if (immediate || SCREEN_GRACE_MS <= 0) {
            if (targetRoom.screenTimer) clearTimeout(targetRoom.screenTimer);
            targetRoom.screenTimer = null;
            targetRoom.peers.forEach((p) => {
              if (p.timer) clearTimeout(p.timer);
              sendJson(p.ws, { type: 'screen-left' });
            });
            rooms.delete(targetRoom.code);
          } else {
            if (targetRoom.screenTimer) clearTimeout(targetRoom.screenTimer);
            targetRoom.screenTimer = setTimeout(() => {
              targetRoom.screenTimer = null;
              if (targetRoom.screen) return;
              targetRoom.peers.forEach((p) => {
                if (p.timer) clearTimeout(p.timer);
                sendJson(p.ws, { type: 'screen-left' });
              });
              rooms.delete(targetRoom.code);
            }, SCREEN_GRACE_MS);
            if (targetRoom.screenTimer.unref) targetRoom.screenTimer.unref();
          }
        }
      } else if (id) {
        const targetRoom = room;
        const targetId = id;
        const p = targetRoom.peers.get(targetId);
        if (p && p.ws === ws) {
          p.ws = null;
          if (immediate || PEER_GRACE_MS <= 0) {
            cleanupPeerNow(targetRoom, targetId);
          } else {
            if (p.timer) clearTimeout(p.timer);
            p.timer = setTimeout(() => {
              const cur = targetRoom.peers.get(targetId);
              if (!cur || cur.ws) return;
              cleanupPeerNow(targetRoom, targetId);
            }, PEER_GRACE_MS);
            if (p.timer.unref) p.timer.unref();
          }
        }
      }
      room = null;
      id = null;
      role = null;
    };

    ws.on('message', (raw) => {
      ws.isAlive = true;
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m !== 'object') return;

      if (m.type === 'ping') {
        send({ type: 'pong', t: m.t });
        return;
      }

      if (m.type === 'hello') {
        const code = typeof m.code === 'string' ? m.code.trim().slice(0, 32) : '';
        if (!code || (m.role !== 'screen' && m.role !== 'controller')) return;
        if (room) detach(true);
        role = m.role;
        room = rooms.get(code) || { code, screen: null, screenTimer: null, peers: new Map() };
        rooms.set(code, room);
        if (role === 'screen') {
          if (room.screenTimer) {
            clearTimeout(room.screenTimer);
            room.screenTimer = null;
          }
          if (room.screen && room.screen !== ws && room.screen.readyState === 1) {
            room.screen.replaced = true;
            try { room.screen.close(4000, 'replaced'); } catch {}
          }
          room.screen = ws;
          room.peers.forEach((p, peerId) => {
            if (!p.ws && !p.timer) return;
            send({ type: 'peer', id: peerId, ...(p.nickname ? { nickname: p.nickname } : {}) });
          });
        } else {
          const rawCid = typeof m.clientId === 'string' ? m.clientId.trim() : '';
          const cid = /^[a-z0-9_-]{4,32}$/i.test(rawCid) ? rawCid : '';
          const nick = typeof m.nickname === 'string' ? m.nickname.trim().slice(0, 24) : '';
          id = cid || Math.random().toString(36).slice(2, 9);
          const existing = room.peers.get(id);
          if (existing) {
            if (existing.timer) {
              clearTimeout(existing.timer);
              existing.timer = null;
            }
            if (existing.ws && existing.ws !== ws && existing.ws.readyState === 1) {
              existing.ws.replaced = true;
              try { existing.ws.close(4002, 'reconnected'); } catch {}
            }
            existing.ws = ws;
            if (nick) existing.nickname = nick;
            sendJson(room.screen, {
              type: 'peer', id, reconnect: true,
              ...(existing.nickname ? { nickname: existing.nickname } : {}),
            });
          } else {
            room.peers.set(id, { ws, timer: null, nickname: nick });
            sendJson(room.screen, {
              type: 'peer', id,
              ...(nick ? { nickname: nick } : {}),
            });
          }
        }
        return;
      }

      if (m.type === 'signal' && room) {
        const target = role === 'screen' ? room.peers.get(m.to)?.ws : room.screen;
        sendJson(target, { type: 'signal', from: id, data: m.data });
        return;
      }

      if (m.type === 'relay' && room) {
        if (role === 'screen') {
          sendJson(room.peers.get(m.to)?.ws, { type: 'relay', from: 'screen', data: m.data });
        } else {
          sendJson(room.screen, { type: 'relay', from: id, data: m.data });
        }
        return;
      }

      if (m.type === 'kick' && room && role === 'screen') {
        const p = room.peers.get(m.to);
        if (p) {
          if (p.timer) clearTimeout(p.timer);
          room.peers.delete(m.to);
          if (p.ws) {
            p.ws.replaced = true;
            sendJson(p.ws, { type: 'kicked' });
            try { p.ws.close(4001, 'kicked'); } catch {}
          }
        }
        return;
      }

      if (m.type === 'bye' && room && role !== 'screen') {
        const targetRoom = room;
        const targetId = id;
        room = null;
        id = null;
        role = null;
        cleanupPeerNow(targetRoom, targetId);
      }
    });

    ws.on('close', () => detach(false));
  });

  return { server, wss };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server } = createServer();
  const port = Number(process.env.PORT || process.env.WATERCONSOLE_PORT || 4872);
  server.listen(port, () => console.log(`waterconsole: http://localhost:${port}`));
}
