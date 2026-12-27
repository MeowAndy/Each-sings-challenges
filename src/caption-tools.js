'use strict';

// Both inspectors edit the same backing layer. Only the lyric inspector
// changes the active caption track; a shared band never belongs to one cue.
const CaptionTools = (() => {
  const panels = ['band', 'sceneBand'];
  function syncBand() {
    const band = p.band;
    const on = band.opacity > 0;
    const kind = band.image ? '图片' : band.color === '#ffffff' ? '白底' : '色块';
    for (const text of $$('.bandState')) text.textContent = on ? kind + ' · ' + band.opacity + '%' : '未开启';
    for (const id of panels) {
      const toggle = $(id + 'Toggle');
      toggle.textContent = (on ? '关闭' : '开启') + kind;
      toggle.setAttribute('aria-pressed', String(on));
      $(id + 'Full').checked = band.fullWidth;
      $(id + 'Photo').textContent = band.image ? '换图片' : '用图片';
      $(id + 'White').disabled = on && !band.image && band.color === '#ffffff';
      const root = $(id + 'Styles');
      root.classList.toggle('isFull', band.fullWidth);
      for (const key of ['w', 'x']) $(id + 'Styles-' + key).disabled = band.fullWidth;
      $(id + 'Styles-color').closest('label').hidden = !!band.image;
      if (id === 'sceneBand') root.hidden = !on;
    }
  }
  function syncTracks() {
    const chooser = $('lyricTrack');
    const n = lyricCount();
    while (chooser.length > n) chooser.remove(chooser.length - 1);
    for (let i = 0; i < n; i++) {
      const id = count() + i;
      const style = lyricStyle(i);
      const name = display(id);
      const header = $('head' + id);
      const prefix = n === 1 && name === '主唱' ? '歌词' : name;
      header.querySelector('b').textContent = prefix + (style.hidden ? ' · 隐藏' : '');
      header.title = '歌词 ' + (i + 1) + ' · ' + name + (style.hidden ? '（未显示）' : '');
      header.classList.toggle('mutedLyric', style.hidden);
      $('lane' + id).classList.toggle('mutedLyric', style.hidden);
      const label = (i + 1) + ' · ' + name + (style.hidden ? '（已隐藏）' : '');
      if (!chooser.options[i]) chooser.add(new Option(label, String(i)));
      else if (chooser.options[i].text !== label) chooser.options[i].text = label;
    }
    chooser.value = String(lyricIndex);
    $('lyricTrackName').value = lyricStyle().trackName;
    $('showLyricTrack').checked = !lyricStyle().hidden;
    $('removeLyricTrack').disabled = n === 1 || locked(lyricRow());
    $('removeLyricTrack').title = n === 1 ? '请至少保留一条歌词轨' : '删除当前歌词轨及其歌词';
    $('addLyricTrack').disabled = n >= Model.MAX_LYRIC_TRACKS;
    $('addLyricTrack').title = '添加歌词轨（' + n + ' / ' + Model.MAX_LYRIC_TRACKS + '）';
    $('importLrc').title = '只导入到「' + display(lyricRow()) + '」';
    $('arrangeLyrics').textContent = n > 1 ? '多轨沿画面上下均分' : '歌词移到画面中央';
    $('lyricPlacement').hidden = n < 2;
    if (n < 2) showPositions(false);
  }
  function showPositions(on) {
    $('lyricPlacementPanel').hidden = !on;
    $('lyricPlacement').setAttribute('aria-expanded', String(on));
    if (on) syncPosition();
  }
  function syncPosition() {
    if ($('lyricPlacementPanel').hidden) return;
    const style = lyricTarget('x');
    const solo = style !== lyricStyle();
    $('placementScope').textContent = solo ? '本句位置' : '本轨位置';
    $('placementXY').textContent = 'X ' + Number(style.x.toFixed(1)) + '%　Y ' + Number(style.y.toFixed(1)) + '%';
    for (const button of $('lyricPositions').children)
      button.setAttribute('aria-pressed', String(
        Math.abs(+button.dataset.x - style.x) < 0.2 && Math.abs(+button.dataset.y - style.y) < 0.2
      ));
  }
  function initPositions() {
    $('lyricPlacement').onclick = () => showPositions($('lyricPlacementPanel').hidden);
    const labels = ['左上', '上方', '右上', '左侧', '居中', '右侧', '左下', '下方', '右下'];
    const coords = [18, 50, 82];
    for (const [i, label] of labels.entries()) {
      const button = el('button');
      const x = coords[i % 3], y = coords[Math.floor(i / 3)];
      button.textContent = label;
      button.dataset.x = x;
      button.dataset.y = y;
      button.onclick = () => {
        if (working || drag || focusItem) return;
        const target = lyricTarget('x');
        if (target.x === x && target.y === y && (target.align === 'center' || target.freeX)) return;
        pause();
        remember();
        Object.assign(target, { x, y, freeX: true });
        selectedLayer = 'lyric';
        for (const update of bindings) update();
        paint(true);
      };
      $('lyricPositions').append(button);
    }
  }
  function changeBand(fn) {
    remember();
    fn(p.band);
    selectedLayer = 'band';
    for (const update of bindings) update();
    syncBand();
    paint(true);
  }
  function initBand(id) {
    const panel = $(id + 'Actions');
    panel.innerHTML =
      '<div class="row"><button class="bandToggle" data-icon="layers-intersect"></button>' +
      '<label class="trackOption"><input type="checkbox" />横跨全宽</label></div>' +
      '<div class="pair"><button data-icon="photo"></button><button data-icon="restore">恢复白底</button></div>';
    const [toggle, full, photo, white] = panel.querySelectorAll('button,input');
    toggle.id = id + 'Toggle';
    full.id = id + 'Full';
    photo.id = id + 'Photo';
    white.id = id + 'White';
    full.title = '贴齐视频左右边缘。取消后可调整宽度和水平位置';
    toggle.onclick = () => changeBand((b) => {
      if (b.opacity) {
        b.savedOpacity = b.opacity;
        b.opacity = 0;
      } else b.opacity = b.savedOpacity;
    });
    full.onchange = () => changeBand((b) => {
      b.fullWidth = full.checked;
      if (b.fullWidth && !b.opacity) b.opacity = b.savedOpacity;
    });
    photo.onclick = () => pickImage('band');
    white.onclick = () => changeBand((b) => {
      b.color = '#ffffff';
      b.image = '';
      if (!b.opacity) b.opacity = b.savedOpacity;
    });
  }
  function switchTrack(index) {
    Group.reset();
    ClipSelection.reset();
    lyricIndex = index;
    row = lyricRow();
    idx = -1;
    marker = null;
    buildTracks();
    selectRow(row);
    ruler();
  }
  function init() {
    panels.forEach(initBand);
    initPositions();
    bindings.push(syncPosition);
    $('lyricTrack').onchange = (e) => selectRow(count() + +e.target.value);
    $('trackSettings').onclick = () => {
      const settings = $('lyricTrackSettings');
      settings.hidden = !settings.hidden;
      $('trackSettings').setAttribute('aria-expanded', String(!settings.hidden));
    };
    trackInput($('lyricTrackName'), (name) => {
      lyricStyle().trackName = name;
      syncTracks();
    });
    $('showLyricTrack').onchange = (e) => {
      remember();
      lyricStyle().hidden = !e.target.checked;
      syncTracks();
      paint(true);
    };
    action('addLyricTrack', () => {
      if (lyricCount() >= Model.MAX_LYRIC_TRACKS) return;
      pause();
      remember();
      switchTrack(Model.addLyricTrack(p));
      note('已添加「' + display(row) + '」。拖动金色框内任意位置即可移动整轨。');
    });
    action('removeLyricTrack', async () => {
      if (lyricCount() < 2 || locked(lyricRow())) return;
      const n = listFor(lyricRow()).length;
      if (n && !await Prompts.confirm({
        icon: 'trash', danger: true, title: '删除「' + display(lyricRow()) + '」歌词轨？',
        message: '该轨的 ' + n + ' 句歌词和独立样式将一起移除。',
        hint: '其他轨道不变，可以撤销。', ok: '删除本轨',
      })) return;
      pause();
      remember();
      Model.removeLyricTrack(p, lyricIndex);
      switchTrack(Math.min(lyricIndex, lyricCount() - 1));
    });
    action('arrangeLyrics', () => {
      remember();
      Model.arrangeLyrics(p);
      selectedLayer = 'lyric';
      for (const update of bindings) update();
      paint(true);
      note(lyricCount() > 1 ? '已在整个画面内均分歌词轨，白底不变。' : '歌词已移到画面中央。');
    });
  }
  return { init, syncBand, syncTracks, syncPosition };
})();
