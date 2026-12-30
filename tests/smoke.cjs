'use strict';

// npm run smoke exercises the development app. Set ESC_EXE to an installed
// EachSingsChallenges.exe for the exact same test against the distribution.
const { loadExample, fileAction, seconds, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core');
const { execFileSync, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { setTimeout: sleep } = require('node:timers/promises');
const { readProject } = require('../src/project.cjs');

const root = path.resolve(__dirname, '..');
const ffmpeg = path.join(root, 'vendor', 'ffmpeg.exe');
const base = path.join(root, 'tmp', 'smoke');
fs.mkdirSync(base, { recursive: true });
const dir = fs.mkdtempSync(path.join(base, process.env.ESC_EXE ? 'installed-' : 'dev-'));
const files = {
  wav: path.join(dir, '测试信号 2.5 秒.wav'),
  escproj: path.join(dir, '演唱工程.escproj'),
  esctpl: path.join(dir, '排版模板.esctpl'),
  mp4: path.join(dir, '测试成片.mp4'),
};
const lyric = '第二句示例';
const opts = { windowsHide: true, timeout: 30000, maxBuffer: 4 * 1024 * 1024 };

async function waitForFile(file) {
  for (let n = 0; n < 150; n++) {
    if (fs.existsSync(file) && fs.statSync(file).size) return;
    await sleep(100);
  }
  assert.fail('Missing output ' + file);
}

function verifyMovie() {
  // Probe with FFmpeg itself so a clean checkout needs no extra FFprobe install.
  const probe = spawnSync(
    ffmpeg,
    [
      '-nostdin',
      '-hide_banner',
      '-i',
      files.mp4,
      '-map',
      '0:a:0',
      '-ac',
      '1',
      '-ar',
      '48000',
      '-f',
      's16le',
      'pipe:1',
    ],
    opts
  );
  if (probe.error) throw probe.error;
  const report = String(probe.stderr);
  assert.equal(probe.status, 0, report);
  assert.match(report, /Duration: 00:00:02\.50/);
  assert.match(report, /Video: h264[^\n]*960x720[^\n]*30 fps/);
  assert.match(report, /Audio: aac[^\n]*48000 Hz/);
  const pcm = probe.stdout;
  assert(Math.abs(pcm.length / 96000 - 2.5) < 0.05, 'Unexpected audio duration');
  // Decode around the middle. A silent AAC track would also pass a codec check.
  let power = 0;
  for (let i = 48000; i < 96000; i++) power += pcm.readInt16LE(i * 2) ** 2;
  assert(Math.sqrt(power / 48000) > 500, 'The exported signal is silent');

  // Decode every frame, reducing the top-row third avatar to a mean brightness.
  // The 0.4–1.8 s selection is [12, 54) at 30 fps, even after save and reopen.
  const frame = execFileSync(
    ffmpeg,
    [
      '-hide_banner',
      '-nostdin',
      '-v',
      'error',
      '-i',
      files.mp4,
      '-map',
      '0:v:0',
      '-vf',
      'crop=64:64:568:82,scale=1:1:flags=area,format=gray',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    opts
  );
  assert.equal(frame.length, 75, 'Unexpected frame count');
  assert(frame[12] - frame[11] > 35, 'Missing activation at frame 12');
  assert(frame[53] - frame[54] > 35, 'Missing deactivation at frame 54');
  // The separate lyric clip must appear and disappear while the avatar is lit.
  const strip = execFileSync(
    ffmpeg,
    [
      '-hide_banner',
      '-nostdin',
      '-v',
      'error',
      '-i',
      files.mp4,
      '-map',
      '0:v:0',
      '-vf',
      'crop=320:100:320:310,scale=160:50:flags=area,format=gray',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    opts
  );
  const delta = (a, b) => {
    let sum = 0;
    const pixels = 160 * 50;
    for (let i = 0; i < pixels; i++) sum += Math.abs(strip[a * pixels + i] - strip[b * pixels + i]);
    return sum / pixels;
  };
  const fade = [21, 24, 27, 33].map((i) => delta(20, i));
  console.log('Mean lyric brightness changes during fade-in', fade);
  assert(fade[0] < 2 && fade[1] > fade[0] + 1 && fade[2] > fade[1], 'Lyrics should fade in from frame 21');
  assert(fade[3] > fade[2] && delta(33, 47) < 2, 'Lyrics should reach full opacity and hold');
  assert(delta(47, 48) > 2, 'Lyrics did not end at frame 48');
  assert(delta(20, 48) < 2, 'The lyric strip did not return to its original state');
  console.log('MP4 H.264 960×720, 75 frames; audible AAC 48 kHz; active on frames 12–53, lyrics on 21–47.');
}

async function main() {
  console.log('Test output:', dir);
  execFileSync(
    ffmpeg,
    [
      '-nostdin',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=997:sample_rate=48000:duration=2.5',
      '-c:a',
      'pcm_s16le',
      files.wav,
    ],
    opts
  );
  const app = await _electron.launch({
    cwd: root,
    executablePath: process.env.ESC_EXE ? path.resolve(process.env.ESC_EXE) : require('electron'),
    args: ['--user-data-dir=' + path.join(dir, 'profile'), ...(process.env.ESC_EXE ? [] : [root])],
    timeout: 45000,
  });
  let page;
  const errors = [];
  try {
    // Stub only native user choices. Loading, decoding, rendering, project I/O
    // and media encoding all go through the unmodified app.
    await app.evaluate(({ dialog }, paths) => {
      const selections = [paths.wav, paths.esctpl, paths.escproj];
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selections.shift()] });
      dialog.showSaveDialog = async (_parent, options) => {
        const ext = options.filters[0].extensions[0];
        if (options.title.startsWith('新建工程')) return { canceled: false, filePath: paths.esctpl + '.escproj' };
        if (!paths[ext]) throw Error('Unexpected save format: ' + ext);
        return { canceled: false, filePath: paths[ext] };
      };
    }, files);
    page = await app.firstWindow();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => errors.push(e.message));

    const shot = (name) => page.screenshot({ path: path.join(dir, name + '.png') });
    const click = (selector) => page.locator(selector).click();
    const clip = (i) => '#lane' + i + ' .clip';
    const add = async (row, a, b) => {
      await click('#head' + row);
      await page.fill('#a', String(a));
      await page.fill('#b', String(b));
      await click('#addInterval');
      await page.waitForSelector(clip(row));
    };

    await loadExample(page);
    assert.match(await page.innerText('#time'), /^01:12/);
    assert.match(await page.innerText('#now'), /阿青/);
    assert.match(await page.innerText('#now'), /阿唱/);
    await handleQuestions(page);
    await shot('initial');
    await click('#load');
    await page.waitForFunction(() => document.querySelector('#song').textContent.includes('测试信号'));
    assert.equal(await page.locator('#tracks .clip').count(), 0);
    assert.equal(await seconds(page, 'duration'), 2.5);
    // This scenario verifies exact on/off frames. tests/fade.cjs additionally
    // verifies interpolated transitions in both the preview and the MP4.
    await click('[data-tab=scene]');
    await page.locator('#sceneStyles-fadeMs').evaluate((control) => {
      control.value = '0';
      control.dispatchEvent(new Event('input', { bubbles: true }));
      control.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await page.evaluate(() => p.fadeMs), 0);
    // The decoded MP4 must reflect the live edits, not these initial drafts.
    await add(2, 0.2, 2.2);
    await page.fill('#a', '0.4');
    await page.fill('#b', '1.8');
    assert.deepEqual(await page.evaluate(() => selected()), { a: 0.4, b: 1.8 });
    await add(8, 0.5, 1.9);
    await page.fill('#a', '0.7');
    await page.fill('#b', '1.6');
    assert.deepEqual(await page.evaluate(() => [selected().a, selected().b]), [0.7, 1.6]);
    await page.fill('#words', lyric);
    await page.locator('#words').blur();
    await shot('edited');

    await fileAction(page, 'saveAs');
    await waitForFile(files.escproj);
    const saved = await readProject(files.escproj);
    assert.equal(saved.template, false);
    assert.equal(saved.project.fadeMs, 0);
    assert.equal(saved.project.lyric.fx.motion, 'fade');
    assert.deepEqual(saved.audio, fs.readFileSync(files.wav));
    assert.deepEqual(saved.project.rows[2], [{ a: 0.4, b: 1.8 }]);
    assert.deepEqual(saved.project.rows[8], [{ a: 0.7, b: 1.6, text: lyric }]);

    await fileAction(page, 'template');
    await waitForFile(files.esctpl);
    const preset = await readProject(files.esctpl);
    assert.equal(preset.template, true);
    assert.equal(preset.project.fadeMs, 0);
    assert.equal(preset.audio, null);
    assert.equal(preset.project.rows.flat().length, 0);
    assert.deepEqual(preset.project.people, saved.project.people);

    // Remove the dependency on the original input before checking reopen.
    await fileAction(page, 'new');
    await page.waitForFunction(() => !working && !count() && !document.querySelector('#tracks .clip'));
    fs.renameSync(files.wav, files.wav + '.moved');
    await fileAction(page, 'open');
    await page.waitForFunction(() => !working && document.querySelector('#head2')?.textContent.includes('阿青'));
    assert.equal(await page.locator('#tracks .clip').count(), 0);
    await fileAction(page, 'open');
    await page.waitForSelector(clip(2));
    await click(clip(8));
    assert.equal(await page.inputValue('#words'), lyric);
    assert.equal(await page.evaluate(() => p.fadeMs), 0);
    assert.equal(await seconds(page, 'duration'), 2.5);
    assert.match(await page.innerText('#song'), /测试信号/);
    console.log('Embedded audio, timeline, lyrics, template and project reopen passed.');

    await click('#export');
    await page.waitForSelector('#exportDlg[open]');
    for (const [key, value] of Object.entries({
      format: 'mp4',
      res: '720',
      fps: '30',
      quality: 'standard',
    })) {
      await page.selectOption('#' + key, value);
    }
    await click('#render');
    await page.waitForSelector('#result[open], #error[open]', { timeout: 90000 });
    if (await page.isVisible('#error')) throw Error(await page.innerText('#message'));
    await shot('exported');
    assert(await page.isVisible('#result'));
    verifyMovie();
    assert.deepEqual(errors, []);
  } catch (err) {
    if (page && !page.isClosed()) {
      await page.screenshot({ path: path.join(dir, 'failure.png'), timeout: 3000 }).catch(() => {});
      console.error('UI message:', await page.textContent('#message').catch(() => ''), errors);
    }
    throw err;
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
