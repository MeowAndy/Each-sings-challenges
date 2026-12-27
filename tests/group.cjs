'use strict';

// Drive real Electron pointer and keyboard events. Only file dialogs are stubbed.
const { fileAction, seconds, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { readProject } = require('../src/project.cjs');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'tmp', 'group');
fs.mkdirSync(output, { recursive: true });
const packaged = !!process.env.ESC_EXE;
const dir = fs.mkdtempSync(path.join(output, packaged ? 'installed-' : 'dev-'));
const file = path.join(dir, '合唱时间段.escproj');

async function main() {
  console.log('Group editing evidence:', dir);
  const app = await _electron.launch({
    executablePath: packaged ? path.resolve(process.env.ESC_EXE) : require('electron'),
    cwd: root,
    args: ['--user-data-dir=' + path.join(dir, 'profile'), ...(packaged ? [] : [root])],
  });
  let pg;
  const errors = [];
  const shot = (name) => pg.screenshot({ path: path.join(dir, name + '.png') });
  try {
    await app.evaluate(({ dialog }, target) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    }, file);
    pg = await app.firstWindow();
    pg.setDefaultTimeout(8000);
    pg.on('pageerror', (error) => errors.push(error.message));
    await handleQuestions(pg);
    const click = (id) => pg.click('#' + id);
    const rows = () => pg.evaluate(() => p.rows);
    const picked = () =>
      pg.evaluate(() =>
        Array.from(document.querySelectorAll('#heads .batchCheck:checked'), (box) =>
          Number(box.parentElement.id.slice(4))
        )
      );
    const span = async () => ({ a: await seconds(pg, 'a'), b: await seconds(pg, 'b') });
    const verifySpan = (c, a, b) => {
      assert(
        Math.abs(c.a - a) < 0.25 && Math.abs(c.b - b) < 0.25,
        JSON.stringify({ actual: c, expected: { a, b } })
      );
    };
    async function undo() {
      await pg.keyboard.press('Control+z');
      await pg.waitForFunction(() => !working);
    }
    async function preview(time, ids, name) {
      const wave = await pg.locator('#wave').boundingBox();
      const duration = await pg.evaluate(() => p.duration);
      await pg.mouse.click(wave.x + (wave.width * time) / duration, wave.y + wave.height / 2);
      await pg.waitForSelector('#toast', { state: 'hidden' });
      const lit = await pg.evaluate(() =>
        Array.from(document.querySelectorAll('#heads .lamp.on'), (el) => Number(el.parentElement.id.slice(4)))
      );
      assert.deepEqual(lit, ids);
      await shot(name);
    }
    async function leave() {
      await pg.keyboard.press('Escape');
      await pg.waitForSelector('#rangeBar', { state: 'hidden' });
      assert.deepEqual(await picked(), []);
      assert.equal(await pg.locator('.timeBox').count(), 0);
    }
    async function drag(button, first, a, last, b) {
      const duration = await pg.evaluate(() => p.duration);
      const start = await pg.locator('#lane' + first).boundingBox();
      const end = await pg.locator('#lane' + last).boundingBox();
      await pg.mouse.move(start.x + (start.width * a) / duration, start.y + start.height / 2);
      await pg.mouse.down({ button });
      await pg.mouse.move(end.x + (end.width * b) / duration, end.y + end.height / 2, { steps: 8 });
      await pg.mouse.up({ button });
      await pg.waitForFunction(() => !drag && !working);
    }

    await pg.waitForFunction(() => document.getElementById('time').textContent.startsWith('01:12'));
    const original = await rows();
    const lyrics = original[8];
    assert.equal(lyrics[7].text, '第二句示例');
    await pg.locator('#lane2 .clip').first().click({ button: 'right' });
    assert.deepEqual(await span(), { a: 60, b: 90 });
    assert.deepEqual(await rows(), original);
    assert.equal(await pg.locator('#lane2 .timeBox').count(), 1);
    assert(await pg.isDisabled('#undo'), 'Right-clicking alone must not create an undo step');
    console.log('Right-click selected the original 60–90 s clip without changing the project');

    await drag('right', 2, 68, 2, 79);
    const partial = await span();
    verifySpan(partial, 68, 79);
    assert.deepEqual(await rows(), original);
    assert.equal(await pg.locator('.timeBox').count(), 1, 'A horizontal drag must stay on the same track');
    await shot('partial');
    await click('dimGroup');
    const erased = structuredClone(original);
    erased[2] = [{ a: 60, b: partial.a }, { a: partial.b, b: 90 }, original[2][1]];
    assert.deepEqual(await rows(), erased);
    await undo();
    assert.deepEqual(await rows(), original);
    await leave();
    console.log('Partial dim and Ctrl+Z restored both tails');

    await click('clear');
    const empty = await rows();
    assert(empty.slice(0, 8).every((x) => x.length === 0));
    assert.deepEqual(empty[8], lyrics);
    await drag('right', 1, 36, 4, 52);
    const rectangle = await span();
    verifySpan(rectangle, 36, 52);
    assert.deepEqual(await picked(), [1, 2, 3, 4]);
    assert.deepEqual(await rows(), empty);
    await click('lightGroup');
    const together = structuredClone(empty);
    for (const i of [1, 2, 3, 4]) together[i] = [rectangle];
    assert.deepEqual(await rows(), together);
    await preview(44, [1, 2, 3, 4], 'rectangle');
    await pg.keyboard.press('s');
    const split = await rows();
    for (const i of [1, 2, 3, 4]) {
      assert.equal(split[i].length, 2);
      assert.equal(split[i][0].b, split[i][1].a);
      assert(Math.abs(split[i][0].b - 44) < 0.25);
    }
    await undo();
    assert.deepEqual(await rows(), together);
    await drag('right', 1, 39, 1, 42);
    const gap = await span();
    await pg.keyboard.press('Delete');
    const cut = await rows();
    for (const i of [1, 2, 3, 4]) {
      assert.deepEqual(cut[i], [
        { a: rectangle.a, b: gap.a },
        { a: gap.b, b: rectangle.b },
      ]);
    }
    await undo();
    assert.deepEqual(await rows(), together);
    await pg.keyboard.press('Control+y');
    await pg.waitForFunction(() => !working);
    assert.deepEqual(await rows(), cut);
    await undo();
    await undo();
    assert.deepEqual(await rows(), empty);
    await leave();
    console.log('Four-track rectangle and one-step undo passed');

    const ids = [0, 2, 5];
    for (const i of ids) await pg.locator('#head' + i + ' .batchCheck').check();
    assert.deepEqual(await picked(), ids);
    await drag('left', 2, 21, 2, 39);
    const drawn = await span();
    verifySpan(drawn, 21, 39);
    const synchronized = structuredClone(empty);
    for (const i of ids) synchronized[i] = [drawn];
    assert.deepEqual(await rows(), synchronized);
    await drag('left', 2, 30, 2, 56);
    const moved = await span();
    verifySpan(moved, 47, 65);
    const shifted = structuredClone(empty);
    for (const i of ids) shifted[i] = [moved];
    assert.deepEqual(await rows(), shifted);
    await undo();
    assert.deepEqual(await rows(), synchronized);
    assert.deepEqual(await picked(), ids);
    await leave();
    console.log('Non-adjacent singers share one draw, move, and undo');

    await pg.locator('#lane8 .clip').nth(7).click({ button: 'right' });
    assert.deepEqual(await span(), { a: 70, b: 80 });
    assert.deepEqual(await rows(), synchronized);
    await pg.keyboard.press('Control+g');
    const voices = [1, 3, 5, 7];
    for (const i of voices) await pg.locator('#groupList input[value="' + i + '"]').check();
    assert.equal(await pg.innerText('#picked'), '已选 4 条轨道');
    await shot('choose-singers');
    await click('applyGroup');
    const expected = structuredClone(synchronized);
    for (const i of voices) expected[i].push({ a: 70, b: 80 });
    assert.deepEqual(await rows(), expected);
    assert.deepEqual(await picked(), voices);
    assert.deepEqual((await rows())[8], lyrics);
    await preview(75, voices, 'lyric-sync');
    await click('clear');
    const cleared = structuredClone(expected);
    for (const i of voices) cleared[i] = [];
    assert.deepEqual(await rows(), cleared);
    await undo();
    assert.deepEqual(await rows(), expected);
    await leave();
    console.log('Lyrics supplied a shared range without changing text or timing. Esc cleared selection.');

    await fileAction(pg, 'saveAs');
    await pg.waitForFunction(() => !dirty && !working);
    assert.deepEqual((await readProject(file)).project.rows, expected);
    await fileAction(pg, 'new');
    await pg.waitForFunction(() => !working && p.rows.every((r) => r.length === 0));
    await fileAction(pg, 'open');
    await pg.waitForFunction(() => !working && p.rows[8]?.length === 12);
    assert.deepEqual(await rows(), expected);
    assert.deepEqual(await picked(), []);
    assert.deepEqual(errors, []);
    console.log('All independent clips and lyrics survived save and reopen');
  } catch (e) {
    if (pg && !pg.isClosed()) {
      await shot('failure').catch(() => {});
      console.error('Page errors:', errors, await pg.textContent('#message').catch(() => ''));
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
