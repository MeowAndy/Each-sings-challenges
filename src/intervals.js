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

  // Ordered, non-overlapping cues intersect a time selection in one continuous
  // slice. A shared endpoint alone does not select the neighboring lyric.
  function lyricRange(clips, left, right) {
    const { a, b } = range(left, right);
    function boundary(before) {
      let lo = 0, hi = clips.length;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (before(clips[mid])) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }
    const first = boundary((c) => ms(c.b) <= a);
    const end = a === b ? first : boundary((c) => ms(c.a) < b);
    return { first, length: end - first };
  }

  // Compute every preview from the row at pointer-down. Reversing a drag must
  // restore any gap or neighboring cue that the pointer has already crossed.
  function retimeLyric(clips, index, start, end, duration, mode = 'input') {
    const cue = clips[index],
      prev = clips[index - 1],
      next = clips[index + 1];
    if (!cue || (mode === 'input' && start < 0)) return null;
    const left = ms(cue.a),
      right = ms(cue.b);
    let a = ms(start),
      b = ms(end);
    // Leave a usable sliver on a mouse drag. Exact entries may be shorter,
    // and a pre-existing very short cue is never lengthened just to meet this guard.
    const min = mode === 'input' ? 1 : 100;
    const lo = prev ? Math.min(ms(prev.b), ms(prev.a) + min) : 0;
    const hi = Math.min(ms(duration), next ? Math.max(ms(next.a), ms(next.b) - min) : Infinity);
    const keep = Math.min(min, right - left);
    if (mode === 'start') {
      a = Math.max(lo, Math.min(a, right - keep));
      b = right;
    } else if (mode === 'end') {
      a = left;
      b = Math.min(hi, Math.max(b, left + keep));
    } else if (mode === 'move') {
      const length = right - left;
      a = Math.max(lo, Math.min(a, hi - length));
      b = a + length;
    }
    if (a < lo || b <= a || (b > hi && !(mode === 'start' && b === right))) return null;
    // Roll a shared edge. A free edge first uses up its gap. A whole-cue move
    // trims just the cue in its path and never stretches the one behind it.
    const prevEnd = prev && (mode !== 'move' && ms(prev.b) === left ? a : Math.min(ms(prev.b), a)) / 1000;
    const nextStart = next && (mode !== 'move' && ms(next.a) === right ? b : Math.max(ms(next.a), b)) / 1000;
    return { a: a / 1000, b: b / 1000, prevEnd, nextStart };
  }

  // Treat the first start and last end as one rigid clip. Only the two
  // outside neighbors can give up time, using the same rules as a single cue.
  function moveLyricRange(clips, { first, length }, delta, duration, trim = true) {
    const last = first + length - 1;
    if (length < 1 || !clips[first] || !clips[last]) return null;
    const prev = clips[first - 1], next = clips[last + 1];
    const a = clips[first].a, b = clips[last].b;
    // A shortened project can already hide part of the final line. Allow it
    // to slide back in, without a jump or cutting off its hidden tail.
    const limit = Math.max(b, duration);
    let start = a + delta;
    if (!trim) start = Math.max(prev?.b ?? 0, Math.min(start, (next?.a ?? limit) - (b - a)));
    const times = retimeLyric([prev, { a, b }, next], 1, start, b, limit, 'move');
    if (!times) return null;
    return { ...times, delta: (ms(times.a) - ms(a)) / 1000 };
  }

  // Compute one safe displacement for every selected edge, using the original
  // rows. Only indices in the selection may change. Shared cuts form a chain:
  // stretch its outer endpoints and redistribute time between the cuts.
  function clipEdit(rows, duration, mode) {
    if (!['move', 'start', 'end'].includes(mode)) throw new RangeError('未知的片段操作。');
    let low = -Infinity, high = Infinity;
    const chains = [];
    for (const { id, clips, indices } of rows) {
      const picked = [...new Set(indices)].sort((a, b) => a - b);
      for (let j = 0; j < picked.length; j++) {
        const first = picked[j];
        while (picked[j + 1] === picked[j] + 1 &&
            (mode === 'move' || ms(clips[picked[j]].b) === ms(clips[picked[j + 1]].a))) j++;
        const last = picked[j];
        const a = ms(clips[first].a), b = ms(clips[last].b);
        const before = first > 0 ? ms(clips[first - 1].b) : 0;
        // A shortened project can already hide part of the final clip.
        const after = Math.min(ms(clips[last + 1]?.a ?? 86400), Math.max(b, ms(duration)));
        const parts = clips.slice(first, last + 1).map((clip) => {
          const start = ms(clip.a), end = ms(clip.b);
          return { start, end, min: Math.min(100, end - start) };
        });
        const min = parts.reduce((length, part) => length + part.min, 0);
        low = Math.max(low, mode === 'end' ? min - (b - a) : before - a);
        high = Math.min(high, mode === 'start' ? b - a - min : after - b);
        chains.push({ id, first, a, b, parts, min });
      }
    }
    return (seconds) => {
      const shift = Math.max(low, Math.min(high, Math.round(seconds * 1000)));
      const changes = [];
      for (const { id, first, a, b, parts, min } of chains) {
        const left = mode === 'end' ? a : a + shift;
        const right = mode === 'start' ? b : b + shift;
        let total = 0, cursor = left;
        for (const [k, part] of parts.entries()) {
          if (mode === 'move') {
            changes.push({ id, index: first + k, a: (part.start + shift) / 1000, b: (part.end + shift) / 1000 });
            continue;
          }
          total += part.min;
          const fraction = b - a === min ? (part.end - a) / (b - a) : (part.end - a - total) / (b - a - min);
          const end = left + total + Math.round(fraction * (right - left - min));
          changes.push({ id, index: first + k, a: cursor / 1000, b: end / 1000 });
          cursor = end;
        }
      }
      return { delta: shift / 1000, changes };
    };
  }

  return Object.freeze({ edit, move, retimeLyric, lyricRange, moveLyricRange, clipEdit });
})();
if (typeof module !== 'undefined') module.exports = Intervals;
