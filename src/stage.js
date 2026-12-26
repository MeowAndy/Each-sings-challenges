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

  async function prepare(p) {
    const ticket = ++generation;
    const requested = new Set([p.background || sky, ...faces]);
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
  const fontAt = (family, size) =>
    `600 ${size}px ${family || 'Microsoft YaHei'}, "Microsoft YaHei", sans-serif`;

  function textMetrics(value, family, maxEm = Infinity) {
    const id = JSON.stringify([value, family, maxEm]);
    if (metrics.has(id)) return metrics.get(id);
    meter.font = fontAt(family, 100);
    const measure = (text) => meter.measureText(text).width / 100;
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

    const b = p.band;
    const band = rect((b.x * W) / 100, (b.y * H) / 100, (b.w * W) / 100, (b.h * H) / 100);
    const l = p.lyric;
    const text = String(active(p.rows[p.people.length], time)?.text || '');
    const maxWidth = W * percent(l.width ?? 92);
    const maxHeight = H * percent(l.height ?? 25);
    let fontSize = Math.max(0.01, l.size * unit);
    let tm = textMetrics(text, l.font, maxWidth / fontSize);
    // Long lines can use multiple rows. When the stack would obscure the
    // default names, shrink it and reflow into the space that is available.
    for (let attempt = 0; attempt < 3; attempt++) {
      const height = tm.lines.length * fontSize * 1.22;
      if (height <= maxHeight || tm.lines.length === 1) break;
      fontSize *= Math.pow(maxHeight / height, attempt === 2 ? 1 : 0.5);
      tm = textMetrics(text, l.font, maxWidth / fontSize);
    }
    fontSize = Math.min(fontSize, maxWidth / (tm.width || 1), maxHeight / (1.22 * tm.lines.length));
    const w = Math.min(maxWidth, Math.max(text ? 1 : 2.5, tm.width) * fontSize);
    const h = fontSize * 1.22 * tm.lines.length;
    const anchor = l.align === 'left' ? -0.5 : l.align === 'right' ? 0.5 : 0;
    const x = (l.x * W) / 100 + (maxWidth - w) * anchor;
    const lyric = rect(clamp(x, w / 2, W - w / 2), (l.y * H) / 100, w, h);
    return {
      boxes: { avatars, harmonies, names, lyric, band },
      labels,
      unit,
      lines: tm.lines,
      fontSize,
      tx: lyric.x + (0.5 + anchor) * w,
    };
  }

  function layout(canvas, p, time) {
    return composition(canvas, p, time).boxes;
  }

  // Keep a single background layer per canvas. The preview and export canvases
  // can have independent resolutions and can be discarded by the host freely.
  const backgrounds = new WeakMap();
  function backdrop(canvas, ctx, p) {
    const w = canvas.width,
      h = canvas.height,
      src = p.background || sky;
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
      cover(g, src, { x: 0, y: 0, w, h }, p.bgZoom, p.bgX, p.bgY);
      cache = { image, transform, layer };
      if (image?.naturalWidth) backgrounds.set(canvas, cache);
    }
    ctx.drawImage(cache.layer, 0, 0);
  }

  function draw(canvas, p, time) {
    const { boxes, labels, unit, lines, fontSize, tx } = composition(canvas, p, time);
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.resetTransform();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    backdrop(canvas, ctx, p);
    const band = boxes.band;
    ctx.globalAlpha = percent(p.band.opacity);
    ctx.fillStyle = p.band.color;
    ctx.fillRect(band.x, band.y, band.w, band.h);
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
    const style = p.lyric;
    ctx.globalAlpha = percent(style.opacity);
    ctx.font = fontAt(style.font, fontSize);
    ctx.fillStyle = style.color;
    ctx.textAlign = style.align || 'center';
    ctx.strokeStyle = style.strokeColor;
    ctx.lineWidth = Math.min(style.stroke * unit, fontSize * 0.32);
    lines.forEach((line, i) => {
      if (!line) return;
      const y = boxes.lyric.y + (i + 0.5) * fontSize * 1.22;
      if (style.stroke > 0) ctx.strokeText(line, tx, y);
      ctx.fillText(line, tx, y);
    });
    ctx.restore();
    return boxes;
  }

  window.Stage = Object.freeze({ prepare, draw, defaults, layout });
})();
