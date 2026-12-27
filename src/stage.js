// The preview and exporter both draw with this renderer. No editing handles or
// dependencies on the current selection are included in the finished picture.
(() => {
  'use strict';

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const percent = (n = 100) => clamp(n / 100, 0, 1);
  const rect = (x, y, w, h) => ({ x: x - w / 2, y: y - h / 2, w, h });
  const active = (row, t) => row?.find((c) => c.a <= t && t < c.b);

  // All default artwork is generated locally from a fixed, ASCII-only drawing.
  function svg(w, h, body) {
    return (
      'data:image/svg+xml;base64,' +
      btoa(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`
      )
    );
  }

  function landscape() {
    let seed = 1943;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const dots = Array.from(
      { length: 48 },
      () =>
        `<circle cx="${Math.round(rnd() * 1200)}" cy="${Math.round(rnd() * 211)}" r="${(rnd() + 0.25).toFixed(1)}"/>`
    ).join('');
    const strokes = Array.from({ length: 82 }, (_, i) => {
      const y = 500 + Math.floor(rnd() * 268);
      const light = i < 45;
      const x = light ? 600 + (rnd() - 0.5) * (y - 442) : rnd() * 1200;
      return `<path d="M${Math.floor(x)} ${y}h${3 + Math.floor(rnd() * 52)}" stroke="${light ? '#ffdaa3' : '#8abeb8'}"
        stroke-width="${light ? 2 : 1}" opacity="${(rnd() * 0.55 + 0.12).toFixed(2)}"/>`;
    }).join('');
    const pines = Array.from({ length: 2 }, (_, side) =>
      Array.from({ length: 24 }, (_, i) => {
        const x = i * 14 + Math.round(rnd() * 11);
        const y = Math.round(673 + x * 0.59 + rnd() * 33);
        const s = (0.25 + (1 - x / 420) * rnd() * 0.9).toFixed(2);
        return `<use href="#pine" transform="translate(${side ? 1200 - x : x} ${y}) scale(${s})"/>`;
      }).join('')
    ).join('');
    return svg(
      1200,
      900,
      `
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stop-color="#103548"/><stop offset=".27" stop-color="#466c78"/>
          <stop offset=".55" stop-color="#ac8f83"/><stop offset=".81" stop-color="#f5b982"/>
          <stop offset="1" stop-color="#ffdca0"/>
        </linearGradient>
        <linearGradient id="water" x2="0" y2="1">
          <stop stop-color="#81a89c"/><stop offset=".25" stop-color="#4c7b7d"/>
          <stop offset="1" stop-color="#102d3d"/>
        </linearGradient>
        <linearGradient id="reflection" x2="0" y2="1">
          <stop stop-color="#ffbe79" stop-opacity=".62"/><stop offset="1" stop-color="#ffcb90" stop-opacity="0"/>
        </linearGradient>
        <radialGradient id="glow">
          <stop stop-color="#ffdf98" stop-opacity=".96"/><stop offset=".34" stop-color="#ffb979" stop-opacity=".48"/>
          <stop offset="1" stop-color="#ffb271" stop-opacity="0"/>
        </radialGradient>
        <path id="pine" d="M0 -152L-10 -118L-5 -120L-18 -96L-10 -98L-25 -70L-13 -74L-31 -43L-17 -48L-36 -17L-4 -27L-4 0H4V-27L32 -16L16 -48L30 -43L14 -77L22 -72L10 -99L17 -95L5 -122L10 -118Z"/>
      </defs>
      <path d="M0 0H1200V534H0Z" fill="url(#sky)"/>
      <g fill="#fbf5dd" opacity=".62">${dots}</g>
      <ellipse cx="604" cy="301" rx="322" ry="283" fill="url(#glow)"/>
      <circle cx="604" cy="289" r="60" fill="#fff2c3"/>
      <g fill="#ffdbb3" opacity=".39">
        <path d="M0 208L113 201L135 206L213 211L104 212Z M235 235L354 227L398 234L473 238L317 237Z"/>
        <path d="M698 207L788 203L891 189L1002 204L872 201L825 207Z M848 222L1056 217L1200 221L998 227Z"/>
        <path d="M486 291L570 287L633 294L572 292Z M593 320L699 309L770 314Z"/>
      </g>
      <g fill="none" stroke="#694e46" stroke-width="2" stroke-linecap="round">
        <path d="M546 260q6 -1 9 4q2 -7 9 -7 M572 246q4 -1 7 3q2 -5 6 -6 M529 249q4 0 6 3q1 -4 5 -5"/>
      </g>
      <path fill="#9c7772" d="M0 393L123 358L195 316L224 327L301 302L356 339L442 286L487 329L504 325L541 355L614 343L695 291L748 306L802 267L833 283L891 259L939 294L995 267L1130 341L1200 286V510H0Z"/>
      <path fill="#e8ac89" d="M355 340L442 286L408 325L411 344L378 355Z M802 267L783 304L744 328L702 352L746 306Z M891 259L864 300L813 314L833 283Z"/>
      <path fill="#6d7475" d="M0 386L131 296L168 321L196 312L268 365L320 379L389 339L475 379L573 392L613 376L652 381L726 336L753 343L912 309L1000 281L1087 329L1200 309V510H0Z"/>
      <path fill="#47646a" d="M0 342L41 295L157 369L193 373L313 423L422 395L550 440L657 415L706 419L812 389L914 349L938 362L1043 330L1200 286V503H0Z"/>
      <path fill="#2d525a" d="M0 338L52 377L102 381L144 411L196 418L282 456L344 450L481 487L512 485L541 497L773 493L845 444L881 439L913 403L941 412L1044 347L1100 351L1200 291V509H0Z"/>
      <path d="M0 496H1200V900H0Z" fill="url(#water)"/>
      <path d="M575 496H642L764 769H427Z" fill="url(#reflection)"/>
      <path fill="#234750" d="M0 391L127 445L259 477L316 505L502 522L252 541L372 556L0 620ZM1200 377L1029 455L944 484L747 516L1036 524L876 552L1200 598Z"/>
      <g stroke-linecap="round">${strokes}</g>
      <path fill="#1b3d46" d="M0 498L97 527L180 566L352 626L523 661L361 675L0 669ZM1200 489L1079 550L962 569L857 605L739 624L957 637L1200 631Z"/>
      <g fill="#102f39">${pines}
        <path d="M0 625L138 730L363 826L591 900H0ZM1200 632L1046 730L866 824L517 900H1200Z"/>
      </g>
      <g fill="#082632">
        <use href="#pine" transform="translate(28 787) scale(2.5)"/>
        <use href="#pine" transform="translate(91 821) scale(1.6)"/>
        <use href="#pine" transform="translate(1169 796) scale(2.1)"/>
        <use href="#pine" transform="translate(1100 803) scale(1.2)"/>
        <path d="M0 732L214 840L439 900H0ZM1200 720L1029 834L823 900H1200Z"/>
      </g>`
    );
  }

  function mascot(i) {
    const [animal, sky, fur, patch, accent] = [
      ['cat', '#b5d7e5', '#e3edf1', '#769abc', '#456999'],
      ['bear', '#ffcd89', '#b9754c', '#87513e', '#df5953'],
      ['bunny', '#a9e8cf', '#fff9e7', '#f5b693', '#ef7865'],
      ['fox', '#f0beb2', '#e99461', '#8c5344', '#6c859d'],
      ['dog', '#f8de94', '#fff0d4', '#b18162', '#db7848'],
      ['bunny', '#ddc5eb', '#c4a086', '#edb6aa', '#7084ba'],
      ['cat', '#ffda89', '#fff5d9', '#d98560', '#e26a51'],
      ['koala', '#acd1e6', '#91a9b9', '#6b8294', '#437c72'],
    ][i];
    const ear = {
      cat: '<path d="M14 48Q18 9 22 12L48 33Z"/><path fill="#ffbcad" d="M21 39L23 21L37 31Z"/>',
      fox: '<path d="M15 52L10 7L43 34Z"/><path fill="#754438" d="M12 24L10 7L23 18Z"/>',
      bear: '<circle cx="28" cy="32" r="17"/><circle fill="#f4b282" cx="28" cy="32" r="10"/>',
      koala: '<circle cx="21" cy="40" r="19"/><circle fill="#d3e1e6" cx="21" cy="40" r="13"/>',
      dog: '<path d="M36 35Q23 12 10 40Q-3 82 24 69Z"/>',
      bunny:
        '<ellipse cx="34" cy="30" rx="11" ry="26"/><ellipse fill="#f9af9a" cx="34" cy="28" rx="5" ry="18"/>',
    }[animal];
    const detail = {
      cat: '<path d="M30 32Q38 25 46 26Q47 43 31 45Z M61 27Q79 31 82 45L65 41Z"/>',
      fox: '<path fill="#fff0d3" d="M14 55Q37 46 50 61Q64 46 86 55Q86 87 50 87Q14 87 14 55Z"/>',
      dog: '<ellipse cx="33" cy="50" rx="14" ry="15"/>',
      bear: '<ellipse fill="#ffd9a5" cx="50" cy="65" rx="15" ry="12"/>',
      koala: '<ellipse fill="#354450" cx="50" cy="61" rx="6" ry="9"/>',
      bunny: '<path fill="#fff7ee" opacity=".48" d="M34 33Q48 26 62 33L54 53H45Z"/>',
    }[animal];
    return svg(
      100,
      100,
      `
      <defs>
        <g id="ear" fill="${['dog', 'cat'].includes(animal) ? patch : fur}">${ear}</g>
        <g id="eye"><ellipse cx="34" cy="55" rx="3.65" ry="5.4" fill="#3e3032"/>
          <circle cx="33" cy="53.3" r="1.25" fill="#fff"/></g>
      </defs>
      <path d="M0 0H100V100H0Z" fill="${sky}"/>
      <ellipse cx="50" cy="101" rx="30" ry="29" fill="${fur}"/>
      <path d="M26 81Q50 91 74 81L70 90Q50 99 30 90Z" fill="${accent}"/>
      <use href="#ear"/><use href="#ear" transform="translate(100 0) scale(-1 1)"/>
      <path fill="${fur}" d="M14 57Q14 26 50 26Q86 26 86 57Q89 86 50 87Q11 86 14 57"/>
      <g fill="${patch}">${detail}</g>
      <use href="#eye"/><use href="#eye" transform="translate(32 0)"/>
      <ellipse cx="26" cy="64" rx="6.5" ry="3.2" fill="#f18f7e" opacity=".76"/>
      <ellipse cx="74" cy="64" rx="6.5" ry="3.2" fill="#f18f7e" opacity=".76"/>
      ${animal === 'koala' ? '' : '<path fill="#443136" d="M45 61Q50 59 55 61L50 66Z"/>'}
      <path d="M42 67Q46 72 50 66Q54 72 58 67" stroke="#443136" stroke-width="1.8" stroke-linecap="round" fill="none"/>
    `
    );
  }

  const sky = landscape();
  const faces = Array.from({ length: 8 }, (_, i) => mascot(i));
  const defaults = () => ({ background: sky, avatars: faces.slice() });
  const pictures = new Map();
  let prepared = new Set(),
    generation = 0;

  // Cache by image, not by singer index. Reused portraits decode only once.
  function load(src) {
    const existing = pictures.get(src);
    if (existing) return existing.ready;
    if (typeof src !== 'string' || !/^data:image\/(png|jpe?g|webp|svg\+xml|bmp|avif);base64,/i.test(src)) {
      return Promise.reject(new Error('请使用内嵌的本地图片。'));
    }
    const image = new Image();
    image.src = src;
    const ready = image.decode().catch(() => {
      if (pictures.get(src)?.image === image) pictures.delete(src);
      throw new Error('图片解码失败，请换用有效的 PNG、JPEG 或 WebP 图片。');
    });
    pictures.set(src, { image, ready });
    return ready;
  }

  async function prepare(p, extraImages = []) {
    const ticket = ++generation;
    const requested = new Set(extraImages);
    if (p.background) requested.add(p.background);
    if (p.band?.image) requested.add(p.band.image);
    if (p.intro?.image) requested.add(p.intro.image);
    if (p.outro?.image) requested.add(p.outro.image);
    p.people.forEach((person, i) => {
      requested.add(person.art || faces[i % faces.length]);
      if (person.harmony) requested.add(person.harmony.art || faces[(i + 1) % faces.length]);
    });
    try {
      await Promise.all([...requested].map(load));
      if (ticket === generation) prepared = requested;
    } finally {
      // Never evict the current project's assets, even if the next load fails.
      if (ticket === generation) {
        for (const src of pictures.keys()) if (!prepared.has(src)) pictures.delete(src);
      }
    }
  }

  // Zoom and pan refer to the original image after it has filled its frame.
  // At the maximum pan value the crop still stays inside the source image.
  function cover(ctx, src, box, zoom = 100, panX = 0, panY = 0) {
    const image = pictures.get(src)?.image;
    if (!image?.naturalWidth || !image.naturalHeight || !box.w || !box.h) return;
    const iw = image.naturalWidth,
      ih = image.naturalHeight;
    const ratio = Math.max(box.w / iw, box.h / ih) * clamp(zoom / 100, 1, 3);
    const sw = box.w / ratio,
      sh = box.h / ratio;
    const x = ((iw - sw) * (1 + clamp(panX / 100, -1, 1))) / 2;
    const y = ((ih - sh) * (1 + clamp(panY / 100, -1, 1))) / 2;
    ctx.drawImage(image, x, y, sw, sh, box.x, box.y, box.w, box.h);
  }

  // Measure in a common 100 px em space so changing export resolution does not
  // change where lyric lines break. Wrap by grapheme rather than UTF-16 units.
  const meter = document.createElement('canvas').getContext('2d');
  const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
  const metrics = new Map();
  const fontAt = (family, size, weight = 600) =>
    `${weight} ${size}px ${family || 'Microsoft YaHei'}, "Microsoft YaHei", sans-serif`;

  function textMetrics(value, family, maxEm = Infinity, { weight = 600, tracking = 0 } = {}) {
    const id = JSON.stringify([value, family, maxEm, weight, tracking]);
    if (metrics.has(id)) return metrics.get(id);
    meter.font = fontAt(family, 100, weight);
    meter.letterSpacing = tracking + 'px';
    // Chromium includes a final space after the last glyph. Subtract it here
    // and compensate the anchor at paint time, without splitting ligatures.
    const measure = (text) => (text ? Math.max(0, meter.measureText(text).width - tracking) / 100 : 0);
    const lines = [];
    for (const paragraph of value.split(/\r\n?|\n/)) {
      if (measure(paragraph) <= maxEm) {
        lines.push(paragraph);
        continue;
      }
      // A Latin word should move as a unit unless it is longer than the row.
      let line = '';
      const push = (part) => {
        if (line && measure(line + part) > maxEm) {
          lines.push(line.trimEnd());
          line = '';
        }
        line += line ? part : part.trimStart();
      };
      for (const token of paragraph.split(/([a-zA-Z0-9'’-]+)/)) {
        if (/^[a-zA-Z0-9]/.test(token) && measure(token) <= maxEm) push(token);
        else for (const unit of segmenter.segment(token)) push(unit.segment);
      }
      if (line) lines.push(line);
    }
    if (!lines.length) lines.push('');
    const width = lines.reduce((max, s) => Math.max(max, measure(s)), 0);
    const result = { lines, width };
    metrics.set(id, result);
    if (metrics.size > 256) metrics.delete(metrics.keys().next().value);
    return result;
  }

  // Work in em so a rotated heading reserves the same space in the editor
  // and in the exported frame, including its outline and extrusion.
  function effectGeometry(fx, width, height) {
    const radians = ((fx?.rotate || 0) * Math.PI) / 180;
    const shear = -Math.tan(((fx?.skew || 0) * Math.PI) / 180);
    const mx = fx?.flipX ? -1 : 1,
      my = fx?.flipY ? -1 : 1;
    const a = Math.cos(radians) * mx,
      b = Math.sin(radians) * mx;
    const c = a * shear - Math.sin(radians) * my,
      d = b * shear + Math.cos(radians) * my;
    const border = (fx?.outline || 0) / 100;
    const depth = (fx?.depth || 0) / 100;
    const extent = (x, y) =>
      Math.abs(x) * (width + 2 * border) + Math.abs(y) * (height + 2 * border) + depth;
    return { a, b, c, d, depth, ew: extent(a, c), eh: extent(b, d) };
  }

  function lyricLayout(canvas, style, text, box, unit) {
    const { fx } = style;
    const leading = (fx?.leading ?? 122) / 100;
    let fontSize = Math.max(0.01, style.size * unit);
    const measure = () => textMetrics(text, style.font, box.w / fontSize, fx || {});
    let tm = measure();
    const height = () => 1.22 + (tm.lines.length - 1) * leading;
    // Shrink and reflow a long lyric to fit the chosen region. Leading
    // controls baseline spacing without shrinking the first or last glyph.
    for (let attempt = 0; attempt < 3; attempt++) {
      const stack = height() * fontSize;
      if (stack <= box.h || tm.lines.length === 1) break;
      fontSize *= Math.pow(box.h / stack, attempt === 2 ? 1 : 0.5);
      tm = measure();
    }
    fontSize = Math.min(fontSize, box.w / (tm.width || 1), box.h / height());
    const width = Math.min(box.w / fontSize, Math.max(text ? 1 : 2.5, tm.width));
    const { a, b, c, d, depth, ew, eh } = effectGeometry(fx, width, height());
    fontSize = Math.min(fontSize, box.w / ew, box.h / eh);
    // Stretch after wrapping so a corner drag cannot unexpectedly split a line.
    // Apply the scale to glyphs before rasterizing at the final video resolution.
    const natural = { w: ew * fontSize, h: eh * fontSize };
    const sx = Math.min((style.stretchX ?? 100) / 100, canvas.width / natural.w);
    const sy = Math.min((style.stretchY ?? 100) / 100, canvas.height / natural.h);
    const w = natural.w * sx,
      h = natural.h * sy;
    const anchor = style.align === 'left' ? -0.5 : style.align === 'right' ? 0.5 : 0;
    // Manually positioned captions use the visible text center. Alignment
    // still controls individual lines, never the range of a horizontal drag.
    const offset = style.freeX ? 0 : (box.w - w) * anchor;
    const x = clamp(box.x + box.w / 2 + offset, w / 2, canvas.width - w / 2);
    const y = clamp(box.y + box.h / 2, h / 2, canvas.height - h / 2);
    return {
      bounds: rect(x, y, w, h),
      natural, sx, sy,
      matrix: [a * sx, b * sy, c * sx, d * sy],
      lines: tm.lines,
      unit,
      fontSize,
      width: width * fontSize,
      height: height() * fontSize,
      tx: (anchor * width + ((0.5 + anchor) * (fx?.tracking || 0)) / 100) * fontSize,
      depth: depth * fontSize,
      step: leading * fontSize,
    };
  }

  function composition(canvas, p, time) {
    const W = canvas.width,
      H = canvas.height,
      unit = Math.min(W, H) / 100;
    const avatars = [],
      harmonies = [],
      names = [],
      labels = [];
    p.people.forEach((person, i) => {
      const cx = (person.x * W) / 100,
        cy = (person.y * H) / 100;
      const d = Math.max(0, person.size * unit);
      avatars.push(rect(cx, cy, d, d));
      const harmony = person.harmony;
      if (harmony) {
        const diameter = d * percent(harmony.size);
        const offset = d * 0.31;
        const x = cx + (harmony.corner.endsWith('l') ? -offset : offset) + (harmony.dx * W) / 100;
        const y = cy + (harmony.corner.startsWith('t') ? -offset : offset) + (harmony.dy * H) / 100;
        harmonies.push(rect(x, y, diameter, diameter));
      } else {
        harmonies.push(null);
      }
      const name = String(person.name ?? '').replace(/[\r\n]+/g, ' ');
      const tm = textMetrics(name, person.nameFont);
      const slotWidth = p.people.length <= 8 ? W * 0.235 : Math.min(W * 0.235, d * 1.16);
      const fontSize = Math.max(0.01, Math.min(person.nameSize * unit, slotWidth / (tm.width || 1)));
      const tx = cx + ((person.dx || 0) * W) / 100;
      const offset = d / 2 + Math.min(unit * 1.5, d * 0.075) + fontSize * 0.6;
      const below = person.nameSide ? person.nameSide === 'bottom' : i < Math.ceil(p.people.length / 2);
      const ty = cy + ((person.dy || 0) * H) / 100 + (below ? offset : -offset);
      names.push(rect(tx, ty, Math.max(1, tm.width) * fontSize, 1.21 * fontSize));
      labels.push({ name, fontSize, tx, ty });
    });

    const b = Model.bandRegion(p.band);
    const band = rect((b.x * W) / 100, (b.y * H) / 100, (b.w * W) / 100, (b.h * H) / 100);
    const captions = Model.lyricTracks(p).map((track) => {
      const clip = track.style.hidden ? null : active(track.clips, time);
      const style = Model.cueStyle(track.style, clip);
      const area = rect(
        (style.x * W) / 100,
        (style.y * H) / 100,
        W * percent(style.width ?? 92),
        H * percent(style.height ?? 25)
      );
      return { clip, style, area, lyric: lyricLayout(canvas, style, clip?.text || '', area, unit) };
    });
    const lyrics = captions.map(({ lyric }) => lyric.bounds);
    return {
      boxes: { avatars, harmonies, names, lyric: lyrics[0], lyrics, band },
      labels,
      unit,
      captions,
    };
  }

  function layout(canvas, p, time) {
    return composition(canvas, p, time).boxes;
  }

  // The editor works with the same full-size, unanimated box as the renderer.
  // Between cues the handles edit the wrapping area instead of invisible text.
  function lyricFrame(canvas, p, time, index = 0) {
    const { lyric, area, clip } = composition(canvas, p, time).captions[index];
    return clip?.text
      ? { box: lyric.bounds, natural: lyric.natural, region: false }
      : { box: area, region: true };
  }

  // Keep a single background layer per canvas. The preview and export canvases
  // can have independent resolutions and can be discarded by the host freely.
  const backgrounds = new WeakMap();
  function backdrop(canvas, ctx, p) {
    const w = canvas.width,
      h = canvas.height,
      src = p.background;
    let cache = backgrounds.get(canvas);
    const transform = [w, h, p.bgOpacity, p.bgZoom, p.bgX, p.bgY].join('/');
    const image = pictures.get(src)?.image;
    if (!cache || cache.transform !== transform || cache.image !== image) {
      const layer = cache?.layer || document.createElement('canvas');
      layer.width = w;
      layer.height = h;
      const g = layer.getContext('2d', { alpha: false });
      g.fillStyle = '#0b1b22';
      g.fillRect(0, 0, w, h);
      g.imageSmoothingQuality = 'high';
      g.globalAlpha = percent(p.bgOpacity);
      if (src) cover(g, src, { x: 0, y: 0, w, h }, p.bgZoom, p.bgX, p.bgY);
      cache = { image, transform, layer };
      if (!src || image?.naturalWidth) backgrounds.set(canvas, cache);
    }
    ctx.drawImage(cache.layer, 0, 0);
  }

  function lyricFill(ctx, { color, fx }, { width, height, fontSize }) {
    let gradient;
    if (fx.fill === 'linear') {
      const angle = ((fx.angle || 0) * Math.PI) / 180;
      const dx = Math.cos(angle),
        dy = Math.sin(angle);
      const r = (Math.abs(dx) * width + Math.abs(dy) * (height - fontSize * 0.32)) / 2;
      gradient = ctx.createLinearGradient(-dx * r, -dy * r, dx * r, dy * r);
    } else if (fx.fill === 'radial') {
      gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(width, height) / 2);
    } else {
      return color;
    }
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, fx.endColor);
    return gradient;
  }

  // Pattern periods are in em. Rasterise just one cell, then map it back to
  // its exact (fractional) size so preview and export keep the same phase.
  const periods = {
    foil: 1.35,
    prism: 0.86,
    stripe: 0.145,
    dot: 0.26,
    scan: 0.09,
    grid: 0.18,
    spark: 0.33,
    cross: 0.23,
    wave: 0.31,
    plaid: 0.36,
    stitch: 0.25,
  };
  function stops(gradient, pairs) {
    for (const [at, color] of pairs) gradient.addColorStop(at, color);
    return gradient;
  }
  function texture(ctx, { color, fx }, em) {
    const { finish, endColor, accentColor: ink = '#ffffff' } = fx;
    const size = em * periods[finish];
    if (!size) return null;
    const tile = document.createElement('canvas');
    const pixels = clamp(Math.ceil(size), 2, 512);
    tile.width = tile.height = pixels;
    const g = tile.getContext('2d');
    g.scale(pixels / 100, pixels / 100);
    g.fillStyle = g.strokeStyle = ink;
    let angle = 0;
    switch (finish) {
      case 'foil':
        angle = 23;
        g.fillStyle = stops(g.createLinearGradient(0, 0, 100, 0), [
          [0, color],
          [0.18, endColor],
          [0.36, ink],
          [0.42, '#ffffff'],
          [0.49, color],
          [0.64, endColor],
          [0.68, ink],
          [0.75, endColor],
          [1, color],
        ]);
        g.fillRect(0, 0, 100, 100);
        break;
      case 'prism':
        angle = fx.angle || 0;
        g.fillStyle = color;
        g.fillRect(0, 0, 100, 100);
        g.fillStyle = ink;
        g.fillRect(33, 0, 67, 100);
        g.fillStyle = endColor;
        g.fillRect(66, 0, 34, 100);
        break;
      case 'stripe':
        angle = 35;
        g.fillRect(33, 0, 34, 100);
        break;
      case 'scan':
        g.fillRect(0, 32, 100, 36);
        break;
      case 'dot':
        for (const n of [25, 75]) {
          g.beginPath();
          g.arc(n, n, 15, 0, Math.PI * 2);
          g.fill();
        }
        break;
      case 'grid':
        g.fillRect(42, 0, 16, 100);
        g.fillRect(0, 42, 100, 16);
        break;
      case 'spark':
        for (const [x, r] of [
          [29, 27],
          [77, 17],
        ]) {
          g.beginPath();
          g.moveTo(x, x - r);
          g.quadraticCurveTo(x, x, x + r, x);
          g.quadraticCurveTo(x, x, x, x + r);
          g.quadraticCurveTo(x, x, x - r, x);
          g.quadraticCurveTo(x, x, x, x - r);
          g.fill();
        }
        break;
      case 'cross':
        angle = 45;
        g.fillRect(39, 0, 22, 100);
        g.fillRect(0, 44, 100, 12);
        break;
      case 'wave':
        g.lineWidth = 10;
        for (const y of [25, 75]) {
          g.beginPath();
          g.moveTo(0, y);
          g.bezierCurveTo(35, y - 40, 65, y + 40, 100, y);
          g.stroke();
        }
        break;
      case 'plaid':
        g.globalAlpha = 0.6;
        g.fillRect(19, 0, 34, 100);
        g.fillRect(0, 19, 100, 34);
        g.globalAlpha = 1;
        g.fillRect(70, 0, 7, 100);
        g.fillRect(0, 70, 100, 7);
        break;
      case 'stitch':
        angle = -32;
        g.lineWidth = 13;
        g.lineCap = 'round';
        for (const n of [25, 75]) {
          g.beginPath();
          g.moveTo(n - 17, n);
          g.lineTo(n + 17, n);
          g.stroke();
        }
        break;
    }
    const pattern = ctx.createPattern(tile, 'repeat');
    const radians = (angle * Math.PI) / 180;
    const a = (size / pixels) * Math.cos(radians),
      b = (size / pixels) * Math.sin(radians);
    // Centre the middle prism band so even large cells display all three inks.
    const offset = finish === 'prism' ? -pixels / 2 : 0;
    pattern.setTransform({ a, b, c: -b, d: a, e: a * offset, f: b * offset });
    return pattern;
  }

  // Paint a second pass of the same glyphs before the karaoke mask. No
  // external images or full-size texture canvases are needed at 8K.
  function finishFace(ctx, style, layout, print) {
    const { color, fx } = style;
    const { finish, endColor, accentColor: ink = '#ffffff' } = fx;
    if (!finish || finish === 'plain' || fx.mix === 0) return;
    const { fontSize, width, height, lines, step, tx } = layout;
    const scale = (fx.patternScale ?? 100) / 100;
    ctx.globalAlpha = percent(fx.mix ?? 75);
    if (finish === 'chrome' || finish === 'split') {
      // Each wrapped line gets its own horizon, even on rotated text.
      const split = 0.5 + 0.18 * (scale - 1);
      const colors =
        finish === 'chrome'
          ? [
              [0, endColor],
              [0.18, color],
              [0.33, ink],
              [0.44, '#ffffff'],
              [0.49, color],
              [0.5, '#172339'],
              [0.57, endColor],
              [0.76, color],
              [0.87, ink],
              [1, endColor],
            ]
          : [
              [0, color],
              [split - 0.02, color],
              [split - 0.02, ink],
              [split + 0.02, ink],
              [split + 0.02, endColor],
              [1, endColor],
            ];
      const span = fontSize * 0.46 * (finish === 'chrome' ? 0.55 + 0.45 * scale : 1);
      lines.forEach((line, i) => {
        const y = (i - (lines.length - 1) / 2) * step;
        ctx.fillStyle = stops(ctx.createLinearGradient(0, y - span, 0, y + span), colors);
        ctx.fillText(line, tx, y);
      });
    } else if (finish === 'ribbon') {
      const angle = ((fx.angle || 0) * Math.PI) / 180;
      const dx = Math.cos(angle),
        dy = Math.sin(angle);
      const span = ((Math.abs(dx) * width + Math.abs(dy) * (height - fontSize * 0.32)) * scale) / 2;
      print(
        stops(ctx.createLinearGradient(-dx * span, -dy * span, dx * span, dy * span), [
          [0, color],
          [0.5, ink],
          [1, endColor],
        ])
      );
    } else if (finish === 'beam') {
      const span = Math.min(fontSize * 1.3, width * 0.35) * scale;
      print(
        stops(ctx.createLinearGradient(-span, -span * 0.45, span, span * 0.45), [
          [0, ink + '00'],
          [0.36, ink + '88'],
          [0.49, ink],
          [0.55, '#ffffff'],
          [0.63, ink + 'b0'],
          [1, ink + '00'],
        ])
      );
    } else {
      const pattern = texture(ctx, style, fontSize * scale);
      if (pattern) print(pattern);
    }
    ctx.globalAlpha = 1;
  }

  // Composite the stacked strokes, extrusion and face as a single transparent
  // layer. This applies opacity and shadow once, including during karaoke.
  let lyricLayers = new WeakMap();
  function lyricLayer(canvas, style, layout, highlight, index) {
    const { fx } = style;
    const { lines, matrix, fontSize, step, tx, unit, bounds, depth, sx, sy } = layout;
    const bold = layout.embolden || 0;
    const key = JSON.stringify([style, lines, fontSize, tx, unit, bounds.w, bounds.h, highlight, bold]);
    const layers = lyricLayers.get(canvas) || [];
    const cached = layers[index];
    if (cached?.key === key) return cached.layer;
    const layer = cached?.layer || document.createElement('canvas');
    // Extra space for stroke joins, diacritics and decorative overhangs.
    const pad = (scale) => Math.ceil(fontSize * scale * 0.55) + 2;
    const w = Math.ceil(bounds.w) + 2 * pad(sx),
      h = Math.ceil(bounds.h) + 2 * pad(sy);
    if (layer.width !== w) layer.width = w;
    if (layer.height !== h) layer.height = h;
    const ctx = layer.getContext('2d');
    ctx.reset();
    ctx.font = fontAt(style.font, fontSize, fx.weight);
    ctx.letterSpacing = (fontSize * (fx.tracking || 0)) / 100 + 'px';
    ctx.textBaseline = 'middle';
    ctx.textAlign = style.align || 'center';
    ctx.lineJoin = 'round';
    const hollow = fx.fill === 'hollow';
    const stroke = Math.min((style.stroke || 0) * unit, fontSize * 0.32);
    const inner = stroke || (hollow ? fontSize * 0.05 : 0);
    const outer = inner + (fontSize * (fx.outline || 0)) / 50;
    function print(color, thickness = 0) {
      // A single-weight display font can map 600 and 800 to identical
      // outlines. Expand its face as well as the colored strokes.
      if (thickness || bold) {
        ctx.lineWidth = thickness + bold;
        ctx.strokeStyle = color;
      }
      if (!thickness) ctx.fillStyle = color;
      lines.forEach((line, i) => {
        const y = (i - (lines.length - 1) / 2) * step;
        if (thickness || bold) ctx.strokeText(line, tx, y);
        if (!thickness) ctx.fillText(line, tx, y);
      });
    }
    function transform(offset) {
      ctx.setTransform(...matrix, w / 2 + (offset - depth / 2) * sx, h / 2 + (offset - depth / 2) * sy);
    }
    // Draw in screen space so extrusion stays down-right on mirrored type.
    const steps = Math.min(64, Math.ceil(depth * Math.max(sx, sy)));
    for (let i = steps; i > 0; i--) {
      transform((depth * i) / steps);
      if (outer) print(fx.depthColor, outer);
      if (!hollow) print(fx.depthColor);
    }
    transform(0);
    if (outer > inner) print(fx.outlineColor, outer);
    if (inner) print(stroke ? style.strokeColor : style.color, inner);
    if (!hollow) {
      print(lyricFill(ctx, style, layout));
      finishFace(ctx, style, layout, print);
    }
    if (highlight > 0) {
      // Highlight the face only. Clip in canvas space so flipped text still
      // progresses from the left of the screen to the right.
      ctx.resetTransform();
      ctx.beginPath();
      ctx.rect(0, 0, highlight === 1 ? w : (w - bounds.w) / 2 + bounds.w * highlight, h);
      ctx.clip();
      transform(0);
      print(fx.highlightColor, hollow ? inner : 0);
    }
    layers[index] = { key, layer };
    lyricLayers.set(canvas, layers);
    return layer;
  }

  function paintLyric(ctx, style, layout, progress, index = 0) {
    const { bounds, fontSize, lines, tx, step, unit, sx, sy } = layout;
    const { fx } = style;
    if (style.opacity === 0 || !lines.some(Boolean)) return;
    const entering = fx?.motion && fx.motion !== 'none' && fx.motion !== 'karaoke';
    const t = clamp(progress, 0, 1);
    if (entering && t === 0) return;
    ctx.save();
    ctx.globalAlpha = percent(style.opacity);
    const x = bounds.x + bounds.w / 2,
      y = bounds.y + bounds.h / 2;
    if (!fx) {
      // Old projects used a direct fill with a shadow on both passes.
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(8,18,25,.85)';
      ctx.translate(x, y);
      ctx.scale(sx, sy);
      ctx.shadowOffsetY = unit * 0.21 * sy;
      ctx.shadowBlur = unit * 0.65 * sy;
      ctx.font = fontAt(style.font, fontSize);
      ctx.fillStyle = style.color;
      ctx.textAlign = style.align || 'center';
      ctx.strokeStyle = style.strokeColor;
      ctx.lineWidth = Math.min(style.stroke * unit, fontSize * 0.32);
      lines.forEach((line, i) => {
        const baseline = (i - (lines.length - 1) / 2) * step;
        if (style.stroke > 0) ctx.strokeText(line, tx, baseline);
        ctx.fillText(line, tx, baseline);
      });
      ctx.restore();
      return;
    }
    const layer = lyricLayer(ctx.canvas, style, layout, fx.motion === 'karaoke' ? t : 0, index);
    ctx.shadowColor = 'transparent';
    if (fx.shadow === 'drop' || fx.shadow === 'glow') {
      const alpha = Math.round(255 * percent(fx.shadowOpacity))
        .toString(16)
        .padStart(2, '0');
      ctx.shadowColor = fx.shadowColor + alpha;
      ctx.shadowBlur = (fontSize * sy * fx.blur) / 100;
      ctx.shadowOffsetX = fx.shadow === 'drop' ? (fontSize * sx * fx.shadowX) / 100 : 0;
      ctx.shadowOffsetY = fx.shadow === 'drop' ? (fontSize * sy * fx.shadowY) / 100 : 0;
    }
    ctx.translate(x, y);
    if (t < 1 && entering) {
      if (fx.motion === 'wipe') {
        const mask = new Path2D();
        // Include the shadow in the sweep to avoid a sudden flash at the ends.
        const pad = fx.shadow === 'off' ? 0 : ctx.shadowBlur * 1.5 + Math.abs(ctx.shadowOffsetX);
        mask.rect(-x, -y, Math.max(0, x + (t - 0.5) * (bounds.w + 2 * pad)), ctx.canvas.height);
        ctx.clip(mask);
      } else {
        ctx.globalAlpha *= t;
        if (fx.motion === 'rise') ctx.translate(0, fontSize * sy * 0.65 * (1 - t));
        if (fx.motion === 'flip') ctx.scale(1, t);
        if (fx.motion === 'zoom') ctx.scale(0.7 + 0.3 * t, 0.7 + 0.3 * t);
      }
    }
    ctx.drawImage(layer, -layer.width / 2, -layer.height / 2);
    ctx.restore();
  }

  function drawLyric(
    ctx,
    style,
    text,
    box,
    unit = Math.min(ctx.canvas.width, ctx.canvas.height) / 100,
    progress = 1
  ) {
    const layout = lyricLayout(ctx.canvas, style, text, box, unit);
    paintLyric(ctx, style, layout, progress);
    return layout.bounds;
  }

  // Keep a credit together whenever a single name fits on a line. A long
  // individual name still gets the normal, grapheme-safe wrapping below.
  function creditRows(value, family, options) {
    const measure = (s) => textMetrics(s, family, Infinity, options).width;
    const names = value.split(' · '),
      widths = names.map(measure);
    const gap = measure(' · ') + (2 * options.tracking) / 100;
    function pack(limit) {
      const rows = [];
      let start = 0,
        used = 0;
      for (let i = 0; i < names.length; i++) {
        if (i > start && used + gap + widths[i] > limit) {
          rows.push(names.slice(start, i).join(' · '));
          start = i;
          used = 0;
        }
        used += (i > start ? gap : 0) + widths[i];
      }
      rows.push(names.slice(start).join(' · '));
      return rows;
    }
    return (limit) => {
      let rows = pack(limit);
      // Avoid a single orphan credit on the final line.
      if (rows.length > 1) {
        let low = 0,
          high = limit;
        for (let n = 0; n < 6; n++) {
          const mid = (high + low) / 2,
            attempt = pack(mid);
          if (attempt.length > rows.length) low = mid;
          else {
            high = mid;
            rows = attempt;
          }
        }
      }
      return rows.join('\n');
    };
  }

  function coverBlock(value, family, size, width, height, heading, names, style) {
    const text = value.trim();
    if (!text) return { w: 0, h: 0 };
    const fx = style?.fx;
    const options = fx ? { weight: fx.weight, tracking: fx.tracking }
      : heading ? { weight: 600, tracking: 10 } : { weight: 400, tracking: 6 };
    const leading = fx ? fx.leading / 100 : heading ? 1.34 : 1.57;
    const areaWidth = width;
    if (fx?.rotate) width = Math.min(width, height / Math.abs(Math.sin(fx.rotate * Math.PI / 180)));
    const credits = names ? creditRows(text, family, options) : null;
    const wrap = (px) => {
      const limit = width / px;
      return textMetrics(credits ? credits(limit) : text, family, limit, options);
    };
    let tm = wrap(size);
    if (tm.lines.length * leading * size > height) {
      let min = height / (leading * tm.lines.length),
        max = size;
      for (let i = 0; i < 7; i++) {
        const mid = (min + max) / 2;
        if (wrap(mid).lines.length * leading * mid <= height) min = mid;
        else max = mid;
      }
      size = min;
      tm = wrap(size);
    }
    if (heading && tm.lines.length > 1 && !text.includes('\n')) {
      const avg = textMetrics(text, family, Infinity, options).width / tm.lines.length;
      const balanced = textMetrics(text, family, Math.min(width / size, avg + 1.05), options);
      if (balanced.lines.length === tm.lines.length) tm = balanced;
    }
    size = Math.min(size, width / (tm.width || 1), height / (tm.lines.length * leading));
    if (fx) {
      const lineHeight = Math.max(leading, 1.22) + (tm.lines.length - 1) * leading;
      const shape = effectGeometry(fx, tm.width, lineHeight);
      size = Math.min(size, areaWidth / shape.ew, height / shape.eh);
      return {
        family, lines: tm.lines, size, step: size * leading, w: shape.ew * size, h: shape.eh * size,
        shape, width: tm.width * size, height: (1.22 + (tm.lines.length - 1) * leading) * size,
      };
    }
    const step = size * leading;
    return { ...options, family, lines: tm.lines, size, step, w: tm.width * size, h: step * tm.lines.length };
  }

  // A soft pool of light and faint record grooves on solid cards only.
  // Source-atop keeps the opacity of the user's tint exactly as requested.
  function coverLight(g, w, h, unit, color) {
    g.save();
    g.globalCompositeOperation = 'source-atop';
    const glow = g.createRadialGradient(w * 0.47, h * 0.42, 0, w * 0.47, h * 0.42, Math.hypot(w, h) * 0.52);
    glow.addColorStop(0, color + '1c');
    glow.addColorStop(0.6, color + '04');
    glow.addColorStop(1, '#00000040');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);
    g.lineWidth = 0.105 * unit;
    for (const [cx, cy] of [
      [-0.08 * w, h + unit * 15],
      [w + unit * 14, -unit * 9],
    ]) {
      for (const radius of [38, 39, 40, 41, 46, 55, 55.7]) {
        g.beginPath();
        g.strokeStyle = color + (radius === 46 ? '2e' : '10');
        g.arc(cx, cy, radius * unit, 0, 2 * Math.PI);
        g.stroke();
      }
    }
    g.restore();
  }

  function coverRule(g, x, y, width, unit, card) {
    g.save();
    g.translate(x, y);
    g.scale(unit, unit);
    const color = card.subtitleColor;
    g.globalAlpha = card.image ? 0.78 : 0.95;
    const span = width / unit / 2;
    g.fillStyle = stops(g.createLinearGradient(-span, 0, span, 0), [
      [0, color + '00'],
      [0.37, color + 'cd'],
      [0.63, color + 'cd'],
      [1, color + '00'],
    ]);
    g.fillRect(-span, -0.065, span - 6.6, 0.13);
    g.fillRect(6.6, -0.065, span - 6.6, 0.13);
    g.strokeStyle = color;
    g.lineCap = 'round';
    g.lineWidth = 0.29;
    g.beginPath();
    const bars = [1.62, 0.84, 1.17, 0.48, 0.71, 0.32, 0.12];
    for (let i = -6; i <= 6; i++) {
      const offset = i * 0.72,
        reach = bars[Math.abs(i)];
      g.moveTo(offset, -reach);
      g.lineTo(offset, reach);
    }
    g.stroke();
    g.restore();
  }

  function coverCaption(g, w, h, card, text, progress) {
    const unit = Math.min(w, h) / 100,
      width = w * 0.86;
    const hasSubtitle = Boolean(text.subtitle.trim());
    const title = coverBlock(
      text.title,
      card.font,
      card.titleSize * unit,
      width,
      h * (hasSubtitle ? 0.41 : 0.78),
      true,
      false,
      card.titleStyle
    );
    const divider = card.ornament && (title.h > 0 || hasSubtitle);
    const gap = divider ? 8 * unit : title.h && hasSubtitle ? 3 * unit : 0;
    const subtitle = coverBlock(
      text.subtitle,
      card.subtitleFont || card.font,
      card.subtitleSize * unit,
      width,
      h * 0.87 - title.h - gap,
      false,
      card.autoNames,
      card.subtitleStyle
    );
    const ruleWidth = divider ? Math.min(w * 0.72, clamp(title.w || subtitle.w, 38 * unit, 78 * unit)) : 0;
    const blockW = Math.max(title.w, subtitle.w, ruleWidth),
      blockH = title.h + gap + subtitle.h;
    const edgeX = blockW / 2 + w * 0.045,
      edgeY = blockH / 2 + h * 0.05;
    const x = clamp(w * percent(card.x), edgeX, w - edgeX),
      y = clamp(h * percent(card.y), edgeY, h - edgeY);
    const top = y - blockH / 2;
    function drawBlock(block, color, start, line) {
      if (!block.h) return;
      if (block.shape) {
        const style = card[line + 'Style'];
        const { a, b, c, d, depth } = block.shape;
        const layout = {
          bounds: rect(x, start + block.h / 2, block.w, block.h),
          sx: 1, sy: 1, matrix: [a, b, c, d], unit,
          fontSize: block.size, step: block.step, lines: block.lines,
          width: block.width, height: block.height,
          tx: block.size * style.fx.tracking / 200, depth: depth * block.size,
          embolden: style.fx.weight === 800 ? block.size * 0.026 : 0,
        };
        paintLyric(g, { ...style, color, font: block.family }, layout, progress[line] ?? 1, line === 'title' ? 0 : 1);
        return;
      }
      g.font = fontAt(block.family, block.size, block.weight);
      const spacing = (block.size * block.tracking) / 100;
      g.letterSpacing = spacing + 'px';
      g.fillStyle = color;
      g.shadowColor = '#030c1880';
      g.shadowBlur = block.size * 0.13;
      g.shadowOffsetY = block.size * 0.045;
      for (const [i, line] of block.lines.entries()) {
        if (line) g.fillText(line, x + spacing / 2, start + (i + 0.5) * block.step);
      }
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (divider) coverRule(g, x, top + title.h + gap / 2, ruleWidth, unit, card);
    drawBlock(title, card.color, top, 'title');
    drawBlock(subtitle, card.subtitleColor, top + title.h + gap, 'subtitle');
  }

  // Sample the newly drawn scene, never the previous frame's finished cover.
  // Lower resolutions need proportionally less blur, so even at 8K the two
  // scratch canvases need only a few hundred rows at the default strength.
  function frostScene(g, canvas, buffers, amount) {
    const short = Math.min(canvas.width, canvas.height);
    const scale = Math.min(1, 1080 / short, Math.max(240, 16000 / amount) / short);
    const w = Math.max(1, Math.round(canvas.width * scale)),
      h = Math.max(1, Math.round(canvas.height * scale));
    const sigma = (short * scale * amount) / 4000;
    const pad = Math.ceil(sigma * 4) + 2;
    const [small, padded] = buffers;
    if (small.width !== w) small.width = w;
    if (small.height !== h) small.height = h;
    if (padded.width !== w + pad * 2) padded.width = w + pad * 2;
    if (padded.height !== h + pad * 2) padded.height = h + pad * 2;
    const src = small.getContext('2d', { alpha: false });
    src.imageSmoothingQuality = 'high';
    src.drawImage(canvas, 0, 0, w, h);

    // Replicate the boundary texels before filtering to avoid dark edges.
    const edge = padded.getContext('2d', { alpha: false });
    edge.imageSmoothingEnabled = false;
    const strips = (n) => [
      [0, 1, 0, pad],
      [0, n, pad, n],
      [n - 1, 1, n + pad, pad],
    ];
    for (const [sx, sw, x, dw] of strips(w))
      for (const [sy, sh, y, dh] of strips(h)) edge.drawImage(small, sx, sy, sw, sh, x, y, dw, dh);
    src.filter = 'blur(' + sigma + 'px)';
    src.drawImage(padded, -pad, -pad);
    src.filter = 'none';

    // Put the blur behind the crisp text and tint. The entire composition
    // can then crossfade at exactly the same rate, even through thin strokes.
    g.save();
    g.globalCompositeOperation = 'destination-over';
    g.imageSmoothingQuality = 'high';
    g.drawImage(small, 0, 0, canvas.width, canvas.height);
    g.restore();
  }

  // Static covers reuse the same raster throughout a transition. Release
  // the cover and blur buffers before rendering the rest of a song.
  let coverLayers = new WeakMap();
  function paintCover(canvas, p, state, time) {
    const w = canvas.width,
      h = canvas.height;
    const cached = coverLayers.get(canvas);
    const card = state && p[state.side];
    if (!card || state.black === 1 || !state.alpha) {
      if (cached) {
        cached.layer.width = 1;
        if (cached.buffers) for (const buffer of cached.buffers) buffer.width = 1;
        coverLayers.delete(canvas);
      }
      if (!state?.black) return;
    }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.resetTransform();
    if (card && state.alpha && state.black < 1) {
      const { image, ...style } = card;
      const text = Model.coverText(p, state.side);
      const progress = {};
      for (const { line, clip, fx } of Model.coverMotions(p, state.side, text))
        progress[line] = Model.lyricProgress(clip, fx, time);
      const key = JSON.stringify([w, h, text, style, progress]);
      const layer = cached?.layer || document.createElement('canvas');
      const frost = !image && card.opacity < 100 && card.blur > 0;
      if (frost || cached?.key !== key || cached.image !== image) {
        if (layer.width !== w) layer.width = w;
        if (layer.height !== h) layer.height = h;
        const g = layer.getContext('2d');
        g.reset();
        if (image) {
          g.fillStyle = card.shade;
          g.fillRect(0, 0, w, h);
          g.imageSmoothingQuality = 'high';
          cover(g, image, { x: 0, y: 0, w, h });
        }
        g.globalAlpha = percent(card.opacity);
        g.fillStyle = card.shade;
        g.fillRect(0, 0, w, h);
        g.globalAlpha = 1;
        if (card.ornament && !image && card.opacity)
          coverLight(g, w, h, Math.min(w, h) / 100, card.subtitleColor);
        let buffers;
        if (frost) {
          buffers = cached?.buffers || [document.createElement('canvas'), document.createElement('canvas')];
          frostScene(g, canvas, buffers, card.blur);
        }
        coverCaption(g, w, h, card, text, progress);
        // An editor preview may request a draw while a replacement image is
        // decoding. Never retain a placeholder after that image becomes ready.
        if (!image || pictures.get(image)?.image.naturalWidth)
          coverLayers.set(canvas, { key, image, layer, buffers });
        else coverLayers.delete(canvas);
      }
      ctx.globalAlpha = state.alpha;
      ctx.drawImage(layer, 0, 0);
    }
    if (state.black) {
      ctx.globalAlpha = state.black;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  function draw(canvas, p, time, showCovers = true) {
    // A paused playhead can sit exactly at the exclusive end of the last cue.
    // Keep the visible arrangement from just before that boundary on a held result.
    if (showCovers && p.outro?.enabled && !p.outro.fadeBlack && time === p.duration) time -= 1e-7;
    const { boxes, labels, unit, captions } = composition(canvas, p, time);
    const state =
      showCovers && (p.intro || p.outro) && typeof Model !== 'undefined' && Model.coverAt?.(p, time);
    if (
      state &&
      (state.black === 1 || (state.alpha === 1 && (p[state.side].image || p[state.side].opacity === 100)))
    ) {
      paintCover(canvas, p, state, time);
      return boxes;
    }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.resetTransform();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    backdrop(canvas, ctx, p);
    const band = boxes.band;
    // Keep the portraits under a translucent card, but allow its title to
    // stand alone. Reveal captions smoothly as the intro fades away.
    const captionAlpha = state && p[state.side].hideLyrics ? 1 - state.alpha : 1;
    ctx.globalAlpha = percent(p.band.opacity) * captionAlpha;
    if (p.band.image) cover(ctx, p.band.image, band);
    else {
      ctx.fillStyle = p.band.color;
      ctx.fillRect(band.x, band.y, band.w, band.h);
    }
    ctx.globalAlpha = 1;

    function portrait(box, person, clips, index, harmony) {
      const r = box.w / 2;
      const cx = box.x + r,
        cy = box.y + r;
      const opacity = percent(person.opacity);
      if (!opacity || !r) return;
      const brightness = p.fadeMs ? Model.level(clips, time, p.fadeMs) : Number(!!active(clips, time));
      const fog = (1 - brightness) * percent(p.fog);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();
      // Composite the fog and the picture at the same user-specified opacity.
      // Two independent alpha passes would make a translucent idle avatar
      // more opaque than its active counterpart.
      ctx.globalAlpha = (opacity * (1 - fog)) / (1 - opacity * fog || 1);
      cover(ctx, person.art || faces[index % faces.length], box, person.zoom, person.panX, person.panY);
      if (fog) {
        ctx.globalAlpha = fog * opacity;
        ctx.fillStyle = '#252a30';
        ctx.fillRect(box.x, box.y, box.w, box.h);
      }
      if (harmony) {
        ctx.globalAlpha = opacity * (1 - fog * 0.75);
        ctx.strokeStyle = '#fff7df';
        ctx.lineWidth = r * 0.095;
        ctx.stroke();
      }
      ctx.restore();
    }
    p.people.forEach((person, i) => portrait(boxes.avatars[i], person, p.rows[i], i, false));
    p.people.forEach(({ harmony }, i) => {
      if (!harmony) return;
      const clips = harmony.clips.length ? harmony.clips : p.rows[i];
      portrait(boxes.harmonies[i], harmony, clips, i + 1, true);
    });

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(8,18,25,.85)';
    ctx.shadowOffsetY = unit * 0.21;
    ctx.shadowBlur = unit * 0.65;
    labels.forEach(({ name, fontSize, tx, ty }, i) => {
      const person = p.people[i];
      ctx.font = fontAt(person.nameFont, fontSize);
      ctx.fillStyle = person.nameColor;
      ctx.globalAlpha = percent(person.nameOpacity);
      ctx.strokeStyle = 'rgba(12,24,34,.34)';
      ctx.lineWidth = fontSize * 0.092;
      ctx.strokeText(name, tx, ty);
      ctx.fillText(name, tx, ty);
    });
    const layers = lyricLayers.get(canvas);
    if (layers && layers.length > captions.length) layers.length = captions.length;
    captions.forEach(({ clip, style, lyric }, index) => {
      if (!clip || !captionAlpha) return;
      const animated = style.fx?.motion && style.fx.motion !== 'none';
      const face = captionAlpha === 1 ? style : { ...style, opacity: style.opacity * captionAlpha };
      paintLyric(ctx, face, lyric, animated ? Model.lyricProgress(clip, style.fx, time) : 1, index);
    });
    ctx.restore();
    paintCover(canvas, p, state, time);
    return boxes;
  }

  function resetMetrics() {
    metrics.clear();
    lyricLayers = new WeakMap();
    coverLayers = new WeakMap();
  }
  window.Stage = Object.freeze({ prepare, draw, drawLyric, defaults, layout, lyricFrame, resetMetrics });
})();
