'use strict';

// UI-only overlays. Neither the waveform nor the edit handles are drawn on the
// stage canvas, which is also used to build the video.
const TimelineUI = (() => {
  const byId = (id) => document.getElementById(id);
  const scroll = byId('scroll');
  const cursor = byId('cursor');
  const headTime = cursor.querySelector('.headTime');
  const time = byId('time');
  const wave = byId('wave');
  const mini = byId('miniAudio');
  const base = byId('waveBase');
  const heard = byId('wavePlayed');
  let width = 0;
  let step = 1;
  let ticks = [];
  let hidden = new Set();
  let playheadX = 0;
  let badgeWidth = 0;
  let lastScroll = 0;
  let lastPeaks;

  function pinTime() {
    const left = scroll.scrollLeft;
    lastScroll = left;
    const end = left + scroll.clientWidth;
    const half = badgeWidth / 2;
    const center = Model.clamp(playheadX, left + half, end - half);
    // When the user scrolls away from playback, leave the playhead offscreen.
    headTime.hidden = playheadX < left - 1 || playheadX > end + 1;
    if (!headTime.hidden) headTime.style.left = center - playheadX + 'px';
    const obscured = new Set();
    if (!headTime.hidden) {
      const i = Math.floor(center / step);
      for (let j = Math.max(0, i - 2); j < Math.min(ticks.length, i + 3); j++) {
        const tick = ticks[j];
        if (tick.right + 4 > center - half && tick.left - 4 < center + half) obscured.add(tick.el);
      }
    }
    for (const node of hidden) if (!obscured.has(node)) node.classList.remove('intersect');
    for (const node of obscured) if (!hidden.has(node)) node.classList.add('intersect');
    hidden = obscured;
  }

  scroll.addEventListener('scroll', () => {
    if (lastScroll !== scroll.scrollLeft) pinTime();
  });

  function position(seconds, duration) {
    const label = Model.fmt(seconds, 2);
    const ratio = seconds / duration;
    playheadX = width * ratio;
    cursor.style.left = ratio * 100 + '%';
    heard.style.clipPath = 'inset(0 ' + (1 - ratio) * 100 + '% 0 0)';
    const minute = label.slice(0, -3);
    if (time.firstChild.textContent !== minute) time.firstChild.textContent = minute;
    time.lastChild.textContent = label.slice(-3);
    headTime.textContent = label;
    pinTime();
  }

  function miniPeaks(peaks) {
    if (lastPeaks === peaks) return;
    lastPeaks = peaks;
    mini.replaceChildren();
    mini.hidden = !peaks?.length;
    if (mini.hidden) return;
    const bars = 16;
    for (let i = 0; i < bars; i++) {
      const bar = document.createElement('i');
      let sum = 0;
      const start = Math.floor((i * peaks.length) / bars);
      const end = Math.floor(((i + 1) * peaks.length) / bars);
      for (let j = start; j < end; j++) sum += peaks[j] ** 2;
      const rms = Math.sqrt(sum / Math.max(1, end - start));
      bar.style.height = Math.max(2, Math.min(32, rms * 41)) + 'px';
      mini.append(bar);
    }
  }

  // Pre-render two layers just on zoom, resize, theme or source changes. During
  // playback only the clip edge changes, even on long or highly zoomed songs.
  function waveform(media, duration) {
    const h = wave.clientHeight;
    if (!width || !h) return;
    const style = getComputedStyle(wave);
    const peaks = media?.peaks;
    miniPeaks(peaks);
    const length = media ? (width * media.duration) / duration : width;
    const scale = Math.min(Math.max(1, devicePixelRatio), 16384 / width);
    base.width = heard.width = Math.ceil(width * scale);
    base.height = heard.height = Math.ceil(h * Math.min(2, devicePixelRatio));
    const ctx = base.getContext('2d');
    ctx.fillStyle = style.getPropertyValue('--wave-color');
    ctx.scale(base.width / width, base.height / h);
    if (peaks?.length) {
      const stride = Math.max(3, 2 / scale);
      const barWidth = stride * 0.61;
      ctx.beginPath();
      for (let x = 0; x < Math.min(width, length); x += stride) {
        const first = Math.floor((x * peaks.length) / length);
        const last = Math.min(peaks.length, Math.ceil(((x + stride) * peaks.length) / length));
        let peak = 0;
        for (let j = first; j < last; j++) peak = Math.max(peak, peaks[j]);
        const barHeight = Math.max(1, Math.min(h - 3, peak * h));
        ctx.roundRect(x, (h - barHeight) / 2, barWidth, barHeight, 1);
      }
      ctx.fill();
    } else {
      ctx.fillRect(0, Math.floor(h / 2), width, 1);
    }
    const past = heard.getContext('2d');
    past.drawImage(base, 0, 0);
    past.globalCompositeOperation = 'source-in';
    past.fillStyle = style.getPropertyValue('--heard');
    past.fillRect(0, 0, heard.width, heard.height);
  }

  function ruler(media, duration, seconds, spacing) {
    width = byId('tracks').clientWidth;
    step = Math.max(1, spacing);
    ticks = Array.from(byId('scale').children, (el) => {
      const w = el.offsetWidth;
      const x = el.offsetLeft;
      const start = !el.previousElementSibling ? 5 : !el.nextElementSibling ? x - w - 4 : x - w / 2;
      return { el, left: start, right: start + w };
    });
    hidden.clear();
    badgeWidth = 68 + 7 * (Model.fmt(duration, 2).length - 8);
    headTime.style.width = badgeWidth + 'px';
    byId('end').textContent = '/ ' + Model.fmt(duration, 2);
    waveform(media, duration);
    Workspace.refreshControl(byId('zoom'));
    byId('lessZoom').disabled = +byId('zoom').value <= 1;
    byId('moreZoom').disabled = +byId('zoom').value >= +byId('zoom').max;
    position(seconds, duration);
  }

  function now(current, cover) {
    const target = byId('now');
    target.classList.toggle('none', !current.length && !cover);
    if (cover || !current.length) {
      const inactive = count() ? '全部蒙灰' : '';
      target.title = target.textContent = !cover
        ? inactive
        : cover.side === 'intro'
          ? '片头'
          : cover.black === 1
            ? '黑场'
            : '片尾';
      return;
    }
    target.title = '正在亮起　' + current.map(display).join('、');
    const title = document.createElement('span');
    title.className = 'onNow';
    title.textContent = '正在亮起';
    target.replaceChildren(title);
    for (const i of current.slice(0, 4)) {
      const item = document.createElement('span');
      item.className = 'playingFace' + (isHarmony(i) ? ' harmFace' : '');
      const name = document.createElement('span');
      name.textContent = display(i);
      item.append(
        byId('head' + i)
          .querySelector('img')
          .cloneNode(),
        name
      );
      target.append(item);
    }
    if (current.length > 4) {
      const more = document.createElement('span');
      more.className = 'moreNow';
      more.textContent = '+' + (current.length - 4);
      target.append(more);
    }
  }
  return { ruler, position, now, waveform };
})();
