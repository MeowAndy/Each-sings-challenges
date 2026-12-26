'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');
const { randomUUID, createHash } = require('node:crypto');

const REPO = 'MeowAndy/Each-sings-challenges-fonts';
const MB = 1024 * 1024;
const MAX = 64 * MB;
const INDEX = 'index.json.gz';
const sha = (b) => createHash('sha256').update(b).digest('hex');
// GitHub's contents endpoint identifies unchanged files by Git blob ID.
const gitId = (b) =>
  createHash('sha1')
    .update('blob ' + b.length + '\0')
    .update(b)
    .digest('hex');
const prefix = (digest, local = false) => (local ? 'ESCLocal' : 'ESCCloud') + digest.slice(0, 20);
const safe = (s) =>
  s
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .slice(0, 70)
    .trim() || 'TTF';
const builtin = new Map(
  Object.entries({
    ESCNotoSansSC: 'notosanssc',
    ESCMarker: 'lxgwmarkergothic',
    ESCXiaoWei: 'zcoolxiaowei',
    ESCHuangYou: 'zcoolqingkehuangyou',
    ESCKuaiLe: 'zcoolkuaile',
    ESCMaShan: 'mashanzheng',
    ESCLongCang: 'longcang',
    ESCZhiMang: 'zhimangxing',
    ESCLiuJian: 'liujianmaocao',
  })
);

function validateTTF(bytes) {
  if (bytes.length < 12 || bytes.length > MAX || ![0x00010000, 0x74727565].includes(bytes.readUInt32BE(0)))
    throw Error('请使用原始 .ttf 文件，文件大小不能超过 64 MB。');
  const n = bytes.readUInt16BE(4);
  if (n < 3 || 12 + n * 16 > bytes.length) throw Error('字体目录不完整。');
  const tags = new Set();
  for (let i = 12; i < 12 + 16 * n; i += 16) {
    const offset = bytes.readUInt32BE(i + 8),
      size = bytes.readUInt32BE(i + 12);
    if (offset + size > bytes.length) throw Error('字体文件不完整。');
    tags.add(bytes.toString('ascii', i, i + 4));
  }
  if (!['glyf', 'cmap', 'head', 'name'].every((t) => tags.has(t))) throw Error('缺少 TrueType 字体数据。');
}

function parseIndex(buf) {
  if (!buf.length || buf.length > 8 * MB) throw Error('字体目录大小无效。');
  const { version, fonts } = JSON.parse(gunzipSync(buf, { maxOutputLength: 32 * MB }).toString('utf8'));
  if (version !== 1 || !Array.isArray(fonts) || fonts.length === 0 || fonts.length > 3000)
    throw Error('字体目录版本无效。');
  const result = new Map();
  for (const f of fonts) {
    const { name, style, designer, source, license, licenseText, preview, size, sha256, family } = f;
    if (
      !/^[0-9a-f]{64}$/.test(sha256) ||
      family !== prefix(sha256) ||
      result.has(family) ||
      !Number.isSafeInteger(size) ||
      size < 512 ||
      size > MAX ||
      license !== 'OFL-1.1' ||
      typeof licenseText !== 'string' ||
      licenseText.length > 65536 ||
      !licenseText.match(/open font license/i) ||
      typeof preview !== 'string' ||
      preview.length > 65536 ||
      !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(preview) ||
      ![name, style, designer, source].every(
        (s) => typeof s === 'string' && s.length > 0 && s.length < 512
      ) ||
      !source.startsWith('https://')
    )
      throw Error('字体信息无效。');
    result.set(family, {
      name,
      style,
      designer,
      source,
      license,
      licenseText,
      preview,
      size,
      sha256,
      family,
    });
  }
  return result;
}

// Only the official repository supplies metadata. Mirrors may deliver bytes
// for an already known SHA-256, never a file name, command, or URL to open.
function locations(file) {
  const raw = 'https://raw.githubusercontent.com/' + REPO + '/main/' + file;
  const api = 'https://api.github.com/repos/' + REPO + '/contents/' + file + '?ref=main';
  return file === INDEX
    ? [raw, api]
    : [raw, api, 'https://cdn.jsdelivr.net/gh/' + REPO + '@main/' + file, 'https://gh-proxy.org/' + raw];
}

