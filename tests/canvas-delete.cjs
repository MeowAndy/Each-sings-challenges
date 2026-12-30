'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { runEditor } = require('./editor-driver.cjs');
const { readProject } = require('../src/project.cjs');

runEditor(async ({ app, page, dir, idle, history, shot }) => {
  const key = async (chord) => {
    await page.keyboard.press(chord);
    await idle();
    assert.equal(await page.isVisible('#actionDlg'), false, 'Unexpected confirmation for ' + chord);
  };
  const click = async (selector) => { await page.click(selector); await idle(); };
  const model = () => page.evaluate(() => Model.portable(p));
  const tracks = async (people, voices, lyrics) => {
    assert.equal(await page.locator('#members button').count(), people);
    assert.equal(await page.locator('#tracks .lane').count(), people + voices + lyrics);
    assert.equal(await page.locator('#heads .harmonyHead').count(), voices);
    assert.equal(await page.locator('#tracks .lyr').count(), lyrics);
    assert(await page.evaluate(() => allRows().every((i) =>
      $('head' + i) && $('lane' + i)?.querySelectorAll('.clip').length === listFor(i).length)));
  };
  const point = (layer, i, u = 0.5, v = 0.5) => page.evaluate(([layer, i, u, v]) => {
    const rect = stage.getBoundingClientRect(), box = Stage.layout(stage, p, t)[layer][i];
    return [rect.left + (box.x + u * box.w) * rect.width / stage.width,
      rect.top + (box.y + v * box.h) * rect.height / stage.height];
  }, [layer, i, u, v]);
  const pick = async (layer, i) => {
    await page.mouse.click(...await point(layer, i));
    await idle();
    assert.deepEqual(await page.evaluate(() => [selectedLayer, person, document.activeElement.id]), [layer, i, 'stage']);
    assert(await page.isVisible('#selection'));
  };

  await key('Control+m');
  await tracks(1, 0, 1);
  // The fixture starts without a bound desktop destination. A skipped write
  // must leave the edit dirty and must not display the success message.
  await page.evaluate(() => ProjectFiles.run());
  assert(await page.evaluate(() => dirty && ($('toast').hidden || $('toast').textContent !== '已自动保存')));
  await click('#addHarmony');
  await tracks(1, 1, 1);
  assert(await page.isDisabled('#drop'));
  await key('Backspace');
  await tracks(1, 0, 1);
  await key('Delete');
  await tracks(1, 0, 1);
  await history();
  await tracks(1, 1, 1);
  await pick('avatars', 0);
  await key('Delete');
  await tracks(0, 0, 1);
  await history();
  await tracks(1, 1, 1);
  await history('y');
  await tracks(0, 0, 1);
  await click('#addMember');
  await key('Backspace');
  await tracks(0, 0, 1);
  console.log('Empty tracks, immediately added portraits, last singer, repeated delete and undo/redo passed.');

  await page.evaluate(async () => {
    const q = Model.create(true);
    const voice = Model.addHarmony(q, 2);
    voice.name = '小青';
    voice.clips = [{ a: 63, b: 78 }, { a: 98, b: 103 }];
    Model.addHarmony(q, 5).clips = [{ a: 15, b: 24 }];
    Model.addLyricTrack(q);
    q.extraLyrics[0].clips = [{ a: 85, b: 96, text: '和声示例' }];
    await Stage.prepare(q);
    await replaceProject(q, null, null);
    seek(72);
  });
  const original = await model();
  await key('Delete');
  assert.deepEqual(await model(), original);
  await tracks(8, 2, 2);
  const harmony = await page.evaluate(() => harmonyRow(2));
  await pick('harmonies', 2);
  await key('Delete');
  const voiceRemoved = structuredClone(original);
  voiceRemoved.people[2].harmony = null;
  assert.deepEqual(await model(), voiceRemoved);
  await tracks(8, 1, 2);
  assert.match(await page.innerText('#toast'), /已删除和声「小青」/);
  await page.mouse.move(1, 1);
  await shot('harmony-delete');
  await key('Backspace');
  assert.deepEqual(await model(), voiceRemoved);
  await history();
  assert.deepEqual(await model(), original);
  await tracks(8, 2, 2);
  await history('y');
  assert.deepEqual(await model(), voiceRemoved);
  await history();
  assert.deepEqual(await model(), original);

  // The bottom-left corner of the upper-right harmony is part of the
  // main singer's circle. A transparent corner is not a harmony hit.
  await page.mouse.click(...await point('harmonies', 2, 0.07, 0.93));
  assert.equal(await page.getAttribute('#selection', 'data-layer'), 'avatars');
  await click('#head2 .batchCheck');
  await click('#head3 .batchCheck');
  assert.equal(await page.locator('.batchCheck:checked').count(), 2);
  await pick('avatars', 2);
  assert.equal(await page.locator('.batchCheck:checked').count(), 0);
  await key('Backspace');
  await tracks(7, 1, 2);
  assert.match(await page.innerText('#toast'), /已删除歌手「阿青」/);
  assert.equal(await page.isVisible('#selection'), false);
  await page.mouse.move(1, 1);
  await shot('portrait-delete');
  const after = await model();
  assert.deepEqual(after.people.map((u) => u.name), ['小雨', '星野', '岚岚', '木子', '北辰', '阿唱', '南风']);
  assert.deepEqual(after.rows, original.rows.filter((_, i) => i !== 2));
  assert.deepEqual(after.extraLyrics, original.extraLyrics);
  // Compare expanded artwork too, since portable references depend on slot.
  assert(await page.evaluate(() => {
    const before = Model.copy(past.at(-1).project);
    before.people.splice(2, 1);
    before.rows.splice(2, 1);
    return JSON.stringify(before) === JSON.stringify(p);
  }));
  await key('Delete');
  assert.deepEqual(await model(), after);
  await history();
  assert.deepEqual(await model(), original);
  await tracks(8, 2, 2);
  await key('Delete');
  assert.deepEqual(await model(), original);
  await history('y');
  assert.deepEqual(await model(), after);
  await history();
  console.log('Whole singer or only harmony, circular overlap, batch exit, reindexing, both lyric tracks and history passed.');

  for (const [locked, layer] of [[2, 'avatars'], [harmony, 'avatars'], [harmony, 'harmonies']]) {
    const selector = '#head' + locked + ' .trackLock';
    await click(selector);
    const protectedModel = await model();
    await pick(layer, 2);
    await key('Delete');
    assert.match(await page.innerText('#toast'), /轨道已锁定/);
    assert.deepEqual(await model(), protectedModel);
    await click(selector);
    assert.deepEqual(await model(), original);
  }
  await pick('avatars', 2);
  await page.click('#name');
  await page.keyboard.press('Control+a');
  await key('Backspace');
  assert.equal(await page.inputValue('#name'), '');
  await tracks(8, 2, 2);
  await history();
  assert.deepEqual(await model(), original);
  await pick('harmonies', 2);
  await page.click('#harmonyName');
  await page.keyboard.press('Control+a');
  await key('Delete');
  assert.equal(await page.inputValue('#harmonyName'), '');
  await tracks(8, 2, 2);
  await history();
  assert.deepEqual(await model(), original);
  await pick('names', 2);
  await key('Delete');
  assert.deepEqual(await model(), original);
  await pick('avatars', 2);
  await page.click('#stage', { position: { x: 3, y: 3 } });
  await key('Delete');
  assert.deepEqual(await model(), original);
  console.log('Locked main or harmony, text inputs, name labels and empty canvas are safe.');

  await pick('harmonies', 2);
  await click('#lane' + harmony + ' .clip:first-child');
  await key('Backspace');
  await tracks(8, 2, 2);
  const trimmed = structuredClone(original);
  trimmed.people[2].harmony.clips.shift();
  assert.deepEqual(await model(), trimmed);
  await history();
  await pick('avatars', 2);
  await page.click('#lane2 .clip:first-child', { button: 'right' });
  await key('Delete');
  await tracks(8, 2, 2);
  const trimmedMain = structuredClone(original);
  trimmedMain.rows[2].shift();
  assert.deepEqual(await model(), trimmedMain);
  await history();
  await pick('avatars', 2);
  await key('Alt+ArrowDown');
  await key('Delete');
  assert.deepEqual(await model(), trimmed);
  await history();
  assert.deepEqual(await model(), original);
  await click('#lane2 .clip:first-child');
  await page.fill('#a', '61');
  await pick('avatars', 1);
  await key('Delete');
  await history();
  const retimed = structuredClone(original);
  retimed.rows[2][0].a = 61;
  assert.deepEqual(await model(), retimed);
  await history();
  assert.deepEqual(await model(), original);
  console.log('Left/right clicks on clips and keyboard track navigation still delete only time intervals.');

  const [x, y] = await point('harmonies', 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 18, y + 12, { steps: 5 });
  await page.mouse.up();
  await idle();
  const moved = await model();
  assert.notEqual(moved.people[2].harmony.dx, original.people[2].harmony.dx);
  await key('Backspace');
  assert.deepEqual(await model(), voiceRemoved);
  await history();
  assert.deepEqual(await model(), moved);
  await history();
  assert.deepEqual(await model(), original);

  const dest = path.join(dir, '画面删除.escproj');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
  }, dest);
  await pick('avatars', 2);
  await key('Delete');
  await key('Control+Shift+s');
  assert.deepEqual((await readProject(dest)).project, after);
  await pick('avatars', 4);
  await key('Control+o');
  await key('Delete');
  await tracks(7, 1, 2);
  assert.deepEqual(await model(), after);
  console.log('Delete after dragging, separate undo steps, save/reopen and stale selection protection passed.');

  await click('#keySettings');
  await page.fill('#keysDlg input[type=search]', '头像');
  await page.locator('[data-command=drop] .keysBind').first().click();
  await key('d');
  await click('.keysApply');
  await pick('harmonies', 4);
  await key('Delete');
  assert.deepEqual(await model(), after);
  await key('d');
  await tracks(7, 0, 2);
  await page.evaluate(() => ProjectFiles.run());
  assert(await page.isVisible('#toast'));
  assert.equal(await page.innerText('#toast'), '已自动保存');
  assert.equal((await readProject(dest)).project.people[4].harmony, null);
  await history();
  await page.evaluate(() => ProjectFiles.run());
  assert.deepEqual((await readProject(dest)).project, after);
  assert.equal(await page.innerText('#toast'), '已自动保存');
  console.log('Custom shortcut, autosave after deletion and autosave after undo passed.');
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
