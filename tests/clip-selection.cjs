'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { runEditor } = require('./editor-driver.cjs');
const { fileAction } = require('./ui-helpers.cjs');

runEditor(async ({ page, app, dir, idle, history, shot, errors }) => {
  await page.setViewportSize({ width: 1520, height: 978 });
  await page.evaluate(async () => {
    const q = Model.create(true);
    Model.resize(q, 6);
    Model.clearTiming(q);
    const voice = Model.addHarmony(q, 2);
    voice.clips = [{ a: 29, b: 57 }];
    Model.addLyricTrack(q);
    Model.addLyricTrack(q);
    const labels = ['主唱', '和声', '合唱'];
    q.band.opacity = 45;
    const songs = [
      ['主唱第一句', '主唱第二句', '主唱第三句'],
      ['和声第一句', '和声第二句', '和声第三句'],
      ['合唱第一句', '合唱第二句', '合唱第三句'],
    ];
    Model.lyricTracks(q).forEach(({ clips, style }, k) => {
      style.trackName = labels[k];
      style.color = ['#ffffff', '#ffea96', '#caf2ff'][k];
      for (const [j, text] of songs[k].entries()) {
        const a = [3, 23, 76][j] + 2 * k;
        clips.push({ text, a, b: [16, 62, 93][j] + 2 * k });
      }
    });
    q.extraLyrics[0].clips[1].style = {
      color: '#ffea96', opacity: 100, strokeColor: '#482e14', stroke: 0.3, fx: Model.lyricEffects({ fill: 'linear' }),
    };
    [[26, 54], [30, 58], [33, 64], [34, 55], [18, 28], [65, 73]].forEach(([a, b], i) => {
      q.rows[i].push({ a, b });
    });
    q.rows[0].push({ a: 62, b: 84 });
    q.rows[1].push({ a: 89, b: 104 });
    q.rows[2].push({ a: 84, b: 105 });
    q.rows[4].push({ a: 80, b: 100 });
    await Stage.prepare(q);
    await replaceProject(q, null, null);
    seek(40);
  });
  const box = async (s) => {
    const result = await page.locator(s).first().boundingBox();
    assert.ok(result, 'Missing ' + s + ' ' + JSON.stringify(errors));
    return result;
  };
  const key = (s) => page.keyboard.press(s);
  const clip = (i, j = 0) => '#lane' + i + ' [data-idx="' + j + '"]';
  const choose = (i, j = 0, ctrl = true) => page.click(clip(i, j), { modifiers: ctrl ? ['Control'] : [] });
  const rows = () => page.evaluate(() => Object.fromEntries(allRows().map((id) => [id, listFor(id)])));
  const selected = () => page.evaluate(() => Array.from(document.querySelectorAll('.clipPicked'),
    (el) => [Number(el.parentElement.dataset.row), Number(el.dataset.idx)]).sort(([a, x], [b, y]) => a - b || x - y));
  const clickLock = async (i) => {
    await page.click('#head' + i + ' .trackLock');
    await idle();
  };
  const point = async (i, time) => {
    const b = await box(i === 'wave' ? '#wave' : '#lane' + i);
    return [b.x + b.width * time / 120, b.y + b.height / 2];
  };
  async function slide(source, destination, cancel = false, button = 'left') {
    await page.mouse.move(...source);
    await page.mouse.down({ button });
    await page.mouse.move(...destination, { steps: 8 });
    if (cancel) await key('Escape');
    await page.mouse.up({ button });
    await idle();
  }
  const trim = async (i, name, seconds, cancel = false, j = 0) => {
    const b = await box(clip(i, j) + (name ? ' .' + name : ''));
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    const delta = seconds * (await box('#tracks')).width / 120;
    await slide([x, y], [x + delta, y], cancel);
  };
  const start = await rows();
  assert.equal(await page.locator('.trackLock').count(), 10);
  // Lock is independent of editing focus. Direct drawing, clearing and splitting
  // must not remove or alter either locked row, even for a harmony.
  await clickLock(1);
  await clickLock(11);
  assert.deepEqual(await page.evaluate(() => allRows().filter(locked)), [1, 11]);
  await slide(await point(1, 32), await point(1, 59));
  await slide(await point(11, 9), await point(11, 22));
  await page.click('#head1');
  assert(await page.isDisabled('#mark') && await page.isDisabled('#a') && await page.isDisabled('#b'));
  await key('s'); await key('Delete'); await key('i'); await key('i');
  assert.deepEqual(await rows(), start);
  await page.click('#chooseGroup');
  await page.click('#pickAll');
  assert.equal(await page.locator('#groupList input:checked').count(), 5);
  assert.equal(await page.locator('#groupList input:disabled:checked').count(), 0);
  await key('Escape');
  await page.click('#clear');
  await page.click('#actionOk');
  await idle();
  const cleared = await rows();
  for (const i of [1, 11, 6, 7, 8]) assert.deepEqual(cleared[i], start[i]);
  assert.deepEqual(cleared[2], []);
  await history();
  assert.deepEqual(await rows(), start);
  console.log('Locked tracks resist drawing, split, Delete, I, checked editing and bulk clearing.');

  const filename = path.join(dir, '多轨锁定.escproj');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
  }, filename);
  await fileAction(page, 'saveAs'); await idle();
  await fileAction(page, 'new'); await idle();
  await fileAction(page, 'open'); await idle();
  assert.deepEqual(await page.evaluate(() => allRows().filter(locked)), [1, 11]);
  assert.deepEqual(await rows(), start);
  await clickLock(11);
  await page.mouse.click(...await point('wave', 40));
  await page.click('#head7');
  await page.click('#chooseClips');
  await slide(await point(0, 19), await point(3, 47));
  const set = [[0, 0], [2, 0], [3, 0], [11, 0]];
  assert.deepEqual(await selected(), set);
  await page.mouse.move(3, 3);
  await page.waitForSelector('#toast', { state: 'hidden' });
  await shot('clips');
  await trim(2, 'end', 4);
  const longer = await rows();
  const delta = +(longer[2][0].b - start[2][0].b).toFixed(3);
  assert.ok(Math.abs(delta - 4) < 0.13, 'end trim ' + delta);
  for (const [i] of set) {
    assert.equal(longer[i][0].a, start[i][0].a);
    assert.equal(+(longer[i][0].b - start[i][0].b).toFixed(3), delta);
    assert.deepEqual(longer[i].slice(1), start[i].slice(1));
  }
  assert.deepEqual(longer[1], start[1]);
  assert.deepEqual(await selected(), set);
  await trim(11, 'start', 3);
  const shorter = await rows();
  for (const [i] of set) {
    assert.ok(Math.abs(shorter[i][0].a - start[i][0].a - 3) < 0.13);
    assert.equal(shorter[i][0].b, longer[i][0].b);
  }
  await trim(0, 'end', -3);
  assert.ok((await rows())[0][0].b < longer[0][0].b - 2.8);
  await history();
  assert.deepEqual(await rows(), shorter);
  await trim(0, 'start', -2, true);
  assert.deepEqual(await rows(), shorter);
  await trim(2, 'end', 15);
  assert.equal((await rows())[0][0].b, 62, 'A common limit must protect unselected neighbor');
  await history();
  await trim(2, '', -3);
  const moved = await rows();
  for (const [i] of set) {
    assert.ok(Math.abs(moved[i][0].a - shorter[i][0].a + 3) < 0.13);
    assert.ok(Math.abs(moved[i][0].b - shorter[i][0].b + 3) < 0.13);
  }
  await history(); await history(); await history();
  assert.deepEqual(await rows(), start);
  assert.deepEqual(await selected(), set);
  await history('y');
  assert.deepEqual(await rows(), longer);
  await history();
  console.log('Cross-track marquee, left/right trim, shared collision limit, move, Escape and undo/redo passed.');

  await choose(7, 1); await choose(6, 1);
  await choose(3); await choose(1);
  assert.deepEqual(await selected(), [[0, 0], [2, 0], [6, 1], [7, 1], [11, 0]]);
  await page.mouse.click(...await point('wave', 40));
  await key('s'); await idle();
  const divided = await rows();
  for (const i of [0, 2, 6, 7, 11]) {
    const j = i === 6 || i === 7 ? 1 : 0;
    assert.equal(divided[i].length, start[i].length + 1);
    assert.equal(divided[i][j].b, divided[i][j + 1].a);
    assert.ok(Math.abs(divided[i][j].b - 40) < 0.12);
    assert.deepEqual(divided[i][j].style, divided[i][j + 1].style);
    assert.equal(divided[i][j].text, divided[i][j + 1].text);
  }
  assert.deepEqual(divided[1], start[1]);
  assert.equal((await selected()).length, 10);
  await trim(0, 'end', 3);
  const stretched = await rows();
  assert.ok(stretched[0][1].b > 56.8 && stretched[0][1].b < 57.2);
  assert.equal(stretched[0][0].b, stretched[0][1].a);
  assert.deepEqual(stretched[7][2].style, start[7][1].style);
  await history();
  assert.deepEqual(await rows(), divided);
  await key('Delete');
  const erased = await rows();
  assert.equal(erased[0].length, 1);
  assert.equal(erased[7].length, 2);
  assert.deepEqual(erased[1], start[1]);
  await history();
  assert.deepEqual(await rows(), divided);
  await history();
  assert.deepEqual(await rows(), start);
  await key('Escape');
  assert(await page.isHidden('#clipBar'));
  console.log('Ctrl selection, locked skip, split including lyric effects, contiguous pieces, Delete and undo passed.');

  // Direct Ctrl modifier, implicit checkbox editing and range selection.
  await choose(0, 0, false); await choose(2);
  assert.deepEqual(await selected(), [[0, 0], [2, 0]]);
  await clickLock(2);
  assert.deepEqual(await selected(), [[0, 0]]);
  await history();
  assert.deepEqual(await selected(), [[0, 0], [2, 0]]);
  await key('Escape');
  for (const i of [0, 2, 11]) await page.check('#head' + i + ' .batchCheck');
  await trim(0, 'end', 2);
  const group = await rows();
  for (const i of [0, 2, 11]) assert.ok(Math.abs(group[i][0].b - start[i][0].b - 2) < 0.13);
  assert.deepEqual(group[1], start[1]);
  await history();
  assert.deepEqual(await rows(), start);
  await key('Escape');
  await slide(await point(0, 36), await point(3, 45), false, 'right');
  assert.deepEqual(await page.evaluate(() => Group.ids()), [0, 2, 11, 3]);
  await trim(3, 'start', 2);
  const newGroup = await rows();
  for (const [i] of set) assert.ok(Math.abs(newGroup[i][0].a - start[i][0].a - 2) < 0.13);
  assert.deepEqual(newGroup[1], start[1]);
  await history();
  assert.deepEqual(await rows(), start);
  await key('v');
  assert.deepEqual(await selected(), set, 'V converts a multi-singer time range to whole clips');
  for (const [button, modifiers, step] of [
    ['clipLonger', [], 0.1], ['clipShorter', ['Shift'], -1], ['clipLonger', ['Alt'], 0.01],
  ]) {
    await page.click('#' + button, { modifiers });
    const changed = await rows();
    const expected = structuredClone(start);
    for (const [i, j] of set) expected[i][j].b += step;
    assert.deepEqual(changed, expected);
    await history();
    assert.deepEqual(await rows(), start);
    assert.deepEqual(await selected(), set);
  }
  await key('Escape');
  await key('v');
  assert(await page.isVisible('#clipBar'));
  await page.keyboard.down('Shift');
  await slide(await point(8, 37), await point(6, 50));
  await page.keyboard.up('Shift');
  assert.deepEqual(await selected(), [[6, 1], [7, 1], [8, 1]]);
  await trim(7, 'end', -3, false, 1);
  const three = await rows();
  for (const i of [6, 7, 8]) assert.ok(Math.abs(three[i][1].b - start[i][1].b + 3) < 0.13);
  assert.deepEqual(three[7][1].style, start[7][1].style);
  await history();
  assert.deepEqual(await rows(), start);
  await key('Escape');
  assert.deepEqual(errors, []);
  console.log('Direct selection, lock pruning, checked voices, right-drag range and three-caption trim passed.');

  await page.evaluate(async () => {
    const q = Model.create(true);
    Model.resize(q, 24);
    Model.clearTiming(q);
    Model.addLyricTrack(q);
    for (let i = 0; i < 24; i++) {
      q.people[i].locked = [2, 14, 21].includes(i);
      q.rows[i].push({ a: 20, b: 65 });
    }
    for (const { clips } of Model.lyricTracks(q)) clips.push({ a: 20, b: 65, text: '歌词' });
    await Stage.prepare(q);
    await replaceProject(q, null, null);
    seek(40);
  });
  await page.click('#theme');
  await key('v');
  const enabled = Array.from({ length: 24 }, (_, i) => i).filter((i) => ![2, 14, 21].includes(i));
  const all = enabled.map((i) => [i, 0]);
  await page.evaluate(() => { $('scroll').scrollTop = 0; });
  const rail = await box('#scroll');
  await page.mouse.move(...await point(0, 10));
  await page.mouse.down();
  await page.mouse.move((await point(0, 38))[0], rail.y + rail.height + 4);
  await page.waitForFunction(() => $('scroll').scrollTop + $('scroll').clientHeight >= $('scroll').scrollHeight - 1);
  await page.mouse.up(); await idle();
  assert.deepEqual(await selected(), all);
  const twentyFour = await rows();
  await page.click('#clipLonger');
  const plus = await rows();
  for (let i = 0; i < 26; i++) assert.equal(plus[i][0].b, enabled.includes(i) ? 65.1 : 65);
  await history();
  assert.deepEqual(await rows(), twentyFour);
  await page.evaluate(() => { $('scroll').scrollTop = 93; });
  await slide(await point(24, 5), await point(24, 35), true);
  assert.deepEqual(await selected(), all, 'Escape restores the previous selection');
  await slide(await point(24, 5), await point(24, 35));
  assert.deepEqual(await selected(), [[24, 0]], 'Pinned-only drag must not select hidden rows');
  await page.setViewportSize({ width: 1070, height: 615 });
  for (const theme of ['night', 'day']) {
    await page.waitForFunction((style) => document.documentElement.dataset.style === style, theme);
    const sizes = await page.evaluate(() => ['transport', 'clipBar', 'rail', 'heads'].map((id) => {
      const node = $(id), box = node.getBoundingClientRect();
      return { id, over: node.scrollWidth - node.clientWidth, left: box.left, right: box.right, bottom: box.bottom };
    }));
    for (const box of sizes) assert.ok(box.over < 2 && box.left >= 0 && box.right <= 1070 && box.bottom <= 616,
      theme + ' compact layout ' + JSON.stringify(box));
    if (theme === 'night') await page.click('#theme');
  }
  console.log('Step trims, 24-singer auto-scroll, locked skips, pinned-only drag, Escape and 1070px layouts passed.');
}).catch((err) => { console.error(err); process.exitCode = 1; });
