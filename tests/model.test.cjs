'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { writeProject, readProject } = require('../src/project.cjs');
const Model = require('../src/model.js');

// Model.create only needs the asset references, not a canvas or an image decoder.
const previousStage = globalThis.Stage;
before(() => {
  globalThis.Stage = {
    defaults: () => ({
      background: 'default-landscape',
      avatars: Array.from({ length: 8 }, (_, i) => 'default-face-' + i),
    }),
  };
});
after(() => {
  if (previousStage === undefined) delete globalThis.Stage;
  else globalThis.Stage = previousStage;
});

async function workspace(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), '各唱各挑战 [测试] '));
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

test('batch portraits use up to ten visible characters and number only long or empty names by slot', () => {
  for (const [index, [file, expected]] of [
    ['春日合唱嘉宾特别长的名字.jpg', '头像1'],
    ['小青.png', '小青'],
    ['一二三四五六七八九十.JPEG', '一二三四五六七八九十'],
    ['一二三四五六七八九十甲.webp', '头像4'],
    ['小青.和声.png', '小青.和声'],
    ['🎙️🎙️🎙️🎙️🎙️🎙️🎙️🎙️🎙️🎙️.png', '🎙️🎙️🎙️🎙️🎙️🎙️🎙️🎙️🎙️🎙️'],
    ['.jpg', '头像7'],
    ['  Ada Lin  .bmp', 'Ada Lin'],
    ['12345678901.png', '头像9'],
    ['1234567890.png', '1234567890'],
  ].entries()) assert.equal(Model.avatarName(file, index), expected);
});

test('project stores length-prefixed UTF-8 and exact audio bytes in a Unicode path', async (t) => {
  const dir = await workspace(t);
  const dest = path.join(dir, "合唱 🎙️ [2] O'Neil #01.escproj");
  const project = Model.create(true);
  project.title = '特别版 · 画面 🎨';
  project.people[2].name = '阿青（主唱）';
  project.audioName = '原始录音.wav';
  project.volume = 150;
  project.muted = true;
  project.rows[8][0].text = '第一行\n第二行';
  const audio = Uint8Array.from([0, 255, 128, 13, 10, 0, 34, 123, 125]);
  await writeProject(dest, { project, audio });
  const data = await fs.readFile(dest);
  const json = Buffer.from(JSON.stringify({ template: false, project }));
  assert.deepEqual(data.subarray(0, 8), Buffer.from('ESCP0001'));
  assert.equal(data.readUInt32LE(8), json.byteLength);
  assert.deepEqual(data.subarray(12, 12 + json.length), json);
  assert.deepEqual(data.subarray(12 + json.length), Buffer.from(audio));
  const restored = await readProject(dest);
  assert.equal(restored.template, false);
  assert.deepEqual(restored.audio, Buffer.from(audio));
  assert.deepEqual(Model.parse(restored.project), project);

  // Overwriting with a smaller project must leave no stale audio at the end.
  const next = Model.create(false);
  await writeProject(dest, { project: next, audio: null });
  assert.deepEqual(await readProject(dest), { project: next, template: false, audio: null });
  assert.deepEqual(await fs.readdir(dir), [path.basename(dest)]);
});

test('old projects restore unity gain and current projects keep volume separate from mute', () => {
  const project = Model.create();
  assert.equal(project.volume, 100);
  assert.equal(project.muted, false);
  const legacy = Model.portable(project);
  delete legacy.volume;
  delete legacy.muted;
  assert.deepEqual(Model.parse(legacy), project);
  for (const volume of [0, 1, 50, 100, 150, 200]) {
    for (const muted of [true, false]) {
      const original = { ...project, volume, muted };
      assert.deepEqual(Model.parse(Model.portable(original)), original);
    }
  }
  for (const volume of [-1, 0.5, 201, NaN, Infinity, '100', null])
    assert.throws(() => Model.parse({ ...legacy, volume }));
  for (const muted of [1, 0, 'false', null]) assert.throws(() => Model.parse({ ...legacy, muted }));
});

test('a last-moment save conflict keeps the original and removes the pending file', async (t) => {
  const dir = await workspace(t);
  const dest = path.join(dir, '同时编辑.escproj');
  const project = Model.create();
  await writeProject(dest, { project });
  await assert.rejects(writeProject(dest, { project: { ...project, title: '新的修改' } }, async () => {
    await fs.writeFile(dest, '外部修改');
    throw new Error('文件有变化');
  }), /文件有变化/);
  assert.equal(await fs.readFile(dest, 'utf8'), '外部修改');
  assert.deepEqual(await fs.readdir(dir), [path.basename(dest)]);
});

test('template preserves appearance and excludes binary audio', async (t) => {
  const dest = path.join(await workspace(t), '排版 ①.esctpl');
  const project = Model.resize(Model.create(), 8);
  project.fog = 45;
  project.people[7].nameFont = '宋体';
  project.band.x = 45;
  project.lyric.size = 5.5;
  await writeProject(dest, { project, template: true, audio: Buffer.from([1, 2, 3]) });
  const bytes = await fs.readFile(dest);
  assert.equal(bytes.length, 12 + bytes.readUInt32LE(8));
  const saved = await readProject(dest);
  assert.equal(saved.template, true);
  assert.equal(saved.audio, null);
  assert.deepEqual(Model.parse(saved.project), project);
});

