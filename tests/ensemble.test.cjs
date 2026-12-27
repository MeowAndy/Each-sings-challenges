'use strict';

const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Model = require('../src/model.js');

const previous = globalThis.Stage;
const ratios = ['4:3', '16:9', '1:1', '9:16'];

// Only the layout geometry and image identities are under test here. A minimal
// drawing surface makes these checks independent of installed system fonts.
function canvas(width, height, draws = []) {
  const ctx = {
    measureText: (s) => ({ width: 100 * [...s].length }),
    drawImage: (image) => draws.push(image.src),
    save() {},
    restore() {},
    resetTransform() {},
    fillRect() {},
    fillText() {},
    strokeText() {},
    beginPath() {},
    arc() {},
    clip() {},
    stroke() {},
  };
  return { width, height, getContext: () => ctx };
}
before(() => {
  const window = {};
  const scope = {
    window,
    btoa,
    Model,
    document: { createElement: () => canvas(1, 1) },
    Image: class {
      naturalWidth = 200;
      naturalHeight = 200;
      decode() {
        return Promise.resolve();
      }
    },
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/stage.js'), 'utf8'), scope);
  globalThis.Stage = window.Stage;
});
after(() => {
  if (previous === undefined) delete globalThis.Stage;
  else globalThis.Stage = previous;
});

test('resize, deletion and restoring zero preserve lyrics, row identities and artwork', () => {
  const p = Model.create(true);
  const text = p.rows.at(-1);
  const survivor = p.people[5],
    clips = p.rows[5];
  const h = Model.addHarmony(p, 5);
  h.clips.push({ a: 1, b: 4 });
  Model.remove(p, 2);
  assert.equal(p.people[4], survivor);
  assert.equal(p.rows[4], clips);
  assert.equal(p.people[4].harmony, h);
  assert.equal(p.rows.at(-1), text);
  assert.deepEqual(Model.parse(Model.portable(p)), p);
  assert.deepEqual(Model.parse(p), p);
  Model.resize(p, 12);
  assert.equal(p.rows.length, 13);
  assert.equal(new Set(p.rows).size, 13);
  assert.equal(p.rows[4], clips);
  assert.equal(p.rows[12], text);
  Model.resize(p, 0);
  assert.equal(p.people.length, 0);
  assert.equal(p.rows[0], text);
  assert.equal(Stage.layout(canvas(800, 600), p, 72).avatars.length, 0);
  assert.deepEqual(Model.parse(Model.portable(p)), p);
  Model.resize(p, 100);
  assert.equal(p.people.length, Model.MAX_PEOPLE);
  assert.equal(p.rows.at(-1), text);
  assert.ok(p.rows.slice(0, 100).every((r) => !r.length));
  assert.throws(() => Model.resize(p, 101));
  assert.throws(() => Model.resize(p, -1));
  assert.throws(() => Model.resize(p, 2.5));
  assert.throws(() => Model.remove(p, 100));
});

function intersects(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
test('all four aspect ratios fit 1–100 singers without intersecting the default band or each other', () => {
  for (const ratio of ratios) {
    const p = Model.create();
    p.ratio = ratio;
    const c = canvas(...Model.size(ratio, 720));
    for (let n = 1; n <= Model.MAX_PEOPLE; n++) {
      Model.resize(p, n);
      const boxes = Stage.layout(c, p, 0);
      const placed = [];
      for (let i = 0; i < n; i++) {
        const photo = boxes.avatars[i],
          name = boxes.names[i];
        assert.equal(photo.w, photo.h);
        assert.equal(boxes.harmonies[i], null);
        if (p.people[i].nameSide === 'top') assert.ok(name.y + name.h < photo.y);
        else assert.ok(name.y > photo.y + photo.h);
        for (const r of [photo, name]) {
          assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= c.width && r.y + r.h <= c.height);
          assert.ok(!intersects(r, boxes.band), ratio + ' n=' + n);
          assert.ok(!placed.some((prev) => intersects(prev, r)), ratio + ' n=' + n);
          placed.push(r);
        }
      }
    }
  }
});

test('adding a ninth singer without automatic layout finds an available space', () => {
  for (const ratio of ratios) {
    const p = Model.resize(Model.create(), 8);
    p.ratio = ratio;
    Model.resetLayout(p);
    const old = Model.copy(p).people;
    Model.resize(p, 9, false);
    assert.deepEqual(p.people.slice(0, 8), old);
    const { avatars } = Stage.layout(canvas(...Model.size(ratio, 720)), p, 0);
    assert.ok(!avatars.slice(0, 8).some((b) => intersects(b, avatars[8])));
    p.band.y = 54;
    p.lyric.width = 44;
    Model.arrange(p);
    assert.equal(p.band.y, 54);
    assert.equal(p.lyric.width, 44);
    Model.resetLayout(p);
    assert.equal(p.lyric.width, 92);
    assert.equal(p.band.y, 50);
  }
});

test('legacy projects use hard cuts and retain the original eight names and lanes', () => {
  const p = Model.create(true);
  assert.equal(p.fadeMs, 180);
  const legacy = Model.portable(p);
  delete legacy.fadeMs;
  delete legacy.lyric.width;
  for (const u of legacy.people) {
    delete u.harmony;
    delete u.nameSide;
  }
  const loaded = Model.parse(legacy);
  assert.deepEqual(loaded, { ...p, fadeMs: 0 });
  assert.equal(Model.level(loaded.rows[2], 60, loaded.fadeMs), 1);
  assert.equal(Model.level(loaded.rows[2], 90, loaded.fadeMs), 0);
});

test('lyric width controls wrapping independently of the band, even without any singer', () => {
  const p = Model.resize(Model.create(), 0);
  const c = canvas(1200, 900);
  p.rows[0] = [{ a: 0, b: 3, text: '一段用来检查自动换行的示例' }];
  const original = Stage.layout(c, p, 1);
  p.lyric.width = 40;
  const narrow = Stage.layout(c, p, 1);
  assert.deepEqual(narrow.band, original.band);
  assert.ok(narrow.lyric.w <= c.width * 0.4);
  assert.ok(narrow.lyric.h > original.lyric.h);
  assert.deepEqual(Model.changes(p, 30), [...Array.from({ length: 13 }, (_, i) => i), 90]);
  assert.equal(Model.transitioning(p, 0.2), true);
  assert.equal(Model.transitioning(p, 0.4), false);
  p.lyric.fx.motion = 'none';
  assert.deepEqual(Model.changes(p, 30), [0, 90]);
  assert.deepEqual(Model.parse(Model.portable(p)), p);
});

test('all four lyric handles hold their opposite edge through alignment, rotation and aspect ratio changes', () => {
  for (const ratio of ratios) {
    const c = canvas(...Model.size(ratio, 720));
    const p = Model.create(true);
    p.ratio = ratio;
    p.rows.at(-1)[0].text = '歌词\n两行';
    Object.assign(p.lyric.fx, { flipY: true, rotate: 18, skew: 10, depth: 6 });
    for (const align of ['left', 'center', 'right']) {
      const base = { ...p.lyric, align, width: 68, stretchX: 108, stretchY: 120, x: 50, y: 50 };
      for (const corner of ['nw', 'ne', 'se', 'sw']) {
        p.lyric = base;
        const frame = Stage.lyricFrame(c, p, 1);
        const { box } = frame;
        const west = corner.endsWith('w'), north = corner.startsWith('n');
        const dx = west ? -19 : 19, dy = north ? -7 : 7;
        const change = Model.resizeLyric(base, frame, c, corner, dx, dy, false);
        p.lyric = { ...base, ...change };
        const after = Stage.layout(c, p, 1).lyric;
        const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, [ratio, align, corner, a, b].join(' '));
        near(after.w, box.w + 19);
        near(after.h, box.h + 7);
        near(after.x, box.x + (west ? -19 : 0));
        near(after.y, box.y + (north ? -7 : 0));
        const large = Stage.layout(canvas(...Model.size(ratio, 1440)), p, 1).lyric;
        for (const key of ['x', 'y', 'w', 'h']) near(large[key], after[key] * 2);
        const locked = Model.resizeLyric(base, frame, c, corner, dx, dy, true);
        near(locked.stretchX / base.stretchX, locked.stretchY / base.stretchY);
        const reversed = Model.resizeLyric(base, frame, c, corner, -dx * 1000, -dy * 1000, false);
        assert.equal(reversed.stretchX, 10);
        assert.equal(reversed.stretchY, 10);
        assert.deepEqual(Model.resizeLyric(base, frame, c, corner, 0, 0, false), {});
      }
    }
  }
});

