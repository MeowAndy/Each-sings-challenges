'use strict';
const $ = (id) => document.getElementById(id),
  $$ = (s) => Array.from(document.querySelectorAll(s)),
  el = (tag, cls) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    return node;
  };
const { clamp, round, fmt } = Model;
const count = () => p.people.length;
const slot = (i) => (count() === 8 ? (i < 4 ? '上' : '下') + ((i % 4) + 1) : String(i + 1).padStart(2, '0'));
// Row ids are local to a project snapshot. Person slots, lyric tracks and
// harmony slots have disjoint ranges, even after a roster edit or undo.
const lyricCount = (project = p) => 1 + project.extraLyrics.length;
const lyricRow = () => count() + lyricIndex;
const lyricStyle = (index = lyricIndex, project = p) => index ? project.extraLyrics[index - 1].style : project.lyric;
const isLyricRow = (i) => i >= count() && i < count() + lyricCount();
const isHarmony = (i) => i >= count() + lyricCount();
const owner = (i) => (isHarmony(i) ? i - count() - lyricCount() : i);
const harmonyRow = (i) => count() + lyricCount() + i;
function listFor(i, project = p) {
  const n = project.people.length;
  if (i <= n) return project.rows[i];
  if (i < n + lyricCount(project)) return project.extraLyrics[i - n - 1].clips;
  return project.people[i - n - lyricCount(project)]?.harmony?.clips;
}
const rowInfo = (i) => isLyricRow(i) ? lyricStyle(i - count()) : isHarmony(i) ? p.people[owner(i)]?.harmony : p.people[i];
const locked = (i) => !!rowInfo(i)?.locked;
function allRows() {
  const order = Array.from({ length: lyricCount() }, (_, i) => count() + i);
  for (let i = 0; i < count(); i++) {
    order.push(i);
    if (p.people[i].harmony) order.push(harmonyRow(i));
  }
  return order;
}
let p = Model.create(),
  t = 0,
  lyricIndex = 0,
  localType = false,
  row = 0,
  idx = -1,
  person = 0,
  media = null,
  bytes = null;
let playing = false,
  raf,
  base,
  usingAudio = false,
  drag = null,
  dirty = false,
  ready = false,
  working = false;
let past = [],
  future = [],
  focusItem = null,
  activeKey = '',
  tipTimer,
  editingNode = null,
  editingWheel = false,
  editAt = 0,
  selectedLayer = null,
  transitioning = false,
  marker = null;
const selected = () => listFor(row)?.[idx];
const active = (i, v = t) => listFor(i)?.find((c) => c.a <= v && v < c.b);
const display = (i) =>
  isLyricRow(i) ? rowInfo(i).trackName.trim() || '歌词 ' + (i - count() + 1) :
  isHarmony(i) ? rowInfo(i).name || '和声' : p.people[i]?.name || slot(i);
