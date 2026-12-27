'use strict';

const assert = require('node:assert/strict');

async function fileAction(page, id) {
  await page.click('#files');
  await page.click('#fileMenu #' + id);
}

// Read the displayed time independently of the implementation in the editor.
async function seconds(page, id) {
  const text = await page.inputValue('#' + id);
  assert.match(text, /^\d{2,}:[0-5]\d\.\d{2,3}$/);
  const [minutes, rest] = text.split(':');
  return Math.round((Number(minutes) * 60 + Number(rest)) * 1000) / 1000;
}

// Existing end-to-end scenarios accept the same confirmations they used to
// handle via the native dialog event. The prompt suite exercises both buttons,
// cancellation, Escape and quit behavior with real pointer/keyboard input.
async function handleQuestions(page, accept = true) {
  function install(accept) {
    new MutationObserver((mutations) => {
      for (const { target } of mutations) {
        if (target.id !== 'actionDlg' || !target.open) continue;
        const exit = ['exit', 'stopExport'].includes(target.dataset.kind);
        target.querySelector(exit || accept ? '#actionOk' : '#actionCancel').click();
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['open'] });
  }
  await page.addInitScript(install, accept);
  await page.waitForSelector('#actionDlg', { state: 'attached' });
  await page.evaluate(install, accept);
}

module.exports = { fileAction, seconds, handleQuestions };
