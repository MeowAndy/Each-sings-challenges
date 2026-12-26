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
  const artStyles = [
    [
      '落日鎏金',
      '#fff9ba',
      '#663523',
      0.55,
      {
        fill: 'linear',
        endColor: '#ff904e',
        outline: 3,
        outlineColor: '#fff5cf',
        depth: 6,
        depthColor: '#943c15',
        weight: 800,
      },
    ],
    [
      '薄荷汽水',
      '#fafff7',
      '#125a61',
      0.65,
      {
        fill: 'linear',
        endColor: '#60ffcd',
        outline: 4,
        outlineColor: '#d8ffef',
        skew: 9,
        weight: 800,
        shadowY: 7,
      },
    ],
    [
      '午夜霓虹',
      '#fff4ff',
      '#cb62ff',
      0.32,
      { shadow: 'glow', shadowColor: '#b52fff', shadowOpacity: 100, blur: 26, tracking: 10 },
    ],
    [
      '海盐蓝',
      '#fcffff',
      '#0b3670',
      0.48,
      {
        fill: 'radial',
        endColor: '#5bdfff',
        shadow: 'glow',
        shadowColor: '#269bf9',
        shadowOpacity: 100,
        blur: 20,
        tracking: 6,
      },
    ],
    [
      '珊瑚立体',
      '#ff796d',
      '#fff3d8',
      0.45,
      { depth: 13, depthColor: '#8d3146', weight: 800, skew: 10, tracking: 6, shadowY: 12 },
    ],
    [
      '柠檬贴纸',
      '#fff581',
      '#252636',
      0.8,
      {
        weight: 800,
        outline: 5,
        outlineColor: '#ffffff',
        shadow: 'off',
        depth: 6,
        depthColor: '#36354c',
        tracking: 8,
      },
    ],
    [
      '晚霞流光',
      '#ffed8a',
      '#572658',
      0.43,
      {
        fill: 'linear',
        angle: 10,
        endColor: '#ff8cc5',
        weight: 800,
        shadowColor: '#96064a',
        shadowX: 4,
        shadowY: 6,
        blur: 1,
      },
    ],
    [
      '冰晶空心',
      '#c6fcff',
      '#cafaff',
      0.17,
      {
        fill: 'hollow',
        shadow: 'glow',
        shadowColor: '#0085ff',
        blur: 18,
        shadowOpacity: 100,
        weight: 800,
        tracking: 7,
      },
    ],
    [
      '青瓷墨韵',
      '#142e32',
      '#ccebdc',
      0.38,
      { fill: 'linear', endColor: '#347e7b', shadow: 'off', tracking: 14, weight: 400 },
    ],
    [
      '白字黑边',
      '#ffffff',
      '#111722',
      0.65,
      { shadow: 'drop', shadowY: 6, shadowOpacity: 65, blur: 6, tracking: 4 },
    ],
    [
      '红蓝错版',
      '#fffcf3',
      '#15273e',
      0.28,
      {
        shadowColor: '#39e7ff',
        shadowX: -6,
        shadowY: 0,
        blur: 0,
        shadowOpacity: 100,
        depth: 5,
        depthColor: '#ff2858',
        tracking: 9,
      },
    ],
    [
      '樱花糖霜',
      '#fff0f8',
      '#aa3858',
      0.54,
      {
        fill: 'linear',
        endColor: '#ff9fbd',
        outline: 4,
        outlineColor: '#fffafb',
        shadowColor: '#ab294e',
        shadowY: 7,
        tracking: 7,
      },
    ],
    [
      '星夜银辉',
      '#e7f7ff',
      '#222c53',
      0.34,
      {
        fill: 'linear',
        angle: 110,
        endColor: '#90abed',
        depth: 5,
        depthColor: '#333865',
        tracking: 12,
        shadow: 'off',
      },
    ],
    [
      '晴空彩带',
      '#81ffe1',
      '#172f5e',
      0.55,
      { fill: 'linear', angle: 0, endColor: '#e89fff', skew: 14, weight: 800, shadow: 'off' },
    ],
    [
      '橘子漫画',
      '#ffbc50',
      '#391d19',
      0.65,
      {
        depth: 9,
        depthColor: '#dc4320',
        skew: 13,
        weight: 800,
        outline: 3,
        outlineColor: '#ffffe0',
        tracking: 8,
        shadow: 'off',
      },
    ],
    [
      '月光手札',
      '#fff8e7',
      '#172c40',
      0.18,
      { weight: 400, shadowOpacity: 65, shadowY: 4, blur: 8, tracking: 15 },
    ],
  ];
  const base = ({ color, stroke, strokeColor, opacity, fx }) => ({
    color,
    stroke,
    strokeColor,
    opacity,
    fx: Model.lyricEffects(fx || {}),
  });
  const preset = ([, color, strokeColor, stroke, fx]) => ({
    color,
    strokeColor,
    stroke,
    opacity: 100,
    fx: Model.lyricEffects(fx),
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
          session.selected = -1;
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
      endColor: !['linear', 'radial'].includes(fx.fill),
      angle: fx.fill !== 'linear',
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
      if (Array.isArray(spec)) output.textContent = val + (spec[3] || '%');
    }
    byId('fxTip-animate').textContent =
      fx.motion === 'karaoke'
        ? '按每句的起止时间，从左向右匀速变色。多行同时扫过。导出会生成更多临时画面。'
        : hints.animate;
    for (const [index, button] of Array.from(byId('fxCards').children).entries())
      button.setAttribute('aria-pressed', String(index === session.selected));
    draw();
  }
  function draw() {
    const { mock, source, draft, original, sample } = session;
    const elapsed = ((sample.b - sample.a) * Number(timeBar.value)) / 1000;
    mock.lyric = original ? source : { ...source, ...draft };
    Stage.draw(preview, mock, Math.min(sample.a + elapsed, sample.b - 1e-7));
    byId('fxClock').textContent = Model.fmt(elapsed, 1);
  }
  function stopPreview() {
    cancelAnimationFrame(frame);
    frame = null;
    byId('fxPlay').textContent = '播放本句';
  }
  function playPreview() {
    stopPreview();
    const start = performance.now();
    const length = session.sample.b - session.sample.a;
    const tick = () => {
      if (!session || !dialog.open) return;
      const v = Math.min(1000, (performance.now() - start) / length);
      timeBar.value = String(v);
      draw();
      if (v >= 1000) stopPreview();
      else frame = requestAnimationFrame(tick);
    };
    byId('fxPlay').textContent = '停止预览';
    tick();
  }
  function buildCards() {
    const cards = byId('fxCards');
    if (cards.childElementCount) return;
    const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
    const sample = Array.from(
      segmenter.segment(session.sample.text.trim().split(/\r?\n/)[0]),
      (s) => s.segment
    )
      .slice(0, 6)
      .join('');
    for (const [index, item] of artStyles.entries()) {
      const button = document.createElement('button');
      const canvas = document.createElement('canvas');
      canvas.width = 420;
      canvas.height = 124;
      const style = { ...preset(item), font: session.source.font, size: 6.6, align: 'center' };
      Stage.drawLyric(
        canvas.getContext('2d'),
        style,
        sample || '山湖之间',
        { x: 16, y: 10, w: 388, h: 104 },
        10
      );
      button.append(canvas, item[0]);
      button.setAttribute('aria-pressed', String(index === session.selected));
      button.onclick = () => {
        const { motion, motionMs, highlightColor } = session.draft.fx;
        session.draft = preset(item);
        Object.assign(session.draft.fx, { motion, motionMs, highlightColor });
        session.selected = index;
        update();
      };
      cards.append(button);
    }
  }
  function mode(art) {
    byId('fxModeEdit').classList.toggle('active', !art);
    byId('fxModeArt').classList.toggle('active', art);
    byId('fxTuning').hidden = art;
    byId('fxGallery').hidden = !art;
    if (art) buildCards();
  }
  function open({ project, cue, time, art, apply }) {
    const lyrics = project.rows.at(-1);
    const target = cue || lyrics.find((c) => c.a <= time && time < c.b);
    const sample = {
      a: target?.a ?? time,
      b: target?.b ?? time + 3,
      text: target?.text?.trim() ? target.text : '山湖之间',
    };
    const source = { ...project.lyric, ...target?.style };
    const mock = { ...project, rows: [...project.rows.slice(0, -1), [sample]] };
    session = { mock, source, apply, sample, draft: base(source), selected: -1 };
    byId('fxLine').textContent = target?.text?.trim() ? sample.text : '样字预览 · 未填写歌词';
    byId('fxLine').title = sample.text;
    scope.options[1].disabled = !cue;
    scope.value = cue?.style ? 'cue' : 'global';
    const overrides = lyrics.filter((c) => c.style).length;
    byId('fxOverride').querySelector('span').textContent = '同时覆盖 ' + overrides + ' 句独立效果';
    byId('fxAll').checked = false;
    scope.onchange = () => {
      byId('fxOverride').hidden = !overrides || scope.value !== 'global';
    };
    scope.onchange();
    timeBar.value = 500;
    [preview.width, preview.height] = Model.size(project.ratio, 680);
    byId('fxCards').replaceChildren();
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
    session.selected = -1;
    session.draft = base({ color: '#fff6d9', stroke: 0.3, strokeColor: '#594a37', opacity: 100 });
    update();
  };
  byId('fxApply').onclick = () => {
    session.apply(session.draft, scope.value, scope.value === 'global' && byId('fxAll').checked);
    dialog.close();
  };
  dialog.onclose = () => {
    if (dialog.open) return;
    stopPreview();
    session = null;
    byId('fxCards').replaceChildren();
  };
  return Object.freeze({ open });
})();