const hasDialog = () => !!document.querySelector('dialog[open]');
function note(s) {
  clearTimeout(tipTimer);
  $('toast').textContent = s;
  $('toast').hidden = false;
  tipTimer = setTimeout(() => ($('toast').hidden = true), 3300);
}
function fail(e) {
  console.error(e);
  $('message').textContent = String(e?.message || e).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    ''
  );
  if (!$('error').open) $('error').showModal();
}
const guarded = new Set([
  'export',
  'load',
  'open',
  'save',
  'saveAs',
  'template',
  'new',
  'defaultArt',
  'original',
]);
$('busy').oncancel = (e) => e.preventDefault();
async function guard(fn) {
  if (working) return;
  working = true;
  // Never cover a decision with a progress dialog. Re-arm after a file,
  // font or replacement question if the operation is still running.
  let timer;
  function scheduleBusy() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!hasDialog()) $('busy').showModal();
    }, 220);
  }
  $('actionDlg').addEventListener('close', scheduleBusy);
  scheduleBusy();
  try {
    await ProjectFiles.wait();
    await fn();
  } finally {
    clearTimeout(timer);
    $('actionDlg').removeEventListener('close', scheduleBusy);
    $('busy').close();
    working = false;
  }
}
function action(id, fn) {
  $(id).onclick = async (e) => {
    try {
      if (guarded.has(id)) await guard(() => fn(e));
      else await fn(e);
    } catch (err) {
      fail(err);
    }
  };
}
function modified(value = true) {
  if (dirty !== value) {
    dirty = value;
    desktop.dirty(value);
  }
  ProjectFiles.changed(value);
  $('dirty').textContent = dirty ? '•' : '';
}
function snapshot(project = Model.copy(p)) {
  return {
    project,
    bytes,
    t,
    person,
    row,
    lyricIndex,
    localType,
    idx,
    selectedLayer,
    group: Group.snapshot(),
    clips: ClipSelection.snapshot(),
    panel: document.querySelector('[data-tab].active')?.dataset.tab || 'people',
  };
}
function remember(s = Model.copy(p)) {
  Timing.finish();
  recordHistory(snapshot(s));
}
function recordHistory(state) {
  editingNode = null;
  past.push(state);
  if (past.length > 60) past.shift();
  // Snapshots share audio bytes and retain at most three recordings in the undo stack.
  const recordings = new Set();
  for (let i = past.length - 1; i >= 0; i--) {
    if (past[i].bytes) recordings.add(past[i].bytes);
    if (recordings.size > 3) {
      past.splice(0, i + 1);
      break;
    }
  }
  future = [];
  modified();
  historyButtons();
}
function historyButtons() {
  $('undo').disabled = !past.length && !Timing.changed();
  $('redo').disabled = !future.length || Timing.changed();
}
async function undo(redo = false) {
  if (drag || focusItem || working) return;
  Timing.finish();
  const src = redo ? future : past,
    dest = redo ? past : future;
  if (!src.length) return;
  pause();
  editingNode = null;
  marker = null;
  await guard(async () => {
    const state = src.at(-1);
    await Stage.prepare(state.project);
    const changeAudio = bytes !== state.bytes;
    const sound = changeAudio
      ? state.bytes?.length
        ? await Soundtrack.load(state.bytes, state.project.audioName)
        : null
      : media;
    dest.push(snapshot());
    src.pop();
    if (changeAudio) {
      media?.dispose();
      media = sound;
      bytes = state.bytes;
    }
    p = state.project;
    Group.restore(state.group);
    ClipSelection.restore(state.clips);
    ({ person, row, idx, selectedLayer, lyricIndex, localType } = state);
    t = clamp(state.t, 0, p.duration);
    if (media) media.player.currentTime = Math.min(t, media.duration);
    if (!listFor(row)) row = person;
    if (!selected()) idx = -1;
    tab(state.panel);
    modified();
    refreshAll();
    revealRow(row);
  });
}
function tab(id) {
  if ($(id).hidden) document.querySelector('.right').scrollTop = 0;
  $$('[data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === id);
    b.setAttribute('aria-pressed', b.dataset.tab === id);
    $(b.dataset.tab).hidden = b.dataset.tab !== id;
  });
}
function choose(i, c, selectionOnly = false, oneLine = selectionOnly) {
  if (!listFor(i)) return;
  // Keyboard track navigation must leave the preview's deletion context too.
  if (document.activeElement === stage) stage.blur();
  editingNode = null;
  ClipSelection.reset();
  Group.focus(i);
  if (i !== row) marker = null;
  row = i;
  idx = listFor(i).indexOf(c);
  // A direct click targets that line, while selecting the track header or
  // panel edits the track default. Switching scope alone is not an edit.
  localType = isLyricRow(i) && !!c && !locked(i) && oneLine;
  selectedLayer = isLyricRow(i) ? 'lyric' : isHarmony(i) ? 'harmonies' : 'avatars';
  if (!isLyricRow(i)) {
    person = owner(i);
    tab('people');
  } else {
    lyricIndex = i - count();
    tab('lyrics');
  }
  sync();
  drawRows(selectionOnly);
  paint(true);
}
function selectRow(i) {
  if (!count() && !isLyricRow(i)) {
    tab('people');
    return;
  }
  choose(i, active(i) || listFor(i).find((c) => c.a < p.duration));
  revealRow(i);
}
function revealRow(i) {
  const sc = $('scroll'),
    lane = $('lane' + i);
  if (!lane || i === count()) return;
  const pinned =
    $('scale').offsetHeight +
    $('coverTrack').offsetHeight +
    $('wave').offsetHeight +
    $('lane' + count()).offsetHeight;
  if (lane.offsetTop < sc.scrollTop + pinned) sc.scrollTop = lane.offsetTop - pinned;
  else if (lane.offsetTop + lane.offsetHeight > sc.scrollTop + sc.clientHeight)
    sc.scrollTop = lane.offsetTop + lane.offsetHeight - sc.clientHeight;
  if (isLyricRow(i)) return;
  const item = $('members').children[owner(i)],
    box = $('members');
  if (item) {
    if (item.offsetTop < box.scrollTop) box.scrollTop = item.offsetTop;
    if (item.offsetTop + item.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = item.offsetTop + item.offsetHeight - box.clientHeight;
  }
}
function trackInput(node, fn) {
  const end = (event) => {
    if (editingNode === node && event.detail !== 'wheel') editingNode = null;
  };
  const text = node.matches('textarea,input[type=text],input:not([type])');
  node.addEventListener('input', (event) => {
    const now = performance.now();
    const wheel = event.detail === 'wheel';
    const timeout = wheel ? 500 : text ? 700 : Infinity;
    if (editingNode !== node || editingWheel !== wheel || now - editAt > timeout) {
      remember();
      editingNode = node;
      editingWheel = wheel;
    } else modified(); // The same undo step can span an in-flight auto-save.
    editAt = now;
    fn(node.value);
  });
  node.addEventListener('change', end);
  node.addEventListener('blur', end);
}
const bindings = [];
const fonts = [
  ...FontLibrary.list.map((f) => [f.name, f.family]),
  '微软雅黑',
  '楷体',
  '宋体',
  '黑体',
  '等线',
  '仿宋',
  '华文行楷',
  'Microsoft YaHei UI',
  'Arial',
  'Georgia',
  'Segoe UI',
];
function controls(id, getter, items) {
  for (const [key, label, min, max, step = 1] of items) {
    const target = (write = false) => getter(key, write);
    const wrap = el('label', 'adjust'),
      options = Array.isArray(min),
      type = options ? 'select' : min === 'color' ? 'color' : 'range';
    const input = el(options ? 'select' : 'input'),
      output = el('output');
    input.id = id + '-' + key;
    wrap.append(document.createTextNode(label), input);
    if (options) {
      for (const o of min) input.add(new Option(...(Array.isArray(o) ? o : [o, o])));
    } else {
      input.type = type;
      if (type === 'range') {
        Object.assign(input, { min, max, step });
        output.htmlFor.add(input.id);
        wrap.append(output);
      }
    }
    if (type !== 'range') wrap.classList.add('simple');
    $(id).append(wrap);
    const update = (v) => {
      Workspace.refreshControl(input);
      output.textContent =
        (typeof v === 'number' ? Number(v.toFixed(2)) : v) + (key === 'fadeMs' ? ' ms' : '%');
    };
    bindings.push(() => {
      const obj = target();
      if (!obj) return;
      const v = obj === p.band && ['x', 'w'].includes(key) ? Model.bandRegion(obj)[key] : obj[key];
      input.value = v;
      update(v);
    });
    const layer =
      key === 'nameSize'
        ? 'names'
        : {
            nameStyles: 'names',
            harmonyStyles: 'harmonies',
            bandStyles: 'band',
            sceneBandStyles: 'band',
            textStyles: 'lyric',
            extraText: 'lyric',
            sceneStyles: null,
            crop: 'avatars',
            faceStyles: 'avatars',
          }[id];
    input.addEventListener('focus', () => {
      selectedLayer = layer;
      showSelection();
    });
    trackInput(input, (v) => {
      selectedLayer = layer;
      target(true)[key] = type === 'range' ? Number(v) : v;
      if (layer === 'lyric' && (key === 'x' || key === 'y')) {
        if (key === 'x') target().freeX = true;
        CaptionTools.syncPosition();
      }
      if (target() === p.band) {
        if (key === 'opacity' && +v > 0) p.band.savedOpacity = +v;
        for (const f of bindings) f();
        CaptionTools.syncBand();
      }
      if (key === 'corner') {
        target().dx = target().dy = 0;
        for (const f of bindings) f();
      }
      update(v);
      paint(true);
    });
  }
}
const who = () => p.people[person];
async function roster(change, index, harmony = false) {
  if (working) return;
  pause();
  await guard(async () => {
    const q = Model.copy(p);
    change(q);
    await Stage.prepare(q);
    remember();
    p = q;
    Group.reset();
    ClipSelection.reset();
    person = clamp(index, 0, Math.max(0, count() - 1));
    row = person;
    idx = -1;
    marker = null;
    if (harmony) row = harmonyRow(person);
    selectedLayer = harmony ? 'harmonies' : count() ? 'avatars' : null;
    tab('people');
    refreshAll();
    revealRow(row);
    if (harmony) {
      $('harmonyPanel').open = true;
      $('harmonyPanel').scrollIntoView({ block: 'nearest' });
    }
  });
}
action('countOpen', () => {
  $('count').value = count();
  $('count').oninput();
  $('rosterDlg').showModal();
  $('count').select();
});
for (const n of [2, 4, 6, 8, 10, 12, 16, 20, 32]) {
  const btn = el('button');
  btn.textContent = n;
  btn.onclick = () => {
    $('count').value = n;
    $('count').oninput();
  };
  $('quickCounts').append(btn);
}
$('count').oninput = () => {
  const n = +$('count').value,
    diff = n - count();
  $('applyCount').disabled = !$('count').value || !Number.isInteger(n) || n < 0 || n > Model.MAX_PEOPLE;
  $('countSummary').textContent = $('applyCount').disabled
    ? '请输入 0 至 ' + Model.MAX_PEOPLE + ' 的整数'
    : diff > 0
      ? '新增 ' + diff + ' 位歌手'
      : diff < 0
        ? '移除末尾 ' + -diff + ' 位歌手'
        : '当前 ' + count() + ' 人';
};
$('count').onkeydown = (e) => {
  if (e.key === 'Enter') $('applyCount').click();
};
action('applyCount', async () => {
  const n = +$('count').value;
  if (n < count() && p.people.slice(n).some((u) => u.locked || u.harmony?.locked)) {
    $('countSummary').textContent = '请先解锁待移除的主唱和和声。';
    return;
  }
  if (
    n < count() &&
    !(await Prompts.confirm({
      icon: 'users-group', danger: true, title: '将歌手人数改为 ' + n + ' 人？',
      message: '将移除末尾 ' + (count() - n) + ' 位歌手的头像、姓名、和声及亮起区间。',
      hint: '歌词不受影响，可以撤销本次调整。', ok: '确认移除',
    }))
  )
    return;
  $('rosterDlg').close();
  await roster((q) => Model.resize(q, n, $('autoLayout').checked), n > count() ? count() : person);
});
async function addPortrait(harmony) {
  if (working) return;
  const i = harmony ? person : count();
  await roster((q) => harmony ? Model.addHarmony(q, i) : Model.resize(q, i + 1, $('autoLayout').checked), i, harmony);
  if (!selection.hidden) focusPortrait();
}
async function removePortrait(harmony, fromCanvas = false) {
  const i = person, singer = who();
  if (working || !singer || (harmony && !singer.harmony)) return;
  if (!harmony && singer.locked) return TrackLocks.warning(i);
  if (singer.harmony?.locked) return TrackLocks.warning(harmonyRow(i));
  if (!fromCanvas && !(await Prompts.confirm(harmony ? {
    icon: 'microphone-2', danger: true, title: '移除和声？',
    message: '将删除这位歌手的和声头像和和声区间，主唱保持不变。', detail: display(i),
    hint: '可以撤销本次移除。', ok: '移除和声',
  } : {
    icon: 'trash', danger: true, title: '删除这位歌手？', detail: display(i),
    message: '将同时删除这位歌手的头像、姓名、和声及亮起区间。',
    hint: '其他歌手和歌词会保留，可以撤销本次删除。', ok: '删除歌手',
  }))) return;
  if (p.people[i] !== singer || working) return;
  const name = display(harmony ? harmonyRow(i) : i);
  await roster((q) => {
    if (harmony) q.people[i].harmony = null;
    else Model.remove(q, i, false);
  }, i);
  if (fromCanvas) {
    // Don't implicitly select the next singer for a second deletion.
    stage.blur();
    selectedLayer = null;
    showSelection();
    const undoKey = Shortcuts.label('undo').split(' / ')[0];
    const target = (harmony ? '和声' : '歌手') + '「' + name + '」' + (!harmony && singer.harmony ? '、所属和声' : '');
    note('已删除' + target + '及对应轨道。' + (undoKey ? '按 ' + undoKey + ' 撤销' : '可撤销'));
  }
}
action('addMember', () => addPortrait(false));
action('removeMember', () => removePortrait(false));
action('arrange', () => roster((q) => Model.arrange(q), person));
action('addHarmony', () => addPortrait(true));
action('removeHarmony', () => removePortrait(true));
action('selectHarmony', () => selectRow(harmonyRow(person)));
action('harmonyArt', () => pickImage('harmony'));
trackInput($('harmonyName'), (v) => {
  const i = harmonyRow(person);
  who().harmony.name = v;
  $('head' + i).querySelector('b').textContent = display(i);
  $('head' + i).title = display(person) + ' · ' + display(i);
  if (row === i) $('chooseName').textContent = display(i);
  selectedLayer = 'harmonies';
  drawRows();
  paint(true);
});
controls('harmonyStyles', () => who()?.harmony, [
  [
    'corner',
    '叠放角落',
    [
      ['左上角', 'tl'],
      ['右上角', 'tr'],
      ['左下角', 'bl'],
      ['右下角', 'br'],
    ],
  ],
  ['size', '相对大小', 10, 100],
  ['opacity', '不透明度', 0, 100],
  ['dx', '水平偏移', -100, 100, 0.1],
  ['dy', '垂直偏移', -100, 100, 0.1],
]);
controls('faceStyles', who, [
  ['size', '头像大小', 1, 45, 0.1],
  ['opacity', '不透明度', 0, 100],
  ['nameSize', '姓名字号', 1, 12, 0.1],
]);
controls('crop', who, [
  ['zoom', '裁切缩放', 100, 300],
  ['panX', '裁切横移', -100, 100],
  ['panY', '裁切纵移', -100, 100],
  ['x', '水平位置', 0, 100, 0.1],
  ['y', '垂直位置', 0, 100, 0.1],
]);
controls('nameStyles', who, [
  [
    'nameSide',
    '姓名方向',
    [
      ['头像上方', 'top'],
      ['头像下方', 'bottom'],
    ],
  ],
  ['nameFont', '姓名字体', fonts],
  ['nameColor', '文字颜色', 'color'],
  ['nameOpacity', '不透明度', 0, 100],
  ['dx', '水平偏移', -100, 100, 0.1],
  ['dy', '垂直偏移', -100, 100, 0.1],
]);
function canTypeCue() {
  return isLyricRow(row) && !locked(row) && !!selected() && !ClipSelection.enabled();
}
function syncTypeScope() {
  const available = canTypeCue();
  const local = available && localType;
  $('typeCue').disabled = !available;
  $('typeCue').setAttribute('aria-pressed', String(local));
  $('typeTrack').setAttribute('aria-pressed', String(!local));
  $('inheritType').hidden = !available || !selected().typography;
  $('cueLayout').disabled = !available;
  $('cueLayout').checked = available && !!selected().layout;
  $('layoutScope').classList.toggle('separate', $('cueLayout').checked);
  $('typeScope').title = local ? '字体和字号仅应用于当前这句' : '调整默认字体和字号，保留已单独设置的句子';
}
// The canvas follows the visible line, even if the user scrubbed to a
// different cue after editing the previously selected one in the inspector.
function canvasLyricStyle() {
  const visible = active(lyricRow());
  return visible?.text && visible.layout ? visible.layout : lyricStyle();
}
$('cueLayout').onchange = (e) => {
  if (!canTypeCue()) return;
  pause();
  remember();
  const cue = selected();
  if (e.target.checked) cue.layout = Model.cueLayout(lyricStyle());
  else delete cue.layout;
  if (cue.a < p.duration && (active(row) !== cue || t === cue.a)) {
    seek((cue.a + Math.min(p.duration, cue.b)) / 2);
    followPlayhead();
  }
  selectedLayer = 'lyric';
  syncTypeScope();
  for (const update of bindings) update();
  refreshClip($('lane' + row).children[idx], row, idx);
  paint(true);
};
function setTypeScope(useLocal) {
  localType = !!useLocal && canTypeCue();
  editingNode = null;
  syncTypeScope();
  for (const update of bindings) update();
}
action('typeCue', () => setTypeScope(true));
action('typeTrack', () => setTypeScope(false));
action('inheritType', () => {
  if (!canTypeCue() || !selected().typography) return;
  remember();
  delete selected().typography;
  setTypeScope(false);
  refreshClip($('lane' + row).children[idx], row, idx);
  paint(true);
});
function lyricTarget(key, write = false) {
  if (localType && canTypeCue() && (key === 'font' || key === 'size')) {
    const clip = selected();
    if (write && !clip.typography) {
      const { font, size } = lyricStyle();
      clip.typography = { font, size };
      syncTypeScope();
      refreshClip($('lane' + row).children[idx], row, idx);
    }
    return clip.typography || lyricStyle();
  }
  if (canTypeCue() && selected()?.style && ['color', 'stroke', 'strokeColor', 'opacity'].includes(key))
    return selected().style;
  if (canTypeCue() && selected().layout && Object.hasOwn(selected().layout, key))
    return selected().layout;
  return lyricStyle();
}
controls('textStyles', lyricTarget, [
  ['font', '歌词字体', fonts],
  ['size', '歌词字号', 1, 20, 0.1],
  ['width', '歌词区宽度', 1, 100],
  ['height', '歌词区限高', 1, 100],
  ['color', '文字颜色', 'color'],
  [
    'align',
    '对齐方式',
    [
      ['居中', 'center'],
      ['左对齐', 'left'],
      ['右对齐', 'right'],
    ],
  ],
]);
$('textStyles-width').closest('label').before($('layoutScope'));
controls('extraText', lyricTarget, [
  ['opacity', '不透明度', 0, 100],
  ['x', '水平位置', 0, 100, 0.1],
  ['y', '垂直位置', 0, 100, 0.1],
  ['stretchX', '横向拉伸', 10, 500, 1],
  ['stretchY', '纵向拉伸', 10, 500, 1],
  ['stroke', '描边宽度', 0, 2, 0.05],
  ['strokeColor', '描边颜色', 'color'],
]);
action('resetStretch', () => {
  const layout = lyricTarget('stretchX');
  if (layout.stretchX === 100 && layout.stretchY === 100) return;
  remember();
  layout.stretchX = layout.stretchY = 100;
  selectedLayer = 'lyric';
  for (const update of bindings) update();
  paint(true);
});
for (const id of ['bandStyles', 'sceneBandStyles']) controls(id, () => p.band, [
  ['opacity', '不透明度', 0, 100],
  ['h', '底层高度', 1, 100, 0.1],
  ['y', '垂直位置', 0, 100, 0.1],
  ['w', '底层宽度', 1, 100, 0.1],
  ['x', '水平位置', 0, 100, 0.1],
  ['color', '底层颜色', 'color'],
]);
CaptionTools.init();
controls('sceneStyles', () => p, [
  ['fog', '灰雾强度', 0, 100],
  ['fadeMs', '明暗过渡', 0, 800, 10],
  ['bgOpacity', '背景不透明度', 0, 100],
  ['bgZoom', '背景缩放', 100, 300],
  ['bgX', '背景横移', -100, 100],
  ['bgY', '背景纵移', -100, 100],
]);
function fontGallery(name) {
  const target = name ? who() : lyricTarget('font'),
    key = name ? 'nameFont' : 'font';
  const sample = (name ? who().name : selected()?.text || active(lyricRow())?.text)?.split('\n')[0];
  FontGallery.open({
    name,
    sample,
    family: target[key],
    apply(family) {
      if (target[key] !== family) {
        remember();
        if (name) target[key] = family;
        else lyricTarget('font', true).font = family;
      }
      selectedLayer = name ? 'names' : 'lyric';
      sync();
      paint(true);
    },
  });
}
// This first row is an action. Restore the real font before the ordinary
// input/history handler sees anything, including on keyboard activation.
const namePicker = $('nameStyles-nameFont');
const browseNames = new Option('浏览姓名字体库', '');
browseNames.id = 'nameLibrary';
browseNames.dataset.icon = 'typography';
browseNames.setAttribute('aria-haspopup', 'dialog');
namePicker.prepend(browseNames);
namePicker.addEventListener('input', (event) => {
  if (!browseNames.selected) return;
  event.stopImmediatePropagation();
  if (!who()) return;
  namePicker.value = who().nameFont;
  namePicker.focus({ preventScroll: true });
  fontGallery(true);
}, true);
action('lyricLibrary', () => fontGallery(false));
function editLyrics(art) {
  pause();
  const cue = isLyricRow(row) && !locked(row) ? selected() : null;
  LyricEffects.open({
    project: p,
    index: lyricIndex,
    cue,
    time: t,
    art,
    apply(style, scope, overwrite) {
      remember();
      if (scope === 'cue') cue.style = style;
      else {
        Object.assign(lyricStyle(), style);
        if (overwrite && !locked(lyricRow())) for (const clip of listFor(lyricRow())) delete clip.style;
      }
      selectedLayer = 'lyric';
      const fx = cue?.style?.fx || lyricStyle().fx;
      const atEntrance = cue && fx && fx.motion !== 'karaoke' && Model.lyricProgress(cue, fx, t) < 0.15;
      if (cue && cue.a < p.duration && (active(lyricRow()) !== cue || atEntrance)) {
        seek((cue.a + Math.min(p.duration, cue.b)) / 2);
        followPlayhead();
      }
      sync();
      drawRows();
      paint(true);
      note(scope === 'cue' ? '已应用到选中这句' : overwrite ? '本轨歌词已统一样式' : '已更新本轨默认样式');
    },
  });
}
action('lyricEffects', () => editLyrics(false));
action('lyricArt', () => editLyrics(true));
action('inheritLyric', () => {
  if (!isLyricRow(row) || !selected()?.style) return;
  remember();
  delete selected().style;
  sync();
  drawRows();
  paint(true);
});
let shapeKey = '';
function buildTracks() {
  const order = allRows(),
    key = count() + '/' + lyricCount() + '/' + order.join(',');
  if (key === shapeKey) return;
  shapeKey = key;
  $('members').replaceChildren();
  document.body.classList.toggle('largeRoster', count() > 16);
  // Show all eight singers and the first harmony when space permits.
  document.body.classList.toggle('extraLane', order.length === 10 && count() === 8);
  $$('#heads button:not(#coverTrackHead), #tracks .lane').forEach((e) => e.remove());
  for (const i of order) {
    const head = el('button');
    head.id = 'head' + i;
    if (isLyricRow(i)) {
      head.className = i === count() ? 'words' : 'words extraLyric';
      head.append(el('b'));
      head.dataset.icon = 'subtitles';
    } else {
      if (!isHarmony(i)) {
        const member = el('button');
        const face = el('img');
        face.alt = '';
        member.append(face);
        member.onclick = () => selectRow(i);
        $('members').append(member);
      } else head.className = 'harmonyHead';
      head.innerHTML = '<img alt=""><b></b><span class="slot"></span><span class="lamp"></span>';
      head.querySelector('.slot').textContent = isHarmony(i) ? '和声' : slot(i);
      Group.decorate(head, i);
    }
    TrackLocks.decorate(head, i);
    head.onclick = (e) => Group.headClick(e, i);
    $('heads').append(head);
    const lane = el('div', isLyricRow(i) ? 'lane lyr' : isHarmony(i) ? 'lane harmonyLane' : 'lane');
    if (isLyricRow(i) && i !== count()) lane.classList.add('extraLyric');
    lane.id = 'lane' + i;
    lane.dataset.row = i;
    $('tracks').append(lane);
  }
  TrackHeights.rebuild(order);
}
const scroller = $('scroll');
// Leave the same room for the horizontal scrollbar on both sides of the timeline.
new ResizeObserver(() => {
  $('heads').style.paddingBottom = Math.max(0, scroller.offsetHeight - scroller.clientHeight) + 'px';
  $('heads').scrollTop = scroller.scrollTop;
}).observe(scroller);
scroller.addEventListener('scroll', () => {
  $('heads').scrollTop = scroller.scrollTop;
});
$('heads').addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (!TrackHeights.busy() && !TrackHeights.wheel(e)) scroller.scrollTop += e.deltaY;
  },
  { passive: false }
);
function sync() {
  buildTracks();
  CaptionTools.syncTracks();
  CaptionTools.syncBand();
  syncTypeScope();
  syncVolume();
  const c = selected(),
    isText = isLyricRow(row);
  $('personCount').textContent = count() + ' 人';
  $('removeMember').disabled = !count();
  $('addMember').disabled = count() >= Model.MAX_PEOPLE;
  $('arrange').disabled = !count();
  $('personPanel').hidden = !count();
  $('noPeople').hidden = !!count();
  $('kind').textContent = isText ? '歌词区间' : isHarmony(row) ? '和声区间' : '亮起区间';
  $('addInterval').textContent = isText ? '添加歌词' : '添加区间';
  $('chosenText').hidden = !isText;
  $('extraFaces').hidden = true;
  $('who').hidden = isText;
  if (!isText) {
    const art = isHarmony(row) ? who().harmony.art : who().art;
    if ($('who').getAttribute('src') !== art) $('who').src = art;
  }
  $('chooseName').textContent = isText ? (c ? '第 ' + (idx + 1) + ' 句' : '歌词') : display(row);
  $('slot').textContent = isText
    ? '共 ' + listFor(lyricRow()).length + ' 句'
    : slot(person) + (isHarmony(row) ? ' · 和声' : ' · 头像');
  $('phraseNumber').textContent = isText && c ? idx + 1 + ' / ' + listFor(lyricRow()).length : '';
  $('lyricTimingTip').hidden = !isText;
  $('singerTimingTip').hidden = isText;

  const start = Math.min(t, Math.max(0, p.duration - 0.1));
  Workspace.setSpan(c?.a ?? round(start), c?.b ?? round(Math.min(p.duration, start + 5)));
  if (!c) $('measure').textContent = '新建';
  $('drop').disabled = !c;
  $('lyricScope').hidden = !(isText && c?.style);
  $('words').disabled = !(c && isLyricRow(row));
  $('words').value = isLyricRow(row) && c ? c.text : '';
  $('place').textContent = slot(person);
  $('name').value = who()?.name || '';
  const h = who()?.harmony;
  $('addHarmony').hidden = !!h;
  $('harmonyPanel').hidden = !h;
  if (h) {
    if (isHarmony(row)) $('harmonyPanel').open = true;
    $('harmonyName').value = h.name;
    if ($('harmonyFace').getAttribute('src') !== h.art) $('harmonyFace').src = h.art;
    $('harmonyHint').textContent = h.clips.length
      ? '独立亮起。清空紫色区间后恢复跟随。'
      : '当前跟随主唱。拖出紫色区间可单独亮起。';
  }
  markStatus();
  for (const [i, u] of p.people.entries()) {
    const head = $('head' + i),
      member = $('members').children[i];
    if (head.querySelector('img').getAttribute('src') !== u.art) {
      head.querySelector('img').src = u.art;
      member.firstChild.src = u.art;
    }
    member.classList.toggle('active', person === i);
    member.title = head.title = slot(i) + ' ' + display(i);
    member.setAttribute('aria-label', member.title);
    member.setAttribute('aria-pressed', person === i);
    head.querySelector('b').textContent = display(i);
    if (u.harmony) {
      const h = $('head' + harmonyRow(i));
      if (h.querySelector('img').getAttribute('src') !== u.harmony.art)
        h.querySelector('img').src = u.harmony.art;
      h.querySelector('b').textContent = display(harmonyRow(i));
      h.title = display(i) + ' · ' + display(harmonyRow(i));
    }
  }
  $('project').value = p.title;
  $('ratio').value = p.ratio;
  $('duration').value = Workspace.timeCode(p.duration);
  const bg = p.background;
  $('bgThumb').hidden = !bg;
  if (!bg) $('bgThumb').removeAttribute('src');
  else if ($('bgThumb').getAttribute('src') !== bg) $('bgThumb').src = bg;
  $('bgCaption').textContent = !bg ? '未添加背景' : bg === Stage.defaults().background ? '山湖插画' : '自定义背景';
  $('background').textContent = bg ? '替换背景' : '添加背景';
  $('original').textContent = bg ? '恢复山景' : '使用山景';
  $('song').textContent = p.audioName || '无声画面';
  $('song').title = p.audioName;
  const format = p.audioName?.match(/\.([A-Za-z0-9]{2,6})$/)?.[1].toUpperCase() || '音频';
  $('songTime').textContent = media ? format + ' · ' + fmt(media.duration, 0) : '支持 MP3、WAV 等';
  $('lengthTip').textContent = media
    ? '音频长 ' + fmt(media.duration, 2) + '。缩短只限制播放范围，延长部分静音。'
    : '导入歌曲后自动匹配时长，也可手动修改。';
  $('follow').disabled = !media;
  for (const f of bindings) f();
  Group.render();
  historyButtons();
}
$$('[data-tab]').forEach(
  (b) =>
    (b.onclick = () => {
      const id = b.dataset.tab;
      if (id === 'scene' || (id === 'people' && !count())) {
        tab(id);
        selectedLayer = null;
        showSelection();
      } else selectRow(id === 'people' ? person : lyricRow());
    })
);
for (const [id, layer] of [
  ['name', 'names'],
  ['harmonyName', 'harmonies'],
  ['words', 'lyric'],
]) {
  $(id).onfocus = () => {
    selectedLayer = layer;
    showSelection();
  };
}
trackInput($('name'), (v) => {
  who().name = v;
  const member = $('members').children[person];
  member.title = $('head' + person).title = slot(person) + ' ' + display(person);
  member.setAttribute('aria-label', member.title);
  $('head' + person).querySelector('b').textContent = display(person);
  if (row === person) $('chooseName').textContent = display(person);
  drawRows();
  paint(true);
});
trackInput($('project'), (v) => {
  p.title = v;
  if (!p.audioName && p.intro.enabled && p.intro.autoTitle) paint(true);
});
trackInput($('words'), (v) => {
  if (isLyricRow(row) && selected()) {
    selected().text = v;
    drawRows();
    paint(true);
  }
});
action('nameBatch', () => {
  remember();
  for (const u of p.people)
    for (const k of ['nameFont', 'nameSize', 'nameColor', 'nameOpacity']) u[k] = who()[k];
  paint(true);
  note('已将姓名样式应用到所有人');
});
function fitStage() {
  const host = $('screen'),
    canvas = $('stage');
  const [w, h] = Model.size(p.ratio, 900);
  const k = Math.min((host.clientWidth - 24) / w, (host.clientHeight - 13) / h);
  if (k <= 0) return;
  canvas.style.width = w * k + 'px';
  canvas.style.height = h * k + 'px';
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  $('highlight').hidden = true;
  if (ready) paint(true);
}
function paint(force = false) {
  TimelineUI.position(t, p.duration);
  ClipSelection.updateSplit(round(t));
  const order = allRows(),
    indices = order.map((i) => listFor(i).findIndex((c) => t >= c.a && t < c.b));
  const cover = Model.coverAt(p, t);
  if ($('editCardHere').hidden !== !cover) $('editCardHere').hidden = !cover;
  if (cover && $('editCardHere').dataset.side !== cover.side) {
    $('editCardHere').dataset.side = cover.side;
    $('editCardHere').textContent = cover.side === 'intro' ? '正在显示片头 · 编辑歌名和名单' : '正在显示片尾 · 编辑标题和寄语';
  }
  const key = indices.join(',') + (cover ? '/' + cover.side + (cover.black === 1 ? '/black' : '') : '');
  const animate = Model.transitioning(p, t),
    redraw = animate || transitioning;
  transitioning = animate;
  if (!force && activeKey === key) {
    if (redraw && ready) Stage.draw($('stage'), p, t);
    return;
  }
  activeKey = key;
  const current = [];
  order.forEach((i, k) => {
    if (!isLyricRow(i)) {
      const lit = indices[k] >= 0 || (isHarmony(i) && !listFor(i).length && !!active(owner(i)));
      $('head' + i).querySelector('.lamp').classList.toggle('on', lit);
      if (lit) current.push(i);
    }
    const lane = $('lane' + i);
    lane.querySelector('.lit')?.classList.remove('lit');
    lane.querySelector('[data-idx="' + indices[k] + '"]')?.classList.add('lit');
  });
  TimelineUI.now(current, cover);
  if (cover) $('highlight').hidden = true;
  if (ready) {
    Stage.draw($('stage'), p, t);
    showSelection();
  }
}
function seek(x) {
  t = clamp(round(x), 0, p.duration);
  if (media) media.player.currentTime = Math.min(t, media.duration);
  paint();
}
function followPlayhead() {
  const s = $('scroll'),
    left = (t / p.duration) * $('tracks').clientWidth;
  if (left < s.scrollLeft || left > s.scrollLeft + s.clientWidth - 2)
    s.scrollLeft = Math.max(0, left - s.clientWidth * 0.25);
}
function pause() {
  playing = false;
  cancelAnimationFrame(raf);
  media?.player.pause();
  showSelection();
  $('playIcon').setAttribute('d', 'M7 4v16l13-8Z');
}
function syncVolume() {
  const silent = p.muted || !p.volume;
  media?.setVolume(p.volume, p.muted);
  $('volume').value = p.volume;
  Workspace.refreshControl($('volume'));
  $('volume').setAttribute('aria-valuetext', p.volume + '%' + (silent ? '，静音' : ''));
  $('mute').setAttribute('aria-pressed', String(silent));
  $('mute').title = silent ? '取消静音' : '静音（预听和导出）';
  $('soundWave').setAttribute('d', silent ? 'M16 9l6 6m-6 0 6-6' : 'M16 8q4 4 0 8M19 5q7 7 0 14');
  $('volumeReset').textContent = p.volume + '%';
  $('volumeReset').classList.toggle('boost', p.volume > 100);
  $('volumeReset').title = (p.volume > 100 ? '放大后可能出现削波失真。' : '') + '点击恢复原音量 100%';
}
trackInput($('volume'), (v) => {
  p.volume = Number(v);
  p.muted = false;
  syncVolume();
});
action('mute', () => {
  remember();
  p.muted = !(p.muted || !p.volume);
  if (!p.volume) p.volume = 100;
  syncVolume();
});
action('volumeReset', () => {
  if (p.volume === 100 && !p.muted) return;
  remember();
  p.muted = false;
  p.volume = 100;
  syncVolume();
});
$('volume').ondblclick = () => $('volumeReset').click();
function play() {
  if (playing) {
    pause();
    return;
  }
  if (t >= p.duration) seek(0);
  playing = true;
  showSelection();
  $('highlight').hidden = true;
  $('playIcon').setAttribute('d', 'M6 5h4v14H6zM14 5h4v14h-4z');
  base = performance.now() - t * 1000;
  usingAudio = !!media && t < media.duration;
  if (usingAudio) {
    media.player.currentTime = t;
    media.play().catch((e) => {
      if (e.name !== 'AbortError') {
        pause();
        fail(e);
      }
    });
  }
  function frame() {
    if (!playing) return;
    if (usingAudio && media.player.ended) {
      usingAudio = false;
      base = performance.now() - media.duration * 1000;
    }
    t = Math.min(p.duration, usingAudio ? media.player.currentTime : (performance.now() - base) / 1000);
    paint();
    followPlayhead();
    if (t >= p.duration) {
      pause();
      return;
    }
    raf = requestAnimationFrame(frame);
  }
  frame();
}
function positionClip(node, c) {
  node.style.left = (c.a / p.duration) * 100 + '%';
  node.style.width = ((Math.min(c.b, p.duration) - c.a) / p.duration) * 100 + '%';
}
function refreshClip(node, i, j) {
  if (!node) return;
  const list = listFor(i), c = list[j];
  positionClip(node, c);
  node.title = (isLyricRow(i) ? c.text : display(i)) + '  ' + fmt(c.a, 3) + ' – ' + fmt(c.b, 3);
  if (isLyricRow(i)) {
    node.classList.toggle('ownType', !!c.typography);
    if (c.typography) node.title += '\n独立字体和字号 · ' + c.typography.size + '%';
    if (c.layout) node.title += '\n本句位置和拉伸独立';
    node.title += '\n单击选中，双击改字。右键拖动多选，左键拖动整体移动';
    const title = '拖动分界线同时调整前后两句，按住 Alt 可单独调整';
    node.firstChild.title = list[j - 1]?.b === c.a ? title : '';
    node.lastChild.title = list[j + 1]?.a === c.b ? title : '';
  }
}
function drawRows(selectionOnly = false, ids = allRows()) {
  activeKey = '';
  ids.forEach((i) => {
    const list = listFor(i);
    const lane = $('lane' + i);
    lane.classList.toggle('active', i === row);
    $('head' + i).classList.toggle('active', i === row);
    // Preserve the pointer target on selection so Chromium can dispatch a
    // native double click, even when the pointer is captured by the timeline.
    if (selectionOnly) {
      lane.querySelector('.chosen')?.classList.remove('chosen');
      if (i === row && idx >= 0) lane.querySelector('[data-idx="' + idx + '"]')?.classList.add('chosen');
      return;
    }
    lane.replaceChildren();
    list.forEach((c, j) => {
      if (c.a >= p.duration) return;
      const node = el('div', 'clip' + (i === row && j === idx ? ' chosen' : ''));
      node.dataset.idx = j;
      const text = isLyricRow(i) ? c.text : display(i);
      const label = el('span');
      label.textContent = (c.style ? '✦ ' : '') + text;
      const left = el('i', 'start'),
        right = el('i', 'end');
      node.append(left, label, right);
      refreshClip(node, i, j);
      lane.append(node);
    });
  });
  Group.render();
}
function ruler() {
  if (!ready) return;
  CoverEditor.ruler(p);
  const w = $('tracks').clientWidth,
    n = Math.max(2, Math.floor(w / 80)),
    d = p.duration;
  const step =
    [
      0.01, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300, 600, 900, 1200, 1800,
      3600, 7200, 14400, 21600, 43200,
    ].find((v) => d / v <= n) || d / 2;
  $('scale').replaceChildren();
  function tick(v) {
    const item = el('span', 'tick');
    item.style.left = (v / d) * 100 + '%';
    item.textContent = fmt(v, step < 0.1 ? 2 : step < 1 ? 1 : 0);
    $('scale').append(item);
  }
  tick(0);
  for (let i = 1; i * step < d && (1 - (i * step) / d) * w > 65; i++) tick(i * step);
  tick(d);
  $('tracks').style.setProperty('--step', (step / d) * 100 + '%');
  TimelineUI.ruler(media, d, t, (step / d) * w);
}
function refreshAll() {
  sync();
  drawRows();
  ruler();
  fitStage();
  paint(true);
  followPlayhead();
}

