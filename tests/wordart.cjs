'use strict';

// Use a private Electron profile. Check remote sync, applying styles, offline
// favorites and a real MP4 with a separate, independently editable style per cue.
const { fileAction, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const base = path.join(root, 'tmp', 'wordart');
fs.mkdirSync(base, { recursive: true });
const dir = fs.mkdtempSync(path.join(base, process.env.ESC_EXE ? 'packaged-' : 'dev-'));
const project = path.join(dir, '艺术字.escproj'),
  video = path.join(dir, '艺术字.mp4');
const seed = require('../src/wordart.json');
const ffmpeg = process.env.FFMPEG_PATH || path.join(root, 'vendor', 'ffmpeg.exe');
const exe = process.env.ESC_EXE;
function decode() {
  // Each cue spans 3 frames. Sample the middle one and compare against the original raster.
  const result = spawnSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-xerror',
      '-i',
      video,
      '-vf',
      'select=eq(mod(n\\,3)\\,1),crop=640:200:320:260,scale=160:50:flags=area,format=rgb24',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { windowsHide: true, maxBuffer: 15000000, timeout: 90000 }
  );
  assert.equal(result.status, 0, String(result.stderr));
  const size = 160 * 50 * 3;
  assert.equal(result.stdout.length, size * seed.styles.length);
  const expected = fs.readFileSync(path.join(dir, 'expected.rgb'));
  let peak = 0;
  for (let offset = 0; offset < result.stdout.length; offset += size) {
    let diff = 0;
    for (let i = offset; i < offset + size; i++) diff += Math.abs(expected[i] - result.stdout[i]);
    peak = Math.max(diff / size, peak);
    assert(diff / size < 10, 'Unexpected export for ' + seed.styles[offset / size].name + ' ' + diff / size);
  }
  console.log(
    'Verified MP4 decoded samples:',
    result.stdout.length / size,
    'maximum mean channel error',
    peak
  );
}
async function run(offline) {
  const app = await _electron.launch({
    cwd: root,
    executablePath: exe ? path.resolve(exe) : require('electron'),
    args: [
      '--user-data-dir=' + path.join(dir, 'profile'),
      '--no-proxy-server',
      ...(offline ? ['--host-resolver-rules=MAP * ~NOTFOUND'] : []),
      ...(exe ? [] : [root]),
    ],
  });
  let page;
  const errors = [];
  try {
    await app.evaluate(
      ({ dialog, session }, [proj, mp4]) => {
        dialog.showSaveDialog = async (_, opts) => ({
          canceled: false,
          filePath: opts.defaultPath.endsWith('.escproj') ? proj : mp4,
        });
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [proj] });
        globalThis.requests = [];
        const s = session.fromPartition('esc-wordart', { cache: false });
        s.webRequest.onCompleted((r) => globalThis.requests.push([new URL(r.url).hostname, r.statusCode]));
        s.webRequest.onErrorOccurred((r) => globalThis.requests.push([new URL(r.url).hostname, r.error]));
      },
      [project, video]
    );
    page = await app.firstWindow();
    page.on('pageerror', (e) => errors.push(e.message));
    await handleQuestions(page);
    page.setDefaultTimeout(20000);
    await page.waitForFunction(() => document.getElementById('time')?.textContent.includes('01:12'));
    const click = (key) => page.click('#' + key);
    const cards = page.locator('#fxCards .artPick:visible');
    if (offline) {
      await fileAction(page, 'open');
      await page.waitForFunction(() => !working && p.title === '艺术字全样');
      const count = await page.evaluate(() => p.rows.at(-1).filter((c) => c.style?.fx.finish).length);
      assert.equal(count, seed.styles.length);
      assert.deepEqual(await app.evaluate(() => globalThis.requests), []);
      await page.setViewportSize({ width: 1070, height: 615 });
    }
    await click('head8');
    if (!offline) {
      await page.fill('#words', '星光合唱团');
      await page.selectOption('#textStyles-font', 'ESCNotoSansSC');
    }
    await click('lyricArt');
    await cards.first().waitFor();
    await page.waitForFunction(() => !$('artReload').disabled);
    const stat = await page.innerText('#artConnection');
    console.log(stat, await cards.count(), await app.evaluate(() => globalThis.requests));
    assert((await cards.count()) >= seed.styles.length);
    if (offline) {
      assert.match(stat, /本机/);
      await click('artSaved');
      assert.equal(await cards.count(), 1);
      assert.match(await cards.innerText(), /故障切片/);
      await click('artSaved');
      await page.selectOption('#artCategory', '漫画贴纸');
      await page.waitForFunction(
        () => document.querySelector('#fxCards article:not([hidden]) canvas').width === 420
      );
      await page.screenshot({ path: path.join(dir, 'compact.png') });
      assert(
        await page.evaluate(() =>
          ['fxDialog', 'fxGallery', 'fxCards'].every((id) => $(id).scrollWidth <= $(id).clientWidth + 1)
        )
      );
      await page.keyboard.press('Escape');
      await click('export');
      await page.selectOption('#format', 'mp4');
      await page.selectOption('#res', '720');
      await page.selectOption('#fps', '30');
      await click('render');
      await page.waitForSelector('#result[open], #error[open]', { timeout: 150000 });
      if (await page.isVisible('#error')) throw Error(await page.innerText('#message'));
      decode();
    } else {
      if (process.env.ESC_REQUIRE_CATALOG) assert.match(stat, /已同步/);
      await click('artReload');
      await page.waitForFunction(() => !$('artReload').disabled);
      await cards.first().click();
      await page.screenshot({ path: path.join(dir, 'gallery.png') });
      await page.selectOption('#artCategory', '霓虹电音');
      assert((await cards.count()) >= 16);
      await page.fill('#artSearch', '故障 切片');
      assert.equal(await cards.count(), 1);
      await page.click('#fxCards .artStar:visible');
      await page.fill('#artSearch', '__empty__');
      assert(await page.isVisible('#artEmpty'));
      await page.click('#artEmpty button');
      await click('artSaved');
      assert.equal(await cards.count(), 1);
      await cards.first().click();
      await click('fxModeEdit');
      await page.click('[data-fx=finish]');
      assert.equal(await page.inputValue('#fx-finish'), 'split');
      await page.selectOption('#fx-finish', 'wave');
      await page.locator('#fx-mix').press('Home');
      await page.locator('#fx-mix').press('ArrowRight');
      await page.selectOption('#fxScope', 'cue');
      await click('fxApply');
      assert.deepEqual(await page.evaluate(() => [selected().style.fx.finish, selected().style.fx.mix]), [
        'wave',
        1,
      ]);
      await click('undo');
      await page.waitForFunction(() => !working && !selected()?.style);
      await click('redo');
      await page.waitForFunction(() => !working && selected()?.style?.fx.finish === 'wave');
      // Hold a fixed lyric and font while comparing all 128 styles. All images must differ.
      const results = await page.evaluate(async (styles) => {
        p.lyric.size = 13;
        p.ratio = '16:9';
        p.fadeMs = 0;
        p.title = '艺术字全样';
        p.duration = styles.length / 10;
        p.rows.at(-1).splice(
          0,
          Infinity,
          ...styles.map(({ color, strokeColor, stroke, fx }, i) => ({
            a: i / 10,
            b: (i + 1) / 10,
            text: '星光合唱团',
            style: { color, stroke, strokeColor, opacity: 100, fx: Model.lyricEffects({ ...fx, motion: 'none' }) },
          }))
        );
        p = Model.parse(Model.portable(p));
        t = 0;
        idx = 0;
        refreshAll();
        const c = document.createElement('canvas');
        c.width = 1280;
        c.height = 720;
        const tmp = document.createElement('canvas');
        tmp.width = 160;
        tmp.height = 50;
        const ctx = tmp.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingQuality = 'high';
        const frames = [];
        for (let i = 0; i < styles.length; i++) {
          Stage.draw(c, p, (i + 0.5) / 10);
          ctx.drawImage(c, 320, 260, 640, 200, 0, 0, 160, 50);
          const rgb = ctx.getImageData(0, 0, 160, 50).data.filter((_, i) => i % 4 !== 3);
          frames.push(btoa(String.fromCharCode(...rgb)));
        }
        return frames;
      }, seed.styles);
      assert.equal(new Set(results).size, seed.styles.length);
      fs.writeFileSync(
        path.join(dir, 'expected.rgb'),
        Buffer.concat(results.map((s) => Buffer.from(s, 'base64')))
      );
      await fileAction(page, 'saveAs');
      await page.waitForFunction(() => !working && !dirty);
      assert(fs.existsSync(project));
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(errors);
    if (page) await page.screenshot({ path: path.join(dir, 'failure.png'), timeout: 3000 }).catch(() => {});
    throw e;
  } finally {
    await app.close();
  }
}
console.log('Word art evidence:', dir);
run(false)
  .then(() => run(true))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
