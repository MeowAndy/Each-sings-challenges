'use strict';

// Multi-selection is UI state. The project still stores ordinary independent
// clips, so a group operation is one undo step, including all affected lanes.
const Group = (() => {
  let rows = new Set(),
    range = null,
    anchor = null;
  const singers = () => allRows().filter((i) => !isLyricRow(i));
  const targets = () => (rows.size ? [...rows] : isLyricRow(row) || locked(row) ? [] : [row]);
  function exclude(i) {
    rows.delete(i);
    if (anchor === i) anchor = null;
    if (row === i) range = null;
  }
  function current() {
    const c = range || selected();
    if (!c || c.a >= p.duration) return null;
    return { a: c.a, b: Math.min(p.duration, c.b) };
  }
  const label = (c) => Workspace.timeCode(c.a) + ' – ' + Workspace.timeCode(c.b);
  function reset() {
    rows.clear();
    range = null;
    anchor = null;
  }
  function snapshot() {
    return { rows: [...rows], range: range && { ...range }, anchor };
  }
  function restore(state) {
    rows = new Set(state.rows);
    range = state.range;
    anchor = state.anchor;
  }
  function focus(i) {
    range = null;
    if (!isLyricRow(i) && !rows.has(i)) rows.clear();
  }
  function put(i, clips) {
    if (locked(i)) return;
    if (isHarmony(i)) p.people[owner(i)].harmony.clips = clips;
    else if (isLyricRow(i) && i !== count()) p.extraLyrics[i - count() - 1].clips = clips;
    else p.rows[i] = clips;
  }
  // Use the same interval calculation for the highlight, count and Delete.
  // A lyric selection can still supply timing to the separate singer buttons.
  function selectedLyrics() {
    return range && isLyricRow(row) ? Intervals.lyricRange(listFor(row), range.a, range.b) : null;
  }
  let highlighted = null;
  function markLyrics(span, id) {
    const lane = id === undefined ? null : $('lane' + id);
    if (highlighted && highlighted.lane !== lane) {
      highlighted.lane.classList.remove('lyricBatch');
      for (const node of highlighted.lane.querySelectorAll('.lyricPicked')) node.classList.remove('lyricPicked');
      highlighted = null;
    }
    if (!lane) return;
    const cues = span && Intervals.lyricRange(listFor(id), span.a, span.b);
    lane.classList.toggle('lyricBatch', cues?.length > 1);
    // The track is rebuilt after edits. During a drag only update changed edges.
    const nodes = lane.children;
    const old = highlighted?.head === nodes[0] ? highlighted : null;
    const first = cues?.first ?? 0;
    const end = first + (cues?.length ?? 0);
    function mark(a, b, on) {
      for (let i = a; i < b; i++) nodes[i]?.classList.toggle('lyricPicked', on);
    }
    if (old) {
      mark(old.first, Math.min(first, old.end), false);
      mark(Math.max(end, old.first), old.end, false);
    }
    if (cues?.length) {
      mark(first, Math.min(end, old?.first ?? end), true);
      if (old) mark(Math.max(first, old.end), end, true);
    }
    highlighted = cues?.length ? { head: nodes[0], first, end, lane } : null;
  }
  function overlays(ids, span, preview = false) {
    $$('.timeBox').forEach((node) => node.remove());
    markLyrics(span, ids.find(isLyricRow));
    if (!span) return;
    for (const i of ids) {
      const box = el('div', 'timeBox' + (preview ? ' previewOn' : ''));
      positionClip(box, span);
      $('lane' + i)?.append(box);
    }
  }
  // The picked indices are stable during a rigid move. Keep the selection
  // and its overlays in place instead of rebuilding all checked singer rows.
  function previewLyrics(span, delta, hint) {
    range = span;
    for (const box of $$('.timeBox')) positionClip(box, span);
    Workspace.setSpan(span.a, span.b);
    $('rangeTime').textContent = label(span);
    const shift = delta ? (delta < 0 ? '左移 ' : '右移 ') + Math.abs(delta) + ' 秒' : '原位置';
    $('slot').textContent = shift;
    $('targetNames').title = $('targetNames').textContent = [shift, hint, 'Esc 取消'].filter(Boolean).join(' · ');
  }
  function render() {
    if (range && range.a >= p.duration) range = null;
    const ids = targets(),
      c = current(),
      cues = selectedLyrics();
    const available = singers().some((i) => !locked(i));
    $('chooseGroup').disabled = !available;
    $('groupCount').textContent = rows.size ? '已选 ' + rows.size + ' 轨' : '多人编辑';
    $('chooseGroup').classList.toggle('picking', !!rows.size);
    $('clear').textContent = rows.size ? '清空所选轨道' : singers().some(locked) ? '清空未锁定轨' : '清空全部亮起';
    $('clear').disabled = !available || ClipSelection.enabled();
    $('clear').title = rows.size ? '清空勾选轨道的整首歌亮起时间' : '清空所有歌手和和声的亮起时间，保留歌词';
    $('rangeBar').hidden = !range && !rows.size;
    $('rangeBar').classList.toggle('lyricRange', !!cues);
    $('groupTitle').dataset.icon = cues ? 'subtitles' : 'users-group';
    document.body.classList.toggle('groupMode', !$('rangeBar').hidden);
    $('groupTitle').textContent = cues
      ? '已选 ' + cues.length + ' 句歌词'
      : rows.size ? '合唱 · ' + rows.size + ' 轨' : '时间选区';
    $('rangeTime').textContent = c ? label(c) : '左键拖出亮起段，右键拖出选区';
    $('targetNames').title = $('targetNames').textContent = ids.length
      ? ids.map(display).join('、')
      : cues?.length > 1 ? '左键拖动整组 · 按住 Alt 保留邻句时间'
      : cues ? '删除整句，其他歌词不移位' : '点击“多人编辑”选择歌手';
    $('useLyric').hidden = !!cues;
    $('words').placeholder = cues?.length
      ? '已选 ' + cues.length + ' 句歌词，' + (cues.length > 1 ? '左键拖动可整体移动，' : '') + '双击单句可改字'
      : '在金色歌词轨拖出一个区间';
    $('dropLyrics').hidden = !cues;
    $('dropLyrics').title = Shortcuts.label('drop') || '删除高亮的整句歌词';
    $('dropLyrics').disabled = !cues?.length;
    $('dimGroup').hidden = !!cues && !ids.length;
    $('dimGroup').disabled = !c || !ids.length;
    $('lightGroup').disabled = !c || !available;
    $('lightGroup').textContent = ids.length ? '同步亮起' : '选择歌手并亮起';
    for (const i of singers()) {
      const h = $('head' + i);
      if (!h) continue;
      const box = h.querySelector('.batchCheck');
      box.checked = rows.has(i);
      box.setAttribute('aria-label', '一起编辑 ' + display(i));
      h.classList.toggle('inGroup', rows.has(i));
      if (!isHarmony(i)) $('members').children[i].classList.toggle('inGroup', rows.has(i));
      $('lane' + i).classList.toggle('inGroup', rows.has(i));
    }
    Timing.status();
    if (range) {
      $('kind').textContent = cues ? '歌词选区' : '时间选区';
      if (!Timing.editing()) Workspace.setSpan(c.a, c.b);
      $('drop').textContent = cues ? '删除所选' : '熄灭选段';
      $('drop').disabled = cues ? !cues.length : !ids.length;
      if (cues) {
        $('chooseName').textContent = '已选 ' + cues.length + ' 句';
        $('slot').textContent = '共 ' + listFor(row).length + ' 句';
      }
    } else {
      $('drop').textContent = grouped(row) ? '一起熄灭' : '删除这段';
    }
    const multi = rows.size > 1 && !isLyricRow(row);
    $('drop').dataset.icon = !cues && (range || grouped(row)) ? 'bulb-off' : 'trash';
    if (multi) {
      $('who').hidden = false;
      $('chosenText').hidden = true;
      const images = ids.slice(0, 3).map((i) => $('head' + i).querySelector('img'));
      if ($('who').getAttribute('src') !== images[0].getAttribute('src')) $('who').src = images[0].src;
      $('extraFaces').hidden = false;
      $('extraFaces').replaceChildren(...images.slice(1).map((img) => img.cloneNode()));
      $('chooseName').textContent = rows.size + ' 人合唱';
      $('slot').textContent = '已选 ' + rows.size + ' 轨';
    }
    overlays(isLyricRow(row) ? [row, ...ids] : ids, range);
    TrackLocks.render();
    ClipSelection.render();
  }
  function toggle(i, extend = false, includeCurrent = false) {
    if (isLyricRow(i) || locked(i)) return;
    ClipSelection.reset();
    const order = singers().filter((i) => !locked(i)),
      base = anchor ?? row;
    if (includeCurrent && !rows.size && !isLyricRow(row) && !locked(row) && i !== row) rows.add(row);
    if (extend && order.includes(base)) {
      const a = order.indexOf(base),
        b = order.indexOf(i);
      for (const id of order.slice(Math.min(a, b), Math.max(a, b) + 1)) rows.add(id);
    } else if (rows.has(i)) rows.delete(i);
    else rows.add(i);
    anchor = i;
    marker = null;
    if (!range && rows.size && !rows.has(row) && !isLyricRow(row)) {
      selectRow(rows.has(i) ? i : [...rows][0]);
    } else {
      sync();
      drawRows();
      paint(true);
    }
  }
  function decorate(head, i) {
    const check = el('input', 'batchCheck');
    check.type = 'checkbox';
    check.title = '勾选一起编辑，Shift 连选';
    check.onclick = (e) => {
      e.stopPropagation();
      check.blur();
      toggle(i, e.shiftKey);
    };
    head.prepend(check);
  }
  function headClick(e, i) {
    if (!isLyricRow(i) && (e.ctrlKey || e.shiftKey)) toggle(i, e.shiftKey, true);
    else selectRow(i);
  }
  function changed(span, mode, ids = targets(), seekStart = true, from = null) {
    ids = ids.filter((i) => !locked(i) && !isLyricRow(i));
    if (!ids.length) return open();
    if (!span || span.b <= span.a) return;
    const { a, b } = span;
    const updates = ids.map((i) => {
      const list = listFor(i);
      const next = from ? Intervals.move(list, from.a, from.b, a, b) : Intervals.edit(list, a, b, mode);
      return { i, list, next };
    });
    if (!updates.some(({ list, next }) => JSON.stringify(list) !== JSON.stringify(next))) {
      note(mode === 'off' ? '选区内没有独立亮起段' : '选中轨道已亮起');
      return;
    }
    if (seekStart) pause();
    remember();
    for (const { i, next } of updates) put(i, next);
    marker = null;
    const target = ids.includes(row) ? row : ids[0];
    if (seekStart) seek(a);
    choose(target, active(target, a));
    range = { a, b };
    render();
    if (seekStart) {
      revealRow(target);
      followPlayhead();
    }
  }
  function selectSpan(i, c, ids) {
    const oldRows = new Set(rows);
    choose(i, null);
    rows = ids ? new Set(ids) : oldRows;
    range = c;
    render();
    paint(true);
  }
  function beginRight(e, i, c, x) {
    const saved = snapshot();
    const a = snap(x);
    const chosen = c ? { a: c.a, b: Math.min(c.b, p.duration) } : null;
    const prev = { row, idx, person, selectedLayer, t };
    // Keep the timeline in place until pointer-up, even when a previous
    // selection is showing its toolbar and the next drag crosses lanes.
    drag = { id: e.pointerId, type: 'range', x: a, left: e.clientX, startRow: i, chosen, saved, prev };
    seek(a);
  }
  function rightMove(g, e, x) {
    if (!g.moved && Math.abs(e.clientX - g.left) < 2) return;
    const end = snap(x);
    if (Math.abs(end - g.x) < 0.0009) return;
    g.moved = true;
    g.chosen = { a: Math.min(g.x, end), b: Math.max(g.x, end) };
    const lane = document.elementFromPoint(e.clientX, e.clientY)?.closest('.lane');
    const last = lane ? Number(lane.dataset.row) : g.startRow;
    g.ids = null;
    if (last !== g.startRow && !isLyricRow(last) && !isLyricRow(g.startRow)) {
      const seq = singers(),
        m = seq.indexOf(g.startRow),
        n = seq.indexOf(last);
      g.ids = seq.slice(Math.min(m, n), Math.max(m, n) + 1).filter((id) => !locked(id));
    }
    const ids = rows.has(g.startRow) || isLyricRow(g.startRow) ? [...rows] : [];
    if (!ids.length || isLyricRow(g.startRow)) ids.push(g.startRow);
    overlays(g.ids || ids, g.chosen);
    Workspace.setSpan(g.chosen.a, g.chosen.b);
    seek(end);
  }
  function endRight(g) {
    if (g.chosen) {
      const keep = isLyricRow(g.startRow) || rows.has(g.startRow);
      selectSpan(g.startRow, g.chosen, g.ids || (keep ? null : []));
      if (g.moved) seek(g.chosen.a);
    } else {
      choose(g.startRow, null);
      note('按住右键横向拖动，选择时间范围。');
    }
  }
  function grouped(i) {
    return rows.size > 1 && rows.has(i);
  }
  function splitTargets(v) {
    if (locked(row)) return [];
    if (range && (v <= range.a || v >= range.b)) return [];
    if (range || grouped(row))
      return targets().filter((i) => {
        const c = active(i, v);
        return c && v > c.a;
      });
    const c = selected();
    return c && v > c.a && v < c.b ? [row] : [];
  }
  async function clearTracks() {
    const ids = (rows.size ? [...rows] : singers()).filter((i) => !locked(i));
    if (!ids.some((i) => listFor(i).length)) return note('这些轨道还没有亮起区间。');
    if (
      (range || rows.size || singers().some(locked)) &&
      !(await Prompts.confirm({
        icon: 'bulb-off', danger: true, title: '清空整首歌的亮起区间？',
        message: '将清空' + (rows.size ? '所选 ' + ids.length + ' 条轨道' : '所有未锁定的人声轨') + '的亮起区间，锁定轨和歌词会保留。',
        hint: '如果只想修改选中的时间，请取消后点“熄灭选段”。', ok: '清空亮起',
      }))
    )
      return;
    pause();
    remember();
    marker = null;
    for (const i of ids) listFor(i).length = 0;
    choose(ids.includes(row) ? row : ids[0], null);
    note('已清空亮起区间，歌词保留。可撤销。');
  }
  function preview(g, a, b) {
    g.moved = true;
    g.span = { a: round(a), b: round(b) };
    overlays(targets(), g.span, true);
    Workspace.setSpan(g.span.a, g.span.b);
    $('rangeTime').textContent = label(g.span);
  }
  function finish(g) {
    if (!g.span) return;
    const previous = g.type === 'new' ? null : { a: g.a, b: g.b };
    changed(g.span, 'on', targets(), true, previous);
    drawRows();
    sync();
    paint(true);
  }
  function setRange(span) {
    range = span;
    render();
  }
  function draft(span) {
    overlays(isLyricRow(row) ? [row] : targets(), span, true);
  }
  function retime(project, from, span) {
    const ids = targets();
    for (const i of ids) {
      const original = listFor(i, project);
      put(i, Intervals.move(original, from.a, from.b, span.a, span.b));
    }
    idx = listFor(row).indexOf(active(row, span.a));
    drawRows(false, ids);
  }
  function drop() {
    if (!range && !grouped(row)) return false;
    if (current() && targets().length) changed(current(), 'off');
    return true;
  }
  function leave() {
    if (range) idx = -1;
    reset();
    marker = null;
    sync();
    drawRows();
    paint(true);
  }
  function open() {
    if (ClipSelection.enabled()) ClipSelection.leave();
    const c = current(),
      list = $('groupList'),
      group = $('groupDlg');
    $('groupFilter').value = '';
    const hint = $('groupHint');
    if (c) {
      const time = el('b');
      time.textContent = label(c);
      hint.dataset.icon = 'clock';
      hint.replaceChildren(time, '已亮起的重叠区间会自动合并');
    } else {
      delete hint.dataset.icon;
      hint.textContent = '勾选歌手后，在任意勾选轨道上画一次，即可同时亮起。';
    }
    list.replaceChildren();
    for (const i of singers()) {
      const item = el('label'),
        box = el('input'),
        img = el('img'),
        title = el('span'),
        detail = el('small');
      const h = isHarmony(i),
        u = p.people[owner(i)];
      box.type = 'checkbox';
      box.value = i;
      box.disabled = locked(i);
      box.checked = !box.disabled && (rows.size ? rows.has(i) : row === i);
      img.src = h ? u.harmony.art : u.art;
      img.alt = '';
      title.textContent = display(i);
      detail.textContent = locked(i) ? '已锁定' : h ? '和声 · ' + display(owner(i)) : '主唱 ' + slot(i);
      title.append(detail);
      item.classList.toggle('harmonyRow', h);
      item.append(box, img, title);
      list.append(item);
    }
    const checks = $$('#groupList input');
    const read = () => checks.filter((x) => !x.disabled && x.checked).map((x) => +x.value);
    function update() {
      const n = read().length;
      $('picked').textContent = '已选 ' + n + ' 条轨道';
      $('applyGroup').disabled = !n || !c;
      $('confirmGroup').textContent = n ? '仅选择' : '退出多选';
    }
    list.onchange = update;
    $('groupFilter').oninput = (e) => {
      for (const item of list.children)
        item.hidden = !item.textContent.toLowerCase().includes(e.target.value.trim().toLowerCase());
    };
    $('pickAll').onclick = () => {
      for (const x of checks) x.checked = !x.disabled && !isHarmony(+x.value);
      update();
    };
    $('pickNone').onclick = () => {
      for (const x of checks) x.checked = false;
      update();
    };
    function done(apply) {
      group.close();
      const ids = read();
      if (!ids.length) return leave();
      rows = new Set(ids);
      marker = null;
      anchor = ids.at(-1);
      if (apply) {
        changed(c, 'on', ids);
        render();
        paint(true);
      } else if (range) {
        sync();
        drawRows();
        paint(true);
      } else selectRow(rows.has(row) ? row : ids[0]);
    }
    $('confirmGroup').onclick = () => done(false);
    $('applyGroup').onclick = () => done(true);
    update();
    group.showModal();
  }
  function init() {
    $('chooseGroup').onclick = open;
    $('lightGroup').onclick = () => changed(current(), 'on');
    $('dimGroup').onclick = () => changed(current(), 'off');
    $('leaveGroup').onclick = leave;
    $('useLyric').onclick = () => {
      const c = active(lyricRow()) || allRows().filter(isLyricRow).map((i) => active(i)).find(Boolean);
      if (!c) return note('播放头处没有歌词。也可以直接右键单击金色歌词段。');
      selectSpan(row, { a: c.a, b: Math.min(c.b, p.duration) });
    };
    document.addEventListener(
      'keydown',
      (e) => {
        if (
          e.key === 'Escape' &&
          !e.target.closest?.('input, textarea, select, option') &&
          !drag &&
          !working &&
          !focusItem &&
          !hasDialog() &&
          (rows.size || range) &&
          !e.isComposing
        ) {
          e.preventDefault();
          leave();
        }
      },
      true
    );
  }
  return {
    reset,
    exclude,
    snapshot,
    restore,
    focus,
    init,
    render,
    decorate,
    headClick,
    beginRight,
    rightMove,
    endRight,
    grouped,
    clearTracks,
    splitTargets,
    selectedLyrics,
    previewLyrics,
    preview,
    finish,
    put,
    setRange,
    draft,
    retime,
    drop,
    changed,
    hasRange: () => !!range,
    ids: targets,
    current,
  };
})();
