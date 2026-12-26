'use strict';
const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const assert = require('node:assert/strict');
const { createUpdates } = require('../src/updater.cjs');
function stub() {
  const api = new EventEmitter();
  const logs = [];
  let editable = false;
  const tok = {
    cancelled: false,
    cancel() {
      this.cancelled = true;
    },
  };
  const info = {
    version: '1.3.0',
    files: [{ url: 'Each-Sings-Challenges-Setup-1.3.0-x64.exe', sha512: 'b'.repeat(86) + '==' }],
    releaseNotes: '<p>修正歌词对齐</p>',
  };
  api.checkForUpdates = async () => ({ isUpdateAvailable: true, updateInfo: info, cancellationToken: tok });
  api.downloadUpdate = async (t) => {
    assert.equal(t, tok);
    logs.push('download');
    api.emit('download-progress', { percent: 51 });
    return ['installer'];
  };
  api.verifyInstaller = async (file, manifest) => {
    assert.equal(file, 'installer');
    assert.equal(manifest, info);
  };
  api.quitAndInstall = (...args) => logs.push(args);
  const ctrl = createUpdates(api, { canRestart: () => !editable, sendProgress: (r) => logs.push(r.percent) });
  return { ctrl, logs, api, info, tok, block: (v) => (editable = v) };
}
test('startup check never downloads without consent and never installs on ordinary exit', async () => {
  const { ctrl, logs, api } = stub();
  assert.equal(api.autoDownload, false);
  assert.equal(api.autoInstallOnAppQuit, false);
  assert.equal(api.allowDowngrade, false);
  assert.equal(api.allowPrerelease, false);
  assert.equal(api.disableWebInstaller, true);
  assert.equal(api.disableDifferentialDownload, false);
  await assert.rejects(ctrl.download());
  assert.deepEqual(await ctrl.check(), { status: 'available', version: '1.3.0', notes: '修正歌词对齐' });
  assert.throws(() => ctrl.install());
  assert.deepEqual(logs, []);
});
test('update publishes progress and installs silently with restart only after edits are saved', async () => {
  const { ctrl, logs, block } = stub();
  await ctrl.check();
  assert.equal(await ctrl.download(), true);
  assert.deepEqual(logs, ['download', 51]);
  block(true);
  assert.throws(() => ctrl.install());
  block(false);
  await ctrl.install();
  assert.deepEqual(logs, ['download', 51, [true, true]]);
  assert.throws(() => ctrl.install());
});
test('a changed installer is rejected before restarting, and a fresh check is required', async () => {
  const { api, ctrl, logs } = stub();
  api.verifyInstaller = async () => {
    throw Error('installer changed');
  };
  await ctrl.check();
  await ctrl.download();
  await assert.rejects(ctrl.install(), /完整性校验/);
  assert.throws(() => ctrl.install());
  await assert.rejects(ctrl.download());
  assert.deepEqual(logs, ['download', 51]);
});
test('no release, invalid metadata, or offline GitHub never triggers installation', async () => {
  const { api, ctrl, info, logs } = stub();
  info.files[0].sha512 = '';
  assert.equal((await ctrl.check()).status, 'unavailable');
  api.checkForUpdates = async () => ({ isUpdateAvailable: false });
  assert.equal((await ctrl.check()).status, 'current');
  api.checkForUpdates = async () => {
    throw Error('offline');
  };
  assert.equal((await ctrl.check()).status, 'unavailable');
  await assert.rejects(ctrl.download());
  assert.deepEqual(logs, []);
});
test('cancel or failed verification cannot restart the application', async () => {
  const { api, ctrl, logs } = stub();
  api.downloadUpdate = async () => {
    throw Error('checksum mismatch');
  };
  await ctrl.check();
  await assert.rejects(ctrl.download());
  assert.throws(() => ctrl.install());
  api.downloadUpdate = async () => {
    ctrl.cancel();
    throw Error('cancelled');
  };
  await ctrl.check();
  assert.equal(await ctrl.download(), false);
  assert.throws(() => ctrl.install());
  assert.deepEqual(logs, []);
});
