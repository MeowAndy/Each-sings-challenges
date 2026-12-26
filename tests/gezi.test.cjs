'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { registerGezi } = require('../src/gezi.cjs');

const link = 'https://pan.quark.cn/s/abcDEF123456';

function harness() {
  const log = [],
    picks = [],
    responses = [];
  let invoke;
  registerGezi({
    window: () => 'main',
    handle(name, fn) {
      assert.equal(name, 'gezi');
      invoke = fn;
    },
    clipboard: {
      writeText(text) {
        log.push(['copy', text]);
      },
    },
    shell: {
      async openExternal(url) {
        log.push(['site', url]);
      },
      async openPath(...args) {
        log.push(['open', ...args]);
        return '';
      },
    },
    dialog: {
      async showOpenDialog(parent) {
        assert.equal(parent, 'main');
        const pick = picks.shift();
        return pick ? { filePaths: [pick] } : { canceled: true };
      },
      async showMessageBox(parent, options) {
        assert.equal(parent, 'main');
        assert.equal(options.defaultId, options.cancelId);
        log.push(['confirm', options.detail.split('\n')[0]]);
        return { response: responses.shift() };
      },
    },
  });
  return { log, picks, responses, invoke };
}

test('font sources use only fixed HTTPS links', async () => {
  const { invoke, log } = harness();
  for (const site of ['100font', 'zfont', 'ifonts', 'gezi']) await invoke('site', site);
  await assert.rejects(invoke('site', 'https://www.100font.com/'));
  await assert.rejects(invoke('site', 'constructor'));
  await assert.rejects(invoke('unknown', link));
  assert.deepEqual(log, [
    ['site', 'https://www.100font.com/'],
    ['site', 'https://www.zfont.cn/'],
    ['site', 'https://ifonts.com/'],
    ['site', 'https://github.com/huaotem-bot/GeZi-downloader/releases/latest'],
  ]);
});

test('the handoff only writes standalone Quark URLs and never reads the clipboard', async () => {
  const { invoke, log } = harness();
  for (const text of [
    null,
    {},
    'not a URL',
    'http://pan.quark.cn/s/abcdef',
    'https://pan.quark.cn.example.org/s/abcdef',
    link + '/extra',
    link + '?url=elsewhere',
    link + '\nextra',
  ]) {
    await assert.rejects(invoke('copy', text));
    await assert.rejects(invoke('launch', text));
  }
  await invoke('copy', '  ' + link + '  ');
  await invoke('copy', link + '?pwd=1234');
  assert.deepEqual(log, [
    ['copy', link],
    ['copy', link + '?pwd=1234'],
  ]);
});

test('opening GeZi requires a native picker and approval each time with no URL arguments', async (t) => {
  const { invoke, log, picks, responses } = harness();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'esc-gezi-'));
  const file = path.join(dir, 'GeZi-download.exe');
  await fs.writeFile(file, 'mock only');
  t.after(async () => {
    await fs.unlink(file);
    await fs.rmdir(dir);
  });
  const canonical = await fs.realpath(file);
  await assert.rejects(invoke('launch', file));
  assert.equal(await invoke('launch', link), false);
  picks.push(path.join(dir, 'other.exe'));
  await assert.rejects(invoke('launch', link));
  assert.deepEqual(log, []);
  picks.push(file, file);
  responses.push(0, 1, 0);
  assert.equal(await invoke('launch', link), false);
  assert.equal(await invoke('launch', link), true);
  assert.equal(await invoke('launch', link), false);
  assert.deepEqual(log, [
    ['confirm', canonical],
    ['confirm', canonical],
    ['open', canonical],
    ['copy', link],
    ['confirm', canonical],
  ]);
});
