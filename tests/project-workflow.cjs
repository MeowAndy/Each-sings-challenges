'use strict';

// Use the actual launch arguments, IPC, native file format and image/audio
// decoders. Only native picker choices and the online version check are stubbed.
const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const { execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readProject, writeProject } = require('../src/project.cjs');
const root = path.resolve(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esc-project-'));
const file = (name) => path.join(dir, name);
const first = file('山间合唱 第一版.escproj'), second = file('嘉宾 合唱 [第二版].escproj');
const copy = file('副本.escproj'), broken = file('残缺文件.escproj');
const template = file('排版模板.esctpl'), song = file('伴奏 测试.wav');
const exe = process.env.ESC_EXE ? path.resolve(process.env.ESC_EXE) : require('electron');
const args = [
  '--user-data-dir=' + file('profile'), '--mute-audio', '--no-proxy-server',
  '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
  ...(process.env.ESC_EXE ? [] : [root]),
];
const sendFile = (source) => promisify(execFile)(exe, [...args, source], {
  windowsHide: true, cwd: root, timeout: 30000,
});

async function runWindow(source, test) {
  const app = await _electron.launch({
    executablePath: exe, cwd: root, args: source ? [...args, source] : args, timeout: 90000,
  });
  const errors = [];
  const page = await app.firstWindow();
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(20000);
  try {
    await app.evaluate(({ dialog, ipcMain, BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1);
      ipcMain.removeHandler('checkUpdates');
      ipcMain.handle('checkUpdates', () => ({ status: 'development' }));
      const state = globalThis.pickers = { save: null, open: null, saves: [], opens: [] };
      dialog.showSaveDialog = async (_, opts) => {
        state.saves.push(opts.defaultPath);
        return { canceled: !state.save, filePath: state.save };
      };
      dialog.showOpenDialog = async (_, opts) => {
        state.opens.push(opts.title);
        return { canceled: !state.open, filePaths: [state.open] };
      };
    });
    await page.setViewportSize({ width: 1440, height: 860 });
    const pick = (open = null, save = null) => app.evaluate((_, files) => {
      Object.assign(globalThis.pickers, files);
    }, { open, save });
    const choices = () => app.evaluate(() => globalThis.pickers);
    const click = (id) => page.click('#' + id);
    const keys = (key) => page.keyboard.press(key);
    const idle = async () => {
      await page.waitForFunction(() => typeof ready !== 'undefined' && ready && !$('timeline').inert && !working);
      assert(!(await page.isVisible('#error')), await page.innerText('#message'));
      assert.deepEqual(errors, []);
    };
    const opened = async (dest) => {
      await page.waitForFunction((expected) => typeof ready !== 'undefined' && ready && !$('timeline').inert && !working &&
        !$('projectStart').open && ProjectFiles.path() === expected, dest);
      await idle();
      assert((await page.title()).startsWith(path.basename(dest) + ' - '));
    };
    const shot = async (name) => {
      if (!process.env.ESC_UI_PROOF) return;
      const folder = path.resolve(process.env.ESC_UI_PROOF);
      fs.mkdirSync(folder, { recursive: true });
      await page.mouse.move(1, 1);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      });
      await page.screenshot({ path: path.join(folder, name + '.png') });
    };
    await test({ app, page, pick, choices, click, keys, idle, opened, shot });
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error('Project workflow', source, dir, errors);
    console.error(await page.evaluate(() => [
      document.querySelector('#message')?.textContent,
      [...document.querySelectorAll('dialog[open]')].map((e) => e.id),
      document.querySelector('#save')?.title, document.querySelector('#project')?.value,
    ]).catch(() => 'Page unavailable'));
    throw error;
  } finally {
    if (!page.isClosed()) await page.evaluate(() => desktop.dirty(false)).catch(() => {});
    await app.close();
  }
}

