'use strict';

// Both edge fields form one edit. The model and timeline update on each valid
// input, but history gets one snapshot only when the user leaves the pair.
const Timing = (() => {
  let session = null;
  const editing = () => !!session;
  const changed = () => !!session?.modified;
  const read = (id) => Model.round(Workspace.parseTime($(id).value));
  const fields = () => ({ a: read('a'), b: read('b') });

  function status() {
    const draft = !Group.hasRange() && !selected();
    $('drop').hidden = draft;
    $('addInterval').hidden = !draft;
    $('addInterval').disabled = !!session?.error;
    const state = $('timeStatus');
    state.dataset.state = session?.error ? 'error' : draft ? 'draft' : 'live';
    state.textContent = session?.error || (draft ? '待添加' : Group.hasRange() ? '实时选区' : '实时生效');
  }
  function begin() {
    if (session || locked(row) || ClipSelection.enabled()) return;
    const mode = Group.hasRange() ? 'range' : !selected() ? 'draft' :
      isLyricRow(row) ? 'lyric' : Group.grouped(row) ? 'group' : 'singer';
    session = {
      mode, original: fields(), measure: $('measure').textContent, idx, t, dirty,
      scroll: $('scroll').scrollLeft, top: $('scroll').scrollTop,
      modified: false, previewed: false,
    };
  }
  function validate({ a, b }, mode) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return '时间格式有误';
    if (a < 0 || b > p.duration || a >= p.duration) return '超出总时长';
    if (a >= b) return '结束须更晚';
    if (mode === 'lyric' && !lyricTimes(a, b)) return '需保留邻句';
    if (mode === 'singer' || (mode === 'draft' && !Group.grouped(row))) {
      if (listFor(row).some((v, j) => j !== idx && a < v.b && b > v.a)) return '区间重叠';
    }
    return '';
  }
  function lyricTimes(a, b) {
    return Intervals.retimeLyric(listFor(row, session.before?.project), session.idx, a, b, p.duration);
  }
  // A wheel notch stops at the nearest available boundary. Typed pairs may
  // still jump across an intervening clip into another free interval.
  function limits(id, min, max) {
    if (session?.mode === 'singer') {
      const list = listFor(row);
      if (id === 'a' && idx > 0) min = Math.max(min, list[idx - 1].b);
      if (id === 'b' && list[idx + 1]) max = Math.min(max, list[idx + 1].a);
    } else if (session?.mode === 'lyric') {
      const list = listFor(row, session.before?.project);
      if (id === 'a' && idx > 0) min = Math.max(min, list[idx - 1].a + 0.001);
      if (id === 'b' && list[idx + 1]) max = Math.min(max, list[idx + 1].b - 0.001);
    }
    return [min, max];
  }
  function updateLyric(times) {
    applyLyricTimes(times);
    const lane = $('lane' + row);
    for (let j = idx - 1; j <= idx + 1; j++) {
      const node = lane.children[j];
      if (node?.dataset.idx === String(j)) refreshClip(node, row, j);
    }
  }
  function write(s, span) {
    const { a, b } = span;
    if (s.mode === 'range') return Group.setRange({ a, b });
    if (s.mode === 'draft') return Group.draft(span);
    s.before ??= snapshot();
    if (s.mode === 'group') {
      Group.retime(s.before.project, s.original, span);
    } else if (s.mode === 'lyric') {
      // Always recompute from the original neighbors, so reversing a change
      // also restores a pre-existing gap or a previously trimmed line.
      updateLyric(lyricTimes(a, b));
    } else {
      const list = listFor(row), clip = selected();
      Object.assign(clip, { a, b });
      if (list[idx - 1]?.b > a || list[idx + 1]?.a < b) {
        sortRow();
        idx = list.indexOf(clip);
        drawRows(false, [row]);
      } else {
        const node = $('lane' + row).children[idx];
        if (node) refreshClip(node, row, idx);
        else drawRows(false, [row]);
      }
    }
    s.modified = s.original.a !== a || s.original.b !== b;
    modified(s.modified || s.dirty);
    historyButtons();
  }
  function rewind(s) {
    if (!s.previewed) return;
    if (s.mode === 'draft') Group.draft(null);
    else if (s.mode === 'range') Group.setRange({ ...s.original });
    else if (s.modified) {
      // Restoring from the immutable snapshot also handles clips partially
      // outside a project whose total duration was subsequently shortened.
      if (s.mode === 'lyric') {
        const list = listFor(row, s.before.project);
        updateLyric({ ...list[idx], prevEnd: list[idx - 1]?.b, nextStart: list[idx + 1]?.a });
      } else {
        const ids = s.mode === 'group' ? Group.ids() : [row];
        for (const i of ids) Group.put(i, listFor(i, s.before.project).map(Model.copyClip));
        idx = s.idx;
        drawRows(false, ids);
      }
      s.modified = false;
      modified(s.dirty);
      historyButtons();
    }
    activeKey = '';
    seek(s.t);
    $('scroll').scrollLeft = s.scroll;
    $('scroll').scrollTop = s.top;
    s.previewed = false;
  }
  function change(edge) {
    begin();
    if (!session) return;
    const s = session, span = fields();
    s.error = validate(span, s.mode);
    for (const id of ['a', 'b']) {
      const invalid = !Number.isFinite(span[id]) || (s.error && edge === id);
      if (invalid) $(id).setAttribute('aria-invalid', 'true');
      else $(id).removeAttribute('aria-invalid');
    }
    status();
    if (s.error) {
      rewind(s);
      $('measure').textContent = '—';
      return;
    }
    pause();
    write(s, span);
    if (!s.previewed) revealRow(row);
    s.previewed = true;
    $('measure').textContent = round(span.b - span.a) + ' 秒';
    $('rangeTime').textContent = Workspace.timeCode(span.a) + ' – ' + Workspace.timeCode(span.b);
    activeKey = '';
    // Intervals are half-open. Stay just inside the selected end on preview.
    seek(edge === 'b' ? span.b - 0.001 : span.a);
    followPlayhead();
  }
  function finish(cancel = false) {
    const s = session;
    if (!s) return;
    const discard = cancel || !!s.error;
    if (discard) rewind(s);
    else if (s.mode === 'draft') Group.draft(null);
    const pair = discard ? s.original : fields();
    session = null;
    for (const id of ['a', 'b']) $(id).removeAttribute('aria-invalid');
    Workspace.setSpan(pair.a, pair.b);
    if (discard || !s.previewed) $('measure').textContent = s.measure;
    if (!discard && s.modified) {
      recordHistory(s.before);
      // Moving several singers can merge a neighboring fragment. Preserve
      // the exact adjusted range for a subsequent sync or dim command.
      if (s.mode === 'group' && (selected()?.a !== pair.a || selected()?.b !== pair.b)) Group.setRange(pair);
    }
    status();
  }
  // Undo while correcting an invalid field or previewing a draft must not
  // remove the previous unrelated project edit.
  function cancelInputUndo() {
    if (!session || changed() || (!session.error && !session.previewed)) return false;
    finish(true);
    document.activeElement?.blur();
    return true;
  }
  function add() {
    if (Group.hasRange() || selected() || locked(row) || ClipSelection.enabled()) return;
    const span = fields(), error = validate(span, 'draft');
    if (error) return note(error + '，请检查起止时间。');
    finish();
    if (Group.grouped(row)) return Group.changed(span, 'on');
    pause();
    remember();
    const clip = isLyricRow(row) ? { ...span, text: '新歌词' } : span;
    listFor(row).push(clip);
    sortRow();
    chooseAt(row, clip);
  }
  return { begin, change, finish, limits, status, editing, changed, cancelInputUndo, add };
})();
