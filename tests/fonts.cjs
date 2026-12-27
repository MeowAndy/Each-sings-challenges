'use strict';
// Online integration test for the public font repository. It uses a private
// Electron profile and checks that the same project opens entirely offline.
const { fileAction, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { parseIndex } = require('../src/font-store.cjs');
const root = path.resolve(__dirname, '..');
const remote = [...parseIndex(fs.readFileSync(path.join(root, 'src/font-index.json.gz'))).values()].find(
  (f) => f.name === '得意黑'
);
const dir = fs.mkdtempSync(path.join(root, 'tmp', 'fontcheck-'));
const project = path.join(dir, '字体测试.escproj');
const local = path.join(root, 'src', 'fonts', 'zcoolkuaile', 'ZCOOLKuaiLe-Regular.ttf');
const exe = process.env.ESC_EXE;
const profile = path.join(dir, 'profile');
const args = ['--user-data-dir=' + profile, '--no-proxy-server'];
async function open(offline) {
  const app = await _electron.launch({
    cwd: root,
    executablePath: exe ? path.resolve(exe) : require('electron'),
    args: [...args, ...(offline ? ['--host-resolver-rules=MAP * ~NOTFOUND'] : []), ...(exe ? [] : [root])],
  });
  let page;
  try {
    const errors = [];
    await app.evaluate(
      ({ dialog, session }, [data, file]) => {
        let first = true;
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [first ? ((first = false), data) : file],
        });
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
        const s = session.fromPartition('esc-font-files', { cache: false });
        globalThis.fontRequests = [];
        s.webRequest.onCompleted((d) => fontRequests.push([new URL(d.url).hostname, d.statusCode]));
        s.webRequest.onErrorOccurred((d) => fontRequests.push([new URL(d.url).hostname, d.error]));
      },
      [offline ? project : local, project]
    );
    page = await app.firstWindow();
    page.on('pageerror', (e) => errors.push(e.message));
    await handleQuestions(page, false);
    page.setDefaultTimeout(14500);
    await page.waitForFunction(() => document.getElementById('time').textContent.includes('01:12'));
    const click = (id) => page.click('#' + id);
    if (!offline) {
      await click('head8');
      await click('lyricLibrary');
      await page.click('#fontTabs [data-scope=cloud]');
      await page.waitForSelector('#fontCloudCards img');
      await page.waitForFunction(() => !$('fontRefresh').disabled, null, { timeout: 30000 });
      const status = await page.innerText('#fontConnection');
      console.log(status, await page.locator('#fontCloudCards img').count());
      await page.screenshot({ path: path.join(dir, 'catalog.png') });
      assert(!fs.existsSync(path.join(profile, 'FontLibrary', 'TTF', '云端')));
      await page.fill('#fontSearch', remote.name);
      await page.click('#fontCloudCards .fontPick:visible');
      await page.waitForFunction(() => !$('fontDlg').open || $('fontStatus').dataset.error === 'true', null, {
        timeout: 240000,
      });
      assert.equal(await page.isVisible('#fontDlg'), false, await page.textContent('#fontStatus'));
      assert.equal(await page.evaluate(() => p.lyric.font), remote.family);
      assert.equal(await page.inputValue('#textStyles-font'), remote.family);
      await page.keyboard.press('Control+z');
      await page.waitForFunction(() => p.lyric.font === '楷体');
      await page.keyboard.press('Control+y');
      await page.waitForFunction((f) => p.lyric.font === f, remote.family);
      const dest = path.join(profile, 'FontLibrary', 'TTF', '云端');
      const saved = fs.readdirSync(dest).filter((p) => p.endsWith('.ttf'));
      assert.equal(saved.length, 1);
      assert.equal(
        createHash('sha256')
          .update(fs.readFileSync(path.join(dest, saved[0])))
          .digest('hex'),
        remote.sha256
      );
      assert.equal(fs.readdirSync(dest).filter((p) => p.endsWith('_OFL.txt')).length, 1);
      await click('head2');
      await page.locator('#nameLibrary').evaluate((button) => {
        for (let n = button; n; n = n.parentElement) if (n.tagName === 'DETAILS') n.open = true;
      });
      await click('nameLibrary');
      await click('fontImport');
      await page.locator('.fontTile[data-family^=ESCLocal] .fontPick').click();
      await page.waitForFunction(() => !$('fontDlg').open);
      assert.match(await page.evaluate(() => p.people[2].nameFont), /^ESCLocal/);
      await fileAction(page, 'saveAs');
      await page.waitForFunction(() => !working && !dirty);
      assert(fs.existsSync(project));
      if (process.env.ESC_REQUIRE_CATALOG) assert.match(status, /已同步/);
    } else {
      await fileAction(page, 'open');
      await page.waitForFunction((id) => !working && p.lyric.font === id, remote.family);
      assert.deepEqual(await page.evaluate(() => FontLibrary.missing(p)), []);
      assert.equal(
        await page.evaluate(
          () =>
            [...document.fonts].filter(
              (f) => f.family.startsWith('ESCCloud') || f.family.startsWith('ESCLocal')
            ).length
        ),
        2
      );
      assert.equal((await app.evaluate(() => globalThis.fontRequests)).length, 0);
      console.log('Reopened project with both downloaded and imported TTF without network.');
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    if (page) await page.screenshot({ path: path.join(dir, 'error.png') }).catch(() => {});
    throw e;
  } finally {
    console.log('Font requests', await app.evaluate(() => globalThis.fontRequests).catch(() => []));
    await app.close();
  }
}
console.log(dir);
open(false)
  .then(() => open(true))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