test('stretch is optional in older projects, persists on save and resets with the layout', () => {
  const p = Model.create(true);
  delete p.lyric.stretchX;
  delete p.lyric.stretchY;
  const q = Model.parse(Model.portable(p));
  assert.equal(q.lyric.stretchX, 100);
  assert.equal(q.lyric.stretchY, 100);
  Object.assign(q.lyric, { stretchX: 105.327, stretchY: 500 });
  assert.deepEqual(Model.parse(Model.portable(q)), q);
  Model.resetLayout(q);
  assert.equal(q.lyric.stretchX, 100);
  assert.equal(q.lyric.stretchY, 100);
});

test('harmony is independently timed, copied and positioned relative to its main portrait', () => {
  const p = Model.resize(Model.create(), 3);
  const h = Model.addHarmony(p, 2);
  assert.equal(Model.addHarmony(p, 2), h);
  h.clips.push({ a: 2, b: 4 });
  const copy = Model.copy(p);
  copy.people[2].harmony.clips[0].a = 1;
  assert.equal(h.clips[0].a, 2);
  const c = canvas(1200, 900);
  for (const corner of ['tl', 'tr', 'bl', 'br']) {
    h.corner = corner;
    const boxes = Stage.layout(c, p, 3);
    const main = boxes.avatars[2],
      small = boxes.harmonies[2];
    assert.ok(intersects(main, small));
    assert.equal(small.x < main.x, corner[1] === 'l');
    assert.equal(small.y < main.y, corner[0] === 't');
    assert.ok(Math.abs(small.w / main.w - 0.55) < 1e-8);
    p.people[2].x += 1;
    assert.ok(Math.abs(Stage.layout(c, p, 3).harmonies[2].x - small.x - 12) < 1e-8);
  }
  assert.ok(Model.transitioning(p, 2.05));
  assert.ok(!Model.transitioning(p, 3));
  assert.ok(Model.changes(p, 60).includes(120));
  assert.deepEqual(Model.parse(Model.portable(p)), p);
});

