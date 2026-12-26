'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash, generateKeyPairSync, sign } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { parseUpdateInfo } = require('electron-updater/out/providers/Provider');
const { createUpdates } = require('../src/updater.cjs');
const {
  parseManifest,
  discover,
  downloadBlocks,
  verifyFile,
  installerUrl,
  routes,
  BLOCK,
} = require('../src/update-network.cjs');

// Keep every fixture offline. No publisher keys, GitHub requests or real installers.
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const digest = (algorithm, data) => createHash(algorithm).update(data).digest('base64');
const payload = Buffer.concat([Buffer.alloc(BLOCK, 7), Buffer.from('最后一个短块')]);
const version = '1.1.2';
const name = 'Each-Sings-Challenges-Setup-' + version + '-x64.exe';
const api = 'https://api.github.com/repos/MeowAndy/Each-sings-challenges/releases';
const release = {
  tag_name: 'v' + version,
  draft: false,
  prerelease: false,
  assets: [
    { name: 'latest.yml', id: 31, state: 'uploaded' },
    { name, id: 32, state: 'uploaded' },
  ],
};
const sha512 = digest('sha512', payload);
const chunkHashes = [payload.subarray(0, BLOCK), payload.subarray(BLOCK)].map((data) =>
  digest('sha256', data)
);

function signed(v = version, edit = (m) => m) {
  const file = 'Each-Sings-Challenges-Setup-' + v + '-x64.exe';
  const m = {
    version: v,
    files: [{ url: file, size: payload.length, sha512 }],
    path: file,
    sha512,
    escChunks: [...chunkHashes],
    releaseNotes: '测试更新',
  };
  edit(m);
  const body = Object.entries(m)
    .map(([key, value]) => key + ': ' + JSON.stringify(value) + '\n')
    .join('');
  const signature = sign(null, Buffer.from(body), privateKey).toString('base64');
  return Buffer.from(body + '# esc-signature-v1 ' + signature + '\n');
}

const manifest = signed();
const info = { ...parseManifest(manifest, publicKey), source: 2 };
const response = (data, headers = {}, status = 200) => new Response(data, { status, headers });
const partial = () =>
  response(
    payload.subarray(BLOCK),
    {
      'content-range': 'bytes ' + BLOCK + '-' + (payload.length - 1) + '/' + payload.length,
      'content-length': String(payload.length - BLOCK),
    },
    206
  );

async function tempFiles(t) {
  const cache = await fs.mkdtemp(path.join(os.tmpdir(), 'esc-update-test-'));
  const dest = path.join(cache, name);
  const part = path.join(cache, 'esc-verified-download.part');
  t.after(async () => {
    for (const file of [dest, part]) await fs.rm(file, { force: true });
    await fs.rmdir(cache);
  });
  return { cache, dest, part, info, signal: new AbortController().signal, progress: () => {} };
}

test('signed YAML remains readable by the old updater and exposes only verified NSIS fields', () => {
  assert.equal(BLOCK, 4 * 1024 * 1024);
  const old = parseUpdateInfo(manifest.toString(), 'latest.yml', 'https://example.invalid/latest.yml');
  assert.equal(old.path, name);
  assert.equal(old.files[0].sha512, sha512);
  assert.deepEqual(old.escChunks, chunkHashes);
  const extra = signed(version, (m) => {
    m.packages = { x64: { path: 'other.exe' } };
    m.files[0].headers = { ignored: true };
  });
  assert.deepEqual(parseManifest(extra, publicKey), {
    version,
    files: [{ url: name, size: payload.length, sha512 }],
    escChunks: chunkHashes,
    releaseNotes: '测试更新',
  });
});

test('wrong signing key, tampered notes or chunk hashes, unsigned and oversized data fail closed', () => {
  const text = manifest.toString();
  assert.throws(() => parseManifest(manifest, generateKeyPairSync('ed25519').publicKey));
  for (const bad of [
    text.replace('测试更新', '改动'),
    text.replace(chunkHashes[0], chunkHashes[1]),
    text.slice(0, text.indexOf('# esc-signature')),
    text + 'extra\n',
    'x'.repeat(65537),
    '<html>error</html>',
  ])
    assert.throws(() => parseManifest(Buffer.from(bad), publicKey));
});

