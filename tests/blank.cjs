'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { fileAction, waitForEditor } = require('./ui-helpers.cjs');
const { runEditor } = require('./editor-driver.cjs');
const { readProject } = require('../src/project.cjs');

runEditor(async ({ app, page, dir, idle, history, shot }) => {
  const click = (id) => page.click('#' + id);
  const fresh = async () => {
    await waitForEditor(page);
    assert.equal(await page.inputValue('#project'), '未命名工程');
    assert.equal(await page.innerText('#time'), '00:00.00');
    assert.equal(await page.innerText('#personCount'), '0 人');
    assert.equal(await page.innerText('#bgCaption'), '未添加背景');
    assert.equal(await page.locator('#members button, .clip, .lane:not(.lyr)').count(), 0);
    assert.equal(await page.locator('.lane.lyr:visible').count(), 1);
    assert(await page.isVisible('#importFaces'));
    assert(!(await page.isVisible('#selection')));
    assert(await page.isDisabled('#undo'));
    assert(await page.isDisabled('#redo'));
    assert(await page.evaluate(() => {
      const c = $('stage');
      const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      const colors = new Uint32Array(pixels.data.buffer);
      const middle = colors[Math.floor(c.height / 2) * c.width];
      return !dirty && !media && !bytes && !p.background && p.band.opacity === 40 && p.band.fullWidth &&
        !p.intro.enabled && !p.outro.enabled && !count() && p.rows.length === 1 && !p.rows[0].length &&
        t === 0 && row === 0 && idx === -1 && !selectedLayer &&
        pixels.data[3] === 255 && middle !== colors[0] &&
        colors.every((pixel, i) => pixel === colors[Math.floor(i / c.width) * c.width]);
    }), 'The white band should be the only visible content on an empty canvas');
    for (const toggle of ['bandToggle', 'sceneBandToggle']) {
      assert.equal(await page.getAttribute('#' + toggle, 'aria-pressed'), 'true');
      assert.equal(await page.textContent('#' + toggle), '关闭白底');
    }
  };
  const pathForDialogs = (file) => app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
  }, file);
  const chooseFiles = async (button, files) => {
    const picker = page.waitForEvent('filechooser');
    await click(button);
    await (await picker).setFiles(files);
    await idle();
  };
  const project = path.join(dir, '起点.escproj');
  const song = path.join(dir, '新歌.wav');
  const lrc = path.join(dir, '新歌.lrc');
  const template = path.join(dir, '自选模板.esctpl');
  const icon = path.resolve('src/icon.png');

  await fresh();
  await page.mouse.move(1, 1);
  await shot('blank-start');
  await page.click('#stage', { position: { x: 12, y: 12 } });
  assert(await page.isVisible('#scene'));
  await click('sceneBandToggle');
  await page.locator('#stage').hover();
  assert(!(await page.isVisible('#highlight')), 'A fully transparent band should not intercept the canvas');
  await history();
  assert.equal(await page.evaluate(() => p.band.opacity), 40);
  await click('original');
  await idle();
  assert(await page.evaluate(() => p.background === Stage.defaults().background));
  await history();
  assert.equal(await page.evaluate(() => p.background), '');
  await chooseFiles('background', icon);
  assert(await page.evaluate(() => p.background.startsWith('data:image/webp')));
  await page.keyboard.press('Control+n');
  await page.waitForSelector('#actionDlg[open]');
  await click('actionCancel');
  await idle();
  assert(await page.evaluate(() => !!p.background));
  await page.keyboard.press('Control+n');
  await click('actionOk');
  await fresh();
  console.log('Real startup, full-width white band, background controls, undo, cancelled and confirmed Ctrl+N passed.');

  await pathForDialogs(project);
  await fileAction(page, 'saveAs');
  await idle();
  const saved = await readProject(project);
  assert.deepEqual(saved.project.people, []);
  assert.deepEqual(saved.project.rows, [[]]);
  // The on-disk placeholder for older readers must decode and be transparent.
  assert(await page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.drawImage(image, 0, 0);
    return image.naturalWidth === 1 && image.naturalHeight === 1 && ctx.getImageData(0, 0, 1, 1).data[3] === 0;
  }, saved.project.background));
  await fileAction(page, 'open');
  await fresh();
  await click('addInterval');
  await page.waitForSelector('#words:enabled');
  assert.equal(await page.evaluate(() => p.rows[0].length), 1);
  await history();
  assert.deepEqual(await page.evaluate(() => p.rows), [[]]);

  execFileSync(process.env.FFMPEG_PATH || path.resolve('vendor/ffmpeg.exe'), [
    '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '2.5', song,
  ], { windowsHide: true });
  await pathForDialogs(song);
  await click('load');
  await idle();
  assert(await page.evaluate(() => p.duration === 2.5 && !!media && t === 0 && !count() && !p.background));
  fs.writeFileSync(lrc, '[00:00.00]第一句\n[00:01.30]第二句');
  await page.click('[data-tab=lyrics]');
  await chooseFiles('importLrc', lrc);
  await page.waitForFunction(() => p.rows[0].length === 2);
  const lyrics = await page.evaluate(() => p.rows[0]);
  await page.click('[data-tab=people]');
  const bytes = fs.readFileSync(icon);
  await chooseFiles('importFaces', ['甲.png', '乙.png'].map((name) => ({ name, mimeType: 'image/png', buffer: bytes })));
  assert(await page.evaluate(() => count() === 2 && p.people.every((u) => u.art.startsWith('data:image/webp'))));
  assert.deepEqual(await page.evaluate(() => p.rows), [[], [], lyrics]);
  await history();
  assert.deepEqual(await page.evaluate(() => p.rows), [lyrics]);
  await history('y');
  assert.deepEqual(await page.evaluate(() => p.rows), [[], [], lyrics]);
  await page.fill('#name', '嘉宾');
  await page.locator('#name').blur();
  await page.click('[data-tab=scene]');
  await chooseFiles('background', icon);
  await click('sceneBandToggle');
  const look = await page.evaluate(() => [p.people, p.background, p.band.opacity]);
  assert.equal(look[2], 0);
  await pathForDialogs(template);
  await fileAction(page, 'template');
  await idle();
  await pathForDialogs(project);
  await fileAction(page, 'saveAs');
  await idle();
  await fileAction(page, 'new');
  await fresh();
  await fileAction(page, 'open');
  await idle();
  assert.deepEqual(await page.evaluate(() => [p.people, p.background, p.band.opacity]), look);
  assert.deepEqual(await page.evaluate(() => p.rows), [[], [], lyrics]);
  assert(await page.evaluate(() => !!media && p.duration === 2.5));
  await page.reload();
  await fresh();
  await pathForDialogs(template);
  await fileAction(page, 'open');
  await idle();
  assert.deepEqual(await page.evaluate(() => [p.people, p.background, p.band.opacity]), look);
  assert.deepEqual(await page.evaluate(() => p.rows), [[], [], []]);
  assert(await page.evaluate(() => !media && !p.audioName));
  console.log('Empty save/reopen, first lyrics, audio duration, LRC, batch portraits, project, reload and template passed.');
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
