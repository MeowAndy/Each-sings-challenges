'use strict';

// Locks belong to the person, harmony or caption, never a transient row id.
// They protect the timeline, not playback, rendering, or independent artwork.
const TrackLocks = (() => {
  function warning(i) {
    note('「' + display(i) + '」轨道已锁定，点击轨道左侧的小锁即可解锁。');
  }
  function toggle(i) {
    if (working || drag || focusItem || TrackHeights.busy() || !ready) return;
    document.activeElement?.blur();
    Timing.finish();
    remember();
    rowInfo(i).locked = !locked(i);
    if (locked(i)) {
      Group.exclude(i);
      ClipSelection.exclude(i);
      if (row === i) {
        marker = null;
        idx = -1;
        localType = false;
      }
    }
    sync();
    drawRows(true);
    paint(true);
    note('「' + display(i) + '」' + (locked(i) ? '已锁定，批量操作将跳过此轨。' : '已解锁。'));
  }
  function decorate(head, i) {
    const control = el('span', 'trackLock');
    control.setAttribute('role', 'button');
    control.tabIndex = 0;
    control.onclick = (e) => {
      e.stopPropagation();
      toggle(i);
    };
    control.onkeydown = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) toggle(i);
    };
    head.prepend(control);
  }
  function render() {
    for (const i of allRows()) {
      const head = $('head' + i);
      const control = head.querySelector('.trackLock');
      const on = locked(i);
      head.classList.toggle('locked', on);
      $('lane' + i).classList.toggle('locked', on);
      control.dataset.icon = on ? 'locked' : 'unlocked';
      control.title = (on ? '解锁' : '锁定') + '「' + display(i) + '」的时间轴';
      control.setAttribute('aria-label', control.title);
      control.setAttribute('aria-pressed', String(on));
      const check = head.querySelector('.batchCheck');
      if (check) check.disabled = on;
    }
    const block = locked(row);
    $('a').disabled = $('b').disabled = block || ClipSelection.enabled();
    $('mark').disabled = block || ClipSelection.enabled();
    $('importLrc').disabled = locked(lyricRow());
    $('inheritLyric').disabled = locked(lyricRow());
    $('words').disabled = !isLyricRow(row) || !selected() || block;
    if (block) {
      $('addInterval').disabled = $('drop').disabled = true;
      $('timeStatus').textContent = '轨道已锁定';
    }
  }
  return { decorate, render, warning };
})();
