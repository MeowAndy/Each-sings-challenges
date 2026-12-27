'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { edit, move, retimeLyric, lyricRange, moveLyricRange } = require('../src/intervals.js');

const clips = (...pairs) => pairs.map(([a, b]) => ({ a, b }));

test('lyric selection includes partial cues but excludes touching endpoints or gaps', () => {
  const list = Object.freeze(clips([0, 1], [1, 1.001], [1.001, 2], [3, 4]).map(Object.freeze));
  assert.deepEqual(lyricRange([], 0, 1), { first: 0, length: 0 });
  assert.deepEqual(lyricRange(list, 1, 1.001), { first: 1, length: 1 });
  assert.deepEqual(lyricRange(list, 3, 2), { first: 3, length: 0 });
  assert.deepEqual(lyricRange(list, 2, 0.999), { first: 0, length: 3 });
  assert.deepEqual(lyricRange(list, 1.5, 3.1), { first: 2, length: 2 });
  assert.deepEqual(lyricRange(list, 1.5, 1.5), { first: 2, length: 0 });
  assert.deepEqual(lyricRange(list, 4, 5), { first: 4, length: 0 });
  const dense = Array.from({ length: 15000 }, (_, i) => ({ a: i / 100, b: (i + 1) / 100 }));
  assert.deepEqual(lyricRange(dense, 6.28, 52.58), { first: 628, length: 4630 });
});

test('a batch shifts by one offset, using gaps before trimming either outside neighbor', () => {
  const list = Object.freeze(clips([1, 4], [5.017, 7], [8.5, 10], [11, 13.123], [14, 19]).map(Object.freeze));
  const shift = (delta, trim) => moveLyricRange(list, { first: 1, length: 3 }, delta, 20, trim);
  assert.deepEqual(shift(0.305), { a: 5.322, b: 13.428, prevEnd: 4, nextStart: 14, delta: 0.305 });
  assert.deepEqual(shift(-2), { a: 3.017, b: 11.123, prevEnd: 3.017, nextStart: 14, delta: -2 });
  assert.deepEqual(shift(90), { a: 10.794, b: 18.9, prevEnd: 4, nextStart: 18.9, delta: 5.777 });
  assert.equal(shift(-90).a, 1.1);
  assert.equal(shift(-90, false).a, 4);
  assert.equal(shift(90, false).b, 14);
  assert.equal(shift(0).delta, 0);
  assert.equal(moveLyricRange(list, { first: 2, length: 0 }, 2, 20), null);
});

test('group shifts respect project bounds, short outside cues and a hidden tail', () => {
  const list = clips([1, 1.02], [1.02, 3], [3, 7], [7, 7.002]);
  const shift = (delta, duration) => moveLyricRange(list, { first: 0, length: 4 }, delta, duration);
  assert.deepEqual(shift(-10, 12), { a: 0, b: 6.002, prevEnd: undefined, nextStart: undefined, delta: -1 });
  assert.equal(shift(10, 12).delta, 4.998);
  assert.equal(shift(1, 7.001).delta, 0);
  assert.equal(shift(-0.4, 7.001).b, 6.602);
  for (const delta of [-1, 1])
    assert.equal(moveLyricRange(list, { first: 1, length: 2 }, delta, 12).delta, 0);
});

