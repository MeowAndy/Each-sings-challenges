'use strict';

// The workspace is local to this computer. It is intentionally independent of
// the project model, undo history, snapshots and the video renderer.
const Workspace = (() => {
  const themeKey = 'each-sings.appearance.v1';
  const root = document.documentElement;
  const get = (id) => document.getElementById(id);
  try {
    root.dataset.style = localStorage.getItem(themeKey) === 'night' ? 'night' : 'day';
  } catch {
    root.dataset.style = 'day';
  }

  function themeLabel() {
    const day = root.dataset.style === 'day';
    const button = get('theme');
    button.dataset.icon = day ? 'moon' : 'sun';
    button.title = day ? '切换到深色界面' : '切换到浅色界面';
    button.setAttribute('aria-label', button.title);
  }

  function fileMenu() {
    const toggle = get('files');
    const menu = get('fileMenu');
    const items = Array.from(menu.children);
    function close(restore = false) {
      menu.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      if (restore) toggle.focus({ preventScroll: true });
    }
    function open(index) {
      for (const item of items) item.dataset.keys = Shortcuts.label(item.id);
      menu.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      items.at(index).focus({ preventScroll: true });
    }
    toggle.onclick = () => (menu.hidden ? open(0) : close(true));
    menu.addEventListener('click', () => close(true), true);
    const outside = (e) => {
      if (!menu.hidden && !toggle.parentElement.contains(e.target)) close();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    window.addEventListener('blur', () => close());
    // Handle navigation before timeline shortcuts. Esc here only closes the menu.
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.isComposing) return;
        const key = e.key;
        if (menu.hidden) {
          if (e.target !== toggle || !['ArrowDown', 'ArrowUp'].includes(key)) return;
          open(key === 'ArrowDown' ? 0 : -1);
        } else if (key === 'Escape' || key === 'Tab') {
          close(true);
          if (key === 'Tab') return;
        } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
          const index = items.indexOf(document.activeElement);
          open(
            key === 'Home' ? 0 : key === 'End' ? -1 : (index + (key === 'ArrowDown' ? 1 : -1)) % items.length
          );
        } else if (key === ' ' || key === 'Enter') {
          document.activeElement.click();
        } else {
          if (!['Shift', 'Alt', 'Control', 'Meta'].includes(key)) close();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      },
      true
    );
  }

  // Keep the title centered on wide screens. Only yield space when the toolbar
  // or the title itself would collide at a narrow window size.
  function positionTitle() {
    const title = get('projectText');
    const nav = document.querySelector('nav');
    const adjust = () => {
      const start = nav.getBoundingClientRect().right + 12;
      const end = get('theme').getBoundingClientRect().left - 12;
      const width = Math.max(0, Math.min(440, end - start));
      title.style.maxWidth = width + 'px';
      const half = title.getBoundingClientRect().width / 2;
      title.style.left = Math.max(start + half, Math.min(innerWidth / 2, end - half)) + 'px';
    };
    const observer = new ResizeObserver(adjust);
    for (const node of [nav, title, get('theme'), document.querySelector('header')]) observer.observe(node);
    adjust();
  }

  function refreshControl(input) {
    if (input.type === 'range') {
      const min = Number(input.min || 0);
      const max = Number(input.max || 100);
      const pct = (100 * (input.valueAsNumber - min)) / Math.max(max - min, 0.001);
      input.style.setProperty('--pct', pct + '%');
    } else if (input.type === 'color' && input.parentElement.classList.contains('simple')) {
      input.parentElement.dataset.hex = input.value.toUpperCase();
    }
  }

  // The UI can show centiseconds while retaining the full millisecond value.
  function timeCode(seconds) {
    return Model.fmt(seconds, Math.round(seconds * 1000) % 10 ? 3 : 2);
  }
  function parseTime(value) {
    const source = value
      .trim()
      .replace('：', ':')
      .replace(/[。，,]/, '.');
    const parts = source.split(':');
    if (parts.length > 2 || !/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(parts.at(-1))) return NaN;
    const seconds = Number(parts.at(-1));
    if (parts.length === 1) return seconds;
    if (!/^\d+$/.test(parts[0]) || seconds >= 60) return NaN;
    return Model.round(Number(parts[0]) * 60 + seconds);
  }
  function timeFields(duration) {
    for (const input of document.querySelectorAll('.timeCode')) {
      const edge = input.id === 'a' || input.id === 'b';
      input.title = '输入秒数或分:秒，上下键微调 0.001 秒。\n滚轮每格 0.1 秒，Shift 1 秒，Alt 0.01 秒。' +
        (edge ? '\n已有区间实时生效，Esc 取消本次调整。空白处按回车添加。' : '回车应用，Esc 取消。');
      input.spellcheck = false;
      input.autocomplete = 'off';
      let last;
      input.addEventListener('focus', () => {
        last = input.value;
        if (edge) Timing.begin();
        input.select();
      });
      input.addEventListener('input', (event) => {
        if (event.isComposing) return;
        if (edge) Timing.change(input.id);
        else input.setAttribute('aria-invalid', !Number.isFinite(parseTime(input.value)));
      });
      if (edge) input.addEventListener('compositionend', () => {
        if (document.activeElement === input) Timing.change(input.id);
      });
      input.addEventListener('blur', (event) => {
        if (edge) {
          if (event.relatedTarget?.matches('#a, #b')) {
            const value = parseTime(input.value);
            if (Number.isFinite(value)) input.value = timeCode(value);
          } else Timing.finish();
          return;
        }
        const value = parseTime(input.value);
        if (Number.isFinite(value)) input.value = timeCode(value);
        input.removeAttribute('aria-invalid');
      });
      input.addEventListener('keydown', (event) => {
        if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          if (edge && event.key === 'Enter' && input.getAttribute('aria-invalid') === 'true') return;
          const add = edge && event.key === 'Enter' && !get('addInterval').hidden && !get('addInterval').disabled;
          if (event.key === 'Escape') {
            if (edge) Timing.finish(true);
            else input.value = last;
          }
          input.blur();
          if (add) get('addInterval').click();
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const jump = (event.shiftKey ? 1 : 0.001) * (event.key === 'ArrowUp' ? 1 : -1);
          stepTime(input, jump, duration);
        }
      });
    }
  }
  function setSpan(a, b) {
    get('a').value = timeCode(a);
    get('b').value = timeCode(b);
    get('measure').textContent = Model.round(b - a) + ' 秒';
  }

  const wheelStep = (e) => (e.shiftKey ? 1 : e.altKey ? 0.01 : 0.1);
  function stepTime(input, delta, duration) {
    // Focus first so that an outstanding edit to the project duration commits
    // before we read the limits or save the field's value for Escape.
    input.focus({ preventScroll: true });
    const current = parseTime(input.value);
    let min = 0.1, max = 86400;
    if (input.id === 'a') {
      min = 0;
      max = Math.min(duration(), parseTime(get('b').value)) - 0.001;
    } else if (input.id === 'b') {
      min = parseTime(get('a').value) + 0.001;
      max = duration();
    }
    if (input.id !== 'duration') [min, max] = Timing.limits(input.id, min, max);
    if (!Number.isFinite(current + min + max) || min > max) return;
    const next = Model.round(Model.clamp(current + delta, min, max));
    if (current === next) return;
    input.value = timeCode(next);
    input.select();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function wheelTarget(target) {
    const output = target.closest('output');
    if (output) return get(output.htmlFor[0]);
    if (target.matches('label[data-hex]')) return target.querySelector('input[type=color]');
    if (target.closest('#volumeReset')) return get('volume');
    if (target.closest('#zoomBox')) return get('zoom');
    return target.closest('input:is([type=range],[type=number],[type=color],.timeCode), select, #time');
  }
  function stepOption(input, direction) {
    const options = input.options;
    for (let i = input.selectedIndex + direction; i >= 0 && i < options.length; i += direction) {
      if (options[i].matches(':disabled, [hidden], [aria-haspopup="dialog"]')) continue;
      input.selectedIndex = i;
      return;
    }
  }
  function stepColor(input, delta) {
    input.value = input.value.replace(/[0-9a-f]{2}/gi, (channel) =>
      Model.clamp(parseInt(channel, 16) + delta, 0, 255).toString(16).padStart(2, '0')
    );
  }
  function wheelControls({ duration, blocked, seekBy }) {
    let previous, lastTime, remainder = 0;
    function adjust(event) {
      // Chromium can report Shift + wheel as horizontal scrolling.
      const delta = event.deltaY || (event.shiftKey && event.deltaX);
      if (!delta || event.defaultPrevented || event.ctrlKey || event.metaKey || event.buttons) return;
      const input = wheelTarget(event.target);
      if (!input || input.matches(':disabled') || input.readOnly || document.querySelector('select:open')) return;
      event.preventDefault();
      if (blocked()) return;
      const direction = -Math.sign(delta);
      // A mouse notch acts immediately. Accumulate finer trackpad motion only
      // within the same control and gesture, never across two parameters.
      if (input !== previous || event.timeStamp - lastTime > 160 || Math.abs(delta) >= 40 ||
          event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) {
        remainder = 0;
      } else {
        remainder += delta;
        lastTime = event.timeStamp;
        if (Math.abs(remainder) < 40) return;
        remainder %= 40;
      }
      previous = input;
      lastTime = event.timeStamp;
      if (!input.matches('#a, #b') && document.activeElement?.matches('#a, #b')) document.activeElement.blur();
      if (input.id === 'time') return seekBy(direction * wheelStep(event));
      if (input.classList.contains('timeCode')) return stepTime(input, direction * wheelStep(event), duration);

      const before = input.value;
      if (input.tagName === 'SELECT') {
        stepOption(input, -direction);
      } else if (input.type === 'color') {
        stepColor(input, direction * (event.shiftKey ? 25 : event.altKey ? 1 : 5));
      } else {
        if (!Number.isFinite(input.valueAsNumber)) return;
        const scrub = input.id === 'fxTime' || input.id === 'coverSeek';
        const scale = scrub && !event.altKey ? 10 : 1;
        const ticks = scale * (event.shiftKey ? 10 : 1);
        if (direction > 0) input.stepUp(ticks);
        else input.stepDown(ticks);
      }
      if (input.value === before) return;
      // Reuse the same view, validation and live-preview paths as a drag or
      // native selection. Only the editor's undo grouping needs the source.
      for (const type of ['input', 'change']) {
        input.dispatchEvent(new CustomEvent(type, { bubbles: true, detail: 'wheel' }));
      }
    }
    document.addEventListener('wheel', adjust, { passive: false });
  }

  function init(options) {
    themeLabel();
    get('theme').onclick = () => {
      root.dataset.style = root.dataset.style === 'day' ? 'night' : 'day';
      try {
        localStorage.setItem(themeKey, root.dataset.style);
      } catch {
        note('当前无法保存主题偏好，本次切换仍然有效。');
      }
      themeLabel();
      options.onTheme();
    };
    fileMenu();
    positionTitle();
    timeFields(options.duration);
    wheelControls(options);
    document.addEventListener('input', (e) => refreshControl(e.target), true);
  }
  return { init, refreshControl, timeCode, parseTime, setSpan };
})();
