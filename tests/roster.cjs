'use strict';
const { fileAction, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core'),
  path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const d = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'esc-roster-'));
console.log('Roster check', d);
(async () => {
  const app = await _electron.launch({
    executablePath: process.env.ESC_EXE || require('electron'),
    args: ['--user-data-dir=' + path.join(d, 'user'), ...(process.env.ESC_EXE ? [] : [process.cwd()])],
  });
  const pg = await app.firstWindow(),
    errors = [];
  await handleQuestions(pg);
  pg.on('pageerror', (e) => {
    errors.push(e);
    console.error(e);
  });
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir + '/组合.escproj'] });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: dir + '/组合.escproj' });
  }, d);
  pg.setDefaultTimeout(4500);
  const ev = (s) => pg.evaluate(s),
    click = (id) => pg.click('#' + id),
    shot = (name) => pg.screenshot({ path: path.join(d, name + '.png') });
  try {
    await pg.waitForFunction(() => document.querySelector('#time').textContent.includes('01:12'));
    async function setCount(n) {
      await click('countOpen');
      await pg.fill('#count', String(n));
      await click('applyCount');
      await pg.waitForFunction((x) => p.people.length === x, n);
      assert.equal(await pg.locator('#members button').count(), n);
      assert.equal(await pg.locator('.lane').count(), n + 1);
      assert(await ev('p.rows.length===p.people.length+1 && p.rows.at(-1)[7].text==="第二句示例"'));
      assert(
        await ev(
          "document.querySelector('.lyr').getBoundingClientRect().top - document.querySelector('#wave').getBoundingClientRect().bottom < 2"
        )
      );
      console.log('people', n);
    }
    for (const n of [10, 12, 20]) await setCount(n);
    await pg.waitForTimeout(300);
    await shot('twenty');
    await click('head19');
    await pg.fill('#name', '歌手末位');
    await pg.fill('#a', '44.5');
    await pg.fill('#b', '73.5');
    await click('addInterval');
    await pg.waitForFunction(() => p.rows[19]?.[0]?.a === 44.5);
    await pg.waitForTimeout(120);
    assert(
      await ev("Math.abs($('head19').getBoundingClientRect().y - $('lane19').getBoundingClientRect().y)<2")
    );
    const last = await ev('JSON.stringify(p.people[19])');
    await click('head2');
    await click('removeMember');
    await pg.waitForFunction(() => p.people.length === 19);
    assert.equal(await ev('JSON.stringify(p.people[18])'), last);
    assert(await ev("p.rows[18][0].b===73.5 && p.people[2].name==='岚岚'"));
    await pg.keyboard.press('Control+z');
    await pg.waitForFunction(() => p.people.length === 20 && p.people[2].name === '阿青');
    await fileAction(pg, 'saveAs');
    await pg.waitForFunction(() => !working);
    await fileAction(pg, 'new');
    await pg.waitForFunction(() => p.people.length === 8);
    await fileAction(pg, 'open');
    await pg.waitForFunction(() => p.people.length === 20);
    assert(await ev("p.rows[19][0].b===73.5 && p.people[19].name==='歌手末位'"));
    for (const n of [32, 100, 3, 1, 0]) await setCount(n);
    await click('addMember');
    await pg.waitForFunction(() => p.people.length === 1);
    await click('removeMember');
    await pg.waitForFunction(() => p.people.length === 0);
    await click('undo');
    await pg.waitForFunction(() => p.people.length === 1);
    assert.deepEqual(errors, []);
    console.log('Deletion, undo, saved roster and zero-person project OK');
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
