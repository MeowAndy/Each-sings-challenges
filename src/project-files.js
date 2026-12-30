'use strict';

// The project path lives in the main process. This mirror is only for the UI
// and scheduling. The renderer cannot choose a write target without a picker.
const ProjectFiles = (() => {
  const get = (id) => document.getElementById(id);
  const key = 'each-sings.autosave.v1';
  const start = get('projectStart'), settings = get('settingsDlg');
  const enabled = get('autoEnabled'), minutes = get('autoMinutes');
  const help = get('intervalTip'), normalTip = help.textContent;
  const valid = (n) => Number.isInteger(n) && n >= 1 && n <= 1440;
  let prefs = { enabled: true, minutes: 15 };
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (valid(saved?.minutes) && typeof saved.enabled === 'boolean') prefs = saved;
  } catch { /* Defaults also work without local storage. */ }

  let file = '', appTitle, revision = 0, lastEdit = 0, timer, saving = null, status = '', problem = false;
  const interval = () => prefs.enabled ? '每 ' + prefs.minutes + ' 分钟自动保存' : '已关闭自动保存';
  function renderStatus() {
    get('startInterval').textContent = interval();
    const details = [status, file].filter(Boolean).join('\n');
    get('saveStatus').textContent = details;
    get('saveStatus').classList.toggle('invalid', problem);
    const save = get('save');
    save.classList.toggle('saveProblem', problem);
    save.classList.toggle('saving', !!saving);
    const keys = Shortcuts.label('save');
    save.title = ['保存工程' + (keys ? ' (' + keys + ')' : ''), interval(), details].filter(Boolean).join('\n');
  }
  function schedule(delay = prefs.minutes * 60000) {
    clearTimeout(timer);
    timer = null;
    if (prefs.enabled && file && dirty) timer = setTimeout(run, delay);
  }
  function changed(value) {
    revision++;
    lastEdit = performance.now();
    if (!value || !timer) schedule();
  }
  function attach(path, message = '') {
    file = path || '';
    document.title = file ? file.split(/[\\/]/).pop() + ' - ' + appTitle : appTitle;
    status = message;
    problem = false;
    schedule();
    renderStatus();
  }
  function saved(path, version, automatic) {
    if (version === revision) {
      // A subsequent keystroke in the same input must count as a fresh edit.
      editingNode = null;
      modified(false);
    }
    const clock = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    attach(path, (automatic ? '已自动保存 · ' : '已保存 · ') + clock);
    if (automatic) note('已自动保存');
  }
  async function run() {
    clearTimeout(timer);
    timer = null;
    if (saving || !prefs.enabled || !file || !dirty) return;
    // Never capture half a drag, an uncommitted time range, or a dialog draft.
    if (!ready || working || updating || hasDialog() || drag || focusItem ||
      TrackHeights.busy() || (Timing.changed() && performance.now() - lastEdit < 1500) ||
      document.querySelector('input[type=range]:active')) {
      schedule(1500);
      return;
    }
    if (Timing.changed()) Timing.finish();
    const version = revision;
    try {
      saving = desktop.save({ project: Model.portable(p), audio: bytes, automatic: true });
      renderStatus();
      const dest = await saving;
      if (dest) saved(dest, version, true);
    } catch (e) {
      status = '自动保存失败。' + String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      problem = true;
      note(status + ' 修改仍在，请及时手动保存。');
    } finally {
      saving = null;
      renderStatus();
      schedule();
    }
  }

  function setInputs(data) {
    minutes.value = data.minutes;
    minutes.disabled = !data.enabled;
    enabled.checked = data.enabled;
    help.classList.remove('invalid');
    help.textContent = normalTip;
  }
  function showSettings() {
    if (working || drag || focusItem || !ready) return;
    setInputs(prefs);
    renderStatus();
    settings.showModal();
  }
  get('startSettings').onclick = get('settings').onclick = showSettings;
  get('defaultInterval').onclick = () => setInputs({ enabled: true, minutes: 15 });
  minutes.oninput = () => {
    if (!valid(minutes.valueAsNumber)) return;
    help.classList.remove('invalid');
    help.textContent = normalTip;
  };
  enabled.onchange = () => {
    minutes.disabled = !enabled.checked;
    if (!enabled.checked && !valid(minutes.valueAsNumber)) minutes.value = prefs.minutes;
    help.classList.remove('invalid');
    help.textContent = normalTip;
  };
  get('settingsForm').onsubmit = (event) => {
    event.preventDefault();
    if (!valid(minutes.valueAsNumber)) {
      help.textContent = '请输入 1 到 1440 之间的整数分钟。';
      help.classList.add('invalid');
      minutes.focus();
      return;
    }
    const next = { enabled: enabled.checked, minutes: minutes.valueAsNumber };
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch {
      help.textContent = '无法保存设置，请检查本机存储空间。';
      help.classList.add('invalid');
      return;
    }
    if (next.enabled !== prefs.enabled || next.minutes !== prefs.minutes) {
      prefs = next;
      schedule();
    }
    renderStatus();
    settings.close();
    if (!start.open) note(interval());
  };
  window.addEventListener('shortcutschange', renderStatus);

  function showStart(initial) {
    get('startName').value = '未命名工程';
    get('startCreate').disabled = false;
    get('cancelStart').hidden = initial;
    get('startOpen').hidden = !initial;
    renderStatus();
    start.showModal();
    get('startName').select();
  }
  start.oncancel = (e) => {
    if (get('cancelStart').hidden || working) e.preventDefault();
  };
  get('cancelStart').onclick = () => { if (!working) start.close(); };
  const nameInput = () => get('startName').value.trim().replace(/\.escproj$/i, '').trim();
  get('startName').oninput = () => { get('startCreate').disabled = !nameInput(); };
  get('startForm').onsubmit = (e) => {
    e.preventDefault();
    const name = nameInput();
    if (!name) return get('startName').focus();
    guard(async () => {
      const q = Model.create();
      q.title = name;
      const dest = await chooseNewFile(q);
      if (!dest) return;
      await Stage.prepare(q);
      await replaceProject(q, null, null);
      attach(dest, '工程已创建');
      start.close();
      note('工程已创建，可以导入音频了。');
    }).catch(fail);
  };
  get('startOpen').onclick = () => guard(() => openProject()).catch(fail);
  let initialized = false, draining = false, notified = false;
  async function drain() {
    if (!initialized || draining) return;
    draining = true;
    try {
      do {
        notified = false;
        const source = await desktop.nextProject();
        if (!source) break;
        while (!ready || working || drag || focusItem || TrackHeights.busy() ||
          document.querySelector('dialog[open]:not(#projectStart)')) {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        if (file && source.toLowerCase() === file.toLowerCase()) {
          if (start.open) start.close();
          note('这个工程已在当前窗口打开。');
          continue;
        }
        await guard(() => openProject(true)).catch(fail);
      } while (true);
    } finally {
      draining = false;
      if (notified) drain().catch(fail);
    }
  }
  desktop.onProjectQueued(() => {
    notified = true;
    drain().catch(fail);
  });
  async function init() {
    appTitle = document.title;
    await desktop.forget();
    initialized = true;
    await drain();
    if (!file && !dirty) {
      if (get('error').open) {
        await new Promise((resolve) => get('error').addEventListener('close', resolve, { once: true }));
      }
      if (!file && !dirty) showStart(true);
    }
  }
  return {
    init, showStart, attach, saved, changed, run,
    path: () => file, revision: () => revision,
    wait: async () => { if (saving) await saving.catch(() => {}); },
  };
})();
