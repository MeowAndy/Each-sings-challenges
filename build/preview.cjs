'use strict';

// A local trial must never overwrite the public Setup, its feed, shortcuts,
// user data or the regular installation. Keep every build artifact separate.
const { build, Platform, Arch } = require('electron-builder');
const { build: base, name, version } = require('../package.json');

const [major, minor, patch] = version.split('.').map(Number);
const trial = [major, minor, patch + 1].join('.') + '-preview.1';
const productName = base.productName + ' 试用版';

build({
  targets: Platform.WINDOWS.createTarget('nsis', Arch.x64),
  publish: 'never',
  config: {
    // electron-builder merges overrides with package.json, including resource arrays.
    appId: base.appId + '.preview',
    productName,
    extraMetadata: { name: name + '-preview', productName, version: trial },
    directories: { output: 'tmp/preview-build' },
    win: { executableName: base.win.executableName + 'Preview', fileAssociations: null },
    nsis: {
      shortcutName: productName,
      allowToChangeInstallationDirectory: false,
      differentialPackage: false,
    },
    publish: null,
  },
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
