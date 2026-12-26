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
const isHarmony = (i) => i > count();
const owner = (i) => (isHarmony(i) ? i - count() - 1 : i);
const harmonyRow = (i) => count() + 1 + i;
const listFor = (i) => (isHarmony(i) ? p.people[owner(i)]?.harmony?.clips : p.rows[i]);
function allRows() {
  const order = [count()];
  for (let i = 0; i < count(); i++) {
    order.push(i);
    if (p.people[i].harmony) order.push(harmonyRow(i));
  }
  return order;
}
function clearTiming(q) {
  q.rows = Array.from({ length: q.people.length + 1 }, () => []);
  for (const person of q.people) if (person.harmony) person.harmony.clips = [];
}
let p = Model.create(true),
  t = 72,
  row = 2,
  idx = 0,
  person = 2,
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
  editAt = 0,
  selectedLayer = 'avatars',
  transitioning = false,
  marker = null;
const selected = () => listFor(row)?.[idx];
const active = (i, v = t) => listFor(i)?.find((c) => c.a <= v && v < c.b);
const display = (i) =>
  isHarmony(i) ? p.people[owner(i)].harmony.name || '和声' : p.people[i]?.name || slot(i);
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
  const timer = setTimeout(() => {
    if (!$('busy').open) $('busy').showModal();
  }, 220);
  try {
    await fn();
  } finally {
    clearTimeout(timer);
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
  $('dirty').textContent = dirty ? '•' : '';
}
function snapshot(project = Model.copy(p)) {
  return {
    project,
    bytes,
    t,
    person,
    row,
    idx,
    selectedLayer,
    group: Group.snapshot(),
    panel: document.querySelector('[data-tab].active')?.dataset.tab || 'people',
  };
}
function remember(s = Model.copy(p)) {
  editingNode = null;
  past.push(snapshot(s));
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
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
}
async function undo(redo = false) {
  if (drag || focusItem || working) return;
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
    if (changeAudio) await desktop.forget();
    dest.push(snapshot());
    src.pop();
    if (changeAudio) {
      media?.dispose();
      media = sound;
      bytes = state.bytes;
    }
    p = state.project;
    Group.restore(state.group);
    ({ person, row, idx, selectedLayer } = state);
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
  $$('[data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === id);
    $(b.dataset.tab).hidden = b.dataset.tab !== id;
  });
}
function choose(i, c) {
  if (!listFor(i)) return;
  Group.focus(i);
  if (i !== row) marker = null;
  row = i;
  idx = listFor(i).indexOf(c);
  selectedLayer = i === count() ? 'lyric' : isHarmony(i) ? 'harmonies' : 'avatars';
  if (i !== count()) {
    person = owner(i);
    tab('people');
  } else tab('lyrics');
  sync();
  drawRows();
  paint(true);
}
function selectRow(i) {
  if (!count() && i !== count()) {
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
  const item = $('members').children[owner(i)],
    box = $('members');
  if (item) {
    if (item.offsetTop < box.scrollTop) box.scrollTop = item.offsetTop;
    if (item.offsetTop + item.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = item.offsetTop + item.offsetHeight - box.clientHeight;
  }
}
function trackInput(node, fn) {
  const end = () => {
    if (editingNode === node) editingNode = null;
  };
  const text = node.matches('textarea,input[type=text],input:not([type])');
  node.addEventListener('input', () => {
    const now = performance.now();
    if (editingNode !== node || (text && now - editAt > 700)) {
      remember();
      editingNode = node;
    }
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
    const target = () => getter(key);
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
        wrap.append(output);
      }
    }
    if (type !== 'range') wrap.classList.add('simple');
    $(id).append(wrap);
    const update = (v) => {
      output.textContent =
        (typeof v === 'number' ? Number(v.toFixed(2)) : v) + (key === 'fadeMs' ? ' ms' : '%');
    };
    bindings.push(() => {
      const obj = target();
      if (!obj) return;
      const v = obj[key];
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
      target()[key] = type === 'range' ? Number(v) : v;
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
  if (
    n < count() &&
    !confirm('将移除最后 ' + (count() - n) + ' 位歌手的头像、姓名、和声及亮起时段，确认继续？')
  )
    return;
  $('rosterDlg').close();
  await roster((q) => Model.resize(q, n, $('autoLayout').checked), n > count() ? count() : person);
});
action('addMember', () => roster((q) => Model.resize(q, count() + 1, $('autoLayout').checked), count()));
action('removeMember', async () => {
  if (!count() || !confirm('移除“' + display(person) + '”的头像、姓名和全部相关时间段？可撤销。')) return;
  await roster((q) => Model.remove(q, person, false), person);
});
action('arrange', () => roster((q) => Model.arrange(q), person));
action('addHarmony', () => roster((q) => Model.addHarmony(q, person), person, true));
action('removeHarmony', () => {
  if (confirm('移除此人的和声头像与和声时间段？可撤销。'))
    return roster((q) => (q.people[person].harmony = null), person);
});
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
// Position and font are shared. Per-cue overrides only affect appearance.
function lyricTarget(key) {
  if (row === count() && selected()?.style && ['color', 'stroke', 'strokeColor', 'opacity'].includes(key))
    return selected().style;
  return p.lyric;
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
controls('extraText', lyricTarget, [
  ['opacity', '不透明度', 0, 100],
  ['x', '水平位置', 0, 100, 0.1],
  ['y', '垂直位置', 0, 100, 0.1],
  ['stroke', '描边宽度', 0, 2, 0.05],
  ['strokeColor', '描边颜色', 'color'],
]);
controls('bandStyles', () => p.band, [
  ['opacity', '不透明度', 0, 100],
  ['w', '白底宽度', 1, 100],
  ['h', '白底高度', 1, 100],
  ['color', '白底颜色', 'color'],
  ['x', '水平位置', 0, 100, 0.1],
  ['y', '垂直位置', 0, 100, 0.1],
]);
controls('sceneStyles', () => p, [
  ['fog', '灰雾强度', 0, 100],
  ['fadeMs', '明暗过渡', 0, 800, 10],
  ['bgOpacity', '背景不透明度', 0, 100],
  ['bgZoom', '背景缩放', 100, 300],
  ['bgX', '背景横移', -100, 100],
  ['bgY', '背景纵移', -100, 100],
]);
function fontGallery(name) {
  const target = name ? who() : p.lyric,
    key = name ? 'nameFont' : 'font';
  const sample = (name ? who().name : selected()?.text || active(count())?.text)?.split('\n')[0];
  FontGallery.open({
    name,
    sample,
    family: target[key],
    apply(family) {
      if (target[key] !== family) {
        remember();
        target[key] = family;
      }
      selectedLayer = name ? 'names' : 'lyric';
      sync();
      paint(true);
    },
  });
}
action('nameLibrary', () => fontGallery(true));
action('lyricLibrary', () => fontGallery(false));
function editLyrics(art) {
  pause();
  const cue = row === count() ? selected() : null;
  LyricEffects.open({
    project: p,
    cue,
    time: t,
    art,
    apply(style, scope, overwrite) {
      remember();
      if (scope === 'cue') cue.style = style;
      else {
        Object.assign(p.lyric, style);
        if (overwrite) for (const clip of p.rows[count()]) delete clip.style;
      }
      selectedLayer = 'lyric';
      const fx = cue?.style?.fx || p.lyric.fx;
      const atEntrance = cue && fx && fx.motion !== 'karaoke' && Model.lyricProgress(cue, fx, t) < 0.15;
      if (cue && cue.a < p.duration && (active(count()) !== cue || atEntrance)) {
        seek((cue.a + Math.min(p.duration, cue.b)) / 2);
        followPlayhead();
      }
      sync();
      drawRows();
      paint(true);
      note(scope === 'cue' ? '已应用到选中这句' : overwrite ? '全曲歌词已统一样式' : '已更新全曲默认样式');
    },
  });
}
action('lyricEffects', () => editLyrics(false));
action('lyricArt', () => editLyrics(true));
action('inheritLyric', () => {
  if (row !== count() || !selected()?.style) return;
  remember();
  delete selected().style;
  sync();
  drawRows();
  paint(true);
});
let shapeKey = '';
function buildTracks() {
  const order = allRows(),
    key = order.join(',');
  if (key === shapeKey) return;
  shapeKey = key;
  $('members').replaceChildren();
  $$('#heads button:not(#coverTrackHead), #tracks .lane').forEach((e) => e.remove());
  for (const i of order) {
    const head = el('button');
    head.id = 'head' + i;
    if (i === count()) {
      head.className = 'words';
      head.textContent = '歌词';
    } else {
      if (!isHarmony(i)) {
        const member = el('button');
        member.append(el('img'));
        member.onclick = () => selectRow(i);
        $('members').append(member);
      } else head.className = 'harmonyHead';
      head.innerHTML = '<span class="slot"></span><img alt=""><b></b><span class="lamp"></span>';
      head.firstChild.textContent = isHarmony(i) ? '和' : slot(i);
      Group.decorate(head, i);
    }
    head.onclick = (e) => Group.headClick(e, i);
    $('heads').append(head);
    const lane = el('div', i === count() ? 'lane lyr' : isHarmony(i) ? 'lane harmonyLane' : 'lane');
    lane.id = 'lane' + i;
    lane.dataset.row = i;
    $('tracks').append(lane);
  }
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
    scroller.scrollTop += e.deltaY;
  },
  { passive: false }
);
function sync() {
  buildTracks();
  syncVolume();
  const c = selected(),
    isText = row === count();
  $('personCount').textContent = count() + ' 人';
  $('removeMember').disabled = !count();
  $('addMember').disabled = count() >= Model.MAX_PEOPLE;
  $('arrange').disabled = !count();
  $('personPanel').hidden = !count();
  $('noPeople').hidden = !!count();
  $('kind').textContent = isText ? '歌词区间' : isHarmony(row) ? '和声区间' : '亮起区间';
  $('measure').textContent = c ? round(c.b - c.a) + ' s' : '新建';
  $('who').hidden = isText;
  if (!isText) $('who').src = isHarmony(row) ? who().harmony.art : who().art;
  $('chooseName').textContent = isText ? '歌词' : display(row);
  $('slot').textContent = isText ? '单句' : slot(person) + (isHarmony(row) ? ' · 和声' : ' · 头像');
  $('lyricTimingTip').hidden = !isText;
  $('singerTimingTip').hidden = isText;

  const start = Math.min(t, Math.max(0, p.duration - 0.1));
  $('a').value = c?.a ?? round(start);
  $('b').value = c?.b ?? round(Math.min(p.duration, start + 5));
  $('apply').textContent = c ? '应用时间' : '添加区间';
  $('drop').disabled = !c;
  $('lyricScope').hidden = !(isText && c?.style);
  $('words').disabled = !(c && row === count());
  $('words').value = row === count() && c ? c.text : '';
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
    member.title = slot(i) + ' ' + display(i);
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
  $('duration').value = p.duration;
  $('song').textContent = p.audioName || '无声画面';
  $('song').title = p.audioName;
  $('songTime').textContent = media ? fmt(media.duration, 1) + '   /   本地音频' : '支持 MP3、WAV 等';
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
      } else selectRow(id === 'people' ? person : count());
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
  $('members').children[person].title = slot(person) + ' ' + display(person);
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
  if (row === count() && selected()) {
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
  $('time').textContent = fmt(t, 2);
  $('end').textContent = '/ ' + fmt(p.duration, 1);
  $('cursor').style.left = (t / p.duration) * 100 + '%';
  $('split').disabled = !Group.splitTargets(round(t)).length;
  const order = allRows(),
    indices = order.map((i) => listFor(i).findIndex((c) => t >= c.a && t < c.b));
  const cover = Model.coverAt(p, t);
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
    if (i !== count()) {
      const lit = indices[k] >= 0 || (isHarmony(i) && !listFor(i).length && !!active(owner(i)));
      $('head' + i).lastChild.classList.toggle('on', lit);
      if (lit) current.push(display(i));
    }
    const lane = $('lane' + i);
    lane.querySelector('.lit')?.classList.remove('lit');
    lane.querySelector('[data-idx="' + indices[k] + '"]')?.classList.add('lit');
  });
  $('now').textContent = cover
    ? cover.side === 'intro'
      ? '片头'
      : cover.black === 1
        ? '黑场'
        : '片尾'
    : current.length
      ? '亮起　' + current.join('、')
      : '全部蒙灰';
  $('now').classList.toggle('none', !current.length && !cover);
  if (cover) $('highlight').hidden = true;
  $('now').title = $('now').textContent;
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
function drawRows() {
  activeKey = '';
  allRows().forEach((i) => {
    const list = listFor(i);
    const lane = $('lane' + i);
    lane.replaceChildren();
    lane.classList.toggle('active', i === row);
    $('head' + i).classList.toggle('active', i === row);
    list.forEach((c, j) => {
      if (c.a >= p.duration) return;
      const node = el('div', 'clip' + (i === row && j === idx ? ' chosen' : ''));
      node.dataset.idx = j;
      positionClip(node, c);
      const text = i === count() ? c.text : display(i);
      node.title = text + '  ' + fmt(c.a, 3) + ' – ' + fmt(c.b, 3);
      const label = el('span');
      label.textContent = (c.style ? '✦ ' : '') + text;
      const left = el('i', 'start'),
        right = el('i', 'end');
      if (i === count()) {
        const title = '拖动分界线同时调整前后两句，按住 Alt 可单独调整';
        if (list[j - 1]?.b === c.a) left.title = title;
        if (list[j + 1]?.a === c.b) right.title = title;
      }
      node.append(left, label, right);
      lane.append(node);
    });
  });
  Group.render();
}
function ruler() {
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
  const canvas = $('wave'),
    ctx = canvas.getContext('2d');
  canvas.width = Math.min(w, 15000);
  canvas.height = 48;
  ctx.fillStyle = '#709b90';
  const end = media ? (canvas.width * media.duration) / d : canvas.width;
  if (!media) {
    ctx.fillStyle = '#384645';
    ctx.fillRect(0, 23, canvas.width, 2);
    return;
  }
  for (let x = 0; x < Math.min(end, canvas.width); x += 3) {
    const h = Math.max(1, 44 * media.peaks[Math.floor((x / end) * media.peaks.length)]);
    ctx.fillRect(x, 24 - h / 2, 2, h);
  }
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
  choose(i, c);
  seek(c.a);
  followPlayhead();
}
function sortRow() {
  listFor(row).sort((a, b) => a.a - b.a);
}
function deleteClip() {
  if (Group.drop()) return;
  if (!selected()) return;
  pause();
  remember();
  listFor(row).splice(idx, 1);
  choose(row, null);
}
action('apply', () => {
  const a = round(+$('a').value),
    b = round(+$('b').value);
  if (!$('a').value || !$('b').value || a < 0 || b > p.duration || b <= a)
    return note('请输入有效起止时间，结束不能超过 ' + p.duration + ' 秒。');
  if (Group.adjust(a, b)) return;
  if (row === count() && selected()) {
    const times = Intervals.retimeLyric(listFor(row), idx, a, b, p.duration);
    if (!times) return note('请给相邻歌词保留时间，不能跨过整句。');
    if (selected().a === a && selected().b === b) return;
    pause();
    remember();
    applyLyricTimes(times);
    return chooseAt(row, selected());
  }
  if (listFor(row).some((v, j) => idx !== j && a < v.b && b > v.a))
    return note('同一条轨道的时间不能重叠，请先移动相邻区间。');
  pause();
  remember();
  let c = selected();
  if (!c) {
    c = row === count() ? { text: '新歌词' } : {};
    listFor(row).push(c);
  }
  Object.assign(c, { a, b });
  sortRow();
  chooseAt(row, c);
});
// Keep the original cue objects, including their text and individual effects.
function applyLyricTimes({ a, b, prevEnd, nextStart }) {
  const list = listFor(row);
  Object.assign(list[idx], { a, b });
  if (prevEnd != null) list[idx - 1].b = prevEnd;
  if (nextStart != null) list[idx + 1].a = nextStart;
}
function previewLyricTimes(g, x) {
  // Preserve where the user grabbed the handle. Even a small nudge to the
  // right should move the boundary right, including when grabbed near its left.
  const delta = Math.round((x - g.x) * 100) / 100;
  const start = g.type === 'end' ? g.a : g.a + delta;
  const times = Intervals.retimeLyric(
    g.old.rows[row],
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
  $('a').value = times.a;
  $('b').value = times.b;
  $('measure').textContent = round(times.b - times.a) + ' s';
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
action('undo', () => undo());
action('redo', () => undo(true));
action('clear', Group.clearTracks);
function markStatus() {
  const button = $('mark');
  button.hidden = row === count();
  button.classList.toggle('recording', marker !== null);
  const label = Shortcuts.label('mark');
  button.textContent =
    marker === null ? '开始亮起' + (label ? '  (' + label + ')' : '') : '结束亮起 · ' + fmt(marker, 2);
}
function mark() {
  if (row === count()) return note('请先选择一条歌手或和声轨。');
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
window.addEventListener('shortcutschange', markStatus);
action('play', play);
action('home', () => {
  pause();
  seek(0);
  followPlayhead();
});
const tracks = $('tracks');
Group.init();
tracks.oncontextmenu = (e) => e.preventDefault();
function xTime(e) {
  const r = tracks.getBoundingClientRect();
  return clamp(((e.clientX - r.left) * p.duration) / r.width, 0, p.duration);
}
const snap = (v) => clamp(round(Math.round(v * 100) / 100), 0, p.duration);
tracks.onpointerdown = (e) => {
  if (![0, 2].includes(e.button) || drag || working) return;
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
  if (e.button === 2) {
    Group.beginRight(e, i, c, x);
    return;
  }
  const type = !c ? 'new' : e.target.matches('.start') ? 'start' : e.target.matches('.end') ? 'end' : 'move';
  const a = c?.a ?? snap(x),
    b = c?.b ?? a;
  const others = listFor(i).filter((y) => y !== c);
  const lo = Math.max(0, ...others.filter((v) => v.b <= a).map((v) => v.b));
  const hi = Math.min(p.duration, ...others.filter((v) => v.a >= b).map((v) => v.a));
  if (!c) seek(a);
  choose(i, c);
  const linkLyrics = i === count() && !!c && !e.altKey;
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
  if (g.type === 'range') return Group.rightMove(g, e, x);
  if (g.type === 'seek') {
    seek(snap(x));
    return;
  }
  if (!g.moved && Math.abs(e.clientX - g.left) < 2) return;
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
      g.c = row === count() ? { text: '新歌词' } : {};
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
  if (g.type === 'seek') return;
  if (g.type === 'cover') {
    if (!g.moved) return openCovers(g.side);
    if (['intro', 'outro'].some((side) => p[side].duration !== g.old[side].duration)) remember(g.old);
    paint(true);
    return;
  }
  if (g.type === 'range') return Group.endRight(g);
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
  } else if (g.c) seek(clamp(snap(xTime(e)), g.c.a, g.c.b - 0.001));
  if (row === count() && g.c) {
    $('words').focus();
    $('words').select();
  }
};
tracks.onpointercancel = () => {
  if (drag?.type === 'range') {
    Group.restore(drag.saved);
    ({ row, idx, person, selectedLayer, t } = drag.prev);
    tab(row === count() ? 'lyrics' : 'people');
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
$('zoom').oninput = () => {
  tracks.style.width = +$('zoom').value * 100 + '%';
  ruler();
  $('scroll').scrollLeft = (t / p.duration) * tracks.clientWidth - $('scroll').clientWidth / 2;
};
action('fit', () => {
  $('zoom').value = 1;
  $('zoom').oninput();
});
$('resize').onpointerdown = (e) => {
  const h = $('lane' + count()).getBoundingClientRect().height,
    yy = e.clientY;
  $('resize').setPointerCapture(e.pointerId);
  $('resize').onpointermove = (ev) => {
    const max = (innerHeight - 400) / 9;
    document.body.style.setProperty('--lane', clamp(h + (yy - ev.clientY) / 9, 18, Math.min(70, max)) + 'px');
  };
  $('resize').onlostpointercapture = () => ($('resize').onpointermove = null);
};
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
  for (const type of ['names', 'harmonies', 'avatars']) {
    const i = boxes[type].findLastIndex(inside);
    if (i >= 0) return { type, i, box: boxes[type][i] };
  }
  for (const type of ['lyric', 'band'])
    if (inside(boxes[type]) && (type === 'band' || active(count()))) return { type, box: boxes[type] };
  return null;
}
function showSelection() {
  const layer = selectedLayer;
  let box = null;
  if (!playing && ready && layer && !Model.coverAt(p, t)) {
    const b = Stage.layout($('stage'), p, t)[layer];
    box = Array.isArray(b) ? b[person] : b;
    if (layer === 'lyric' && !active(count())) {
      const l = p.lyric,
        canvas = $('stage');
      box = {
        x: ((l.x - l.width / 2) * canvas.width) / 100,
        y: ((l.y - l.height / 2) * canvas.height) / 100,
        w: (l.width * canvas.width) / 100,
        h: (l.height * canvas.height) / 100,
      };
    }
  }
  $('selection').dataset.layer = layer || '';
  outline(box ? { type: layer, box } : null, $('selection'));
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
stage.onpointerdown = (e) => {
  if (e.button !== 0 || working) return;
  pause();
  if (Model.coverAt(p, t)) return openCovers();
  const item = hit(e);
  if (!item) {
    tab('scene');
    selectedLayer = null;
    showSelection();
    return;
  }
  if (item.i !== undefined) selectRow(item.type === 'harmonies' ? harmonyRow(item.i) : item.i);
  else {
    selectRow(count());
    if (item.type === 'band') $('bandStyles').parentElement.open = true;
  }
  if (item.type === 'names') $('nameStyles').parentElement.open = true;
  selectedLayer = item.type;
  showSelection();
  outline(null);
  const o = item.type === 'harmonies' ? who().harmony : item.i !== undefined ? who() : p[item.type];
  const keys = ['names', 'harmonies'].includes(item.type) ? ['dx', 'dy'] : ['x', 'y'];
  focusItem = {
    item,
    id: e.pointerId,
    before: Model.copy(p),
    o,
    keys,
    initial: keys.map((k) => o[k]),
    start: pos(e),
  };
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
    stage.style.cursor = item ? 'move' : 'default';
    outline(item);
    return;
  }
  const [x, y] = pos(e),
    delta = [((x - g.start[0]) / stage.width) * 100, ((y - g.start[1]) / stage.height) * 100];
  if (!g.moved && Math.abs(delta[0]) + Math.abs(delta[1]) < 0.4) return;
  g.moved = true;
  for (let i = 0; i < 2; i++) {
    const isName = ['names', 'harmonies'].includes(g.item.type);
    g.o[g.keys[i]] = clamp(round(g.initial[i] + delta[i]), isName ? -100 : 0, 100);
  }
  for (const fn of bindings) fn();
  paint(true);
  outline(null);
};
stage.onpointerleave = () => outline(null);
stage.onpointerup = (e) => {
  if (focusItem?.id === e.pointerId) stage.onpointermove(e);
};
stage.onlostpointercapture = () => {
  if (focusItem?.moved) remember(focusItem.before);
  focusItem = null;
  outline(null);
};
function openCovers(side = Model.coverAt(p, t)?.side || 'intro') {
  if (!ready || working || drag || hasDialog()) return;
  pause();
  CoverEditor.open({
    project: p,
    previous: t,
    media,
    fonts,
    imageSource,
    side,
    commit(draft, side, still) {
      remember();
      p = draft;
      if (p[side].enabled) seek(side === 'intro' ? 0 : still);
      refreshAll();
      note('片头片尾设置已应用');
    },
  });
}
for (const button of ['editCovers', 'coverTrackHead']) action(button, () => openCovers());
for (const bar of $$('#coverTrack button'))
  bar.onclick = (e) => {
    if (!e.detail) openCovers(bar.dataset.cover);
  };
action('enlarge', () => {
  $('enlarge').textContent = document.querySelector('main').classList.toggle('large')
    ? '退出放大'
    : '放大预览';
  fitStage();
});
action('resetLayout', () => {
  remember();
  Model.resetLayout(p);
  sync();
  paint(true);
});
$('ratio').onchange = () => {
  remember();
  p.ratio = $('ratio').value;
  fitStage();
};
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
  p.duration = x;
  seek(Math.min(x, t));
  if (selected()?.a >= x) idx = -1;
  refreshAll();
}
$('duration').onchange = () => setDuration(+$('duration').value);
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
action('background', () => pickImage(-1));
async function updateArt(next) {
  await Stage.prepare(next);
  remember();
  const changed = next.people.length !== count();
  p = next;
  if (changed) {
    Group.reset();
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
      if (n === 'harmony') {
        q.people[person].harmony.art = await imageSource(files[0], false);
        selectedLayer = 'harmonies';
      } else if (n === -1)
        Object.assign(q, { background: await imageSource(files[0], true), bgZoom: 100, bgX: 0, bgY: 0 });
      else
        for (const [i, file] of files.entries())
          Object.assign(q.people[n === 'multi' ? i : n], {
            art: await imageSource(file, false),
            zoom: 100,
            panX: 0,
            panY: 0,
          });
      await updateArt(q);
      note(n === 'multi' ? '已从上排第一位起按顺序替换 ' + files.length + ' 张头像' : '图片已替换');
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
    if (p.rows[count()].length && !confirm('替换现有歌词？头像时间不受影响。')) return;
    pause();
    remember();
    p.rows[count()] = lines;
    chooseAt(count(), lines[0]);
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
  Group.reset();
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
const discard = () => !dirty || confirm('当前修改尚未保存。确定放弃并继续吗？');
action('new', async () => {
  if (!discard()) return;
  const q = Model.create();
  await Stage.prepare(q);
  await desktop.forget();
  await replaceProject(q, null, null);
  note('已新建工程，导入音频后即可开始标记。');
});
action('load', async () => {
  pause();
  const file = await desktop.audio();
  if (!file) return;
  if (
    (allRows().some((i) => listFor(i).length) || media) &&
    !confirm(
      '导入新歌曲会清空亮起区间和歌词，保留画面、头像与姓名。可撤销，已保存的原工程不会被覆盖。继续吗？'
    )
  )
    return;
  const next = await Soundtrack.load(file.bytes, file.name);
  if (next.duration < 0.1 || next.duration > 86400) {
    next.dispose();
    throw Error('请选择 0.1 秒至 24 小时的音频。');
  }
  const q = Model.copy(p);
  q.title = file.name.replace(/\.[^.]+$/, '').slice(0, 70);
  q.duration = round(next.duration);
  q.audioName = file.name;
  clearTiming(q);
  await desktop.forget();
  remember();
  await replaceProject(q, file.bytes, next, true, true);
  note('已导入歌曲，时长 ' + fmt(q.duration, 2));
});
action('open', async () => {
  pause();
  if (!discard()) return;
  const file = await desktop.open();
  if (!file) return;
  const q = Model.parse(file.project);
  if (file.template) {
    clearTiming(q);
    q.audioName = '';
    q.duration = 120;
    q.title = '新建工程';
  }
  if (Boolean(q.audioName) !== Boolean(file.audio?.length)) throw Error('工程音频不完整。');
  await Stage.prepare(q);
  const missingFonts = await FontLibrary.restore(q);
  const sound = file.audio?.length ? await Soundtrack.load(file.audio, q.audioName) : null;
  await desktop.accept();
  await replaceProject(q, file.audio, sound, file.template);
  note(
    missingFonts.length
      ? '有缺失字体，暂用备用字形。请在字体库下载或导入：' + missingFonts.join('、')
      : file.template
        ? '已套用排版模板，请导入新歌曲。'
        : '工程已打开'
  );
});
async function save(as, template) {
  pause();
  const q = Model.copy(p);
  if (template) {
    q.audioName = '';
    q.title = q.people.length + '人排版模板';
    q.duration = 120;
    clearTiming(q);
  }
  const file = await desktop.save({
    project: Model.portable(q),
    audio: template ? null : bytes,
    as,
    template,
  });
  if (file) {
    if (!template) modified(false);
    note((template ? '模板已保存，未包含音频与时间轴。' : '工程已保存。') + file);
  }
}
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
  $('bitrate').textContent =
    (webm ? '视频目标 ' : '视频 ') + bitrate.toLocaleString('en-US') + ' kbps　·　音频 320 kbps';
  $('rateTips').textContent =
    (webm ? 'WebM 使用可变码率，静态画面实际码率可能较低。' : '') +
    (allowed.at(-1) === 30 ? '8K 最高 30 FPS，建议预留充足内存与磁盘空间。' : '4K 及以下最高 120 FPS。');
  const megabytes = ((bitrate + 320) * p.duration) / 8000;
  $('videoInfo').textContent =
    w +
    ' × ' +
    h +
    '　·　' +
    fps +
    ' FPS　·　' +
    fmt(p.duration, 1) +
    '　·　约 ' +
    (megabytes >= 1000 ? (megabytes / 1000).toFixed(2) + ' GB' : Math.ceil(megabytes) + ' MB');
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
    if (absent.length && !confirm('仍有字体缺失：' + absent.join('、') + '。继续用备用字体导出吗？')) return;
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
  blocked: () => working || !ready || !!focusItem || !!drag,
  run(id) {
    if (id === 'lyrics') return selectRow(count());
    if (id === 'previous' || id === 'next') {
      const order = allRows();
      return selectRow(order[clamp(order.indexOf(row) + (id === 'next' ? 1 : -1), 0, order.length - 1)]);
    }
    if (id === 'zoomIn' || id === 'zoomOut') {
      const z = $('zoom');
      z.value = +z.value + (id === 'zoomIn' ? 0.5 : -0.5);
      return z.oninput();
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
new ResizeObserver(() => {
  fitStage();
  ruler();
}).observe($('screen'));
(async () => {
  $('highlight').hidden = true;
  $('version').textContent = 'v' + (await desktop.info()).version;
  await Promise.all([Stage.prepare(p), FontLibrary.loadAll()]);
  ready = true;
  tab('people');
  refreshAll();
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
  while (!ready || hasDialog() || working || drag || focusItem)
    await new Promise((resolve) => setTimeout(resolve, 500));
}
async function showCheckResult() {
  await waitForUpdateDialog();
  const state = $('checkStatus').dataset.state;
  const retry = state === 'unavailable';
  $('currentDlg').dataset.state = state;
  $('currentTitle').textContent = retry ? '无法检查更新' : state === 'current' ? '已是最新版本' : '开发版';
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
