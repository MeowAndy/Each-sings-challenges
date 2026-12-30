'use strict';
const { app, BrowserWindow, dialog, ipcMain, shell, Menu, screen, clipboard, session } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const { encode } = require('./encode.cjs');
const ExportProfiles = require('./export-profiles.js');
const { readProject, writeProject } = require('./project.cjs');
const resource = (name) =>
  path.join(
    app.isPackaged
      ? process.resourcesPath
      : path.join(__dirname, '..', name === 'ffmpeg.exe' ? 'vendor' : 'build'),
    name
  );
const repo = 'https://github.com/MeowAndy/Each-sings-challenges';
const audioTypes = ['wav', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'webm'];
let win,
  dirty = false,
  job = null,
  closing = false,
  currentPath = null,
  lastOutput = null;
const preview = app.isPackaged && app.getVersion().includes('-preview.');
const title = preview ? '各唱各挑战 试用版' : '各唱各挑战';
// Chromium can reorder the second process's arguments. Forward the original
// absolute path and let the renderer pull it when the editor is ready.
const launchQueue = [];
const projectArg = process.argv.slice(1).find((arg) => !arg.startsWith('-') && /\.(escproj|esctpl)$/i.test(arg));
const launchFile = projectArg ? path.resolve(projectArg) : null;
if (launchFile) launchQueue.push(launchFile);
const primary = app.requestSingleInstanceLock({ file: launchFile });
if (!primary) app.quit();
app.on('second-instance', (_event, _args, _cwd, data) => {
  const file = data?.file;
  if (typeof file === 'string' && path.isAbsolute(file) && /\.(escproj|esctpl)$/i.test(file)) {
    launchQueue.push(file);
  }
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (launchQueue.length) win.webContents.send('projectQueued');
});
// Desktop operations (exit, overwrite and opening GeZi) use the same styled
// questions as the editor. Only a reply from our main frame can complete one.
const questions = new Map();
let questionId = 0, askingToClose = false;
function askEditor(options) {
  if (!win || win.isDestroyed() || win.webContents.isCrashed()) return Promise.resolve(0);
  const id = ++questionId;
  return new Promise((resolve) => {
    questions.set(id, resolve);
    win.webContents.send('editorQuestion', id, options);
  });
}
function cancelQuestions() {
  for (const resolve of questions.values()) resolve(0);
  questions.clear();
}
async function confirmExit() {
  if (askingToClose) return;
  askingToClose = true;
  try {
    const answer = await askEditor(job ? {
      kind: 'stopExport', icon: 'player-stop', danger: true, title: '停止导出并退出？',
      message: '当前视频还没有导出完成。退出后将停止导出并清理临时画面。',
      hint: dirty ? '工程中未保存的修改也会丢失。' : '', ok: '停止并退出',
    } : {
      kind: 'exit', icon: 'device-floppy', danger: true, title: '工程有未保存的修改',
      message: '直接退出会丢失未保存的修改，已保存的文件不受影响。',
      detail: currentPath ? path.basename(currentPath) : '', ok: '不保存并退出',
    });
    if (answer !== 1 && !(answer === 2 && !dirty && !job)) return;
    if (closing || !win || win.isDestroyed()) return;
    closing = true;
    if (!job) return win.close();
    job.cancel.abort();
    if (!job.encoding) await cleanup(job).finally(() => win.close());
  } finally {
    askingToClose = false;
  }
}

