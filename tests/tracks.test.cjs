'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const Model = require('../src/model.js');
const { clipEdit } = require('../src/intervals.js');

const previous = globalThis.Stage;
before(() => {
  globalThis.Stage = { defaults: () => ({
    background: 'sky', avatars: Array.from({ length: 8 }, (_, i) => 'face-' + i),
  }) };
});
after(() => {
  if (previous === undefined) delete globalThis.Stage;
  else globalThis.Stage = previous;
});
const roundtrip = (p) => Model.parse(JSON.parse(JSON.stringify(Model.portable(p))));
const cue = (text, a = 1, b = 5) => ({ text, a, b });
const row = (id, pairs, indices) => ({ id, clips: pairs.map(([a, b]) => ({ a, b })), indices });

test('old covers inherit their own font, and per-cue typography is isolated across tracks, copies and reloads', () => {
  const legacy = Model.portable(Model.create());
  for (const side of ['intro', 'outro']) {
    legacy[side].font = side === 'intro' ? '楷体' : '黑体';
    delete legacy[side].subtitleFont;
    delete legacy[side].hideLyrics;
  }
  const p = Model.parse(legacy);
  for (const side of ['intro', 'outro']) {
    assert.equal(p[side].subtitleFont, legacy[side].font);
    assert.equal(p[side].hideLyrics, false);
  }
  Model.addLyricTrack(p);
  const first = { ...cue('第一行'), typography: { font: 'ESCMaShan', size: 14 }, layout: Model.cueLayout(p.lyric) };
  p.extraLyrics[0].clips.push(first, cue('第二行', 5, 7));
  const clone = Model.copy(p);
  first.typography.size = 9;
  first.layout.y = 17;
  assert.equal(clone.extraLyrics[0].clips[0].typography.size, 14);
  assert.equal(clone.extraLyrics[0].clips[0].layout.y, p.lyric.y);
  const track = roundtrip(p).extraLyrics[0];
  assert.deepEqual(track, p.extraLyrics[0]);
  assert.equal(Model.cueStyle(track.style, track.clips[0]).size, 9);
  assert.equal(Model.cueStyle(track.style, track.clips[0]).y, 17);
  assert.equal(Model.cueStyle(track.style, track.clips[1]).size, track.style.size);
  for (const fields of [{ font: '' }, { font: ' ' }, { size: 0 }, { size: 101 }, { size: '7' }]) {
    const invalid = Model.portable(p);
    Object.assign(invalid.extraLyrics[0].clips[0].typography, fields);
    assert.throws(() => Model.parse(invalid));
  }
  for (const fields of [{ x: -1 }, { align: 'none' }, { stretchY: 501 }, { width: 0 }]) {
    const invalid = Model.portable(p);
    Object.assign(invalid.extraLyrics[0].clips[0].layout, fields);
    assert.throws(() => Model.parse(invalid));
  }
});

test('older projects keep their custom strip, single track, artwork and cues; lock defaults are off', () => {
  const original = Model.create(true);
  Model.addHarmony(original, 0);
  const saved = Model.portable(original);
  saved.band = { x: 48, w: 95, h: 22, y: 54, opacity: 45, color: '#ffffff' };
  delete saved.extraLyrics;
  for (const k of ['trackName', 'hidden', 'locked', 'freeX']) delete saved.lyric[k];
  delete saved.people[0].locked;
  delete saved.people[0].harmony.locked;
  const p = Model.parse(saved);
  assert.equal(p.people[0].locked, false);
  assert.equal(p.people[0].harmony.locked, false);
  assert.equal(p.lyric.locked, false);
  assert.equal(p.lyric.trackName, '主唱');
  assert.deepEqual(p.rows, original.rows);
  assert.equal(Model.lyricTracks(p).length, 1);
  assert.deepEqual(Model.bandRegion(p.band), { x: 48, y: 54, w: 95, h: 22 });
  p.band.fullWidth = true;
  const full = roundtrip(p);
  assert.deepEqual(Model.bandRegion(full.band), { x: 50, y: 54, w: 100, h: 22 });
  full.band.fullWidth = false;
  assert.deepEqual(Model.bandRegion(full.band), Model.bandRegion({ ...p.band, fullWidth: false }));
});

