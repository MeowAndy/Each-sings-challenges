'use strict';

// A clip selection differs from a time range: it always edits whole segments,
// potentially at unrelated times, and never creates an interval on an empty row.
const ClipSelection = (() => {
  let enabled = false, picked = new Map(), single = null;
  const size = (map = picked) => [...map.values()].reduce((n, list) => n + list.size, 0);
  const copy = (map) => new Map(Array.from(map, ([i, set]) => [i, new Set(set)]));
  const snapshotState = () => ({ enabled, picked: copy(picked) });
  const nodeFor = (i, j) => $('lane' + i)?.children[j];
  function add(map, i, j) {
    if (locked(i) || !listFor(i)?.[j] || listFor(i)[j].a >= p.duration) return;
    if (!map.has(i)) map.set(i, new Set());
    map.get(i).add(j);
  }
  function exclude(i) {
    picked.delete(i);
    if (single?.i === i) single = null;
  }
  function reset() {
    enabled = false;
    picked.clear();
    single = null;
  }
  function restore(state) {
    reset();
    if (!state?.enabled) return;
    enabled = true;
    for (const [i, indices] of state.picked) for (const j of indices) add(picked, i, j);
  }
  function enter() {
    if (enabled) return;
    Group.reset();
    marker = null;
    editingNode = null;
    idx = -1;
    localType = false;
    selectedLayer = null;
    enabled = true;
  }
  function refresh(rebuild = false) {
    sync();
    drawRows(!rebuild);
    paint(true);
  }
  function leave() {
    reset();
    refresh();
  }
  function splitCount(time) {
    let n = 0;
    for (const [i, indices] of picked) {
      if (locked(i)) continue;
      const list = listFor(i);
      for (const j of indices) if (list[j]?.a < time && time < list[j].b) { n++; break; }
    }
    return n;
  }
  function updateSplit(time) {
    const n = enabled ? splitCount(time) : 0;
    $('clipSplit').disabled = !n;
    $('clipSplit').title = n ? '在播放头处分割 ' + n + ' 个片段' : '把播放头移到已选片段内';
    $('split').disabled = enabled ? !n : !Group.splitTargets(time).length;
  }
  function mark(map) {
    for (const node of $$('#tracks .clipPicked')) {
      if (!map.has(Number(node.parentNode.dataset.row)) ||
          !map.get(Number(node.parentNode.dataset.row)).has(Number(node.dataset.idx)))
        node.classList.remove('clipPicked');
    }
    for (const [i, set] of map) for (const j of set) nodeFor(i, j)?.classList.add('clipPicked');
  }
  function render() {
    $('chooseClips').setAttribute('aria-pressed', String(enabled));
    $('clipBar').hidden = !enabled;
    document.body.classList.toggle('clipMode', enabled);
    mark(picked);
    if (!enabled) return;
    const n = size();
    const phrase = n ? '已选 ' + n + ' 段 · ' + picked.size + ' 轨' : '多选片段';
    $('clipCount').textContent = phrase;
    $('clipHint').textContent = n
      ? '拖两端一起调时长 · 拖中间一起移动 · Ctrl 点选增减'
      : '单击片段或从空白处拖框，按住 Shift 可从片段上开始框选';
    $('clipDelete').disabled = $('clipShorter').disabled = $('clipLonger').disabled = !n;
    $('kind').textContent = '片段多选';
    $('measure').textContent = n + ' 段';
    $('chooseName').textContent = phrase;
    $('slot').textContent = '';
    $('who').hidden = $('chosenText').hidden = $('extraFaces').hidden = true;
    $('addInterval').hidden = true;
    $('drop').hidden = false;
    $('drop').disabled = !n;
    $('drop').textContent = '删除所选';
    $('timeStatus').textContent = n ? '拖动边缘调整' : '请先选择片段';
    $('mark').hidden = true;
    $('a').disabled = $('b').disabled = true;
    $('a').value = $('b').value = '';
    if (n) {
      let start = Infinity, end = 0;
      for (const [i, indices] of picked) {
        const list = listFor(i);
        for (const j of indices) {
          start = Math.min(list[j].a, start);
          end = Math.max(list[j].b, end);
        }
      }
      Workspace.setSpan(start, end);
    }
    updateSplit(round(t));
  }
  // When singer checkboxes are already in use, grab the matching existing
  // clips directly. Match the touched instant first, then the largest overlap.
  function related(i, j, time) {
    const map = new Map();
    const clip = listFor(i)[j];
    const range = Group.hasRange() && Group.current();
    for (const id of Group.ids()) {
      if (locked(id)) continue;
      const list = listFor(id);
      if (range && clip.a < range.b && clip.b > range.a) {
        const { first, length } = Intervals.lyricRange(list, range.a, range.b);
        for (let k = first; k < first + length; k++) add(map, id, k);
        continue;
      }
      if (id === i) { add(map, i, j); continue; }
      let best = -1, overlap = 0;
      for (const [k, c] of list.entries()) {
        if (c.a >= clip.b) break;
        const shared = Math.min(c.b, clip.b) - Math.max(c.a, clip.a);
        if (shared <= 0) continue;
        if (time >= c.a && time < c.b) { best = k; break; }
        if (shared > overlap) { best = k; overlap = shared; }
      }
      if (best !== -1) add(map, id, best);
    }
    return map;
  }
  function plan(map, mode, project) {
    const rows = [...map].filter(([id]) => !locked(id)).map(([id, indices]) => ({ id, indices, clips: listFor(id, project) }));
    return Intervals.clipEdit(rows, project.duration, mode);
  }
  function apply(changes) {
    for (const { id, index, a, b } of changes) {
      const c = listFor(id)[index];
      c.a = a; c.b = b;
      const node = nodeFor(id, index);
      if (node) positionClip(node, c);
    }
  }
  function step(e, sign) {
    if (!size() || drag || working || focusItem) return;
    const seconds = sign * (e.shiftKey ? 1 : e.altKey ? 0.01 : 0.1);
    const { delta, changes } = plan(picked, 'end', p)(seconds);
    if (!delta) return note('已到相邻片段、最小时长或视频边界。');
    pause();
    remember();
    apply(changes);
    refresh(true);
    $('clipHint').textContent = '已一起' + (delta < 0 ? '缩短 ' : '拉长 ') + Math.abs(delta) + ' 秒';
  }
  function edit(e, i, j, x, mode, map, implicit = false) {
    const before = snapshot();
    drag = {
      type: 'clips', id: e.pointerId, x, left: e.clientX, i, j, mode, before, implicit,
      calculate: plan(map, mode, before.project), delta: 0,
    };
    tracks.dataset.clipDrag = mode;
    if (implicit) mark(map);
  }
  function begin(e, i, block, x) {
    const j = Number(block?.dataset.idx);
    const ctrl = e.ctrlKey || e.metaKey;
    const mode = e.target.matches('.start') ? 'start' : e.target.matches('.end') ? 'end' : 'move';
    if (!enabled && !ctrl && !e.shiftKey) {
      if (e.button !== 0 || !block || !Group.grouped(i)) return false;
      edit(e, i, j, x, mode, related(i, j, x), true);
      return true;
    }
    if (!enabled) {
      const previous = single;
      enter();
      if (ctrl && previous && previous.i === row && previous.clip === listFor(row)[previous.j])
        add(picked, row, previous.j);
      single = null;
      refresh();
    }
    if (!block || e.shiftKey) {
      const rect = el('div', 'clipMarquee');
      rect.hidden = true;
      tracks.append(rect);
      drag = {
        type: 'clips', mode: 'box', id: e.pointerId, x, left: e.clientX, y: e.clientY, rect,
        previous: copy(picked), append: ctrl || e.shiftKey, i, j, top: scroller.scrollTop,
      };
      return true;
    }
    if (picked.get(i)?.has(j) && (ctrl || e.button === 2)) {
      picked.get(i).delete(j);
      if (!picked.get(i).size) picked.delete(i);
      render();
      return true;
    }
    add(picked, i, j);
    render();
    if (e.button === 0 && !ctrl) edit(e, i, j, x, mode, picked);
    return true;
  }
  function marquee(g, e, x) {
    if (!g.moved && Math.hypot(e.clientX - g.left, e.clientY - g.y) < 3) return;
    g.moved = true;
    const r = tracks.getBoundingClientRect();
    const view = $('scroll').getBoundingClientRect();
    const a = Math.min(g.x, x), b = Math.max(g.x, x);
    const offset = g.top - scroller.scrollTop;
    const pinned = $('lane' + count()).getBoundingClientRect();
    const startPinned = g.i === count();
    const from = (startPinned ? pinned.bottom : g.y) + offset;
    const to = clamp(e.clientY, pinned.bottom, view.bottom);
    const top = Math.min(from, to), bottom = Math.max(from, to);
    // The pinned caption floats over scrolled rows. Selecting only that caption
    // must not pick a partially obscured row or any row scrolled out of view.
    const includePinned = startPinned || (e.clientY >= pinned.top && e.clientY < pinned.bottom);
    const pinnedOnly = startPinned && e.clientY <= pinned.bottom;
    const visibleTop = includePinned ? Math.max(pinned.top, Math.min(g.y, e.clientY)) : Math.max(pinned.bottom, top);
    g.rect.hidden = false;
    Object.assign(g.rect.style, {
      top: visibleTop - r.top + 'px', height: Math.max(1, Math.min(view.bottom, bottom) - visibleTop) + 'px',
      left: a / p.duration * 100 + '%', width: Math.max(1, (b - a) / p.duration * r.width) + 'px',
    });
    const map = g.append ? copy(g.previous) : new Map();
    for (const i of allRows()) {
      if (locked(i)) continue;
      const lane = $('lane' + i).getBoundingClientRect();
      if (i === count() ? !includePinned : pinnedOnly || lane.top >= bottom || lane.bottom <= top) continue;
      const list = listFor(i);
      const span = Intervals.lyricRange(list, a, Math.max(a + 0.001, b));
      for (let j = span.first; j < span.first + span.length; j++) add(map, i, j);
    }
    picked = map;
    render();
  }
  function autoScroll(g, e) {
    cancelAnimationFrame(g.scrollFrame);
    if (!g.moved) return;
    const view = scroller.getBoundingClientRect();
    const speed = (v) => Math.sign(v) * Math.min(20, Math.max(1, Math.round(Math.abs(v) / 2)));
    const dx = e.clientX < view.left ? speed(e.clientX - view.left)
      : e.clientX > view.right ? speed(e.clientX - view.right) : 0;
    let dy = 0;
    if (g.mode === 'box') {
      const top = $('lane' + count()).getBoundingClientRect().top;
      if (e.clientY < top) dy = speed(e.clientY - top);
      else if (e.clientY > view.bottom - 5) dy = speed(e.clientY - view.bottom + 5);
    }
    if (!dx && !dy) return;
    g.scrollFrame = requestAnimationFrame(() => {
      if (drag !== g) return;
      const { scrollTop, scrollLeft } = scroller;
      scroller.scrollBy(dx, dy);
      if (scrollTop !== scroller.scrollTop || scrollLeft !== scroller.scrollLeft) move(g, e, xTime(e));
    });
  }
  function move(g, e, x) {
    if (g.mode === 'box') {
      marquee(g, e, x);
      autoScroll(g, e);
      return;
    }
    if (!g.moved && Math.abs(e.clientX - g.left) < 2) return;
    const requested = Math.round((x - g.x) * 100) / 100;
    const { delta, changes } = g.calculate(requested);
    g.moved = true;
    autoScroll(g, e);
    g.delta = delta;
    apply(changes);
    const clip = listFor(g.i)[g.j];
    const change = g.mode === 'move' ? '整体移动' : g.mode === 'start' ? '调整起点' : '调整终点';
    const feedback = change + ' ' + (delta > 0 ? '+' : '') + delta + ' 秒' +
      (delta === requested ? '' : ' · 已到边界') + ' · Esc 取消';
    $(g.implicit ? 'targetNames' : 'clipHint').textContent = feedback;
    Workspace.setSpan(clip.a, clip.b);
    activeKey = '';
    seek(g.mode === 'end' ? clip.b - 0.001 : g.mode === 'start' ? clip.a : clamp(g.x + delta, clip.a, clip.b - 0.001));
  }
  function finish(g, cancel = false) {
    cancelAnimationFrame(g.scrollFrame);
    delete tracks.dataset.clipDrag;
    if (g.mode === 'box') {
      g.rect.remove();
      if (cancel) picked = g.previous;
      else if (!g.moved) {
        if (!g.append) picked.clear();
        if (Number.isInteger(g.j)) add(picked, g.i, g.j);
        else seek(snap(g.x));
      }
      render();
      return;
    }
    if (cancel) {
      p = g.before.project;
      seek(g.before.t);
    } else if (g.delta) {
      recordHistory(g.before);
    }
    if (g.implicit && !cancel) {
      const c = listFor(g.i)[g.j];
      if (!g.moved) return chooseAndSeek(g, c);
      if (g.delta) {
        choose(g.i, c);
        Group.setRange({ a: c.a, b: Math.min(p.duration, c.b) });
        paint(true);
        return;
      }
    }
    refresh(true);
  }
  function chooseAndSeek(g, c) {
    choose(g.i, c, true);
    seek(clamp(snap(g.x), c.a, c.b - 0.001));
  }
  function split() {
    const time = round(t);
    const n = splitCount(time);
    if (!n) return note('请把播放头移到已选片段内。');
    pause();
    remember();
    for (const [i, indices] of picked) {
      if (locked(i)) continue;
      const list = listFor(i);
      const j = list.findIndex((c, k) => indices.has(k) && c.a < time && time < c.b);
      if (j < 0) continue;
      const clip = list[j];
      list.splice(j + 1, 0, { ...Model.copyClip(clip), a: time });
      clip.b = time;
      // Keep both halves and any untouched clips selected.
      const next = new Set([...indices].map((k) => k > j ? k + 1 : k));
      next.add(j + 1);
      picked.set(i, next);
    }
    refresh(true);
    note('已在播放头处分割 ' + n + ' 段，可一起撤销。');
  }
  function remove() {
    if (!size()) return;
    pause();
    remember();
    const n = size();
    for (const [i, indices] of picked) {
      if (locked(i)) continue;
      const list = listFor(i);
      for (const j of [...indices].sort((a, b) => b - a)) list.splice(j, 1);
    }
    picked.clear();
    refresh(true);
    note('已删除 ' + n + ' 个片段，可一起撤销。');
  }
  function init() {
    $('chooseClips').onclick = () => {
      if (drag || working || focusItem) return;
      if (enabled) return leave();
      pause();
      const range = Group.hasRange() && Group.current();
      if (range) {
        for (const i of new Set([row, ...Group.ids()])) {
          if (locked(i)) continue;
          const { first, length } = Intervals.lyricRange(listFor(i), range.a, range.b);
          for (let j = first; j < first + length; j++) add(picked, i, j);
        }
      } else if (single && single.clip === listFor(single.i)?.[single.j]) add(picked, single.i, single.j);
      enter();
      single = null;
      refresh();
    };
    $('leaveClips').onclick = leave;
    $('clipSplit').onclick = split;
    $('clipShorter').onclick = (e) => step(e, -1);
    $('clipLonger').onclick = (e) => step(e, 1);
    $('clipDelete').onclick = remove;
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.isComposing || working || focusItem || hasDialog()) return;
      if (drag?.type === 'clips') {
        const id = drag.id;
        tracks.onpointercancel();
        if (tracks.hasPointerCapture(id)) tracks.releasePointerCapture(id);
      } else if (enabled && !drag && !e.target.closest?.('input, textarea, select, option')) leave();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }
  return {
    enabled: () => enabled, snapshot: snapshotState, restore, reset, exclude, leave, init, render, updateSplit,
    begin, move, finish, split, remove, anchor: (i, j, clip) => { single = { i, j, clip }; },
  };
})();