test('invalid write leaves the previous project intact and releases temporary files', async (t) => {
  const dir = await workspace(t);
  const dest = path.join(dir, '保留.escproj');
  const project = Model.create();
  await writeProject(dest, { project });
  await assert.rejects(writeProject(dest, { project, audio: { length: 1 } }));
  await assert.rejects(writeProject(dest, { project, audio: { length: 128 * 1024 * 1024 + 1 } }));
  assert.deepEqual((await readProject(dest)).project, project);
  assert.deepEqual(await fs.readdir(dir), [path.basename(dest)]);
});

test('reader rejects truncated data, unsupported versions and invalid metadata', async (t) => {
  const dest = path.join(await workspace(t), '损坏.escproj');
  function file(json, n = Buffer.byteLength(json), magic = 'ESCP0001') {
    const header = Buffer.alloc(12);
    header.write(magic);
    header.writeUInt32LE(n, 8);
    return Buffer.concat([header, Buffer.from(json)]);
  }
  const meta = '{"template":false,"project":{}}';
  const nonAsciiMagic = file(meta);
  nonAsciiMagic[0] |= 0x80; // Decoding as ASCII would mask this byte back to 'E'.
  for (const bytes of [
    Buffer.alloc(0),
    Buffer.from('ESCP0001'),
    nonAsciiMagic,
    file(meta, undefined, 'ESCP0002'),
    file(meta, meta.length + 1),
    file(meta, 0xffffffff),
    file('{'),
    file('{"template":true}'),
    file('{"template":"false","project":{}}'),
  ]) {
    await fs.writeFile(dest, bytes);
    await assert.rejects(readProject(dest));
  }
});

test('new projects start with an empty lyrics lane and a full-width translucent white band', () => {
  const blank = Model.create();
  assert.equal(blank.title, '未命名工程');
  assert.equal(blank.audioName, '');
  assert.equal(blank.background, '');
  assert.equal(blank.band.opacity, 40);
  assert.equal(blank.band.savedOpacity, blank.band.opacity);
  assert.equal(blank.band.color, '#ffffff');
  assert.equal(blank.band.fullWidth, true);
  assert.equal(blank.intro.enabled || blank.outro.enabled, false);
  assert.deepEqual(blank.people, []);
  assert.deepEqual(blank.rows, [[]]);
  assert.deepEqual(Model.changes(blank, 30), [0]);
  assert.deepEqual(Model.parse(blank), blank);
  assert.deepEqual(Model.parse(Model.portable(blank)), blank);
  const disabled = Model.portable(blank);
  disabled.band.opacity = 0;
  delete disabled.band.savedOpacity;
  assert.equal(Model.parse(disabled).band.opacity, 0);
});

test('requesting eight singers adds eight independent empty lanes and leaves the lyric lane intact', () => {
  const blank = Model.resize(Model.create(), 8);
  assert.equal(blank.people.length, 8);
  assert.equal(blank.rows.length, 9);
  assert.equal(new Set(blank.rows).size, 9);
  assert.ok(blank.rows.every((row) => !row.length));
  assert.ok(blank.people.every((person, i) => person.art === 'default-face-' + i));
  assert.ok(blank.people.slice(0, 4).every((person) => person.y < blank.band.y));
  assert.ok(blank.people.slice(4).every((person) => person.y > blank.band.y));
  assert.deepEqual(Model.changes(blank, 30), [0]);
});

test('the sample has independently timed singers and lyrics', () => {
  const demo = Model.create(true);
  const lit = (time) =>
    demo.rows
      .slice(0, 8)
      .map((row, i) => (row.some((c) => c.a <= time && time < c.b) ? i : null))
      .filter((i) => i !== null);
  assert.deepEqual(lit(72), [2, 6]);
  for (const [time, expected] of [
    [59.999, false],
    [60, true],
    [89.999, true],
    [90, false],
    [104.999, false],
    [105, true],
  ]) {
    assert.equal(lit(time).includes(2), expected);
  }
  assert.equal(demo.rows[8].find((c) => c.a <= 72 && 72 < c.b).text, '第二句示例');
});

test('undo copies do not share mutable style, singer, lyric or timing objects', () => {
  const original = Model.create(true);
  const copy = Model.copy(original);
  assert.deepEqual(copy, original);
  copy.people[0].name = '新名字';
  copy.band.opacity = 22;
  copy.lyric.font = '宋体';
  copy.rows[0][0].a = 2;
  copy.rows[1].pop();
  copy.rows[8][0].text = '新句';
  assert.deepEqual(original, Model.create(true));
});