function create() {
  Menu.setApplicationMenu(null);
  const area = screen.getPrimaryDisplay().workAreaSize;
  const uiScale = Math.min(1, area.width / 1100, area.height / 730);
  win = new BrowserWindow({
    width: Math.min(1536, area.width),
    height: Math.min(940, area.height),
    minWidth: Math.floor(1070 * uiScale),
    minHeight: Math.floor(678 * uiScale),
    backgroundColor: '#e4e8ee',
    title,
    icon: resource('icon.ico'),
    show: false,
    webPreferences: {
      zoomFactor: uiScale,
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  win.once('ready-to-show', () => {
    if (win.getContentBounds().height < 785) win.maximize();
    win.show();
  });
  win.webContents.on('did-start-loading', cancelQuestions);
  win.webContents.on('render-process-gone', cancelQuestions);
  win.on('closed', cancelQuestions);
  win.on('close', (e) => {
    if (closing || (!dirty && !job)) return;
    e.preventDefault();
    confirmExit().catch((error) => console.error('退出确认失败', error));
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}
app.setAppUserModelId('io.github.meowandy.eachsingschallenges' + (preview ? '.preview' : ''));
if (primary) app.whenReady().then(create);
app.on('window-all-closed', () => app.quit());
function handle(name, fn) {
  ipcMain.handle(name, async (e, ...args) => {
    if (!win || e.senderFrame !== win.webContents.mainFrame) throw Error('无效的请求来源');
    return fn(...args);
  });
}
handle('info', () => ({ version: app.getVersion(), preview }));
handle('answerQuestion', (id, answer) => {
  const resolve = questions.get(id);
  if (!resolve) return;
  questions.delete(id);
  resolve(answer === 1 || answer === 2 ? answer : 0);
});
const integrations = { app, dialog, clipboard, shell, session, askEditor, handle, window: () => win };
require('./gezi.cjs').registerGezi(integrations);
require('./font-store.cjs').registerFonts(integrations);
require('./wordart-store.cjs').registerWordArt(integrations);
handle('updates', () => shell.openExternal(repo + '/releases/latest'));
handle('reveal', () => {
  if (lastOutput) shell.showItemInFolder(lastOutput);
});
handle('dirty', (flag) => {
  dirty = !!flag;
});
handle('forget', () => {
  currentPath = pendingPath = savedStamp = null;
});
handle('audio', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '选择歌曲',
    properties: ['openFile'],
    filters: [{ name: '音频', extensions: audioTypes }],
  });
  if (r.canceled) return null;
  const f = r.filePaths[0];
  if ((await fs.stat(f)).size > 128 * 1024 * 1024) throw Error('音频超过 128 MB，请使用压缩音频。');
  return { name: path.basename(f), bytes: await fs.readFile(f) };
});
let pendingPath = null, queuedPath = null, savedStamp = null;
async function stamp(file) {
  const stat = await fs.stat(file, { bigint: true });
  return [stat.ino, stat.size, stat.mtimeNs].join(':');
}
handle('nextProject', () => {
  queuedPath = launchQueue.shift() || null;
  return queuedPath;
});
handle('open', async (queued = false) => {
  pendingPath = null;
  let source;
  if (queued) {
    source = queuedPath;
    queuedPath = null;
    if (!source) return null;
  } else {
    const r = await dialog.showOpenDialog(win, {
      title: '打开工程或模板',
      properties: ['openFile'],
      filters: [{ name: '各唱各挑战工程与模板', extensions: ['escproj', 'esctpl'] }],
    });
    if (r.canceled) return null;
    source = r.filePaths[0];
  }
  let original, file;
  try {
    original = await stamp(source);
    file = await readProject(source);
  } catch (err) {
    if (err.code === 'ENOENT') throw Error('找不到工程文件，请检查文件是否已被移动或删除。\n' + source);
    if (['EPERM', 'EACCES', 'EBUSY'].includes(err.code))
      throw Error('无法读取工程文件，请检查访问权限或关闭占用文件的程序。\n' + source);
    throw err;
  }
  if (file.template !== (path.extname(source).toLowerCase() === '.esctpl'))
    throw Error('文件类型和扩展名不匹配，请检查工程或模板的名称。');
  pendingPath = file.template ? null : { path: source, stamp: original };
  return file;
});
handle('accept', () => {
  currentPath = pendingPath?.path || null;
  savedStamp = pendingPath?.stamp || null;
  pendingPath = null;
  return currentPath;
});
function safeName(str) {
  return (
    String(str || '未命名')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .slice(0, 75)
      .trim() || '未命名'
  );
}
async function savePath(base, ext, desc) {
  const res = await dialog.showSaveDialog(win, {
    title: desc,
    defaultPath: base + '.' + ext,
    filters: [{ name: desc, extensions: [ext] }],
    properties: ['showOverwriteConfirmation', 'createDirectory'],
  });
  if (res.canceled) return null;
  let f = res.filePath;
  if (path.extname(f).toLowerCase() !== '.' + ext) {
    f += '.' + ext;
    if (await fs.stat(f).catch(() => null)) {
      const answer = await askEditor({
        kind: 'overwrite', icon: 'replace', danger: true, title: '覆盖已有文件？',
        message: '这个位置已有同名文件。覆盖后无法通过撤销恢复原文件。',
        detail: f, ok: '覆盖文件',
      });
      if (answer !== 1) return null;
    }
  }
  return f;
}
handle('save', async ({ project, audio, as, template, create, automatic }) => {
  if (automatic && (!currentPath || template || as || create || job || closing)) return null;
  const prior = !create && !template && !as ? currentPath : null;
  const expected = savedStamp;
  const unchanged = async () => expected && (await stamp(prior).catch(() => null)) === expected;
  const conflict = '工程文件已在外部更改或移动，请检查后用“另存为”保存。';
  let dest = prior;
  if (prior && !(await unchanged())) {
    if (automatic) throw Error(conflict);
    const answer = await askEditor({
      icon: 'device-floppy', title: '另存一份工程？', detail: prior,
      message: '原文件已被更改或移动。请选择新的保存位置，避免覆盖其他修改。', ok: '另存为',
    });
    if (answer !== 1) return null;
    dest = null;
  }
  const replacing = !!dest;
  if (!dest) dest = await savePath(
    safeName(project.title) + (prior ? ' 副本' : ''),
    template ? 'esctpl' : 'escproj',
    template ? '保存排版模板' : create ? '新建工程 · 选择保存位置' : '保存演唱工程'
  );
  if (!dest) return null;
  if (create) project.title = path.parse(dest).name.slice(0, 70);
  // A large project can take seconds to flush to disk. Check again just
  // before the atomic rename in case another app wrote the original meanwhile.
  await writeProject(dest, { project, audio, template }, async () => {
    if (replacing && !(await unchanged())) throw Error(conflict);
  });
  if (!template) {
    currentPath = dest;
    savedStamp = await stamp(dest).catch(() => null);
  }
  return dest;
});
async function cleanup(j) {
  if (j === job) job = null;
  if (win && !win.isDestroyed()) win.setProgressBar(-1);
  await fs.rm(j.dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 220 }).catch(() => {});
}
handle(
  'begin',
  async ({ format, quality, fps, duration, title: label, audio, volume = 100, width, height }) => {
    if (job) throw Error('已有任务正在导出。');
    if (
      !['mp4', 'mov', 'mkv', 'webm'].includes(format) ||
      !['small', 'standard', 'high', 'master'].includes(quality) ||
      !ExportProfiles.validate(width, height, fps) ||
      !Number.isInteger(volume) ||
      volume < 0 ||
      volume > 200 ||
      !Number.isFinite(duration) ||
      duration < 0.1 ||
      duration > 86400
    )
      throw Error('不支持的导出参数。');
    const output = await savePath(safeName(label), format, '导出 ' + format.toUpperCase() + ' 视频');
    if (!output) return false;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'each-sings-'));
    const j = (job = {
      dir,
      format,
      quality,
      output,
      fps,
      width,
      height,
      duration,
      volume,
      frames: [],
      audio: null,
      cancel: new AbortController(),
      encoding: false,
    });
    try {
      if (audio?.length) {
        j.audio = path.join(dir, 'input.audio');
        await fs.writeFile(j.audio, audio);
      }
      return true;
    } catch (e) {
      await cleanup(j);
      throw e;
    }
  }
);
handle('frame', async (start, data) => {
  const j = job;
  if (!j || j.cancel.signal.aborted || j.encoding) throw Error('已取消导出');
  if (
    !Number.isInteger(start) ||
    start < 0 ||
    !(data instanceof Uint8Array) ||
    data.length > 160 * 1024 * 1024
  )
    throw Error('画帧数据异常。');
  const [width, height] = ExportProfiles.pngSize(data);
  if (width !== j.width || height !== j.height) throw Error('导出画面尺寸与选择的分辨率不一致。');
  const file = String(j.frames.length).padStart(6, '0') + '.png';
  await fs.writeFile(path.join(j.dir, file), data);
  j.frames.push({ start, file });
});
handle('cancel', async () => {
  const j = job;
  if (!j) return;
  j.cancel.abort();
  if (!j.encoding) await cleanup(j);
});
handle('finish', async () => {
  const j = job;
  if (!j || j.encoding) throw Error('没有可导出的画面。');
  j.encoding = true;
  try {
    await encode({
      ...j,
      ffmpeg: resource('ffmpeg.exe'),
      signal: j.cancel.signal,
      onProgress: (f) => {
        if (win && !win.isDestroyed()) {
          win.setProgressBar(f);
          win.webContents.send('progress', f);
        }
      },
    });
    lastOutput = j.output;
    return j.output;
  } finally {
    await cleanup(j);
    if (closing) win.close();
  }
});

let updates;
function updateService() {
  if (!app.isPackaged || preview) throw Error('仅正式安装版支持更新。');
  if (!updates) {
    const { createClient } = require('./update-client.cjs');
    const { createUpdates } = require('./updater.cjs');
    updates = createUpdates(createClient(), {
      canRestart: (discard) => (!dirty || discard) && !job && !closing,
      sendProgress: (data) => {
        if (win && !win.isDestroyed()) win.webContents.send('updateProgress', data);
      },
    });
    // Keep the editor dirty until electron-updater actually starts its own quit.
    // A regular window close, including during download, must still warn.
    require('electron').autoUpdater.on('before-quit-for-update', () => {
      if (updates.discarding() && !job) closing = true;
    });
  }
  return updates;
}
handle('checkUpdates', () => {
  if (preview) return { status: 'preview' };
  return app.isPackaged ? updateService().check() : { status: 'development' };
});
handle('downloadUpdate', (discard) => updateService().download(discard));
handle('cancelUpdate', () => updateService().cancel());
handle('installUpdate', (discard) => updateService().install(discard));
