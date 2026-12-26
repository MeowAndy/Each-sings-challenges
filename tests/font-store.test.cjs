'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const { createStore, parseIndex, validateTTF, locations, registerFonts } = require('../src/font-store.cjs');

// The actual catalogue supplies a valid preview. Use a small bundled TTF for
// all transfers so the tests neither require GitHub nor install system fonts.
const src = path.resolve(__dirname, '../src');
const seed = readFileSync(path.join(src, 'font-index.json.gz'));
const bundled = path.join(src, 'fonts', 'zcoolkuaile');
const ttf = readFileSync(path.join(bundled, 'ZCOOLKuaiLe-Regular.ttf'));
const hash = (data) => createHash('sha256').update(data).digest('hex');
const digest = hash(ttf);
const sample = {
  ...parseIndex(seed).values().next().value,
  name: '站酷快乐体',
  style: '创意',
  designer: 'ZCOOL',
  source: 'https://github.com/google/fonts/tree/main/ofl/zcoolkuaile',
  licenseText: readFileSync(path.join(bundled, 'OFL.txt'), 'utf8'),
  size: ttf.length,
  sha256: digest,
  family: 'ESCCloud' + digest.slice(0, 20),
};
const damaged = Buffer.from(ttf);
damaged[damaged.length - 1] ^= 1;
const pack = (fonts, version = 1) => gzipSync(JSON.stringify({ version, fonts }));
const response = (data) => new Response(data, { status: 200 });
const normalize = (text) => text.replace(/\r\n?/g, '\n');

async function fixture(t, reply) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'esc-font-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 3 }));
  const file = path.join(root, '目录.gz');
  await fs.writeFile(file, pack([sample]));
  const requests = [];
  const events = [];
  function open() {
    return createStore({
      root,
      seed: file,
      progress: (event) => events.push(event),
      async fetch(url, options) {
        requests.push({ url, options });
        if (!reply) throw Error('offline');
        return reply(requests.length, url);
      },
    });
  }
  return { store: open(), open, root, requests, events };
}

test('the bundled catalogue has stable content IDs, previews and per-font OFL notices', () => {
  const records = parseIndex(seed);
  assert.ok(records.size > 0);
  for (const [family, item] of records) {
    assert.equal(family, 'ESCCloud' + item.sha256.slice(0, 20));
    assert.equal(item.license, 'OFL-1.1');
    assert.match(item.licenseText, /open font license/i);
    assert.match(item.preview, /^data:image\/png;base64,/);
  }
});

test('a malformed catalogue cannot replace a family, its licence or preview with invalid data', () => {
  for (const data of [Buffer.from('not gzip'), pack([]), pack([sample], 999), pack([sample, sample])])
    assert.throws(() => parseIndex(data));
  for (const invalid of [
    { family: 'ESCCloud' + 'z'.repeat(20) },
    { sha256: '0'.repeat(63) },
    { size: -1 },
    { license: 'unknown' },
    { licenseText: '' },
    { preview: 'https://example.com/preview.png' },
    { source: 'file:///font.ttf' },
  ])
    assert.throws(() => parseIndex(pack([{ ...sample, ...invalid }])));
});

test('TrueType checks reject wrong formats, truncated directory entries and out-of-bounds tables', () => {
  validateTTF(ttf);
  const broken = Buffer.from(ttf);
  broken.writeUInt32BE(broken.length, 12 + 8);
  for (const data of [Buffer.from('not a TTF'), Buffer.alloc(64), ttf.subarray(0, 16), broken])
    assert.throws(() => validateTTF(data));
});

test('reading the offline list, licence, unknown ID or uncached font never sends a request', async (t) => {
  const { store, requests } = await fixture(t);
  const { online, fonts } = await store.catalog();
  assert.equal(online, false);
  assert.equal(fonts[0].family, sample.family);
  assert.equal(fonts[0].cached, false);
  for (const field of ['file', 'licenseText', 'sha256']) assert.ok(!(field in fonts[0]));
  const file = await store.license(sample.family);
  assert.equal(normalize(await fs.readFile(file, 'utf8')), normalize(sample.licenseText));
  await assert.rejects(store.load(sample.family));
  await assert.rejects(store.load('unknown-family', true));
  await assert.rejects(store.license('unknown-family'));
  assert.equal(requests.length, 0);
});

test('failed hashes trigger a new route, simultaneous requests share it and the verified cache survives restart', async (t) => {
  const { store, requests, open, events } = await fixture(t, (n) => response(n === 1 ? damaged : ttf));
  const load = () => store.load(sample.family, true);
  const both = await Promise.all([load(), load()]);
  for (const bytes of both) assert.equal(hash(bytes), digest);
  assert.equal(requests.length, 2);
  assert.notEqual(new URL(requests[0].url).hostname, new URL(requests[1].url).hostname);
  for (const { url, options } of requests) {
    assert.ok(url.includes(digest.slice(0, 20)));
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
  }
  assert.ok(events.some((event) => event.family === sample.family && event.percent === 100));
  const cloud = path.join(store.folder, '云端');
  const files = await fs.readdir(cloud);
  assert.equal(files.filter((name) => name.endsWith('.ttf')).length, 1);
  const notice = files.find((name) => name.endsWith('.txt'));
  assert.equal(normalize(await fs.readFile(path.join(cloud, notice), 'utf8')), normalize(sample.licenseText));
  const reopened = open();
  assert.equal((await reopened.catalog()).fonts[0].cached, true);
  assert.equal(hash(await reopened.load(sample.family, true)), digest);
  assert.equal(requests.length, 2);
  const cached = path.join(
    cloud,
    files.find((name) => name.endsWith('.ttf'))
  );
  await fs.writeFile(cached, damaged);
  await assert.rejects(reopened.load(sample.family));
  assert.equal(requests.length, 2);
  assert.equal(hash(await reopened.load(sample.family, true)), digest);
  assert.equal(requests.length, 3);
});

