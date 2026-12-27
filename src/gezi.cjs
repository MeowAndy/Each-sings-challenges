'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

const sites = new Map([
  ['100font', 'https://www.100font.com/'],
  ['zfont', 'https://www.zfont.cn/'],
  ['ifonts', 'https://ifonts.com/'],
  ['gezi', 'https://github.com/huaotem-bot/GeZi-downloader/releases/latest'],
]);

function share(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!/^https:\/\/pan\.quark\.cn\/s\/[A-Za-z0-9_-]{5,128}\/?(?:\?pwd=[A-Za-z0-9]{1,16})?$/.test(text))
    throw Error('请粘贴完整的夸克分享链接，只保留 https://pan.quark.cn/s/ 开头的网址。');
  return text;
}
async function checkApp(file) {
  if (
    typeof file !== 'string' ||
    !path.isAbsolute(file) ||
    /^[\\/]{2}/.test(file) ||
    path.basename(file).toLowerCase() !== 'gezi-download.exe' ||
    !(await fs.lstat(file)).isFile()
  )
    throw Error('请选择解压后的本地 GeZi-download.exe。');
  const resolved = await fs.realpath(file);
  if (/^[\\/]{2}/.test(resolved) || path.basename(resolved).toLowerCase() !== 'gezi-download.exe')
    throw Error('请选择解压后的本地 GeZi-download.exe。');
  return resolved;
}

function registerGezi({ dialog, clipboard, shell, askEditor, handle, window }) {
  // The renderer cannot supply a program path or arguments. Keep the user's
  // selection for this process only and confirm the actual path every time.
  let previous;
  async function choose() {
    const result = await dialog.showOpenDialog(window(), {
      title: '选择 GeZi-download.exe',
      properties: ['openFile'],
      filters: [{ name: '鸽子下载（GeZi-download.exe）', extensions: ['exe'] }],
    });
    if (result.canceled || !result.filePaths?.length) return null;
    return checkApp(result.filePaths[0]);
  }
  handle('gezi', async (action, value) => {
    if (action === 'site' && sites.has(value)) {
      await shell.openExternal(sites.get(value));
      return true;
    }
    if (action !== 'copy' && action !== 'launch') throw Error('不支持的字体来源操作。');
    const link = share(value);
    if (action === 'launch') {
      let file = previous && (await checkApp(previous).catch(() => null));
      do {
        if (!file) file = await choose();
        if (!file) return false;
        const response = await askEditor({
          kind: 'external', icon: 'link', title: '复制夸克链接并打开 GeZi？',
          message: '请确认你信任下方程序。打开后，在 GeZi 中粘贴链接并解析。',
          detail: file, ok: '复制并打开', extra: '重新选择程序',
        });
        if (response === 2) file = null;
        else if (response !== 1) return false;
      } while (!file);
      if ((await checkApp(file)) !== file || (await shell.openPath(file)))
        throw Error('未能打开 GeZi，请检查便携版是否已完整解压。');
      previous = file;
    }
    clipboard.writeText(link);
    return true;
  });
}
module.exports = { registerGezi };
