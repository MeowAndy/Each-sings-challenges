'use strict';
const { handleQuestions } = require('./ui-helpers.cjs');

// Decoder-backed UI test. Run with "node tests/fade.cjs" in development or
// set ESC_EXE to the installed desktop application for the same release test.
const { _electron } = require('playwright-core');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const base = path.join(root, 'tmp', 'smoke');
fs.mkdirSync(base, { recursive: true });
const dir = fs.mkdtempSync(path.join(base, process.env.ESC_EXE ? 'installed-fade-' : 'dev-fade-'));
const movie = path.join(dir, '主唱与和声 · 渐变.mp4');
const ffmpeg = path.join(root, 'vendor', 'ffmpeg.exe');
const installed = process.env.ESC_EXE;

function decode(crop, at = null) {
  return execFileSync(
    ffmpeg,
    [
      '-nostdin',
      '-v',
      'error',
      '-i',
      movie,
      '-map',
      '0:v:0',
      ...(at === null ? [] : ['-ss', String(at), '-frames:v', '1']),
      '-vf',
      'crop=' + crop + ',format=gray',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { windowsHide: true, timeout: 30000, maxBuffer: 20 * 1024 * 1024 }
  );
}

// Sample a 12 × 12 patch of each white disc to avoid compressed borders.
function traces(centers) {
  const raw = decode('640:216:240:0');
  const size = 640 * 216;
  assert.equal(raw.length, size * 90, 'Expected 90 decoded frames at 30 fps');
  return centers.map(([x, y]) => {
    assert(x > 246 && x < 874 && y > 6 && y < 210);
    return Array.from({ length: 90 }, (_, f) => {
      let sum = 0;
      for (let j = -6; j < 6; j++) {
        const start = size * f + (y + j) * 640 + x - 240;
        for (let i = -6; i < 6; i++) sum += raw[start + i];
      }
      return Math.round(sum / 144);
    });
  });
}

function checkFade(data, a, b) {
  const dim = data[0],
    lit = data[a + 13];
  assert(lit - dim > 125, 'Insufficient contrast between active and idle');
  for (const f of [a - 1, a, b, b + 1]) assert(Math.abs(data[f] - dim) < 6, 'Unexpected light outside clip');
  for (const f of [a + 6, b - 6]) {
    assert(data[f] > dim + 30 && data[f] < lit - 30, 'Missing intermediate brightness at frame ' + f);
  }
  for (let k = 1; k <= 12; k++) {
    assert(data[a + k] >= data[a + k - 1] - 4, 'Fade-in reversed');
    assert(data[b - k] >= data[b - k + 1] - 4, 'Fade-out reversed');
  }
  for (const begin of [a, b - 12]) {
    const levels = new Set(data.slice(begin, begin + 13).map((x) => Math.round(x / 12)));
    assert(levels.size >= 6, 'Expected a gradual transition, got only ' + levels.size + ' levels');
  }
}

// Reference glyphs are drawn independently of Stage, then compared to the
// actual movie using intersection-over-union of white pixels on a black band.
function matchGlyphs(reference) {
  const pixels = decode('800:112:80:304', 1);
  assert.equal(pixels.length, 800 * 112);
  const score = (encoded) => {
    const mask = Buffer.from(encoded, 'base64');
    assert.equal(mask.length, pixels.length);
    let intersection = 0,
      union = 0;
    for (let i = 0; i < pixels.length; i++) {
      const actual = pixels[i] > 127,
        desired = mask[i] > 127;
      if (actual && desired) intersection++;
      if (actual || desired) union++;
    }
    return intersection / union;
  };
  const selected = score(reference.target),
    other = score(reference.control);
  console.log('Decoded glyph overlap, selected / unselected:', selected.toFixed(3), other.toFixed(3));
  assert(selected > 0.85 && selected > other + 0.2, 'The exported lyrics do not use the selected font');
}

async function main() {
  console.log('Test output:', dir);
  const app = await _electron.launch({
    cwd: root,
    executablePath: installed ? path.resolve(installed) : require('electron'),
    args: ['--user-data-dir=' + path.join(dir, 'profile'), ...(installed ? [] : [root])],
    timeout: 45000,
  });
  let page;
  const errors = [];
  try {
    await app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    }, movie);
    page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    page.on('pageerror', (e) => errors.push(e.message));
    await handleQuestions(page);
    await page.waitForFunction(() => document.getElementById('time')?.textContent.startsWith('01:12'));

    // Isolate the four discs and the lyric strip from all other visual elements.
    await page.evaluate(async () => {
      const q = Model.create();
      Model.resize(q, 10);
      q.duration = 3;
      q.fog = 80;
      q.bgOpacity = 0;
      Object.assign(q.band, { opacity: 100, color: '#000000' });
      Object.assign(q.lyric, { size: 7.5, color: '#ffffff', stroke: 0 });
      q.rows[10] = [{ a: 0.1, b: 2.9, text: '画面合唱测试' }];
      const card = document.createElement('canvas');
      card.width = card.height = 96;
      const g = card.getContext('2d');
      g.fillStyle = 'white';
      g.fillRect(0, 0, 96, 96);
      for (const i of [2, 3]) {
        q.people[i].art = card.toDataURL();
        q.rows[i] = [{ a: 0.4, b: 2 }];
      }
      await Stage.prepare(q);
      await replaceProject(q, null, null);
    });

    await page.click('[data-tab=scene]');
    await page.locator('#sceneStyles-fadeMs').evaluate((input) => {
      input.value = '400';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await page.evaluate(() => p.fadeMs), 400);

    async function reveal(selector) {
      const node = page.locator(selector);
      await node.evaluate((input) => {
        for (let n = input.parentElement; n; n = n.parentElement) {
          if (n.tagName === 'DETAILS') n.open = true;
        }
      });
      return node;
    }
    for (const [i, corner] of [
      [2, 'tl'],
      [3, 'br'],
    ]) {
      await page.click('#head' + i);
      await (await reveal('#addHarmony')).click();
      await page.waitForFunction((i) => !!p.people[i].harmony, i);
      await (await reveal('#harmonyStyles-corner')).selectOption(corner);
      assert.equal(await page.evaluate((i) => p.people[i].harmony.corner, i), corner);
    }
    await page.evaluate(async () => {
      for (const i of [2, 3]) p.people[i].harmony.art = p.people[i].art;
      p.people[3].harmony.clips = [{ a: 1.3, b: 2.9 }];
      await Stage.prepare(p);
      refreshAll();
      seek(1);
    });
    await page.click('#head10');
    await page.selectOption('#textStyles-font', 'ESCMaShan');
    assert.equal(await page.evaluate(() => p.lyric.font), 'ESCMaShan');
    const sample = await page.evaluate(async () => {
      await document.fonts.ready;
      const makeMask = (family) => {
        const c = document.createElement('canvas');
        c.width = 800;
        c.height = 112;
        const g = c.getContext('2d');
        g.fillStyle = '#000';
        g.fillRect(0, 0, 800, 112);
        g.font = '600 54px "' + family + '"';
        g.fillStyle = '#fff';
        g.textBaseline = 'middle';
        g.textAlign = 'center';
        g.fillText('画面合唱测试', 400, 56);
        const data = g.getImageData(0, 0, 800, 112).data;
        let mask = '';
        for (let i = 0; i < data.length; i += 4) mask += String.fromCharCode(data[i]);
        return btoa(mask);
      };
      const cv = document.getElementById('stage');
      const layout = Stage.layout(cv, p, 1);
      const boxes = [layout.avatars[2], layout.harmonies[2], layout.avatars[3], layout.harmonies[3]];
      const centers = boxes.map((r) => [
        Math.round(((r.x + r.w / 2) * 960) / cv.width),
        Math.round(((r.y + r.h / 2) * 720) / cv.height),
      ]);
      const preview = [0.4, 0.6, 0.86, 1.1, 1.6, 1.8, 2.1].map((t) => {
        seek(t);
        return boxes.map((r) => cv.getContext('2d').getImageData(r.x + r.w / 2, r.y + r.h / 2, 1, 1).data[0]);
      });
      return { centers, preview, target: makeMask('ESCMaShan'), control: makeMask('ESCNotoSansSC') };
    });
    const [a, ha, b, hb] = sample.centers;
    assert(ha[0] < a[0] && ha[1] < a[1] && hb[0] > b[0] && hb[1] > b[1]);
    const v = sample.preview;
    assert(v[1][0] > v[0][0] + 25 && v[2][0] > v[1][0] + 25, 'Preview fade was not repainted');
    assert(v[3][1] > v[3][3] + 100 && v[6][1] < v[6][3] - 100, 'Preview harmony timing mismatch');
    await page.click('#export');
    for (const [id, option] of Object.entries({ format: 'mp4', fps: '30', res: '720', quality: 'high' })) {
      await page.selectOption('#' + id, option);
    }
    await page.click('#render');
    await page.waitForSelector('#result[open], #error[open]', { timeout: 90000 });
    if (await page.isVisible('#error')) throw Error(await page.innerText('#message'));
    const [main, synced, second, independent] = traces(sample.centers);
    checkFade(main, 12, 60);
    checkFade(synced, 12, 60);
    checkFade(second, 12, 60);
    checkFade(independent, 39, 87);
    assert(
      main.every((x, i) => Math.abs(x - synced[i]) <= 5),
      'An empty harmony lane must follow its owner'
    );
    assert(main[33] - independent[33] > 125 && independent[66] - main[66] > 125);
    matchGlyphs(sample);
    assert.deepEqual(errors, []);
    console.log('90 frames, four portrait traces, both harmony modes, subtitle font and preview verified.');
  } catch (error) {
    if (page && !page.isClosed()) {
      await page.screenshot({ path: path.join(dir, 'failure.png'), timeout: 3000 }).catch(() => {});
      console.error('UI errors:', errors, await page.textContent('#message').catch(() => ''));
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
