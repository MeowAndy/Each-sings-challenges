'use strict';

// Exercise the actual editor with a private profile. All project saves and
// updater calls stop at the main-process test doubles, including packaged runs.
const { _electron } = require('playwright-core');
const { waitForEditor } = require('./ui-helpers.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function run() {
  const root = path.resolve(__dirname, '..');
  const base = path.join(root, 'tmp', 'update-dialog');
  fs.mkdirSync(base, { recursive: true });
  const profile = fs.mkdtempSync(path.join(base, 'profile-'));
  const exe = process.env.ESC_EXE;
  const app = await _electron.launch({
    cwd: root,
    executablePath: exe ? path.resolve(exe) : require('electron'),
    args: [
      '--user-data-dir=' + profile,
      '--disable-background-networking',
      '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND',
      ...(exe ? [] : [root]),
    ],
  });
  try {
    const offered = await app.evaluate(async ({ app, ipcMain, dialog, session }) => {
      await app.whenReady();
      // Simulate the next stable build, including when exercising a local preview.
      const current = app.getVersion();
      const [major, minor, patch] = current.split('-')[0].split('.').map(Number);
      const version = [major, minor, current.includes('-') ? patch : patch + 1].join('.');
      const state = (globalThis.updateTest = { actions: [], unexpected: [], mode: 'success' });
      for (const s of [
        session.defaultSession,
        session.fromPartition('esc-release-files', { cache: false }),
      ]) {
        s.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, callback) => {
          state.unexpected.push('network');
          callback({ cancel: true });
        });
      }
      const mock = (name, fn) => {
        ipcMain.removeHandler(name);
        ipcMain.handle(name, (_, ...args) => fn(...args));
      };
      mock('checkUpdates', () => ({
        status: 'available',
        version,
        notes: '这是模拟更新，用于展示工程有未保存修改时的选项。',
        route: '本地测试',
      }));
      mock('dirty', (flag) => state.actions.push(['dirty', flag]));
      mock('save', ({ project }) => {
        state.actions.push(['save', project.people.some((p) => p.name === '未保存的歌手')]);
        return state.mode === 'cancel-save' ? null : '模拟工程.escproj';
      });
      mock('downloadUpdate', (discard = false) => {
        state.actions.push(['download', discard]);
        if (state.mode === 'download-error') throw Error('模拟下载失败');
        if (state.mode === 'hold') return new Promise((resolve) => (state.complete = resolve));
        return true;
      });
      mock('cancelUpdate', () => {
        state.actions.push(['cancel']);
        state.complete(false);
      });
      mock('installUpdate', (discard = false) => {
        state.actions.push(['install', discard]);
        if (state.mode === 'install-error') throw Error('模拟安装失败');
      });
      dialog.showMessageBoxSync = () => {
        state.unexpected.push('message');
        return 1;
      };
      dialog.showMessageBox = async () => ({ response: dialog.showMessageBoxSync() });
      dialog.showSaveDialog = async () => {
        state.unexpected.push('file');
        return { canceled: true };
      };
      return version;
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => {
      errors.push(d.message());
      return d.dismiss();
    });
    const click = (id) => page.click('#' + id);
    const mode = (value) => app.evaluate((_, v) => (globalThis.updateTest.mode = v), value);
    const actions = async (...expected) => {
      assert.deepEqual(await app.evaluate(() => globalThis.updateTest.actions.splice(0)), expected);
      assert.deepEqual(await app.evaluate(() => globalThis.updateTest.unexpected), []);
      assert.deepEqual(errors, []);
    };
    const offer = async (edited, manual = true) => {
      if (manual) await click('checkTop');
      await page.waitForSelector('#updateDlg[open]');
      assert.equal(await page.innerText('#updateTitle'), '发现新版本 v' + offered);
      assert.equal(await page.isVisible('#discardNotice'), edited);
      if (edited) assert.match(await page.innerText('#discardNotice'), /丢失未保存/);
      assert.deepEqual(
        await page.locator('#updateDlg button:visible').allInnerTexts(),
        edited ? ['稍后提醒', '不保存并更新', '保存并更新'] : ['稍后提醒', '立即更新']
      );
    };
    const edit = async () => {
      await waitForEditor(page);
      await click('addMember');
      await page.waitForFunction(() => !working && count() === 1);
      await page.fill('#name', '未保存的歌手');
      await page.locator('#name').blur();
      await actions(['dirty', true]);
    };
    const unchanged = async () => {
      await page.waitForFunction(() => !working && !updating);
      assert(await page.evaluate(() => dirty && p.people[person].name === '未保存的歌手'));
      assert.equal(await page.inputValue('#name'), '未保存的歌手');
      assert.equal(await page.innerText('#dirty'), '•');
    };
    const installed = () =>
      page.waitForFunction(() => !working && !updating && document.getElementById('updateBar').value === 100);

    await offer(false, false);
    await click('acceptUpdate');
    await installed();
    await actions(['download', false], ['install', false]);
    await page.reload();
    await edit();
    await offer(true);
    if (process.env.ESC_UPDATE_SHOT) {
      await page.locator('#updateDlg').screenshot({ path: path.resolve(process.env.ESC_UPDATE_SHOT) });
    }
    await click('later');
    await page.waitForSelector('#updateDlg', { state: 'hidden' });
    await unchanged();
    await actions();

    await mode('hold');
    await offer(true);
    await click('discardUpdate');
    await page.waitForSelector('#updateBar:visible');
    assert.equal(await page.innerText('#later'), '取消下载');
    assert.equal(await page.isVisible('#discardNotice'), false);
    assert.equal(await page.locator('#updateDlg button:visible').count(), 1);
    await click('later');
    await page.waitForSelector('#updateDlg', { state: 'hidden' });
    await unchanged();
    await actions(['download', true], ['cancel']);
    for (const failure of ['download-error', 'install-error']) {
      await mode(failure);
      await offer(true);
      await click('discardUpdate');
      await page.waitForSelector('#error[open]');
      assert.match(
        await page.innerText('#message'),
        failure === 'download-error' ? /模拟下载失败/ : /模拟安装失败/
      );
      await page.click('#error [data-close]');
      await unchanged();
      await actions(['download', true], ...(failure === 'install-error' ? [['install', true]] : []));
    }
    await mode('success');
    await offer(true);
    await click('discardUpdate');
    await installed();
    await actions(['download', true], ['install', true]);
    await page.reload();
    await edit();
    await mode('cancel-save');
    await offer(true);
    await click('acceptUpdate');
    await unchanged();
    assert(await page.isVisible('#updateDlg'));
    await actions(['save', true]);
    await mode('success');
    await click('acceptUpdate');
    await installed();
    assert.equal(await page.innerText('#dirty'), '');
    await actions(['save', true], ['dirty', false], ['download', false], ['install', false]);
    console.log(
      'Update choices, dirty state, cancellation, failures and save retry passed. No real update ran.'
    );
  } finally {
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