async function edit({ page, app, pick, choices, click, keys, idle, opened, shot }) {
  await page.waitForSelector('#projectStart[open]');
  await idle();
  if (!process.env.ESC_REAL_AUTOSAVE) {
    await page.clock.install();
    await page.reload();
    await page.waitForSelector('#projectStart[open]');
    await idle();
  }
  assert.match(await page.innerText('#startInterval'), /每 15 分钟/);
  await keys('Escape');
  assert(await page.isVisible('#projectStart'));
  assert(!(await page.isVisible('#cancelStart')));
  await keys('Control+o');
  await idle();
  assert.equal((await choices()).opens.length, 1);
  await page.fill('#startName', '   ');
  assert(await page.isDisabled('#startCreate'));
  await page.fill('#startName', '山间合唱 第一版');
  await shot('project-start');
  await keys('Enter');
  await idle();
  assert.deepEqual((await choices()).saves, [path.basename(first)]);
  assert(await page.isVisible('#projectStart'));
  await click('startSettings');
  assert(await page.isChecked('#autoEnabled'));
  assert.equal(await page.inputValue('#autoMinutes'), '15');
  await shot('auto-settings');
  for (const bad of ['0', '1441', '1.5', '']) {
    await page.fill('#autoMinutes', bad);
    await click('applySettings');
    assert(await page.isVisible('#intervalTip.invalid'));
  }
  await click('defaultInterval');
  await page.hover('#autoMinutes');
  await page.mouse.wheel(0, 120);
  await page.waitForFunction(() => $('autoMinutes').value === '14');
  await keys('Escape');
  assert.match(await page.innerText('#startInterval'), /15/);
  await pick(null, first.slice(0, -8));
  await click('startCreate');
  await opened(first);
  const blank = await readProject(first);
  assert.equal(blank.project.title, '山间合唱 第一版');
  assert.deepEqual(blank.project.people, []);
  assert.deepEqual(blank.project.rows, [[]]);
  assert.equal(await page.evaluate(() => dirty), false);
  assert.equal(await page.inputValue('#project'), blank.project.title);
  await page.waitForFunction(() => $('toast').hidden);
  await shot('blank-start');
  console.log('Start dialog, cancellation, default interval, wheel, input limits, creation and on-disk blank document passed.');

  if (process.env.ESC_REAL_AUTOSAVE) {
    await click('settings');
    await page.fill('#autoMinutes', '1');
    await click('applySettings');
  }
  const started = Date.now();
  await pick(song);
  await click('load');
  await idle();
  assert(await page.evaluate(() => dirty && !!media && p.title === '山间合唱 第一版' && p.duration === 3));
  await keys('Control+z');
  await idle();
  assert(await page.evaluate(() => !media && !p.audioName));
  await keys('Control+y');
  await idle();
  assert.equal(await page.evaluate(() => ProjectFiles.path()), first);
  const images = await page.evaluate(async () => Promise.all(Stage.defaults().avatars.map(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    canvas.getContext('2d').drawImage(image, 0, 0, 256, 256);
    return canvas.toDataURL().split(',')[1];
  })));
  const faces = async (id, names) => {
    const chooser = page.waitForEvent('filechooser');
    await click(id);
    await (await chooser).setFiles(names.map((name, i) => ({
      name, mimeType: 'image/png', buffer: Buffer.from(images[i % images.length], 'base64'),
    })));
    await idle();
  };
  const names = () => page.evaluate(() => p.people.map((person) => person.name));
  const initial = ['小雨', '青山.和声', '头像3', '一二三四五六七八九十', '小夏', '北辰', '星野', '南风'];
  await faces('importFaces', ['小雨.png', '青山.和声.png', '一二三四五六七八九十甲.png', '一二三四五六七八九十.PNG',
    '小夏.png', '北辰.png', '星野.png', '南风.png']);
  assert.deepEqual(await names(), initial);
  assert.deepEqual(await page.locator('#heads > button:not(.words,.harmonyHead,#coverTrackHead) b').allTextContents(), initial);
  assert(await page.evaluate(() => [...document.querySelectorAll('.lane')].every((lane) => lane.offsetHeight === 28)));
  await keys('Control+z');
  await idle();
  assert.deepEqual(await names(), []);
  await keys('Control+y');
  await idle();
  assert.deepEqual(await names(), initial);
  await faces('multi', ['12345678901.png', '小青.png', '晓风.png', '清歌.png']);
  const after = ['头像1', '小青', '晓风', '清歌', ...initial.slice(4)];
  assert.deepEqual(await names(), after);
  await keys('Control+z');
  await idle();
  assert.deepEqual(await names(), initial);
  await keys('Control+y');
  await idle();
  assert.deepEqual(await names(), after);
  await click('head2');
  const old = await page.evaluate(() => p.people[2].art);
  await faces('avatar', ['不改姓名.png']);
  assert.deepEqual(await names(), after);
  assert.notEqual(await page.evaluate(() => p.people[2].art), old);
  await keys('Control+z');
  await idle();
  assert.equal(await page.evaluate(() => p.people[2].art), old);
  assert.deepEqual(await names(), after);
  await page.click('[data-tab=scene]');
  await click('original');
  await idle();
  await page.click('[data-tab=people]');
  await click('head1');
  await page.waitForFunction(() => $('toast').hidden);
  await shot('batch-portraits');
  const grip = await page.locator('[data-size-key="s1"]').boundingBox();
  const x = grip.x + grip.width * 0.8, y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 5);
  await page.mouse.move(x, y);
  assert.equal(await page.innerText('#heightReadout'), '28 px');
  if (process.env.ESC_UI_PROOF)
    await page.screenshot({ path: path.resolve(process.env.ESC_UI_PROOF, 'track-defaults.png') });
  await page.mouse.up();
  console.log('First audio/undo/redo, batch portraits, ten/eleven characters, partial replacement, single replacement and 28px lanes passed.');

  const autoWait = () => page.waitForFunction(() => !dirty && !$('save').classList.contains('saving'),
    null, { timeout: process.env.ESC_REAL_AUTOSAVE ? 85000 : 10000 });
  const autoNotice = () => page.evaluate(() => !$('toast').hidden && $('toast').textContent === '已自动保存');
  if (!process.env.ESC_REAL_AUTOSAVE) {
    await page.clock.fastForward(14 * 60000);
    assert(await page.evaluate(() => dirty));
    assert.equal(await autoNotice(), false);
    assert.deepEqual(await readProject(first), blank);
    await page.clock.fastForward(61000);
  }
  await autoWait();
  if (process.env.ESC_REAL_AUTOSAVE) assert(Date.now() - started >= 59000);
  assert(await autoNotice());
  await shot('autosaved');
  const saved = await readProject(first);
  assert.deepEqual(saved.project.people.map((u) => u.name), after);
  assert.deepEqual(saved.audio, fs.readFileSync(song));
  assert.equal(saved.project.title, blank.project.title);
  assert.equal((await choices()).saves.length, 2);
  assert.match(await page.getAttribute('#save', 'title'), /已自动保存/);
  const written = fs.statSync(first).mtimeMs;
  if (!process.env.ESC_REAL_AUTOSAVE) await page.clock.fastForward(3500);
  await page.waitForFunction(() => $('toast').hidden);
  await page.evaluate(() => ProjectFiles.run());
  assert.equal(await autoNotice(), false);
  if (!process.env.ESC_REAL_AUTOSAVE) await page.clock.fastForward(16 * 60000);
  assert.equal(fs.statSync(first).mtimeMs, written);
  console.log(process.env.ESC_REAL_AUTOSAVE ? 'One real minute' : '15-minute timer with controlled clock',
    'passed: one write, no dialog, embedded audio, project title and all eight portraits.');

  await click('settings');
  assert.match(await page.innerText('#saveStatus'), /已自动保存/);
  await page.uncheck('#autoEnabled');
  assert(await page.isDisabled('#autoMinutes'));
  await click('applySettings');
  await page.fill('#name', '嘉宾');
  await page.locator('#name').blur();
  await page.evaluate(() => ProjectFiles.run());
  assert.equal(fs.statSync(first).mtimeMs, written);
  assert(await page.evaluate(() => dirty));
  assert.equal(await autoNotice(), false);
  await click('settings');
  await click('defaultInterval');
  assert(await page.isChecked('#autoEnabled'));
  await page.fill('#autoMinutes', '1');
  await click('applySettings');

  // A second edit within one undo group must not get marked as saved when
  // completion of the first write arrives. Save it on the next interval.
  await page.evaluate(async () => {
    const type = (s) => { $('name').value = s; $('name').dispatchEvent(new Event('input', { bubbles: true })); };
    type('保存中');
    const write = ProjectFiles.run();
    type('刚输入的名字');
    await write;
  });
  assert(await page.evaluate(() => dirty));
  assert(await autoNotice());
  assert.equal((await readProject(first)).project.people[1].name, '保存中');
  if (!process.env.ESC_REAL_AUTOSAVE) await page.clock.fastForward(3500);
  await page.waitForFunction(() => $('toast').hidden);
  await page.focus('#name');
  if (process.env.ESC_REAL_AUTOSAVE) await page.evaluate(() => ProjectFiles.run());
  else await page.clock.fastForward(61000);
  await autoWait();
  assert(await autoNotice());
  assert(await page.evaluate(() => document.activeElement === $('name')));
  assert.equal((await readProject(first)).project.people[1].name, '刚输入的名字');
  await page.fill('#name', '未保存的编辑');
  await page.locator('#name').blur();
  await keys('Control+n');
  await click('actionOk');
  await page.waitForSelector('#projectStart[open]');
  await pick();
  await click('startCreate');
  await idle();
  assert(await page.isVisible('#projectStart'));
  await click('cancelStart');
  assert(await page.evaluate(() => dirty && !!media && p.people[1].name === '未保存的编辑'));
  assert.equal(await page.evaluate(() => ProjectFiles.path()), first);

  const changed = await readProject(first);
  changed.project.title = '外部保存的版本';
  await writeProject(first, changed);
  await page.evaluate(() => ProjectFiles.run());
  assert(await page.evaluate(() => dirty && $('save').classList.contains('saveProblem')));
  assert.match(await page.innerText('#toast'), /^自动保存失败/);
  assert.match(await page.getAttribute('#save', 'title'), /外部更改或移动/);
  assert.deepEqual(await readProject(first), changed);
  await keys('Control+s');
  await page.waitForSelector('#actionDlg[open]');
  assert.equal(await page.innerText('#actionOk'), '另存为');
  await click('actionCancel');
  await idle();
  assert(await page.evaluate(() => dirty));
  assert.deepEqual(await readProject(first), changed);
  await pick(null, copy);
  await keys('Control+Shift+s');
  await opened(copy);
  assert.match(await page.innerText('#toast'), /^工程已保存/);
  assert.equal((await readProject(copy)).project.people[1].name, '未保存的编辑');
  assert.deepEqual(await readProject(first), changed);
  assert(!(await page.evaluate(() => dirty || $('save').classList.contains('saveProblem'))));
  console.log('Disabled saves, in-flight typing, dirty cancellation, external changes and Save As protection passed.');

  await pick(song);
  await click('load');
  await click('actionExtra');
  await idle();
  assert.equal(await page.evaluate(() => ProjectFiles.path()), copy);
  assert(await page.evaluate(() => !dirty && !!media));
  await pick(song, second);
  await click('load');
  await click('actionExtra');
  await opened(second);
  assert.equal((await readProject(second)).project.title, '嘉宾 合唱 [第二版]');
  assert.equal((await readProject(copy)).project.title, blank.project.title);
  await pick(null, template);
  await click('files');
  await click('template');
  await idle();
  const originalTemplate = fs.readFileSync(template);
  await pick(template, null);
  await keys('Control+o');
  await idle();
  assert.equal(await page.evaluate(() => ProjectFiles.path()), second);
  assert(await page.evaluate(() => !dirty && !!media));
  const fromTemplate = file('用模板建的.escproj');
  await pick(template, fromTemplate);
  await keys('Control+o');
  await opened(fromTemplate);
  assert(await page.evaluate(() => !media && !dirty && !p.audioName));
  await page.fill('#name', '模版新名字');
  await keys('Control+s');
  await idle();
  assert.equal((await readProject(fromTemplate)).project.people[0].name, '模版新名字');
  assert.deepEqual(fs.readFileSync(template), originalTemplate);
  assert.deepEqual((await readProject(second)).audio, fs.readFileSync(song));
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  console.log('Cancel/success for new song and template, preserving original files, passed.');
}