test('smooth fades are bounded by clips, short intervals reach full light, adjacent splits stay lit', () => {
  const p = Model.resize(Model.create(), 1);
  p.duration = 6;
  p.fadeMs = 200;
  p.rows[0] = [
    { a: 1, b: 2 },
    { a: 2, b: 3 },
    { a: 4, b: 4.1 },
  ];
  const at = (t) => Model.level(p.rows[0], t, p.fadeMs);
  for (const [t, expected] of [
    [0.99, 0],
    [1, 0],
    [1.1, 0.5],
    [1.3, 1],
    [1.99, 1],
    [2, 1],
    [2.9, 0.5],
    [3, 0],
    [4.05, 1],
    [4.1, 0],
  ])
    assert.ok(Math.abs(at(t) - expected) < 1e-7);
  assert.ok(Model.transitioning(p, 1.02));
  assert.ok(Model.transitioning(p, 2.99));
  assert.ok(!Model.transitioning(p, 2));
  const points = Model.changes(p, 60);
  assert.ok(points.some((x) => x > 60 && x < 72));
  assert.ok(points.some((x) => x > 168 && x < 180));
  assert.ok(!points.some((x) => x > 72 && x < 168 && x !== 120));
  assert.deepEqual(
    points,
    [...new Set(points)].sort((a, b) => a - b)
  );
  p.fadeMs = 0;
  assert.deepEqual(Model.changes(p, 60), [0, 60, 120, 180, 240, 246]);
  assert.equal(at(1), 1);
  assert.equal(at(2), 1);
  assert.equal(at(3), 0);
});

test('all 100 primary images and 100 harmony images stay available to the renderer', async () => {
  const p = Model.create();
  Model.resize(p, 100);
  const face = (i) => 'data:image/png;base64,' + btoa(String(i));
  p.people.forEach((u, i) => {
    u.art = face(i);
    Model.addHarmony(p, i).art = face(100 + i);
  });
  assert.deepEqual(Model.parse(Model.portable(p)), p);
  await Stage.prepare(p);
  const draws = [];
  Stage.draw(canvas(1600, 1200, draws), p, 0);
  assert.deepEqual(
    draws.slice(1),
    Array.from({ length: 200 }, (_, i) => face(i))
  );
});

test('parallel fades reuse the same samples and never schedule frames after the project end', () => {
  const p = Model.resize(Model.create(), 1);
  p.duration = 45;
  p.rows[0] = [
    { a: 1, b: 18 },
    { a: 40, b: 60 },
  ];
  p.fadeMs = 800;
  const one = Model.changes(p, 60);
  Model.resize(p, 100);
  for (const [i] of p.people.entries()) {
    if (i) p.rows[i] = p.rows[0].map((v) => ({ ...v }));
    Model.addHarmony(p, i).clips = p.rows[0].map((v) => ({ ...v }));
  }
  assert.deepEqual(Model.changes(p, 60), one);
  // Three 0.8-second ramps, one frame at the end of each, and the opening frame.
  assert.equal(one.length, 3 * (48 + 1) + 1);
  const fast = Model.changes(p, 120);
  assert.equal(fast.length, 3 * (96 + 1) + 1);
  assert.deepEqual(
    fast.slice(1, 98),
    Array.from({ length: 97 }, (_, i) => 120 + i)
  );
  assert.ok(one.at(-1) < p.duration * 60);
  assert.ok(one.includes(18 * 60));
  assert.ok(one.includes(40 * 60));
});

test('invalid sizes, unknown artwork, invalid tails and overlapping harmony intervals are rejected', () => {
  for (const change of [
    (p) => (p.fadeMs = 801),
    (p) => (p.fadeMs = -1),
    (p) => (p.lyric.width = 0),
    (p) => (p.lyric.stretchX = 9),
    (p) => (p.lyric.stretchY = 501),
    (p) => (p.lyric.stretchX = NaN),
    (p) => (p.people[1].nameSide = 'outside'),
    (p) => (p.people[1].art = 'builtin:avatar:10'),
    (p) => (p.people[1].harmony.corner = 'center'),
    (p) =>
      (p.people[1].harmony.clips = [
        { a: 1, b: 4 },
        { a: 3, b: 5 },
      ]),
    (p) => (p.rows.at(-1)[0].text = null),
  ]) {
    const p = Model.create(true);
    Model.resize(p, 13);
    Model.addHarmony(p, 1);
    change(p);
    assert.throws(() => Model.parse(p));
  }
});
