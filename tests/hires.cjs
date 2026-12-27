'use strict';

// Exercise each export through Electron's UI. Keep the four clips short and
// encode/decode sequentially to avoid concurrent 8K buffers.
const { waitForEditor, fileAction, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const root = path.resolve(__dirname, '..');
const base = path.join(root, 'tmp', 'hires');
fs.mkdirSync(base, { recursive: true });
const packaged = Boolean(process.env.ESC_EXE);
const dir = fs.mkdtempSync(path.join(base, packaged ? 'installed-' : 'dev-'));
const ffmpeg = process.env.FFMPEG_PATH || path.join(root, 'vendor', 'ffmpeg.exe');
const duration = 0.3;

function verify(output, width, height, fps) {
  const result = spawnSync(
    ffmpeg,
    [
      '-hide_banner',
      '-nostdin',
      '-xerror',
      '-threads',
      '2',
      '-i',
      output,
      '-map',
      '0:v:0',
      '-vf',
      'scale=16:9:flags=area,format=gray',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { windowsHide: true, timeout: 90000, maxBuffer: 1024 * 1024 }
  );
  if (result.error) throw result.error;
  const report = String(result.stderr);
  assert.equal(result.status, 0, report);
  const input = report.split('Stream mapping:')[0];
  const video = input.split(/\r?\n/).find((line) => line.includes('Video:'));
  assert(video && /Video: h264/.test(video), input);
  assert(video.includes(width + 'x' + height), video);
  assert.equal(Number(video.match(/([\d.]+) fps/)?.[1]), fps, video);
  assert.match(input, /Audio: aac[^\n]*48000 Hz/);
  const size = 16 * 9;
  const frames = result.stdout.length / size;
  assert.equal(frames, Math.round(duration * fps), report);
  for (let i = 0; i < frames; i++) {
    const pixels = result.stdout.subarray(i * size, (i + 1) * size);
    assert(Math.max(...pixels) - Math.min(...pixels) > 30, 'Blank frame ' + i);
  }
  console.log(path.basename(output), frames, 'frames decoded', video.trim());
}

async function main() {
  console.log('High-resolution export evidence:', dir);
  const app = await _electron.launch({
    cwd: root,
    executablePath: packaged ? path.resolve(process.env.ESC_EXE) : require('electron'),
    args: ['--user-data-dir=' + path.join(dir, 'profile'), ...(packaged ? [] : [root])],
    timeout: 45000,
  });
  let page;
  const errors = [];
  try {
    page = await app.firstWindow();
    page.on('pageerror', (e) => errors.push(e.message));
    await handleQuestions(page);
    page.setDefaultTimeout(15000);
    await app.evaluate(({ dialog }) => {
    });
    const choose = (id, value) => page.selectOption('#' + id, String(value));
    const values = (id) =>
      page.locator('#' + id).evaluate((select) =>
        Array.from(select.options)
          .filter((o) => !o.disabled && !o.hidden)
          .map((o) => o.value)
      );
    const summary = async (w, h) => {
      const info = (await page.innerText('#videoInfo')).replace(/\s/g, '');
      assert(info.includes(w + '×' + h), info);
    };
    await waitForEditor(page);
    await fileAction(page, 'new');
    await page.waitForFunction(() => !working && p.rows.every((r) => r.length === 0));
    await page.click('[data-tab="scene"]');
    await page.click('#original');
    await page.waitForFunction(() => !working && p.background === Stage.defaults().background);
    await page.fill('#duration', String(duration));
    await page.locator('#duration').blur();
    await page.waitForFunction((n) => p.duration === n, duration);
    assert.equal(await page.inputValue('#ratio'), '4:3');

    for (const [ratio, width, height, fps, kbps] of [
      ['16:9', 1920, 1080, 120, 10000],
      ['16:9', 3840, 2160, 120, 32000],
      ['16:9', 7680, 4320, 30, 64000],
      ['256:135', 8192, 4320, 30, 64000],
    ]) {
      const id = width + 'x' + height + '-' + fps;
      const output = path.join(dir, id + '.mp4');
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
      }, output);
      await page.click('#export');
      await page.waitForSelector('#exportDlg[open]');
      await choose('format', 'mp4');
      if (width === 1920) {
        for (const option of ['project', '16:9', '256:135'])
          assert((await values('exportRatio')).includes(option), option);
        await choose('exportRatio', 'project');
        await choose('res', 1080);
        await summary(1440, 1080);
        await choose('exportRatio', '16:9');
        for (const n of [720, 1080, 1440, 2160, 4320]) assert((await values('res')).includes(String(n)));
        await choose('res', 2160);
        await choose('fps', 120);
        await choose('res', 4320);
        assert(Number(await page.inputValue('#fps')) <= 30);
        assert((await values('fps')).every((n) => Number(n) <= 30));
      }
      await choose('exportRatio', ratio);
      await choose('res', height);
      const rates = (await values('fps')).map(Number);
      assert.equal(Math.max(...rates), height === 4320 ? 30 : 120);
      await choose('fps', fps);
      await choose('quality', 'standard');
      await summary(width, height);
      assert.equal(Number(await page.inputValue('#fps')), fps);
      const preview = await page.locator('#mini').evaluate((c) => c.width / c.height);
      assert(Math.abs(preview - width / height) < 0.005);
      const bitrate = await page.innerText('#bitrate');
      assert.deepEqual(bitrate.replaceAll(',', '').match(/\d+/g).map(Number), [kbps, 320]);
      console.log(id, 'bitrate', bitrate);
      await page.screenshot({ path: path.join(dir, id + '.png') });
      await page.click('#render');
      await page.waitForSelector('#result[open], #error[open]', { timeout: 180000 });
      if (await page.isVisible('#error')) throw Error(await page.innerText('#message'));
      await page.click('#result [data-close]');
      assert.equal(await page.inputValue('#ratio'), '4:3');
      assert.equal(await page.evaluate(() => p.ratio), '4:3');
      verify(output, width, height, fps);
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    if (page && !page.isClosed()) {
      await page.screenshot({ path: path.join(dir, 'failure.png'), timeout: 3000 }).catch(() => {});
      console.error('Renderer errors:', errors, await page.textContent('#message').catch(() => ''));
    }
    throw error;
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
