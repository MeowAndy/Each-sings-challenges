'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const api = {};
for (const name of [
  'info',
  'updates',
  'gezi',
  'wordArtCatalog',
  'wordArtHome',
  'fontRead',
  'fontCatalog',
  'fontFolder',
  'fontLicense',
  'fontImport',
  'checkUpdates',
  'downloadUpdate',
  'cancelUpdate',
  'installUpdate',
  'reveal',
  'dirty',
  'forget',
  'audio',
  'open',
  'nextProject',
  'accept',
  'save',
  'begin',
  'frame',
  'cancel',
  'finish',
]) {
  api[name] = (...args) => ipcRenderer.invoke(name, ...args);
}
api.onProjectQueued = (fn) => ipcRenderer.on('projectQueued', () => fn());
api.onQuestion = (show) => {
  ipcRenderer.on('editorQuestion', async (_event, id, options) => {
    let answer = 0;
    try {
      answer = await show(options);
    } finally {
      await ipcRenderer.invoke('answerQuestion', id, answer);
    }
  });
};
api.progress = (fn) => ipcRenderer.on('progress', (_e, value) => fn(value));
api.fontProgress = (fn) => {
  const listener = (_e, value) => fn(value);
  ipcRenderer.on('fontProgress', listener);
  return () => ipcRenderer.removeListener('fontProgress', listener);
};
api.updateProgress = (fn) => ipcRenderer.on('updateProgress', (_e, value) => fn(value));
contextBridge.exposeInMainWorld('desktop', api);
