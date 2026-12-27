'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Model = require('../src/model.js');

globalThis.Stage = { defaults: () => ({ background: 'sky', avatars: ['icon'] }) };
const rates = [24, 25, 30, 50, 60, 90, 100, 120];
const near = (v, expected) => assert.ok(Math.abs(v - expected) < 1e-8, v + ' vs ' + expected);

function project(duration = 12) {
  const p = Model.create();
  p.duration = duration;
  p.intro.enabled = p.outro.enabled = true;
  return p;
}

test('new and legacy projects have no covers until enabled', () => {
  const p = Model.create(true);
  const old = Model.portable(p);
  for (const side of ['intro', 'outro']) {
    assert.equal(p[side].enabled, false);
    assert.equal(p[side].opacity, 32);
    assert.equal(p[side].blur, 40);
    assert.equal(p[side].fadeBlack, true);
    assert.deepEqual(p[side], Model.newCover(side));
    assert.equal(Model.coverTiming(p, side), null);
    delete old[side];
  }
  assert.equal(Model.coverAt(p, 0), null);
  assert.equal(Model.coverAt(p, p.duration), null);
  assert.deepEqual(Model.parse(old), p);
  assert.deepEqual(Model.parse(Model.copy(old)), p);
  assert.deepEqual(Model.changes(old, 30), Model.changes(p, 30));
});

test('legacy covers keep their original tint, unblurred background and black ending', () => {
  const old = Model.portable(project());
  old.outro.title = '感谢聆听';
  old.intro.opacity = 100;
  old.outro.opacity = 44;
  for (const side of ['intro', 'outro']) {
    delete old[side].blur;
    delete old[side].fadeBlack;
  }
  const restored = Model.parse(old);
  assert.equal(restored.intro.opacity, 100);
  assert.equal(restored.outro.opacity, 44);
  assert.equal(restored.outro.title, '感谢聆听');
  for (const side of ['intro', 'outro']) {
    assert.equal(restored[side].blur, 0);
    assert.equal(restored[side].fadeBlack, true);
  }
  assert.equal(Model.coverAt(restored, restored.duration).black, 1);
});

test('intro uses the audio basename and unique lead and harmony credits without overwriting manual text', () => {
  const p = project();
  p.title = '合唱工程';
  p.audioName = 'D:\\录音\\试唱.终版.flac';
  Model.resize(p, 4);
  p.people.forEach((u, i) => (u.name = [' 晨曦 ', '白云', '晨曦', ' '][i]));
  Model.addHarmony(p, 0).name = '小溪';
  Model.addHarmony(p, 1).name = ' 白云';
  Model.addHarmony(p, 2).name = '彩虹 ';
  p.intro.title = '自定标题';
  p.intro.subtitle = '第一行\n第二行';
  assert.deepEqual(Model.coverText(p, 'intro'), {
    title: '试唱.终版',
    subtitle: '晨曦 · 白云 · 小溪 · 彩虹',
  });
  assert.deepEqual(Model.coverText(p, 'outro'), { title: '挑战成功', subtitle: '' });
  p.audioName = '/录音/新的录制.mp3';
  Model.resize(p, 0);
  assert.deepEqual(Model.coverText(p, 'intro'), { title: '新的录制', subtitle: '' });
  p.audioName = '';
  assert.equal(Model.coverText(p, 'intro').title, p.title);
  p.intro.autoTitle = p.intro.autoNames = false;
  assert.deepEqual(Model.coverText(p, 'intro'), { title: '自定标题', subtitle: '第一行\n第二行' });
});