async function switchFile({ app, page, click, opened, choices, idle }) {
  await opened(second);
  assert.equal((await choices()).opens.length, 0);
  assert.equal(await page.inputValue('#project'), '嘉宾 合唱 [第二版]');
  assert(await page.evaluate(() => !!media && count() === 8 && !dirty));
  await click('settings');
  assert.equal(await page.inputValue('#autoMinutes'), '1');
  await page.keyboard.press('Escape');
  await page.fill('#name', '尚未确认');
  await page.locator('#name').blur();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
  await sendFile(second);
  await page.waitForFunction(() => $('toast').textContent.includes('已在当前窗口'));
  assert(await app.evaluate(({ BrowserWindow }) => !BrowserWindow.getAllWindows()[0].isMinimized()));
  assert(await page.evaluate(() => dirty && p.people[0].name === '尚未确认'));

  await sendFile(first);
  await page.waitForSelector('#actionDlg[open]');
  assert.equal(await page.innerText('#actionExtra'), '保存并继续');
  await click('actionCancel');
  await idle();
  assert.equal(await page.evaluate(() => ProjectFiles.path()), second);
  assert(await page.evaluate(() => dirty && p.people[0].name === '尚未确认'));
  await sendFile(first);
  await click('actionExtra');
  await opened(first);
  assert.equal((await readProject(second)).project.people[0].name, '尚未确认');
  assert.equal(await page.inputValue('#project'), '外部保存的版本');
  await page.fill('#name', '放弃的编辑');
  await page.locator('#name').blur();
  await sendFile(broken);
  await click('actionOk');
  await page.waitForSelector('#error[open]');
  await page.click('#error [data-close]');
  await idle();
  assert.equal(await page.evaluate(() => ProjectFiles.path()), first);
  assert(await page.evaluate(() => dirty && p.people[0].name === '放弃的编辑'));
  await sendFile(second);
  await click('actionOk');
  await opened(second);
  assert.equal((await readProject(first)).project.people[0].name, '头像1');
  assert.equal(await page.inputValue('#name'), '尚未确认');
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
  assert.equal((await choices()).opens.length, 0);
  console.log('Cold launch, same file, minimize/restore, second launch with spaces, cancel, save, discard and failed open passed.');
}

async function recover({ page, click, pick, opened, idle }) {
  await page.waitForSelector('#error[open]');
  assert.match(await page.innerText('#message'), /文件损坏/);
  await page.click('#error [data-close]');
  await page.waitForSelector('#projectStart[open]');
  await idle();
  await pick(first);
  await click('startOpen');
  await opened(first);
  assert.equal(await page.inputValue('#project'), '外部保存的版本');
  console.log('Invalid launch file returned to the start dialog. Opening an existing project succeeded.');
}

(async () => {
  console.log('Project workflow fixtures:', dir);
  fs.writeFileSync(broken, 'broken');
  execFileSync(process.env.FFMPEG_PATH || path.resolve('vendor/ffmpeg.exe'), [
    '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '3', song,
  ], { windowsHide: true });
  await runWindow(null, edit);
  await runWindow(second, switchFile);
  await runWindow(broken, recover);
  assert(!fs.readdirSync(dir).some((name) => name.endsWith('.tmp')));
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
