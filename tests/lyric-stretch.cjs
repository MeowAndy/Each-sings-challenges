'use strict';

const assert = require('node:assert/strict');
const { runExample } = require('./editor-driver.cjs');
const { fileAction } = require('./ui-helpers.cjs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

runExample(async ({ app, page, dir, history, idle, shot }) => {
  const read = () => page.evaluate(() => ({ lyric: p.lyric, band: p.band, rows: p.rows, depth: past.length }));
  const shape = () => page.locator('#selection').boundingBox();
  const clips = page.locator('.lyr .clip');
  const key = (k) => page.keyboard.press(k);
  const near = (value, expected, tolerance = 1.2) =>
    assert(Math.abs(value - expected) < tolerance, value + ' expected ' + expected);
  async function drag(corner, dx, dy, { proportional, cancel, capture } = {}) {
    const node = page.locator('[data-corner=' + corner + ']');
    // Wait for the canvas resize following a track, duration or tab change.
    await node.hover();
    const handle = await node.boundingBox();
    assert(handle?.width > 0);
    const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    assert.equal(await node.evaluate((n, [x, y]) => document.elementFromPoint(x, y) === n, [x, y]), true);
    await page.waitForFunction((corner) => document.querySelector('[data-corner=' + corner + ']').matches(':hover'), corner);
    if (proportional) await page.keyboard.down('Shift');
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 7 });
    if (capture) await shot('stretch');
    if (cancel) await key('Escape');
    await page.mouse.up();
    if (proportional) await page.keyboard.up('Shift');
    await idle();
    assert.equal(await page.getAttribute('#selection', 'data-size'), null);
  }
  await clips.nth(0).click();
  const original = await read();
  for (const [corner, dirX, dirY] of [['se', 1, 1], ['sw', -1, 1], ['nw', -1, -1], ['ne', 1, -1]]) {
    const before = await shape();
    await drag(corner, dirX * 47, dirY * 13, { capture: corner === 'se' });
    const current = await shape(), result = await read();
    near(current.width, before.width + 47);
    near(current.height, before.height + 13);
    near(current.x + (dirX < 0 ? current.width : 0), before.x + (dirX < 0 ? before.width : 0));
    near(current.y + (dirY < 0 ? current.height : 0), before.y + (dirY < 0 ? before.height : 0));
    assert.equal(result.depth, original.depth + 1);
    assert.deepEqual(result.band, original.band);
    assert.deepEqual(result.rows, original.rows);
    assert(result.lyric.stretchX > 100 && result.lyric.stretchY > 100);
    await history();
    assert.deepEqual(await read(), original);
    await history('y');
    assert.deepEqual(await read(), result);
    await history();
  }
  console.log('All four corner handles move the real text, fix the opposite corner and undo as one operation.');
  await drag('se', 45, 15, { cancel: true });
  assert.deepEqual(await read(), original);
  await drag('se', 0, 0);
  assert.deepEqual(await read(), original);
  const before = await shape();
  await drag('nw', 30, 12, { proportional: true });
  const smaller = await shape();
  assert(smaller.width < before.width && smaller.height < before.height);
  near(smaller.width / smaller.height, before.width / before.height, 0.02);
  await history();
  await drag('ne', 24, 0);
  const widened = await read();
  assert(widened.lyric.stretchX > 100);
  assert.equal(widened.lyric.stretchY, 100);
  await page.click('details:has(#extraText) summary');
  await page.click('#resetStretch');
  assert.equal((await read()).lyric.stretchX, 100);
  await history();
  assert.deepEqual(await read(), widened);
  await history();
  await key('Delete');
  const blank = await read();
  assert.equal(blank.rows.at(-1).length, 11);
  const gap = await shape();
  assert.equal((await page.innerText('#selection')).trim(), '');
  const startX = gap.x + gap.width * 0.12, startY = gap.y + gap.height * 0.7;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 44, startY - 20, { steps: 6 });
  await page.mouse.up();
  await idle();
  const movedGap = await read();
  assert.ok(movedGap.lyric.x > blank.lyric.x && movedGap.lyric.y < blank.lyric.y);
  assert.deepEqual(movedGap.band, blank.band);
  assert.deepEqual(movedGap.rows, blank.rows);
  await history();
  assert.deepEqual(await read(), blank);
  await drag('se', -43, -11);
  const resized = await read();
  assert(resized.lyric.width < blank.lyric.width && resized.lyric.height < blank.lyric.height);
  assert.equal(resized.lyric.stretchX, 100);
  await history();
  await history();
  assert.deepEqual(await read(), original);
  console.log('Cancel, no-op, aspect lock, independent horizontal stretch, reset, and empty-region handles passed.');

  // Small empty harmony frame, with a visible lyric and band behind it.
  // Drag from the gap between the outline and the element's content box.
  await page.evaluate(() => seek(1));
  await page.click('#addLyricTrack');
  await page.evaluate(() => {
    for (const [name, value] of [['textStyles-width', 24], ['textStyles-height', 7],
      ['extraText-x', 50], ['extraText-y', 50]]) {
      const slider = $(name);
      slider.value = value;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      slider.dispatchEvent(new Event('change', { bubbles: true }));
    }
    document.querySelector('.right').scrollTop = 0;
  });
  const small = await shape();
  const stage = await page.locator('#stage').boundingBox();
  near(small.width, stage.width * 0.24);
  near(small.height, stage.height * 0.07);
  const moveFrame = async (x, y, dx, dy) => {
    await page.mouse.move(x, y);
    assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, [x, y]), 'selection');
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    assert.equal(await page.evaluate(() => $('selection').textContent.trim()), '');
    await page.mouse.up();
    await idle();
  };
  const backing = await page.evaluate(() => [p.band, p.lyric, p.rows, p.people]);
  await moveFrame(small.x + small.width / 2, small.y + small.height / 2, -32, 13);
  assert.deepEqual(await page.evaluate(() => [p.band, p.lyric, p.rows, p.people]), backing);
  await history();
  await moveFrame(small.x + small.width - 2, small.y + small.height / 2, -stage.width * 0.31, -stage.height * 0.13);
  const offset = await shape();
  near(offset.x, small.x - stage.width * 0.31);
  near(offset.y, small.y - stage.height * 0.13);
  assert.equal(await page.inputValue('#lyricTrack'), '1');
  assert.deepEqual(await page.evaluate(() => [p.band, p.lyric, p.rows, p.people]), backing);
  await page.mouse.move(5, 5);
  await page.evaluate(() => { document.querySelector('.right').scrollTop = 0; });
  await page.waitForSelector('#toast', { state: 'hidden' });
  await shot('caption-box');
  await moveFrame(offset.x - 2, offset.y + offset.height / 2, 44, 15);
  near((await shape()).x, offset.x + 44);
  await history();
  near((await shape()).x, offset.x);
  assert.equal((await read()).depth, original.depth + 6);
  for (let i = 0; i < 6; i++) await history();
  assert.deepEqual(await read(), original);
  console.log('Small harmony frame moves from the center, inside edge and outline margin without changing covered elements.');

  const project = path.join(dir, '歌词拉伸.escproj');
  const video = path.join(dir, '歌词拉伸.mp4');
  await app.evaluate(({ dialog }, { project, video }) => {
    dialog.showSaveDialog = async (_, options) => ({
      canceled: false,
      filePath: options.defaultPath.endsWith('.mp4') ? video : project,
    });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] });
  }, { project, video });
  await page.click('[data-tab=scene]');
  await page.fill('#duration', '1');
  await key('Enter');
  await clips.nth(0).click();
  await drag('se', 57, 11);
  const changed = await read();
  await fileAction(page, 'saveAs');
  await page.waitForFunction(() => !dirty && !working);
  await fileAction(page, 'new');
  await page.waitForFunction(() => !working && p.duration === 120);
  await fileAction(page, 'open');
  await page.waitForFunction(() => !working && p.duration === 1);
  assert.deepEqual((await read()).lyric, changed.lyric);
  await page.click('#export');
  await page.selectOption('#res', '720');
  await page.selectOption('#fps', '30');
  await page.click('#render');
  await page.waitForSelector('#result[open], #error[open]', { timeout: 90000 });
  assert(!(await page.isVisible('#error')), await page.innerText('#message'));
  const frame = execFileSync(process.env.FFMPEG_PATH || path.resolve('vendor/ffmpeg.exe'), [
    '-v', 'error', '-ss', '0.6', '-i', video, '-frames:v', '1',
    '-vf', 'crop=600:160:180:280,format=rgb24', '-f', 'rawvideo', 'pipe:1',
  ], { windowsHide: true });
  const [stretched, normal] = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 960;
    c.height = 720;
    return [p, { ...p, lyric: { ...p.lyric, stretchX: 100, stretchY: 100 } }].map((q) => {
      Stage.draw(c, q, 0.6);
      const rgba = c.getContext('2d').getImageData(180, 280, 600, 160).data;
      const rgb = rgba.filter((_, i) => i % 4 !== 3);
      let body = '';
      for (let a = 0; a < rgb.length; a += 8192) body += String.fromCharCode(...rgb.subarray(a, a + 8192));
      return btoa(body);
    });
  });
  const delta = (b64) => {
    const expected = Buffer.from(b64, 'base64');
    assert.equal(frame.length, expected.length);
    let sum = 0;
    for (let i = 0; i < expected.length; i++) sum += Math.abs(expected[i] - frame[i]);
    return sum / frame.length;
  };
  console.log('Saved and reopened. Mean channel difference of decoded MP4 vs resized and normal lyrics:', delta(stretched), delta(normal));
  assert(delta(stretched) < 6 && delta(stretched) + 2 < delta(normal));
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
