'use strict';
// The renderer may request an update but cannot choose an installer, feed or version.
function createUpdates(updater, { canRestart, sendProgress }) {
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.disableWebInstaller = true;
  updater.disableDifferentialDownload = false;
  updater.on('error', (e) => console.warn('更新服务', e?.message?.slice(0, 300)));
  updater.on('download-progress', ({ percent, bytesPerSecond }) => sendProgress({ percent, bytesPerSecond }));
  updater.on('update-route', sendProgress);
  let file = null,
    authenticated = null,
    token = null,
    phase = 'idle',
    available = null;
  async function check() {
    if (!['idle', 'offered', 'ready'].includes(phase)) return { status: 'busy' };
    if (phase === 'ready') return available;
    phase = 'check';
    token = null;
    available = null;
    try {
      const result = await updater.checkForUpdates();
      if (!result?.isUpdateAvailable) return { status: 'current', route: result?.updateInfo?.route };
      const { version, files, releaseNotes } = result.updateInfo;
      if (
        !/^\d+\.\d+\.\d+$/.test(version) ||
        !files?.some(
          (f) =>
            f.url === 'Each-Sings-Challenges-Setup-' + version + '-x64.exe' &&
            /^[A-Za-z0-9+/]{86}==$/.test(f.sha512)
        )
      )
        throw Error('无效的版本文件');
      const notes =
        typeof releaseNotes === 'string'
          ? releaseNotes
              .replace(/<[^>]+>/g, ' ')
              .replace(/&amp;/g, '&')
              .replace(/&quot;/g, '"')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 600)
          : '';
      authenticated = result.updateInfo;
      available = {
        status: 'available',
        version,
        notes,
        ...(authenticated.route ? { route: authenticated.route } : {}),
      };
      token = result.cancellationToken;
      phase = 'offered';
      return available;
    } catch (e) {
      console.warn('检查更新失败', String(e?.message || e).slice(0, 200));
      return { status: 'unavailable' };
    } finally {
      if (phase === 'check') phase = 'idle';
    }
  }
  async function download() {
    if (phase === 'ready') return true;
    if (phase !== 'offered' || !token) throw Error('请先检查版本更新。');
    if (!canRestart()) throw Error('请先保存当前工程或等待导出完成。');
    phase = 'download';
    try {
      const result = await updater.downloadUpdate(token);
      if (token.cancelled) return false;
      if (!result?.length) throw Error('更新包为空');
      file = result[0];
      phase = 'ready';
      return true;
    } catch (e) {
      if (token.cancelled) return false;
      console.warn('下载更新失败', e?.message?.slice(0, 260));
      throw Error('更新包下载或校验失败。当前版本可以继续使用，请稍后在“使用帮助”中重试。');
    } finally {
      if (phase !== 'ready') phase = 'idle';
      token = null;
    }
  }
  function cancel() {
    if (phase === 'download') token?.cancel();
  }
  function install() {
    if (phase !== 'ready') throw Error('更新包还未准备好。');
    if (!canRestart()) throw Error('工程尚未保存或正在导出，请保存后再试。');
    phase = 'verifying';
    return updater.verifyInstaller(file, authenticated).then(
      () => {
        phase = 'ready';
        if (!canRestart()) throw Error('工程尚未保存或正在导出，请保存后再试。');
        restart();
      },
      () => {
        phase = 'idle';
        file = null;
        authenticated = null;
        throw Error('安装包未通过完整性校验，请重新检查更新。');
      }
    );
  }
  function restart() {
    phase = 'installing';
    updater.quitAndInstall(true, true);
  }
  return { check, download, cancel, install };
}
module.exports = { createUpdates };
