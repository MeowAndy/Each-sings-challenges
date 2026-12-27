'use strict';
// Exercise actual controls. Render a short, silent MP4 and compare the lyric
// region of decoded frames to the very same times drawn by the editor.
const { fileAction, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const base = path.join(root, 'tmp', 'lyrics');
fs.mkdirSync(base, { recursive: true });
const dir = fs.mkdtempSync(path.join(base, process.env.ESC_EXE ? 'packaged-' : 'dev-'));
const project = path.join(dir, '歌词样式.escproj');
const video = path.join(dir, '文字动效.mp4');
const ffmpeg = process.env.FFMPEG_PATH || path.join(root, 'vendor', 'ffmpeg.exe');

async function run() {
  const exe = process.env.ESC_EXE;
  console.log('Lyric effects', dir);
  const app = await _electron.launch({
    cwd: root,
    executablePath: exe ? path.resolve(exe) : require('electron'),
    args: ['--user-data-dir=' + path.join(dir, 'profile'), ...(exe ? [] : [root])],
  });
  let page;
  const errors = [];
  try {
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, project);
    page = await app.firstWindow();
    page.on('pageerror', (e) => errors.push(e.message));
    await handleQuestions(page);
    page.setDefaultTimeout(9500);
    const click = (id) => page.click('#' + id);
    const pick = (id, v) => page.selectOption('#' + id, v);
    const tab = (name) => page.click('[data-fx="' + name + '"]');
    const shot = (name) => page.screenshot({ path: path.join(dir, name + '.png') });
    await page.waitForFunction(() => document.getElementById('time')?.textContent.includes('01:12'));
    await click('head8');
    const tools = page.locator('#lyricTools button');
    assert.deepEqual(
      (await tools.allInnerTexts()).map((s) => s.trim()),
      ['文字效果', '字体库', '艺术字']
    );
    const fits = await tools.evaluateAll((buttons) => {
      const row = buttons[0].parentElement.getBoundingClientRect();
      const boxes = buttons.map((b) => b.getBoundingClientRect());
      return boxes.every(
        ({ top, left, right, width }, i) =>
          top === boxes[0].top &&
          width > 0 &&
          left >= (i ? boxes[i - 1].right : row.left) &&
          right <= row.right &&
          buttons[i].scrollWidth <= buttons[i].clientWidth + 1
      );
    });
    assert(fits, 'Lyric tools must fit on one line without overlap');
    await click('lyricLibrary');
    assert.equal(await page.innerText('#fontDlg[open] #fontTitle'), '歌词字体库');
    await page.click('#fontDlg .fontClose');
    await page.fill('#words', '山湖之间的歌');
    await pick('textStyles-font', 'ESCNotoSansSC');
    await click('lyricArt');
    await page.waitForSelector('#fxCards .artPick');
    assert((await page.locator('#fxCards .artPick').count()) >= 128);
    await pick('artCategory', '经典样式');
    assert.equal(await page.locator('#fxCards .artPick:visible').count(), 16);
    const images = new Set();
    for (let i = 0; i < 16; i++) {
      await page.locator('#fxCards .artPick:visible').nth(i).click();
      images.add(await page.locator('#fxPreview').evaluate((c) => c.toDataURL().slice(-24000)));
    }
    assert.equal(images.size, 16);
    await page.locator('#fxCards .artPick:visible').first().click();
    await page.evaluate(() => (document.querySelector('#fxCards').scrollTop = 0));
    assert(
      await page
        .locator('#fxCards .artPick:visible')
        .evaluateAll((cards) => cards.every((c) => c.scrollHeight <= c.clientHeight + 1))
    );
    await shot('art');
    await click('fxCompare');
    await click('fxCompare');
    await click('fxModeEdit');
    await shot('effects');
    await click('fxApply');
    assert.equal(await page.evaluate(() => p.lyric.fx.fill), 'linear');
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !working && p.lyric.fx.fill === 'solid' && p.lyric.fx.motion === 'fade');
    await page.keyboard.press('Control+y');
    await page.waitForFunction(() => !working && p.lyric.fx?.fill === 'linear');
    await click('lyricEffects');
    await pick('fxScope', 'cue');
    await pick('fx-fill', 'radial');
    await tab('light');
    await pick('fx-shadow', 'glow');
    await tab('shape');
    await click('fx-flipX');
    await click('fx-flipY');
    await page.locator('#fx-rotate').press('ArrowRight');
    await tab('animate');
    await pick('fx-motion', 'none');
    assert.equal(await page.innerText('#fxPlay'), '播放本句');
    for (const mode of ['fade', 'rise', 'flip', 'zoom', 'wipe', 'karaoke']) {
      await pick('fx-motion', mode);
      await page.waitForFunction(() => document.getElementById('fxPlay').textContent === '停止预览');
      await click('fxPlay');
    }
    await click('fxApply');
    const saved = await page.evaluate(() => selected().style);
    assert(saved.fx.flipX && saved.fx.flipY && saved.fx.rotate === 1);
    assert.equal(saved.fx.motion, 'karaoke');
    assert.equal(saved.fx.shadow, 'glow');
    assert.equal(await page.evaluate(() => p.rows.at(-1).filter((c) => c.style).length), 1);
    await click('lyricEffects');
    await click('fxReset');
    await page.keyboard.press('Escape');
    assert.deepEqual(await page.evaluate(() => selected().style), saved);
    await click('inheritLyric');
    assert.equal(await page.evaluate(() => !!selected().style), false);
    await click('undo');
    await page.waitForFunction(() => !working && selected()?.style);
    await fileAction(page, 'saveAs');
    await page.waitForFunction(() => !dirty && !working);
    assert(fs.existsSync(project));
    await fileAction(page, 'new');
    await page.waitForFunction(() => !working && p.lyric.fx.fill === 'solid' && p.lyric.fx.motion === 'fade');
    await fileAction(page, 'open');
    await page.waitForFunction(() => !working && p.lyric.fx?.fill === 'linear');
    assert.deepEqual(await page.evaluate(() => p.rows.at(-1).find((c) => c.style).style), saved);
    await page.evaluate(() => {
      const style = p.rows.at(-1).find((c) => c.style).style;
      p.duration = 1.5;
      p.ratio = '16:9';
      p.lyric.size = 12;
      p.fadeMs = 0;
      p.rows.at(-1).splice(
        0,
        Infinity,
        ...['flip', 'karaoke', 'none'].map((motion, i) => ({
          a: i * 0.5,
          b: i * 0.5 + 0.5,
          text: '山湖之间的歌',
          style: {
            ...style,
            fx: { ...style.fx, flipX: false, flipY: false, rotate: 0, motion, highlightColor: '#14ffda' },
          },
        }))
      );
      t = 1.2;
      choose(count(), p.rows.at(-1)[2]);
      refreshAll();
    });
    await page.evaluate(() => (document.querySelector('#toast').hidden = true));
    await shot('timeline');
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, video);
    await click('export');
    await pick('format', 'mp4');
    await pick('res', '720');
    await pick('fps', '30');
    await click('render');
    await page.waitForSelector('#result[open], #error[open]', { timeout: 90000 });
    if (await page.isVisible('#error')) throw Error(await page.innerText('#message'));
    const out = spawnSync(
      ffmpeg,
      ['-v', 'error', '-i', video, '-vf', 'crop=640:160:320:280,format=rgb24', '-f', 'rawvideo', 'pipe:1'],
      { windowsHide: true, maxBuffer: 20000000 }
    );
    assert.equal(out.status, 0, String(out.stderr));
    const pixels = 640 * 160 * 3;
    assert.equal(out.stdout.length, 45 * pixels);
    const delta = (a, b) => {
      let sum = 0;
      for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
      return sum / a.length;
    };
    let prev;
    for (const index of [0, 3, 8, 16, 23, 29, 38]) {
      const raw = await page.evaluate((index) => {
        const c = document.createElement('canvas');
        c.width = 1280;
        c.height = 720;
        Stage.draw(c, p, index / 30 + 1e-9);
        const rgba = c.getContext('2d').getImageData(320, 280, 640, 160).data;
        const rgb = rgba.filter((_, i) => i % 4 !== 3);
        let s = '';
        for (let a = 0; a < rgb.length; a += 8192) s += String.fromCharCode(...rgb.subarray(a, a + 8192));
        return btoa(s);
      }, index);
      const decoded = out.stdout.subarray(index * pixels, (index + 1) * pixels);
      const error = delta(decoded, Buffer.from(raw, 'base64'));
      const change = prev ? delta(decoded, prev) : 0;
      console.log({ index, error, change });
      assert(error < 9);
      if ([3, 8, 23, 29, 38].includes(index)) assert(change > 1, 'missing animated change ' + index);
      prev = decoded;
    }
    await click('result [data-close]');
    await click('lyricEffects');
    await pick('fxScope', 'global');
    await page.check('#fxAll');
    await click('fxApply');
    assert(await page.evaluate(() => p.rows.at(-1).every((c) => !c.style)));
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(errors);
    if (page) await page.screenshot({ path: path.join(dir, 'error.png') }).catch(() => {});
    throw e;
  } finally {
    await app.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
