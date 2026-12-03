import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const cache = new Map();

export function parseZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('Invalid .wac archive');
  const minOffset = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) throw new Error('Missing ZIP directory');

  const totalEntries = buf.readUInt16LE(eocd + 10);
  let cdOffset = buf.readUInt32LE(eocd + 16);
  const rawEntries = new Map();

  for (let i = 0; i < totalEntries; i++) {
    if (cdOffset + 46 > buf.length || buf.readUInt32LE(cdOffset) !== 0x02014b50) {
      throw new Error('Corrupt ZIP central directory');
    }
    const method = buf.readUInt16LE(cdOffset + 10);
    const compSize = buf.readUInt32LE(cdOffset + 20);
    const nameLen = buf.readUInt16LE(cdOffset + 28);
    const extraLen = buf.readUInt16LE(cdOffset + 30);
    const commentLen = buf.readUInt16LE(cdOffset + 32);
    const localOffset = buf.readUInt32LE(cdOffset + 42);
    const rawName = buf.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8');
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (rawName.endsWith('/')) continue;
    const norm = path.posix.normalize(rawName.replace(/\\/g, '/').replace(/^\/+/, ''));
    if (!norm || norm === '.' || norm === '..' || norm.startsWith('../')) continue;

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error('Corrupt ZIP local header');
    }
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compSize);

    let data;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = zlib.inflateRawSync(compressed);
    else throw new Error('Unsupported ZIP compression method: ' + method);

    rawEntries.set(norm, data);
  }

  // If packaged with a single root folder (e.g. mygame/screen.html), unwrap it
  if (!rawEntries.has('screen.html') && rawEntries.size > 0) {
    const roots = new Set([...rawEntries.keys()].map((k) => k.split('/')[0]));
    if (roots.size === 1) {
      const prefix = [...roots][0] + '/';
      if (rawEntries.has(prefix + 'screen.html')) {
        const unwrapped = new Map();
        for (const [k, v] of rawEntries) unwrapped.set(k.slice(prefix.length), v);
        return unwrapped;
      }
    }
  }
  return rawEntries;
}

function pickAsset(entries, manifest, keys, candidates) {
  for (const key of keys) {
    const v = manifest[key];
    if (typeof v === 'string' && v && entries.has(v)) return v;
  }
  for (const c of candidates) if (entries.has(c)) return c;
  return '';
}

export function buildWacMeta(slug, entries) {
  let manifest = {};
  if (entries.has('manifest.json')) {
    try {
      const parsed = JSON.parse(entries.get('manifest.json').toString('utf8'));
      if (parsed && typeof parsed === 'object') manifest = parsed;
    } catch {}
  }
  const screenRel = typeof manifest.screen === 'string' && entries.has(manifest.screen) ? manifest.screen : 'screen.html';
  if (!entries.has(screenRel)) throw new Error('Missing screen.html inside .wac');

  // icon: manifest icon/cover -> icon.png/svg -> cover.png/svg -> other cover formats
  const iconRel = pickAsset(entries, manifest, ['icon', 'cover'], [
    'icon.png', 'icon.svg',
    'cover.png', 'cover.svg',
    'cover.jpg', 'cover.jpeg', 'cover.webp',
  ]);
  const icon = iconRel ? `wac/${slug}/${iconRel}` : '';

  return {
    id: `wac/${slug}/${screenRel}`,
    name: String(manifest.name || slug),
    description: String(manifest.description || 'Local .wac game package.'),
    author: String(manifest.author || ''),
    min: Number(manifest.min) || 1,
    max: manifest.max ? Number(manifest.max) : null,
    category: String(manifest.category || 'local'),
    icon,
    cover: icon,
    screen: `wac/${slug}/${screenRel}`,
    landing: null,
    format: 'wac',
  };
}

export async function loadWac(filePath, slug) {
  const st = await fs.stat(filePath);
  const cached = cache.get(filePath);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached;
  const buf = await fs.readFile(filePath);
  const entries = parseZip(buf);
  const meta = buildWacMeta(slug, entries);
  const item = { mtimeMs: st.mtimeMs, size: st.size, entries, meta };
  cache.set(filePath, item);
  return item;
}
