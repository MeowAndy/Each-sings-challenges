'use strict';

// Public times are in seconds. Compare half-open ranges as integer milliseconds
// so that subtracting or joining clips cannot leave floating-point slivers.
const Intervals = (() => {
  function ms(seconds) {
    if (!Number.isFinite(seconds)) throw new RangeError('区间时间必须是有限数字。');
    return Math.max(0, Math.round(seconds * 1000));
  }

  function range(left, right) {
    const a = ms(left);
    const b = ms(right);
    return a <= b ? { a, b } : { a: b, b: a };
  }

  function read(list) {
    const clips = list.map(({ a, b }) => ({ a: ms(a), b: ms(b) })).filter((c) => c.a < c.b);
    // Editor tracks are already ordered. A pasted list can also contain overlaps.
    clips.sort((x, y) => x.a - y.a);
    const ordered = [];
    for (const c of clips) {
      const last = ordered.at(-1);
      if (last && last.b > c.a) last.b = Math.max(last.b, c.b);
      else ordered.push(c); // Preserve manually split boundaries.
    }
    return ordered;
  }

  const seconds = (clips) => clips.map(({ a, b }) => ({ a: a / 1000, b: b / 1000 }));

  function covered(clips, { a, b }) {
    let cursor = a;
    for (const c of clips) {
      if (c.a > cursor) return false;
      cursor = Math.max(cursor, c.b);
      if (cursor >= b) return true;
    }
    return false;
  }

  function light(clips, { a, b }) {
    // Test against the original selection, not its expanding union. This keeps
    // adjacent split points that the user did not touch.
    let first = 0;
    while (first < clips.length && clips[first].b < a) first++;
    let after = first;
    while (after < clips.length && clips[after].a <= b) after++;
    if (after > first) {
      a = Math.min(a, clips[first].a);
      b = Math.max(b, clips[after - 1].b);
    }
    return [...clips.slice(0, first), { a, b }, ...clips.slice(after)];
  }

  function erase(clips, { a, b }) {
    const kept = [];
    for (const c of clips) {
      if (c.b <= a || c.a >= b) kept.push(c);
      else {
        if (c.a < a) kept.push({ a: c.a, b: a });
        if (c.b > b) kept.push({ a: b, b: c.b });
      }
    }
    return kept;
  }

  function edit(list, a, b, mode) {
    const clips = read(list);
    const selection = range(a, b);
    if (!['on', 'off', 'toggle'].includes(mode)) throw new RangeError('未知的亮起区间操作。');
    if (selection.a === selection.b) return seconds(clips);
    const turnOff = mode === 'off' || (mode === 'toggle' && covered(clips, selection));
    return seconds(turnOff ? erase(clips, selection) : light(clips, selection));
  }

  function move(list, a, b, start, end) {
    const clips = read(list);
    const from = range(a, b);
    const to = range(start, end);
    if (
      from.a === from.b ||
      to.a === to.b ||
      (from.a === to.a && from.b === to.b) ||
      !clips.some((c) => c.a < from.b && c.b > from.a)
    )
      return seconds(clips);
    return seconds(light(erase(clips, from), to));
  }

  return Object.freeze({ edit, move });
})();
if (typeof module !== 'undefined') module.exports = Intervals;