function chooseAt(i, c) {
  choose(i, c, false, true);
  seek(c.a);
  followPlayhead();
}
function sortRow() {
  listFor(row).sort((a, b) => a.a - b.a);
}
function deleteClip() {
  if (ClipSelection.enabled()) return ClipSelection.remove();
  if (locked(row)) return TrackLocks.warning(row);
  const cues = Group.selectedLyrics();
  if (!cues && Group.drop()) return;
  if (cues ? !cues.length : !selected()) return;
  pause();
  remember();
  listFor(row).splice(cues?.first ?? idx, cues?.length ?? 1);
  choose(row, null);
  if (cues) note('已删除 ' + cues.length + ' 句歌词，可撤销。');
}
action('addInterval', Timing.add);
// Keep the original cue objects, including their text and individual effects.
function applyLyricTimes({ a, b, prevEnd, nextStart }) {
  const list = listFor(row);
  Object.assign(list[idx], { a, b });
  if (prevEnd != null) list[idx - 1].b = prevEnd;
  if (nextStart != null) list[idx + 1].a = nextStart;
}
function beginLyricMove(e, block, x) {
  const cues = Group.selectedLyrics();
  if (!cues || cues.length < 2) return false;
  const { first, length } = cues, last = first + length - 1;
  const list = listFor(row);
  // Entire picked clips count, even when the original marquee only touched
  // their ends. A gap between picked clips is also part of the grip.
  if (block ? !block.classList.contains('lyricPicked') : x < list[first].a || x >= list[last].b) return false;
  drag = {
    type: 'lyricMove', id: e.pointerId, x, left: e.clientX, cues, before: snapshot(),
    trim: !e.altKey, delta: 0,
  };
  tracks.classList.add('movingLyrics');
  return true;
}
function previewLyricMove(g, x) {
  const original = listFor(row, g.before.project);
  const offset = Math.round((x - g.x) * 100) / 100;
  const times = Intervals.moveLyricRange(original, g.cues, offset, p.duration, g.trim);
  g.moved = true;
  if (!times) return;
  const limited = Math.sign(offset - times.delta);
  if (times.delta === g.delta && limited === g.limited) return;
  g.limited = limited;
  const { first, length } = g.cues, last = first + length - 1;
  const list = listFor(row), nodes = $('lane' + row).children;
  g.delta = times.delta;
  for (let j = first; j <= last; j++) {
    list[j].a = round(original[j].a + g.delta);
    list[j].b = round(original[j].b + g.delta);
    positionClip(nodes[j], list[j]);
  }
  // Always restore both sides from the starting snapshot when reversing.
  for (const [j, key, value] of [[first - 1, 'b', times.prevEnd], [last + 1, 'a', times.nextStart]]) {
    if (value == null) continue;
    list[j][key] = value;
    const node = nodes[j];
    if (node?.dataset.idx !== String(j)) continue;
    positionClip(node, list[j]);
    node.classList.toggle('linkedLyric', value !== original[j][key]);
  }
  const span = g.delta ? { a: times.a, b: Math.min(times.b, p.duration) } : g.before.group.range;
  let hint = '';
  if (limited < 0 && times.a === 0) hint = '已到开头';
  else if (limited > 0 && times.b >= p.duration) hint = '已到结尾';
  else if (limited) hint = g.trim ? '已到相邻歌词的最短时长' : '已贴齐相邻歌词';
  else if (times.prevEnd !== original[first - 1]?.b) hint = '已缩短上一句';
  else if (times.nextStart !== original[last + 1]?.a) hint = '已缩短下一句';
  Group.previewLyrics(span, g.delta, hint);
  activeKey = '';
  seek(clamp(g.x + g.delta, times.a, times.b - 0.001));
}
function finishLyricMove(g, cancel = false) {
  tracks.classList.remove('movingLyrics');
  if (!g.moved && !cancel) return seek(snap(g.x));
  if (cancel || !g.delta) {
    p = g.before.project;
    Group.restore(g.before.group);
    seek(g.before.t);
  } else recordHistory(g.before);
  // No cue was inserted or removed. Refresh the affected titles/handles
  // without throwing away a whole imported LRC or its scroll position.
  const nodes = $('lane' + row).children;
  const { first, length } = g.cues;
  for (let j = Math.max(0, first - 1); j <= first + length; j++) {
    const node = nodes[j];
    if (node?.dataset.idx !== String(j)) continue;
    node.classList.remove('linkedLyric');
    refreshClip(node, row, j);
  }
  Group.render();
  paint(true);
}
function previewLyricTimes(g, x) {
  // Preserve where the user grabbed the handle. Even a small nudge to the
  // right should move the boundary right, including when grabbed near its left.
  const delta = Math.round((x - g.x) * 100) / 100;
  const start = g.type === 'end' ? g.a : g.a + delta;
  const times = Intervals.retimeLyric(
    listFor(row, g.old),
    idx,
    start,
    g.type === 'end' ? g.b + delta : g.b,
    p.duration,
    g.type
  );
  if (!times) return;
  g.moved = true;
  applyLyricTimes(times);
  const list = listFor(row),
    lane = $('lane' + row);
  const right = g.type === 'end' || (g.type === 'move' && times.a > g.a);
  const neighbor = right ? idx + 1 : idx - 1;
  const linked = right ? times.nextStart === times.b : times.prevEnd === times.a;
  // Only these three clips can move. Keep the rest of a large timeline in place.
  for (let j = idx - 1; j <= idx + 1; j++) {
    const node = lane.querySelector('[data-idx="' + j + '"]');
    if (!node) continue;
    positionClip(node, list[j]);
    node.classList.toggle('linkedLyric', linked && j === neighbor);
  }
  Workspace.setSpan(times.a, times.b);
  $('slot').textContent = linked ? '两句联动' : '单句';
  $('rangeTime').textContent = fmt(times.a, 2) + ' – ' + fmt(times.b, 2);
  if (!g.hint) {
    g.hint = el('div', 'lyricDurations');
    g.hint.append(el('span'), el('span'));
    lane.append(g.hint);
  }
  g.hint.hidden = !linked;
  if (linked) {
    const first = list[right ? idx : idx - 1],
      second = list[right ? idx + 1 : idx];
    const length = (cue) => round(cue.b - cue.a) + ' 秒';
    g.hint.firstChild.textContent = length(first);
    g.hint.lastChild.textContent = length(second);
    g.hint.style.left = 'clamp(86px,' + (first.b / p.duration) * 100 + '%,calc(100% - 86px))';
  }
  activeKey = '';
  seek(g.type === 'move' ? clamp(x, times.a, times.b - 0.001) : right ? times.b - 0.001 : times.a);
}
action('split', () => {
  if (ClipSelection.enabled()) return ClipSelection.split();
  if (locked(row)) return TrackLocks.warning(row);
  const v = round(t),
    ids = Group.splitTargets(v);
  if (!ids.length) return;
  pause();
  remember();
  for (const i of ids) {
    const clips = listFor(i),
      c = active(i, v);
    clips.splice(clips.indexOf(c) + 1, 0, { ...Model.copyClip(c), a: v });
    c.b = v;
  }
  const target = ids.includes(row) ? row : ids[0];
  chooseAt(target, active(target, v));
});
action('drop', deleteClip);
action('dropLyrics', deleteClip);
action('undo', () => undo());
action('redo', () => undo(true));
action('clear', Group.clearTracks);
function markStatus() {
  const button = $('mark');
  button.hidden = isLyricRow(row);
  button.classList.toggle('recording', marker !== null);
  function caption(target, text) {
    const key = Shortcuts.label(target.id).split(' / ')[0];
    target.textContent = text;
    if (key && key.length <= 3) {
      const tip = el('kbd');
      tip.textContent = key;
      target.append(tip);
    }
  }
  if (marker === null) caption(button, '开始亮起');
  else button.textContent = '结束亮起 · ' + fmt(marker, 2);
  caption($('split'), isLyricRow(row) ? '在播放头处分割' : '分割');
}
function mark() {
  if (locked(row) || ClipSelection.enabled()) return;
  if (isLyricRow(row)) return note('请先选择一条歌手或和声轨。');
  if (marker === null) {
    marker = round(t);
    markStatus();
    return;
  }
  let a = Math.min(marker, round(t)),
    b = Math.max(marker, round(t));
  marker = null;
  markStatus();
  if (b - a < 0.001) return note('已取消标记');
  if (Group.grouped(row)) return Group.changed({ a, b }, 'on', Group.ids(), false);
  const clips = listFor(row);
  remember();
  for (let i = clips.length - 1; i >= 0; i--) {
    const c = clips[i];
    if (c.b < a || c.a > b) continue;
    a = Math.min(c.a, a);
    b = Math.max(c.b, b);
    clips.splice(i, 1);
  }
  const c = { a, b };
  clips.push(c);
  sortRow();
  choose(row, c);
  revealRow(row);
}
action('mark', mark);
window.addEventListener('shortcutschange', () => {
  markStatus();
  $('dropLyrics').title = Shortcuts.label('drop') || '删除高亮的整句歌词';
});
action('play', play);
action('home', () => {
  pause();
  seek(0);
  followPlayhead();
});
const tracks = $('tracks');
Group.init();
ClipSelection.init();
tracks.oncontextmenu = (e) => e.preventDefault();
function xTime(e) {
  const r = tracks.getBoundingClientRect();
  return clamp(((e.clientX - r.left) * p.duration) / r.width, 0, p.duration);
}
const snap = (v) => clamp(round(Math.round(v * 100) / 100), 0, p.duration);
tracks.onpointerdown = (e) => {
  if (![0, 2].includes(e.button) || drag || working || TrackHeights.busy()) return;
  e.preventDefault();
  document.activeElement?.blur();
  pause();
  const x = xTime(e),
    lane = e.target.closest('.lane'),
    block = e.target.closest('.clip');
  tracks.setPointerCapture(e.pointerId);
  const bar = e.target.closest('[data-cover]');
  if (bar && e.button === 0) {
    drag = { type: 'cover', side: bar.dataset.cover, id: e.pointerId, left: e.clientX, old: Model.copy(p) };
    return;
  }
  if (!lane) {
    drag = { type: 'seek', id: e.pointerId };
    seek(snap(x));
    return;
  }
  const i = +lane.dataset.row,
    c = listFor(i)[Number(block?.dataset.idx)];
  if (locked(i)) {
    drag = { type: 'seek', id: e.pointerId };
    seek(snap(x));
    TrackLocks.warning(i);
    return;
  }
  if (ClipSelection.begin(e, i, block, x)) return;
  if (e.button === 2) {
    Group.beginRight(e, i, c, x);
    return;
  }
  // Resolve a batch before choose() clears the current right-drag range.
  if (i === row && isLyricRow(i) && beginLyricMove(e, block, x)) return;
  const type = !c ? 'new' : e.target.matches('.start') ? 'start' : e.target.matches('.end') ? 'end' : 'move';
  const a = c?.a ?? snap(x),
    b = c?.b ?? a;
  const others = listFor(i).filter((y) => y !== c);
  const lo = Math.max(0, ...others.filter((v) => v.b <= a).map((v) => v.b));
  const hi = Math.min(p.duration, ...others.filter((v) => v.a >= b).map((v) => v.a));
  if (!c) seek(a);
  choose(i, c, true);
  const linkLyrics = isLyricRow(i) && !!c && !e.altKey;
  drag = {
    id: e.pointerId,
    type,
    x,
    left: e.clientX,
    a,
    b,
    c,
    old: Model.copy(p),
    lo,
    hi,
    moved: false,
    linkLyrics,
  };
};
tracks.onpointermove = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const g = drag,
    x = xTime(e);
  if (g.type === 'clips') return ClipSelection.move(g, e, x);
  if (g.type === 'range') return Group.rightMove(g, e, x);
  if (g.type === 'seek') {
    seek(snap(x));
    return;
  }
  if (!g.moved && Math.abs(e.clientX - g.left) < 2) return;
  if (g.type === 'lyricMove') return previewLyricMove(g, x);
  if (g.type === 'cover') {
    const delta = ((e.clientX - g.left) * p.duration) / tracks.getBoundingClientRect().width;
    const next = CoverEditor.resize(g.old, g.side, delta);
    if (!next) return;
    g.moved = true;
    p = next;
    CoverEditor.ruler(p);
    paint(true);
    const span = Model.coverTiming(p, g.side);
    $('now').textContent =
      (g.side === 'intro' ? '片头　' : '片尾　') + fmt(span.a, 2) + ' – ' + fmt(span.b, 2);
    return;
  }
  const y = snap(x);
  let a = g.a,
    b = g.b;
  if (g.linkLyrics) return previewLyricTimes(g, x);
  if (g.type === 'new') {
    if (Group.grouped(row)) {
      a = Math.min(g.a, y);
      b = Math.max(g.a, y);
      if (b > a) {
        Group.preview(g, a, b);
        seek(a);
      }
      return;
    }
    a = clamp(Math.min(g.a, y), g.lo, g.hi);
    b = clamp(Math.max(g.a, y), g.lo, g.hi);
    if (b - a < 0.001) return;
    if (!g.c) {
      g.c = isLyricRow(row) ? { text: '新歌词' } : {};
      if (isLyricRow(row)) localType = true;
      listFor(row).push(g.c);
    }
  } else if (g.type === 'start') {
    a = clamp(y, g.lo, b - 0.001);
  } else if (g.type === 'end') {
    b = clamp(y, a + 0.001, g.hi);
  } else {
    const width = Math.min(g.b, g.hi) - g.a;
    a = clamp(snap(g.a + x - g.x), g.lo, g.hi - width);
    b = a + width;
  }
  if (Group.grouped(row)) {
    Group.preview(g, a, b);
    seek(g.type === 'end' ? b - 0.001 : a);
    return;
  }
  g.moved = true;
  Object.assign(g.c, { a: round(a), b: round(b) });
  sortRow();
  idx = listFor(row).indexOf(g.c);
  drawRows();
  sync();
  seek(g.type === 'move' ? x : g.type === 'start' ? a : b - 0.001);
};
tracks.onpointerup = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  // Chromium can coalesce the last pointer move while the interface is busy.
  tracks.onpointermove(e);
  const g = drag;
  drag = null;
  if (g.type === 'clips') return ClipSelection.finish(g);
  if (g.type === 'seek') return;
  if (g.type === 'cover') {
    if (!g.moved) return openCovers(g.side);
    if (['intro', 'outro'].some((side) => p[side].duration !== g.old[side].duration)) remember(g.old);
    paint(true);
    return;
  }
  if (g.type === 'range') return Group.endRight(g);
  if (g.type === 'lyricMove') return finishLyricMove(g);
  if (g.span) return Group.finish(g);
  if (g.linkLyrics && g.moved) {
    if (g.c.a !== g.a || g.c.b !== g.b) remember(g.old);
    drawRows();
    sync();
    paint(true);
    return;
  }
  if (g.moved && g.c) {
    remember(g.old);
    seek(g.c.a);
  } else if (g.c) {
    ClipSelection.anchor(row, idx, g.c);
    seek(clamp(snap(xTime(e)), g.c.a, g.c.b - 0.001));
  }
};
// A click selects a whole cue. Only explicit text editing gives Delete to the
// textarea. Captured clicks are delivered to #tracks, so hit-test the cue.
tracks.ondblclick = (e) => {
  if (e.button !== 0 || !isLyricRow(row) || working || drag || ClipSelection.enabled() || locked(row)) return;
  const clip = document.elementFromPoint(e.clientX, e.clientY)?.closest('.lyr .clip');
  if (!clip || Number(clip.parentNode.dataset.row) !== row) return;
  const j = Number(clip.dataset.idx);
  if (clip.matches('.lyricBatch .lyricPicked')) choose(row, listFor(row)[j], true);
  if (!selected() || j !== idx) return;
  e.preventDefault();
  $('words').focus();
  $('words').select();
};
tracks.onpointercancel = () => {
  if (drag?.type === 'clips') ClipSelection.finish(drag, true);
  if (drag?.type === 'lyricMove') finishLyricMove(drag, true);
  if (drag?.type === 'range') {
    Group.restore(drag.saved);
    ({ row, idx, person, selectedLayer, t } = drag.prev);
    tab(isLyricRow(row) ? 'lyrics' : 'people');
    refreshAll();
  }
  if (drag?.old) {
    p = drag.old;
    if (drag.type !== 'cover') idx = -1;
    refreshAll();
  }
  drag = null;
};
tracks.onlostpointercapture = () => {
  if (drag) tracks.onpointercancel();
};
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || drag?.type !== 'lyricMove') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const id = drag.id;
  tracks.onpointercancel();
  if (tracks.hasPointerCapture(id)) tracks.releasePointerCapture(id);
}, true);
$('zoom').oninput = () => {
  Workspace.refreshControl($('zoom'));
  tracks.style.width = +$('zoom').value * 100 + '%';
  ruler();
  $('scroll').scrollLeft = (t / p.duration) * tracks.clientWidth - $('scroll').clientWidth / 2;
};
function adjustZoom(delta) {
  const z = $('zoom');
  z.value = +z.value + delta;
  z.oninput();
}
action('lessZoom', () => adjustZoom(-0.5));
action('moreZoom', () => adjustZoom(0.5));
action('fit', () => {
  $('zoom').value = 1;
  $('zoom').oninput();
});
// The waveform also changes when just the audio row is resized.
new ResizeObserver(() => {
  if (ready) TimelineUI.waveform(media, p.duration);
}).observe($('wave'));
function pos(e) {
  const c = $('stage'),
    r = c.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height];
}
function hit(e) {
  if (Model.coverAt(p, t)) return null;
  const [x, y] = pos(e),
    c = $('stage'),
    boxes = Stage.layout(c, p, t);
  const inside = (b) => b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  const underPointer = (box, k) => !lyricStyle(k).hidden && active(count() + k)?.text && inside(box);
  const track = selectedLayer === 'lyric' && underPointer(boxes.lyrics[lyricIndex], lyricIndex)
    ? lyricIndex : boxes.lyrics.findLastIndex(underPointer);
  if (track >= 0) return { type: 'lyric', track, box: boxes.lyrics[track] };
  for (const type of ['names', 'harmonies', 'avatars']) {
    // A harmony's transparent square corners can overlap the main portrait.
    const i = boxes[type].findLastIndex((box, index) => {
      if (!inside(box)) return false;
      const singer = p.people[index];
      if (type === 'names') return !!singer.name && !!singer.nameOpacity;
      const portrait = type === 'harmonies' ? singer.harmony : singer;
      const r = box.w / 2;
      return !!portrait.opacity && (x - box.x - r) ** 2 + (y - box.y - r) ** 2 <= r ** 2;
    });
    if (i >= 0) return { type, i, box: boxes[type][i] };
  }
  if (inside(boxes.band) && p.band.opacity) return { type: 'band', box: boxes.band };
  return null;
}
function showSelection() {
  const layer = selectedLayer;
  let box = null;
  const rings = $('groupRings');
  rings.replaceChildren();
  $('selection').style.clipPath = '';
  if (!playing && ready && layer && !Model.coverAt(p, t)) {
    const layout = Stage.layout($('stage'), p, t);
    const b = layer === 'lyric' ? layout.lyrics[lyricIndex] : layout[layer];
    box = Array.isArray(b) ? b[person] : b;
    const ids = Group.ids();
    if (layer === 'avatars') cutHarmony($('selection'), layout, person);
    if (ids.length > 1 && (layer === 'avatars' || layer === 'harmonies' || Group.hasRange())) {
      if (!ids.includes(row) || isLyricRow(row)) box = null;
      for (const i of ids) {
        const type = isHarmony(i) ? 'harmonies' : 'avatars';
        if (type === layer && owner(i) === person && box) continue;
        const rect = layout[type][owner(i)];
        if (!rect) continue;
        const ring = el('div', 'otherPick');
        ring.dataset.layer = type;
        outline({ type, box: rect }, ring);
        if (type === 'avatars') cutHarmony(ring, layout, owner(i));
        rings.append(ring);
      }
    }
    if (layer === 'lyric' && !active(lyricRow())?.text && !(Group.hasRange() && ids.length > 1)) {
      box = Stage.lyricFrame($('stage'), p, t, lyricIndex).box;
    }
    if (layer === 'lyric' && lyricStyle().hidden) box = null;
    if (layer === 'band' && !p.band.opacity) box = null;
  }
  $('selection').dataset.layer = layer || '';
  $('selection').classList.toggle('fullBand', layer === 'band' && p.band.fullWidth);
  outline(box ? { type: layer, box } : null, $('selection'));
}
// Leave the actual harmony portrait visible where it overlaps a singer's ring.
function cutHarmony(ring, layout, i) {
  const harmony = layout.harmonies[i];
  const main = layout.avatars[i];
  if (!main || !harmony) return;
  const k = $('stage').clientWidth / $('stage').width;
  const r = (harmony.w * k) / 2 + 2;
  const x = (harmony.x - main.x) * k + (harmony.w * k) / 2;
  const y = (harmony.y - main.y) * k + (harmony.h * k) / 2;
  ring.style.clipPath = `path(evenodd, "M-12 -12 H${main.w * k + 12} V${main.h * k + 12} H-12 Z M${x - r} ${y} a${r} ${r} 0 1 0 ${r * 2} 0 a${r} ${r} 0 1 0 ${-r * 2} 0 Z")`;
}
function outline(item, hi = $('highlight')) {
  const c = $('stage');
  if (!item || playing) {
    hi.hidden = true;
    return;
  }
  const b = item.box,
    k = c.clientWidth / c.width;
  hi.hidden = false;
  Object.assign(hi.style, {
    left: c.offsetLeft + k * b.x + 'px',
    top: c.offsetTop + k * b.y + 'px',
    width: k * b.w + 'px',
    height: k * b.h + 'px',
    borderRadius: ['avatars', 'harmonies'].includes(item.type) ? '50%' : '2px',
  });
}
const stage = $('stage');
// A highlighted track alone is never permission to delete its owner. Keep
// the actual object so undo, reopening and row reindexing cannot retarget it.
let canvasPortrait = null;
function focusPortrait() {
  stage.focus({ preventScroll: true });
  canvasPortrait = rowInfo(row);
}
stage.onblur = () => { canvasPortrait = null; };
const selection = $('selection');
for (const handle of $$('#selection [data-corner]')) {
  handle.title = '拖动拉伸，按住 Shift 保持比例。底层横跨全宽时只调整高度。';
  handle.onpointerdown = (e) => {
    if (e.button !== 0 || !['lyric', 'band'].includes(selectedLayer) || working || drag || focusItem || playing) return;
    e.preventDefault();
    const target = selectedLayer === 'band' ? p.band : canvasLyricStyle();
    if (selectedLayer === 'lyric' && locked(lyricRow()) && target !== lyricStyle()) return TrackLocks.warning(lyricRow());
    document.activeElement?.blur();
    editingNode = null;
    focusItem = {
      id: e.pointerId,
      before: Model.copy(p),
      target,
      original: { ...target },
      start: pos(e),
      handle,
      band: selectedLayer === 'band',
      frame: selectedLayer === 'band' ? { box: Stage.layout(stage, p, t).band, region: true }
        : Stage.lyricFrame(stage, p, t, lyricIndex),
    };
    handle.classList.add('dragging');
    stage.style.cursor = getComputedStyle(handle).cursor;
    stage.setPointerCapture(e.pointerId);
    outline(null);
  };
}
function stretchLyrics(g, e, x, y) {
  const dx = x - g.start[0], dy = y - g.start[1];
  if (!g.moved && Math.hypot(dx, dy) * stage.clientWidth / stage.width < 1) return;
  const { original } = g;
  const widthFixed = g.band && original.fullWidth;
  const next = Model.resizeLyric(original, g.frame, stage, g.handle.dataset.corner,
    widthFixed ? 0 : dx, dy, e.shiftKey && !widthFixed);
  if (g.band) {
    if ('height' in next) { next.h = next.height; delete next.height; }
    if ('width' in next) { next.w = next.width; delete next.width; }
  }
  g.moved = Object.keys(next).some((key) => next[key] !== original[key]);
  Object.assign(g.target, original, next);
  const { width, height, stretchX, stretchY } = g.target;
  const labels = g.band ? [Model.bandRegion(p.band).w, p.band.h] : g.frame.region ? [width, height] : [stretchX, stretchY];
  selection.dataset.size = labels.map((n) => Number(n.toFixed(1)) + '%').join(' × ');
  for (const update of bindings) update();
  paint(true);
}
function cancelCanvasDrag() {
  const g = focusItem;
  if (!g) return;
  Object.assign(g.handle ? g.target : g.o, g.original);
  g.moved = false;
  g.cancelled = true;
  for (const update of bindings) update();
  paint(true);
  if (stage.hasPointerCapture(g.id)) stage.releasePointerCapture(g.id);
  finishCanvasDrag(g.id);
}
window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !focusItem) return;
  event.preventDefault();
  event.stopPropagation();
  cancelCanvasDrag();
}, true);
stage.onpointercancel = cancelCanvasDrag;
stage.onpointerdown = selection.onpointerdown = (e) => {
  const fromFrame = e.currentTarget === selection;
  if (fromFrame && (e.target !== selection || selectedLayer !== 'lyric')) return;
  if (e.button !== 0 || working || focusItem || drag) return;
  // Finish an inspector time edit before switching its row and fields.
  document.activeElement?.blur();
  canvasPortrait = null;
  pause();
  if (Model.coverAt(p, t)) return openCovers();
  // The entire selection moves the selected track, even between cues or
  // directly over an avatar, a different lyric, or the backing band.
  const frame = fromFrame ? Stage.lyricFrame(stage, p, t, lyricIndex) : null;
  const item = frame ? { type: 'lyric', track: lyricIndex, box: frame.box } : hit(e);
  if (!item) {
    tab('scene');
    selectedLayer = null;
    showSelection();
    return;
  }
  if (item.type === 'avatars' || item.type === 'harmonies') {
    Group.reset();
    choose(item.type === 'harmonies' ? harmonyRow(item.i) : item.i, null);
    revealRow(row);
    focusPortrait();
  } else if (item.type === 'names') selectRow(item.i);
  else if (item.type === 'lyric') {
    const id = count() + item.track;
    if (locked(id) && active(id)?.layout) return TrackLocks.warning(id);
    if (!frame?.region) choose(id, active(id), false, true);
    revealRow(id);
  } else if ($('scene').hidden) {
    selectRow(lyricRow());
    $('bandPanel').open = true;
    $('bandPanel').scrollIntoView({ block: 'nearest' });
  }
  if (item.type === 'names') $('nameStyles').parentElement.open = true;
  selectedLayer = item.type;
  showSelection();
  outline(null);
  const o = item.type === 'lyric' ? canvasLyricStyle() : item.type === 'harmonies' ? who().harmony :
    item.i !== undefined ? who() : p.band;
  const keys = ['names', 'harmonies'].includes(item.type) ? ['dx', 'dy'] : ['x', 'y'];
  focusItem = {
    item,
    id: e.pointerId,
    before: Model.copy(p),
    o,
    original: { ...o },
    keys,
    initial: keys.map((k) => o[k]),
    start: pos(e),
  };
  if (item.type === 'lyric' && item.box) {
    focusItem.initial = [
      (item.box.x + item.box.w / 2) / stage.width * 100,
      (item.box.y + item.box.h / 2) / stage.height * 100,
    ];
  }
  stage.setPointerCapture(e.pointerId);
};
stage.onpointermove = (e) => {
  const g = focusItem;
  if (!g) {
    if (Model.coverAt(p, t)) {
      stage.style.cursor = 'pointer';
      return outline(null);
    }
    const item = hit(e);
    stage.style.cursor = item?.type === 'band' && p.band.fullWidth ? 'ns-resize' : item ? 'move' : 'default';
    outline(item);
    return;
  }
  if (e.pointerId !== g.id || g.cancelled) return;
  const [x, y] = pos(e);
  if (g.handle) return stretchLyrics(g, e, x, y);
  const delta = [((x - g.start[0]) / stage.width) * 100, ((y - g.start[1]) / stage.height) * 100];
  if (g.item.type === 'band' && p.band.fullWidth) delta[0] = 0;
  if (!g.moved && Math.abs(delta[0]) + Math.abs(delta[1]) < 0.4) return;
  g.moved = true;
  if (g.item.type === 'lyric') g.o.freeX = true;
  for (let i = 0; i < 2; i++) {
    const isName = ['names', 'harmonies'].includes(g.item.type);
    g.o[g.keys[i]] = clamp(round(g.initial[i] + delta[i]), isName ? -100 : 0, 100);
  }
  for (const fn of bindings) fn();
  paint(true);
  outline(null);
};
stage.onpointerleave = () => outline(null);
function finishCanvasDrag(pointerId) {
  if (focusItem?.id !== pointerId) return;
  if (focusItem.handle) {
    focusItem.handle.classList.remove('dragging');
    delete selection.dataset.size;
    stage.style.cursor = 'default';
  }
  if (focusItem.moved) remember(focusItem.before);
  focusItem = null;
  outline(null);
}
stage.onpointerup = (e) => {
  if (focusItem?.id !== e.pointerId) return;
  stage.onpointermove(e);
  finishCanvasDrag(e.pointerId);
};
stage.onlostpointercapture = (e) => finishCanvasDrag(e.pointerId);
function openCovers(side = Model.coverAt(p, t)?.side || 'intro') {
  if (!ready || working || drag || hasDialog()) return;
  pause();
  CoverEditor.open({
    project: p,
    previous: t,
    media,
    imageSource,
    side,
    commit(draft, side, still) {
      remember();
      p = draft;
      if (p[side].enabled) seek(side === 'intro' && !Model.coverMotions(p, side).length ? 0 : still);
      refreshAll();
      note('片头片尾设置已应用');
    },
  });
}
for (const button of ['editCovers', 'coverTrackHead', 'editCardHere']) action(button, () => openCovers());
for (const bar of $$('#coverTrack button'))
  bar.onclick = (e) => {
    if (!e.detail) openCovers(bar.dataset.cover);
  };
