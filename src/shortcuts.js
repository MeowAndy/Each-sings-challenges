'use strict';

(() => {
  const storageKey = 'each-sings.shortcuts.v1';
  const groups = [
    [
      '工程与编辑',
      [
        ['new', '新建工程', 'Ctrl+N'],
        ['open', '打开工程或模板', 'Ctrl+O'],
        ['save', '保存工程', 'Ctrl+S'],
        ['saveAs', '工程另存为', 'Ctrl+Shift+S'],
        ['export', '导出视频', 'Ctrl+E'],
        ['undo', '撤销', 'Ctrl+Z'],
        ['redo', '重做', 'Ctrl+Y', 'Ctrl+Shift+Z'],
      ],
    ],
    [
      '播放与预览',
      [
        ['play', '播放 / 暂停', 'Space'],
        ['home', '回到开头', 'Home'],
        ['back', '后退 1 秒', 'ArrowLeft'],
        ['forward', '前进 1 秒', 'ArrowRight'],
        ['stepBack', '后退 0.1 秒', 'Shift+ArrowLeft'],
        ['stepForward', '前进 0.1 秒', 'Shift+ArrowRight'],
        ['enlarge', '放大 / 还原预览', 'F'],
      ],
    ],
    [
      '人物与歌词',
      [
        ['addMember', '添加人物', 'Ctrl+M'],
        ['removeMember', '移除当前人物', 'Ctrl+Delete'],
        ['mark', '开始 / 结束亮起', 'I'],
        ['lyrics', '编辑歌词', 'L'],
        ['importLrc', '导入 LRC 歌词', 'Ctrl+L'],
      ],
    ],
    [
      '时间轴',
      [
        ['chooseGroup', '多人编辑', 'Ctrl+G'],
        ['chooseClips', '多选片段', 'V'],
        ['split', '在播放头处分割', 'S'],
        ['drop', '删除选中区间或画面头像', 'Delete', 'Backspace'],
        ['previous', '上一条轨道', 'Alt+ArrowUp'],
        ['next', '下一条轨道', 'Alt+ArrowDown'],
        ['zoomIn', '放大时间轴', '='],
        ['zoomOut', '缩小时间轴', '-'],
        ['fit', '适配时间轴', '0'],
      ],
    ],
  ];
  const commands = groups.flatMap(([group, rows]) =>
    rows.map(([id, name, primary, alternate = '']) => ({ group, id, name, primary, alternate }))
  );
  const defaults = () => Object.fromEntries(commands.map((c) => [c.id, [c.primary, c.alternate]]));
  const displayKey = {
    Space: '空格',
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
  };
  const punctuation = {
    Equal: '=',
    Minus: '-',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Backquote: '\x60',
    Comma: ',',
    Period: '.',
    Slash: '/',
  };
  const special = [
    ...Object.keys(displayKey),
    ...Object.values(punctuation),
    'Home',
    'End',
    'PageUp',
    'PageDown',
    'Delete',
    'Backspace',
    'Enter',
    'Insert',
  ];
  const baseKey = (key) => special.includes(key) || /^(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/.test(key);
  const display = (key) =>
    key
      .split('+')
      .map((part) => displayKey[part] || part)
      .join('+');
  const repeatable = new Set(['back', 'forward', 'stepBack', 'stepForward', 'zoomIn', 'zoomOut']);
  const modifiers = ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'];
  const reserved = new Set(['Alt+F4', 'Alt+Space', 'Ctrl+Alt+Delete', 'Ctrl+Shift+Escape']);
  const history = { 'Ctrl+Z': 'undo', 'Ctrl+Y': 'redo', 'Ctrl+Shift+Z': 'redo' };
  const editKeys = new Set(['Ctrl+A', 'Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+Shift+V']);

  function chord(e) {
    if (e.metaKey || e.getModifierState?.('AltGraph') || modifiers.includes(e.key)) return '';
    let key = e.key;
    if (key === ' ') key = 'Space';
    if (/^[a-z]$/i.test(key)) key = key.toUpperCase();
    else if (/^Digit\d$/.test(e.code)) key = e.code.slice(-1);
    else if (Object.hasOwn(punctuation, e.code)) key = punctuation[e.code];
    else if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(-1);
    if (!baseKey(key)) return '';
    return (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + key;
  }

  function find(keys, value) {
    return value && commands.find((c) => keys[c.id].includes(value));
  }

  function loadKeys(raw) {
    const keys = defaults();
    if (!raw) return keys;
    try {
      const data = JSON.parse(raw);
      // An earlier version may have already assigned the new default.
      if (
        data.chooseGroup === undefined &&
        Object.values(data).some((v) => Array.isArray(v) && v.includes('Ctrl+G'))
      )
        keys.chooseGroup = ['', ''];
      if (data.chooseClips === undefined && Object.values(data).some((v) => Array.isArray(v) && v.includes('V')))
        keys.chooseClips = ['', ''];
      const used = new Set();
      for (const { id } of commands) {
        const pair = data[id] ?? keys[id];
        if (!Array.isArray(pair) || pair.length !== 2) return defaults();
        for (const value of pair) {
          if (value === '') continue;
          if (
            typeof value !== 'string' ||
            reserved.has(value) ||
            used.has(value) ||
            !baseKey(value.replace(/^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?/, ''))
          )
            return defaults();
          used.add(value);
        }
        keys[id] = pair;
      }
      return keys;
    } catch {
      return defaults();
    }
  }

  function resolve(keys, value, editing) {
    if (!value) return;
    if (editing) {
      // The editor owns the full undo history, including text and number changes.
      if (history[value]) return history[value];
      if (!value.startsWith('Ctrl+') || editKeys.has(value) || !/^(Ctrl\+)(Shift\+)?[A-Z]$/.test(value))
        return;
    }
    return find(keys, value)?.id;
  }

  let active = defaults();
  const label = (id) => active[id]?.filter(Boolean).map(display).join(' / ') || '';
  let initialized = false;

  function init({ run, blocked = () => false, cancelInputUndo = () => false }) {
    if (initialized) return;
    initialized = true;
    try {
      active = loadKeys(localStorage.getItem(storageKey));
    } catch {
      active = defaults();
    }
    const dlg = document.createElement('dialog');
    dlg.id = 'keysDlg';
    dlg.setAttribute('aria-labelledby', 'keysTitle');
    dlg.innerHTML = [
      '<div class="keysHeading"><h1 id="keysTitle" data-icon="keyboard">快捷键设置</h1>',
      '<input type="search" aria-label="搜索快捷键" placeholder="搜索操作或按键" autofocus></div>',
      '<div class="keysGroups" role="group" aria-label="操作分类"></div>',
      '<div class="keysColumns"><span>操作</span><span>主快捷键</span><span>备用键</span></div>',
      '<div class="keysRows"></div>',
      '<div class="keysNotice"><span role="status" aria-live="polite"></span>',
      '<button class="keysMove" hidden>改用此键</button></div>',
      '<div class="keysBottom"><button class="keysReset" data-icon="restore">恢复默认</button>',
      '<div class="grow"></div><button class="keysCancel">取消</button>',
      '<button class="primary keysApply" data-icon="check">保存设置</button></div>',
    ].join('');
    document.body.append(dlg);
    const q = (selector) => dlg.querySelector(selector);
    const rows = q('.keysRows');
    const search = q('input');
    const status = q('[role=status]');
    const move = q('.keysMove');
    const apply = q('.keysApply');
    const buttons = new Map();
    let draft,
      recording,
      filter,
      composing = false;

    function button(parent, className, text, click) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = className;
      el.textContent = text;
      el.onclick = click;
      parent.append(el);
      return el;
    }
    function titles() {
      for (const c of commands) {
        const el =
          c.id === 'lyrics' ? document.querySelector('[data-tab="lyrics"]') : document.getElementById(c.id);
        const title = c.id === 'drop' ? '删除选中区间' : c.name;
        if (el?.matches('button')) el.title = title + (label(c.id) ? ' (' + label(c.id) + ')' : '');
      }
    }
    function message(text = '点按键框，再按下新组合。按 Esc 取消录入，点 × 清空。', warning = false) {
      status.textContent = text;
      status.classList.toggle('keysWarning', warning);
      move.hidden = true;
      move.onclick = null;
    }
    function refresh() {
      for (const [c, cells] of buttons) {
        cells.forEach(({ bind, clear }, i) => {
          const listening = bind === recording?.bind;
          const key = draft[c.id][i];
          if (listening || !key) bind.textContent = listening ? '请按键…' : '未设置';
          else {
            bind.replaceChildren();
            for (const part of display(key).split('+')) {
              const cap = document.createElement('kbd');
              cap.textContent = part;
              if (bind.childNodes.length) bind.append('+');
              bind.append(cap);
            }
          }
          bind.classList.toggle('keysListening', listening);
          bind.classList.toggle('keysEmpty', !key && !listening);
          bind.setAttribute('aria-pressed', String(listening));
          clear.disabled = !key;
        });
      }
      apply.disabled = !!recording;
    }
    function stop(text) {
      recording = null;
      message(text);
      refresh();
    }
    function assign(value) {
      const { c, i, bind } = recording;
      const used = find(draft, value);
      const set = () => {
        if (used) draft[used.id][draft[used.id].indexOf(value)] = '';
        draft[c.id][i] = value;
        stop('“' + c.name + '”已设为 ' + display(value) + '，保存设置后生效。');
        bind.focus();
      };
      if (!used || draft[c.id][i] === value) return set();
      message(display(value) + ' 已用于“' + used.name + '”。可将它移到这里，或按其他键。', true);
      move.hidden = false;
      move.onclick = set;
    }
    function showRows() {
      filter = filter || '全部';
      const term = search.value.trim().toLowerCase().replaceAll(' ', '');
      for (const tab of q('.keysGroups').children) {
        tab.setAttribute('aria-pressed', String(tab.textContent === filter));
      }
      let visible = 0;
      for (const [c, cells] of buttons) {
        const row = cells[0].bind.closest('.keysRow');
        const keys = draft[c.id];
        const content = [c.name, c.group, ...keys, ...keys.map(display)].join(' ').toLowerCase();
        row.hidden = (filter !== '全部' && c.group !== filter) || !content.includes(term);
        if (!row.hidden) visible++;
      }
      q('.keysNone').hidden = visible !== 0;
      rows.scrollTop = 0;
      stop();
    }
    for (const group of ['全部', ...groups.map(([name]) => name)]) {
      button(q('.keysGroups'), '', group, () => {
        filter = group;
        search.value = '';
        showRows();
      });
    }
    for (const c of commands) {
      const row = document.createElement('div');
      row.className = 'keysRow';
      row.dataset.command = c.id;
      const title = document.createElement('span');
      title.textContent = c.name;
      row.append(title);
      const cells = ['主快捷键', '备用键'].map((caption, i) => {
        const cell = document.createElement('div');
        cell.className = 'keysCell';
        row.append(cell);
        const bind = button(cell, 'keysBind', '', () => {
          if (recording?.bind === bind) return stop();
          recording = { c, i, bind };
          message('正在为“' + c.name + '”录入' + caption + '。按 Esc 取消。');
          refresh();
        });
        bind.setAttribute('aria-label', c.name + '的' + caption);
        const clear = button(cell, 'keysClear', '', () => {
          draft[c.id][i] = '';
          stop('已清空“' + c.name + '”的' + caption + '。');
          bind.focus();
        });
        clear.dataset.icon = 'x';
        clear.title = '清空' + c.name + '的' + caption;
        clear.setAttribute('aria-label', clear.title);
        return { bind, clear };
      });
      buttons.set(c, cells);
      rows.append(row);
    }
    const none = document.createElement('div');
    none.className = 'keysNone';
    none.textContent = '没有匹配的操作，试试其他名称或按键。';
    rows.append(none);
    search.oninput = () => {
      filter = '全部';
      showRows();
    };
    search.onfocus = () => {
      if (recording) stop();
    };
    q('.keysReset').onclick = () => {
      draft = defaults();
      search.value = '';
      filter = '全部';
      showRows();
      message('已恢复默认快捷键，保存设置后生效。');
    };
    q('.keysCancel').onclick = () => dlg.close();
    dlg.onclose = () => {
      recording = null;
    };
    apply.onclick = () => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(draft));
      } catch {
        return message('保存失败，请检查本机存储空间后重试。', true);
      }
      active = draft;
      titles();
      dlg.close();
      window.dispatchEvent(new Event('shortcutschange'));
    };
    document.getElementById('keySettings').addEventListener('click', (e) => {
      if (blocked() || dlg.open) return;
      // Pointer users return to the timeline, even when Space is no longer bound.
      if (e.detail) e.currentTarget.blur();
      draft = structuredClone(active);
      filter = '全部';
      search.value = '';
      showRows();
      dlg.showModal();
      rows.scrollTop = 0;
    });
    titles();
    document.addEventListener(
      'compositionstart',
      () => {
        composing = true;
      },
      true
    );
    document.addEventListener(
      'compositionend',
      () => {
        composing = false;
      },
      true
    );
    window.addEventListener('blur', () => {
      composing = false;
    });
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.defaultPrevented || e.isComposing || composing || e.keyCode === 229 || e.key === 'Process')
          return;
        if (dlg.open) {
          if (!recording) return;
          if (e.key === 'Tab') return stop();
          e.preventDefault();
          e.stopImmediatePropagation();
          if (e.repeat || modifiers.includes(e.key)) return;
          if (e.key === 'Escape') return stop();
          const value = chord(e);
          if (!value || reserved.has(value)) return message('该组合不可用，请换一个按键。', true);
          return assign(value);
        }
        if (blocked()) return;
        if (document.querySelector('dialog[open]')) {
          if (e.target.closest?.('#projectStart') && !document.getElementById('startOpen').hidden &&
              resolve(active, chord(e), e.target.matches('input')) === 'open') {
            e.preventDefault();
            document.getElementById('startOpen').click();
          }
          return;
        }
        if (e.target.matches?.('.trackLock') && (e.key === ' ' || e.key === 'Enter')) return;
        if (document.querySelector('select:open')) return;
        const editing = e.target.isContentEditable || e.target.matches?.('input,textarea,select,option');
        let id = resolve(active, chord(e), editing);
        if (!editing && e.key === 'Escape' && document.querySelector('main.large')) id = 'enlarge';
        if (!id) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat && !repeatable.has(id)) return;
        if (editing && id === 'undo' && cancelInputUndo()) return;
        if (editing) e.target.blur();
        run(id);
      },
      true
    );
  }
  if (typeof window !== 'undefined') window.Shortcuts = Object.freeze({ init, label });
  if (typeof module !== 'undefined') module.exports = { chord, defaults, loadKeys, resolve };
})();
