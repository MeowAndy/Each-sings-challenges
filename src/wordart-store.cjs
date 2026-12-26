'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const Model = require('./model.js');

const repo = 'MeowAndy/Each-sings-challenges-wordart';
const endpoints = [
  'https://api.github.com/repos/' + repo + '/contents/catalog.json?ref=main',
  'https://raw.githubusercontent.com/' + repo + '/main/catalog.json',
];
const maxBytes = 1024 * 1024;
const fields = ['id', 'name', 'category', 'source', 'color', 'strokeColor', 'stroke', 'fx'];
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, keys) =>
  record(value) && Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k));
const color = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const label = (value, limit) =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= limit &&
  value === value.trim() &&
  !/[<>\p{Cc}\p{Cf}\p{Cs}]|:\/\/|(?:javascript|data|file):/iu.test(value);

// A preset is data only. Never accept markup, executable expressions, font URLs
// or projects from this channel. Keep sparse fx so the editor supplies defaults.
function parseCatalog(bytes) {
  if (!bytes.length || bytes.length > maxBytes) throw Error('艺术字目录大小无效。');
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (
    !exact(data, ['version', 'revision', 'styles']) ||
    data.version !== 1 ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 1 ||
    !Array.isArray(data.styles) ||
    !data.styles.length ||
    data.styles.length > 2000
  )
    throw Error('艺术字目录版本或数量无效。');
  const ids = new Set(),
    names = new Set();
  for (const style of data.styles) {
    if (
      !exact(style, fields) ||
      typeof style.id !== 'string' ||
      style.id.length > 64 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(style.id) ||
      !label(style.name, 40) ||
      !label(style.category, 24) ||
      !label(style.source, 120) ||
      !color(style.color) ||
      !color(style.strokeColor) ||
      !Number.isFinite(style.stroke) ||
      style.stroke < 0 ||
      style.stroke > 2 ||
      !record(style.fx) ||
      Object.keys(style.fx).some((key) => !Object.hasOwn(Model.lyricDefaults, key))
    )
      throw Error('艺术字样式无效。');
    Model.lyricEffects(style.fx);
    const name = style.name.normalize('NFKC').toLowerCase();
    if (ids.has(style.id) || names.has(name)) throw Error('艺术字名称或编号重复。');
    ids.add(style.id);
    names.add(name);
  }
  return data;
}

async function read(file) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size > maxBytes) throw Error('艺术字目录文件无效。');
  return parseCatalog(await fs.readFile(file));
}

async function save(file, bytes) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  await fs.mkdir(path.dirname(file), { recursive: true });
  try {
    await fs.writeFile(tmp, bytes, { flag: 'wx' });
    await fs.rename(tmp, file);
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
}

async function request(fetch, url) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 8000);
  try {
    const response = await fetch(url, {
      signal: abort.signal,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      headers: { Accept: url === endpoints[0] ? 'application/vnd.github.raw+json' : 'application/json' },
    });
    const size = response.headers.get('content-length');
    if (response.status !== 200 || !response.body || Number(size) > maxBytes)
      throw Error('下载艺术字目录失败。');
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.byteLength;
      if (length > maxBytes) throw Error('艺术字目录过大。');
      chunks.push(chunk);
    }
    // Compressed transfers report the length of the bytes before decompression.
    if (size !== null && !response.headers.get('content-encoding') && length !== Number(size))
      throw Error('艺术字目录不完整。');
    return Buffer.concat(chunks, length);
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

// Each published revision is immutable. IDs also identify favorites on disk.
function newer(current, next) {
  if (next.revision <= current.revision) return false;
  const ids = new Set(next.styles.map((s) => s.id));
  return current.styles.every((s) => ids.has(s.id));
}

function createWordArtStore({ root, fetch, seed = path.join(__dirname, 'wordart.json') }) {
  const file = path.join(root, 'catalog.json');
  let current, loading, refreshing;
  async function init() {
    current = await read(seed);
    const cached = await read(file).catch(() => null);
    if (cached && newer(current, cached)) current = cached;
  }
  async function refresh() {
    for (const url of endpoints) {
      try {
        const bytes = await request(fetch, url);
        const next = parseCatalog(bytes);
        if (isDeepStrictEqual(next, current)) return true;
        if (!newer(current, next)) continue;
        await save(file, bytes);
        current = next;
        return true;
      } catch {
        // A blocked, rate-limited or stale route cannot displace the local set.
      }
    }
    return false;
  }
  async function catalog(sync = false) {
    await (loading ??= init().catch((error) => {
      loading = null;
      throw error;
    }));
    const online =
      sync === true &&
      (await (refreshing ??= refresh().finally(() => {
        refreshing = null;
      })));
    return { revision: current.revision, styles: current.styles, online };
  }
  return { catalog };
}

function registerWordArt({ app, session, shell, handle }) {
  let store;
  handle('wordArtCatalog', (refresh) => {
    if (!store) {
      const transport = session.fromPartition('esc-wordart', { cache: false });
      store = createWordArtStore({
        root: path.join(app.getPath('userData'), 'WordArt'),
        fetch: (url, opts) => transport.fetch(url, { ...opts, bypassCustomProtocolHandlers: true }),
      });
    }
    return store.catalog(refresh === true);
  });
  handle('wordArtHome', () => shell.openExternal('https://github.com/' + repo));
}

module.exports = { registerWordArt, createWordArtStore, parseCatalog };
