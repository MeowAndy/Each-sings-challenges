'use strict';

const assert = require('node:assert/strict');
const { runExample } = require('./editor-driver.cjs');
const { seconds } = require('./ui-helpers.cjs');

runExample(async ({ page, history, idle, shot }) => {
  const clips = page.locator('.lyr .clip');
  const data = () => page.evaluate(() => ({ rows: p.rows, people: p.people, lyric: p.lyric }));
  const click = (id) => page.click('#' + id);
  const keys = (key) => page.keyboard.press(key);
  const drag = async (a, b) => {
    const lane = await page.locator('.lyr').boundingBox();
    const box = await page.locator('#tracks').boundingBox();
    const point = (t) => [box.x + (t / 120) * box.width, lane.y + lane.height / 2];
    await page.mouse.move(...point(a));
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(...point(b), { steps: 9 });
    await page.mouse.up({ button: 'right' });
    await idle();
  };
  await click('addHarmony');
  await idle();
  await page.evaluate(() => {
    who().harmony.clips = [{ a: 4, b: 59 }];
    const cue = p.rows.at(-1)[2];
    const { color, opacity, stroke, strokeColor } = p.lyric;
    cue.style = { color, opacity, stroke, strokeColor, fx: Model.lyricEffects({ motion: 'wipe' }) };
    refreshAll();
  });
  const original = await data();
  const after = (first, length) => {
    const copy = structuredClone(original);
    copy.rows.at(-1).splice(first, length);
    return copy;
  };
  assert.equal(await clips.count(), 12);
  await clips.nth(2).click();
  assert.notEqual(await page.evaluate(() => document.activeElement.id), 'words');
  await keys('Delete');
  assert.equal(await clips.count(), 11);
  assert.deepEqual(await data(), after(2, 1));
  await history();
  assert.deepEqual(await data(), original);
  await history('y');
  assert.deepEqual(await data(), after(2, 1));
  await history();
  await clips.nth(2).dblclick();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'words');
  await keys('Delete');
  const edited = structuredClone(original);
  edited.rows.at(-1)[2].text = '';
  assert.deepEqual(await data(), edited);
  await history();
  assert.deepEqual(await data(), original);
  await page.focus('#words');
  await clips.nth(3).click({ button: 'right' });
  assert.equal(await page.locator('.lyricPicked').count(), 1);
  await keys('Backspace');
  assert.deepEqual(await data(), after(3, 1));
  await history();
  await keys('Escape');
  assert.equal(await page.isVisible('#rangeBar'), false);

  for (const checked of [false, true]) {
    if (checked) {
      await page.click('#head0 input');
      await page.click('#head1 input');
    }
    await drag(checked ? 52.58 : 6.28, checked ? 6.28 : 52.58);
    assert.deepEqual(await page.evaluate(() => Group.selectedLyrics()), { first: 0, length: 6 });
    assert.equal(await page.locator('.lyricPicked').count(), 6);
    assert.match(await page.innerText('#groupTitle'), /6 句歌词/);
    assert(await page.isEnabled('#dropLyrics'));
    assert(await page.isEnabled('#drop'));
    if (!checked) {
      await page.evaluate(() => ($('toast').hidden = true));
      await shot('lyric-selection');
    }
    const depth = await page.evaluate(() => past.length);
    await keys('Delete');
    await idle();
    assert.equal(await page.evaluate(() => past.length), depth + 1);
    assert.deepEqual(await data(), after(0, 6));
    assert.equal(await page.locator('.lyricPicked').count(), 0);
    await history();
    assert.deepEqual(await data(), original);
    assert.equal(await page.locator('.lyricPicked').count(), 6);
    await history('y');
    assert.deepEqual(await data(), after(0, 6));
    await history();
    await keys('Escape');
    assert.equal(await page.locator('.lyricPicked').count(), 0);
    assert.equal(await page.isVisible('#rangeBar'), false);
  }
  await drag(8, 51);
  await page.fill('#a', '10');
  await page.fill('#b', '30');
  assert.equal(await seconds(page, 'a'), 10);
  assert.equal(await page.locator('.lyricPicked').count(), 2);
  await click('dropLyrics');
  assert.deepEqual(await data(), after(1, 2));
  await drag(13, 29);
  assert.equal(await page.locator('.lyricPicked').count(), 0);
  assert(await page.isDisabled('#drop'));
  await keys('Delete');
  assert.deepEqual(await data(), after(1, 2));
  await history();
  assert.deepEqual(await data(), original);

  // Use the actual File input and dense LRC, well beyond the 12 demo cues.
  const lrc = Array.from({ length: 240 }, (_, i) =>
    '[00:' + Math.floor(i / 4) + '.' + String((i % 4) * 25).padStart(2, '0') + ']第' + i + '句'
  ).join('\n');
  await page.setInputFiles('#lrc', { name: '密集歌词.lrc', mimeType: 'text/plain', buffer: Buffer.from(lrc) });
  await page.waitForSelector('#actionDlg[open]');
  await click('actionOk');
  await page.waitForFunction(() => p.rows.at(-1).length === 240);
  assert.equal(await page.evaluate(() => p.lyric.fx.motion), 'fade');
  await drag(6.28, 52.58);
  await page.fill('#a', '00:06.28');
  await page.fill('#b', '00:52.58');
  await keys('Enter');
  const dense = await data();
  assert.equal(await page.locator('.lyricPicked').count(), 186);
  await keys('Delete');
  const expected = structuredClone(dense);
  expected.rows.at(-1).splice(25, 186);
  assert.deepEqual(await data(), expected);
  await history();
  assert.deepEqual(await data(), dense);
  console.log('Complete cue deletion, edit focus, forward/reverse and dense right selections, neighbors, singers, harmony and undo passed.');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
