'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { registerWordArt, createWordArtStore, parseCatalog } = require('../src/wordart-store.cjs');

const first = {
  id: 'mint-ice',
  name: '薄荷冰',
  category: '清新',
  source: '本地示例',
  color: '#efefef',
  strokeColor: '#225544',
  stroke: 0.4,
  fx: {
    fill: 'linear',
    endColor: '#bbffdd',
    outline: 3,
    finish: 'foil',
    accentColor: '#eeffee',
    patternScale: 120,
    mix: 75,
  },
};
const second = { ...first, id: 'rose', name: '粉蔷薇', color: '#ffcee1', fx: { shadow: 'glow' } };
const third = { ...first, id: 'cafe', name: '咖啡', color: '#CC8855', fx: {} };
const bytes = (obj) => Buffer.from(JSON.stringify(obj));
const data = (revision, ...styles) => ({ version: 1, revision, styles });
const seedData = data(1, first);
const next = data(2, first, second);
const response = (obj) => new Response(bytes(obj));

test('the bundled catalog is valid offline and includes all eight collections and 15 finishes', async () => {
  const { styles } = parseCatalog(await fs.readFile(path.join(__dirname, '../src/wordart.json')));
  const groups = Object.groupBy(styles, (style) => style.category);
  assert.equal(styles.length, 128);
  assert.equal(Object.keys(groups).length, 8);
  assert.equal(groups['经典样式'].length, 16);
  for (const group of Object.values(groups)) assert.equal(group.length, 16);
  const finishes = new Set(styles.map((style) => style.fx.finish).filter((v) => v && v !== 'plain'));
  assert.equal(finishes.size, 15);
});

async function fixture(t, reply) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wordart-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const seed = path.join(root, '样式.json');
  const cache = path.join(root, 'catalog.json');
  const requests = [];
  await fs.writeFile(seed, bytes(seedData));
  function open() {
    return createWordArtStore({
      seed,
      root,
      async fetch(url, options) {
        requests.push({ url, options });
        return reply(requests.length);
      },
    });
  }
  return { root, cache, seed, open, store: open(), requests };
}

test('preserves sparse effects and rejects unsupported, malformed and duplicate records', () => {
  assert.deepEqual(parseCatalog(bytes(next)), next);
  for (const value of [
    { ...next, version: 2 },
    { ...next, path: 'catalog.json' },
    data(0, first),
    data(1.5, first),
    data(1),
    data(1, null),
    data(1, first, { ...second, name: first.name }),
    data(1, first, { ...second, id: first.id }),
    data(1, { ...first, name: 'ABC' }, { ...second, name: 'ａｂｃ' }),
  ])
    assert.throws(() => parseCatalog(bytes(value)));
  for (const invalid of [
    { id: '../escape' },
    { id: 'two--words' },
    { source: 'https://invalid.test/' },
    { name: '\u202espoof' },
    { name: '<img onerror=x>' },
    { category: '  ' },
    { color: '#fff' },
    { strokeColor: ['#ffffff'] },
    { stroke: 2.001 },
    { stroke: '1' },
    { fx: null },
    { fx: [] },
    { fx: { constructor: {} } },
    { fx: { color: 'blue' } },
    { fx: { weight: 300 } },
    { fx: { outline: 17 } },
    { fx: { fill: 'url(test)' } },
    { fx: { shadowColor: '#ffaa' } },
    { fx: { finish: 'unknown' } },
    { fx: { patternScale: 201 } },
    { fx: { mix: -1 } },
    { javascript: 'alert(0)' },
    { name: undefined },
  ])
    assert.throws(() => parseCatalog(bytes(data(1, { ...first, ...invalid }))));
  const broken = bytes(seedData);
  broken[broken.indexOf('薄荷冰')] = 0xff;
  for (const chunk of [broken, bytes(next).subarray(0, 120), Buffer.alloc(1024 * 1024 + 1)])
    assert.throws(() => parseCatalog(chunk));
});

