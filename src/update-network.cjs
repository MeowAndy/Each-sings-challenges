'use strict';

const { createHash, verify } = require('node:crypto');
const fs = require('node:fs/promises');
const { createReadStream, readFileSync } = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const root = 'https://github.com/MeowAndy/Each-sings-challenges/releases';
const api = 'https://api.github.com/repos/MeowAndy/Each-sings-challenges/releases';
const publicKey = readFileSync(path.join(__dirname, 'update-public.pem'));
const BLOCK = 4 * 1024 * 1024;
const MAX_MANIFEST = 65536;
const routes = [
  { name: 'GitHub 直连', prefix: '' },
  { name: 'GitHub 官方 API', api: true },
  { name: '加速线路 1 · GH-Proxy', prefix: 'https://gh-proxy.org/' },
  { name: '加速线路 2 · GHProxy.net', prefix: 'https://ghproxy.net/' },
];
const versionRE = /^(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/;
const filename = (version) => 'Each-Sings-Challenges-Setup-' + version + '-x64.exe';
const installerUrl = (version) => root + '/download/v' + version + '/' + filename(version);
const hash256 = (data) => createHash('sha256').update(data).digest('base64');

// Only the signed bytes are parsed. Reconstruct the fields consumed by NSIS,
// never take arbitrary URLs, package paths or request headers from a mirror.
function parseManifest(data, key = publicKey) {
  if (data.length > MAX_MANIFEST) throw Error('更新清单过长');
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  const trailer = /(?:^|\n)# esc-signature-v1 ([A-Za-z0-9+/]{86}==)\n$/.exec(text);
  if (!trailer) throw Error('缺少更新签名');
  const body = text.slice(0, trailer.index + 1);
  const signature = Buffer.from(trailer[1], 'base64');
  if (signature.toString('base64') !== trailer[1] || !verify(null, Buffer.from(body), key, signature))
    throw Error('更新签名无效');
  const m = yaml.load(body, { schema: yaml.JSON_SCHEMA });
  const file = m?.files?.[0];
  if (
    typeof m?.version !== 'string' ||
    !versionRE.test(m.version) ||
    !Array.isArray(m.files) ||
    m.files.length !== 1 ||
    m.path !== filename(m.version) ||
    file?.url !== m.path ||
    !Number.isSafeInteger(file.size) ||
    file.size <= 0 ||
    file.size > 2 ** 31 ||
    !/^[A-Za-z0-9+/]{86}==$/.test(file.sha512) ||
    m.sha512 !== file.sha512 ||
    !Array.isArray(m.escChunks) ||
    m.escChunks.length !== Math.ceil(file.size / BLOCK) ||
    !m.escChunks.every((c) => typeof c === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(c))
  )
    throw Error('更新清单内容无效');
  return {
    version: m.version,
    files: [{ url: m.path, sha512: m.sha512, size: file.size }],
    escChunks: m.escChunks,
    releaseNotes: typeof m.releaseNotes === 'string' ? m.releaseNotes.slice(0, 1200) : '',
  };
}
function assetUrl(release, name) {
  const items = release.assets?.filter((a) => a.name === name && a.state === 'uploaded');
  const id = items?.[0]?.id;
  if (
    release.draft !== false ||
    release.prerelease !== false ||
    items?.length !== 1 ||
    !Number.isSafeInteger(id) ||
    id <= 0
  )
    throw Error('无效的正式版附件');
  return api + '/assets/' + id;
}
async function request(fetch, url, signal, headers = {}) {
  const response = await fetch(url, {
    headers: { Accept: 'application/octet-stream', ...headers },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'follow',
    signal,
  });
  if (!response.ok || !response.body) throw Error('HTTP ' + response.status);
  return response;
}
async function readSmall(fetch, url, signal, json = false) {
  const res = await request(fetch, url, signal, json ? { Accept: 'application/vnd.github+json' } : {});
  const max = json ? 512 * 1024 : MAX_MANIFEST;
  if (res.status !== 200 || Number(res.headers.get('content-length')) > max) throw Error('清单响应异常');
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > max) throw Error('清单响应过大');
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks);
  return json ? JSON.parse(data.toString('utf8')) : data;
}
async function checkRoute(fetch, index, key, signal) {
  const route = routes[index];
  let url, release;
  if (route.api) {
    release = await readSmall(fetch, api + '/latest', signal, true);
    url = assetUrl(release, 'latest.yml');
  } else url = route.prefix + root + '/latest/download/latest.yml?noCache=' + Date.now();
  const info = parseManifest(await readSmall(fetch, url, signal), key);
  if (release && release.tag_name !== 'v' + info.version) throw Error('版本不一致');
  return { ...info, source: index, route: route.name };
}
async function discover(fetch, progress, key = publicKey) {
  const attempt = async (index) => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), [5500, 9000, 14000, 14000][index]);
    try {
      return await checkRoute(fetch, index, key, abort.signal);
    } finally {
      clearTimeout(timer);
      abort.abort();
    }
  };
  for (const index of [0, 1]) {
    progress({ route: routes[index].name, switching: index !== 0 });
    try {
      return await attempt(index);
    } catch {
      /* try next official route */
    }
  }
  progress({ route: '公共加速线路', switching: true });
  // A mirror can lag behind the signed release. Prefer the newer of the two.
  const results = await Promise.allSettled([attempt(2), attempt(3)]);
  const offers = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  if (!offers.length) throw Error('所有线路均未取得有效签名的更新清单');
  return offers.sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))[0];
}
async function downloadUrl(fetch, index, info, signal) {
  if (!routes[index].api) return routes[index].prefix + installerUrl(info.version);
  const rel = await readSmall(fetch, api + '/tags/v' + info.version, signal, true);
  if (rel.tag_name !== 'v' + info.version) throw Error('下载目标已变化');
  return assetUrl(rel, filename(info.version));
}
async function verifyFile(file, info) {
  const s = await fs.lstat(file);
  if (!s.isFile() || s.size !== info.files[0].size || path.basename(file) !== filename(info.version))
    throw Error('安装包名称或大小不符');
  const hash = createHash('sha512');
  for await (const buf of createReadStream(file)) hash.update(buf);
  if (hash.digest('base64') !== info.files[0].sha512) throw Error('安装包校验失败');
}
// Resume only from authenticated 4 MiB boundaries. Re-check the on-disk
// prefix, including after an interrupted download or application restart.
async function resumeAt(fd, info) {
  const limit = Math.min((await fd.stat()).size, info.files[0].size);
  let at = 0;
  while (at < limit) {
    const length = Math.min(BLOCK, info.files[0].size - at);
    if (at + length > limit) break;
    const data = Buffer.allocUnsafe(length);
    const { bytesRead } = await fd.read(data, 0, length, at);
    if (bytesRead !== length || hash256(data) !== info.escChunks[at / BLOCK]) break;
    at += length;
  }
  await fd.truncate(at);
  return at;
}
async function transfer({ fetch, info, index, fd, cursor, signal, progress, idleMs }) {
  const total = info.files[0].size,
    start = cursor.at,
    route = routes[index].name;
  const timerAbort = new AbortController();
  const combined = AbortSignal.any([signal, timerAbort.signal]);
  const timer = setTimeout(() => timerAbort.abort(), idleMs);
  try {
    const url = await downloadUrl(fetch, index, info, combined);
    const res = await request(fetch, url, combined, start ? { Range: 'bytes=' + start + '-' } : {});
    let skip = 0;
    if (res.status === 206) {
      if (res.headers.get('content-range') !== 'bytes ' + start + '-' + (total - 1) + '/' + total)
        throw Error('分段响应不匹配');
    } else if (res.status === 200) skip = start;
    else throw Error('下载响应异常');
    const length = res.headers.get('content-length');
    if (length !== null && Number(length) !== total - start + skip) throw Error('文件长度不符');
    const block = Buffer.allocUnsafe(BLOCK);
    let filled = 0,
      received = 0,
      last = 0;
    const began = Date.now();
    async function commit(size) {
      const data = block.subarray(0, size);
      if (hash256(data) !== info.escChunks[cursor.at / BLOCK]) throw Error('安装包分块校验失败');
      const { bytesWritten } = await fd.write(data, 0, size, cursor.at);
      if (bytesWritten !== size) throw Error('磁盘写入失败');
      cursor.at += size;
      filled = 0;
    }

    for await (const chunk of res.body) {
      combined.throwIfAborted();
      timer.refresh();
      received += chunk.length;
      let offset = Math.min(skip, chunk.length);
      skip -= offset;
      while (offset < chunk.length) {
        if (cursor.at + filled >= total) throw Error('下载包超长');
        const size = Math.min(BLOCK, total - cursor.at);
        const amount = Math.min(size - filled, chunk.length - offset);
        block.set(chunk.subarray(offset, offset + amount), filled);
        offset += amount;
        filled += amount;
        if (filled === size) {
          if (cursor.at + size === total) {
            if (offset < chunk.length) throw Error('下载包超长');
          } else await commit(size);
        }
      }
      const now = Date.now();
      if (now - last >= 250 || cursor.at === total) {
        progress({
          route,
          percent: (100 * (cursor.at + filled)) / total,
          bytesPerSecond: (1000 * received) / Math.max(1, now - began),
        });
        last = now;
      }
    }
    if (cursor.at + filled !== total) throw Error('下载中断');
    if (filled) await commit(filled);
  } finally {
    clearTimeout(timer);
    timerAbort.abort();
  }
}
async function downloadBlocks({ fetch, info, cache, dest, signal, progress, idleMs = 25000 }) {
  const file = path.join(cache, 'esc-verified-download.part');
  const existing = await fs.lstat(file).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
  if (existing && (!existing.isFile() || existing.nlink !== 1)) throw Error('缓存文件无效');
  const fd = await fs.open(file, existing ? 'r+' : 'wx+', 0o600);
  try {
    const cursor = { at: await resumeAt(fd, info) };
    const preferred = info.source === 0 ? 1 : info.source;
    const alternatives = [...new Set([preferred, 1, 2, 3, 0])];
    for (const index of [...alternatives, preferred]) {
      if (cursor.at === info.files[0].size) break;
      signal.throwIfAborted();
      progress({ route: routes[index].name, switching: true });
      try {
        await transfer({ fetch, index, info, fd, cursor, signal, progress, idleMs });
      } catch (e) {
        signal.throwIfAborted();
        if (e.code === 'ENOSPC') throw e;
      }
    }
    signal.throwIfAborted();
    if (cursor.at !== info.files[0].size) throw Error('所有下载线路均不可用');
    await fd.sync();
  } finally {
    await fd.close();
  }
  signal.throwIfAborted();
  await fs.copyFile(file, dest);
  await fs.unlink(file).catch(() => {});
}
module.exports = { parseManifest, discover, verifyFile, downloadBlocks, installerUrl, routes, BLOCK };
