'use strict';

// Heights belong to the workstation. Keep them out of projects, media and undo.
// Singer settings follow a numbered slot, even when the harmony lane is hidden.
const TrackHeights = (() => {
  const key = 'each-sings.track-heights.v1';
  const get = (id) => document.getElementById(id);
  const rail = get('rail'), scroll = get('scroll'), bar = get('resize');
  const label = document.createElement('span');
  label.id = 'heightReadout';
  label.hidden = true;
  document.body.append(label);
  const pinned = {
    ruler: ['--ruler', 28, 64],
    cover: ['--custom-cover', 22, 90],
    wave: ['--wave', 22, 200],
    lyrics: ['--lyric-height', 20, 150],
  };
  const sizes = new Map();
  let prefs = {}, gesture = null;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    for (const [id, value] of Object.entries(saved || {})) {
      if (id === 'manual' && value === true) prefs.manual = true;
      else if (/^(panel|base|wave|ruler|lyrics|cover|[shl]\d{1,3})$/.test(id) && Number.isInteger(value) && value > 0)
        prefs[id] = value;
    }
  } catch {
    // The default responsive layout also works without local storage.
  }
  function save() {
    try {
      if (Object.keys(prefs).length) localStorage.setItem(key, JSON.stringify(prefs));
      else localStorage.removeItem(key);
    } catch {
      note('本次调整仍有效，当前无法保存轨道高度。');
    }
  }
  function setSize(id, value) {
    const { head, lane } = sizes.get(id);
    const [property, min, max] = pinned[id] || ['--lane', 20, 150];
    const css = value == null ? '' : Model.clamp(value, min, max) + 'px';
    if (pinned[id]) rail.style.setProperty(property, css);
    else {
      head.style.setProperty(property, css);
      lane.style.setProperty(property, css);
    }
  }
  function panel(value) {
    // Hold the top of the timeline still while resizing a row in this
    // bottom-docked panel. Otherwise its lower edge would move away from the mouse.
    rail.style.setProperty('--lane', prefs.base ? Model.clamp(prefs.base, 2000, 7000) / 100 + 'px' : '');
    rail.style.height = value ? Model.clamp(value, 160, 3000) + 'px' : '';
    rail.style.maxHeight = value ? 'none' : '';
  }
  function fitPinned() {
    if (!sizes.size) return;
    const visible = Object.keys(pinned).filter((id) => !sizes.get(id).head.hidden);
    for (const id of visible) setSize(id, prefs[id]);
    const heights = visible.map((id) => sizes.get(id).head.offsetHeight);
    let excess = heights.reduce((a, b) => a + b, 0) + 40 - scroll.clientHeight;
    // Shrink oversized pinned rows on a small screen, keeping the preferred
    // values for when there is room again. Always leave space to reach singers.
    for (const id of ['wave', 'lyrics', 'cover', 'ruler']) {
      if (excess <= 0) break;
      const i = visible.indexOf(id);
      if (i < 0) continue;
      const trim = Math.min(excess, heights[i] - pinned[id][1]);
      if (trim > 0) setSize(id, heights[i] - trim);
      excess -= Math.max(0, trim);
    }
    get('heads').scrollTop = scroll.scrollTop;
  }
  function layout() {
    panel(prefs.panel);
    for (const id of sizes.keys()) if (!pinned[id]) setSize(id, prefs[id]);
    fitPinned();
  }
  function limit(id) {
    if (id === 'panel') {
      const used = get('timeline').offsetHeight - rail.offsetHeight;
      return [160, Math.max(160, parseFloat(getComputedStyle(get('timeline')).maxHeight) - used)];
    }
    if (!pinned[id]) return [20, 150];
    const [, min, max] = pinned[id];
    let available = scroll.clientHeight - 40;
    for (const name of Object.keys(pinned))
      if (name !== id) available -= sizes.get(name).head.offsetHeight;
    return [min, Math.max(min, Math.min(available, max))];
  }
  // The original panel handle scales the rows that still follow the default.
  // Explicit heights stay fixed when making more space for the full timeline.
  function autoRows() {
    const count = Number(getComputedStyle(rail).getPropertyValue('--rows'));
    const rows = [...sizes].filter(([id]) => id === 'lyrics' || !pinned[id])
      .slice(0, count).filter(([id]) => !prefs[id]);
    if (!rows.length) return null;
    return { count: rows.length, height: rows[0][1].lane.getBoundingClientRect().height };
  }
  const voice = (id) => /^[sh]\d+$/.test(id);
  function apply(id, value, together) {
    if (!prefs.panel) prefs.panel = rail.offsetHeight;
    panel(prefs.panel);
    if (id === 'panel') {
      const auto = gesture.auto;
      if (auto) {
        const h = auto.height + (value - gesture.start) / auto.count;
        prefs.base = Math.round(Model.clamp(h, 20, 70) * 100);
      }
      prefs.manual = true;
      prefs.panel = value;
      panel(value);
      fitPinned();
    } else {
      for (const name of sizes.keys()) {
        if (name !== id && !(together && voice(name))) continue;
        prefs[name] = value;
        setSize(name, value);
      }
    }
    get('heads').scrollTop = scroll.scrollTop;
  }
  function reset(id, together) {
    if (id === 'panel') prefs = {};
    else {
      delete prefs[id];
      if (together) for (const name of sizes.keys()) if (voice(name)) delete prefs[name];
      if (Object.keys(prefs).length === 1 && prefs.panel && !prefs.manual) prefs = {};
    }
    layout();
    save();
  }
  function move(event) {
    const g = gesture;
    if (!g || g.pointer !== event.pointerId) return;
    const dy = Math.round(event.clientY - g.y);
    if (!g.moved && Math.abs(dy) < 2) return;
    g.moved = true;
    const value = Math.round(Model.clamp(g.start + (g.panel ? -dy : dy), ...g.limits));
    if (value !== g.value) {
      g.value = value;
      apply(g.id, value, g.together);
    }
    label.hidden = false;
    label.textContent = (g.together ? '全部人声 ' : '') + value + ' px';
    label.style.top = Model.clamp(event.clientY - 33, 4, innerHeight - 30) + 'px';
    label.style.left = Model.clamp(event.clientX + 12, 4, innerWidth - 118) + 'px';
  }
  function end(cancel) {
    const g = gesture;
    if (!g) return;
    gesture = null;
    if (g.grip.hasPointerCapture(g.pointer)) g.grip.releasePointerCapture(g.pointer);
    g.grip.classList.remove('sizing');
    g.lane?.classList.remove('sizing');
    document.body.classList.remove('sizingTracks');
    label.hidden = true;
    if (!g.moved) return;
    if (cancel || g.value === g.start) {
      prefs = g.before;
      layout();
      scroll.scrollTop = g.scrollTop;
    } else save();
  }
  function bind(grip, id, head, lane) {
    const groupable = voice(id);
    if (id !== 'panel') sizes.set(id, { head, lane });
    if (grip.dataset.sizeKey === id) return;
    grip.dataset.sizeKey = id;
    const together = (e) => groupable && e.shiftKey;
    grip.onpointerdown = (e) => {
      if (e.button !== 0 || gesture || drag || focusItem || working || !ready) return;
      e.preventDefault();
      e.stopPropagation();
      document.activeElement?.blur();
      grip.setPointerCapture(e.pointerId);
      gesture = {
        id, grip, lane, pointer: e.pointerId, y: e.clientY, start: head.offsetHeight,
        panel: id === 'panel', limits: limit(id), together: together(e),
        auto: id === 'panel' ? autoRows() : null,
        before: { ...prefs }, scrollTop: scroll.scrollTop,
      };
      grip.classList.add('sizing');
      lane?.classList.add('sizing');
      document.body.classList.add('sizingTracks');
    };
    grip.onpointermove = move;
    grip.onpointerup = (e) => {
      if (gesture?.pointer !== e.pointerId) return;
      move(e);
      end(false);
    };
    grip.onpointercancel = grip.onlostpointercapture = (e) => {
      if (gesture?.pointer === e.pointerId) end(true);
    };
    grip.onclick = (e) => e.stopPropagation();
    grip.ondblclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!gesture && !working && !drag && !focusItem) reset(id, together(e));
    };
    if (id === 'panel') return;
    grip.title = '上下拖动或按住 Alt 滚轮调节高度，双击恢复默认' + (groupable ? '。按住 Shift 同时调整所有人声轨道' : '');
    grip.onpointerenter = () => lane.classList.add('heightHover');
    grip.onpointerleave = () => lane.classList.remove('heightHover');
  }
  function rowGrip(id, head, lane) {
    const grip = head.querySelector('.rowGrip') || document.createElement('span');
    grip.className = 'rowGrip';
    if (!grip.parentElement) head.append(grip);
    bind(grip, id, head, lane);
  }
  function rebuild(order) {
    sizes.clear();
    rowGrip('ruler', get('unit'), get('scale'));
    rowGrip('cover', get('coverTrackHead'), get('coverTrack'));
    rowGrip('wave', document.querySelector('.audioHead'), get('wave'));
    for (const i of order) {
      const key = isLyricRow(i) ? (i === count() ? 'lyrics' : 'l' + (i - count())) : (isHarmony(i) ? 'h' : 's') + owner(i);
      rowGrip(key, get('head' + i), get('lane' + i));
    }
    layout();
  }
  function wheel(e) {
    if (!e.altKey || e.ctrlKey || e.metaKey) return false;
    if (gesture || drag || focusItem || working || !ready) return true;
    const head = e.target.closest('#heads > *');
    const id = head?.querySelector('.rowGrip')?.dataset.sizeKey;
    const delta = e.deltaY || e.deltaX;
    if (!id || !delta) return false;
    const value = Model.clamp(head.offsetHeight - Math.sign(delta) * 4, ...limit(id));
    if (value !== head.offsetHeight) {
      apply(id, value, e.shiftKey && voice(id));
      save();
    }
    return true;
  }
  bind(bar, 'panel', rail);
  const observer = new ResizeObserver(fitPinned);
  observer.observe(scroll);
  observer.observe(get('coverTrack'));
  window.addEventListener('blur', () => end(true));
  window.addEventListener('keydown', (e) => {
    if (!gesture || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    end(true);
  }, true);
  return { rebuild, wheel, busy: () => !!gesture };
})();