test('a lyric roll keeps the two outside boundaries and preserves millisecond precision', () => {
  const list = Object.freeze(clips([10, 20], [20, 30], [30, 40]).map(Object.freeze));
  const drag = (a, b, mode) => retimeLyric(list, 1, a, b, 120, mode);
  assert.deepEqual(drag(20, 32, 'end'), { a: 20, b: 32, prevEnd: 20, nextStart: 32 });
  assert.deepEqual(drag(18.375, 30, 'start'), { a: 18.375, b: 30, prevEnd: 18.375, nextStart: 30 });
  assert.deepEqual(drag(21.125, 29.875), { a: 21.125, b: 29.875, prevEnd: 21.125, nextStart: 29.875 });
  assert.equal(drag(10, 35), null);
  assert.equal(drag(20, 40), null);
  assert.equal(drag(38, 35), null);
  assert.equal(drag(20, 45, 'end').nextStart, 39.9);
  assert.equal(drag(0, 30, 'start').prevEnd, 10.1);
});
test('moving the full lyric trims only the neighbor in its path', () => {
  const list = clips([10, 20], [20, 30], [30, 40]);
  const shift = (a) => retimeLyric(list, 1, a, 30, 120, 'move');
  assert.deepEqual(shift(22), { a: 22, b: 32, prevEnd: 20, nextStart: 32 });
  assert.deepEqual(shift(18), { a: 18, b: 28, prevEnd: 18, nextStart: 30 });
  assert.deepEqual(shift(64), { a: 29.9, b: 39.9, prevEnd: 20, nextStart: 39.9 });
});
test('free edges consume the gap first and a reversed drag restores it', () => {
  const list = clips([1, 3], [4, 7], [8, 9]);
  const drag = (b) => retimeLyric(list, 1, 4, b, 12, 'end');
  assert.equal(drag(7.9).nextStart, 8);
  assert.equal(drag(8.5).nextStart, 8.5);
  assert.equal(drag(6.5).nextStart, 8);
  assert.deepEqual(list, clips([1, 3], [4, 7], [8, 9]));
});
test('very short, first, last and temporarily truncated lyrics stay valid', () => {
  const list = clips([0, 0.015], [0.015, 1], [1, 1.019]);
  assert.equal(retimeLyric(list, 1, 0, 1, 2, 'start').a, 0.015);
  assert.equal(retimeLyric(list, 1, 0.015, 2, 2, 'end').b, 1);
  assert.equal(retimeLyric(list, 0, -2, 0.015, 2, 'start').a, 0);
  assert.equal(retimeLyric(list, 2, 1, 5, 2, 'end').b, 2);
  assert.equal(retimeLyric(list, 1, 0.2, 1, 0.7, 'start').b, 1);
  assert.equal(retimeLyric(list, 1, 0.2, 1, 0.7), null);
});

test('classic script and CommonJS expose the same interval operations', () => {
  const ctx = vm.createContext({});
  vm.runInContext(readFileSync(require.resolve('../src/intervals.js'), 'utf8'), ctx);
  assert.equal(vm.runInContext("Intervals.edit([], 1, 2, 'on')[0].a", ctx), 1);
  assert.equal(vm.runInContext('Intervals.move([{a:1,b:2}], 1, 2, 8, 9)[0].b', ctx), 9);
});

test('on fills a selection, joining touching clips but keeping unrelated split points', () => {
  const list = clips([0, 1], [1, 2], [3, 4], [5, 6], [6, 7]);
  assert.deepEqual(edit(list, 2, 5, 'on'), clips([0, 1], [1, 6], [6, 7]));
  assert.deepEqual(edit(list, 1.25, 5.5, 'on'), clips([0, 1], [1, 6], [6, 7]));
  assert.deepEqual(edit([], 90, 60, 'on'), clips([60, 90]));
  assert.deepEqual(edit(clips([5, 6]), 2, 4, 'on'), clips([2, 4], [5, 6]));
  assert.deepEqual(edit(clips([5, 6]), 8, 9, 'on'), clips([5, 6], [8, 9]));
});

test('off cuts only the selected part, including both tails and boundaries', () => {
  const list = clips([60, 90], [90, 95], [98, 105]);
  assert.deepEqual(edit(list, 65, 75, 'off'), clips([60, 65], [75, 90], [90, 95], [98, 105]));
  assert.deepEqual(edit(list, 65, 100, 'off'), clips([60, 65], [100, 105]));
  assert.deepEqual(edit(list, 95, 98, 'off'), list);
  assert.deepEqual(edit(list, 90, 95, 'off'), clips([60, 90], [98, 105]));
  assert.deepEqual(edit(list, 60, 105, 'off'), []);
});

test('toggle turns off a fully lit span across splits, or fills even a one-ms gap', () => {
  assert.deepEqual(edit(clips([1, 2], [2, 3]), 1.2, 2.8, 'toggle'), clips([1, 1.2], [2.8, 3]));
  assert.deepEqual(edit(clips([1, 2], [2.001, 3]), 1.2, 2.8, 'toggle'), clips([1, 3]));
  assert.deepEqual(edit(clips([1, 2]), 0.999, 2, 'toggle'), clips([0.999, 2]));
  assert.deepEqual(edit([], 0, 0.001, 'toggle'), clips([0, 0.001]));
});

