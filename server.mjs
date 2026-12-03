import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { buildWacMeta, loadWac, parseZip } from './wac.mjs';
import {
  loadConfig, saveConfig, getPublicConfig, ensureAdmin, verifyAdminPassword, setAdminPassword,
  createSession, getSession, deleteSession, createUser, authUser, getUserById, linkGuestUid,
  persistGet, persistSet, addHighScore, getHighScores, stats,
} from './store.mjs';

const baseDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(baseDir, 'public');
const docsRoot = path.join(baseDir, 'docs');
const catalogUrl = process.env.CATALOG_URL || 'https://www.airconsole.com/games';
const catalog = { at: 0, games: [], inflight: null };
let cfg = loadConfig();
ensureAdmin();

function readCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function cookie(name, value, opts = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push('Path=/');
  parts.push('HttpOnly');
  parts.push('SameSite=Lax');
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  if (opts.secure) parts.push('Secure');
  if (opts.clear) parts.push('Max-Age=0');
  return parts.join('; ');
}
async function readBody(req, limit = 256 * 1024) {
  const chunks = []; let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) throw new Error('too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function readJson(req, limit) {
  const buf = await readBody(req, limit);
  if (!buf.length) return {};
  return JSON.parse(buf.toString('utf8'));
}
function json(res, status, data, extraHeaders = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders });
  res.end(JSON.stringify(data));
}
function adminSession(req) {
  const tok = readCookies(req).wc_admin;
  const s = getSession(tok);
  return s && s.kind === 'admin' ? s : null;
}
function userSession(req) {
  const tok = readCookies(req).wc_user;
  const s = getSession(tok);
  if (!s || s.kind !== 'user') return null;
  const user = getUserById(s.user_id);
  return user ? { ...s, user } : null;
}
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
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.ico': 'image/x-icon',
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
      if (!entry.isFile() || !/\.(wac|zip)$/i.test(entry.name)) continue;
      const slug = entry.name.replace(/\.(wac|zip)$/i, '');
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
    const reqUrl = new URL(req.url, 'http://localhost');
    const secure = req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted;

    // --- public config ---
    if (pathname === '/api/config' && req.method === 'GET') {
      return json(res, 200, getPublicConfig(cfg));
    }

    // --- admin ---
    if (pathname === '/api/admin/login' && req.method === 'POST') {
      try {
        const body = await readJson(req);
        if (!verifyAdminPassword(body.password || '')) return json(res, 401, { error: 'bad_password' });
        const s = createSession('admin', null, 7 * 24 * 3600 * 1000);
        res.setHeader('Set-Cookie', cookie('wc_admin', s.token, { maxAge: 7 * 24 * 3600, secure }));
        return json(res, 200, { ok: true });
      } catch { return json(res, 400, { error: 'bad_request' }); }
    }
    if (pathname === '/api/admin/logout' && req.method === 'POST') {
      const c = readCookies(req).wc_admin; deleteSession(c);
      res.setHeader('Set-Cookie', cookie('wc_admin', '', { clear: true, secure }));
      return json(res, 200, { ok: true });
    }
    if (pathname === '/api/admin/me' && req.method === 'GET') {
      return json(res, 200, { admin: !!adminSession(req) });
    }
    if (pathname === '/api/admin/config' && req.method === 'GET') {
      if (!adminSession(req)) return json(res, 401, { error: 'unauthorized' });
      return json(res, 200, { config: cfg, stats: stats() });
    }
    if (pathname === '/api/admin/config' && req.method === 'POST') {
      if (!adminSession(req)) return json(res, 401, { error: 'unauthorized' });
      try {
        const body = await readJson(req);
        cfg = saveConfig({ features: { ...cfg.features, ...(body.features || {}) }, limits: { ...cfg.limits, ...(body.limits || {}) } });
        return json(res, 200, { config: cfg });
      } catch { return json(res, 400, { error: 'bad_request' }); }
    }
    if (pathname === '/api/admin/password' && req.method === 'POST') {
      if (!adminSession(req)) return json(res, 401, { error: 'unauthorized' });
      try {
        const body = await readJson(req);
        const pw = String(body.password || '');
        if (pw.length < 8) return json(res, 400, { error: 'password_too_short' });
        setAdminPassword(pw);
        return json(res, 200, { ok: true });
      } catch { return json(res, 400, { error: 'bad_request' }); }
    }

    // --- user accounts ---
    if (pathname === '/api/auth/register' && req.method === 'POST') {
      if (!cfg.features.accounts) return json(res, 403, { error: 'accounts_disabled' });
      try {
        const body = await readJson(req);
        const user = createUser(body.username, body.password);
        const s = createSession('user', user.id, 30 * 24 * 3600 * 1000);
        res.setHeader('Set-Cookie', cookie('wc_user', s.token, { maxAge: 30 * 24 * 3600, secure }));
        return json(res, 200, { user });
      } catch (e) { return json(res, 400, { error: e.message || 'bad_request' }); }
    }
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      if (!cfg.features.accounts) return json(res, 403, { error: 'accounts_disabled' });
      try {
        const body = await readJson(req);
        const user = authUser(body.username, body.password);
        if (!user) return json(res, 401, { error: 'bad_credentials' });
        const s = createSession('user', user.id, 30 * 24 * 3600 * 1000);
        res.setHeader('Set-Cookie', cookie('wc_user', s.token, { maxAge: 30 * 24 * 3600, secure }));
        return json(res, 200, { user });
      } catch { return json(res, 400, { error: 'bad_request' }); }
    }
    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      deleteSession(readCookies(req).wc_user);
      res.setHeader('Set-Cookie', cookie('wc_user', '', { clear: true, secure }));
      return json(res, 200, { ok: true });
    }
    if (pathname === '/api/auth/me' && req.method === 'GET') {
      const s = userSession(req);
      return json(res, 200, { user: s ? s.user : null });
    }
    if (pathname === '/api/auth/link-guest' && req.method === 'POST') {
      if (!cfg.features.accounts) return json(res, 403, { error: 'accounts_disabled' });
      const s = userSession(req);
      if (!s) return json(res, 401, { error: 'unauthorized' });
      try {
        const body = await readJson(req);
        if (body.guestUid) linkGuestUid(s.user.id, body.guestUid, body.gameId || '');
        return json(res, 200, { ok: true });
      } catch { return json(res, 400, { error: 'bad_request' }); }
    }

    // --- persistence ---
    if (pathname === '/api/persist' && req.method === 'GET') {
      if (!cfg.features.persistentData) return json(res, 403, { error: 'disabled' });
      const gameId = String(reqUrl.searchParams.get('gameId') || '');
      const uid = String(reqUrl.searchParams.get('uid') || '');
      const keys = reqUrl.searchParams.getAll('key');
      if (!gameId || !uid) return json(res, 400, { error: 'missing_params' });
      return json(res, 200, { data: persistGet(gameId, uid, keys.length ? keys : null) });
    }
    if (pathname === '/api/persist' && req.method === 'POST') {
      if (!cfg.features.persistentData) return json(res, 403, { error: 'disabled' });
      try {
        const body = await readJson(req, 512 * 1024);
        const { gameId, uid, key, value } = body || {};
        if (!gameId || !uid || !key) return json(res, 400, { error: 'missing_params' });
        persistSet(gameId, uid, key, value, cfg.limits.persistBytesPerUidGame);
        return json(res, 200, { ok: true });
      } catch (e) { return json(res, 400, { error: e.message || 'bad_request' }); }
    }

    // --- high scores ---
    if (pathname === '/api/highscores' && req.method === 'GET') {
      if (!cfg.features.highScores) return json(res, 403, { error: 'disabled' });
      const gameId = String(reqUrl.searchParams.get('gameId') || '');
      if (!gameId) return json(res, 400, { error: 'missing_params' });
      return json(res, 200, { scores: getHighScores({ gameId, level: reqUrl.searchParams.get('level') || '', version: reqUrl.searchParams.get('version') || '', limit: reqUrl.searchParams.get('limit') || 20 }) });
    }
    if (pathname === '/api/highscores' && req.method === 'POST') {
      if (!cfg.features.highScores) return json(res, 403, { error: 'disabled' });
      try {
        const body = await readJson(req);
        if (!body.gameId || !body.uid) return json(res, 400, { error: 'missing_params' });
        addHighScore(body);
        return json(res, 200, { ok: true });
      } catch { return json(res, 400, { error: 'bad_request' }); }
    }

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
      if (!cfg.features.wacUpload && !adminSession(req)) return json(res, 403, { error: 'wac_upload_disabled' });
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
        const rawName = (reqUrl.searchParams.get('name') || 'game').replace(/\.(wac|zip)$/i, '');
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
        let wac;
        try { wac = await loadWac(path.join(root, 'games', slug + '.wac'), slug); }
        catch { wac = await loadWac(path.join(root, 'games', slug + '.zip'), slug); }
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
    else if (pathname === '/admin') pathname = '/admin.html';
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

    ws._msgN = 0; ws._msgT = Date.now();
    ws.on('message', (raw) => {
      ws.isAlive = true;
      if (cfg.features.rateLimit) {
        const now = Date.now();
        if (now - ws._msgT > 1000) { ws._msgT = now; ws._msgN = 0; }
        if (++ws._msgN > 120) return;
      }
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
          const rawUid = typeof m.uid === 'string' ? m.uid.trim().slice(0, 64) : '';
          const uid = /^[a-zA-Z0-9_-]{4,64}$/.test(rawUid) ? rawUid : '';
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
            if (uid) existing.uid = uid;
            sendJson(room.screen, {
              type: 'peer', id, reconnect: true,
              ...(existing.nickname ? { nickname: existing.nickname } : {}),
              ...(existing.uid ? { uid: existing.uid } : {}),
            });
          } else {
            room.peers.set(id, { ws, timer: null, nickname: nick, uid });
            sendJson(room.screen, {
              type: 'peer', id,
              ...(nick ? { nickname: nick } : {}),
              ...(uid ? { uid } : {}),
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