action('enlarge', () => {
  const large = document.querySelector('main').classList.toggle('large');
  $('enlarge').textContent = large ? '退出放大' : '放大预览';
  $('enlarge').dataset.icon = large ? 'arrows-minimize' : 'arrows-maximize';
  fitStage();
});
action('resetLayout', () => {
  remember();
  Model.resetLayout(p);
  sync();
  paint(true);
});
trackInput($('ratio'), (ratio) => {
  p.ratio = ratio;
  fitStage();
});
function setDuration(value) {
  const x = round(value);
  if (!Number.isFinite(x) || x < 0.1 || x > 86400) {
    sync();
    return note('时长范围为 0.1 至 86400 秒。');
  }
  if (x === p.duration) return;
  pause();
  remember();
  Group.reset();
  ClipSelection.reset();
  p.duration = x;
  seek(Math.min(x, t));
  if (selected()?.a >= x) idx = -1;
  refreshAll();
}
$('duration').addEventListener('blur', () => setDuration(Workspace.parseTime($('duration').value)));
action('follow', () => setDuration(media.duration));
async function imageSource(file, isBg) {
  if (file.size > 45 * 1024 * 1024) throw Error('单张图片请控制在 45 MB 内。');
  const pic = await createImageBitmap(file);
  const limit = isBg ? 4096 : 1280,
    k = Math.min(1, limit / Math.max(pic.width, pic.height));
  const c = el('canvas');
  c.width = Math.max(1, Math.round(pic.width * k));
  c.height = Math.max(1, Math.round(pic.height * k));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(pic, 0, 0, c.width, c.height);
  pic.close();
  return c.toDataURL('image/webp', 0.96);
}
let target = 0;
function pickImage(n) {
  target = n;
  $('img').multiple = n === 'multi';
  $('img').click();
}
action('avatar', () => pickImage(person));
action('multi', () => pickImage('multi'));
action('importFaces', () => pickImage('multi'));
action('background', () => pickImage(-1));
async function updateArt(next) {
  await Stage.prepare(next);
  remember();
  const changed = next.people.length !== count();
  p = next;
  if (changed) {
    Group.reset();
    ClipSelection.reset();
    selectedLayer = 'avatars';
    marker = null;
    row = person = 0;
    idx = -1;
    tab('people');
  }
  refreshAll();
}
$('img').onchange = async (e) =>
  guard(async () => {
    try {
      const files = [...e.target.files],
        n = target;
      e.target.value = '';
      if (!files.length) return;
      if (files.length > Model.MAX_PEOPLE) throw Error('单次最多支持 ' + Model.MAX_PEOPLE + ' 张头像。');
      pause();
      const q = Model.copy(p);
      if (n === 'multi' && files.length > count()) Model.resize(q, files.length, $('autoLayout').checked);
      if (n === 'band') {
        q.band.image = await imageSource(files[0], true);
        if (!q.band.opacity) q.band.opacity = q.band.savedOpacity;
        selectedLayer = 'band';
      } else if (n === 'harmony') {
        q.people[person].harmony.art = await imageSource(files[0], false);
        selectedLayer = 'harmonies';
      } else if (n === -1)
        Object.assign(q, { background: await imageSource(files[0], true), bgZoom: 100, bgX: 0, bgY: 0 });
      else
        for (const [i, file] of files.entries())
          Object.assign(q.people[n === 'multi' ? i : n], {
            art: await imageSource(file, false),
            ...(n === 'multi' ? { name: Model.avatarName(file.name, i) } : {}),
            zoom: 100,
            panX: 0,
            panY: 0,
          });
      await updateArt(q);
      note(n === 'multi' ? '已更新 ' + files.length + ' 位歌手的头像和姓名，可撤销。' : '图片已替换');
    } catch (err) {
      fail(err);
    }
  });