test('even signed metadata must identify a single correctly named stable installer', () => {
  for (const edit of [
    (m) => {
      m.version = '1.1.2-beta';
    },
    (m) => {
      m.path = m.files[0].url = 'https://example.invalid/' + name;
    },
    (m) => {
      m.files.push(m.files[0]);
    },
    (m) => {
      m.files[0].size = 0;
    },
    (m) => {
      m.sha512 = digest('sha512', 'wrong');
    },
    (m) => {
      m.escChunks.pop();
    },
    (m) => {
      m.escChunks[0] = '?';
    },
  ])
    assert.throws(() => parseManifest(signed(version, edit), publicKey));
});

test('direct discovery uses only the public manifest and omits credentials', async () => {
  const calls = [];
  const found = await discover(
    async (url, opts) => {
      calls.push({ url, opts });
      return response(manifest);
    },
    () => {},
    publicKey
  );
  assert.equal(found.source, 0);
  assert.equal(calls.length, 1);
  assert.equal(
    new URL(calls[0].url).pathname,
    '/MeowAndy/Each-sings-challenges/releases/latest/download/latest.yml'
  );
  assert.equal(calls[0].opts.credentials, 'omit');
  assert.deepEqual(calls[0].opts.headers, { Accept: 'application/octet-stream' });
});

test('API fallback selects uploaded release assets by ID for both manifest and installer', async (t) => {
  const calls = [];
  const fetch = async (url, opts) => {
    calls.push([url, opts.headers.Accept]);
    if ([api + '/latest', api + '/tags/v' + version].includes(url)) return Response.json(release);
    if (url === api + '/assets/31') return response(manifest);
    if (url === api + '/assets/32') return response(payload);
    throw Error('offline');
  };
  const found = await discover(fetch, () => {}, publicKey);
  assert.equal(found.source, 1);
  const files = await tempFiles(t);
  await downloadBlocks({ ...files, fetch, info: found });
  await verifyFile(files.dest, found);
  assert.deepEqual(calls.slice(1), [
    [api + '/latest', 'application/vnd.github+json'],
    [api + '/assets/31', 'application/octet-stream'],
    [api + '/tags/v' + version, 'application/vnd.github+json'],
    [api + '/assets/32', 'application/octet-stream'],
  ]);
});

test('an API tag mismatch falls through to the newer of two signed mirror versions', async () => {
  const switches = [];
  const found = await discover(
    async (url) => {
      if (url === api + '/latest') return Response.json({ ...release, tag_name: 'v1.1.3' });
      if (url === api + '/assets/31') return response(manifest);
      if (url.startsWith(routes[2].prefix)) return response(signed('1.1.9'));
      if (url.startsWith(routes[3].prefix)) return response(signed('1.1.10'));
      return response('offline', {}, 503);
    },
    (e) => switches.push(e),
    publicKey
  );
  assert.equal(found.version, '1.1.10');
  assert.equal(found.source, 3);
  assert(switches.some((e) => e.switching));
});

test('oversized headers and streams, malformed mirror data and offline hosts cannot offer updates', async () => {
  await assert.rejects(
    discover(
      async (url) => {
        if (url === api + '/latest') return response(Buffer.alloc(512 * 1024 + 1));
        if (url.startsWith(routes[2].prefix)) return response(Buffer.alloc(65537));
        if (url.startsWith(routes[3].prefix))
          return response(manifest.toString().replace('测试更新', 'changed'));
        return response(manifest, { 'content-length': '65537' });
      },
      () => {},
      publicKey
    )
  );
  await assert.rejects(
    discover(
      async () => {
        throw Error('offline');
      },
      () => {},
      publicKey
    )
  );
});

test('a corrupted tail switches routes and resumes from the first verified boundary', async (t) => {
  const files = await tempFiles(t);
  const attempts = [],
    progress = [];
  const bad = Buffer.from(payload);
  bad[BLOCK] ^= 1;
  await downloadBlocks({
    ...files,
    progress: (e) => progress.push(e),
    fetch: async (url, options) => {
      attempts.push([url, options.headers.Range]);
      if (url.startsWith(routes[2].prefix)) return response(bad);
      if (url.startsWith(routes[3].prefix)) return partial();
      throw Error('API unavailable');
    },
  });
  assert.deepEqual(attempts[0], [routes[2].prefix + installerUrl(version), undefined]);
  assert.deepEqual(attempts.at(-1), [routes[3].prefix + installerUrl(version), 'bytes=' + BLOCK + '-']);
  assert(progress.some((e) => e.route === routes[3].name && e.percent === 100));
  await verifyFile(files.dest, info);
  await assert.rejects(fs.stat(files.part), { code: 'ENOENT' });
});

