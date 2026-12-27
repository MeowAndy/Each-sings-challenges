'use strict';
// Keep both cards in one draft. Editing, previewing and cancelling never alter
// the original project, its audio timing, or its undo stack.
const CoverEditor = (() => {
  const id = (name) => document.getElementById(name);
  const dialog = id('coverDlg'),
    canvas = id('coverPreview');
  const { clamp, fmt, round } = Model;
  const names = { intro: '片头', outro: '片尾' };
  const lines = ['title', 'subtitle'];
  const labelFor = (line) => view.side === 'intro'
    ? line === 'title' ? '片头歌名' : '片头歌手名单'
    : line === 'title' ? '片尾标题' : '片尾寄语';
  const matches = (card, changes) => Object.keys(changes).every((key) =>
    key === 'titleStyle' || key === 'subtitleStyle'
      ? JSON.stringify(card[key]) === JSON.stringify(changes[key])
      : card[key] === changes[key]);
  const fields = [
    'duration',
    'fade',
    'fadeIn',
    'fadeBlack',
    'titleSize',
    'subtitleSize',
    'hideLyrics',
    'blur',
    'opacity',
    'color',
    'subtitleColor',
    'shade',
    'ornament',
  ];
  const field = (key) => id('cover' + key[0].toUpperCase() + key.slice(1));
  let view, frame, drag;
  const current = () => view.draft[view.side];
  const percent = (x) => (100 * x).toFixed(4) + '%';

  // Keep audio and lyrics together. Each bar is anchored to its end of the song.
  function ruler(project) {
    const track = id('coverTrack');
    const enabled = project.intro.enabled || project.outro.enabled;
    track.hidden = id('coverTrackHead').hidden = !enabled;
    id('editCovers').classList.toggle('enabled', enabled);
    id('rail').classList.toggle('hasCovers', enabled);
    if (!enabled) return;
    let free = track.clientWidth;
    for (const side of Object.keys(names)) {
      const time = Model.coverTiming(project, side);
      const bar = field(side + 'Bar');
      bar.hidden = !time;
      track.style.setProperty('--' + side, time ? percent((time.b - time.a) / project.duration) : '0%');
      if (!time) continue;
      const length = time.b - time.a;
      const width = (track.clientWidth * length) / project.duration;
      const label = names[side] + ' ' + Number(length.toFixed(2)) + ' 秒';
      bar.querySelector('span').textContent = width > 100 ? label : width > 42 ? names[side] : '';
      bar.title = label + '　' + fmt(time.a, 2) + ' – ' + fmt(time.b, 2) + '　点击编辑，拖动调整时长';
      bar.setAttribute('aria-label', label + '，点击编辑');
      bar.style.setProperty('--start', percent(time.fadeIn / length));
      bar.style.setProperty('--finish', percent(1 - (time.hold + time.fade) / length));
      free -= width;
    }
    id('coverTrackTip').hidden = free < 240;
    track.classList.toggle('showEdgeLabels', free > 130);
  }
  function resize(original, side, delta) {
    const intro = side === 'intro',
      other = intro ? 'outro' : 'intro';
    const span = Model.coverTiming(original, side);
    const opposite = Model.coverTiming(original, other);
    // Start at the displayed boundary, even when a short song forced both cards to fit.
    const seconds = (n) => Math.round(n * 10) / 10;
    const reserve = opposite ? Math.max(0.1, Math.floor((opposite.b - opposite.a) * 10 + 1e-8) / 10) : 0;
    const limit = Math.min(120, Math.floor((original.duration - reserve) * 10 + 1e-8) / 10);
    if (limit < 0.1) return null;
    const length = span.b - span.a;
    const duration = clamp(seconds(length + (intro ? delta : -delta)), 0.1, limit);
    if (duration === seconds(length)) return original;
    const project = { ...original, [side]: { ...original[side], duration } };
    if (opposite && original[other].duration > reserve)
      project[other] = { ...original[other], duration: reserve };
    return project;
  }
  function stop() {
    if (frame != null) {
      cancelAnimationFrame(frame);
      frame = null;
      view?.media?.player.pause();
    }
    id('coverPlay').textContent = '播放预览';
    id('coverPlay').dataset.icon = 'player-play';
  }
  function draw(time) {
    const { preview, timing, side } = view;
    view.time = clamp(time, timing.a, timing.b);
    Stage.draw(canvas, preview, view.time);
    const progress = (view.time - timing.a) / (timing.b - timing.a);
    id('coverSeek').value = Math.round(progress * 1000);
    id('coverClock').textContent = fmt(view.time, 2);
    id('coverSeek').setAttribute('aria-valuetext', fmt(view.time, 2));
    const state = Model.coverAt(preview, view.time);
    const phase =
      state?.side !== side
        ? '合唱画面'
        : state.black === 1
          ? '黑场'
          : state.black > 0
            ? '渐黑'
            : state.alpha < 1
              ? side === 'intro'
                ? '渐隐'
                : '淡入'
              : '展示';
    id('coverState').textContent = current().enabled
      ? names[side] + ' · ' + phase
      : '试览中 · 修改后自动启用';
  }
  function preview() {
    stop();
    const { draft, side } = view;
    // An inactive card can be tried out before enabling it.
    view.preview = { ...draft, [side]: { ...current(), enabled: true } };
    const timing = (view.timing = Model.coverTiming(view.preview, side));
    const { a, b, fade, fadeIn, hold } = timing;
    const length = b - a;
    view.still = a + fadeIn + Math.max(0, length - fadeIn - fade - hold) / 2;
    if (Model.coverMotions(view.preview, side).length)
      view.still = Math.max(view.still, a + (length - hold) / 4);
    view.resume = false;
    id('coverRange').textContent = fmt(a, 2) + '  –  ' + fmt(b, 2);
    const end = b - hold - fade;
    const color = side === 'intro' ? '#70c8ad' : '#d2af72';
    id('coverPhases').style.background =
      'linear-gradient(to right,' +
      (fadeIn ? '#3a4647 0%,' : '') +
      color +
      ' ' +
      percent(fadeIn / length) +
      ', ' +
      color +
      ' ' +
      percent((end - a) / length) +
      ', #344041 ' +
      percent(1 - hold / length) +
      ')';
    const keepResult = side === 'outro' && !current().fadeBlack;
    const adjusted =
      Math.abs(length - current().duration) > 0.001 ||
      (!keepResult && Math.abs(fade - current().fade) > 0.001) ||
      (side === 'outro' && Math.abs(fadeIn - current().fadeIn) > 0.001);
    const hint = id('coverTimingHint');
    hint.classList.toggle('adjusted', adjusted);
    const seconds = (n) => Number(n.toFixed(2)) + ' 秒';
    hint.textContent =
      (adjusted ? '时长已适配 · ' : '') +
      (side === 'outro' ? '淡入 ' + seconds(fadeIn) + ' → ' : '') +
      '展示 ' +
      seconds(Math.max(0, end - a - fadeIn)) +
      ' → ' +
      (keepResult
        ? '保留到结束'
        : (side === 'intro' ? '渐隐 ' : '渐黑 ') +
          seconds(fade) +
          (side === 'outro' ? ' → 黑场 ' + seconds(hold) : ' → 合唱画面'));
    id('coverFade').disabled = keepResult;
    id('coverFadeLabel').htmlFor = side === 'outro' ? 'coverFadeBlack' : 'coverFade';
    for (const key of Object.keys(names)) field(key).classList.toggle('enabled', draft[key].enabled);
    const enabled = Object.keys(names).filter((k) => draft[k].enabled);
    id('coverSummary').textContent = enabled.length
      ? enabled
          .map((k) => {
            const span = Model.coverTiming(draft, k);
            return names[k] + ' ' + seconds(span.b - span.a);
          })
          .join('  ·  ') + '　｜　视频总时长不变'
      : '两段均未启用，修改内容会自动启用当前段';
    id('coverEnabled').checked = current().enabled;
    for (const line of lines) {
      const fx = current()[line + 'Style']?.fx;
      field(line + 'Bold').setAttribute('aria-pressed', String(fx?.weight === 800));
      field(line + 'Italic').setAttribute('aria-pressed', String(!!fx?.skew));
    }
    for (const key of ['autoTitle', 'autoNames'])
      field(key).setAttribute('aria-pressed', String(current()[key]));
    id('coverPickImage').textContent = current().image ? '替换图片' : '选择图片';
    id('coverClearImage').hidden = !current().image;
    id('coverBlurRow').hidden = !!current().image;
    id('coverBlur').disabled = current().opacity === 100;
    id('coverImageTip').textContent = view.loading
      ? '正在读取图片…'
      : current().image
        ? '图片将铺满画面。移除图片可恢复虚化背景。'
        : current().opacity === 100
          ? '已遮住合唱画面。降低蒙版浓度可显示虚化背景。'
          : current().hideLyrics
            ? '保留下方头像，歌词和底层随封面一起过渡。'
            : '头像和歌词在蒙版下继续播放，上方的文字保持清晰。';
    for (const key of ['titleSize', 'subtitleSize', 'opacity', 'blur']) {
      Workspace.refreshControl(field(key));
      field(key).nextElementSibling.textContent = current()[key] + '%';
    }
    for (const btn of id('coverResults').children)
      btn.setAttribute('aria-pressed', String(current().title === btn.textContent));
    draw(view.still);
  }
  function syncText() {
    const text = Model.coverText(view.draft, view.side);
    id('coverTitle').value = text.title;
    id('coverSubtitle').value = text.subtitle;
  }
  function fontChoice(key, family) {
    const sel = field(key);
    if (![...sel.options].some((o) => o.value === family)) {
      const label = [...id('textStyles-font').options].find((o) => o.value === family)?.text || '自定义字体';
      sel.add(new Option(label, family));
    }
    sel.value = family;
  }
  function select(side) {
    if (view.loading) return;
    stop();
    view.side = side;
    const intro = side === 'intro';
    id('coverIntro').setAttribute('aria-pressed', String(intro));
    id('coverOutro').setAttribute('aria-pressed', String(!intro));
    id('coverSwitchLabel').textContent = '启用' + names[side];
    id('coverReset').textContent = '重置' + names[side];
    id('coverTitleLabel').textContent = intro ? '歌名' : '片尾标题';
    id('coverSubtitleLabel').textContent = intro ? '歌手名单' : '片尾寄语';
    id('coverFadeLabel').textContent = intro ? '渐隐（秒）' : '渐黑（秒）';
    id('coverFade').setAttribute('aria-label', id('coverFadeLabel').textContent);
    id('coverInField').hidden = intro;
    id('coverFadeBlack').hidden = id('coverResults').hidden = intro;
    id('coverAutoNames').hidden = id('coverAutoTitle').hidden = !intro;
    syncText();
    const title = intro ? '歌名' : '标题', subtitle = intro ? '名单' : '寄语';
    id('coverTypeNote').textContent = names[side] + '文字独立设置，不影响正片歌词';
    id('coverFontLabel').textContent = title + '字体';
    id('coverTitleSizeLabel').textContent = title + '字号';
    id('coverSubtitleFontLabel').textContent = subtitle + '字体';
    id('coverSubtitleSizeLabel').textContent = subtitle + '字号';
    id('coverLibrary').title = title + '字体库';
    id('coverSubtitleLibrary').title = subtitle + '字体库';
    for (const line of lines) {
      for (const action of ['Bold', 'Italic', 'Effects', 'Art']) {
        const button = field(line + action);
        button.title = labelFor(line) + ' · ' + button.textContent;
        button.setAttribute('aria-label', labelFor(line) + button.textContent);
      }
    }
    fontChoice('font', current().font);
    fontChoice('subtitleFont', current().subtitleFont);
    for (const key of fields) {
      const input = field(key);
      if (input.type === 'checkbox') input.checked = current()[key];
      else input.value = current()[key];
    }
    preview();
    dialog.querySelector('.coverForm').scrollTop = 0;
  }
  function edit(changes) {
    Object.assign(current(), { enabled: true }, changes);
    preview();
  }
  id('coverIntro').onclick = () => select('intro');
  id('coverOutro').onclick = () => select('outro');
  id('coverEnabled').onchange = (e) => edit({ enabled: e.target.checked });
  for (const key of fields) {
    const f = field(key);
    f.oninput = () => {
      if (f.type === 'number' && !f.validity.valid) return;
      if (f.type === 'number' && f.value === '') return;
      const value = f.type === 'checkbox' ? f.checked : f.type === 'color' ? f.value : f.valueAsNumber;
      edit({ [key]: value });
    };
    if (f.type === 'number')
      f.onchange = () => {
        const value = Number.isFinite(f.valueAsNumber)
          ? clamp(Math.round(f.valueAsNumber * 10) / 10, +f.min, +f.max)
          : current()[key];
        f.value = value;
        if (current()[key] !== value) edit({ [key]: value });
      };
    if (f.type === 'number')
      f.onblur = () => {
        if (view) f.value = current()[key];
      };
  }
  for (const [key, auto] of [
    ['title', 'autoTitle'],
    ['subtitle', 'autoNames'],
  ]) {
    const text = field(key);
    text.oninput = () => edit({ [auto]: false, [key]: text.value.slice(0, text.maxLength) });
    field(auto).onclick = () => {
      const on = !current()[auto];
      edit(
        on
          ? { [auto]: true }
          : { [auto]: false, [key]: current()[key] || text.value.slice(0, text.maxLength) }
      );
      syncText();
    };
  }
  for (const btn of id('coverResults').children)
    btn.onclick = () => {
      edit({ title: btn.textContent, autoTitle: false });
      syncText();
    };
  function applyStyle(line, style) {
    const changes = Model.coverStylePatch(line, style);
    if (matches(current(), changes)) return;
    field(line === 'title' ? 'color' : 'subtitleColor').value = style.color;
    edit(changes);
  }
  // Toggling twice should restore a custom weight or slant (including a
  // negative angle from a preset), not replace it with a generic value.
  function quickStyle(line, key) {
    const style = Model.coverStyle(current(), line);
    const memory = view.quick[view.side][line] ??= {};
    if (key === 'weight') {
      if (style.fx.weight === 800) style.fx.weight = memory.weight ?? (line === 'title' ? 600 : 400);
      else {
        memory.weight = style.fx.weight;
        style.fx.weight = 800;
      }
    } else if (style.fx.skew) {
      memory.skew = style.fx.skew;
      style.fx.skew = 0;
    } else style.fx.skew = memory.skew ?? 12;
    applyStyle(line, style);
  }
  for (const line of lines) {
    field(line + 'Bold').onclick = () => quickStyle(line, 'weight');
    field(line + 'Italic').onclick = () => quickStyle(line, 'skew');
    for (const action of ['Effects', 'Art']) {
      field(line + action).onclick = () => {
        stop();
        LyricEffects.openCover({
          project: view.preview, side: view.side, line, label: labelFor(line),
          art: action === 'Art', still: view.still,
          apply(style) {
            const old = Model.coverStyle(current(), line).fx;
            const memory = view.quick[view.side][line];
            if (memory) for (const k of ['weight', 'skew']) if (style.fx[k] !== old[k]) delete memory[k];
            applyStyle(line, style);
          },
        });
      };
    }
  }
  for (const [key, button, line] of [
    ['font', 'coverLibrary', 'title'], ['subtitleFont', 'coverSubtitleLibrary', 'subtitle'],
  ]) {
    field(key).oninput = (e) => edit({ [key]: e.target.value });
    id(button).onclick = () => {
      stop();
      const sample = Model.coverText(view.draft, view.side);
      FontGallery.open({
        title: names[view.side] + id(button).title,
        family: current()[key],
        sample: (sample[line] || sample.title || sample.subtitle).split('\n')[0].slice(0, 20),
        apply(font) {
          fontChoice(key, font);
          edit({ [key]: font });
        },
      });
    };
  }
  id('coverPickImage').onclick = () => {
    stop();
    id('coverFile').click();
  };
  function imageLoading(value) {
    view.loading = value;
    for (const name of [
      'coverApply',
      'coverPickImage',
      'coverClearImage',
      'coverIntro',
      'coverOutro',
      'coverReset',
    ])
      id(name).disabled = value;
  }
  id('coverFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !view || view.loading) return;
    const session = view,
      side = view.side;
    imageLoading(true);
    id('coverImageTip').textContent = '正在读取图片…';
    try {
      const image = await session.imageSource(file, true);
      if (view !== session) return;
      const { draft, project } = session;
      session.preparedImage = true;
      await Stage.prepare(
        { ...draft, [side]: { ...draft[side], image } },
        [project.intro.image, project.outro.image].filter(Boolean)
      );
      if (view !== session) return;
      if (!current().image && current().opacity === 100) current().opacity = 45;
      id('coverOpacity').value = current().opacity;
      imageLoading(false);
      edit({ image });
    } catch (error) {
      if (view === session) id('coverImageTip').textContent = error.message || '读取失败，请换一张图片。';
    } finally {
      if (view === session) imageLoading(false);
    }
  };
  id('coverClearImage').onclick = () => {
    const opacity = current().opacity === 100 ? Model.newCover(view.side).opacity : current().opacity;
    id('coverOpacity').value = opacity;
    edit({ image: '', opacity });
  };
  id('coverCenter').onclick = canvas.ondblclick = () => edit({ x: 50, y: 50 });
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 || view.loading) return;
    stop();
    const rect = canvas.getBoundingClientRect();
    drag = { left: e.clientX, top: e.clientY, rect, x: current().x, y: current().y };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    const x = drag.x + (100 * (e.clientX - drag.left)) / drag.rect.width;
    const y = drag.y + (100 * (e.clientY - drag.top)) / drag.rect.height;
    edit({ x: round(clamp(x, 0, 100)), y: round(clamp(y, 0, 100)) });
  };
  canvas.onlostpointercapture = () => {
    drag = null;
  };
  id('coverSeek').oninput = (e) => {
    stop();
    const { a, b } = view.timing;
    draw(a + ((b - a) * e.target.valueAsNumber) / 1000);
    view.resume = true;
  };
  id('coverPlay').onclick = () => {
    if (frame != null) {
      stop();
      view.resume = true;
      return;
    }
    const session = view;
    const {
      timing: { a, b },
      media,
    } = session;
    const start = session.resume && session.time < b - 0.01 ? session.time : a;
    session.resume = false;
    let wall = performance.now() - start * 1000;
    let audio = media && start < media.duration;
    if (audio) {
      media.player.currentTime = start;
      media.play().catch((e) => {
        if (e.name !== 'AbortError' && view === session) {
          stop();
          id('coverState').textContent = '无法播放音频';
        }
      });
    }
    function tick() {
      if (!view || view !== session || !dialog.open) return stop();
      if (audio && media.player.ended) {
        audio = false;
        wall = performance.now() - media.duration * 1000;
      }
      const time = audio ? media.player.currentTime : (performance.now() - wall) / 1000;
      draw(time);
      if (time >= b) return stop();
      frame = requestAnimationFrame(tick);
    }
    id('coverPlay').textContent = '暂停预览';
    id('coverPlay').dataset.icon = 'player-pause';
    draw(start);
    frame = requestAnimationFrame(tick);
  };
  id('coverReset').onclick = () => {
    if (view.loading) return;
    view.quick[view.side] = {};
    view.draft[view.side] = { ...Model.newCover(view.side), enabled: current().enabled };
    select(view.side);
  };
  function finish(apply) {
    if (!view) return;
    stop();
    const { project, draft, side, commit, still, media, previous, preparedImage } = view;
    view = null;
    drag = null;
    if (media) media.player.currentTime = Math.min(previous, media.duration);
    dialog.close();
    if (apply && ['intro', 'outro'].some((k) => !matches(project[k], draft[k])))
      commit(draft, side, still);
    // Release discarded or replaced images, without touching the saved project.
    if (preparedImage || project.intro.image || project.outro.image)
      Stage.prepare(apply ? draft : project).catch(() => {});
  }
  dialog.oncancel = (e) => {
    e.preventDefault();
    finish(false);
  };
  id('coverApply').onclick = () => finish(true);
  id('coverCancel').onclick = () => finish(false);
  function open({ project, side, media, previous, commit, imageSource }) {
    const draft = { ...project, intro: Model.copyCover(project.intro), outro: Model.copyCover(project.outro) };
    view = { draft, project, media, previous, commit, imageSource, quick: { intro: {}, outro: {} } };
    imageLoading(false);
    for (const key of ['font', 'subtitleFont']) {
      const options = [...id('textStyles-font').options].map((option) => new Option(option.text, option.value));
      field(key).replaceChildren(...options);
    }
    [canvas.width, canvas.height] = Model.size(project.ratio, 700);
    select(side);
    dialog.showModal();
  }
  return Object.freeze({ open, ruler, resize });
})();
