'use strict';

const { _electron } = require('playwright-core');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { waitForEditor, loadExample } = require('./ui-helpers.cjs');
const root = path.resolve(__dirname, '..');

// Isolated development or packaged window, offline by default. Only the
// optional catalog round-trip needs access to the two GitHub data hosts.
async function runEditor(scenario, { example = false, liveArt = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esc-editor-'));
  const exe = process.env.ESC_EXE;
  const app = await _electron.launch({
    cwd: root,
    executablePath: exe || require('electron'),
    args: [
      '--user-data-dir=' + path.join(dir, 'profile'),
      '--no-proxy-server',
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND' +
        (liveArt ? ',EXCLUDE api.github.com,EXCLUDE raw.githubusercontent.com' : ''),
      '--mute-audio',
      ...(exe ? [] : [root]),
    ],
    timeout: 45000,
  });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (d) => {
    errors.push('Unexpected browser dialog ' + d.message());
    return d.dismiss();
  });
  try {
    await app.evaluate(({ BrowserWindow, dialog, ipcMain }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.webContents.setZoomFactor(1);
      ipcMain.removeHandler('checkUpdates');
      ipcMain.handle('checkUpdates', () => ({ status: 'development' }));
      globalThis.unexpectedDialogs = [];
      dialog.showMessageBoxSync = (_, options) => {
        globalThis.unexpectedDialogs.push(options.message);
        return 0;
      };
      dialog.showMessageBox = async (...args) => ({ response: dialog.showMessageBoxSync(...args) });
      dialog.showSaveDialog = dialog.showOpenDialog = async () => ({ canceled: true });
    });
    page.setDefaultTimeout(8500);
    await page.setViewportSize({ width: 1440, height: 860 });
    if (example) await loadExample(page);
    else await waitForEditor(page);
    const idle = async () => {
      await page.waitForFunction(() => !working && !drag && !focusItem);
      assert.equal(await page.isVisible('#error'), false, await page.innerText('#message'));
    };
    const history = async (key = 'z') => {
      await page.keyboard.press('Control+' + key);
      await idle();
    };
    const shot = async (name) => {
      if (!process.env.ESC_UI_PROOF) return;
      const out = path.resolve(process.env.ESC_UI_PROOF);
      fs.mkdirSync(out, { recursive: true });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      });
      await page.screenshot({ path: path.join(out, name + '.png') });
    };
    await scenario({ app, page, dir, idle, history, shot, errors });
    assert.deepEqual(errors, []);
    if (!page.isClosed()) assert.deepEqual(await app.evaluate(() => globalThis.unexpectedDialogs), []);
  } finally {
    if (!page.isClosed()) {
      await page.evaluate(async () => {
        await desktop.cancel();
        await desktop.dirty(false);
      }).catch(() => {});
      await app.close();
    }
  }
}

const runExample = (scenario, options) => runEditor(scenario, { ...options, example: true });
module.exports = { runEditor, runExample };
