'use strict';

// Exercise the editor and its actual video writer in an isolated, offline profile.
// Set ESC_EXE to test a packaged build. ESC_COVER_EXAMPLE keeps the verified pair.
const { fileAction, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readProject, writeProject } = require('../src/project.cjs');

const root = path.resolve(__dirname, '..');
const exe = process.env.ESC_EXE;
const ffmpeg = process.env.FFMPEG_PATH || path.join(root, 'vendor', 'ffmpeg.exe');
const base = path.join(root, 'tmp', 'covers');
fs.mkdirSync(base, { recursive: true });
const dir = fs.mkdtempSync(path.join(base, exe ? 'packaged-' : 'dev-'));
const legacy = path.join(dir, '旧版工程.escproj');
const project = path.join(dir, '片头片尾示例.escproj');
const movie = path.join(dir, '片头片尾示例.mp4');
const fps = 30;
const sampleFrames = [0, 24, 54, 72, 90, 120, 150, 159, 168, 182, 201, 221, 239];
const pixels = 160 * 90 * 3;

function difference(a, b) {
  assert.equal(a.length, pixels);
  assert.equal(b.length, pixels);
  let sum = 0;
  for (let i = 0; i < pixels; i++) sum += Math.abs(a[i] - b[i]);
  return sum / pixels;
}

// Compare the editor's own canvas with a fresh raster at export resolution.
// One singer lights up during the intro. The rest of the arrangement stays
// static to isolate the three transitions in the encoded frames.
async function referenceFrames(page) {
  return page.evaluate(
    async ({ frames, fps }) => {
      await document.fonts.ready;
      const raster = document.createElement('canvas');
      raster.width = 1920;
      raster.height = 1080;
      const thumb = document.createElement('canvas');
      thumb.width = 160;
      thumb.height = 90;
      const g = thumb.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      const sample = (canvas) => {
        g.drawImage(canvas, 0, 0, 160, 90);
        const rgb = g.getImageData(0, 0, 160, 90).data.filter((_, i) => i % 4 !== 3);
        return btoa(String.fromCharCode(...rgb));
      };
      const bare = structuredClone(p);
      bare.intro.enabled = bare.outro.enabled = false;
      Stage.draw(raster, bare, 4);
      const background = sample(raster);
      const shots = frames.map((index) => {
        seek(index / fps);
        const preview = sample(document.getElementById('stage'));
        Stage.draw(raster, p, index / fps + 1e-9);
        return { index, preview, reference: sample(raster) };
      });
      seek(0);
      return { shots, background };
    },
    { frames: sampleFrames, fps }
  );
}

