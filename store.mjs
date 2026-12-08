import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = process.env.WATERCONSOLE_DATA_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), 'data');
const DB_PATH = path.join(DATA_DIR, 'waterconsole.db');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const ADMIN_PATH = path.join(DATA_DIR, 'admin.json');

const DEFAULT_FEATURES = {
  persistentData: true,
  highScores: true,
  accounts: true,
  stableGuestUid: true,
  deviceMotion: true,
  playerSilencing: true,
  externalUrls: false,
  rateLimit: true,
  wacUpload: true,
  ads: false, // always false
};

function ensureDataDir() { fs.mkdirSync(DATA_DIR, { recursive: true }); }

function loadJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function saveJson(file, value) {
  ensureDataDir();
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

export function loadConfig() {
  ensureDataDir();
  const raw = loadJson(CONFIG_PATH, {});
  const features = { ...DEFAULT_FEATURES, ...(raw.features || {}), ads: false };
  const cfg = { features, limits: { persistBytesPerUidGame: 1024 * 1024, ...(raw.limits || {}) } };
  return cfg;
}

export function saveConfig(cfg) {
  const clean = {
    features: { ...DEFAULT_FEATURES, ...(cfg.features || {}), ads: false },
    limits: { persistBytesPerUidGame: 1024 * 1024, ...(cfg.limits || {}) },
  };
  saveJson(CONFIG_PATH, clean);
  return clean;
}

export function getPublicConfig(cfg) {
  return { features: { ...cfg.features, ads: false } };
}

// --- admin ---
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt:')) return false;
  const [, salt, hash] = stored.split(':');
  const got = crypto.scryptSync(String(password), salt, 64).toString('hex');
  try { return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(got, 'hex')); } catch { return false; }
}

export function ensureAdmin() {
  ensureDataDir();
  let admin = loadJson(ADMIN_PATH, null);
  if (!admin || !admin.passwordHash) {
    const password = crypto.randomBytes(9).toString('base64url');
    admin = { passwordHash: hashPassword(password), createdAt: new Date().toISOString() };
    saveJson(ADMIN_PATH, admin);
    console.log(`[waterconsole] admin password (save it): ${password}`);
    console.log(`[waterconsole] stored in ${ADMIN_PATH}`);
  }
  return admin;
}

export function verifyAdminPassword(password) {
  const admin = loadJson(ADMIN_PATH, null);
  return !!(admin && verifyPassword(password, admin.passwordHash));
}

export function setAdminPassword(password) {
  const admin = loadJson(ADMIN_PATH, {});
  admin.passwordHash = hashPassword(password);
  admin.updatedAt = new Date().toISOString();
  saveJson(ADMIN_PATH, admin);
}

