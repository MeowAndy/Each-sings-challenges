'use strict';

// Work on a draft. The editor commits the complete change as one undo step.
const LyricEffects = (() => {
  const byId = (id) => document.getElementById(id);
  const dialog = byId('fxDialog');
  const preview = byId('fxPreview');
  const timeBar = byId('fxTime');
  const scope = byId('fxScope');
  const fields = new Map();
  let session, frame;
  const base = ({ color, stroke, strokeColor, opacity, fx }) => ({
    color,
    stroke,
    strokeColor,
    opacity,
    fx: Model.lyricEffects(fx || {}),
  });
  const groups = {
    paint: [
      ['fill', '字面填充', { solid: '纯色', linear: '线性渐变', radial: '径向渐变', hollow: '空心' }],
      ['color', '文字颜色', 'color'],
      ['endColor', '渐变终色', 'color'],
      ['angle', '渐变角度', [0, 360, 1, '°']],
      ['opacity', '不透明度', [0, 100]],
      ['stroke', '内层描边', [0, 2, 0.05]],
      ['strokeColor', '内层颜色', 'color'],
      ['outline', '外层套边', [0, 16]],
      ['outlineColor', '外层颜色', 'color'],
    ],
    finish: [
      ['finish', '字面质感', WordArt.finishes],
      ['accentColor', '点缀颜色', 'color'],
      ['patternScale', '纹样大小', [50, 200]],
      ['mix', '效果强度', [0, 100]],
    ],
    light: [
      ['shadow', '光影', { off: '关闭', drop: '阴影', glow: '外发光' }],
      ['shadowColor', '光影颜色', 'color'],
      ['shadowOpacity', '光影强度', [0, 100]],
      ['blur', '模糊半径', [0, 50]],
      ['shadowX', '水平偏移', [-40, 40]],
      ['shadowY', '垂直偏移', [-40, 40]],
      ['depth', '立体厚度', [0, 24]],
      ['depthColor', '侧面颜色', 'color'],
    ],
    shape: [
      ['weight', '字重', { 400: '常规', 600: '半粗', 800: '特粗' }],
      ['tracking', '字距', [0, 50]],
      ['leading', '行高', [90, 200]],
      ['rotate', '旋转', [-180, 180, 1, '°']],
      ['skew', '倾斜', [-35, 35, 1, '°']],
      ['flipX', '水平翻转', 'toggle'],
      ['flipY', '垂直翻转', 'toggle'],
    ],
    animate: [
      [
        'motion',
        '动画',
        {
          none: '无动画',
          fade: '淡入',
          rise: '向上浮现',
          flip: '翻转入场',
          zoom: '放大入场',
          wipe: '向右擦入',
          karaoke: '卡拉 OK 扫色',
        },
      ],
      ['motionMs', '入场时长', [100, 2000, 50, ' ms']],
      ['highlightColor', '扫过颜色', 'color'],
    ],
  };
  const hints = {
    paint: '内层描边按画面短边计算，外层套边按字号计算。两层同时开启可做嵌套效果。',
    finish: '纹样会随字号缩放。在「填充与描边」里调整文字颜色和渐变终色。',
    light: '投影偏移、模糊和立体厚度会随字号缩放。',
    shape: '以整段歌词的中心翻转和旋转。字重效果取决于所选字体。',
    animate: '按「播放本句」预览入场。短句会自动缩短动画，让文字有足够的停留时间。',
  };
  function tab(id) {
    for (const button of byId('fxTabs').children) button.classList.toggle('active', button.dataset.fx === id);
    for (const panel of byId('fxFields').children) panel.hidden = panel.dataset.panel !== id;
    byId('fxFields').scrollTop = 0;
  }
  function buildFields() {
    for (const [group, defs] of Object.entries(groups)) {
      const panel = document.createElement('div');
      panel.dataset.panel = group;
      for (const [key, label, spec] of defs) {
        const range = Array.isArray(spec),
          list = !range && typeof spec === 'object';
        const wrapper = document.createElement('label');
        wrapper.className = range ? 'adjust' : 'adjust simple';
        const input = document.createElement(list ? 'select' : 'input');
        input.id = 'fx-' + key;
        input.setAttribute('aria-label', label);
        const output = document.createElement('output');
        wrapper.append(label, input);
        if (range) {
          const [min, max, step = 1] = spec;
          Object.assign(input, { type: 'range', min, max, step });
          wrapper.append(output);
        } else if (list) {
          for (const [value, text] of Object.entries(spec)) input.add(new Option(text, value));
        } else input.type = spec === 'toggle' ? 'checkbox' : 'color';
        panel.append(wrapper);
        fields.set(key, { input, output, wrapper, spec });
        input.oninput = () => {
          const dest = owner(key);
          dest[key] =
            spec === 'toggle' ? input.checked : range || key === 'weight' ? Number(input.value) : input.value;
          if (
            key === 'finish' &&
            dest.finish !== 'plain' &&
            (dest.fill === 'solid' || dest.fill === 'hollow')
          )
            dest.fill = 'linear';
          if (key === 'fill' && dest.fill === 'hollow') dest.finish = 'plain';
          session.selected = null;
          update();
          if (key === 'motion' && dest[key] !== 'none') playPreview();
        };
      }
      const tip = document.createElement('small');
      tip.textContent = hints[group];
      tip.id = 'fxTip-' + group;
      panel.append(tip);
      byId('fxFields').append(panel);
    }
    for (const button of byId('fxTabs').children) button.onclick = () => tab(button.dataset.fx);
  }
  const owner = (key) => (Object.hasOwn(Model.lyricDefaults, key) ? session.draft.fx : session.draft);
  function update() {
    stopPreview();
    session.original = false;
    byId('fxCompare').setAttribute('aria-pressed', 'false');
    const fx = session.draft.fx;
    const hidden = {
      accentColor: fx.finish === 'plain',
      patternScale: fx.finish === 'plain',
      mix: fx.finish === 'plain',
      endColor: !['linear', 'radial'].includes(fx.fill) && fx.finish === 'plain',
      angle: fx.fill !== 'linear' && !['prism', 'ribbon'].includes(fx.finish),
      outlineColor: !fx.outline,
      depthColor: !fx.depth,
      shadowColor: fx.shadow === 'off',
      blur: fx.shadow === 'off',
      shadowOpacity: fx.shadow === 'off',
      shadowX: fx.shadow !== 'drop',
      shadowY: fx.shadow !== 'drop',
      motionMs: ['none', 'karaoke'].includes(fx.motion),
      highlightColor: fx.motion !== 'karaoke',
    };
    for (const [key, { input, output, wrapper, spec }] of fields) {
      wrapper.hidden = !!hidden[key];
      const val = owner(key)[key];
      if (spec === 'toggle') input.checked = val;
      else input.value = val;
      Workspace.refreshControl(input);
      if (Array.isArray(spec)) output.textContent = val + (spec[3] || '%');
    }
    byId('fxTip-animate').textContent = session.cover
      ? fx.motion === 'karaoke'
        ? '文字从左向右匀速变色，多行同时扫过。渐隐或渐黑前完成扫色，短片段会自动适配。'
        : '点“播放预览”查看整段封面。此处只调整这组文字的入场动画，封面过渡保持原设置。'
      : fx.motion === 'karaoke'
        ? '按每句的起止时间，从左向右匀速变色。多行同时扫过。导出会生成更多临时画面。'
        : hints.animate;
    if (session.cover) {
      const cover = session.cover;
      cover.styled = { ...cover.card, ...Model.coverStylePatch(cover.line, session.draft) };
      if (+timeBar.value === 0 || +timeBar.value === 1000) timeBar.value = cover.still;
    }
    WordArt.mark(session.selected);
    draw();
  }
  function draw() {
    const { mock, source, draft, original, sample, cover } = session;
    const elapsed = ((sample.b - sample.a) * Number(timeBar.value)) / 1000;
    if (cover) {
      mock[cover.side] = original ? cover.card : cover.styled;
    } else {
      Object.assign(session.track.style, source, original ? {} : draft, { hidden: false });
      if (original && !source.fx) delete session.track.style.fx;
    }
    Stage.draw(preview, mock, Math.min(sample.a + elapsed, sample.b - 1e-7), !!cover);
    Workspace.refreshControl(timeBar);
    byId('fxClock').textContent = Model.fmt(elapsed, 1);
  }
  function stopPreview() {
    cancelAnimationFrame(frame);
    frame = null;
    byId('fxPlay').textContent = session?.cover ? '播放预览' : '播放本句';
    byId('fxPlay').dataset.icon = 'player-play';
  }
  function playPreview() {
    stopPreview();
    const start = performance.now();
    const length = session.sample.b - session.sample.a;
    const tick = () => {
      if (!session || !dialog.open) return;
      const v = Math.min(1000, (performance.now() - start) / length);
      // Return to a legible still instead of leaving a black screen behind
      // the controls at the end of a closing-card preview.
      timeBar.value = v >= 1000 && session.cover ? session.cover.still : String(v);
      draw();
      if (v >= 1000) stopPreview();
      else frame = requestAnimationFrame(tick);
    };
    byId('fxPlay').textContent = '停止预览';
    byId('fxPlay').dataset.icon = 'player-stop';
    tick();
  }
  function mode(art) {
    byId('fxModeEdit').classList.toggle('active', !art);
    byId('fxModeArt').classList.toggle('active', art);
    byId('fxTuning').hidden = art;
    byId('fxGallery').hidden = !art;
    dialog.classList.toggle('browseArt', art);
    if (art && !session.gallery) {
      session.gallery = true;
      WordArt.open(session.sample.text, session.source.font, (item) => {
        const { motion, motionMs, highlightColor } = session.draft.fx;
        session.draft = base({ ...item, opacity: 100 });
        Object.assign(session.draft.fx, { motion, motionMs, highlightColor });
        session.selected = item.id;
        update();
      });
    }
  }
  function open({ project, cue, time, art, apply, index = 0 }) {
    const { clips: lyrics, style } = Model.lyricTracks(project)[index];
    const target = cue || lyrics.find((c) => c.a <= time && time < c.b);
    const sample = {
      a: target?.a ?? time,
      b: target?.b ?? time + 3,
      text: target?.text?.trim() ? target.text : '山湖之间',
    };
    const source = Model.cueStyle(style, target);
    const mock = Model.copy(project);
    const track = Model.lyricTracks(mock)[index];
    track.clips.splice(0, track.clips.length, sample);
    const draft = base(source);
    if (!source.fx) draft.fx.motion = 'none'; // An old project with no effect still uses hard cuts.
    session = { mock, track, source, apply, sample, draft, selected: null };
    scope.options[0].textContent = project.extraLyrics?.length ? '本轨默认' : '全曲默认';
    byId('fxLine').textContent = target?.text?.trim() ? sample.text : '样字预览 · 未填写歌词';
    byId('fxLine').title = sample.text;
    scope.options[1].disabled = !cue;
    scope.value = cue?.style ? 'cue' : 'global';
    const overrides = style.locked ? 0 : lyrics.filter((c) => c.style).length;
    byId('fxOverride').querySelector('span').textContent = '同时覆盖 ' + overrides + ' 句独立效果';
    byId('fxAll').checked = false;
    scope.onchange = () => {
      byId('fxOverride').hidden = !overrides || scope.value !== 'global';
    };
    scope.onchange();
    present(art);
  }
  function openCover({ project, side, line, label, still, art, apply }) {
    const card = Model.copyCover(project[side]);
    const mock = { ...project, [side]: card };
    const { a, b } = Model.coverTiming(mock, side);
    const actual = Model.coverText(mock, side)[line];
    const source = Model.coverStyle(card, line);
    const sample = { a, b, text: actual.trim() || label };
    // Empty credits/messages can be styled in advance. Never commit sample
    // text or disable automatic song and singer names on the user's card.
    if (!actual.trim()) {
      card[line] = label;
      card[line === 'title' ? 'autoTitle' : 'autoNames'] = false;
    }
    const cover = { side, line, label, card, still: Math.max(250, Math.round(1000 * (still - a) / (b - a))) };
    session = { mock, source, sample, cover, apply, draft: base(source), selected: null };
    byId('fxLine').textContent = label + '　' + (actual.trim() || '样字预览 · 尚未填写');
    byId('fxLine').title = actual || label;
    byId('fxOverride').hidden = true;
    scope.onchange = null;
    present(art);
  }
  function present(art) {
    const { cover, mock } = session;
    const name = cover ? cover.label + '样式' : '歌词样式';
    dialog.setAttribute('aria-label', name);
    dialog.querySelector('.fxClose').setAttribute('aria-label', '关闭' + name);
    scope.hidden = !!cover;
    byId('fxCoverTarget').hidden = !cover;
    byId('fxCoverTarget').textContent = cover ? '仅应用于' + cover.label : '';
    byId('fxTip-shape').textContent = cover ? '以这组文字的中心翻转和旋转。选择“特粗”可直接加粗。' : hints.shape;
    fields.get('shadowY').input.step = cover ? '0.5' : '1';
    timeBar.setAttribute('aria-label', cover ? '封面预览进度' : '本句预览进度');
    timeBar.value = cover?.still ?? 500;
    [preview.width, preview.height] = Model.size(mock.ratio, 680);
    WordArt.close();
    tab('paint');
    mode(art);
    update();
    dialog.showModal();
    byId('fxCards').scrollTop = 0;
  }
  buildFields();
  byId('fxModeArt').onclick = () => mode(true);
  byId('fxModeEdit').onclick = () => mode(false);
  byId('fxPlay').onclick = () => (frame ? stopPreview() : playPreview());
  byId('fxCompare').onclick = () => {
    session.original = !session.original;
    byId('fxCompare').setAttribute('aria-pressed', String(session.original));
    draw();
  };
  timeBar.oninput = () => {
    stopPreview();
    draw();
  };
  byId('fxReset').onclick = () => {
    session.selected = null;
    const cover = session.cover;
    session.draft = cover ? base(Model.coverStyle(Model.newCover(cover.side), cover.line))
      : base({ color: '#fff6d9', stroke: 0.3, strokeColor: '#594a37', opacity: 100 });
    update();
  };
  byId('fxApply').onclick = () => {
    if (session.cover) session.apply(session.draft);
    else session.apply(session.draft, scope.value, scope.value === 'global' && byId('fxAll').checked);
    dialog.close();
  };
  dialog.onclose = () => {
    if (dialog.open) return;
    stopPreview();
    session = null;
    WordArt.close();
  };
  return Object.freeze({ open, openCover });
})();
