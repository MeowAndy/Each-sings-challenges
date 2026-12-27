'use strict';

// Use a generated test tone. The analyser measures the editor's output before
// a silent test-only sink, so a 200% preview never reaches the speakers.
const { fileAction, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { readProject } = require('../src/project.cjs');

const root = path.resolve(__dirname, '..');
const base = path.join(root, 'tmp', 'volume');
fs.mkdirSync(base, { recursive: true });
const packaged = Boolean(process.env.ESC_EXE);
const dir = fs.mkdtempSync(path.join(base, packaged ? 'installed-' : 'dev-'));
const wav = path.join(dir, '音量测试.wav');
const project = path.join(dir, '音量测试.escproj');
const ffmpeg = path.join(root, 'vendor', 'ffmpeg.exe');

function media(...args) {
  return execFileSync(ffmpeg, ['-nostdin', '-v', 'error', ...args], {
    windowsHide: true,
    timeout: 30000,
    maxBuffer: 2 * 1024 * 1024,
  });
}

function decodedLevel(file) {
  const pcm = media('-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 's16le', 'pipe:1');
  assert(Math.abs(pcm.length / 96000 - 5) < 0.025);
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 2).subarray(4800, 24000);
  return Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
}

async function main() {
  console.log('Volume test:', dir);
  media('-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=5', wav);
  const app = await _electron.launch({
    cwd: root,
    executablePath: packaged ? path.resolve(process.env.ESC_EXE) : require('electron'),
    args: ['--user-data-dir=' + path.join(dir, 'profile'), ...(packaged ? [] : [root])],
  });
  let page;
  const errors = [];
  try {
    await app.evaluate(
      ({ dialog }, files) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [files.shift()] });
      },
      [wav, project]
    );
    const saveTo = (file) =>
      app.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
      }, file);
    page = await app.firstWindow();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => errors.push(e.message));
    await handleQuestions(page);
    await page.waitForFunction(() => document.getElementById('time')?.textContent.includes('01:12'));
    await page.evaluate(() => {
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (target, ...args) {
        if (target !== this.context.destination) return connect.call(this, target, ...args);
        const analyser = (window.volumeMeter = this.context.createAnalyser());
        const sink = this.context.createGain();
        sink.gain.value = 0;
        connect.call(this, analyser);
        connect.call(analyser, sink);
        connect.call(sink, target);
        return target;
      };
    });
    const click = (id) => page.click('#' + id);
    const idle = () => page.waitForFunction(() => !working);
    const slider = page.locator('#volume');
    const check = async (volume, muted = false) => {
      assert.deepEqual(await page.evaluate(() => [p.volume, p.muted]), [volume, muted]);
      assert.equal(await slider.inputValue(), String(volume));
      assert.equal(await page.innerText('#volumeReset'), volume + '%');
      assert.equal(await page.getAttribute('#mute', 'aria-pressed'), String(muted || volume === 0));
    };
    const set = async (volume) => {
      await slider.evaluate((input, n) => {
        input.value = n;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, volume);
      await check(volume);
    };
    const preview = async (ratio) => {
      await page.waitForFunction(
        () => window.volumeMeter?.context.state === 'running' && !media.player.paused
      );
      // Wait for the short gain ramp and a full analyser buffer of new samples.
      await page.waitForTimeout(200);
      const rms = await page.evaluate(() => {
        const samples = new Float32Array(window.volumeMeter.fftSize);
        window.volumeMeter.getFloatTimeDomainData(samples);
        return Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
      });
      const gain = rms * Math.SQRT2 * 8; // FFmpeg sine peak amplitude is 1/8.
      assert(Math.abs(gain - ratio) < 0.04, 'Expected preview gain ' + ratio + ', got ' + gain);
    };
    const render = async (volume) => {
      const output = path.join(dir, '音量-' + volume + '.mp4');
      await saveTo(output);
      await click('export');
      await page.selectOption('#format', 'mp4');
      await page.selectOption('#res', '720');
      const label = await page.innerText('#audioInfo');
      assert(label.includes(volume ? volume + '%' : '静音'), label);
      await click('render');
      await page.waitForSelector('#result[open], #error[open]', { timeout: 90000 });
      if (await page.isVisible('#error')) throw Error(await page.innerText('#message'));
      await page.click('#result [data-close]');
      return decodedLevel(output);
    };

    await click('load');
    await page.waitForFunction(() => !working && media?.duration === 5);
    await check(100);
    const box = await slider.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 4, y, { steps: 6 });
    await page.mouse.up();
    const moved = Number(await slider.inputValue());
    assert(moved > 25 && moved < 75);
    await page.keyboard.press('Control+z');
    await idle();
    await check(100);
    await page.keyboard.press('Control+y');
    await idle();
    await check(moved);
    await click('volumeReset');
    await check(100);
    await click('play');
    await preview(1);
    await set(50);
    await preview(0.5);
    await set(200);
    await preview(2);
    await set(150);
    await preview(1.5);
    await click('mute');
    await check(150, true);
    await preview(0);
    await click('play');
    await saveTo(project);
    await fileAction(page, 'saveAs');
    await page.waitForFunction(() => !working && !dirty);
    const saved = await readProject(project);
    assert.equal(saved.project.volume, 150);
    assert.equal(saved.project.muted, true);
    assert.deepEqual(saved.audio, fs.readFileSync(wav));
    await fileAction(page, 'new');
    await page.waitForFunction(() => !working && !media && window.volumeMeter.context.state === 'closed');
    await check(100);
    await fileAction(page, 'open');
    await page.waitForFunction(() => !working && !!media);
    await check(150, true);
    await click('play');
    await preview(0);
    await click('play');
    const muted = await render(0);
    assert(muted < 1);
    await click('mute');
    await check(150);
    await page.evaluate(() => window.volumeMeter.context.suspend());
    await click('play');
    await preview(1.5);
    await click('play');
    await page.screenshot({ path: path.join(dir, 'boost.png') });
    const loud = await render(150);
    await set(50);
    const quiet = await render(50);
    await set(0);
    await click('mute');
    await check(100);
    const baseline = await render(100);
    assert(baseline > 500);
    assert(Math.abs(loud / baseline - 1.5) < 0.04);
    assert(Math.abs(quiet / baseline - 0.5) < 0.04);
    assert.deepEqual(errors, []);
    console.log('Slider history, preview, mute, context resume/disposal and project reopen passed.');
    console.log('Decoded MP4 gain:', {
      muted: muted / baseline,
      quiet: quiet / baseline,
      loud: loud / baseline,
    });
  } catch (e) {
    if (page && !page.isClosed()) {
      console.error('Renderer errors:', errors, await page.textContent('#message').catch(() => ''));
      await page.screenshot({ path: path.join(dir, 'failure.png'), timeout: 3000 }).catch(() => {});
    }
    throw e;
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