async function fetchBytes(fetch, url, max, onProgress, metadata = false) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), onProgress ? 14000 : 6500);
  const limit = setTimeout(() => abort.abort(), onProgress ? 1800000 : 90000);
  try {
    const response = await fetch(url, {
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: abort.signal,
      headers: {
        Accept: metadata
          ? 'application/vnd.github+json'
          : url.startsWith('https://api.github.com/')
            ? 'application/vnd.github.raw+json'
            : 'application/octet-stream',
      },
    });
    if (response.status !== 200 || !response.body || Number(response.headers.get('content-length')) > max)
      throw Error('无有效响应');
    const parts = [];
    let bytes = 0,
      last = 0;
    for await (const chunk of response.body) {
      timer.refresh();
      bytes += chunk.byteLength;
      if (bytes > max) throw Error('下载内容过大');
      parts.push(chunk);
      if (onProgress && Date.now() - last >= 160) {
        onProgress(Math.min(99, (bytes * 100) / max));
        last = Date.now();
      }
    }
    return Buffer.concat(parts, bytes);
  } finally {
    clearTimeout(timer);
    clearTimeout(limit);
    abort.abort();
  }
}
async function write(file, data) {
  const temp = file + '.' + randomUUID() + '.tmp';
  await fs.mkdir(path.dirname(file), { recursive: true });
  try {
    await fs.writeFile(temp, data, { flag: 'wx' });
    await fs.rename(temp, file);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}
async function read(file, max) {
  const s = await fs.lstat(file);
  if (!s.isFile() || s.size > max) throw Error('文件大小或类型无效。');
  return fs.readFile(file);
}

function createStore({
  root,
  fetch,
  progress = () => {},
  seed = path.join(__dirname, 'font-index.json.gz'),
}) {
  const folder = path.join(root, 'TTF'),
    saved = path.join(root, 'catalog.gz');
  const local = new Map(),
    pending = new Map();
  let cloud, initTask, syncTask, revision;
  const cloudFile = (f) => path.join(folder, '云端', safe(f.name) + '_' + f.sha256.slice(0, 8) + '.ttf');
  const fileFor = (f) => (f.local ? f.file : cloudFile(f));
  const licenseFile = (f) => cloudFile(f).slice(0, -4) + '_OFL.txt';
  async function initialize() {
    const initial = await read(seed, 8 * MB);
    cloud = parseIndex(initial);
    revision = gitId(initial);
    try {
      const bytes = await read(saved, 8 * MB);
      const cached = parseIndex(bytes);
      if ([...cloud.keys()].every((k) => cached.has(k))) revision = gitId(bytes);
      for (const [k, f] of cached) if (!cloud.has(k)) cloud.set(k, f);
    } catch {
      /* the app ships an offline catalogue */
    }
    const dir = path.join(folder, '本地导入');
    await fs.mkdir(dir, { recursive: true });
    for (const leaf of await fs.readdir(dir)) {
      const m = /^(.+)__([0-9a-f]{64})\.ttf$/.exec(leaf);
      if (!m) continue;
      const file = path.join(dir, leaf),
        s = await fs.lstat(file).catch(() => null);
      if (!s?.isFile() || s.size > MAX) continue;
      const family = prefix(m[2], true);
      local.set(family, { family, name: m[1], file, local: true, style: '本地', size: s.size, sha256: m[2] });
    }
  }
  function init() {
    return (initTask ??= initialize().catch((e) => {
      initTask = null;
      throw e;
    }));
  }
  async function refresh() {
    // Avoid re-downloading the previews on every visit to the gallery.
    let expected;
    try {
      const data = await fetchBytes(fetch, locations(INDEX)[1] + '&metadata=1', 65536, null, true);
      const meta = JSON.parse(data.toString('utf8'));
      if (meta.path === INDEX && /^[0-9a-f]{40}$/.test(meta.sha)) {
        if (meta.sha === revision) return true;
        expected = meta.sha;
      }
    } catch {
      /* a blocked or rate-limited API still allows a raw download */
    }
    for (const url of locations(INDEX)) {
      try {
        const data = await fetchBytes(fetch, url, 8 * MB);
        if (expected && gitId(data) !== expected) continue;
        const next = parseIndex(data);
        // Never make a saved project lose an existing family on a stale CDN.
        if ([...cloud.keys()].some((k) => !next.has(k))) continue;
        await write(saved, data);
        cloud = next;
        revision = gitId(data);
        return true;
      } catch {
        /* try the other official GitHub endpoint */
      }
    }
    return false;
  }
  async function record(f) {
    const { file, licenseText, sha256, ...visible } = f;
    const stat = await fs.lstat(fileFor(f)).catch(() => null);
    return { ...visible, cached: !!stat?.isFile() && stat.size === f.size };
  }
  async function catalog(refreshNow = false) {
    await init();
    const online = refreshNow
      ? await (syncTask ??= refresh().finally(() => {
          syncTask = null;
        }))
      : false;
    return { online, fonts: await Promise.all([...cloud.values(), ...local.values()].map(record)) };
  }
  async function get(f, allowNetwork) {
    let data = await read(fileFor(f), MAX).catch(() => null);
    if (!data || data.length !== f.size || sha(data) !== f.sha256) {
      if (f.local) throw Error('本地字体已更改或缺失，请重新导入原始 TTF。');
      if (!allowNetwork) throw Error('需要下载字体。');
      data = null;
      for (const url of locations('fonts/' + f.sha256.slice(0, 20) + '/font.ttf')) {
        progress({ family: f.family, percent: 0 });
        try {
          const bytes = await fetchBytes(fetch, url, f.size, (percent) =>
            progress({ family: f.family, percent })
          );
          if (bytes.length !== f.size || sha(bytes) !== f.sha256) continue;
          validateTTF(bytes);
          data = bytes;
          break;
        } catch {
          /* try a different host */
        }
      }
      if (!data) throw Error('字体下载或校验失败，请检查网络后重试。');
      await write(licenseFile(f), f.licenseText);
      await write(fileFor(f), data);
    }
    validateTTF(data);
    progress({ family: f.family, percent: 100 });
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  async function load(family, allowNetwork = false) {
    await init();
    const f = cloud.get(family) || local.get(family);
    if (!f) throw Error('没有找到该字体，请刷新字体库或重新导入。');
    if (!pending.has(family))
      pending.set(
        family,
        get(f, allowNetwork).finally(() => pending.delete(family))
      );
    return pending.get(family);
  }
  async function importFiles(paths) {
    await init();
    const results = new Map();
    for (const file of paths) {
      if (path.extname(file).toLowerCase() !== '.ttf') throw Error('请选择 TTF 文件。');
      const bytes = await read(file, MAX);
      validateTTF(bytes);
      const sha256 = sha(bytes),
        family = prefix(sha256, true);
      const name = local.get(family)?.name || safe(path.parse(file).name);
      const target = path.join(folder, '本地导入', name + '__' + sha256 + '.ttf');
      const item = { local: true, file: target, name, family, style: '本地', sha256, size: bytes.length };
      await write(target, bytes);
      local.set(family, item);
      results.set(family, await record(item));
    }
    return [...results.values()];
  }
  async function license(family) {
    await init();
    const f = cloud.get(family);
    if (!f) throw Error('没有找到该字体的授权。');
    const file = licenseFile(f);
    await write(file, f.licenseText);
    return file;
  }
  return { catalog, load, importFiles, license, folder, init };
}

function registerFonts({ app, dialog, shell, handle, window, session }) {
  let store;
  function current() {
    if (!store) {
      const s = session.fromPartition('esc-font-files', { cache: false });
      store = createStore({
        root: path.join(app.getPath('userData'), 'FontLibrary'),
        fetch: (url, opts) => s.fetch(url, { ...opts, bypassCustomProtocolHandlers: true }),
        progress: (event) => {
          const w = window();
          if (w && !w.isDestroyed()) w.webContents.send('fontProgress', event);
        },
      });
    }
    return store;
  }
  async function show(p) {
    if (await shell.openPath(p)) throw Error('无法打开文件或目录。');
  }
  handle('fontCatalog', (refresh) => current().catalog(refresh === true));
  handle('fontRead', (family, network) => current().load(family, network === true));
  handle('fontFolder', async () => {
    await current().init();
    return show(current().folder);
  });
  handle('fontLicense', async (family) => {
    if (builtin.has(family)) {
      const root = app.isPackaged
        ? path.join(process.resourcesPath, 'notices', 'fonts')
        : path.join(__dirname, 'fonts');
      return show(path.join(root, builtin.get(family), 'OFL.txt'));
    }
    return show(await current().license(family));
  });
  handle('fontImport', async () => {
    const files = await dialog.showOpenDialog(window(), {
      title: '导入本地字体',
      filters: [{ name: 'TrueType 字体', extensions: ['ttf'] }],
      properties: ['openFile', 'multiSelections'],
    });
    return files.canceled ? [] : current().importFiles(files.filePaths);
  });
}
module.exports = { createStore, validateTTF, parseIndex, locations, registerFonts };
