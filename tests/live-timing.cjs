'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { runExample } = require('./editor-driver.cjs');
const { fileAction, seconds } = require('./ui-helpers.cjs');

runExample(async ({ app, page, dir, history, idle, shot }) => {
  const click = (id) => page.click('#' + id);
  const type = (id, value) => page.fill('#' + id, value);
  const key = (k) => page.keyboard.press(k);
  const clip = () => page.evaluate(() => selected());
  const state = () => page.evaluate(() => ({
    project: JSON.stringify(p), dirty, past: past.length, future: future.length,
    row, idx, t, group: Group.snapshot(),
  }));
  const live = async (a, b, at) => {
    const info = await page.evaluate(() => {
      const node = $('lane' + row).querySelector('.clip.chosen');
      return {
        a: selected().a, b: selected().b, at: t,
        start: parseFloat(node.style.left) * p.duration / 100,
        width: parseFloat(node.style.width) * p.duration / 100,
        measure: $('measure').textContent, title: node.title, lit: node.classList.contains('lit'),
      };
    });
    assert.equal(info.a, a);
    assert.equal(info.b, b);
    assert.equal(info.at, at);
    assert(info.lit);
    assert(Math.abs(info.start - a) < 0.0001);
    assert(Math.abs(info.width - (b - a)) < 0.0001);
    assert.equal(info.measure, Math.round((b - a) * 1000) / 1000 + ' 秒');
    assert(info.title.includes(' – '));
  };

  const original = await state();
  assert.equal(await page.locator('#apply').count(), 0);
  assert.equal(await page.innerText('#timeStatus'), '实时生效');
  assert.equal(await page.isVisible('#addInterval'), false);
  const stage = await page.evaluate(() => $('stage').toDataURL());
  await type('a', '01：02，125');
  await live(62.125, 90, 62.125);
  assert.equal(await page.inputValue('#a'), '01：02，125');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'a');
  assert(await page.evaluate((initial) => $('stage').toDataURL() !== initial, stage));
  await key('ArrowDown');
  await live(62.124, 90, 62.124);
  await type('b', '01:24.625');
  await live(62.124, 84.625, 84.624);
  assert(await page.isEnabled('#undo'));
  await shot('live-timing');
  await key('Escape');
  assert.deepEqual(await state(), original);
  assert.equal(await seconds(page,'a'), 60);
  assert.equal(await seconds(page,'b'), 90);

  // A partially typed time may have valid prefixes. Invalid final text must
  // not silently leave a prefix in the project, even on focus loss or save.
  await page.focus('#a');
  await page.keyboard.type('00:');
  assert.equal(await page.innerText('#timeStatus'), '时间格式有误');
  assert.deepEqual(await state(), original);
  await page.keyboard.type('58.314');
  await live(58.314, 90, 58.314);
  await type('b','110');
  assert.equal(await page.innerText('#timeStatus'), '区间重叠');
  await page.locator('#b').blur();
  assert.deepEqual(await state(), original);
  assert.equal(await seconds(page, 'a'), 60);
  await type('a', '91.500');
  assert.equal(await page.getAttribute('#a','aria-invalid'), 'true');
  await type('b', '102.250');
  await live(91.5, 102.25, 102.249);
  assert.equal(await page.getAttribute('#a','aria-invalid'), null);
  await history();
  assert.equal((await state()).project, original.project);
  assert.equal((await state()).past, 0);
  await history('y');
  assert.deepEqual(await clip(), { a:91.5, b:102.25 });
  await history();
  const preserve = await state();
  await type('a','61');
  await type('a','60');
  await key('Enter');
  assert.equal((await state()).future, preserve.future);
  assert.equal((await state()).past, preserve.past);
  const beforeBoundary = await state();
  await type('b','104.986');
  await key('Shift+ArrowUp');
  await live(60, 105, 104.999);
  await key('Escape');
  await type('a','116');
  await type('b','119');
  await live(116, 119, 118.999);
  assert.equal((await state()).idx,1);
  await key('Escape');
  assert.deepEqual(await state(), beforeBoundary);
  console.log('Live geometry, preview, typing, invalid prefixes, overlap guards, reordering, Escape and pair undo passed.');

  // Use a real gap, cross it then return without permanently moving neighbors.
  await page.evaluate(() => {
    const list = p.rows.at(-1);
    list[2].b = 28;
    list[4].a = 42;
    list[3].style = structuredClone(p.lyric);
    chooseAt(count(), list[3]);
  });
  const lyric = await state();
  const neighbors = () => page.evaluate(() => [p.rows.at(-1)[2].b, p.rows.at(-1)[4].a]);
  await type('a', '26.5');
  assert.deepEqual(await neighbors(), [26.5, 42]);
  await type('a', '29.125');
  await type('b', '44.625');
  assert.deepEqual(await neighbors(), [28, 44.625]);
  await type('b', '41.125');
  assert.deepEqual(await neighbors(), [28, 42]);
  await live(29.125, 41.125, 41.124);
  assert.deepEqual((await clip()).style,JSON.parse(lyric.project).rows.at(-1)[3].style);
  await history();
  assert.equal((await state()).project, lyric.project);
  const cues = page.locator('.lyr .clip');
  await cues.nth(2).click({ button: 'right' });
  const range = await state();
  await type('b', '51.625');
  assert.equal(await page.locator('.lyricPicked').count(),4);
  assert.equal(await page.innerText('#timeStatus'),'实时选区');
  assert.equal(await page.innerText('#groupTitle'),'已选 4 句歌词');
  assert.equal((await state()).past, range.past);
  assert.equal((await state()).project, range.project);
  await key('Escape');
  assert.deepEqual(await state(), range);
  await type('a','18.75');
  await history();
  assert.deepEqual(await state(), range);
  await key('Escape');
  console.log('Lyric neighbors, gaps, text effects and non-destructive right-click ranges passed.');

  await click('head2');
  await click('addHarmony');
  await idle();
  const blank = await state();
  assert(await page.isVisible('#addInterval'));
  assert.equal(await page.isVisible('#drop'), false);
  await type('a','65');
  await type('b','75');
  assert.equal(await page.locator('.harmonyLane .timeBox.previewOn').count(),1);
  assert.equal((await state()).project, blank.project);
  await key('Escape');
  assert.equal(await page.locator('.timeBox').count(),0);
  assert.deepEqual(await state(), blank);
  await type('a','65');
  await type('b','75');
  await key('Enter');
  const harm = await state();
  assert.deepEqual(await clip(), {a:65,b:75});
  assert.equal(harm.past, blank.past+1);
  await type('b','63');
  await history();
  assert.deepEqual(await state(), harm);
  await type('b', '78');
  await live(65, 78, 77.999);
  await history();
  assert.equal((await state()).project, harm.project);

  await click('head2');
  for (const i of [2,6,11]) await page.check('#head' + i + ' .batchCheck');
  const grouped = await state();
  await type('a', '63');
  await type('b', '94');
  await type('a', '64.25');
  const groupRows = () => page.evaluate(() => [p.rows[2][0],p.rows[6][0],p.people[2].harmony.clips[0]]);
  assert.deepEqual(await groupRows(), Array(3).fill({a:64.25,b:94}));
  assert.equal(await page.locator('.lane.inGroup .clip.lit').count(),3);
  await key('Escape');
  assert.deepEqual(await state(), grouped);
  await type('a','64.25');
  await type('b','94');
  await history();
  assert.equal((await state()).project, grouped.project);
  await history('y');
  assert.deepEqual(await groupRows(), Array(3).fill({a:64.25,b:94}));
  console.log('Draft preview and add, independent harmony and simultaneous singer edits passed.');

  const file = path.join(dir, '实时调整.escproj');
  await app.evaluate(({dialog}, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, file);
  await key('Escape');
  await click('head2');
  await type('a','63.555');
  await key('Control+s');
  await page.waitForFunction(() => !dirty && !working);
  await fileAction(page, 'new');
  await idle();
  await fileAction(page,'open');
  await page.waitForFunction(() => !working && p.people[2]?.harmony);
  assert.deepEqual(await groupRows(), [{a:63.555,b:94},{a:64.25,b:94},{a:64.25,b:94}]);
  console.log('Saving while focused and reopening saved edits passed.');

  // Repeated edits, including clearing an input, must not rebuild a long lyric lane.
  await page.evaluate(() => {
    p.rows[count()] = Array.from({ length: 1200 }, (_, i) => ({
      a:i / 10, b:(i + 1) / 10, text:'密集歌词 ' + i,
    }));
    chooseAt(count(), p.rows[count()][600]);
    window.lastCueNode = $('lane' + count()).lastChild;
  });
  await type('b','60.153');
  await type('b','');
  await type('b','60.075');
  await live(60,60.075,60.074);
  await key('Escape');
  assert(await page.evaluate(() => $('lane' + count()).lastChild === lastCueNode));
  assert.equal((await clip()).b,60.1);
  console.log('Dense cue list kept its DOM through valid, incomplete and cancelled input.');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
