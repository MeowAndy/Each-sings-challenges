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
const title = '各唱各挑战';
function create() {
  Menu.setApplicationMenu(null);
  const area = screen.getPrimaryDisplay().workAreaSize;
  const uiScale = Math.min(1, area.width / 1100, area.height / 730);
  win = new BrowserWindow({
    width: Math.min(1536, area.width),
    height: Math.min(940, area.height),
    minWidth: Math.floor(1070 * uiScale),
    minHeight: Math.floor(678 * uiScale),
    backgroundColor: '#101414',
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
  win.on('close', (e) => {
    if (closing || (!dirty && !job)) return;
    e.preventDefault();
    const index = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: job ? '导出还没完成，确定停止并退出？' : '工程有未保存的修改，确定退出？',
      detail: dirty ? '未保存的修改将丢失。可先取消并按 Ctrl+S 保存。' : '已生成的临时文件将被清理。',
      buttons: ['取消', '放弃并退出'],
      cancelId: 0,
      defaultId: 0,
    });
    if (index !== 1) return;
    closing = true;
    if (!job) {
      win.close();
      return;
    }
    job.cancel.abort();
    if (!job.encoding) cleanup(job).finally(() => win.close());
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}
app.setAppUserModelId('io.github.meowandy.eachsingschallenges');
app.whenReady().then(create);
app.on('window-all-closed', () => app.quit());
function handle(name, fn) {
  ipcMain.handle(name, async (e, ...args) => {
    if (!win || e.senderFrame !== win.webContents.mainFrame) throw Error('无效的请求来源');
    return fn(...args);
  });
}
handle('info', () => ({ version: app.getVersion() }));
const integrations = { app, dialog, clipboard, shell, session, handle, window: () => win };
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
  currentPath = null;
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
let pendingPath = null;
handle('open', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '打开工程或模板',
    properties: ['openFile'],
    filters: [{ name: '各唱各挑战工程与模板', extensions: ['escproj', 'esctpl'] }],
  });
  if (r.canceled) return null;
  const file = await readProject(r.filePaths[0]);
  pendingPath = file.template ? null : r.filePaths[0];
  return file;
});
handle('accept', () => {
  currentPath = pendingPath;
  pendingPath = null;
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
      const a = await dialog.showMessageBox(win, {
        message: '目标文件已存在，覆盖它吗？',
        detail: f,
        buttons: ['取消', '覆盖'],
        cancelId: 0,
      });
      if (a.response !== 1) return null;
    }
  }
  return f;
}
handle('save', async ({ project, audio, as, template }) => {
  const dest =
    !template && !as && currentPath
      ? currentPath
      : await savePath(
          safeName(project.title),
          template ? 'esctpl' : 'escproj',
          template ? '保存排版模板' : '保存演唱工程'
        );
  if (!dest) return null;
  await writeProject(dest, { project, audio, template });
  if (!template) currentPath = dest;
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
  if (!app.isPackaged) throw Error('仅安装版支持更新。');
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
handle('checkUpdates', () => (app.isPackaged ? updateService().check() : { status: 'development' }));
handle('downloadUpdate', (discard) => updateService().download(discard));
handle('cancelUpdate', () => updateService().cancel());
handle('installUpdate', (discard) => updateService().install(discard));