test('overlapping captions and locked harmony survive roster changes, copies, promotion and project I/O', () => {
  const p = Model.create();
  p.rows[0].push(cue('主唱'));
  assert.equal(Model.addLyricTrack(p), 1);
  assert.equal(Model.addLyricTrack(p), 2);
  let tracks = Model.lyricTracks(p);
  assert.deepEqual(tracks.map(({ style }) => style.y), [50, 82, 18]);
  tracks[1].clips.push(cue('和声'));
  tracks[1].style.locked = true;
  tracks[1].style.fx.motion = 'karaoke';
  tracks[2].style.trackName = '译文';
  tracks[2].style.hidden = true;
  tracks[2].clips.push({ ...cue('译文'), style: {
    color: '#452023', stroke: 0.12, strokeColor: '#112233', opacity: 90, fx: Model.lyricEffects({ motion: 'rise' }),
  } });
  assert.equal(p.lyric.fx.motion, 'fade');
  p.band.image = 'data:image/png;base64,AAAA';
  Model.resize(p, 4);
  const harmony = Model.addHarmony(p, 2);
  harmony.clips.push({ a: 1, b: 3 });
  harmony.locked = true;
  p.people[3].locked = true;
  Model.remove(p, 0);
  Model.resize(p, 8);
  assert.equal(p.people[1].harmony.locked, true);
  assert.equal(p.people[2].locked, true);
  assert.deepEqual(Model.lyricTracks(p), tracks);
  const q = roundtrip(p);
  assert.deepEqual(q, p);
  const undo = Model.copy(q);
  tracks = Model.lyricTracks(q);
  tracks[2].clips[0].style.fx.motion = 'none';
  tracks[1].style.fx.motion = 'none';
  assert.deepEqual(undo, p);
  Model.removeLyricTrack(q, 0);
  assert.equal(q.lyric.trackName, '和声');
  assert.equal(q.lyric.locked, true);
  assert.equal(q.rows.at(-1)[0].text, '和声');
  assert.equal(q.extraLyrics[0].clips[0].text, '译文');
  assert.equal(Model.lyricTracks(q).length, 2);
  Model.clearTiming(q);
  assert.ok(q.rows.every((r) => !r.length));
  assert.ok(Model.lyricTracks(q).every(({ clips, style }) => !clips.length && !style.locked));
  assert.ok(!q.people[1].harmony.locked && !q.people[1].harmony.clips.length && !q.people[2].locked);
  assert.equal(q.band.image, p.band.image);
  assert.deepEqual(roundtrip(q), q);
  Model.removeLyricTrack(q, 1);
  assert.throws(() => Model.removeLyricTrack(q, 0));
});

test('adding, hiding and removing tracks never consult the band or change existing layouts', () => {
  const baseline = Model.create();
  const narrow = Model.create();
  Object.assign(narrow.band, { fullWidth: false, w: 12, h: 3, x: 78, y: 11, opacity: 87 });
  for (const p of [baseline, narrow]) {
    const main = Model.copy(p).lyric;
    Model.addLyricTrack(p);
    assert.deepEqual(p.lyric, main);
    const harmony = p.extraLyrics[0].style;
    assert.equal(harmony.width, 92);
    assert.equal(harmony.height, 25);
    Object.assign(harmony, { x: 17, y: 21, hidden: true, freeX: true });
    const saved = structuredClone(harmony);
    Model.addLyricTrack(p);
    assert.deepEqual(harmony, saved);
    assert.equal(p.extraLyrics[1].style.y, 82);
    Model.removeLyricTrack(p, 2);
    assert.deepEqual(harmony, saved);
    assert.deepEqual(p.lyric, main);
    assert.deepEqual(roundtrip(p), p);
  }
  assert.deepEqual(Model.lyricTracks(baseline), Model.lyricTracks(narrow));
  for (const p of [baseline, narrow]) Model.arrangeLyrics(p);
  assert.deepEqual(Model.lyricTracks(baseline), Model.lyricTracks(narrow));
});

test('new lines start away from the faces and names of a standard roster', () => {
  for (const n of [4, 6, 8]) {
    const p = Model.create();
    Model.resize(p, n);
    Model.addLyricTrack(p);
    Model.addLyricTrack(p);
    const ys = p.extraLyrics.map(({ style }) => style.y);
    assert.ok(ys[0] > 62 && ys[0] < 67);
    assert.ok(ys[1] > 33 && ys[1] < 38);
    assert.equal(p.lyric.y, 50);
  }
});

