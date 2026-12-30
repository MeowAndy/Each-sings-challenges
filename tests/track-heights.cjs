'use strict';

const assert = require('node:assert/strict');
const { loadExample } = require('./ui-helpers.cjs');
const { runExample } = require('./editor-driver.cjs');

runExample(async ({ page, idle, history, shot }) => {
  const frame = () => page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  const read = async () => {
    await frame();
    return page.evaluate(() => {
      const rect = (e) => {
        const r = e.getBoundingClientRect();
        return [r.y, r.height];
      };
      const pairs = [
        ['ruler', $('unit'), $('scale')],
        ['wave', document.querySelector('.audioHead'), $('wave')],
        ['cover', $('coverTrackHead'), $('coverTrack')],
        ...allRows().map((i) => [
          i === count() ? 'lyrics' : (isHarmony(i) ? 'h' : 's') + owner(i), $('head' + i), $('lane' + i),
        ]),
      ];
      return {
        heights: Object.fromEntries(pairs.map(([key,h]) => [key, rect(h)[1]])),
        offsets: pairs.map(([key,h,l]) => [key, rect(h), rect(l)]),
        scroll: [$('heads').scrollTop, $('scroll').scrollTop],
        rail: rect($('rail')), wave: [$('waveBase').height, Math.ceil($('wave').clientHeight * Math.min(2,devicePixelRatio))],
        state: [JSON.stringify(p), row, idx, t, past.length, dirty, Group.snapshot()],
      };
    });
  };
  const aligned = (view) => {
    for (const [id, h, l] of view.offsets) {
      assert(Math.abs(h[0] - l[0]) < 1.25, id + ' y ' + [h[0],l[0]]);
      assert.equal(h[1], l[1], id + ' height');
    }
    assert.equal(view.scroll[0], view.scroll[1]);
    assert.equal(view.wave[0], view.wave[1]);
  };
  const selector = (id) => '[data-size-key="' + id + '"]';
  async function dragRow(id, dy, options = {}) {
    const r = await page.locator(selector(id)).boundingBox();
    const x = r.x + r.width * 0.56, y = r.y + r.height * 0.5;
    await page.mouse.move(x, y);
    assert.equal(await page.evaluate(([x,y]) => document.elementFromPoint(x,y)?.dataset.sizeKey, [x,y]), id);
    if (options.all) await page.keyboard.down('Shift');
    await page.mouse.down();
    await page.mouse.move(x, y + dy, { steps: 5 });
    if (options.shot) {
      assert(await page.isVisible('#heightReadout'));
      await shot(options.shot);
    }
    if (options.cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
    if (options.all) await page.keyboard.up('Shift');
    await idle();
    assert(!(await page.isVisible('#heightReadout')));
    const next = await read();
    aligned(next);
    return next;
  }
  const initial = await read();
  aligned(initial);
  for (const id of ['s0', 's7', 'lyrics']) assert.equal(initial.heights[id], 28);
  const audio = await dragRow('wave', 34);
  assert.equal(audio.heights.wave, Math.round(initial.heights.wave) + 34);
  assert.equal(audio.heights.lyrics, initial.heights.lyrics);
  assert.deepEqual(audio.state, initial.state);
  assert(Math.abs(audio.rail[0] - initial.rail[0]) < 1);
  const lyrics = await dragRow('lyrics', 23, { shot:'track-heights' });
  assert.equal(lyrics.heights.lyrics, Math.round(initial.heights.lyrics) + 23);
  assert.equal(lyrics.heights.wave, audio.heights.wave);
  const singer = await dragRow('s0', 18);
  assert.equal(singer.heights.s0, Math.round(initial.heights.s0) + 18);
  assert.equal(singer.heights.s1, initial.heights.s1);
  const ruler = await dragRow('ruler', 9);
  assert.equal(ruler.heights.ruler, Math.round(initial.heights.ruler) + 9);
  const cancelled = await dragRow('s1', 37, { cancel:true });
  assert.deepEqual(cancelled.heights, ruler.heights);
  assert.deepEqual(cancelled.state, initial.state);
  await page.locator(selector('ruler')).dblclick();
  const resetOne = await read();
  assert.equal(resetOne.heights.ruler, initial.heights.ruler);
  assert.equal(resetOne.heights.s0, singer.heights.s0);
  assert.deepEqual(resetOne.state, initial.state);
  console.log('Independent ruler, audio, lyric and singer sizing, waveform redraw, Escape, reset and history passed.');

  await page.reload();
  await loadExample(page);
  const saved = await read();
  aligned(saved);
  assert.deepEqual(saved.heights, resetOne.heights);
  const large = await dragRow('panel', -52);
  assert(Math.abs(large.rail[1] - saved.rail[1] - 52) < 1.5);
  for (const id of ['s0','wave','lyrics']) assert.equal(large.heights[id], saved.heights[id]);
  assert(large.heights.s1 > saved.heights.s1);
  await page.locator('#head0').hover();
  await page.keyboard.down('Alt');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Alt');
  await page.waitForFunction((h) => $('head0').offsetHeight === h, large.heights.s0 + 4);
  const adjusted = await read();
  aligned(adjusted);
  assert.equal(adjusted.heights.s1, large.heights.s1);
  assert.deepEqual(adjusted.state, large.state);
  await page.click('#addHarmony');
  await idle();
  const added = await read();
  assert(added.heights.h2 > 0);
  const harmony = await dragRow('h2', 15);
  assert.equal(harmony.heights.h2, Math.round(added.heights.h2) + 15);
  assert.equal(harmony.heights.s0, adjusted.heights.s0);
  assert.deepEqual(harmony.state, added.state);
  const group = await dragRow('s0', 11, { all: true });
  for (const id of ['s0', 's1', 's7', 'h2']) assert.equal(group.heights[id], Math.round(adjusted.heights.s0) + 11);
  assert.equal(group.heights.wave, saved.heights.wave);
  assert.equal(group.heights.lyrics, saved.heights.lyrics);
  assert.deepEqual(group.state, added.state);
  await page.click('#moreZoom');
  await page.evaluate(() => { $('scroll').scrollTop = 999999; });
  const bottom = await read();
  aligned(bottom);
  assert(bottom.scroll[0] > 0);
  assert.equal(bottom.offsets.find((v) => v[0] === 'lyrics')[1][0], group.offsets.find((v) => v[0] === 'lyrics')[1][0]);
  await history();
  assert.equal(await page.locator('.harmonyHead').count(), 0);
  await history('y');
  assert.equal((await read()).heights.h2, group.heights.s0);
  console.log('Local preferences reloaded. Zoom, sticky lyrics, horizontal scrollbar, harmonies and Shift resize passed.');

  await page.evaluate(() => {
    p.intro.enabled = true;
    p.outro.enabled = true;
    refreshAll();
  });
  const beforeCover = await read();
  const covers = await dragRow('cover', 17);
  assert.equal(covers.heights.cover, Math.round(beforeCover.heights.cover) + 17);
  assert.deepEqual(covers.state, beforeCover.state);
  assert(!await page.isVisible('#coverDlg'));
  await page.setViewportSize({ width: 1120, height: 640 });
  await frame();
  const huge = await dragRow('wave', 300);
  assert(huge.heights.wave < 200);
  const remaining = await page.evaluate(() =>
    $('scroll').clientHeight - [$('wave'), $('lane' + count()), $('scale'), $('coverTrack')].reduce((n,e) => n + e.offsetHeight, 0));
  assert(remaining >= 38);
  const small = await dragRow('wave', -200);
  assert.equal(small.heights.wave, 22);
  await page.locator('#resize').dblclick();
  const compact = await read();
  for (const id of ['s0', 's7', 'h2', 'lyrics']) assert.equal(compact.heights[id], 28);
  await page.setViewportSize({ width:1440, height:860 });
  const defaults = await read();
  aligned(defaults);
  assert.equal(await page.evaluate(() => localStorage.getItem('each-sings.track-heights.v1')), null);
  assert.deepEqual(defaults.state, beforeCover.state);
  console.log('Cover row, small viewport, reachability, clamping and full reset passed.');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
