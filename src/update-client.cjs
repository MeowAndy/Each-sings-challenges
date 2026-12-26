'use strict';
const { NsisUpdater, Provider } = require('electron-updater');
const { CancellationToken } = require('builder-util-runtime');
const { app, session } = require('electron');
const { discover, downloadBlocks, verifyFile, installerUrl, routes } = require('./update-network.cjs');

function createClient() {
  const transport = session.fromPartition('esc-release-files', { cache: false });
  const allowed = new Set([
    'github.com',
    'api.github.com',
    'release-assets.githubusercontent.com',
    'objects.githubusercontent.com',
    ...routes.filter((x) => x.prefix).map((x) => new URL(x.prefix).hostname),
  ]);
  transport.webRequest.onBeforeRequest((details, callback) => {
    const url = new URL(details.url);
    callback({
      cancel:
        url.protocol !== 'https:' ||
        !allowed.has(url.hostname) ||
        !!url.port ||
        !!url.username ||
        !!url.password,
    });
  });
  const fetch = (url, options) => transport.fetch(url, { ...options, bypassCustomProtocolHandlers: true });
  class SignedProvider extends Provider {
    constructor(options, updater, runtime) {
      super({ ...runtime, isUseMultipleRangeRequest: false });
      this.updater = updater;
    }
    getLatestVersion() {
      return discover(fetch, (event) => this.updater.emit('update-route', event));
    }
    resolveFiles(info) {
      return [{ url: new URL(installerUrl(info.version)), info: info.files[0] }];
    }
  }
  class WindowsUpdater extends NsisUpdater {
    async doDownloadUpdate(options) {
      const { provider, info } = options.updateInfoAndProvider;
      const token = options.cancellationToken;
      // Keep the original NSIS differential update on GitHub. Public mirrors
      // never supply blockmaps or control the path or command we execute.
      if (info.source === 0) {
        this.emit('update-route', { route: routes[0].name });
        const direct = new CancellationToken(token);
        const timer = setTimeout(() => direct.cancel(), 28000);
        const reset = () => timer.refresh();
        this.on('download-progress', reset);
        try {
          return await super.doDownloadUpdate({ ...options, cancellationToken: direct });
        } catch (e) {
          if (token.cancelled || e.code === 'ENOSPC') throw e;
        } finally {
          clearTimeout(timer);
          this.off('download-progress', reset);
          direct.dispose();
        }
      }
      const abort = new AbortController();
      const cancel = () => abort.abort();
      token.onCancel(cancel);
      try {
        return await this.executeDownload({
          fileExtension: 'exe',
          fileInfo: provider.resolveFiles(info)[0],
          downloadUpdateOptions: { ...options, disableDifferentialDownload: true },
          task: async (dest) => {
            await downloadBlocks({
              fetch,
              info,
              dest,
              cache: app.getPath('userData'),
              signal: abort.signal,
              progress: (event) => this.emit('update-route', event),
            });
          },
        });
      } finally {
        token.off('cancel', cancel);
      }
    }
    async verifyInstaller(file, info) {
      if (this.installerPath !== file) throw Error('更新包路径不符');
      await verifyFile(file, info);
    }
  }
  return new WindowsUpdater({ provider: 'custom', updateProvider: SignedProvider });
}
module.exports = { createClient };