action('defaultArt', () => {
  const q = Model.copy(p);
  Object.assign(q.people[person], { art: Stage.defaults().avatars[person % 8], zoom: 100, panX: 0, panY: 0 });
  return updateArt(q);
});
action('original', () => {
  const q = Model.copy(p);
  Object.assign(q, { background: Stage.defaults().background, bgZoom: 100, bgX: 0, bgY: 0 });
  return updateArt(q);
});
action('importLrc', () => $('lrc').click());
$('lrc').onchange = async (e) => {
  try {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (locked(lyricRow())) return TrackLocks.warning(lyricRow());
    if (f.size > 3 * 1024 * 1024) throw Error('歌词文件过大。');
    const data = await f.arrayBuffer();
    let raw;
    try {
      raw = new TextDecoder('utf-8', { fatal: true }).decode(data);
    } catch {
      raw = new TextDecoder('gb18030').decode(data);
    }
    const lines = Model.parseLrc(raw, p.duration);
    if (lines.length > 15000 || !lines.length)
      throw Error('请使用带时间标签的 LRC 歌词，确认时间在项目时长范围内。');
    if (listFor(lyricRow()).length && !(await Prompts.confirm({
      icon: 'subtitles', title: lyricCount() > 1 ? '替换「' + display(lyricRow()) + '」的歌词？' : '替换现有歌词？', detail: f.name,
      message: '用导入的 ' + lines.length + ' 句歌词替换当前的 ' + listFor(lyricRow()).length + ' 句和对应时间。',
      hint: '其他歌词轨和亮起区间不变，可以撤销本次替换。', ok: '替换歌词',
    }))) return;
    pause();
    remember();
    lyricStyle().fx ??= Model.lyricEffects({});
    listFor(lyricRow()).splice(0, listFor(lyricRow()).length, ...lines);
    chooseAt(lyricRow(), lines[0]);
    revealRow(lyricRow());
    note('已导入 ' + lines.length + ' 句歌词');
  } catch (err) {
    fail(err);
  }
};