test('all four cover appearances are independent and legacy cards keep the original painter', () => {
  const p = project();
  const original = Model.copy(p);
  const old = Model.portable(p);
  for (const side of ['intro', 'outro']) {
    for (const line of ['title', 'subtitle']) {
      delete old[side][line + 'Style'];
      const source = Model.coverStyle(p[side], line);
      assert.equal(source.fx.weight, line === 'title' ? 600 : 400);
      assert.equal(source.fx.motion, 'none');
      assert.equal(Model.coverStylePatch(line, source)[line + 'Style'], null);
      source.fx.weight = 800;
      source.fx.fill = 'linear';
      source.fx.leading += side === 'intro' ? 10 : 20;
      source.opacity = 70;
      source.stroke = line === 'title' ? 0.65 : 0.4;
      const patch = Model.coverStylePatch(line, source);
      Object.assign(p[side], patch);
      assert.deepEqual(Model.coverStyle(p[side], line), source);
      source.fx.leading = 200;
      assert.notEqual(p[side][line + 'Style'].fx.leading, 200);
    }
  }
  assert.deepEqual(Model.parse(old), original);
  assert.deepEqual(p.lyric, original.lyric);
  const saved = Model.portable(p);
  const loaded = Model.parse(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(loaded, p);
  Model.coverStyle(p.intro, 'title').fx.tracking = 38;
  loaded.intro.titleStyle.fx.tracking = 48;
  Model.copy(p).outro.subtitleStyle.fx.tracking = 33;
  assert.equal(saved.intro.titleStyle.fx.tracking, 10);
  assert.equal(p.intro.titleStyle.fx.tracking, 10);
  assert.equal(p.outro.subtitleStyle.fx.tracking, 6);
});

test('cover styles validate stroke, opacity, color and effect settings on both lines', () => {
  const p = project();
  for (const side of ['intro', 'outro']) {
    for (const line of ['title', 'subtitle']) {
      const saved = Model.portable(p);
      const style = Model.coverStyle(saved[side], line);
      style.fx.weight = 800;
      Object.assign(saved[side], Model.coverStylePatch(line, style));
      const key = line + 'Style';
      const valid = saved[side][key];
      for (const bad of [[], 3, {}, { ...valid, opacity: -1 }, { ...valid, stroke: 2.01 },
        { ...valid, strokeColor: 'red' }, { ...valid, fx: null }, { ...valid, fx: { weight: 1000 } },
        { ...valid, fx: { motion: 'unknown' } }, { ...valid, fx: { fill: 'unrecognized' } }]) {
        saved[side][key] = bad;
        assert.throws(() => Model.parse(saved));
      }
    }
  }
});

test('independent text entrances and sweeps schedule frames even over opaque intro/outro cards', () => {
  const p = project();
  Object.assign(p.intro, { opacity: 100, autoNames: false, subtitle: '唱者' });
  Object.assign(p.outro, { opacity: 100, fadeIn: 0, subtitle: '感谢参与' });
  for (const side of ['intro', 'outro']) {
    for (const [line, motion] of [['title', 'rise'], ['subtitle', 'karaoke']]) {
      const s = Model.coverStyle(p[side], line);
      Object.assign(s.fx, { motion, motionMs: 650 });
      Object.assign(p[side], Model.coverStylePatch(line, s));
    }
    const timing = Model.coverTiming(p, side);
    const [title, subtitle] = Model.coverMotions(p, side);
    near(title.span, 0.65);
    near(subtitle.span, timing.b - timing.a - timing.fade - timing.hold);
    assert.equal(Model.transitioning(p, timing.a + 1.2), true);
    for (const rate of rates) {
      const changes = new Set(Model.changes(p, rate));
      for (let i = Math.ceil(timing.a * rate); i < (timing.b - timing.fade - timing.hold) * rate; i++)
        assert.ok(changes.has(i), 'Missing cover text frame ' + i + ' at ' + rate + ' fps');
    }
  }
  p.intro.subtitle = '';
  p.outro.subtitleStyle.opacity = 0;
  assert.equal(Model.transitioning(p, 0.4), true);
  assert.equal(Model.transitioning(p, 1), false);
  assert.equal(Model.transitioning(p, 8), false);
  const points = Model.changes(p, 30);
  assert(points.includes(20) && !points.includes(21));
  assert(points.includes(230) && !points.includes(231));
  p.duration = 0.1;
  assert.deepEqual(Model.coverMotions(p, 'intro'), []);
  assert.deepEqual(Model.coverMotions(p, 'outro'), []);
  for (const fps of rates) assert(Model.changes(p, fps).every((frame) => frame >= 0 && frame < fps * p.duration));
});

test('cover settings and embedded pictures survive saving and undo independently', () => {
  const p = project();
  Object.assign(p.intro, {
    image: 'data:image/webp;base64,AA==',
    title: '风'.repeat(200),
    subtitle: '山\n'.repeat(2000),
    duration: 120,
    fade: 15,
    x: 0,
    y: 100,
    font: '楷体',
    titleSize: 24,
    subtitleSize: 1,
    blur: 100,
    ornament: false,
  });
  Object.assign(p.outro, {
    image: 'data:image/jpeg;base64,/9j/2Q==',
    fadeIn: 0,
    duration: 0.1,
    fade: 0.1,
    fadeBlack: false,
    opacity: 0,
    blur: 0,
    shade: '#ABC123',
    titleSize: 2,
    subtitleSize: 12,
    title: '再会',
    subtitle: '制作\n演唱',
  });
  const copy = Model.copy(p);
  const saved = Model.portable(p);
  p.intro.title = '修改标题';
  p.outro.image = 'data:image/png;base64,AA==';
  const restored = Model.parse(saved);
  assert.deepEqual(restored, copy);
  assert.deepEqual(Model.parse(Model.portable(p)), p);
  restored.intro.x = 80;
  assert.equal(saved.intro.x, 0);
  assert.equal(copy.intro.x, 0);
});

test('invalid cover inputs cannot enter the renderer', () => {
  const p = project();
  for (const side of ['intro', 'outro']) {
    for (const invalid of [
      { duration: 0 },
      { duration: 120.1 },
      { fade: 0 },
      { fade: 15.1 },
      { fadeIn: -1 },
      { fadeIn: 16 },
      { fadeBlack: 0 },
      { fadeBlack: 'false' },
      { blur: -1 },
      { blur: 101 },
      { blur: '40' },
      { titleSize: 1 },
      { titleSize: 25 },
      { subtitleSize: 0 },
      { subtitleSize: 13 },
      { x: -1 },
      { y: NaN },
      { enabled: 1 },
      { ornament: 'yes' },
      { autoNames: null },
      { opacity: 101 },
      { shade: 'red' },
      { color: '#777' },
      { subtitleColor: 123 },
      { title: '风'.repeat(201) },
      { subtitle: '星'.repeat(4001) },
      { image: 'file:///missing.png' },
      { image: 'https://example.com/bg.png' },
      { image: 'data:image/svg+xml;base64,QQ==' },
    ]) {
      assert.throws(() => Model.parse({ ...p, [side]: { ...p[side], ...invalid } }));
    }
    for (const invalid of [null, false, [], {}]) assert.throws(() => Model.parse({ ...p, [side]: invalid }));
  }
});

test('intro fades into the song and outro fades in, holds and ends on black', () => {
  const p = project();
  assert.deepEqual(Model.coverTiming(p, 'intro'), { a: 0, b: 5, fadeIn: 0, fade: 1.5, hold: 0 });
  assert.deepEqual(Model.coverTiming(p, 'outro'), { a: 7, b: 12, fadeIn: 1, fade: 1.5, hold: 0.15 });
  assert.equal(Model.coverAt(p, -1), null);
  assert.deepEqual(Model.coverAt(p, 0), { side: 'intro', alpha: 1, black: 0 });
  assert.equal(Model.coverAt(p, 3.5).alpha, 1);
  near(Model.coverAt(p, 3.875).alpha, 0.84375);
  near(Model.coverAt(p, 4.25).alpha, 0.5);
  assert.equal(Model.coverAt(p, 5), null);
  assert.deepEqual(Model.coverAt(p, 7), { side: 'outro', alpha: 0, black: 0 });
  near(Model.coverAt(p, 7.25).alpha, 0.15625);
  assert.deepEqual(Model.coverAt(p, 9), { side: 'outro', alpha: 1, black: 0 });
  near(Model.coverAt(p, 11.1).black, 0.5);
  for (const t of [11.85, 11.99, 12])
    assert.deepEqual(Model.coverAt(p, t), { side: 'outro', alpha: 1, black: 1 });
  assert.equal(Model.coverAt(p, 12.1), null);
  for (const t of [1, 5, 9, 11.9]) assert.equal(Model.transitioning(p, t), false);
  for (const t of [4, 7.5, 11]) assert.equal(Model.transitioning(p, t), true);
  p.outro.fadeIn = 0;
  assert.equal(Model.coverAt(p, 7).alpha, 1);
  assert.ok(Model.changes(p, 30).includes(7 * 30));
});

test('short songs fit both covers without retiming audio or truncating the black hold', () => {
  const p = project(3);
  p.intro.duration = 4;
  p.outro.duration = 8;
  assert.deepEqual(Model.coverTiming(p, 'intro'), { a: 0, b: 1, fadeIn: 0, fade: 0.375, hold: 0 });
  assert.deepEqual(Model.coverTiming(p, 'outro'), { a: 1, b: 3, fadeIn: 0.25, fade: 0.375, hold: 0.15 });
  assert.equal(p.duration, 3);
  assert.equal(p.intro.duration, 4);
  assert.equal(p.outro.duration, 8);
  for (const duration of [0.1, 0.125, 0.3, 1, 3.101, 5.5, 12]) {
    p.duration = duration;
    for (const [first, last] of [
      [0.1, 0.2],
      [120, 0.1],
      [0.1, 120],
      [5, 5],
      [0, 5],
    ]) {
      p.intro.enabled = first > 0;
      p.intro.duration = first || 5;
      p.outro.duration = last;
      const intro = Model.coverTiming(p, 'intro');
      const outro = Model.coverTiming(p, 'outro');
      if (intro) {
        assert.ok(intro.b <= outro.a);
        if (first + last >= duration) assert.equal(intro.b, outro.a);
        near(Model.coverAt(p, 0).alpha, 1);
      }
      assert.ok(outro.fadeIn + outro.fade + outro.hold <= outro.b - outro.a + 1e-8);
      assert.equal(Model.coverAt(p, outro.a).side, 'outro');
      for (const fps of rates) {
        const lastFrame = Math.ceil(duration * fps - 1e-8) - 1;
        assert.equal(Model.coverAt(p, lastFrame / fps).black, 1);
        const lastSample = Model.changes(p, fps).at(-1);
        assert.ok(lastSample <= lastFrame);
        assert.equal(Model.coverAt(p, lastSample / fps).black, 1);
      }
    }
  }
});

test('the result can remain fully visible through the last frame, even with a long fade-in', () => {
  const p = project();
  p.intro.fadeBlack = p.outro.fadeBlack = false;
  p.outro.title = '挑战失败';
  assert.equal(Model.coverText(p, 'outro').title, '挑战失败');
  assert.deepEqual(Model.coverTiming(p, 'intro'), { a: 0, b: 5, fadeIn: 0, fade: 1.5, hold: 0 });
  assert.deepEqual(Model.coverTiming(p, 'outro'), { a: 7, b: 12, fadeIn: 1, fade: 0, hold: 0 });
  assert.equal(Model.coverAt(p, 7.5).alpha, 0.5);
  assert.equal(Model.transitioning(p, 11.5), false);
  assert.equal(Model.changes(p, 30).at(-1), 8 * 30);
  p.outro.fadeIn = 0;
  assert.equal(Model.changes(p, 30).at(-1), 7 * 30);
  p.outro.fadeIn = 15;
  p.intro.duration = 120;
  p.outro.duration = 0.1;
  for (const duration of [0.1, 0.125, 1, 5.5, 120.1]) {
    p.duration = duration;
    for (const fps of rates) {
      const lastFrame = Math.ceil(duration * fps - 1e-8) - 1;
      for (const time of [Model.changes(p, fps).at(-1) / fps, lastFrame / fps, duration]) {
        assert.deepEqual(Model.coverAt(p, time), { side: 'outro', alpha: 1, black: 0 });
      }
    }
  }
});

for (const fadeBlack of [true, false])
  test('export samples each visible change and skips static holds, fadeBlack=' + fadeBlack, () => {
    const p = project();
    p.outro.fadeBlack = fadeBlack;
    for (const duration of [12, 10, 7.125, 0.1]) {
      p.duration = duration;
      for (const fps of rates) {
        const expected = [];
        let prev;
        for (let i = 0; i < Math.ceil(duration * fps - 1e-8); i++) {
          const card = Model.coverAt(p, i / fps);
          const next = [
            card?.side === 'intro' ? card.alpha : 0,
            card?.side === 'outro' ? card.alpha : 0,
            card?.black || 0,
          ];
          if (!prev || next.some((value, j) => Math.abs(value - prev[j]) > 1e-8)) expected.push(i);
          prev = next;
        }
        assert.deepEqual(Model.changes(p, fps), expected, duration + 's, ' + fps + ' FPS');
      }
    }
  });

test('opaque cards hide singer and lyric animations only while fully visible', () => {
  const p = Model.resize(project(), 1);
  p.intro.opacity = p.outro.opacity = 100;
  p.rows[0] = [{ a: 1, b: 2 }];
  p.rows.at(-1).push({ a: 7, b: 12, text: '字幕' });
  p.lyric.fx = Model.lyricEffects({ motion: 'karaoke' });
  const opaque = Model.changes(p, 30);
  assert.ok(opaque.includes(7 * 30), 'the lyric must appear at the start of the outro fade-in');
  for (const frame of [31, 270, 359]) {
    assert.ok(!opaque.includes(frame));
    assert.equal(Model.transitioning(p, frame / 30), false);
  }
  p.intro.opacity = p.outro.opacity = 32;
  const blended = Model.changes(p, 30);
  for (const frame of [31, 270]) {
    assert.ok(blended.includes(frame));
    assert.equal(Model.transitioning(p, frame / 30), true);
  }
  assert.ok(!blended.includes(359));
  p.outro.fadeBlack = false;
  assert.ok(Model.changes(p, 30).includes(359));
  assert.equal(Model.transitioning(p, 359 / 30), true);
  p.outro.fadeBlack = true;
  p.intro.image = p.outro.image = 'data:image/png;base64,AA==';
  assert.deepEqual(Model.changes(p, 30), opaque);
});