test('project parser keeps supported data and ignores extra editor state', () => {
  const p = Model.create(true);
  p.background = 'data:image/jpeg;base64,/9j/2Q==';
  p.people[0].art = 'data:image/png;base64,AA==';
  p.people[1].art = 'data:image/webp;base64,AQ==';
  p.people[4].dx = -5;
  p.ratio = '9:16';
  const input = Model.copy(p);
  input.selected = 5;
  input.people[2].hover = true;
  input.rows[0][0].editorId = 123;
  const result = Model.parse(input);
  assert.deepEqual(result, p);
  assert.notEqual(result.rows[8][0], input.rows[8][0]);
  assert.notEqual(result.people[0], input.people[0]);
});

test('project parser rejects invalid geometry, references, styles and overlapping clips', () => {
  for (const mutate of [
    (p) => {
      p.ratio = '8:3';
    },
    (p) => {
      p.duration = Infinity;
    },
    (p) => {
      p.duration = 0;
    },
    (p) => {
      p.duration = 86400.001;
    },
    (p) => {
      p.people.pop();
    },
    (p) => {
      p.rows.push([]);
    },
    (p) => {
      p.people[2].x = NaN;
    },
    (p) => {
      p.people[2].size = -1;
    },
    (p) => {
      p.people[2].nameSize = 0;
    },
    (p) => {
      p.people[2].opacity = 101;
    },
    (p) => {
      p.people[2].panX = -101;
    },
    (p) => {
      p.people[2].zoom = 99;
    },
    (p) => {
      p.bgZoom = 301;
    },
    (p) => {
      p.band.w = -10;
    },
    (p) => {
      p.people[0].art = 'file:///missing.png';
    },
    (p) => {
      p.background = 'https://example.org/image.png';
    },
    (p) => {
      p.band.color = '#00ff';
    },
    (p) => {
      p.lyric.opacity = '40';
    },
    (p) => {
      p.rows[1][1].a = 28;
    },
    (p) => {
      p.rows[2][0].a = -1;
    },
    (p) => {
      p.rows[2][0].b = p.rows[2][0].a;
    },
    (p) => {
      p.rows[8][0].text = '字'.repeat(501);
    },
    (p) => {
      p.rows[8][0].text = null;
    },
  ]) {
    const p = Model.create(true);
    mutate(p);
    assert.throws(() => Model.parse(p), mutate.toString());
  }
});

test('frame boundaries round forward, deduplicate overlaps and omit out-of-range frames', () => {
  const p = Model.resize(Model.create(), 8);
  p.fadeMs = 0; // Verify hard cuts independently of the sampled fade frames.
  p.lyric.fx.motion = 'none';
  p.duration = 2.01;
  p.rows[0] = [{ a: 0.001, b: 0.1 + 0.2 }];
  p.rows[4] = [
    { a: 0, b: 0.3 },
    { a: 1, b: 2 },
  ];
  p.rows[8] = [
    { a: 0.3, b: 1.001, text: 'A' },
    { a: 1.001, b: 2.01, text: 'B' },
  ];
  assert.deepEqual(Model.changes(p, 30), [0, 1, 9, 30, 31, 60]);
  assert.deepEqual(Model.changes(p, 60), [0, 1, 18, 60, 61, 120]);
  p.duration = 1;
  assert.deepEqual(Model.changes(p, 30), [0, 1, 9]);
});

test('LRC handles metadata, multiple times, blank cue ends, offset and mixed precision', () => {
  const source = [
    '\uFEFF[ti:示例]',
    '[offset:+125]',
    '[00:07.0]超出时长',
    '[00:01.20][00:03.456]  示例文本  ',
    '[00:02:5]',
    '[00:05]尾句',
  ].join('\r\n');
  assert.deepEqual(Model.parseLrc(source, 6), [
    { a: 1.325, b: 2.625, text: '示例文本' },
    { a: 3.581, b: 5.125, text: '示例文本' },
    { a: 5.125, b: 6, text: '尾句' },
  ]);
  assert.deepEqual(Model.parseLrc('[offset:-500]\n[00:00.2]开头\n[01:01.500]结尾', 62), [
    { a: 0, b: 61, text: '开头' },
    { a: 61, b: 62, text: '结尾' },
  ]);
  assert.deepEqual(Model.parseLrc('没有时间戳\n[ar:歌手]', 60), []);
});

test('resolution follows short edge and stays compatible with 4:2:0 chroma', () => {
  assert.deepEqual(Model.size('16:9', 1080), [1920, 1080]);
  assert.deepEqual(Model.size('9:16', 2160), [2160, 3840]);
  assert.deepEqual(Model.size('4:3', 1080), [1440, 1080]);
  assert.deepEqual(Model.size('1:1', 720), [720, 720]);
  assert.deepEqual(Model.size('16:9', 1440), [2560, 1440]);
  assert.ok(Model.size('16:9', 480).every((value) => value % 2 === 0));
});

test('built-in references round trip without altering embedded user images', () => {
  const p = Model.create(true);
  p.people[3].art = 'data:image/webp;base64,QUJD';
  const portable = Model.portable(p);
  assert.equal(portable.background, 'builtin:sky');
  assert.equal(portable.people[0].art, 'builtin:avatar');
  assert.equal(portable.people[3].art, p.people[3].art);
  assert.deepEqual(Model.parse(portable), p);
});
