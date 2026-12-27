'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { runExample } = require('./editor-driver.cjs');
const { fileAction } = require('./ui-helpers.cjs');

runExample(async ({ app, page, history, idle, dir, errors, shot }) => {
  const key = (s) => page.keyboard.press(s);
  const click = (id) => page.click('#' + id);
  const select = (id, value) => page.selectOption('#' + id, value);
  const fill = async (id, text) => {
    const field = page.locator('#' + id);
    await field.fill(text);
    await field.blur();
  };
  const read = () => page.evaluate(() => ({
    track: p.lyric, lyrics: listFor(count()), intro: p.intro, outro: p.outro,
  }));
  const setRange = async (id, v) => {
    const slider = page.locator('#' + id);
    await slider.evaluate((node, value) => {
      node.value = value;
      for (const event of ['input', 'change']) node.dispatchEvent(new Event(event, { bubbles: true }));
    }, v);
  };
  const savePath = (filePath) => app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
  }, filePath);
  const chooseLine = (n) => page.click('#lane8 [data-idx="' + n + '"]');
  await page.evaluate(() => {
    p.duration = 6;
    p.ratio = '16:9';
    p.title = '山湖之间';
    p.fadeMs = 0;
    p.rows.splice(0, 8, ...Array.from({ length: 8 }, () => [{ a: 0, b: 6 }]));
    p.rows[8] = [
      { text: '山湖之间', a: 0, b: 2 },
      { text: '山湖之间', a: 2, b: 4 },
      { text: '山湖之间', a: 4, b: 6 },
    ];
    seek(1);
    selectRow(8);
    refreshAll();
  });
  const original = await read();
  const sample = (t) => page.evaluate((t) => {
    const s = document.createElement('canvas');
    s.width = 640; s.height = 360;
    Stage.draw(s, p, t);
    return s.toDataURL();
  }, t);
  const baseline = await sample(3);
  assert.equal(await sample(1), baseline);
  await chooseLine(0);
  assert.equal(await page.getAttribute('#typeCue', 'aria-pressed'), 'true');
  await setRange('textStyles-size', 14);
  await select('textStyles-font', 'ESCMaShan');
  const first = await read();
  assert.deepEqual(first.track, original.track);
  assert.deepEqual(first.lyrics[0].typography, { font: 'ESCMaShan', size: 14 });
  assert.deepEqual(first.lyrics.slice(1), original.lyrics.slice(1));
  assert.notEqual(await sample(1), baseline);
  assert.equal(await sample(3), baseline);
  assert.equal(await sample(5), baseline);
  await history();
  assert.equal((await read()).lyrics[0].typography.font, original.track.font);
  await history();
  assert.deepEqual(await read(), original);
  await history('y'); await history('y');
  assert.deepEqual(await read(), first);
  await click('inheritType');
  assert.deepEqual(await read(), original);
  assert.equal(await sample(1), baseline);
  await history();
  await click('head8');
  assert.equal(await page.getAttribute('#typeTrack', 'aria-pressed'), 'true');
  await setRange('textStyles-size', 5);
  assert.equal((await read()).track.size, 5);
  assert.deepEqual((await read()).lyrics[0], first.lyrics[0]);
  assert.notEqual(await sample(3), baseline);
  await history();
  assert.deepEqual(await read(), first);
  await chooseLine(0);
  await click('lyricLibrary');
  await page.locator('#fontCards button').nth(1).click();
  assert.equal((await read()).track.font, original.track.font);
  assert.notEqual((await read()).lyrics[0].typography.font, 'ESCMaShan');
  await history();
  await chooseLine(0);
  await click('lyricEffects');
  await select('fxScope', 'cue');
  await select('fx-fill', 'linear');
  await click('fxApply');
  assert.deepEqual((await read()).lyrics[0].typography, first.lyrics[0].typography);
  assert.equal((await read()).lyrics[0].style.fx.fill, 'linear');
  await key('s');
  const split = await read();
  assert.equal(split.lyrics.length, 4);
  assert.deepEqual(split.lyrics[1].typography, split.lyrics[0].typography);
  assert.deepEqual(split.lyrics[1].style, split.lyrics[0].style);
  await setRange('textStyles-size', 8);
  assert.equal((await read()).lyrics[0].typography.size, 14);
  assert.equal((await read()).lyrics[1].typography.size, 8);
  await history(); await history(); await history();
  assert.deepEqual(await read(), first);
  await chooseLine(0);
  await page.check('#cueLayout');
  const separate = await read();
  assert.deepEqual(separate.track, first.track);
  assert.equal(separate.lyrics[0].layout.stretchX, 100);
  await setRange('textStyles-height', 31);
  await setRange('textStyles-width', 88);
  await select('textStyles-align', 'left');
  assert.equal((await read()).lyrics[0].layout.align, 'left');
  assert.equal((await read()).lyrics[0].layout.height, 31);
  assert.equal((await read()).lyrics[0].layout.width, 88);
  assert.deepEqual((await read()).track, first.track);
  await history(); await history(); await history();
  assert.deepEqual(await read(), separate);
  async function dragTitle(selector, dx, dy, cancel = false) {
    const box = await page.locator(selector).boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    if (cancel) await key('Escape');
    await page.mouse.up();
    await idle();
  }
  await dragTitle('#selection', -50, -15);
  const moved = await read();
  assert.ok(moved.lyrics[0].layout.x < 45 && moved.lyrics[0].layout.y < 48);
  await dragTitle('[data-corner=se]', 35, 15, true);
  assert.deepEqual(await read(), moved);
  await dragTitle('[data-corner=se]', 35, 15);
  const placed = await read();
  assert.ok(placed.lyrics[0].layout.stretchX > 110 && placed.lyrics[0].layout.stretchY > 110);
  assert.deepEqual(placed.track, first.track);
  assert.deepEqual(placed.lyrics.slice(1), first.lyrics.slice(1));
  assert.equal(await sample(3), baseline);
  assert.equal(await sample(5), baseline);
  await page.uncheck('#cueLayout');
  assert.deepEqual(await read(), first);
  await history();
  assert.deepEqual(await read(), placed);
  await key('s');
  assert.deepEqual((await read()).lyrics[1].layout, placed.lyrics[0].layout);
  await setRange('textStyles-height', 37);
  assert.equal((await read()).lyrics[0].layout.height, 25);
  await history(); await history();
  assert.deepEqual(await read(), placed);
  await chooseLine(0);
  await page.mouse.move(4, 5);
  await page.waitForSelector('#toast', { state: 'hidden' });
  await shot('type');
  console.log('First title changed to 14%, moved and stretched independently. Later frames are pixel-identical. Split/undo passed.');

  await click('editCovers');
  await fill('coverDuration', '0.9');
  await fill('coverFade', '0.3');
  await setRange('coverTitleSize', 15);
  await setRange('coverSubtitleSize', 3.5);
  await page.check('#coverHideLyrics');
  await select('coverFont', 'ESCMaShan');
  await select('coverSubtitleFont', '微软雅黑');
  await click('coverSubtitleLibrary');
  await page.waitForSelector('#fontDlg[open]');
  await page.locator('#fontCards button').first().click();
  const creditsFont = await page.inputValue('#coverSubtitleFont');
  assert.notEqual(creditsFont, '微软雅黑');
  assert.equal(await page.inputValue('#coverFont'), 'ESCMaShan');
  await shot('intro');
  await click('coverOutro');
  assert.equal(await page.isChecked('#coverHideLyrics'), false);
  await page.check('#coverHideLyrics');
  assert.equal(await page.inputValue('#coverFont'), original.outro.font);
  assert.equal(await page.inputValue('#coverTitleSize'), String(original.outro.titleSize));
  await fill('coverDuration', '1');
  await fill('coverFadeIn', '0.3');
  await fill('coverFade', '0.3');
  await click('coverSuccess');
  await fill('coverSubtitle', '感谢参与');
  await setRange('coverTitleSize', 9);
  await setRange('coverSubtitleSize', 4.5);
  await select('coverFont', '黑体');
  await select('coverSubtitleFont', '楷体');
  await shot('outro');
  await click('coverIntro');
  assert.equal(await page.inputValue('#coverTitleSize'), '15');
  assert.equal(await page.inputValue('#coverSubtitleSize'), '3.5');
  assert.equal(await page.inputValue('#coverSubtitleFont'), creditsFont);
  await click('coverApply'); await idle();
  const saved = await read();
  assert.deepEqual(saved.track, first.track);
  assert.deepEqual(saved.lyrics, placed.lyrics);
  assert.equal(saved.intro.titleSize, 15);
  assert.equal(saved.intro.font, 'ESCMaShan');
  assert.ok(saved.intro.hideLyrics && saved.outro.hideLyrics);
  assert.equal(saved.intro.subtitleFont, creditsFont);
  assert.equal(saved.outro.titleSize, 9);
  assert.equal(saved.outro.subtitleFont, '楷体');
  assert.equal(await sample(3), baseline);
  assert.notEqual(await sample(0.3), baseline);
  assert.notEqual(await sample(5.5), baseline);
  assert.deepEqual(await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 360;
    const blank = Model.copy(p);
    blank.band.opacity = 0;
    blank.rows[count()] = [];
    return [0.3, 0.75, 3, 5.5].map((time) => {
      Stage.draw(canvas, p, time);
      const frame = canvas.toDataURL();
      Stage.draw(canvas, blank, time);
      return frame === canvas.toDataURL();
    });
  }), [true, false, false, true]);
  await click('editCardHere');
  assert.equal(await page.getAttribute('#coverIntro', 'aria-pressed'), 'true');
  await setRange('coverTitleSize', 11.2);
  await click('coverCancel');
  assert.deepEqual(await read(), saved);
  await history();
  assert.deepEqual(await read(), placed);
  await history('y');
  assert.deepEqual(await read(), saved);
  const file = path.join(dir, '片头片尾独立.escproj');
  await savePath(file);
  await fileAction(page, 'saveAs'); await idle();
  await fileAction(page, 'new'); await idle();
  await fileAction(page, 'open'); await idle();
  assert.deepEqual(await read(), saved);
  assert.equal(await sample(3), baseline);
  console.log('Independent title, credits, result and closing message fonts survive switching sides, cancel, undo, project I/O.');

  const movie = path.join(dir, '独立字号.mp4');
  await savePath(movie);
  await click('export');
  for (const [id, value] of Object.entries({ format: 'mp4', res: '720', fps: '30', quality: 'standard' })) await select(id, value);
  await click('render');
  await page.waitForSelector('#result[open], #error[open]', { timeout: 90000 });
  await idle();
  const frames = execFileSync(process.env.FFMPEG_PATH || path.resolve('vendor/ffmpeg.exe'), [
    '-nostdin', '-v', 'error', '-i', movie, '-vf', 'crop=700:172:290:274,scale=350:86:flags=area,format=gray',
    '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1',
  ], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  const length = 350 * 86;
  assert.equal(frames.length, length * 180);
  function diff(a, b) {
    let score = 0;
    for (let i = 0; i < length; i++) score += Math.abs(frames[a * length + i] - frames[b * length + i]);
    return score / length;
  }
  assert(diff(45, 90) > 3);
  assert(diff(90, 135) < 1, 'The two normal lines must have the same appearance');
  assert(diff(9, 45) > 5 && diff(165, 135) > 5, 'Both covers should be visible');
  assert.deepEqual(errors, []);
  console.log('Decoded 180 frames. The first title is distinct and subsequent matching lyrics keep the same appearance.');
}).catch((error) => { console.error(error); process.exitCode = 1; });
