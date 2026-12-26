'use strict';
const $ = (id) => document.getElementById(id),
  $$ = (s) => Array.from(document.querySelectorAll(s)),
  el = (tag, cls) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    return node;
  };
const { clamp, round, fmt } = Model;
const slot = (i) => (i < 4 ? '上' : '下') + ((i % 4) + 1);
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
  editBefore;
const duration = () => p.duration;
const selected = () => p.rows[row][idx];
const active = (i, v = t) => p.rows[i].find((c) => c.a <= v && v < c.b);
const display = (i) => p.people[i].name || slot(i);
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
const guarded = new Set(['load', 'open', 'save', 'saveAs', 'template', 'new']);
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
function remember(s = Model.copy(p)) {
  past.push(s);
  if (past.length > 60) past.shift();
  future = [];
  modified();
  historyButtons();
}
function historyButtons() {
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
}
async function undo(redo = false) {
  if (drag || working) return;
  const src = redo ? future : past,
    dest = redo ? past : future;
  if (!src.length) return;
  pause();
  const q = src.at(-1);
  await Stage.prepare(q);
  dest.push(Model.copy(p));
  p = src.pop();
  t = clamp(t, 0, p.duration);
  idx = Math.min(idx, p.rows[row].length - 1);
  modified();
  refreshAll();
}
function tab(id) {
  $$('[data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === id);
    $(b.dataset.tab).hidden = b.dataset.tab !== id;
  });
}
function choose(i, c) {
  row = i;
  idx = p.rows[i].indexOf(c);
  if (i < 8) {
    person = i;
    tab('people');
  } else tab('lyrics');
  sync();
  drawRows();
  paint();
}
function selectRow(i) {
  choose(i, active(i) || p.rows[i].find((c) => c.a < p.duration));
}
function trackInput(node, fn) {
  node.addEventListener('focus', () => {
    editBefore = Model.copy(p);
  });
  node.addEventListener('pointerdown', () => {
    if (document.activeElement === node) editBefore = Model.copy(p);
  });
  let editing = false;
  node.addEventListener('input', () => {
    if (!editing) {
      remember(editBefore || Model.copy(p));
      editing = true;
    }
    fn(node.value);
  });
  node.addEventListener('change', () => {
    editing = false;
    editBefore = null;
  });
  node.addEventListener('blur', () => {
    editing = false;
    editBefore = null;
  });
}
const bindings = [];
const fonts = [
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
      output.textContent = v + '%';
    };
    bindings.push(() => {
      const v = getter()[key];
      input.value = v;
      update(v);
    });
    trackInput(input, (v) => {
      getter()[key] = type === 'range' ? Number(v) : v;
      update(v);
      paint(true);
    });
  }
}
const who = () => p.people[person];
controls('faceStyles', who, [
  ['size', '头像大小', 5, 45, 0.1],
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
  ['nameFont', '姓名字体', fonts],
  ['nameColor', '文字颜色', 'color'],
  ['nameOpacity', '不透明度', 0, 100],
  ['dx', '水平偏移', -100, 100, 0.1],
  ['dy', '垂直偏移', -100, 100, 0.1],
]);
controls('textStyles', () => p.lyric, [
  ['font', '歌词字体', fonts],
  ['size', '歌词字号', 1, 20, 0.1],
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
controls('extraText', () => p.lyric, [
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
  ['bgOpacity', '背景不透明度', 0, 100],
  ['bgZoom', '背景缩放', 100, 300],
  ['bgX', '背景横移', -100, 100],
  ['bgY', '背景纵移', -100, 100],
]);
for (let i = 0; i < 9; i++) {
  const head = el('button');
  head.id = 'head' + i;
  if (i < 8) {
    const member = el('button');
    member.append(el('img'));
    member.onclick = () => selectRow(i);
    $('members').append(member);
    head.innerHTML = '<span class="slot"></span><img alt=""><b></b><span class="lamp"></span>';
    head.firstChild.textContent = slot(i);
  } else {
    head.className = 'words';
    head.textContent = '歌词';
  }
  head.onclick = () => selectRow(i);
  $('heads').append(head);
  const lane = el('div', i === 8 ? 'lane lyr' : 'lane');
  lane.id = 'lane' + i;
  lane.dataset.row = i;
  $('tracks').append(lane);
}
function sync() {
  const c = selected();
  $('kind').textContent = row === 8 ? '歌词区间' : '亮起区间';
  $('measure').textContent = c ? round(c.b - c.a) + ' s' : '新建';
  $('who').hidden = row === 8;
  if (row < 8) $('who').src = who().art;
  $('chooseName').textContent = row === 8 ? '歌词' : display(row);
  $('slot').textContent = row === 8 ? '单句' : slot(row) + ' · 头像';
  const start = Math.min(t, Math.max(0, p.duration - 0.1));
  $('a').value = c?.a ?? round(start);
  $('b').value = c?.b ?? round(Math.min(p.duration, start + 5));
  $('apply').textContent = c ? '应用时间' : '添加区间';
  $('drop').disabled = !c;
  $('words').disabled = !(c && row === 8);
  $('words').value = row === 8 && c ? c.text : '';
  $('place').textContent = slot(person);
  $('name').value = who().name;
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
  historyButtons();
}
$$('[data-tab]').forEach(
  (b) =>
    (b.onclick = () =>
      b.dataset.tab === 'scene' ? tab('scene') : selectRow(b.dataset.tab === 'people' ? person : 8))
);
trackInput($('name'), (v) => {
  who().name = v;
  $('members').children[person].title = slot(person) + ' ' + display(person);
  $('head' + person).querySelector('b').textContent = display(person);
  $('chooseName').textContent = display(person);
  drawRows();
  paint(true);
});
trackInput($('project'), (v) => (p.title = v));
trackInput($('words'), (v) => {
  if (row === 8 && selected()) {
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
  note('已将姓名样式应用到八人');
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
  $('split').disabled = !(selected() && t - selected().a >= 0.001 && selected().b - t >= 0.001);
  const indices = p.rows.map((r) => r.findIndex((c) => t >= c.a && t < c.b));
  const key = indices.join(',');
  if (!force && activeKey === key) return;
  activeKey = key;
  const current = [];
  for (let i = 0; i < 9; i++) {
    if (i < 8) {
      $('head' + i).lastChild.classList.toggle('on', indices[i] >= 0);
      if (indices[i] >= 0) current.push(display(i));
    }
    const lane = $('lane' + i);
    lane.querySelector('.lit')?.classList.remove('lit');
    lane.querySelector('[data-idx="' + indices[i] + '"]')?.classList.add('lit');
  }
  $('now').textContent = current.length ? '亮起　' + current.join('、') : '全部蒙灰';
  $('now').classList.toggle('none', !current.length);
  $('now').title = $('now').textContent;
  if (ready) Stage.draw($('stage'), p, t);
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
  $('playIcon').setAttribute('d', 'M7 4v16l13-8Z');
}
function play() {
  if (playing) {
    pause();
    return;
  }
  if (t >= p.duration) seek(0);
  playing = true;
  $('highlight').hidden = true;
  $('playIcon').setAttribute('d', 'M6 5h4v14H6zM14 5h4v14h-4z');
  base = performance.now() - t * 1000;
  usingAudio = !!media && t < media.duration;
  if (usingAudio) {
    media.player.currentTime = t;
    media.player.play().catch((e) => {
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
function drawRows() {
  activeKey = '';
  p.rows.forEach((list, i) => {
    const lane = $('lane' + i);
    lane.replaceChildren();
    lane.classList.toggle('active', i === row);
    $('head' + i).classList.toggle('active', i === row);
    list.forEach((c, j) => {
      if (c.a >= p.duration) return;
      const node = el('div', 'clip' + (i === row && j === idx ? ' chosen' : ''));
      node.dataset.idx = j;
      node.style.left = (c.a / p.duration) * 100 + '%';
      node.style.width = ((Math.min(c.b, p.duration) - c.a) / p.duration) * 100 + '%';
      const text = i === 8 ? c.text : display(i);
      node.title = text + '  ' + fmt(c.a, 3) + ' – ' + fmt(c.b, 3);
      const label = el('span');
      label.textContent = text;
      node.append(el('i', 'start'), label, el('i', 'end'));
      lane.append(node);
    });
  });
}
function ruler() {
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
  p.rows[row].sort((a, b) => a.a - b.a);
}
function deleteClip() {
  if (!selected()) return;
  pause();
  remember();
  p.rows[row].splice(idx, 1);
  choose(row, null);
}
action('apply', () => {
  const a = round(+$('a').value),
    b = round(+$('b').value);
  if (!$('a').value || !$('b').value || a < 0 || b > p.duration || b <= a)
    return note('请输入有效起止时间，结束不能超过 ' + p.duration + ' 秒。');
  if (p.rows[row].some((v, j) => idx !== j && a < v.b && b > v.a))
    return note('同一条轨道的时间不能重叠，请先移动相邻区间。');
  pause();
  remember();
  let c = selected();
  if (!c) {
    c = row === 8 ? { text: '新歌词' } : {};
    p.rows[row].push(c);
  }
  Object.assign(c, { a, b });
  sortRow();
  chooseAt(row, c);
});
action('split', () => {
  const c = selected(),
    v = round(t);
  if (!c || v <= c.a || v >= c.b) return;
  pause();
  remember();
  const next = { ...c, a: v };
  c.b = v;
  p.rows[row].splice(idx + 1, 0, next);
  chooseAt(row, next);
});
action('drop', deleteClip);
action('undo', () => undo());
action('redo', () => undo(true));
action('clear', () => {
  pause();
  remember();
  for (let i = 0; i < 8; i++) p.rows[i] = [];
  choose(person, null);
  note('八人亮起区间已清空，歌词保留。可撤销。');
});
action('play', play);
action('home', () => {
  pause();
  seek(0);
  followPlayhead();
});
const tracks = $('tracks');
function xTime(e) {
  const r = tracks.getBoundingClientRect();
  return clamp(((e.clientX - r.left) * p.duration) / r.width, 0, p.duration);
}
const snap = (v) => clamp(round(Math.round(v * 100) / 100), 0, p.duration);
tracks.onpointerdown = (e) => {
  if (e.button !== 0 || drag || working) return;
  e.preventDefault();
  pause();
  const x = xTime(e),
    lane = e.target.closest('.lane'),
    block = e.target.closest('.clip');
  tracks.setPointerCapture(e.pointerId);
  if (!lane) {
    drag = { type: 'seek', id: e.pointerId };
    seek(snap(x));
    return;
  }
  const i = +lane.dataset.row,
    c = p.rows[i][Number(block?.dataset.idx)];
  const type = !c ? 'new' : e.target.matches('.start') ? 'start' : e.target.matches('.end') ? 'end' : 'move';
  const a = c?.a ?? snap(x),
    b = c?.b ?? a;
  const others = p.rows[i].filter((y) => y !== c);
  const lo = Math.max(0, ...others.filter((v) => v.b <= a).map((v) => v.b));
  const hi = Math.min(p.duration, ...others.filter((v) => v.a >= b).map((v) => v.a));
  if (!c) seek(a);
  choose(i, c);
  drag = { id: e.pointerId, type, x, left: e.clientX, a, b, c, old: Model.copy(p), lo, hi, moved: false };
};
tracks.onpointermove = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const g = drag,
    x = xTime(e);
  if (g.type === 'seek') {
    seek(snap(x));
    return;
  }
  if (!g.moved && Math.abs(e.clientX - g.left) < 2) return;
  const y = snap(x);
  let a = g.a,
    b = g.b;
  if (g.type === 'new') {
    a = clamp(Math.min(g.a, y), g.lo, g.hi);
    b = clamp(Math.max(g.a, y), g.lo, g.hi);
    if (b - a < 0.001) return;
    if (!g.c) {
      g.c = row === 8 ? { text: '新歌词' } : {};
      p.rows[row].push(g.c);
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
  g.moved = true;
  Object.assign(g.c, { a: round(a), b: round(b) });
  sortRow();
  idx = p.rows[row].indexOf(g.c);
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
  if (g.moved && g.c) {
    remember(g.old);
    seek(g.c.a);
  } else if (g.c) seek(clamp(snap(xTime(e)), g.c.a, g.c.b - 0.001));
  if (row === 8 && g.c) {
    $('words').focus();
    $('words').select();
  }
};
tracks.onpointercancel = () => {
  if (drag?.old) {
    p = drag.old;
    idx = -1;
    refreshAll();
  }
  drag = null;
};
tracks.onlostpointercapture = () => {
  drag = null;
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
  const h = $('lane0').getBoundingClientRect().height,
    yy = e.clientY;
  $('resize').setPointerCapture(e.pointerId);
  $('resize').onpointermove = (ev) => {
    const max = (innerHeight - 435) / 9;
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
  const [x, y] = pos(e),
    c = $('stage'),
    boxes = Stage.layout(c, p, t);
  const inside = (b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  for (const type of ['names', 'avatars']) {
    const i = boxes[type].findLastIndex(inside);
    if (i >= 0) return { type, i, box: boxes[type][i] };
  }
  for (const type of ['lyric', 'band'])
    if (inside(boxes[type]) && (type === 'band' || active(8))) return { type, box: boxes[type] };
  return null;
}
function outline(item) {
  const hi = $('highlight'),
    c = $('stage');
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
    borderRadius: item.type === 'avatars' ? '50%' : '0',
  });
}
const stage = $('stage');
stage.onpointerdown = (e) => {
  if (e.button !== 0 || working) return;
  pause();
  const item = hit(e);
  if (!item) {
    tab('scene');
    return;
  }
  if (item.i !== undefined) selectRow(item.i);
  else {
    selectRow(8);
    if (item.type === 'band') $('bandStyles').parentElement.open = true;
  }
  if (item.type === 'names') $('nameStyles').parentElement.open = true;
  const o = item.i !== undefined ? who() : p[item.type];
  const keys = item.type === 'names' ? ['dx', 'dy'] : ['x', 'y'];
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
    const isName = g.item.type === 'names';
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
  $('img').multiple = n === 8;
  $('img').click();
}
action('avatar', () => pickImage(person));
action('multi', () => pickImage(8));
action('background', () => pickImage(-1));
async function updateArt(next) {
  await Stage.prepare(next);
  remember();
  p = next;
  sync();
  paint(true);
}
$('img').onchange = async (e) =>
  guard(async () => {
    try {
      const files = [...e.target.files].slice(0, 8),
        n = target;
      e.target.value = '';
      if (!files.length) return;
      pause();
      const q = Model.copy(p);
      if (n === -1)
        Object.assign(q, { background: await imageSource(files[0], true), bgZoom: 100, bgX: 0, bgY: 0 });
      else
        for (const [i, file] of files.entries())
          Object.assign(q.people[n === 8 ? i : n], {
            art: await imageSource(file, false),
            zoom: 100,
            panX: 0,
            panY: 0,
          });
      await updateArt(q);
      note(n === 8 ? '已从上排第一位起按顺序替换 ' + files.length + ' 张头像' : '图片已替换');
    } catch (err) {
      fail(err);
    }
  });
action('defaultArt', () => {
  const q = Model.copy(p);
  Object.assign(q.people[person], { art: Stage.defaults().avatars[person], zoom: 100, panX: 0, panY: 0 });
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
    if (p.rows[8].length && !confirm('替换现有歌词？头像时间不受影响。')) return;
    pause();
    remember();
    p.rows[8] = lines;
    chooseAt(8, lines[0]);
    note('已导入 ' + lines.length + ' 句歌词');
  } catch (err) {
    fail(err);
  }
};

async function replaceProject(q, data, sound, changed = false) {
  pause();
  ready = false;
  media?.dispose();
  media = sound;
  bytes = data;
  p = q;
  t = 0;
  idx = -1;
  row = person = 0;
  past = [];
  future = [];
  tab('people');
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
    (p.rows.some((v) => v.length) || media) &&
    !confirm(
      '导入新歌曲会清空原来的亮起区间、歌词和撤销记录，保留画面、头像与人名。已保存的原工程不会被覆盖。继续吗？'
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
  q.rows = Array.from({ length: 9 }, () => []);
  await desktop.forget();
  await replaceProject(q, file.bytes, next, true);
  note('已导入歌曲，时长 ' + fmt(q.duration, 2));
});
action('open', async () => {
  pause();
  if (!discard()) return;
  const file = await desktop.open();
  if (!file) return;
  const q = Model.parse(file.project);
  if (file.template) {
    q.rows = Array.from({ length: 9 }, () => []);
    q.audioName = '';
    q.duration = 120;
    q.title = '新建工程';
  }
  if (Boolean(q.audioName) !== Boolean(file.audio?.length)) throw Error('工程音频不完整。');
  await Stage.prepare(q);
  const sound = file.audio?.length ? await Soundtrack.load(file.audio, q.audioName) : null;
  await desktop.accept();
  await replaceProject(q, file.audio, sound, file.template);
  note(file.template ? '已套用排版模板，请导入新歌曲。' : '工程已打开');
});
async function save(as, template) {
  pause();
  const q = Model.copy(p);
  if (template) {
    q.audioName = '';
    q.title = '八人排版模板';
    q.duration = 120;
    q.rows = Array.from({ length: 9 }, () => []);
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
function summary() {
  const [w, h] = Model.size(p.ratio, +$('res').value);
  $('videoInfo').textContent =
    w + ' × ' + h + '   ·   ' + $('fps').value + ' fps   ·   ' + fmt(p.duration, 2);
  $('audioInfo').textContent =
    (media ? (p.duration > media.duration + 0.001 ? '音频结束后静音' : '包含原音频') : '无音频，将配静音轨') +
    '  /  48 kHz 立体声';
}
action('export', () => {
  pause();
  const edge = $('res').value || '1080';
  $('res').replaceChildren();
  for (const n of [720, 1080, 1440, 2160]) {
    const [w, h] = Model.size(p.ratio, n);
    $('res').add(
      new Option(w + ' × ' + h + '　' + (n === 2160 && Math.max(w, h) === 3840 ? '4K UHD' : n + 'p'), n)
    );
  }
  $('res').value = edge;
  const c = $('mini');
  [c.width, c.height] = Model.size(p.ratio, 420);
  Stage.draw(c, p, t);
  summary();
  $('exportDlg').showModal();
});
$('fps').onchange = $('res').onchange = summary;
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
    const ok = await desktop.begin({
      format,
      fps,
      quality,
      title: p.title,
      duration: p.duration,
      audio: bytes,
    });
    if (!ok) return;
    $('exportDlg').close();
    $('cancel').disabled = false;
    $('progressDlg').showModal();
    percent(0, '正在绘制画面');
    [c.width, c.height] = Model.size(p.ratio, +$('res').value);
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
document.addEventListener('keydown', (e) => {
  if (hasDialog() || working || drag || focusItem || !ready) return;
  const typing = e.target.matches('input,textarea,select');
  if (e.ctrlKey) {
    const k = e.key.toLowerCase();
    if (typing && ['z', 'y'].includes(k)) return;
    const id = { s: e.shiftKey ? 'saveAs' : 'save', o: 'open', e: 'export', z: 'undo', y: 'redo', n: 'new' }[
      k
    ];
    if (id) {
      e.preventDefault();
      if (typing) e.target.blur();
      $(id).click();
    }
    return;
  }
  if (typing) return;
  if (e.code === 'Space') {
    e.preventDefault();
    play();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    deleteClip();
  } else if (e.key === 'Home') $('home').click();
  else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    pause();
    seek(t + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 0.1 : 1));
    followPlayhead();
  } else if (e.code === 'KeyF' || (e.code === 'Escape' && document.querySelector('main.large')))
    $('enlarge').click();
});
new ResizeObserver(() => {
  fitStage();
  ruler();
}).observe($('screen'));
(async () => {
  $('highlight').hidden = true;
  $('version').textContent = 'v' + (await desktop.info()).version;
  await Stage.prepare(p);
  ready = true;
  tab('people');
  refreshAll();
  setTimeout(() => checkNewVersion(false).catch(() => {}), 1400);
})().catch(fail);

let checkingVersion = false,
  updating = false;
const updateDialog = $('updateDlg');
function showUpdateInfo(result) {
  $('updateTitle').textContent = '发现新版本 v' + result.version;
  $('updateNotes').textContent = result.notes || '新版已发布。确认后软件将自动完成下载和安装。';
  $('updateTip').textContent =
    '当前版本 ' +
    $('version').textContent +
    '。' +
    (dirty ? '更新前请先保存工程。' : '') +
    '同意后将下载并校验更新，随后自动安装和重启。';
  $('later').textContent = '稍后提醒';
  $('later').disabled = false;
  $('acceptUpdate').hidden = false;
  $('acceptUpdate').textContent = dirty ? '保存并更新' : '立即更新';
  $('updateBar').hidden = true;
  updateDialog.showModal();
}
async function checkNewVersion(manual) {
  if (checkingVersion || updating) return;
  checkingVersion = true;
  $('checkUpdates').disabled = true;
  $('checkUpdates').textContent = '正在检查…';
  try {
    const r = await desktop.checkUpdates();
    if (r.status === 'available') {
      if (manual) $('guide').close();
      while (!ready || hasDialog() || working || drag || focusItem)
        await new Promise((resolve) => setTimeout(resolve, 500));
      pause();
      showUpdateInfo(r);
    } else if (manual) {
      $('guide').close();
      if (r.status === 'current') note('当前已是最新正式版 ' + $('version').textContent);
      else if (r.status === 'development') note('开发版不检查更新。请使用 Setup 安装软件。');
      else note('暂时无法检查版本，请检查网络后重试。');
    }
  } finally {
    checkingVersion = false;
    $('checkUpdates').disabled = false;
    $('checkUpdates').textContent = '检查更新';
  }
}
action('checkUpdates', () => checkNewVersion(true));
desktop.updateProgress(({ percent, bytesPerSecond }) => {
  if (!updating || $('later').disabled) return;
  $('updateBar').value = Math.min(100, Math.max(0, percent));
  $('updateTip').textContent =
    '下载进度 ' + Math.floor(percent) + '%　' + (bytesPerSecond / 1048576).toFixed(1) + ' MB/s';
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
action('acceptUpdate', async () => {
  if (working || updating) return;
  if (dirty) {
    await guard(() => save(false, false));
    if (dirty) return;
  }
  working = true;
  updating = true;
  $('acceptUpdate').hidden = true;
  $('later').textContent = '取消下载';
  $('updateTitle').textContent = '正在下载更新';
  $('updateTip').textContent = '正在连接 GitHub 并准备更新，请稍候。';
  $('updateBar').removeAttribute('value');
  $('updateBar').hidden = false;
  try {
    const done = await desktop.downloadUpdate();
    if (!done) {
      updateDialog.close();
      note('已取消更新。下次启动时将重新检查。');
      return;
    }
    $('later').disabled = true;
    $('updateBar').value = 100;
    $('updateTitle').textContent = '即将重启';
    $('updateTip').textContent = '更新包已就绪，正在安装新版。';
    await desktop.installUpdate();
    setTimeout(() => {
      if (updateDialog.open) {
        updateDialog.close();
        note('更新程序未能启动，请在“使用帮助”中重试。');
      }
    }, 9000);
  } catch (e) {
    updateDialog.close();
    throw e;
  } finally {
    working = false;
    updating = false;
  }
});