async function replaceProject(q, data, sound, changed = false, preserveHistory = false) {
  pause();
  ready = false;
  media?.dispose();
  media = sound;
  bytes = data;
  p = q;
  lyricIndex = 0;
  localType = false;
  Group.reset();
  ClipSelection.reset();
  t = 0;
  idx = -1;
  row = person = 0;
  selectedLayer = count() ? 'avatars' : null;
  marker = null;
  editingNode = null;
  if (!preserveHistory) {
    past = [];
    future = [];
  }
  tab('people');
  $('scroll').scrollTop = 0;
  $('zoom').value = 1;
  tracks.style.width = '100%';
  $('scroll').scrollLeft = 0;
  ready = true;
  modified(changed);
  refreshAll();
}
async function canSwitchProject(action) {
  pause();
  Timing.finish();
  if (!dirty) return true;
  const answer = await Prompts.ask({
    kind: 'switch', icon: 'device-floppy', danger: true, title: '放弃未保存的修改？',
    message: action + '前，可以先保存当前工程。选择放弃会丢失上次保存后的修改。',
    detail: p.title || '未命名工程', ok: '放弃并继续', extra: '保存并继续',
  });
  if (answer === 2) return !!(await save(false, false)) && !dirty;
  return answer === 1;
}
async function chooseNewFile(q, audio = null) {
  const dest = await desktop.save({ project: Model.portable(q), audio, as: true, create: true, template: false });
  if (dest) q.title = dest.split(/[\\/]/).pop().replace(/\.escproj$/i, '').slice(0, 70);
  return dest;
}
action('new', async () => {
  if (await canSwitchProject('新建工程')) ProjectFiles.showStart(false);
});
action('load', async () => {
  pause();
  Timing.finish();
  const file = await desktop.audio();
  if (!file) return;
  let separate = false;
  if (allRows().some((i) => listFor(i).length) || media) {
    const answer = await Prompts.ask({
      kind: 'audio', icon: 'music-plus', title: '导入新歌曲？', detail: file.name,
      message: '保留画面、头像和姓名，清空歌词和亮起区间。视频时长会跟随新歌曲。' +
        (allRows().some(locked) ? '已锁定的轨道也会清空并解锁。' : ''),
      hint: '导入后可撤销。保存或自动保存会更新当前文件，要保留原文件请选择“另存为新工程”。',
      ok: '导入歌曲', extra: '另存为新工程',
    });
    if (!answer) return;
    separate = answer === 2;
  }
  const next = await Soundtrack.load(file.bytes, file.name);
  try {
    if (next.duration < 0.1 || next.duration > 86400) throw Error('请选择 0.1 秒至 24 小时的音频。');
    const q = Model.copy(p);
    if (separate) q.title = file.name.replace(/\.[^.]+$/, '').slice(0, 70);
    q.duration = round(next.duration);
    q.audioName = file.name;
    for (const { style } of Model.lyricTracks(q)) style.fx ??= Model.lyricEffects({});
    Model.clearTiming(q);
    const dest = separate ? await chooseNewFile(q, file.bytes) : null;
    if (separate && !dest) return;
    remember();
    await replaceProject(q, file.bytes, next, !separate, true);
    if (dest) ProjectFiles.attach(dest, '工程已创建');
    note('已导入歌曲，时长 ' + fmt(q.duration, 2));
  } finally {
    if (media !== next) next.dispose();
  }
});
async function openProject(queued = false) {
  if (!(await canSwitchProject('打开其他工程'))) return;
  const file = await desktop.open(queued);
  if (!file) return;
  const q = Model.parse(file.project);
  if (file.template) {
    Model.clearTiming(q);
    q.audioName = '';
    q.duration = 120;
    q.title = '新建工程';
  }
  if (Boolean(q.audioName) !== Boolean(file.audio?.length)) throw Error('工程音频不完整。');
  let sound, missingFonts;
  try {
    await Stage.prepare(q);
    missingFonts = await FontLibrary.restore(q);
    sound = file.audio?.length ? await Soundtrack.load(file.audio, q.audioName) : null;
    // Templates are read-only sources for a separate project.
    const dest = file.template ? await chooseNewFile(q) : await desktop.accept();
    if (!dest) return;
    await replaceProject(q, file.audio, sound);
    ProjectFiles.attach(dest, file.template ? '工程已创建' : '工程已打开');
  } finally {
    if (p !== q) {
      sound?.dispose();
      await Stage.prepare(p);
      paint(true);
    }
  }
  $('projectStart').close();
  note(
    missingFonts.length
      ? '有缺失字体，暂用备用字形。请在字体库下载或导入：' + missingFonts.join('、')
      : file.template
        ? '已从模板新建工程，请导入新歌曲。'
        : '工程已打开'
  );
}
action('open', () => openProject());
async function save(as, template) {
  pause();
  await ProjectFiles.wait();
  Timing.finish();
  const version = ProjectFiles.revision();
  const q = Model.copy(p);
  if (template) {
    q.audioName = '';
    q.title = q.people.length + '人排版模板';
    q.duration = 120;
    Model.clearTiming(q);
  }
  const file = await desktop.save({
    project: Model.portable(q),
    audio: template ? null : bytes,
    as,
    template,
  });
  if (file) {
    if (!template) ProjectFiles.saved(file, version, false);
    note((template ? '模板已保存，未包含音频与时间轴。' : '工程已保存。') + file);
  }
  return file;
}
desktop.onQuestion(async (options) => {
  if (options.kind === 'exit') {
    await ProjectFiles.wait();
    if (!dirty) return 2;
  }
  const canSave = options.kind === 'exit' && !working && !drag && !focusItem && !hasDialog();
  if (canSave) pause();
  const answer = await Prompts.ask(canSave ? { ...options, extra: '保存并退出' } : options);
  if (canSave && answer === 2) {
    try {
      await guard(() => save(false, false));
      return dirty ? 0 : 2;
    } catch (error) {
      fail(error);
      return 0;
    }
  }
  return answer;
});
action('save', () => save(false, false));
action('saveAs', () => save(true, false));
action('template', () => save(true, true));
action('help', () => $('guide').showModal());
action('updates', () => desktop.updates());
for (const btn of $$('[data-close]')) btn.onclick = () => btn.closest('dialog').close();
function exportSize() {
  const ratio = $('exportRatio').value;
  return Model.size(ratio === 'project' ? p.ratio : ratio, +$('res').value);
}
function summary() {
  const [w, h] = exportSize(),
    allowed = ExportProfiles.fpsList(w, h);
  const fps = allowed.includes(+$('fps').value) ? +$('fps').value : 30;
  if ($('fps').dataset.list !== allowed.join(',')) {
    $('fps').replaceChildren(...allowed.map((n) => new Option(n + ' FPS', n)));
    $('fps').dataset.list = allowed.join(',');
  }
  $('fps').value = String(fps);
  const bitrate = ExportProfiles.kbps(w, h, $('quality').value);
  const webm = $('format').value === 'webm';
  const aspect = $('exportRatio').value === 'project' ? p.ratio : $('exportRatio').value;
  $('outputAspect').textContent =
    (aspect === '256:135' ? '8K DCI' : aspect) + ' · ' + (webm ? 'WebM' : $('format').value.toUpperCase());
  $('outputName').textContent = $('outputName').title = p.title || '未命名工程';
  $('outputDuration').textContent = Workspace.timeCode(p.duration);
  $('bitrate').textContent =
    (webm ? '视频目标 ' : '视频 ') + bitrate.toLocaleString('en-US') + ' kbps　·　音频 320 kbps';
  $('rateTips').textContent =
    (webm ? 'WebM 使用可变码率，静态画面实际码率可能较低。' : '') +
    (allowed.at(-1) === 30 ? '8K 最高 30 FPS，建议预留充足内存与磁盘空间。' : '4K 及以下最高 120 FPS。');
  const megabytes = ((bitrate + 320) * p.duration) / 8000;
  const size = el('strong');
  size.textContent =
    '约 ' + (megabytes >= 1000 ? (megabytes / 1000).toFixed(2) + ' GB' : Math.ceil(megabytes) + ' MB');
  $('videoInfo').replaceChildren(
    w + ' × ' + h,
    el('i'),
    fps + ' FPS',
    el('i'),
    fmt(p.duration, 2),
    el('i'),
    size
  );
  $('audioInfo').textContent =
    (media
      ? p.muted || !p.volume
        ? '静音导出'
        : '音量 ' +
          p.volume +
          '%' +
          (p.duration > media.duration + 0.001 ? ' · 尾段静音' : '') +
          (p.volume > 100 ? ' · 放大可能失真' : '')
      : '无音频，将配静音轨') + '　·　48,000 Hz 立体声';
}
function resolutions() {
  const choice = $('exportRatio').value,
    ratio = choice === 'project' ? p.ratio : choice;
  const dci = ratio === '256:135';
  const old = $('res').value;
  const sizes = dci ? [4320] : [720, 1080, 1440, 2160, 4320];
  $('res').replaceChildren(
    ...sizes.map((n) => {
      const [w, h] = Model.size(ratio, n);
      const label = dci ? '8K DCI' : n === 4320 ? '8K' : n === 2160 ? '4K' : n + 'p';
      return new Option(
        w + ' × ' + h + '　' + label + ([1920, 3840].includes(w) && ratio === '16:9' ? ' · 推荐' : ''),
        n
      );
    })
  );
  $('res').value = String(sizes.includes(+old) ? old : dci ? 4320 : 1080);
  const c = $('mini');
  [c.width, c.height] = Model.size(ratio, 420);
  Stage.draw(c, p, t);
  summary();
}
action('export', async () => {
  pause();
  if (FontLibrary.missing(p).length) {
    const absent = await FontLibrary.restore(p);
    sync();
    paint(true);
    if (absent.length && !(await Prompts.confirm({
      icon: 'typography', title: '使用备用字体导出？',
      message: '下列字体暂不可用。继续导出将使用备用字体，字形和换行可能改变。',
      detail: absent.join('、'), ok: '继续导出',
    }))) return;
  }
  $('exportRatio').value = 'project';
  $('exportRatio').options[0].textContent = '跟随工程 · ' + p.ratio;
  resolutions();
  $('exportDlg').showModal();
});
$('exportRatio').onchange = resolutions;
for (const id of ['fps', 'res', 'quality', 'format']) $(id).onchange = summary;
function percent(n, s) {
  $('progressTitle').textContent = s;
  $('progress').value = n;
  $('percent').textContent = Math.floor(n * 100) + '%';
}
desktop.progress((f) => percent(0.25 + f * 0.75, '正在编码视频'));
let cancelled = false;
$('progressDlg').oncancel = (e) => e.preventDefault();
action('cancel', async () => {
  cancelled = true;
  $('cancel').disabled = true;
  await desktop.cancel();
});
action('locate', async () => {
  await desktop.reveal();
  $('result').close();
});
action('render', async () => {
  if (working) return;
  const fps = +$('fps').value,
    format = $('format').value,
    quality = $('quality').value;
  working = true;
  cancelled = false;
  $('render').disabled = true;
  const c = el('canvas');
  try {
    const [width, height] = exportSize();
    const ok = await desktop.begin({
      width,
      height,
      format,
      fps,
      quality,
      title: p.title,
      duration: p.duration,
      volume: p.muted ? 0 : p.volume,
      audio: bytes,
    });
    if (!ok) return;
    $('exportDlg').close();
    $('cancel').disabled = false;
    $('progressDlg').showModal();
    percent(0, '正在绘制画面');
    [c.width, c.height] = [width, height];
    await Stage.prepare(p);
    const frames = Model.changes(p, fps);
    for (const [i, start] of frames.entries()) {
      if (cancelled) break;
      Stage.draw(c, p, start / fps + 1e-9);
      const data = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
      if (cancelled) break;
      if (!data) throw Error('画帧生成失败，请降低分辨率。');
      await desktop.frame(start, new Uint8Array(await data.arrayBuffer()));
      percent(((i + 1) / frames.length) * 0.25, '正在绘制画面　' + (i + 1) + ' / ' + frames.length);
    }
    if (cancelled) {
      await desktop.cancel();
      note('已取消导出');
      return;
    }
    percent(0.25, '正在编码视频');
    const location = await desktop.finish();
    $('progressDlg').close();
    $('filename').textContent = location;
    $('result').showModal();
  } catch (e) {
    await desktop.cancel().catch(() => {});
    $('progressDlg').close();
    if (cancelled) note('已取消导出');
    else fail(e);
  } finally {
    c.width = 1;
    c.height = 1;
    $('progressDlg').close();
    working = false;
    $('render').disabled = false;
  }
});
Shortcuts.init({
  cancelInputUndo: Timing.cancelInputUndo,
  blocked: () => working || !ready || $('timeline').inert || !!focusItem || !!drag || TrackHeights.busy(),
  run(id) {
    if (id === 'drop' && document.activeElement === stage && selectedLayer !== 'lyric' && !ClipSelection.enabled()) {
      if (canvasPortrait && canvasPortrait === rowInfo(row) && !selection.hidden &&
          selectedLayer === (isHarmony(row) ? 'harmonies' : 'avatars')) {
        return removePortrait(isHarmony(row), true).catch(fail);
      }
      return;
    }
    if (id === 'lyrics') return selectRow(lyricRow());
    if (id === 'previous' || id === 'next') {
      const order = allRows();
      return selectRow(order[clamp(order.indexOf(row) + (id === 'next' ? 1 : -1), 0, order.length - 1)]);
    }
    if (id === 'zoomIn' || id === 'zoomOut') {
      return adjustZoom(id === 'zoomIn' ? 0.5 : -0.5);
    }
    const delta = { back: -1, forward: 1, stepBack: -0.1, stepForward: 0.1 }[id];
    if (delta) {
      pause();
      seek(t + delta);
      followPlayhead();
      return;
    }
    $(id)?.click();
  },
});
Workspace.init({
  onTheme: ruler,
  duration: () => p.duration,
  blocked: () => working || !ready || !!focusItem || !!drag || TrackHeights.busy(),
  seekBy(delta) {
    pause();
    seek(t + delta);
    followPlayhead();
  },
});
new ResizeObserver(() => {
  fitStage();
  ruler();
}).observe($('screen'));
(async () => {
  $('highlight').hidden = true;
  const info = await desktop.info();
  $('version').textContent = 'v' + info.version;
  if (info.preview) {
    document.title = '各唱各挑战 试用版';
    $('checkStatus').textContent = '本地试用版';
    $('checkPath').textContent = '试用版与正式版可同时安装，字体、快捷键和主题设置分别保存在本机。';
  }
  await Promise.all([Stage.prepare(p), FontLibrary.loadAll()]);
  ready = true;
  tab('people');
  refreshAll();
  await ProjectFiles.init();
  for (const panel of $$('body > [inert]')) panel.inert = false;
  if (!checkingVersion && !lastVersionCheck) scheduleVersionCheck(1400);
})().catch(fail);

