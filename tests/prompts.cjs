'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { fileAction } = require('./ui-helpers.cjs');
const { runExample } = require('./editor-driver.cjs');

runExample(async ({ app, page, dir, idle, shot }) => {
  const song = path.join(dir, '山湖之间 · 合唱版.wav');
  const save = path.join(dir, '保留原文件.escproj');
  const project = path.join(dir, '保存并退出.escproj');
  fs.writeFileSync(save, '原内容');
  execFileSync(process.env.FFMPEG_PATH || path.resolve('vendor/ffmpeg.exe'), [
    '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '1', song,
  ], { windowsHide: true });
  await app.evaluate(({ dialog }, song) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [song] });
  }, song);
  const chooseSave = (file) => app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: !filePath, filePath });
  }, file);
  const click = (id) => page.click('#' + id);
  const escape = () => page.keyboard.press('Escape');
  const close = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  const prompt = async (title, action) => {
    await page.waitForSelector('#actionDlg[open]');
    assert.match(await page.innerText('#actionTitle'), title);
    assert.equal(await page.innerText('#actionOk'), action);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'actionCancel');
    assert(!(await page.isVisible('#busy')));
    assert(await page.evaluate(() => {
      const dialog = $('actionDlg');
      const bounds = dialog.getBoundingClientRect();
      return dialog.matches(':modal') && bounds.x > 0 && bounds.y > 0 && dialog.scrollWidth <= dialog.clientWidth;
    }));
  };
  const state = () => page.evaluate(() => JSON.stringify(p));
  const orig = await state();
  await click('load');
  await prompt(/导入新歌曲/, '导入歌曲');
  assert.equal(await page.innerText('#actionDetail'), path.basename(song));
  await page.waitForTimeout(400);
  assert(!(await page.isVisible('#busy')));
  await page.mouse.move(1, 1);
  await shot('prompt-import');
  await escape();
  await idle();
  assert.equal(await state(), orig);
  await click('theme');
  await click('load');
  await prompt(/导入新歌曲/, '导入歌曲');
  await page.mouse.move(1, 1);
  await shot('prompt-night');
  await page.keyboard.press('Enter');
  await idle();
  assert.equal(await state(), orig);
  await click('removeMember');
  await prompt(/删除这位歌手/, '删除歌手');
  await click('actionClose');
  assert.equal(await state(), orig);
  await click('countOpen');
  await page.fill('#count', '3');
  await click('applyCount');
  await prompt(/改为 3 人/, '确认移除');
  await escape();
  assert(await page.isVisible('#rosterDlg'));
  assert.equal(await state(), orig);
  await escape();
  await click('theme');
  await click('load');
  await prompt(/导入新歌曲/, '导入歌曲');
  await click('actionOk');
  await page.waitForFunction(() => !working && p.duration === 1);
  assert.equal(await page.evaluate(() => dirty), true);
  assert.equal(await page.locator('.clip').count(), 0);
  console.log('Import prompt, light/dark theme, busy delay, nested roster, Enter, Esc, close and positive action passed.');

  await fileAction(page, 'new');
  await prompt(/放弃未保存/, '放弃并继续');
  await click('actionCancel');
  await idle();
  assert.equal(await page.evaluate(() => p.duration), 1);

  // The selected path has no extension, so the app adds it and must ask
  // before writing to the existing file. Exercise nested desktop IPC.
  await chooseSave(save.slice(0, -8));
  await fileAction(page, 'saveAs');
  await prompt(/覆盖已有文件/, '覆盖文件');
  assert.equal(await page.innerText('#actionDetail'), save);
  await escape();
  await idle();
  assert.equal(fs.readFileSync(save, 'utf8'), '原内容');

  await chooseSave(path.join(dir, '未完成的视频.mp4'));
  assert(await page.evaluate(() => desktop.begin({
    format: 'mp4', quality: 'standard', fps: 30, duration: 1, title: '退出确认',
    width: 960, height: 720, volume: 100,
  })));
  await close();
  await prompt(/停止导出并退出/, '停止并退出');
  assert(!(await page.isVisible('#actionExtra')));
  await escape();
  await page.evaluate(() => desktop.cancel());
  await close();
  await prompt(/未保存的修改/, '不保存并退出');
  assert.equal(await page.innerText('#actionExtra'), '保存并退出');
  await page.mouse.move(1, 1);
  await shot('prompt-exit');
  await escape();
  assert(await page.evaluate(() => dirty));
  await chooseSave(null);
  await close();
  await prompt(/未保存的修改/, '不保存并退出');
  await click('actionExtra');
  await page.waitForFunction(() => !$('actionDlg').open && !working);
  assert(await page.evaluate(() => dirty));
  assert.deepEqual(await app.evaluate(() => globalThis.unexpectedDialogs), []);
  // Saving on exit can itself need an overwrite question. Declining it
  // must cancel exit without stranding the original modal or a busy mask.
  await chooseSave(save.slice(0, -8));
  await close();
  await prompt(/未保存的修改/, '不保存并退出');
  await click('actionExtra');
  await page.waitForFunction(() => document.getElementById('actionDlg').dataset.kind === 'overwrite');
  await prompt(/覆盖已有文件/, '覆盖文件');
  await click('actionCancel');
  await idle();
  assert(await page.evaluate(() => dirty));
  assert.equal(fs.readFileSync(save, 'utf8'), '原内容');
  await chooseSave(project);
  await close();
  await prompt(/未保存的修改/, '不保存并退出');
  const closed = page.waitForEvent('close');
  await click('actionExtra');
  await closed;
  assert(fs.statSync(project).size > 100);
  assert.equal(fs.readFileSync(save, 'utf8'), '原内容');
  console.log('Desktop overwrite, stop export, dirty exit, cancelled Save As and successful Save and Exit passed.');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
