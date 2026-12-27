'use strict';

// Use the real cover/effect dialogs and the normal save and MP4 paths.
// No existing project, profile, network or user media is needed.
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { runExample } = require('./editor-driver.cjs');
const { fileAction } = require('./ui-helpers.cjs');
const { readProject } = require('../src/project.cjs');
const catalog = require('../src/wordart.json');
const liveArt = process.env.ESC_REQUIRE_CATALOG === '1';

runExample(async ({ app, page, history, idle, dir, errors, shot }) => {
  const click = (id) => page.click('#' + id);
  const select = (id, value) => page.selectOption('#' + id, String(value));
  const fill = async (id, text) => {
    const input = page.locator('#' + id);
    await input.fill(String(text));
    await input.blur();
  };
  const change = (id, value) => page.locator('#' + id).evaluate((input, value) => {
    input.value = value;
    for (const name of ['input', 'change']) input.dispatchEvent(new Event(name, { bubbles: true }));
  }, String(value));
  const pressed = (id) => page.getAttribute('#' + id, 'aria-pressed');
  const tab = (name) => page.click('[data-fx="' + name + '"]');
  const art = async (key) => {
    const card = page.locator('#fxCards [data-id="' + key + '"] .artPick');
    await card.click();
    assert.equal(await card.getAttribute('aria-pressed'), 'true');
  };
  const read = () => page.evaluate(() => ({
    intro: p.intro, outro: p.outro, lyric: p.lyric, lyrics: p.rows[count()], band: p.band,
  }));
  const signature = (id = 'coverPreview') => page.evaluate((id) => {
    const c = $(id);
    const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let ink = 0, hash = 1;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] > 196 && pixels[i + 1] > 188 && pixels[i + 2] > 155) ink++;
      hash = Math.imul(hash ^ pixels[i] ^ (pixels[i + 1] << 8) ^ (pixels[i + 2] << 16), 16777619);
    }
    return { ink, hash };
  }, id);
  const safeWidth = () => page.evaluate(() => [...document.querySelectorAll(
    'dialog[open], .coverForm, .coverStyleRow, .coverStyleRow button, #fxGallery, #fxCards, .fxFooter, #fxFields'
  )].filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 1).map((n) => n.id || n.className));
  const snapshot = async (key) => {
    await page.mouse.move(5, 8);
    await shot(key);
  };
  const file = path.join(dir, '独立封面文字.escproj');
  const template = path.join(dir, '独立封面文字.esctpl');
  const movie = path.join(dir, '封面文字实测.mp4');
  const savePath = (filePath) => app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
  }, filePath);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  await page.evaluate(() => {
    p.title = '山湖之间';
    p.duration = 6;
    p.ratio = '16:9';
    p.fadeMs = 0;
    p.rows = p.people.map(() => [{ a: 0, b: 6 }]);
    p.rows.push([{ a: 0, b: 6, text: '主唱与和声' }]);
    p.lyric.fx.motion = 'none';
    seek(3);
    selectRow(count());
    refreshAll();
  });
  const original = await read();
  const depth = () => page.evaluate(() => past.length);
  const before = await depth();
  await click('editCovers');
  await click('coverTitleEffects');
  assert(await page.isHidden('#fxScope'));
  assert(await page.isHidden('#fxOverride'));
  assert.match(await page.innerText('#fxCoverTarget'), /片头歌名/);
  assert.match(await page.innerText('#fxLine'), /山湖之间/);
  await click('fxApply');
  assert(!(await page.isChecked('#coverEnabled')), 'Applying an unchanged style must not turn on an inactive card');
  await click('coverApply');
  assert.equal(await depth(), before);

  await click('editCovers');
  await page.check('#coverHideLyrics');
  await change('coverTitleSize', 14);
  for (const family of ['ESCNotoSansSC', 'ESCMaShan']) {
    await select('coverFont', family);
    const plain = await signature();
    await click('coverTitleBold');
    const bold = await signature();
    assert.ok(bold.ink > plain.ink * 1.02, family + ' bold needs more actual ink: ' + JSON.stringify({ bold, plain }));
    assert.equal(await pressed('coverTitleBold'), 'true');
    assert.equal(await pressed('coverSubtitleBold'), 'false');
    await click('coverTitleBold');
    assert.deepEqual(await signature(), plain);
    await click('coverTitleItalic');
    assert.notEqual((await signature()).hash, plain.hash);
    await click('coverTitleItalic');
    assert.deepEqual(await signature(), plain);
    console.log(family, 'regular/bold foreground pixels', plain.ink, bold.ink);
  }
  const base = await signature();
  await click('coverTitleArt');
  await art('ui-019');
  await page.keyboard.press('Escape');
  assert(await page.isVisible('#coverDlg'));
  assert.deepEqual(await signature(), base);
  await click('coverSubtitleEffects');
  await select('fx-fill', 'radial');
  await click('fxApply');
  assert.notEqual((await signature()).hash, base.hash);
  await click('coverCancel');
  assert.deepEqual(await read(), original);
  assert.equal(await depth(), before);
  console.log('No-op apply, two nested cancellation paths, bold and italic toggles passed.');

  await click('editCovers');
  await fill('coverDuration', 2);
  await fill('coverFade', 0.4);
  await change('coverTitleSize', 14);
  await change('coverSubtitleSize', 4.3);
  await page.check('#coverHideLyrics');
  await change('coverOpacity', 43);
  await click('coverTitleArt');
  await page.waitForFunction((n) => document.querySelectorAll('#fxCards .artPick').length >= n, catalog.styles.length);
  const plainPreview = await signature('fxPreview');
  await art('ui-019');
  const gold = await signature('fxPreview');
  assert.notEqual(gold.hash, plainPreview.hash);
  await click('fxCompare');
  assert.deepEqual(await signature('fxPreview'), plainPreview);
  await click('fxCompare');
  assert.deepEqual(await signature('fxPreview'), gold);
  await page.waitForFunction(() => !$('artReload').disabled && document.querySelector('#fxCards canvas').width === 420);
  assert.match(await page.innerText('#artConnection'), liveArt ? /已同步/ : /本机/);
  assert.deepEqual(await safeWidth(), []);
  await snapshot('cover-art');
  await click('fxModeEdit');
  assert.equal(await page.inputValue('#fx-fill'), 'linear');
  await tab('finish');
  assert.equal(await page.inputValue('#fx-finish'), 'chrome');
  await tab('light');
  await change('fx-depth', 7);
  await change('fx-blur', 16);
  await tab('shape');
  await change('fx-tracking', 9);
  await change('fx-skew', 6);
  await tab('animate');
  await select('fx-motion', 'wipe');
  await page.waitForFunction(() => Number($('fxTime').value) > 0);
  await change('fxTime', 420);
  await change('fx-motionMs', 800);
  await tab('paint');
  await snapshot('cover-fx');
  await click('fxApply');
  assert.equal(await pressed('coverTitleBold'), 'true');
  assert.equal(await pressed('coverTitleItalic'), 'true');
  assert.equal(await page.inputValue('#coverColor'), '#ffe259');
  assert.equal(await page.inputValue('#coverTitleSize'), '14');
  assert.equal(await page.inputValue('#coverFont'), original.intro.font);
  assert.equal(await pressed('coverAutoTitle'), 'true');
  await click('coverSubtitleBold');
  await click('coverSubtitleEffects');
  assert.match(await page.innerText('#fxLine'), /片头歌手名单.*小雨/);
  assert.equal(await page.inputValue('#fx-fill'), 'solid');
  await change('fx-color', '#e9ffff');
  await change('fx-stroke', 0.2);
  await change('fx-strokeColor', '#122643');
  await tab('light');
  await select('fx-shadow', 'glow');
  await change('fx-shadowColor', '#4adfde');
  await change('fx-blur', 18);
  await tab('shape');
  await select('fx-weight', 600);
  await change('fx-tracking', 8);
  await click('fxApply');
  assert.equal(await pressed('coverSubtitleBold'), 'false');
  assert.equal(await page.inputValue('#coverSubtitleColor'), '#e9ffff');
  assert.equal(await pressed('coverAutoNames'), 'true');
  await click('coverIntro');
  await snapshot('intro');
  const introPreview = await signature();
  for (const id of ['coverTitleItalic', 'coverSubtitleBold']) {
    await click(id);
    assert.notEqual((await signature()).hash, introPreview.hash);
    await click(id);
    assert.deepEqual(await signature(), introPreview);
  }
  await click('coverTitleEffects');
  await click('fxReset');
  assert.equal(await page.inputValue('#fx-fill'), 'solid');
  await page.click('#fxDialog .fxFooter [data-close]');
  assert.deepEqual(await signature(), introPreview);
  console.log('Art library, actual card comparison, entrance preview and independent automatic credits passed.');

  await click('coverOutro');
  assert.equal(await pressed('coverTitleBold'), 'false');
  assert.equal(await pressed('coverSubtitleBold'), 'false');
  await fill('coverDuration', 2);
  await fill('coverFadeIn', 0.3);
  await fill('coverFade', 0.4);
  await change('coverTitleSize', 13);
  await change('coverSubtitleSize', 5.2);
  await page.check('#coverHideLyrics');
  await change('coverOpacity', 48);
  await click('coverSuccess');
  await click('coverSubtitleArt');
  assert.match(await page.innerText('#fxLine'), /尚未填写/);
  await art('web-043');
  await click('fxApply');
  assert.equal(await page.inputValue('#coverSubtitle'), '');
  await fill('coverSubtitle', '谢谢每一个闪光的你');
  await click('coverSubtitleEffects');
  assert.match(await page.innerText('#fxCoverTarget'), /片尾寄语/);
  await tab('animate');
  await select('fx-motion', 'karaoke');
  await change('fxTime', 470);
  await change('fx-highlightColor', '#ffe698');
  await click('fxApply');
  await click('coverTitleArt');
  await art('colorion-borealis');
  await click('fxApply');
  await click('coverTitleBold');
  await click('coverTitleEffects');
  assert.match(await page.innerText('#fxCoverTarget'), /片尾标题/);
  await tab('shape');
  await change('fx-rotate', -3);
  await change('fx-leading', 134);
  await tab('animate');
  await select('fx-motion', 'rise');
  await change('fxTime', 500);
  await change('fx-motionMs', 800);
  await click('fxApply');
  await change('coverColor', '#fff6d4');
  await click('coverOutro');
  await snapshot('outro');
  const outroPreview = await signature();
  await click('coverIntro');
  assert.deepEqual(await signature(), introPreview);
  await click('coverOutro');
  assert.deepEqual(await signature(), outroPreview);
  await click('coverIntro');
  await click('coverApply');
  await idle();
  const saved = await read();
  assert.equal(await depth(), before + 1);
  assert.deepEqual(saved.lyric, original.lyric);
  assert.deepEqual(saved.lyrics, original.lyrics);
  assert.deepEqual(saved.band, original.band);
  assert.equal(saved.intro.titleStyle.fx.finish, 'chrome');
  assert.equal(saved.intro.titleStyle.fx.motion, 'wipe');
  assert.equal(saved.intro.titleStyle.fx.depth, 7);
  assert.equal(saved.intro.titleStyle.fx.weight, 800);
  assert.equal(saved.intro.subtitleStyle.fx.shadow, 'glow');
  assert.equal(saved.intro.subtitleStyle.fx.weight, 600);
  assert.equal(saved.outro.titleStyle.fx.weight, 800);
  assert.equal(saved.outro.titleStyle.fx.motion, 'rise');
  assert.equal(saved.outro.titleStyle.fx.rotate, -3);
  assert.equal(saved.outro.color, '#fff6d4');
  assert.equal(saved.outro.subtitleStyle.fx.motion, 'karaoke');
  assert.equal(saved.outro.subtitleStyle.fx.finish, 'ribbon');
  assert.equal(saved.outro.subtitleStyle.fx.highlightColor, '#ffe698');
  assert.ok(await page.evaluate(() => t > 0 && t < 2));
  await history();
  assert.deepEqual(await read(), original);
  await history('y');
  assert.deepEqual(await read(), saved);
  await click('editCovers');
  await click('coverIntro');
  await click('coverTitleEffects');
  await click('fxApply');
  await click('coverApply');
  assert.equal(await depth(), before + 1);
  await click('editCovers');
  await click('coverIntro');
  await click('coverTitleEffects');
  await click('fxReset');
  await click('fxApply');
  await click('coverApply');
  const reset = await read();
  assert.equal(reset.intro.titleStyle, null);
  assert.equal(reset.intro.titleSize, 14);
  assert.equal(reset.intro.color, original.intro.color);
  assert.deepEqual(reset.intro.subtitleStyle, saved.intro.subtitleStyle);
  assert.deepEqual(reset.outro, saved.outro);
  await history();
  assert.deepEqual(await read(), saved);

  await savePath(template);
  await fileAction(page, 'template');
  await idle();
  assert.deepEqual((await readProject(template)).project.intro, saved.intro);
  await savePath(file);
  await fileAction(page, 'saveAs');
  await idle();
  assert.deepEqual((await readProject(file)).project.outro, saved.outro);
  await fileAction(page, 'new');
  await idle();
  await fileAction(page, 'open');
  await idle();
  assert.deepEqual(await read(), saved);
  await click('editCovers');
  await click('coverIntro');
  assert.deepEqual(await signature(), introPreview);
  await click('coverOutro');
  assert.deepEqual(await signature(), outroPreview);
  await click('coverCancel');
  console.log('All four appearances survive switching tabs, reset/undo, save, template and project reopening.');

  await click('theme');
  await page.setViewportSize({ width: 1070, height: 615 });
  await click('editCovers');
  await click('coverOutro');
  assert.deepEqual(await safeWidth(), []);
  await click('coverSubtitleArt');
  await art('web-001');
  assert.deepEqual(await safeWidth(), []);
  await click('fxModeEdit');
  await tab('shape');
  await page.check('#fx-flipX');
  await page.check('#fx-flipY');
  assert.deepEqual(await safeWidth(), []);
  await click('fxApply');
  await click('coverCancel');
  assert.deepEqual(await read(), saved);
  await click('theme');
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.evaluate(() => seek(3));
  await click('head8');
  await click('lyricEffects');
  assert(await page.isVisible('#fxScope'));
  assert(await page.isHidden('#fxCoverTarget'));
  assert.equal(await page.innerText('#fxPlay'), '播放本句');
  await page.keyboard.press('Escape');
  assert.deepEqual(await read(), saved);
  assert.deepEqual(errors, []);
  console.log('Compact dark window, nested effects/flip cancellation and return to lyric scope passed.');

  const expected = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1280;
    c.height = 720;
    const thumb = document.createElement('canvas');
    thumb.width = 224;
    thumb.height = 126;
    const ctx = thumb.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    const sample = (project, index) => {
      Stage.draw(c, project, index / 30 + 1e-9);
      ctx.drawImage(c, 0, 0, thumb.width, thumb.height);
      const bytes = ctx.getImageData(0, 0, thumb.width, thumb.height).data.filter((_, i) => i % 4 !== 3);
      let str = '';
      for (let i = 0; i < bytes.length; i += 2048) str += String.fromCharCode(...bytes.subarray(i, i + 2048));
      return btoa(str);
    };
    const plain = Model.copy(p);
    for (const side of ['intro', 'outro']) {
      plain[side].titleStyle = plain[side].subtitleStyle = null;
      plain[side].color = Model.newCover(side).color;
      plain[side].subtitleColor = Model.newCover(side).subtitleColor;
    }
    return [0, 2, 6, 13, 24, 43, 51, 90, 124, 129, 136, 142, 154, 162, 171, 179].map((index) =>
      ({ index, styled: sample(p, index), plain: sample(plain, index) }));
  });
  await savePath(movie);
  await click('export');
  for (const [id, value] of Object.entries({ format: 'mp4', res: '720', fps: 30, quality: 'high' })) await select(id, value);
  await click('render');
  await page.waitForSelector('#result[open], #error[open]', { timeout: 120000 });
  await idle();
  const frames = execFileSync(process.env.FFMPEG_PATH || path.resolve('vendor/ffmpeg.exe'), [
    '-nostdin', '-v', 'error', '-xerror', '-i', movie, '-vf',
    'scale=224:126:flags=area:in_color_matrix=bt709,format=rgb24', '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1',
  ], { windowsHide: true, timeout: 90000, maxBuffer: 22 * 1024 * 1024 });
  const size = 224 * 126 * 3;
  assert.equal(frames.length, size * 180);
  const frame = (i) => frames.subarray(i * size, (i + 1) * size);
  function difference(a, b, top = 0, bottom = 126) {
    let sum = 0;
    for (let i = 224 * top * 3; i < 224 * bottom * 3; i++) sum += Math.abs(a[i] - b[i]);
    return sum / (224 * (bottom - top) * 3);
  }
  let maxError = 0;
  for (const { index, styled, plain } of expected) {
    const actual = frame(index);
    const ref = Buffer.from(styled, 'base64');
    const legacy = Buffer.from(plain, 'base64');
    const error = difference(actual, ref);
    maxError = Math.max(error, maxError);
    assert.ok(error < 5, 'Bad color or timing at frame ' + index + ', error ' + error);
    if (index === 90) assert.deepEqual(ref, legacy, 'The main lyric must remain pixel-identical');
    if (index === 24 || index === 154) {
      for (const [y1, y2] of [[38, 68], [72, 88]]) {
        const err = difference(actual, ref, y1, y2);
        const old = difference(actual, legacy, y1, y2);
        assert.ok(old > err + 1.3, 'Missing title or credit effect in frame ' + index + ' at ' + y1 + ': ' + [err, old]);
      }
    }
  }
  assert.ok(difference(frame(2), frame(13), 38, 68) > 4, 'No animated intro');
  assert.ok(difference(frame(142), frame(162), 72, 88) > 0.35, 'No independent subtitle sweep');
  assert.ok(Math.max(...frame(179)) < 8, 'Closing fade did not reach black');
  console.log('180 MP4 frames decoded. All four styles appear, motion and main lyrics verified. Maximum sample error:', maxError);
}, { liveArt }).catch((error) => { console.error(error); process.exitCode = 1; });