test('custom layout stays put, new tracks have a separate slot, malformed tracks are rejected', () => {
  const p = Model.create();
  p.lyric.x = 22; p.lyric.y = 32;
  for (let i = 1; i < Model.MAX_LYRIC_TRACKS; i++) Model.addLyricTrack(p);
  assert.equal(p.lyric.x, 22);
  assert.equal(p.lyric.y, 32);
  assert.throws(() => Model.addLyricTrack(p));
  assert.deepEqual(roundtrip(p), p);
  Model.arrangeLyrics(p);
  assert.equal(new Set(Model.lyricTracks(p).map(({ style }) => style.y)).size, Model.MAX_LYRIC_TRACKS);
  for (const mutate of [
    (d) => d.extraLyrics.push(d.extraLyrics[0]),
    (d) => { d.extraLyrics[0].clips = [cue('a'), cue('b')]; },
    (d) => { d.extraLyrics[0].style.locked = 'yes'; },
    (d) => { d.extraLyrics[0].style.hidden = 1; },
    (d) => { d.extraLyrics[0].style.trackName = 'x'.repeat(25); },
    (d) => { d.band.image = 'https://invalid.example/image.png'; },
    (d) => { d.band.fullWidth = 'yes'; },
  ]) {
    const data = Model.portable(p);
    mutate(data);
    assert.throws(() => Model.parse(data));
  }
});

test('render plan includes all visible tracks, ignores hidden lines and retains locked ones', () => {
  const p = Model.create();
  Model.addLyricTrack(p);
  Model.addLyricTrack(p);
  const tracks = Model.lyricTracks(p);
  tracks[0].style.fx.motion = 'none';
  tracks[0].clips.push(cue('A', 0, 6));
  tracks[1].clips.push(cue('B', 1, 2));
  tracks[1].style.fx.motion = 'karaoke';
  tracks[1].style.locked = true;
  tracks[2].clips.push(cue('C', 3, 4));
  tracks[2].style.hidden = true;
  assert.ok(Model.transitioning(p, 1.5));
  assert.ok(!Model.transitioning(p, 3.05));
  assert.deepEqual(Model.changes(p, 4), [0, 4, 5, 6, 7, 8, 24]);
  tracks[2].style.hidden = false;
  assert.ok(Model.transitioning(p, 3.05));
  assert.ok(Model.changes(p, 30).includes(91));
});

test('multi-track trims use one delta in either direction, preserve offsets and stop for neighbors', () => {
  const rows = [
    row(1, [[1, 3], [5, 11], [12, 16]], [1]),
    row(6, [[8, 15], [22, 26]], [0]),
    row(8, [[7, 10], [17, 19], [24, 32]], [2, 0]),
  ];
  const source = structuredClone(rows);
  const ends = clipEdit(rows, 35, 'end');
  assert.equal(ends(20).delta, 1);
  assert.equal(ends(-20).delta, -2.9);
  assert.deepEqual(ends(-1.003).changes.map(({ a, b }) => [a, b]),
    [[5, 9.997], [8, 13.997], [7, 8.997], [24, 30.997]]);
  const starts = clipEdit(rows, 35, 'start');
  assert.equal(starts(-10).delta, -2);
  assert.deepEqual(starts(1.5).changes.map(({ a, b }) => [a, b]), [[6.5, 11], [9.5, 15], [8.5, 10], [25.5, 32]]);
  const move = clipEdit(rows, 35, 'move');
  assert.equal(move(2).delta, 1);
  assert.equal(move(-3).delta, -2);
  assert.deepEqual(move(-0.2).changes.map(({ a, b }) => [a, b]), [[4.8, 10.8], [7.8, 14.8], [6.8, 9.8], [23.8, 31.8]]);
  assert.deepEqual(rows, source);
});

test('adjacent split pieces stretch as one chain, keep valid shared cuts, and reverse exactly', () => {
  const rows = [row(8, [[0, 1], [1.5, 3.5], [3.5, 3.53], [3.53, 7.1], [11, 13]], [1, 2, 3])];
  for (const mode of ['start', 'end']) {
    const plan = clipEdit(rows, 14, mode);
    for (const d of [0.2, 0.01, -0.001, -2, -100, 100, 0]) {
      const { changes } = plan(d);
      assert.ok(changes[0].a >= 1 && changes.at(-1).b <= 11);
      assert.equal(changes[0].b, changes[1].a);
      assert.equal(changes[1].b, changes[2].a);
      assert.ok(changes.every(({ a, b }) => a < b));
      if (!d) assert.deepEqual(changes.map(({ a, b }) => ({ a, b })), rows[0].clips.slice(1, 4));
    }
  }
  const short = row(0, [[0, 0.001], [0.001, 0.002]], [0, 1]);
  assert.equal(clipEdit([short], 2, 'end')(-1).delta, 0);
  assert.equal(clipEdit([short], 2, 'end')(1).changes[0].b, 0.501);
});