function verifyMovie({ shots, background }) {
  const decoded = execFileSync(
    ffmpeg,
    [
      '-nostdin',
      '-v',
      'error',
      '-xerror',
      '-i',
      movie,
      '-map',
      '0:v:0',
      '-vf',
      'scale=160:90:flags=area:in_color_matrix=bt709,format=rgb24',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { windowsHide: true, timeout: 90000, maxBuffer: 15 * 1024 * 1024 }
  );
  assert.equal(decoded.length, 8 * fps * pixels, 'Covers must not extend or shorten the song');
  const frame = (n) => decoded.subarray(n * pixels, (n + 1) * pixels);
  function portraitDetail(data) {
    let gradients = 0;
    for (let y = 0; y < 24; y++)
      for (let x = 1; x < 160; x++) {
        const i = 3 * (160 * y + x);
        gradients += Math.abs(data[i + 1] - data[i - 2]);
      }
    return gradients;
  }
  for (const i of [24, 182]) {
    const ratio = portraitDetail(frame(i)) / portraitDetail(frame(120));
    assert(ratio > 0.07 && ratio < 0.65, 'Expected visible but softened portraits at ' + i + ': ' + ratio);
  }
  assert(difference(frame(0), frame(24)) > 0.12, 'The singer should light up behind the intro');
  let worstPreview = 0,
    worstEncoded = 0;
  for (const { index, preview, reference } of shots) {
    const expected = Buffer.from(reference, 'base64');
    const editorError = difference(Buffer.from(preview, 'base64'), expected);
    const videoError = difference(frame(index), expected);
    assert(editorError < 5, 'Editor preview mismatch at frame ' + index + ': ' + editorError);
    assert(videoError < 6, 'Decoded MP4 mismatch at frame ' + index + ': ' + videoError);
    worstPreview = Math.max(worstPreview, editorError);
    worstEncoded = Math.max(worstEncoded, videoError);
    if (index === 120) assert(difference(expected, Buffer.from(background, 'base64')) < 0.1);
  }
  // Independently catch a hard cut or missing card even if preview and MP4 agree.
  for (const [from, mid, to] of [
    [24, 72, 120],
    [120, 159, 182],
    [201, 221, 239],
  ]) {
    const range = difference(frame(from), frame(to));
    assert(range > 1, 'No visible cover change from ' + from + ' to ' + to);
    for (const edge of [from, to]) {
      assert(difference(frame(mid), frame(edge)) > range * 0.12, 'Missing transition at ' + mid);
    }
  }
  const black = Buffer.alloc(pixels);
  const tail = Array.from({ length: 39 }, (_, i) => difference(frame(201 + i), black));
  assert(new Set(tail.map(Math.round)).size >= 9, 'Fade to black is not gradual');
  assert(tail.at(-1) < 1.5 && Math.max(...frame(239)) <= 6, 'Final frame did not reach black');
  console.log('240 frames decoded, max preview/MP4 mean error', worstPreview, worstEncoded);
}

async function run() {
  console.log('Intro/outro test:', dir);
  const app = await _electron.launch({
    cwd: root,
    executablePath: exe ? path.resolve(exe) : require('electron'),
    args: [
      '--user-data-dir=' + path.join(dir, 'profile'),
      '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND',
      ...(exe ? [] : [root]),
    ],
    timeout: 45000,
  });
  const errors = [];
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    await handleQuestions(page);
    await app.evaluate(
      ({ dialog, ipcMain }, [oldFile, newFile, mp4]) => {
        for (const channel of ['checkUpdates', 'downloadUpdate', 'installUpdate']) {
          ipcMain.removeHandler(channel);
        }
        ipcMain.handle('checkUpdates', () => ({ status: 'development' }));
        const paths = [oldFile, newFile];
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()] });
        dialog.showSaveDialog = async (_, opts) => ({
          canceled: false,
          filePath: opts.defaultPath.endsWith('.escproj') ? newFile : mp4,
        });
      },
      [legacy, project, movie]
    );
    const click = (id) => page.click('#' + id);
    const fill = async (id, value) => {
      const field = page.locator('#' + id);
      await field.fill(String(value));
      await field.blur();
    };
    const settings = () => page.evaluate(() => ({ intro: p.intro, outro: p.outro }));
    await page.waitForFunction(() => document.getElementById('time')?.textContent.includes('01:12'));
    const fixture = await page.evaluate(() => {
      const q = Model.create(true);
      q.ratio = '16:9';
      q.duration = 8;
      q.title = '山湖之间';
      q.fadeMs = 0;
      q.rows = q.people.map(() => [{ a: 0, b: 8 }]);
      q.rows[0][0].a = 0.4;
      q.rows.push([{ a: 0, b: 8, text: '晚风掠过一湖星光' }]);
      Object.assign(q.lyric, { font: 'ESCMaShan', size: 8, color: '#fff5d3', strokeColor: '#573627' });
      const old = Model.portable(q);
      delete old.intro;
      delete old.outro;
      return old;
    });
    await writeProject(legacy, { project: fixture });
    await fileAction(page, 'open');
    await page.waitForFunction(() => !working && p.duration === 8);
    const initial = await settings();
    assert.equal(initial.intro.enabled, false);
    assert.equal(initial.outro.enabled, false);

    await click('editCovers');
    await page.waitForSelector('#coverDlg[open]');
    assert.equal(await page.getAttribute('#coverIntro', 'aria-pressed'), 'true');
    assert.equal(await page.isChecked('#coverEnabled'), false);
    await page.check('#coverEnabled');
    await fill('coverTitle', '临时片头');
    await click('coverOutro');
    await page.check('#coverEnabled');
    await fill('coverSubtitle', '临时片尾');
    await click('coverCancel');
    await page.waitForSelector('#coverDlg[open]', { state: 'hidden' });
    assert.deepEqual(await settings(), initial);
    assert(await page.evaluate(() => !dirty && $('undo').disabled));

    await click('editCovers');
    await click('coverIntro');
    await page.check('#coverEnabled');
    assert.equal(await page.inputValue('#coverTitle'), fixture.title);
    await fill('coverDuration', 3);
    await fill('coverFade', 1.2);
    await fill('coverTitle', '山湖');
    await click('coverAutoTitle');
    assert.equal(await page.inputValue('#coverTitle'), fixture.title);
    await click('coverAutoTitle');
    assert.equal(await page.inputValue('#coverTitle'), '山湖');
    await fill('coverTitle', '山湖之间');
    assert.equal(await page.inputValue('#coverBlur'), '40');
    await page.locator('#coverBlur').press('ArrowRight');
    assert.equal(await page.inputValue('#coverBlur'), '41');
    const credits = await page.inputValue('#coverSubtitle');
    for (const { name } of fixture.people) assert(credits.includes(name), 'Missing singer ' + name);
    const clock = await page.innerText('#coverClock');
    await click('coverPlay');
    await page.waitForFunction((before) => document.getElementById('coverClock').innerText !== before, clock);
    await click('coverOutro');
    await page.check('#coverEnabled');
    await fill('coverDuration', 3);
    await fill('coverFadeIn', 0.6);
    await fill('coverFade', 1.3);
    await fill('coverTitle', '感谢聆听');
    await click('coverFailure');
    assert.equal(await page.inputValue('#coverTitle'), '挑战失败');
    await page.uncheck('#coverFadeBlack');
    assert(await page.isDisabled('#coverFade'));
    await page.locator('#coverSeek').press('End');
    assert.match(await page.innerText('#coverState'), /展示/);
    await page.check('#coverFadeBlack');
    assert(await page.isEnabled('#coverFade'));
    await click('coverSuccess');
    await fill('coverSubtitle', '感谢聆听，我们下次再见');
    await click('coverApply');
    await page.waitForSelector('#coverDlg[open]', { state: 'hidden' });
    const saved = await settings();
    assert(saved.intro.enabled && saved.outro.enabled);
    assert(saved.intro.autoNames && !saved.intro.autoTitle);
    assert.equal(saved.intro.title, '山湖之间');
    assert.equal(saved.intro.duration, 3);
    assert.equal(saved.intro.fade, 1.2);
    assert.equal(saved.intro.blur, 41);
    assert.equal(saved.outro.duration, 3);
    assert.equal(saved.outro.fadeIn, 0.6);
    assert.equal(saved.outro.fade, 1.3);
    assert.equal(saved.outro.title, '挑战成功');
    assert.equal(saved.outro.subtitle, '感谢聆听，我们下次再见');
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !working && !p.intro.enabled && !p.outro.enabled);
    assert.deepEqual(await settings(), initial);
    assert(await page.isHidden('#coverTrack'));
    await page.keyboard.press('Control+y');
    await page.waitForFunction(() => !working && p.intro.enabled && p.outro.enabled);
    assert.deepEqual(await settings(), saved);

    // Click either time span to edit, drag it to resize while keeping the
    // opposite card and all singer/lyric intervals intact.
    const track = await page.locator('#coverTrack').boundingBox();
    for (const side of ['intro', 'outro']) {
      const bar = side === 'intro' ? 'coverIntroBar' : 'coverOutroBar';
      await click(bar);
      await page.waitForSelector('#coverDlg[open]');
      assert.equal(
        await page.getAttribute(side === 'intro' ? '#coverIntro' : '#coverOutro', 'aria-pressed'),
        'true'
      );
      await click('coverCancel');
      const b = await page.locator('#' + bar).boundingBox();
      const x = b.x + b.width / 2,
        y = b.y + b.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + ((side === 'intro' ? -1 : 1) * track.width) / 8, y, { steps: 6 });
      await page.mouse.up();
      assert(await page.isHidden('#coverDlg'));
      assert.equal((await settings())[side].duration, 2);
      await page.keyboard.press('Control+z');
      await page.waitForFunction(() => !working && p.intro.duration === 3 && p.outro.duration === 3);
      assert.deepEqual(await settings(), saved);
    }

    await fileAction(page, 'saveAs');
    await page.waitForFunction(() => !working && !dirty);
    const disk = (await readProject(project)).project;
    assert.deepEqual(disk.rows, fixture.rows);
    assert.equal(disk.duration, 8);
    await fileAction(page, 'new');
    await page.waitForFunction(() => !working && p.duration !== 8);
    await fileAction(page, 'open');
    await page.waitForFunction(() => !working && p.duration === 8);
    assert.deepEqual(await settings(), saved);
    const references = await referenceFrames(page);
    await click('export');
    for (const [id, value] of Object.entries({ format: 'mp4', res: '1080', fps: '30', quality: 'high' })) {
      await page.selectOption('#' + id, value);
    }
    assert.match((await page.innerText('#videoInfo')).replace(/\s/g, ''), /1920×1080/);
    await click('render');
    await page.waitForSelector('#result[open], #error[open]', { timeout: 150000 });
    if (await page.isVisible('#error')) throw Error(await page.innerText('#message'));
    verifyMovie(references);
    assert.deepEqual(errors, []);
    if (process.env.ESC_COVER_EXAMPLE) {
      const target = path.resolve(process.env.ESC_COVER_EXAMPLE);
      fs.mkdirSync(target, { recursive: true });
      for (const file of [project, movie]) fs.copyFileSync(file, path.join(target, path.basename(file)));
      console.log('Verified project and MP4 copied to', target);
    }
  } catch (error) {
    if (errors.length) console.error('Renderer errors:', errors);
    throw error;
  } finally {
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
