'use strict';

const assert = require('node:assert/strict');

async function waitForEditor(page) {
  await page.waitForFunction(() => typeof ready !== 'undefined' && ready && !$('timeline').inert, null, { timeout: 45000 });
  // Existing editing scenarios exercise an untitled project and supply their
  // own destinations for Save As, templates and export. Simulate only the
  // startup picker. project-workflow.cjs tests real creation and file binding.
  await page.evaluate(() => {
    const start = $('projectStart');
    if (start.dataset.fixture) return;
    start.dataset.fixture = 'true';
    const pick = chooseNewFile;
    chooseNewFile = async (q, audio) => {
      if (!start.open) return pick(q, audio);
      await desktop.forget();
      return q.title + '.escproj';
    };
    const create = () => {
      if (start.open) setTimeout(() => { if (start.open) $('startCreate').click(); }, 0);
    };
    new MutationObserver(create).observe(start, { attributes: true, attributeFilter: ['open'] });
    create();
  });
  await page.waitForFunction(() => !working && !$('projectStart').open);
}

// Tests that exercise existing clips opt into sample data after real startup.
// No production switch or preference is needed for these fixtures.
async function loadExample(page) {
  await waitForEditor(page);
  await page.evaluate(async () => {
    const example = Model.create(true);
    await Stage.prepare(example);
    await replaceProject(example, null, null);
    seek(72);
    selectRow(2);
  });
}

async function fileAction(page, id) {
  await page.click('#files');
  await page.click('#fileMenu #' + id);
  if (id === 'new') await page.waitForFunction(() => $('actionDlg').open || (!working && !$('projectStart').open));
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

module.exports = { fileAction, seconds, handleQuestions, waitForEditor, loadExample };
