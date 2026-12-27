'use strict';

// Run against the development app or set ESC_EXE to a packaged build.
const { seconds, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const exe = process.env.ESC_EXE;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esc-lyric-boundary-'));

async function run() {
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
    await handleQuestions(page);
    page.setDefaultTimeout(10000);
    page.on('pageerror', (e) => errors.push(e.message));
    await app.evaluate(({ dialog, ipcMain }) => {
      for (const key of ['checkUpdates', 'downloadUpdate', 'installUpdate']) ipcMain.removeHandler(key);
      ipcMain.handle('checkUpdates', () => ({ status: 'development' }));
    });
    await page.setViewportSize({ width: 1440, height: 860 });
    await page.waitForFunction(() => document.querySelector('#time')?.textContent.includes('01:12'));
    const clips = page.locator('.lane.lyr .clip');
    assert.equal(await clips.count(), 12);
    assert.match(await clips.nth(2).innerText(), /示例歌词 3/);
    assert.match(await clips.nth(3).innerText(), /示例歌词 4/);

    // Make the neighbor visibly different so a lost or duplicated style fails this test.
    await clips.nth(3).click();
    await page.click('#lyricEffects');
    await page.selectOption('#fxScope', 'cue');
    await page.selectOption('#fx-fill', 'radial');
    await page.click('#fxApply');
    const state = () => page.evaluate(() => ({ duration: p.duration, rows: p.rows, lyric: p.lyric }));
    const singers = await page.evaluateHandle(() => JSON.stringify(p.people));
    const initial = await state();
    const lyrics = initial.rows.at(-1);
    assert.equal(lyrics.length, 12);
    assert.equal(lyrics[3].style.fx.fill, 'radial');
    assert.deepEqual([lyrics[2].a, lyrics[2].b, lyrics[3].a, lyrics[3].b], [20, 30, 30, 40]);

    // Compare every cue, style and singer interval, allowing only explicit edge changes.
    async function expectEdges(end3, start4 = end3, end4 = 40, start5 = end4) {
      const expected = structuredClone(initial);
      const cues = expected.rows.at(-1);
      cues[2].b = end3;
      cues[3].a = start4;
      cues[3].b = end4;
      cues[4].a = start5;
      assert.deepEqual(await state(), expected);
      assert(await page.evaluate((original) => JSON.stringify(p.people) === original, singers));
      assert.equal(await clips.count(), 12);
    }
    async function history(key) {
      await page.keyboard.press('Control+' + key);
      await page.waitForFunction(() => !working);
    }
    async function drag(index, side, target, alt = false) {
      const handle = await clips
        .nth(index)
        .locator('.' + side)
        .boundingBox();
      const track = await page.locator('#tracks').boundingBox();
      const y = handle.y + handle.height / 2;
      const x = handle.x + (side === 'start' ? 2 : handle.width - 2);
      const before = (await state()).rows.at(-1)[index][side === 'start' ? 'a' : 'b'];
      const origin = alt ? track.x : x - (before * track.width) / initial.duration;
      if (alt) await page.keyboard.down('Alt');
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(origin + (track.width * target) / initial.duration, y, { steps: 10 });
      const live = await page.evaluate(() => p.rows.at(-1));
      if (!alt && target > 20 && target < 40) {
        assert.equal(await page.innerText('#slot'), '两句联动');
        assert.deepEqual(await page.locator('.lyricDurations span').allTextContents(), [
          target - 20 + ' 秒',
          40 - target + ' 秒',
        ]);
        const third = await clips.nth(2).boundingBox();
        const fourth = await clips.nth(3).boundingBox();
        assert(Math.abs(third.x + third.width - fourth.x) < 1, 'Visible clips must meet during the drag');
        assert(Math.abs(fourth.x - (track.x + (live[3].a * track.width) / initial.duration)) < 1);
      }
      await page.mouse.up();
      if (alt) await page.keyboard.up('Alt');
      const after = (await state()).rows.at(-1);
      assert.deepEqual(live, after, 'Resize must be visible before mouseup');
      assert.equal(await seconds(page, 'a'), after[index].a);
      assert.equal(await seconds(page, 'b'), after[index].b);
      const edge = after[index][side === 'start' ? 'a' : 'b'];
      if (!alt) assert.equal(after[2].b, after[3].a, 'The two lyric edges must stay joined');
      if (target > 20 && target < 40) assert(Math.abs(edge - target) < 0.02, 'Unexpected edge ' + edge);
      return edge;
    }

    const right = await drag(2, 'end', 32);
    await expectEdges(right);
    await history('z');
    await expectEdges(30);
    await history('y');
    await expectEdges(right);
    const left = await drag(3, 'start', 30);
    await expectEdges(left);
    assert(left < right);

    // Drag the body, not a handle. It keeps its length and trims only the cue ahead.
    const body = await clips.nth(2).boundingBox();
    const track = await page.locator('#tracks').boundingBox();
    const x = body.x + body.width / 2;
    const y = body.y + body.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (2 * track.width) / initial.duration, y, { steps: 10 });
    await page.mouse.up();
    const shifted = await state();
    const moved = shifted.rows.at(-1)[2];
    assert(Math.abs(moved.a - 22) < 0.2);
    assert(Math.abs(moved.b - moved.a - (left - 20)) < 1e-6);
    const expectedMove = structuredClone(initial);
    Object.assign(expectedMove.rows.at(-1)[2], { a: moved.a, b: moved.b });
    expectedMove.rows.at(-1)[3].a = moved.b;
    assert.deepEqual(shifted, expectedMove);
    await history('z');
    await expectEdges(left);

    // Even a drag past the far side must leave a positive interval on both sides.
    const max = await drag(2, 'end', 43);
    assert(max > 39 && max < 40, 'Fourth cue must survive an overshoot');
    await expectEdges(max);
    await history('z');
    await expectEdges(left);
    const min = await drag(3, 'start', 17);
    assert(min > 20 && min < 21, 'Third cue must survive an overshoot');
    await expectEdges(min);
    await history('z');
    await expectEdges(left);

    // Adjust both edges of the fourth lyric live, then undo them together.
    await clips.nth(3).click();
    await page.fill('#a', '28.375');
    await page.fill('#b', '41.625');
    await expectEdges(28.375, 28.375, 41.625);
    await history('z');
    await expectEdges(left);

    const gapEnd = await drag(2, 'end', 27, true);
    await expectEdges(gapEnd, left);
    assert(left - gapEnd > 2, 'Alt must leave a real gap');
    await history('z');
    await expectEdges(left);
    const gapStart = await drag(3, 'start', 33, true);
    await expectEdges(left, gapStart);
    assert(gapStart - left > 2);
    assert.deepEqual(errors, []);
    console.log('Lyric boundaries OK', { right, left, max, min, gapEnd, gapStart });
  } finally {
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
