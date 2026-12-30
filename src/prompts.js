'use strict';

// Use the same modal focus, safe cancellation and theme for requests from the
// timeline, the inspectors and the desktop process. File names are plain text.
const Prompts = (() => {
  const get = (id) => document.getElementById(id);
  const dialog = get('actionDlg');
  let pending = false;

  async function ask({ title, message, ok, extra, detail, hint, danger, icon = 'help-circle', kind }) {
    if (pending) return 0;
    get('busy').close();
    dialog.dataset.kind = kind || '';
    dialog.classList.toggle('destructive', !!danger);
    get('actionIcon').dataset.icon = icon;
    get('actionTitle').textContent = title;
    get('actionMessage').textContent = message;
    get('actionDetail').hidden = !detail;
    get('actionDetail').textContent = detail || '';
    get('actionHint').hidden = !hint;
    get('actionHint').textContent = hint || '';
    get('actionOk').textContent = ok;
    get('actionExtra').textContent = extra || '';
    get('actionExtra').hidden = !extra;
    // A safe save is the prominent exit choice. Destructive operations only
    // receive the accent when they are the sole alternative to cancellation.
    const save = (kind === 'exit' || kind === 'switch') && !!extra;
    get('actionOk').className = save ? 'danger' : 'primary';
    get('actionExtra').className = save ? 'primary' : '';
    if (save) get('actionOk').after(get('actionExtra'));
    else get('actionOk').before(get('actionExtra'));
    dialog.returnValue = '0';
    dialog.showModal();
    pending = true;
    get('actionCancel').focus({ preventScroll: true });
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => {
        pending = false;
        resolve(Number(dialog.returnValue) || 0);
      }, { once: true });
    });
  }
  const confirm = async (options) => (await ask(options)) === 1;
  return { ask, confirm };
})();