test('a bad hash on every route does not leave a usable file or block a later retry', async (t) => {
  let repaired = false;
  const { store, requests } = await fixture(t, () => response(repaired ? ttf : damaged));
  await assert.rejects(store.load(sample.family, true));
  assert.ok(requests.length > 1);
  assert.equal((await store.catalog()).fonts[0].cached, false);
  await assert.rejects(store.load(sample.family));
  repaired = true;
  assert.equal(hash(await store.load(sample.family, true)), digest);
});

test('a refreshed catalogue keeps existing IDs and is available offline on the next launch', async (t) => {
  const extra = [...parseIndex(seed).values()].find((item) => item.family !== sample.family);
  const full = pack([sample, extra]);
  const stale = pack([sample]);
  const { store, requests, open } = await fixture(t, (n) => response(n === 2 ? full : stale));
  const fresh = await store.catalog(true);
  assert.equal(fresh.online, true);
  assert.ok(fresh.fonts.some((item) => item.family === extra.family));
  const rejected = await store.catalog(true);
  assert.equal(rejected.online, false);
  const persisted = await open().catalog();
  assert.ok(persisted.fonts.some((item) => item.family === extra.family));
  assert.ok(persisted.fonts.some((item) => item.family === sample.family));
  for (const { url } of requests) {
    assert.ok(locations('index.json.gz').includes(url.replace('&metadata=1', '')));
    assert.ok(['raw.githubusercontent.com', 'api.github.com'].includes(new URL(url).hostname));
  }
});

test('local TTF imports deduplicate by content, survive removal of the original and never use the network', async (t) => {
  const { store, requests, open, root } = await fixture(t);
  const one = path.join(root, '本地 手写体.TTF');
  const two = path.join(root, '另一个名字.ttf');
  await fs.writeFile(one, ttf);
  await fs.copyFile(one, two);
  const results = await store.importFiles([one, two]);
  assert.equal(results.length, 1);
  const [font] = results;
  assert.equal(font.local, true);
  assert.equal(font.cached, true);
  assert.equal(font.name, '本地 手写体');
  assert.notEqual(font.family, sample.family);
  assert.ok(!('file' in font));
  await fs.unlink(one);
  await fs.unlink(two);
  const reopened = open();
  assert.equal(hash(await reopened.load(font.family)), digest);
  await assert.rejects(reopened.license(font.family));
  const folder = path.join(store.folder, '本地导入');
  const file = (await fs.readdir(folder)).find((name) => name.endsWith('.ttf'));
  await fs.writeFile(path.join(folder, file), damaged);
  await assert.rejects(reopened.load(font.family, true));
  assert.equal(requests.length, 0);
});

test('a wrong extension or invalid local TTF never enters the catalogue', async (t) => {
  const { store, root, requests } = await fixture(t);
  const other = path.join(root, '字体.otf');
  const invalid = path.join(root, '损坏.ttf');
  await fs.writeFile(other, ttf);
  await fs.writeFile(invalid, ttf.subarray(0, 30));
  await assert.rejects(store.importFiles([other]));
  await assert.rejects(store.importFiles([invalid]));
  assert.ok(!(await store.catalog()).fonts.some((item) => item.local));
  assert.equal(requests.length, 0);
});

test('the built-in licence action opens the matching notice and cancelled imports are inert', async () => {
  const handlers = new Map();
  const opened = [];
  registerFonts({
    app: { isPackaged: false },
    dialog: { showOpenDialog: async () => ({ canceled: true }) },
    shell: {
      openPath: async (file) => {
        opened.push(file);
        return '';
      },
    },
    handle: (name, fn) => handlers.set(name, fn),
    window: () => null,
  });
  await handlers.get('fontLicense')('ESCKuaiLe');
  assert.deepEqual(opened, [path.join(bundled, 'OFL.txt')]);
  assert.deepEqual(await handlers.get('fontImport')(), []);
});

test('unchanged GitHub metadata skips downloading all thumbnails', async (t) => {
  const bytes = pack([sample]);
  const id = createHash('sha1')
    .update('blob ' + bytes.length + '\0')
    .update(bytes)
    .digest('hex');
  const { store, requests } = await fixture(t, () =>
    response(JSON.stringify({ path: 'index.json.gz', sha: id }))
  );
  const result = await store.catalog(true);
  assert(result.online);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.headers.Accept, 'application/vnd.github+json');
});
