'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { runExample } = require('./editor-driver.cjs');
const { seconds, fileAction } = require('./ui-helpers.cjs');

runExample(async ({ page, app, dir, history, idle, shot }) => {
  const mouse = page.mouse, keys = (k) => page.keyboard.press(k);
  const clips = page.locator('.lyr .clip');
  const state = () => page.evaluate(() => ({
    cues: p.rows.at(-1), tracks: p.rows.slice(0, -1), people: p.people, style: p.lyric,
    range: Group.current(), picked: Group.selectedLyrics(), depth: past.length, t,
  }));
  const point = async (time) => {
    const rect = await page.locator('#tracks').boundingBox();
    const lane = await page.locator('.lane.lyr').boundingBox();
    const duration = await page.evaluate(() => p.duration);
    return [rect.x + rect.width * time / duration, lane.y + lane.height / 2];
  };
  async function select(a, b) {
    await mouse.move(...await point(a));
    await mouse.down({ button: 'right' });
    await mouse.move(...await point(b), { steps: 8 });
    await mouse.up({ button: 'right' });
    await idle();
  }
  async function start(time) {
    await mouse.move(...await point(time));
    await mouse.down();
  }
  const move = async (time) => mouse.move(...await point(time), { steps: 6 });
  const release = async () => { await mouse.up(); await idle(); };
  const round = (v) => Math.round(v * 1000) / 1000;
  async function checkMove(before, expected, committed = false) {
    const now = await state(), { first, length } = before.picked;
    assert.deepEqual(now.picked, before.picked, 'The whole selection should follow the pointer');
    assert.equal(await page.locator('.lyricPicked').count(), length);
    const delta = round(now.cues[first].a - before.cues[first].a);
    assert(Math.abs(delta - expected) < 0.15, 'offset ' + delta + ' expected ' + expected);
    const cues = structuredClone(before.cues);
    for (let i = first; i < first + length; i++) {
      cues[i].a = round(cues[i].a + delta);
      cues[i].b = round(cues[i].b + delta);
    }
    const a = cues[first].a, b = Math.min(120, cues[first + length - 1].b);
    if (cues[first - 1]?.b > a) cues[first - 1].b = a;
    if (cues[first + length]?.a < b) cues[first + length].a = b;
    assert.deepEqual(now, { ...before, cues, range: { a, b }, t: now.t, depth: before.depth + Number(committed) });
    assert.equal(await seconds(page, 'a'), a);
    assert.equal(await seconds(page, 'b'), b);
    const track = await page.locator('#tracks').boundingBox();
    for (const i of [first, first + length - 1]) {
      const box = await clips.nth(i).boundingBox();
      assert(Math.abs(box.x - track.x - track.width * cues[i].a / 120) < 1, 'Visible clip should move live');
    }
    return now;
  }

  await page.click('#addHarmony');
  await idle();
  await page.evaluate(() => {
    who().harmony.clips = [{ a: 1, b: 55 }];
    const list = p.rows.at(-1);
    list[3].a = 31.275;
    list[4].b = 48.912;
    const { color, opacity, stroke, strokeColor } = p.lyric;
    list[3].style = { color, opacity, stroke, strokeColor, fx: Model.lyricEffects({ motion: 'wipe' }) };
    refreshAll();
  });
  await select(23, 46);
  const original = await state();
  assert.deepEqual(original.picked, { first: 2, length: 3 });
  await start(35);
  assert.deepEqual((await state()).picked, original.picked, 'Left press must keep the right-drag batch');
  await move(38);
  await checkMove(original, 3);
  assert.match(await page.innerText('#targetNames'), /右移.*缩短下一句.*Esc/);
  await page.evaluate(() => { $('toast').hidden = true; });
  await shot('lyric-move');
  await move(32);
  await checkMove(original, -3);
  assert.match(await page.innerText('#targetNames'), /左移.*缩短上一句/);
  await move(38);
  await release();
  const moved = await checkMove(original, 3, true);
  await history();
  assert.deepEqual(await state(), original);
  await history('y');
  assert.deepEqual(await state(), moved);
  await keys('Delete');
  assert.deepEqual((await state()).cues, moved.cues.filter((_, i) => i < 2 || i > 4));
  await history();
  assert.deepEqual(await state(), moved);
  console.log('Multi-cue press, live shift, neighbor reversal, gaps, effects, undo/redo and delete passed.');

  // The range stays draggable without a second right-drag. A tiny movement
  // should remain a click, and even a narrow edge is a grip for the batch.
  await start(26);
  await release();
  assert.deepEqual((await state()).picked, moved.picked);
  const clicked = await state();
  await start(23.2);
  await move(21.2);
  await release();
  const twice = await checkMove(clicked, -2, true);
  await start(31.5); // internal gap, not a visible clip
  await move(33.5);
  await checkMove(twice, 2);
  await keys('Escape');
  await release();
  assert.deepEqual(await state(), twice);
  await start(43);
  await move(48);
  await page.evaluate(() => $('tracks').releasePointerCapture(drag.id));
  await release();
  assert.deepEqual(await state(), twice, 'Lost pointer capture must restore the full batch');
  await start(43);
  await move(49);
  await move(43);
  await release();
  assert.deepEqual(await state(), twice, 'Zero net movement should not create an undo step');
  assert.equal(await page.locator('.linkedLyric, .movingLyrics').count(), 0);
  await clips.nth(3).dblclick();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'words');
  assert.equal(await page.inputValue('#words'), twice.cues[3].text);
  assert.equal(await page.locator('.lyricPicked').count(), 0);
  console.log('Repeated move, click, grip near the edge or in a gap, Esc, lost capture, no-op and double-click passed.');

  await history();
  await history();
  assert.deepEqual(await state(), original);
  await page.click('#head0 input');
  await page.click('#head1 input');
  await select(46, 23);
  const reverse = await state();
  assert.deepEqual(reverse.picked, original.picked);
  await page.keyboard.down('Alt');
  await start(45);
  await move(51);
  assert.match(await page.innerText('#targetNames'), /已贴齐相邻歌词/);
  await release();
  await page.keyboard.up('Alt');
  const restricted = await checkMove(reverse, 1.088, true);
  assert.deepEqual(restricted.cues[5], reverse.cues[5]);
  assert.equal(await page.locator('.batchCheck:checked').count(), 2);
  await history();
  assert.deepEqual(await state(), reverse);
  await start(25);
  await move(95);
  await release();
  const max = await checkMove(reverse, 10.988, true);
  assert.equal(max.cues[5].a, 59.9);
  await history();
  await start(45);
  await move(5);
  await release();
  const min = await checkMove(reverse, -9.9, true);
  assert.equal(min.cues[1].b, 10.1);
  await history();
  assert.deepEqual(await state(), reverse);
  await clips.nth(6).click();
  assert.equal(await page.locator('.lyricPicked').count(), 0);
  assert.equal(await page.inputValue('#words'), original.cues[6].text);
  console.log('Reverse selection, checked singers, Alt, both overshoot limits and single-click outside passed.');

  // Real file import on an otherwise empty timeline. Small clips have no
  // usable center at this zoom if any single-cue handles capture the pointer.
  await page.keyboard.press('Control+n');
  await page.click('#actionOk');
  await page.waitForFunction(() => !working && !$('projectStart').open);
  await idle();
  const lrc = Array.from({ length: 240 }, (_, i) =>
    '[00:' + Math.floor(i / 4) + '.' + String((i % 4) * 25).padStart(2, '0') + ']第' + i + '句'
  ).join('\n');
  await page.setInputFiles('#lrc', { name: '密集歌词.lrc', mimeType: 'text/plain', buffer: Buffer.from(lrc) });
  await page.waitForFunction(() => p.rows[0].length === 240);
  await select(6.28, 52.58);
  const dense = await state();
  assert(dense.picked.length > 180);
  const held = await clips.nth(100).elementHandle();
  await start(30);
  await move(35);
  await release();
  const result = await checkMove(dense, 0.15, true);
  assert(await held.evaluate(node => node.isConnected), 'Dense groups should not rebuild the timeline');
  assert.match(await held.getAttribute('title'), /00:25\.150/);
  assert.equal(round(result.cues[dense.picked.first].a - dense.cues[dense.picked.first].a), 0.15);
  await history();
  assert.deepEqual(await state(), dense);

  const filename = path.join(dir, '整体移动.escproj');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
  }, filename);
  await history('y');
  await fileAction(page, 'saveAs');
  await idle();
  await fileAction(page, 'new');
  await idle();
  await fileAction(page, 'open');
  await idle();
  assert.deepEqual((await state()).cues, result.cues);
  assert.equal((await state()).picked, null, 'Selection is transient, the timing is saved');
  console.log('Dense imported LRC, no singers, one undo step, saving and reopening passed.');

  // At both ends of a full song the user still sees why nothing moves.
  await select(0.1, 80);
  const full = await state();
  assert.equal(full.picked.length, 240);
  await start(45);
  await move(60);
  assert.match(await page.innerText('#targetNames'), /已到结尾/);
  await move(24);
  assert.match(await page.innerText('#targetNames'), /已到开头/);
  await release();
  assert.deepEqual(await state(), full);
  assert.equal(await page.evaluate(() => dirty), false);
  await keys('Escape');
  assert.equal((await state()).picked, null);
  // Hit project limits with room to travel, including a zoomed and scrolled timeline.
  await page.evaluate(() => {
    p.rows[0] = [{ a: 15, b: 31, text: '甲' }, { a: 40, b: 60, text: '乙' }, { a: 65, b: 103, text: '丙' }];
    refreshAll();
  });
  await select(20, 90);
  const ends = await state();
  await start(50);
  await move(3);
  await release();
  await checkMove(ends, -15, true);
  await history();
  await start(50);
  await move(100);
  await release();
  await checkMove(ends, 17, true);
  await history();
  await page.evaluate(() => {
    seek(50);
    $('zoom').value = 3;
    $('zoom').dispatchEvent(new Event('input'));
  });
  assert(await page.evaluate(() => $('scroll').scrollLeft > 0));
  const zoomed = await state();
  await start(50);
  await move(54);
  await release();
  await checkMove(zoomed, 4, true);
  await history();
  assert.deepEqual(await state(), zoomed);
  console.log('Locked full-song selection, both ends and zoomed and scrolled movement passed.');

  // An empty project has a uniform background. Decode the exported frames
  // to check the new cue times and the two silent gaps independently of p.
  await keys('Control+n');
  await page.click('#actionOk');
  await page.waitForFunction(() => !working && !$('projectStart').open);
  await idle();
  await page.click('[data-tab=scene]');
  await page.fill('#duration', '4');
  await keys('Enter');
  await page.setInputFiles('#lrc', {
    name: '三句.lrc', mimeType: 'text/plain',
    buffer: Buffer.from('[00:00.20]第一句\n[00:00.80]\n[00:01.00]第二句\n[00:01.60]\n[00:01.80]第三句\n[00:02.40]'),
  });
  await page.waitForFunction(() => p.duration === 4 && !count() && p.rows[0].length === 3);
  await select(0.4, 2.2);
  await start(1.2);
  await move(2.2);
  await release();
  assert.deepEqual((await state()).cues.map(c => [c.a, c.b]), [[1.2, 1.8], [2, 2.6], [2.8, 3.4]]);
  const movie = path.join(dir, '歌词整体移动.mp4');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, movie);
  await page.click('#export');
  for (const [key, value] of Object.entries({ format: 'mp4', res: '720', fps: '30', quality: 'standard' }))
    await page.selectOption('#' + key, value);
  await page.click('#render');
  await page.waitForSelector('#result[open], #error[open]', { timeout: 90000 });
  await idle();
  const pixels = 180 * 60;
  const frames = execFileSync(process.env.FFMPEG_PATH || path.resolve('vendor/ffmpeg.exe'), [
    '-nostdin', '-v', 'error', '-i', movie, '-vf', 'crop=360:120:300:300,scale=180:60:flags=area,format=gray',
    '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1',
  ], { windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
  assert.equal(frames.length, pixels * 120);
  for (let frame = 0; frame < 120; frame++) {
    let diff = 0;
    for (let i = 0; i < pixels; i++) diff += Math.abs(frames[frame * pixels + i] - frames[i]);
    const age = frame >= 84 ? frame - 84 : frame >= 60 ? frame - 60 : frame - 36;
    if (age < 0 || age >= 18) assert(diff / pixels < 1, 'Unexpected text at frame ' + frame);
    if (age >= 12 && age < 18) assert(diff / pixels > 2, 'Missing shifted lyric at frame ' + frame);
  }
  console.log('Decoded 120 MP4 frames from a blank project. All three moved cues and both gaps passed.');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
