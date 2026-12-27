'use strict';
const { fileAction, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core');
const path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'esc-editing-'));
console.log(dir);
const file = path.join(dir, '组合.escproj'),
  wav = path.join(dir, '短音频.wav'),
  wav2 = path.join(dir, '长音频.wav');
for (const [duration, dest] of [
  [1, wav],
  [2, wav2],
]) {
  execFileSync(
    path.resolve('vendor/ffmpeg.exe'),
    ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=d=' + duration, dest],
    { windowsHide: true }
  );
}
(async () => {
  const app = await _electron.launch({
      executablePath: process.env.ESC_EXE || require('electron'),
      args: ['--user-data-dir=' + path.join(dir, 'user'), ...(process.env.ESC_EXE ? [] : [process.cwd()])],
    }),
    pg = await app.firstWindow();
  const errors = [];
  pg.setDefaultTimeout(6000);
  pg.on('pageerror', (e) => {
    errors.push(e);
    console.error(e);
  });
  await handleQuestions(pg);
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, file);
  const selectFile = (src) =>
    app.evaluate(({ dialog }, src) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [src] });
    }, src);
  const click = (id) => pg.click('#' + id),
    test = async (expr) => assert(await pg.evaluate(expr), expr),
    key = (k) => pg.keyboard.press(k),
    shot = (name) => pg.screenshot({ path: path.join(dir, name + '.png') });
  const idle = () => pg.waitForFunction(() => !working),
    undo = async () => {
      await key('Control+z');
      await idle();
    },
    redo = async () => {
      await key('Control+Shift+z');
      await idle();
    };
  try {
    await pg.waitForFunction(() => document.querySelector('#time').textContent.includes('01:12'));
    const legacy = path.resolve('output/亮起演示.escproj');
    if (fs.existsSync(legacy)) {
      await selectFile(legacy);
      await fileAction(pg, 'open');
      await pg.waitForFunction(() => !working && p.fadeMs === 0);
      await test('p.people.length===8&&p.rows.length===9&&p.rows.some(r=>r.length>0)');
      await pg.reload();
      await pg.waitForFunction(() => document.querySelector('#time').textContent.includes('01:12'));
      console.log('Legacy file loaded.');
    }
    await click('head2');
    await pg.mouse.move(20, 20);
    await test("!$('selection').hidden&&$('selection').dataset.layer==='avatars'");
    await pg.fill('#name', '小长风');
    await undo();
    await test("who().name==='阿青'&&$('name').value==='阿青'");
    await redo();
    await test("who().name==='小长风'");
    await click('addHarmony');
    await idle();
    await test("row===11&&!!p.people[2].harmony&&$('selection').dataset.layer==='harmonies'");
    await pg.fill('#harmonyName', '小合声');
    for (const corner of ['tl', 'tr', 'bl', 'br']) {
      await pg.selectOption('#harmonyStyles-corner', corner);
      await test("who().harmony.corner==='" + corner + "'");
    }
    const box = await pg.locator('#selection').boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await pg.mouse.move(x, y);
    await pg.mouse.down();
    await pg.mouse.move(x - 16, y - 15, { steps: 8 });
    await pg.mouse.up();
    await test('who().harmony.dx<-1&&who().harmony.dy<-1');
    await undo();
    await test('who().harmony.dx===0&&who().harmony.dy===0');
    await pg.selectOption('#harmonyStyles-corner', 'tr');
    const filePick = pg.waitForEvent('filechooser');
    await click('harmonyArt');
    await (await filePick).setFiles(path.resolve('src/icon.png'));
    await pg.waitForFunction(() => who().harmony.art.startsWith('data:image/webp'));
    await undo();
    await test("!who().harmony.art.startsWith('data:image/webp')");
    await redo();
    await click('selectHarmony');
    await key('i');
    await key('ArrowRight');
    await key('i');
    await test('who().harmony.clips[0].a===72&&who().harmony.clips[0].b===73');
    await undo();
    await test('who().harmony.clips.length===0');
    await redo();
    await click('removeHarmony');
    await idle();
    await test('who().harmony===null');
    await undo();
    await test('who().harmony.clips[0].b===73&&row===11');
    await shot('harmony');
    await key('Alt+ArrowUp');
    await test('row===2');
    await key('l');
    await test('row===8');
    await click('lyricLibrary');
    await shot('fonts');
    await test(
      "$$('#fontCards button').length===9&&FontLibrary.list.every(x=>document.fonts.check('20px '+x.family))"
    );
    await pg.locator('#fontCards button').nth(5).click();
    await test("p.lyric.font==='ESCMaShan'");
    await undo();
    await test("p.lyric.font==='楷体'");
    await redo();
    await pg.fill('#words', '全新示例');
    await undo();
    await test("p.rows[8][7].text==='第二句示例'");
    await redo();
    await click('keySettings');
    await shot('keys');
    await pg.locator('[data-command=mark] .keysBind').first().click();
    await key('l');
    await test("!document.querySelector('.keysMove').hidden");
    await key('k');
    await pg.click('.keysApply');
    await click('head5');
    await key('k');
    await key('ArrowRight');
    await key('k');
    await test('p.rows[5].some(c=>c.a===73&&c.b===74)');
    await fileAction(pg, 'saveAs');
    await idle();
    await selectFile(wav);
    await click('load');
    await idle();
    await test('p.duration===1&&media&&p.rows.every(l=>!l.length)');
    await selectFile(wav2);
    await click('load');
    await idle();
    await test('p.duration===2&&media.duration===2');
    await undo();
    await test('p.duration===1&&media.duration===1');
    await undo();
    await test(
      "!media&&p.duration===120&&p.rows[8][7].text==='全新示例'&&p.people[2].harmony.clips.length===1"
    );
    await redo();
    await test('p.duration===1&&media.duration===1');
    await selectFile(file);
    await fileAction(pg, 'open');
    await idle();
    await test(
      "p.people[2].harmony.art.startsWith('data:image/webp')&&p.people[2].harmony.name==='小合声'&&p.lyric.font==='ESCMaShan'&&past.length===0"
    );
    await pg.reload();
    await pg.waitForFunction(() => document.querySelector('#time').textContent.includes('01:12'));
    await test("Shortcuts.label('mark')==='K'");
    await click('play');
    await test("$('selection').hidden");
    await click('play');
    await test("!$('selection').hidden");
    assert.deepEqual(errors, []);
    console.log('Selection, harmony, fonts, editing history, audio undo and shortcut persistence passed.');
  } catch (e) {
    await shot('issue');
    console.log(await pg.textContent('#message'));
    throw e;
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