let checkingVersion = false,
  updating = false,
  versionCheckTimer,
  lastVersionCheck = '',
  updateRoute = '';
const updateDialog = $('updateDlg');
const checkButtons = [$('checkTop'), $('checkUpdates')];
function setChecking(active) {
  checkingVersion = active;
  for (const button of checkButtons) {
    button.disabled = active;
    button.textContent = active ? '正在检查…' : '检查更新';
  }
}
function scheduleVersionCheck(delay, retry = false) {
  clearTimeout(versionCheckTimer);
  versionCheckTimer = setTimeout(() => checkNewVersion(false, retry).catch(fail), delay);
}
function checkStatus(state, message, route = '') {
  $('checkStatus').dataset.state = state;
  $('checkStatus').textContent = message;
  $('checkDetails').textContent =
    state === 'checking'
      ? route || '正在连接 GitHub…'
      : ['上次检查 ' + lastVersionCheck, route].filter(Boolean).join('  ·  ');
}
async function waitForUpdateDialog() {
  if ($('guide').open) $('guide').close();
  while (!ready || document.querySelector('dialog[open]:not(#projectStart)') || working || drag || focusItem)
    await new Promise((resolve) => setTimeout(resolve, 500));
}
async function showCheckResult() {
  await waitForUpdateDialog();
  const state = $('checkStatus').dataset.state;
  const retry = state === 'unavailable';
  $('currentDlg').dataset.state = state;
  $('currentTitle').textContent = retry
    ? '无法检查更新'
    : state === 'current'
      ? '已是最新版本'
      : state === 'preview'
        ? '本地试用版'
        : '开发版';
  $('currentVersion').textContent = '各唱各挑战 ' + $('version').textContent;
  $('currentText').textContent =
    state === 'current' ? '没有需要下载的更新。下次启动时会自动检查。' : $('checkStatus').textContent;
  $('currentDetails').textContent = $('checkDetails').textContent;
  $('retryCheck').hidden = !retry;
  $('closeCurrent').textContent = retry ? '关闭' : '知道了';
  $('closeCurrent').classList.toggle('primary', !retry);
  $('currentDlg').showModal();
}
function showUpdateInfo(result) {
  updateRoute = result.route || '';
  $('updateTitle').textContent = '发现新版本 v' + result.version;
  $('updateRoute').textContent = updateRoute ? '版本来源 · ' + updateRoute : '';
  $('updateNotes').textContent = result.notes || '新版已发布。确认后软件将自动完成下载和安装。';
  $('updateTip').textContent = '当前版本 ' + $('version').textContent + '。确认后自动下载、安装并重启。';
  $('discardNotice').hidden = !dirty;
  $('discardUpdate').hidden = !dirty;
  $('later').textContent = '稍后提醒';
  $('later').disabled = false;
  $('acceptUpdate').hidden = false;
  $('acceptUpdate').textContent = dirty ? '保存并更新' : '立即更新';
  $('updateBar').hidden = true;
  updateDialog.showModal();
}
async function checkNewVersion(manual, retry = false) {
  if (checkingVersion || updating || updateDialog.open || $('currentDlg').open) return;
  clearTimeout(versionCheckTimer);
  setChecking(true);
  checkStatus('checking', retry ? '正在重新检查更新…' : '正在检查更新…');
  try {
    let r;
    try {
      r = await desktop.checkUpdates();
    } catch {
      r = { status: 'unavailable' };
    }
    lastVersionCheck = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    if (r.status === 'available') {
      checkStatus('available', '发现新版本 v' + r.version, r.route);
      await waitForUpdateDialog();
      pause();
      showUpdateInfo(r);
      return;
    } else if (r.status === 'current') {
      checkStatus('current', '已是最新版本 ' + $('version').textContent, r.route);
    } else if (r.status === 'preview') {
      checkStatus('preview', '此试用版单独安装，不会下载或安装正式版更新。请使用正式版接收自动更新。');
    } else if (r.status === 'development') {
      checkStatus('development', '开发版不检查更新。请使用 Setup 安装软件。');
    } else {
      // A manual check supersedes a pending automatic retry. Choosing “later”
      // never schedules an unsolicited second prompt in the same session.
      const willRetry = !manual && !retry && r.status === 'unavailable';
      const message = willRetry
        ? '暂时无法检查更新，30 秒后自动重试。'
        : '未能检查更新，可以继续编辑。请检查网络后重试。';
      checkStatus('unavailable', message, r.route);
      if (willRetry) scheduleVersionCheck(30000, true);
      if (!manual && !hasDialog() && !working) note(message);
    }
    if (manual) await showCheckResult();
  } finally {
    setChecking(false);
  }
}
for (const button of checkButtons) action(button.id, () => checkNewVersion(true));
action('retryCheck', () => {
  $('currentDlg').close();
  return checkNewVersion(true);
});
desktop.updateProgress(({ route, switching, percent, bytesPerSecond }) => {
  if (checkingVersion && route) {
    checkStatus('checking', '正在检查更新…', (switching ? '正在切换到 ' : '') + route);
    return;
  }
  if (!updating || $('later').disabled) return;
  if (route) updateRoute = route;
  $('updateRoute').textContent = updateRoute ? '下载线路 · ' + updateRoute : '自动选择下载线路';
  if (switching || !Number.isFinite(percent)) {
    $('updateBar').removeAttribute('value');
    $('updateTip').textContent = switching ? '正在切换下载线路…' : '正在连接下载线路…';
    return;
  }
  const progress = clamp(percent, 0, 100);
  const speed =
    Number.isFinite(bytesPerSecond) && bytesPerSecond > 0
      ? '　' + (bytesPerSecond / 1048576).toFixed(1) + ' MB/s'
      : '';
  $('updateBar').value = progress;
  $('updateTip').textContent = '下载进度 ' + Math.floor(progress) + '%' + speed;
});
updateDialog.oncancel = (e) => {
  if (updating) e.preventDefault();
};
action('later', async () => {
  if (!updating) {
    updateDialog.close();
    return;
  }
  $('later').disabled = true;
  $('updateTip').textContent = '正在取消下载…';
  await desktop.cancelUpdate();
});
action('acceptUpdate', () => startUpdate(false));
action('discardUpdate', () => startUpdate(true));
async function startUpdate(discard) {
  if (working || updating || !updateDialog.open) return;
  if (dirty && !discard) {
    await guard(() => save(false, false));
    if (dirty || !updateDialog.open) return;
  }
  working = true;
  updating = true;
  $('acceptUpdate').hidden = true;
  $('discardUpdate').hidden = true;
  $('discardNotice').hidden = true;
  $('later').textContent = '取消下载';
  $('updateTitle').textContent = '正在下载更新';
  updateRoute = '';
  $('updateRoute').textContent = '自动选择下载线路';
  $('updateTip').textContent = '正在连接下载线路…';
  $('updateBar').removeAttribute('value');
  $('updateBar').hidden = false;
  try {
    const done = await desktop.downloadUpdate(discard);
    if (!done || $('later').disabled) {
      updateDialog.close();
      checkStatus('available', '已取消下载，可再次检查更新。', updateRoute);
      note('已取消更新。下次启动时将重新检查。');
      return;
    }
    $('later').disabled = true;
    $('updateBar').value = 100;
    $('updateTitle').textContent = '即将重启';
    $('updateTip').textContent = '更新包已就绪，正在安装新版。';
    await desktop.installUpdate(discard);
    setTimeout(() => {
      if (updateDialog.open) {
        updateDialog.close();
        note('更新程序未能启动，请在“使用帮助”中重试。');
      }
    }, 9000);
  } catch (e) {
    updateDialog.close();
    checkStatus('unavailable', '未能完成更新。请重新检查更新。', updateRoute);
    throw e;
  } finally {
    working = false;
    updating = false;
  }
}