test('offline startup ignores a broken, stale or incomplete cache and avoids any request', async (t) => {
  const { open, requests, cache } = await fixture(t);
  for (const invalid of [Buffer.from('{'), bytes(data(1, first, second)), bytes(data(3, second, third))]) {
    await fs.writeFile(cache, invalid);
    assert.deepEqual(await open().catalog(), { revision: 1, styles: [first], online: false });
  }
  assert.equal(requests.length, 0);
});

test('concurrent refresh shares one transfer and never blocks reading the local catalogue', async (t) => {
  const wait = Promise.withResolvers();
  const { open, store, requests, root } = await fixture(t, () => wait.promise);
  const a = store.catalog(true);
  const b = store.catalog(true);
  assert.deepEqual(await store.catalog(), { revision: 1, styles: [first], online: false });
  wait.resolve(response(next));
  for (const result of await Promise.all([a, b]))
    assert.deepEqual(result, { revision: 2, styles: [first, second], online: true });
  assert.equal(requests.length, 1);
  const { options, url } = requests[0];
  assert.equal(
    url,
    'https://api.github.com/repos/MeowAndy/Each-sings-challenges-wordart/contents/catalog.json?ref=main'
  );
  assert.equal(options.headers.Accept, 'application/vnd.github.raw+json');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
  assert.equal(options.cache, 'no-store');
  assert.deepEqual(await open().catalog(), { revision: 2, styles: [first, second], online: false });
  assert.equal(requests.length, 1);
  assert.deepEqual((await fs.readdir(root)).sort(), ['catalog.json', '样式.json']);
});

test('blocked API or truncated and oversized transfers fall back to GitHub raw', async (t) => {
  const scenarios = [
    () => {
      throw Error('offline');
    },
    () => new Response('rate limited', { status: 403 }),
    () => new Response(bytes(next), { headers: { 'content-length': '4100' } }),
    () => new Response(bytes(next), { headers: { 'content-length': '1099999' } }),
    () => new Response(Buffer.alloc(1048577)),
    () => new Response(bytes(next).subarray(0, 100)),
    () => response(data(2, second, third)),
  ];
  for (const fail of scenarios) {
    const { store, requests } = await fixture(t, (n) => (n === 1 ? fail() : response(next)));
    assert.deepEqual(await store.catalog(true), { revision: 2, styles: [first, second], online: true });
    assert.equal(requests.length, 2);
    assert.equal(
      requests[1].url,
      'https://raw.githubusercontent.com/MeowAndy/Each-sings-challenges-wordart/main/catalog.json'
    );
  }
});

test('a newer local revision survives remote rollback, mutation, ID loss and connection failure', async (t) => {
  let answer = next;
  const { cache, store, open } = await fixture(t, () => {
    if (!answer) throw Error('offline');
    return response(answer);
  });
  assert.equal((await store.catalog(true)).online, true);
  assert.equal((await store.catalog(true)).online, true);
  for (answer of [seedData, data(2, first, third), data(3, first, third), data(4, first), null]) {
    assert.deepEqual(await store.catalog(true), { revision: 2, styles: [first, second], online: false });
    assert.deepEqual(await fs.readFile(cache), bytes(next));
  }
  answer = data(5, first, second, third);
  assert.equal((await store.catalog(true)).online, true);
  assert.equal((await open().catalog()).revision, 5);
});

test('an interrupted cache write keeps the previous set available and removes temporary files', async (t) => {
  const { store, cache, root } = await fixture(t, () => response(next));
  await fs.mkdir(cache);
  assert.deepEqual(await store.catalog(true), { revision: 1, styles: [first], online: false });
  assert.deepEqual((await fs.readdir(root)).sort(), ['catalog.json', '样式.json']);
});

test('the IPC action opens only the fixed public word art repository', async () => {
  const handlers = new Map();
  const opened = [];
  registerWordArt({
    handle: (name, fn) => handlers.set(name, fn),
    shell: { openExternal: (url) => opened.push(url) },
  });
  await handlers.get('wordArtHome')('https://invalid.test');
  assert.deepEqual(opened, ['https://github.com/MeowAndy/Each-sings-challenges-wordart']);
});