// --- db ---
let db;
export function getDb() {
  if (db) return db;
  ensureDataDir();
  db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      kind TEXT NOT NULL, -- admin | user
      user_id TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS guest_links (
      user_id TEXT NOT NULL,
      guest_uid TEXT NOT NULL,
      game_id TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      PRIMARY KEY(user_id, guest_uid, game_id)
    );
    CREATE TABLE IF NOT EXISTS persist (
      game_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(game_id, uid, key)
    );
    CREATE TABLE IF NOT EXISTS high_scores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id TEXT NOT NULL,
      uid TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT '',
      version TEXT NOT NULL DEFAULT '',
      score REAL NOT NULL,
      data TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_high_scores_game ON high_scores(game_id, level, version, score DESC);
  `);
  return db;
}

function pruneSessions(db) {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
}

export function createSession(kind, userId = null, ttlMs = 7 * 24 * 3600 * 1000) {
  const db = getDb(); pruneSessions(db);
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('INSERT INTO sessions(token,kind,user_id,created_at,expires_at) VALUES(?,?,?,?,?)')
    .run(token, kind, userId, now, now + ttlMs);
  return { token, expiresAt: now + ttlMs };
}

export function getSession(token) {
  if (!token) return null;
  const db = getDb();
  const row = db.prepare('SELECT token,kind,user_id,created_at,expires_at FROM sessions WHERE token=?').get(token);
  if (!row) return null;
  if (row.expires_at < Date.now()) { db.prepare('DELETE FROM sessions WHERE token=?').run(token); return null; }
  return row;
}

export function deleteSession(token) {
  if (!token) return;
  getDb().prepare('DELETE FROM sessions WHERE token=?').run(token);
}

// --- users ---
function normUsername(u) { return String(u || '').trim().toLowerCase().slice(0, 32); }
function validUsername(u) { return /^[a-z0-9_-]{3,32}$/.test(u); }

export function createUser(username, password) {
  const u = normUsername(username);
  if (!validUsername(u)) throw new Error('invalid_username');
  if (String(password || '').length < 6) throw new Error('invalid_password');
  const db = getDb();
  const id = crypto.randomUUID();
  try {
    db.prepare('INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)')
      .run(id, u, hashPassword(password), Date.now());
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new Error('username_taken');
    throw e;
  }
  return { id, username: u };
}

export function authUser(username, password) {
  const u = normUsername(username);
  const db = getDb();
  const row = db.prepare('SELECT id,username,password_hash FROM users WHERE username=?').get(u);
  if (!row || !verifyPassword(password, row.password_hash)) return null;
  return { id: row.id, username: row.username };
}

export function getUserById(id) {
  if (!id) return null;
  return getDb().prepare('SELECT id,username,created_at FROM users WHERE id=?').get(id) || null;
}

export function linkGuestUid(userId, guestUid, gameId = '') {
  const db = getDb();
  db.prepare('INSERT OR IGNORE INTO guest_links(user_id,guest_uid,game_id,created_at) VALUES(?,?,?,?)')
    .run(userId, String(guestUid), String(gameId || ''), Date.now());
}

// --- persist ---
export function persistGet(gameId, uid, keys) {
  const db = getDb();
  const gid = String(gameId || '');
  const uidStr = String(uid || '');
  if (Array.isArray(keys) && keys.length) {
    const out = {};
    const stmt = db.prepare('SELECT key,value FROM persist WHERE game_id=? AND uid=? AND key=?');
    for (const k of keys) {
      const row = stmt.get(gid, uidStr, String(k));
      if (row) out[row.key] = JSON.parse(row.value);
    }
    return out;
  }
  const rows = db.prepare('SELECT key,value FROM persist WHERE game_id=? AND uid=?').all(gid, uidStr);
  const out = {};
  for (const r of rows) out[r.key] = JSON.parse(r.value);
  return out;
}

export function persistSet(gameId, uid, key, value, limitBytes) {
  const db = getDb();
  const gid = String(gameId || '');
  const uidStr = String(uid || '');
  const k = String(key || '');
  const val = JSON.stringify(value);
  const sizeRow = db.prepare('SELECT COALESCE(SUM(LENGTH(value)),0) as bytes FROM persist WHERE game_id=? AND uid=? AND key!=?').get(gid, uidStr, k);
  const nextBytes = (sizeRow?.bytes || 0) + Buffer.byteLength(val);
  if (nextBytes > limitBytes) throw new Error('persist_limit');
  db.prepare('INSERT INTO persist(game_id,uid,key,value,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(game_id,uid,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at')
    .run(gid, uidStr, k, val, Date.now());
  return { ok: true };
}

export function persistSize(gameId, uid) {
  const row = getDb().prepare('SELECT COALESCE(SUM(LENGTH(value)),0) as bytes FROM persist WHERE game_id=? AND uid=?').get(String(gameId || ''), String(uid || ''));
  return row?.bytes || 0;
}

// --- high scores ---
export function addHighScore({ gameId, uid, level = '', version = '', score = 0, data = '' }) {
  const db = getDb();
  db.prepare('INSERT INTO high_scores(game_id,uid,level,version,score,data,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(String(gameId || ''), String(uid || ''), String(level || ''), String(version || ''), Number(score) || 0, JSON.stringify(data ?? ''), Date.now());
}

export function getHighScores({ gameId, level = '', version = '', limit = 20 }) {
  const db = getDb();
  return db.prepare('SELECT uid,level,version,score,data,created_at FROM high_scores WHERE game_id=? AND level=? AND version=? ORDER BY score DESC, created_at ASC LIMIT ?')
    .all(String(gameId || ''), String(level || ''), String(version || ''), Math.max(1, Math.min(100, Number(limit) || 20)))
    .map(r => ({ ...r, data: JSON.parse(r.data) }));
}

export function stats() {
  const db = getDb();
  const users = db.prepare('SELECT COUNT(*) as n FROM users').get().n;
  const persistRows = db.prepare('SELECT COUNT(*) as n FROM persist').get().n;
  const scores = db.prepare('SELECT COUNT(*) as n FROM high_scores').get().n;
  return { users, persistRows, scores };
}