test('cancel keeps only authenticated blocks; a later full HTTP 200 response can resume', async (t) => {
  const files = await tempFiles(t);
  const cancel = new AbortController();
  await assert.rejects(
    downloadBlocks({
      ...files,
      signal: cancel.signal,
      fetch: async () => response(payload.subarray(0, BLOCK + 1)),
      progress: (e) => {
        if (e.percent > 0) cancel.abort();
      },
    }),
    { name: 'AbortError' }
  );
  assert.equal((await fs.stat(files.part)).size, BLOCK);
  await assert.rejects(fs.stat(files.dest), { code: 'ENOENT' });
  let range;
  await downloadBlocks({
    ...files,
    fetch: async (_, opts) => {
      range = opts.headers.Range;
      return response(payload, { 'content-length': String(payload.length) });
    },
  });
  assert.equal(range, 'bytes=' + BLOCK + '-');
  await verifyFile(files.dest, info);
});

test('a damaged on-disk prefix is discarded before any further range request', async (t) => {
  const files = await tempFiles(t);
  await fs.writeFile(files.part, Buffer.alloc(BLOCK));
  const ranges = [];
  await downloadBlocks({
    ...files,
    fetch: async (_, opts) => {
      ranges.push(opts.headers.Range);
      return response(payload);
    },
  });
  assert.deepEqual(ranges, [undefined]);
  await verifyFile(files.dest, info);
});

test('a stalled route times out and another route supplies the complete installer', async (t) => {
  const files = await tempFiles(t);
  let timeout = false;
  await downloadBlocks({
    ...files,
    idleMs: 250,
    fetch: async (url, { signal }) => {
      if (url.startsWith(routes[2].prefix))
        return new Promise((_, reject) => {
          signal.addEventListener(
            'abort',
            () => {
              timeout = true;
              reject(signal.reason);
            },
            { once: true }
          );
        });
      if (url.startsWith(routes[3].prefix)) return response(payload);
      throw Error('API unavailable');
    },
  });
  assert(timeout);
  await verifyFile(files.dest, info);
});

test('invalid ranges, truncated, corrupted and overlong responses cannot complete the file', async (t) => {
  const files = await tempFiles(t);
  await fs.writeFile(files.part, payload.subarray(0, BLOCK));
  const tail = payload.subarray(BLOCK);
  const range = { 'content-range': 'bytes ' + BLOCK + '-' + (payload.length - 1) + '/' + payload.length };
  for (const fail of [
    () => response(tail, { 'content-range': 'bytes 0-1/2' }, 206),
    () => response(tail, { 'content-length': '1' }),
    () => response(Buffer.alloc(tail.length), range, 206),
    () => response(tail.subarray(0, 2), range, 206),
    () => response(Buffer.concat([tail, Buffer.alloc(1)]), range, 206),
    () =>
      response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(tail);
            controller.enqueue(Buffer.alloc(1));
            controller.close();
          },
        }),
        range,
        206
      ),
  ]) {
    await assert.rejects(downloadBlocks({ ...files, fetch: async () => fail() }));
    await assert.rejects(fs.stat(files.dest), { code: 'ENOENT' });
    assert.equal((await fs.stat(files.part)).size, BLOCK);
  }
});

test('installer name, size and SHA-512 are checked again before restart', async (t) => {
  const files = await tempFiles(t);
  await fs.writeFile(files.part, payload);
  await assert.rejects(verifyFile(files.part, info));
  await fs.writeFile(files.dest, payload.subarray(0, BLOCK));
  await assert.rejects(verifyFile(files.dest, info));
  await fs.writeFile(files.dest, payload);
  const updater = new EventEmitter();
  let restarts = 0;
  updater.checkForUpdates = async () => ({
    isUpdateAvailable: true,
    updateInfo: info,
    cancellationToken: {},
  });
  updater.downloadUpdate = async () => [files.dest];
  updater.verifyInstaller = verifyFile;
  updater.quitAndInstall = () => {
    restarts++;
  };
  const ctrl = createUpdates(updater, { canRestart: () => true, sendProgress: () => {} });
  await ctrl.check();
  assert.equal(await ctrl.download(), true);
  await fs.writeFile(files.dest, Buffer.alloc(payload.length));
  await assert.rejects(ctrl.install());
  assert.throws(() => ctrl.install());
  assert.equal(restarts, 0);
});