test('move erases first, then lights the destination, joining overlapping clips', () => {
  const list = clips([1, 10], [12, 16], [18, 20]);
  assert.deepEqual(move(list, 3, 5, 13, 19), clips([1, 3], [5, 10], [12, 20]));
  assert.deepEqual(move(list, 3, 5, 4, 6), clips([1, 3], [4, 10], [12, 16], [18, 20]));
  assert.deepEqual(move(list, 3, 5, 2, 4), clips([1, 4], [5, 10], [12, 16], [18, 20]));
  assert.deepEqual(move(list, 8, 15, 20, 27), clips([1, 8], [15, 16], [18, 27]));
  assert.deepEqual(move(list, 1, 10, 16, 18), clips([12, 20]));
  assert.deepEqual(move(list, 10, 12, 21, 23), list);
});

test('millisecond rounding avoids slivers and empty selections never erase anything', () => {
  const list = clips([0, 0.3], [0.3, 0.4]);
  assert.deepEqual(edit(list, 0.1 + 0.2, 0.301, 'off'), clips([0, 0.3], [0.301, 0.4]));
  assert.deepEqual(edit(list, 0.2998, 0.3002, 'on'), list);
  assert.deepEqual(move(list, 0.3, 0.4, 0.1 + 0.2, 0.4001), list);
  assert.deepEqual(move(list, 0.3, 0.4, 2, 2.0001), list);
  assert.deepEqual(move(list, 0.3003, 0.3004, 2, 3), list);
  assert.deepEqual(move(list, 0.3, 0.301, 1.2342, 1.2351), clips([0, 0.3], [0.301, 0.4], [1.234, 1.235]));
});

test('inputs stay immutable, results share no mutable objects and remain ordered', () => {
  const original = Object.freeze(clips([6, 8], [1, 4], [3, 5]).map(Object.freeze));
  const result = edit(original, 8.1, 10, 'on');
  assert.deepEqual(result, clips([1, 5], [6, 8], [8.1, 10]));
  result[1].a = 42;
  assert.equal(original[0].a, 6);
  const moved = move(original, 2, 3, 10, 11);
  moved[2].a = 42;
  assert.equal(original[0].a, 6);
  assert.throws(() => edit(original, 1, 2, 'unexpected'), RangeError);
  assert.throws(() => move(original, 1, 2, 3, NaN), RangeError);
});

test('all five-ms states and nonempty ranges agree with a discrete timeline', () => {
  const points = [0, 1, 2, 3, 4];
  const ranges = points.flatMap((a) =>
    points.slice(a).map((b) => ({
      start: a / 1000,
      end: (b + 1) / 1000,
      bits: ((1 << (b - a + 1)) - 1) << a,
    }))
  );
  function mask(list) {
    let bits = 0,
      last = 0;
    for (const { a, b } of list) {
      assert(a >= last && b > a && b <= 0.005);
      assert(Number.isInteger(1000 * a) && Number.isInteger(1000 * b));
      for (const t of points) if (a <= t / 1000 && t / 1000 < b) bits |= 1 << t;
      last = b;
    }
    return bits;
  }
  for (let state = 0; state < 32; state++) {
    const list = points.filter((t) => state & (1 << t)).map((t) => ({ a: t / 1000, b: (t + 1) / 1000 }));
    for (const { start, end, bits } of ranges) {
      const on = state | bits,
        off = state & ~bits;
      assert.equal(mask(edit(list, start, end, 'on')), on);
      assert.equal(mask(edit(list, start, end, 'off')), off);
      assert.equal(mask(edit(list, start, end, 'toggle')), on === state ? off : on);
      for (const to of ranges) {
        const unchanged = !(state & bits) || bits === to.bits;
        assert.equal(mask(move(list, start, end, to.start, to.end)), unchanged ? state : off | to.bits);
      }
    }
  }
});
