'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Model = require('../src/model.js');

globalThis.Stage = { defaults: () => ({ background: 'sky', avatars: ['icon'] }) };
const style = (fx) => ({
  color: '#ffffff',
  stroke: 0.5,
  strokeColor: '#213139',
  opacity: 92,
  fx: Model.lyricEffects(fx),
});

test('new lyrics fade in but opening a legacy or explicitly static project preserves hard cuts', () => {
  for (const demo of [false, true]) {
    const p = Model.create(demo);
    assert.equal(p.lyric.fx.motion, 'fade');
    assert.equal(p.lyric.fx.motionMs, 400);
    assert.deepEqual(Model.parse(Model.portable(p)).lyric.fx, p.lyric.fx);
    p.lyric.fx.motion = 'none';
    assert.equal(Model.parse(Model.portable(p)).lyric.fx.motion, 'none');
    delete p.lyric.fx;
    assert.equal(Model.parse(Model.portable(p)).lyric.fx, undefined);
    p.lyric.fx = { fill: 'radial' };
    p.rows.at(-1).splice(0, Infinity, { a: 0, b: 1, text: '保留', style: style({ motion: 'flip' }) });
    const old = Model.parse(Model.portable(p));
    assert.equal(old.lyric.fx.motion, 'none');
    assert.equal(old.lyric.fx.fill, 'radial');
    assert.equal(old.rows.at(-1)[0].style.fx.motion, 'flip');
    delete p.rows.at(-1)[0].style.fx.motion;
    assert.equal(Model.parse(Model.portable(p)).rows.at(-1)[0].style.fx.motion, 'none');
  }
});

test('lyric effects survive storage, splitting, changing singer count and undo without leaking', () => {
  const p = Model.create(true);
  assert.equal(Model.parse(Model.portable(p)).lyric.fx.motion, 'fade');
  p.lyric.fx = Model.lyricEffects({ fill: 'linear', angle: 90, depth: 12, flipX: true });
  const cue = p.rows.at(-1)[0];
  cue.style = style({ fill: 'radial', shadow: 'glow', rotate: -15, motion: 'flip', outline: 3 });
  const next = Model.copyClip(cue);
  next.a = cue.b = 4;
  p.rows.at(-1).splice(1, 0, next);
  next.style.fx.rotate = 27;
  assert.equal(cue.style.fx.rotate, -15);
  Model.resize(p, 17);
  const before = Model.copy(p);
  const restored = Model.parse(Model.portable(p));
  assert.deepEqual(restored, p);
  cue.style.fx.rotate = 110;
  p.lyric.fx.depth = 0;
  assert.deepEqual(before, restored);
});

test('unsupported effect types, colors and out-of-range parameters cannot enter the renderer', () => {
  for (const mutation of [
    { fill: 'url()' },
    { angle: 361 },
    { flipY: 1 },
    { highlightColor: 'blue' },
    { motionMs: 50 },
    { motion: 'unknown' },
    { outline: 17 },
    { rotate: NaN },
    { leading: 0 },
    { weight: '800' },
    { tracking: -1 },
    { skew: 36 },
    { depth: 25 },
    { shadowX: 41 },
    { shadow: 'inner' },
    { blur: 51 },
  ]) {
    const p = Model.create(true);
    p.lyric.fx = mutation;
    assert.throws(() => Model.parse(p));
    delete p.lyric.fx;
    p.rows.at(-1)[0].style = { ...style({}), fx: mutation };
    assert.throws(() => Model.parse(p));
  }
  assert.deepEqual(Model.lyricEffects({ other: 1 }), Model.lyricDefaults);
});

test('animation sampling follows actual frame rate independent of fog, clips, and static holds', () => {
  const p = Model.create();
  p.duration = 3;
  p.fadeMs = 0;
  p.fog = 0;
  p.lyric.fx = Model.lyricEffects({ motion: 'flip', motionMs: 200 });
  p.rows[8] = [
    { a: 0, b: 1, text: 'A' },
    { a: 1, b: 2, text: 'B', style: style({ motion: 'none' }) },
    { a: 2, b: 4, text: 'C', style: style({ motion: 'karaoke' }) },
  ];
  for (const fps of [30, 60, 120]) {
    assert.deepEqual(Model.changes(p, fps), [
      ...Array.from({ length: fps / 5 + 1 }, (_, i) => i),
      fps,
      ...Array.from({ length: fps }, (_, i) => fps * 2 + i),
    ]);
  }
  assert.equal(Model.transitioning(p, 0.1), true);
  assert.equal(Model.transitioning(p, 0.2), false);
  assert.equal(Model.transitioning(p, 1.1), false);
  assert.equal(Model.transitioning(p, 2.6), true);
  const [a, , c] = p.rows.at(-1);
  assert.equal(Model.lyricProgress(a, p.lyric.fx, 0.1), 0.875);
  assert.equal(Model.lyricProgress(c, c.style.fx, 2.5), 0.25);
  assert.equal(Model.lyricProgress({ ...a, b: 0.04 }, p.lyric.fx, 0), 1);
});
