'use strict';
const Model = (() => {
  const MAX_PEOPLE = 100;
  const MAX_LYRIC_TRACKS = 16;
  const ratios = ['4:3', '16:9', '9:16', '1:1'];
  const clamp = (v, l, h) => Math.max(l, Math.min(h, v));
  const round = (v) => Math.round(v * 1000) / 1000;
  const fmt = (v, precision = 0) => {
    const n = Math.floor(v * 1000 + 0.00001);
    return (
      String(Math.floor(n / 60000)).padStart(2, '0') +
      ':' +
      String(Math.floor(n / 1000) % 60).padStart(2, '0') +
      (precision
        ? '.' +
          String(n % 1000)
            .padStart(3, '0')
            .slice(0, precision)
        : '')
    );
  };
  const size = (ratio, edge) => {
    const [w, h] = ratio.split(':').map(Number);
    const k = edge / Math.min(w, h);
    return [w, h].map((x) => Math.round((x * k) / 2) * 2);
  };
  const nameSegments = new Intl.Segmenter('zh', { granularity: 'grapheme' });
  function avatarName(filename, index) {
    const stem = filename.replace(/\.[^.]*$/, '').trim();
    return stem && Array.from(nameSegments.segment(stem)).length <= 10 ? stem : '头像' + (index + 1);
  }
  function singer(i, art, name = '歌手 ' + (i + 1)) {
    return {
      name,
      locked: false,
      art: art.avatars[i % art.avatars.length],
      opacity: 100,
      nameSize: 3.7,
      nameOpacity: 100,
      nameColor: '#ffffff',
      nameFont: '微软雅黑',
      zoom: 100,
      panX: 0,
      panY: 0,
      harmony: null,
    };
  }

  // Try each possible number of rows on one side of the lyric strip. Maximize
  // the common diameter, leaving room for the name and a margin in each cell.
  function place(p, first) {
    const n = p.people.length;
    if (!n) return;
    const [rw, rh] = p.ratio.split(':').map(Number);
    const w = (100 * rw) / Math.min(rw, rh);
    const h = (100 * rh) / Math.min(rw, rh);
    const upper = Math.ceil(n / 2);
    let rows = 1,
      diameter = 0;
    for (let r = 1; r <= upper; r++) {
      const columns = Math.ceil(upper / r);
      const d = Math.min(p.ratio === '1:1' ? 18 : 20, (w * 0.8) / columns, (h * 0.38 * 0.67) / r);
      if (d > diameter) {
        diameter = d;
        rows = r;
      }
    }
    let i = 0;
    for (const above of [true, false]) {
      const count = above ? upper : n - upper;
      const lines = Math.min(count, rows);
      for (let line = 0; line < lines; line++) {
        const columns = Math.ceil((count - line) / lines);
        const correction = (15 * diameter) / h;
        const y = (above ? 0 : 62) + (38 * (line + 0.5)) / lines + (above ? -correction : correction);
        const inset = p.ratio === '9:16' ? 18 : 16;
        for (let col = 0; col < columns; col++, i++) {
          if (i < first) continue;
          const u = p.people[i];
          // Re-expand a previously auto-sized name when singers are removed.
          const autoSize = (d) => round(Math.min(3.7, d * 0.2056));
          const nameSize =
            u.size && u.nameSize !== autoSize(u.size)
              ? Math.min(u.nameSize, autoSize(diameter))
              : autoSize(diameter);
          Object.assign(u, {
            x: ((col + 0.5) * 100) / columns,
            y: lines === 1 ? (above ? inset : 100 - inset) : y,
            size: diameter,
            nameSide: above ? 'bottom' : 'top',
            nameSize,
            dx: 0,
            dy: 0,
          });
        }
      }
    }
  }
  function arrange(p) {
    place(p, 0);
    return p;
  }
  function resetLayout(p) {
    arrange(p);
    Object.assign(p.band, { x: 50, y: 50, w: 100, h: 24, fullWidth: true });
    arrangeLyrics(p);
    for (const { style } of lyricTracks(p))
      Object.assign(style, { width: 92, height: 25, stretchX: 100, stretchY: 100 });
    return p;
  }

  // Keep the original row in its legacy slot. Extra captions have their own
  // appearance and cues, independent of changes to the number of singers.
  function lyricTracks(p) {
    return [{ style: p.lyric, clips: p.rows[p.people.length] }, ...(p.extraLyrics || [])];
  }
  function bandRegion(band) {
    const { x, y, w, h, fullWidth } = band;
    return { x: fullWidth ? 50 : x, y, w: fullWidth ? 100 : w, h };
  }
  // Captions use video coordinates. The backing strip is a separate visual
  // layer: no add, remove or layout operation reads its bounds.
  function arrangeLyrics(p) {
    const tracks = lyricTracks(p);
    tracks.forEach(({ style }, i) => Object.assign(style, {
      x: 50, y: round((i + 0.5) * 100 / tracks.length),
    }));
  }
  function newLyricY(p, tracks) {
    // Use a familiar lower/upper title position first. If one is occupied,
    // put only the new track into a free gap. Existing rows never move.
    const [w, h] = size(p.ratio, 1000);
    const unit = Math.min(w, h) / h;
    const occupied = [];
    for (const u of p.people) {
      const diameter = u.size * unit;
      if (u.opacity) occupied.push([u.y, diameter / 2]);
      if (u.name && u.nameOpacity) {
        const offset = diameter * 0.575 + u.nameSize * unit * 0.6;
        occupied.push([u.y + u.dy + (u.nameSide === 'bottom' ? offset : -offset), u.nameSize * unit * 0.61]);
      }
      if (u.harmony?.opacity) {
        const h = u.harmony;
        occupied.push([u.y + h.dy + (h.corner.startsWith('t') ? -0.31 : 0.31) * diameter, diameter * h.size / 200]);
      }
    }
    const distance = (y) => Math.min(...tracks.map(({ style }) => Math.abs(style.y - y)));
    const space = (y) => Math.min(distance(y) - 4 * unit,
      ...occupied.map(([center, half]) => Math.abs(center - y) - half));
    for (const y of [82, 18, 64, 36, 50])
      if (distance(y) >= 12 && space(y) >= 3.7 * unit) return y;
    let best = 50;
    for (let y = 5; y <= 95; y++)
      if (distance(y) > 3 && (distance(best) <= 3 || space(y) > space(best))) best = y;
    return best;
  }
  function addLyricTrack(p) {
    const tracks = lyricTracks(p), n = tracks.length;
    if (n >= MAX_LYRIC_TRACKS) throw new RangeError('最多可添加 ' + MAX_LYRIC_TRACKS + ' 条歌词轨。');
    const used = new Set(tracks.map(({ style }) => style.trackName));
    let suffix = n + 1;
    let trackName = n === 1 ? '和声' : '歌词 ' + suffix;
    while (used.has(trackName)) trackName = '歌词 ' + suffix++;
    const style = {
      ...copyStyle(p.lyric), trackName, hidden: false, locked: false, stretchX: 100, stretchY: 100,
      x: 50, y: newLyricY(p, tracks), width: 92, height: 25, align: 'center',
      size: Math.min(5.4, p.lyric.size), opacity: p.lyric.opacity || 100,
    };
    style.fx ??= lyricEffects({});
    p.extraLyrics.push({ style, clips: [] });
    return n;
  }
  function removeLyricTrack(p, index) {
    if (!p.extraLyrics.length || !Number.isInteger(index) || index < 0 || index > p.extraLyrics.length)
      throw new RangeError('请至少保留一条歌词轨。');
    if (index === 0) {
      const next = p.extraLyrics.shift();
      p.lyric = next.style;
      p.rows[p.people.length] = next.clips;
    } else p.extraLyrics.splice(index - 1, 1);
  }
  function clearTiming(p) {
    p.rows = Array.from({ length: p.people.length + 1 }, () => []);
    for (const track of p.extraLyrics) track.clips = [];
    for (const { style } of lyricTracks(p)) style.locked = false;
    for (const person of p.people) {
      person.locked = false;
      if (person.harmony) Object.assign(person.harmony, { clips: [], locked: false });
    }
  }
  // When the existing singers are locked in place, a new grid slot can
  // coincide with an old one. Fit new portraits into remaining gaps instead.
  function fillGaps(p, first) {
    const [rw, rh] = p.ratio.split(':').map(Number);
    const w = (100 * rw) / Math.min(rw, rh),
      h = (100 * rh) / Math.min(rw, rh);
    // Enclose a circle and the name on its inner side in a padded rectangle.
    const bounds = (u) => ({
      x: (u.x * w) / 100,
      y: (u.y * h) / 100 + (u.nameSide === 'bottom' ? 0.15 : -0.15) * u.size,
      halfW: 0.54 * u.size,
      halfH: 0.69 * u.size,
    });
    const taken = p.people.slice(0, first).map(bounds);
    for (const u of p.people.slice(first)) {
      const desired = bounds(u);
      let best = 0,
        distance = Infinity;
      const limit = u.size;
      function consider(x, y) {
        let d = Math.min(
          limit,
          Math.min(x, w - x) / 0.54,
          Math.min(y, h - y, Math.abs(y - h / 2) - h * 0.12) / 0.69
        );
        for (const occupied of taken) {
          if (d < best) return;
          const dx = (Math.abs(x - occupied.x) - occupied.halfW) / 0.54;
          const dy = (Math.abs(y - occupied.y) - occupied.halfH) / 0.69;
          d = Math.min(d, Math.max(dx, dy));
        }
        const delta = (x - desired.x) ** 2 + (y - desired.y) ** 2;
        if (d < 1 || d < best || (d === best && delta >= distance)) return;
        best = d;
        distance = delta;
        u.x = (x / w) * 100;
        u.y = ((y + (y < h / 2 ? -0.15 : 0.15) * d) / h) * 100;
        u.nameSide = y < h / 2 ? 'bottom' : 'top';
        u.size = d;
        u.nameSize = Math.max(1, Math.min(3.7, round(d * 0.2056)));
      }
      consider(desired.x, desired.y);
      if (best < limit) {
        const step = Math.min(2, limit / 4);
        for (let y = step; y <= 0.38 * h; y += step) {
          for (let x = step; x < w; x += step) {
            consider(x, y);
            consider(x, h - y);
          }
        }
      }
      taken.push(bounds(u));
    }
  }
  function resize(p, n, autoLayout = true) {
    if (!Number.isInteger(n) || n < 0 || n > MAX_PEOPLE) {
      throw new RangeError('主唱人数必须是 0 到 ' + MAX_PEOPLE + ' 之间的整数。');
    }
    const old = p.people.length;
    if (n < old) {
      p.people.splice(n, old - n);
      p.rows.splice(n, old - n);
    } else if (n > old) {
      const art = Stage.defaults();
      for (let i = old; i < n; i++) {
        p.people.push(singer(i, art));
        p.rows.splice(i, 0, []);
      }
    }
    place(p, autoLayout ? 0 : old);
    if (!autoLayout && old > 0 && n > old) fillGaps(p, old);
    return p;
  }
  function remove(p, i, autoLayout = false) {
    if (!Number.isInteger(i) || i < 0 || i >= p.people.length) throw new RangeError('请选择要删除的主唱。');
    p.people.splice(i, 1);
    p.rows.splice(i, 1);
    if (autoLayout) arrange(p);
    return p;
  }
  function addHarmony(p, i) {
    const u = p.people[i];
    if (!u) throw new RangeError('请选择和声所属的主唱。');
    if (!u.harmony) {
      const art = Stage.defaults().avatars;
      u.harmony = {
        locked: false,
        art: art[(i + 1) % art.length],
        name: '和声 ' + (i + 1),
        corner: u.nameSide === 'top' ? 'br' : 'tr',
        size: 55,
        opacity: 100,
        dx: 0,
        dy: 0,
        clips: [],
      };
    }
    return u.harmony;
  }
  function newCover(side) {
    const intro = side === 'intro';
    return {
      enabled: false,
      duration: 5,
      fade: 1.5,
      fadeIn: 1,
      fadeBlack: true,
      title: intro ? '' : '挑战成功',
      subtitle: '',
      autoTitle: intro,
      autoNames: intro,
      font: 'ESCNotoSansSC',
      subtitleFont: 'ESCNotoSansSC',
      hideLyrics: false,
      titleSize: 10,
      subtitleSize: 4,
      color: '#fff8e7',
      subtitleColor: '#eee2c8',
      titleStyle: null,
      subtitleStyle: null,
      x: 50,
      y: 50,
      shade: '#0e1c26',
      opacity: 32,
      blur: 40,
      image: '',
      ornament: true,
    };
  }
  function coverText(p, side) {
    const card = p[side];
    let { title, subtitle } = card;
    if (card.autoTitle)
      title =
        p.audioName
          .split(/[\\/]/)
          .pop()
          .replace(/\.[^.]+$/, '')
          .trim() || p.title;
    if (card.autoNames) {
      const names = [...p.people.map((u) => u.name), ...p.people.map((u) => u.harmony?.name)];
      subtitle = [...new Set(names.map((name) => name?.trim()).filter(Boolean))].join(' · ');
    }
    return { title, subtitle };
  }
  // Keep color and font in their existing fields for older readers. A null
  // style uses the original cover painter, down to its spacing and shadow.
  function coverDefaults(line) {
    const heading = line === 'title';
    return {
      stroke: 0, strokeColor: '#182435', opacity: 100,
      fx: lyricEffects({
        motion: 'none', weight: heading ? 600 : 400,
        tracking: heading ? 10 : 6, leading: heading ? 134 : 157,
        shadowColor: '#030c18', shadowOpacity: 50, blur: 13, shadowY: 4.5,
      }),
    };
  }
  function coverStyle(card, line) {
    const style = card[line + 'Style'];
    return {
      font: line === 'title' ? card.font : card.subtitleFont || card.font,
      color: line === 'title' ? card.color : card.subtitleColor,
      ...(style ? copyStyle(style) : coverDefaults(line)),
    };
  }
  function coverStylePatch(line, { color, stroke, strokeColor, opacity, fx }) {
    const style = { stroke, strokeColor, opacity, fx: lyricEffects(fx) };
    return {
      [line === 'title' ? 'color' : 'subtitleColor']: color,
      [line + 'Style']: JSON.stringify(style) === JSON.stringify(coverDefaults(line)) ? null : style,
    };
  }
  function copyCover(card) {
    return {
      ...card,
      titleStyle: card.titleStyle ? copyStyle(card.titleStyle) : null,
      subtitleStyle: card.subtitleStyle ? copyStyle(card.subtitleStyle) : null,
    };
  }
  // Reach the final state (result or black) even at the minimum export rate.
  const finalFrame = 1 / 24;
  const blackHold = (length) => clamp(length * 0.15, finalFrame, 0.15);
  const opaque = (card) => !!card.image || card.opacity === 100;
  function coverTiming(p, side) {
    const card = p[side];
    if (!card?.enabled) return null;
    const intro = side === 'intro';
    const first = p.intro?.enabled ? p.intro.duration : 0;
    const last = p.outro?.enabled ? p.outro.duration : 0;
    const scale = Math.min(1, p.duration / (first + last));
    // Fit within the song, keeping one exact shared boundary when the cards
    // touch. Reserve at least 50 ms at the end for very uneven short pairs.
    const split = last ? Math.min(first * scale, p.duration - 0.05) : p.duration;
    const touch = first + last >= p.duration;
    const a = intro ? 0 : touch ? split : p.duration - last;
    const b = intro ? (touch ? split : first) : p.duration;
    if (!intro && card.fadeBlack === false) {
      const fadeIn = Math.min(card.fadeIn * scale, b - a - finalFrame);
      return { a, b, fade: 0, fadeIn, hold: 0 };
    }
    const hold = intro ? 0 : blackHold(b - a);
    const available = b - a - hold;
    const enter = intro ? 0 : card.fadeIn;
    const factor = Math.min(scale, available / (enter + card.fade));
    return { a, b, fade: card.fade * factor, fadeIn: enter * factor, hold };
  }
  function smooth(value) {
    const x = clamp(value, 0, 1);
    return x * x * (3 - 2 * x);
  }
  function coverAt(p, time) {
    if (time < 0 || time > p.duration) return null;
    const intro = coverTiming(p, 'intro');
    if (intro && time < intro.b)
      return { side: 'intro', alpha: smooth((intro.b - time) / intro.fade), black: 0 };
    const outro = coverTiming(p, 'outro');
    if (!outro || time < outro.a) return null;
    return {
      side: 'outro',
      alpha: outro.fadeIn ? smooth((time - outro.a) / outro.fadeIn) : 1,
      black: outro.fade ? smooth(1 - (outro.b - outro.hold - time) / outro.fade) : 0,
    };
  }
  // Both text layers share the card's clock but can use different animations.
  // Stop the sweep before the final fade. Even a short, all-fade card gets
  // at least half of its visible time to show lettering.
  function coverMotions(p, side, text) {
    const card = p[side];
    const motions = [];
    for (const line of ['title', 'subtitle']) {
      const style = card?.[line + 'Style'];
      const fx = style?.fx;
      if (!card?.enabled || !style?.opacity || !fx?.motion || fx.motion === 'none') continue;
      text ??= coverText(p, side);
      const { a, b, fade, hold } = coverTiming(p, side);
      const clip = { a, b: Math.max((a + b - hold) / 2, b - hold - fade), text: text[line].trim() };
      const span = motionSpan(clip, fx);
      if (span) motions.push({ line, clip, fx, span });
    }
    return motions;
  }
  function create(demo = false) {
    const art = demo ? Stage.defaults() : null;
    const p = {
      title: demo ? '山湖合唱 · 示例' : '未命名工程',
      audioName: '',
      volume: 100,
      muted: false,
      duration: 120,
      intro: newCover('intro'),
      outro: newCover('outro'),
      ratio: '4:3',
      background: art?.background || '',
      bgOpacity: 100,
      bgZoom: 100,
      bgX: 0,
      bgY: 0,
      fog: 68,
      fadeMs: 180,
      band: {
        x: 50, y: 50, w: 100, h: 24, color: '#ffffff', opacity: demo ? 32 : 40,
        fullWidth: true, image: '', savedOpacity: 40,
      },
      extraLyrics: [],
      lyric: {
        trackName: '主唱',
        hidden: false,
        locked: false,
        x: 50,
        y: 50,
        size: 6.6,
        freeX: false,
        font: '楷体',
        color: '#fff6d9',
        opacity: 100,
        stroke: 0.3,
        strokeColor: '#594a37',
        align: 'center',
        fx: lyricEffects({}),
      },
      people: [],
      rows: [[]],
    };
    if (demo) {
      const names = ['小雨', '星野', '阿青', '岚岚', '木子', '北辰', '阿唱', '南风'];
      p.people = names.map((name, i) => singer(i, art, name));
      p.rows = [
        [
          [0, 15],
          [45, 55],
        ],
        [
          [15, 30],
          [90, 105],
        ],
        [
          [60, 90],
          [105, 115],
        ],
        [
          [30, 45],
          [95, 105],
        ],
        [
          [10, 25],
          [50, 60],
        ],
        [
          [35, 50],
          [80, 95],
        ],
        [
          [70, 80],
          [105, 120],
        ],
        [
          [25, 35],
          [55, 65],
          [95, 110],
        ],
      ].map((row) => row.map(([a, b]) => ({ a, b })));
      p.rows.push(
        Array.from({ length: 12 }, (_, i) => ({
          a: 10 * i,
          b: 10 * (i + 1),
          text: i >= 6 && i < 9 ? '第' + ['一', '二', '三'][i - 6] + '句示例' : '示例歌词 ' + (i + 1),
        }))
      );
    }
    return resetLayout(p);
  }
  // Omit fx on legacy projects so their original text rendering remains unchanged.
  const lyricDefaults = Object.freeze({
    fill: 'solid',
    finish: 'plain',
    accentColor: '#ffffff',
    patternScale: 100,
    mix: 75,
    endColor: '#ef9269',
    angle: 90,
    outline: 0,
    outlineColor: '#fff7e2',
    shadow: 'drop',
    shadowColor: '#081219',
    shadowOpacity: 85,
    blur: 10,
    shadowX: 0,
    shadowY: 3,
    depth: 0,
    depthColor: '#734138',
    rotate: 0,
    flipX: false,
    flipY: false,
    skew: 0,
    tracking: 0,
    leading: 122,
    weight: 600,
    motion: 'fade',
    motionMs: 400,
    highlightColor: '#ffcf55',
  });
  const effectRanges = {
    patternScale: [50, 200],
    mix: [0, 100],
    angle: [0, 360],
    outline: [0, 16],
    shadowOpacity: [0, 100],
    blur: [0, 50],
    shadowX: [-40, 40],
    shadowY: [-40, 40],
    depth: [0, 24],
    rotate: [-180, 180],
    skew: [-35, 35],
    tracking: [0, 50],
    leading: [90, 200],
    motionMs: [100, 2000],
  };
  const effectOptions = {
    finish: [
      'plain',
      'chrome',
      'foil',
      'ribbon',
      'split',
      'prism',
      'stripe',
      'dot',
      'scan',
      'grid',
      'spark',
      'cross',
      'wave',
      'beam',
      'plaid',
      'stitch',
    ],
    fill: ['solid', 'linear', 'radial', 'hollow'],
    shadow: ['off', 'drop', 'glow'],
    motion: ['none', 'fade', 'rise', 'flip', 'zoom', 'wipe', 'karaoke'],
    weight: [400, 600, 800],
  };
  function lyricEffects(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('歌词效果格式无效。');
    const fx = { ...lyricDefaults };
    for (const key of Object.keys(fx)) {
      const v = data[key];
      if (v === undefined) continue;
      const range = effectRanges[key];
      const ok = range
        ? Number.isFinite(v) && v >= range[0] && v <= range[1]
        : effectOptions[key]
          ? effectOptions[key].includes(v)
          : key.endsWith('Color')
            ? typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
            : typeof v === 'boolean';
      if (!ok) throw Error('歌词效果参数无效。');
      fx[key] = v;
    }
    return fx;
  }
  function copyStyle(style) {
    const result = { ...style };
    if (style.fx) result.fx = { ...style.fx };
    return result;
  }
  function copyClip(c) {
    const clip = { ...c };
    if (c.style) clip.style = copyStyle(c.style);
    if (c.typography) clip.typography = { ...c.typography };
    if (c.layout) clip.layout = { ...c.layout };
    return clip;
  }
  function cueLayout({ x, y, width, height, align, stretchX, stretchY, freeX }) {
    return { x, y, width, height, align, stretchX, stretchY, freeX };
  }
  // Font and point size have an independent scope from word art. Applying an
  // effect to a full track must leave a title's local type settings untouched.
  function cueStyle(style, clip) {
    return clip?.style || clip?.typography || clip?.layout
      ? { ...style, ...clip.style, ...clip.typography, ...clip.layout } : style;
  }
  function motionSpan(clip, fx) {
    if (!clip.text || !fx?.motion || fx.motion === 'none') return 0;
    if (fx.motion === 'karaoke') return clip.b - clip.a;
    // Very brief cues must remain legible even at 24 FPS.
    if (clip.b - clip.a < 0.1) return 0;
    return Math.min((clip.b - clip.a) / 2, fx.motionMs / 1000);
  }
  function lyricProgress(clip, fx, time) {
    const span = motionSpan(clip, fx);
    if (!span) return 1;
    const x = clamp((time - clip.a) / span, 0, 1);
    return fx.motion === 'karaoke' ? x : 1 - (1 - x) ** 3;
  }
  function copy(p) {
    return {
      ...p,
      intro: p.intro ? copyCover(p.intro) : newCover('intro'),
      outro: p.outro ? copyCover(p.outro) : newCover('outro'),
      people: p.people.map((v) => ({
        ...v,
        harmony: v.harmony ? { ...v.harmony, clips: v.harmony.clips.map((c) => ({ ...c })) } : null,
      })),
      lyric: copyStyle(p.lyric),
      extraLyrics: (p.extraLyrics || []).map(({ style, clips }) => ({
        style: copyStyle(style), clips: clips.map(copyClip),
      })),
      band: { ...p.band },
      rows: p.rows.map((r) => r.map(copyClip)),
    };
  }
  // Older readers require an image. Store a transparent pixel for an empty
  // background on disk so those versions also show the plain canvas.
  const transparentPixel =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVQYV2NgAAIAAAUAAarVyFEAAAAASUVORK5CYII=';
  // Keep references to the built-in illustrations stable across releases.
  function portable(project) {
    const out = copy(project),
      art = Stage.defaults();
    if (!out.background) out.background = transparentPixel;
    else if (out.background === art.background) out.background = 'builtin:sky';
    function reference(src, i) {
      const idx = art.avatars.indexOf(src);
      if (idx === -1) return src;
      return idx === i % art.avatars.length ? 'builtin:avatar' : 'builtin:avatar:' + idx;
    }
    out.people.forEach((u, i) => {
      u.art = reference(u.art, i);
      if (u.harmony) u.harmony.art = reference(u.harmony.art, i + 1);
    });
    return out;
  }
  function parse(input) {
    const p = create();
    // Keep projects authored before the new default visually unchanged, including
    // those with no effects at all or an older, partial effects object.
    delete p.lyric.fx;
    function savedEffects(data) {
      const fx = lyricEffects(data);
      if (data.motion === undefined) fx.motion = 'none';
      return fx;
    }
    const art = Stage.defaults();
    const check = (ok) => {
      if (!ok) throw Error('工程数据无效或版本不兼容。');
    };
    check(input && Array.isArray(input.people) && Array.isArray(input.rows));
    const n = input.people.length;
    check(n <= MAX_PEOPLE && input.rows.length === n + 1);
    function take(src, dest, cover = false) {
      check(src && typeof src === 'object' && !Array.isArray(src));
      for (const k of Object.keys(dest)) {
        let v = src[k];
        if (typeof dest[k] === 'object') continue;
        // Earlier cards tinted sharp footage and always faded to black.
        if (cover && v === undefined && k === 'blur') v = 0;
        if (cover && v === undefined && (k === 'fadeBlack' || k === 'hideLyrics')) continue;
        if (cover && v === undefined && k === 'subtitleFont') v = src.font;
        if (v === undefined && ['locked', 'freeX', 'nameSide', 'width', 'height', 'stretchX', 'stretchY', 'fadeMs', 'volume', 'muted'].includes(k))
          continue;
        check(typeof v === typeof dest[k]);
        if (typeof v === 'number') {
          check(Number.isFinite(v));
          if (k === 'duration') check(v >= 0.1 && v <= (cover ? 120 : 86400));
          else if (k === 'fade') check(v >= 0.1 && v <= 15);
          else if (k === 'fadeIn') check(v >= 0 && v <= 15);
          else if (k === 'titleSize') check(v >= 2 && v <= 24);
          else if (k === 'subtitleSize') check(v >= 1 && v <= 12);
          else if (k === 'volume') check(Number.isInteger(v) && v >= 0 && v <= 200);
          else if (k === 'fadeMs') check(v >= 0 && v <= 800);
          else if (k === 'stretchX' || k === 'stretchY') check(v >= 10 && v <= 500);
          else if (['size', 'nameSize', 'w', 'h', 'width', 'height'].includes(k)) check(v > 0 && v <= 100);
          else if (['zoom', 'bgZoom'].includes(k)) check(v >= 100 && v <= 300);
          else if (['dx', 'dy', 'bgX', 'bgY', 'panX', 'panY'].includes(k)) check(v >= -100 && v <= 100);
          else check(v >= 0 && v <= 100);
        } else if (k === 'background' || k === 'art' || k === 'image') {
          if (k === 'art' && v === 'builtin:avatar') continue;
          if (k === 'background' && v === 'builtin:sky') v = art.background;
          if (k === 'background' && v === transparentPixel) v = '';
          if (k === 'art' && /^builtin:avatar:\d+$/.test(v)) v = art.avatars[Number(v.split(':')[2])];
          check(
            typeof v === 'string' &&
              (v === dest[k] ||
                (k === 'background' && v === art.background) ||
                (k === 'art' && art.avatars.includes(v)) ||
                /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v))
          );
        } else if (typeof v === 'string') {
          check(v.length <= (k === 'subtitle' ? 4000 : cover && k === 'title' ? 200 : 300));
          if (k === 'shade' || k.toLowerCase().includes('color')) check(/^#[a-f0-9]{6}$/i.test(v));
        }
        dest[k] = v;
      }
    }
    p.fadeMs = 0; // Projects saved before fades were introduced used hard cuts.
    take(input, p);
    for (const side of ['intro', 'outro']) {
      if (input[side] === undefined) continue;
      take(input[side], p[side], true);
      for (const key of ['titleStyle', 'subtitleStyle']) {
        const style = input[side][key];
        if (style == null) continue;
        const appearance = { stroke: 0, strokeColor: '', opacity: 100 };
        take(style, appearance);
        check(appearance.stroke <= 2);
        p[side][key] = { ...appearance, fx: savedEffects(style.fx) };
      }
    }
    check(ratios.includes(p.ratio));
    resize(p, n);
    function readLyricStyle(src, dest) {
      check(src && typeof src === 'object' && !Array.isArray(src));
      take({ trackName: '主唱', hidden: false, ...src }, dest);
      if (src.fx !== undefined) dest.fx = savedEffects(src.fx);
      check(['left', 'center', 'right'].includes(dest.align) && dest.trackName.length <= 24);
      return dest;
    }
    const defaultStyle = { ...p.lyric };
    readLyricStyle(input.lyric, p.lyric);
    const band = input.band;
    check(band && typeof band === 'object' && !Array.isArray(band));
    take({
      fullWidth: band.w === 100 && band.x === 50, image: '', savedOpacity: 40, ...band,
    }, p.band);
    check(p.band.savedOpacity > 0);
    function clips(list, lyrics = false) {
      check(Array.isArray(list) && list.length < 20000);
      let end = 0;
      return list.map(({ a, b, text, style, typography, layout }) => {
        check(Number.isFinite(a) && a >= end && Number.isFinite(b) && b > a && b <= 86400);
        end = b;
        if (!lyrics) return { a, b };
        check(typeof text === 'string' && text.length <= 500);
        const line = { a, b, text };
        if (typography !== undefined) {
          const type = { font: '', size: 1 };
          take(typography, type);
          check(type.font.trim().length && type.size >= 1 && type.size <= 100);
          line.typography = type;
        }
        if (layout !== undefined) {
          const position = cueLayout(defaultStyle);
          take(layout, position);
          check(['left', 'center', 'right'].includes(position.align));
          line.layout = position;
        }
        if (style === undefined) return line;
        const appearance = { color: '', stroke: 0, strokeColor: '', opacity: 100 };
        take(style, appearance);
        check(appearance.stroke <= 2);
        return { ...line, style: { ...appearance, fx: savedEffects(style.fx) } };
      });
    }
    p.people.forEach((u, i) => {
      take(input.people[i], u);
      check(['top', 'bottom'].includes(u.nameSide));
      const h = input.people[i].harmony;
      if (h !== undefined && h !== null) {
        const voice = addHarmony(p, i);
        take(h, voice);
        check(['tl', 'tr', 'bl', 'br'].includes(voice.corner));
        voice.clips = clips(h.clips);
      }
    });
    p.rows = input.rows.map((list, i) => clips(list, i === n));
    if (input.extraLyrics !== undefined) {
      check(Array.isArray(input.extraLyrics) && input.extraLyrics.length < MAX_LYRIC_TRACKS);
      p.extraLyrics = input.extraLyrics.map((track) => {
        check(track && typeof track === 'object' && !Array.isArray(track));
        return { style: readLyricStyle(track.style, { ...defaultStyle }), clips: clips(track.clips, true) };
      });
    }
    return p;
  }
  // Fade only inside the selected interval. Abutting clips are continuous
  // (e.g. splitting a long take must not introduce a momentary dip).
  function envelope(clips, i, fadeMs) {
    const { a, b } = clips[i];
    const enter = i === 0 || clips[i - 1].b < a - 1e-8;
    const exit = i === clips.length - 1 || clips[i + 1].a > b + 1e-8;
    const length = Math.min(fadeMs / 1000, (b - a) / Math.max(1, Number(enter) + Number(exit)));
    return { a, b, rise: enter ? length : 0, fall: exit ? length : 0 };
  }
  function level(clips, time, fadeMs = 0) {
    const i = clips.findIndex((c) => c.a <= time && time < c.b);
    if (i < 0) return 0;
    if (!fadeMs) return 1;
    const { a, b, rise, fall } = envelope(clips, i, fadeMs);
    const x = Math.min(rise ? (time - a) / rise : 1, fall ? (b - time) / fall : 1, 1);
    return smooth(x);
  }
  function transitioning(p, time) {
    const card = coverAt(p, time);
    if (card) {
      if (card.black === 1) return false;
      if (card.alpha < 1 || card.black > 0) return true;
      if (coverMotions(p, card.side).some(({ clip, span }) => time < clip.a + span)) return true;
      if (opaque(p[card.side])) return false;
    }
    for (const { style, clips } of lyricTracks(p)) {
      if (style.hidden) continue;
      const cue = clips.find((c) => c.a <= time && time < c.b);
      if (cue && time < cue.a + motionSpan(cue, cue.style?.fx || style.fx)) return true;
    }
    if (!p.fadeMs || !p.fog) return false;
    const moving = (clips) => {
      const i = clips.findIndex((c) => c.a <= time && time < c.b);
      if (i < 0) return false;
      const { a, b, rise, fall } = envelope(clips, i, p.fadeMs);
      return (rise > 0 && time < a + rise) || (fall > 0 && time >= b - fall);
    };
    return p.people.some((u, i) => moving(p.rows[i]) || (u.harmony?.clips.length && moving(u.harmony.clips)));
  }
  function changes(p, fps) {
    const points = new Set([0]);
    const limit = Math.ceil(p.duration * fps - 1e-8);
    function add(time) {
      const frame = Math.ceil(time * fps - 1e-8);
      if (frame >= 0 && frame < limit) points.add(frame);
    }
    // Animate every output frame during a fade. The shared set deduplicates
    // simultaneous performers and leaves static spans as a single hold.
    function ramp(a, b) {
      const end = Math.min(limit, Math.ceil(b * fps - 1e-8));
      for (let j = Math.floor(a * fps + 1e-8) + 1; j < end; j++) points.add(j);
    }
    function visit(row, animate) {
      row.forEach(({ a, b }, i) => {
        if (a >= p.duration) return;
        add(a);
        add(b);
        if (!animate || !p.fadeMs || !p.fog) return;
        const { rise, fall } = envelope(row, i, p.fadeMs);
        if (rise) {
          ramp(a, a + rise);
          add(a + rise);
        }
        if (fall) {
          add(b - fall);
          ramp(b - fall, b);
        }
      });
    }
    p.people.forEach((u, i) => {
      visit(p.rows[i], true);
      if (u.harmony) visit(u.harmony.clips, true);
    });
    for (const { style, clips } of lyricTracks(p)) {
      if (style.hidden) continue;
      visit(clips, false);
      for (const cue of clips) {
        if (cue.a >= p.duration) break;
        const span = motionSpan(cue, cue.style?.fx || style.fx);
        if (span) {
          ramp(cue.a, cue.a + span);
          add(cue.a + span);
        }
      }
    }
    // Do not export invisible singer fades or karaoke frames under a static
    // opaque card. A translucent card still lets those animations show through.
    const intro = coverTiming(p, 'intro');
    const outro = coverTiming(p, 'outro');
    if (intro || outro) {
      const hiddenUntil = intro && opaque(p.intro) ? intro.b : 0;
      const hiddenFrom = outro
        ? opaque(p.outro)
          ? outro.a + outro.fadeIn
          : outro.b - outro.hold
        : p.duration;
      for (const frame of points) {
        if (frame && (frame / fps < hiddenUntil || frame / fps >= hiddenFrom)) points.delete(frame);
      }
      function transition(start, end) {
        ramp(start, end);
        add(end);
      }
      // Add lettering after pruning hidden background frames on opaque cards.
      for (const side of ['intro', 'outro']) {
        for (const { clip, span } of coverMotions(p, side)) {
          add(clip.a);
          transition(clip.a, clip.a + span);
        }
      }
      if (intro) transition(intro.b - intro.fade, intro.b);
      if (outro) {
        transition(outro.a, outro.a + outro.fadeIn);
        if (outro.fade) {
          const end = outro.b - outro.hold;
          transition(end - outro.fade, end);
        }
      }
    }
    return [...points].sort((a, b) => a - b);
  }
  // Work from the box at pointer-down. This keeps the diagonal corner still
  // through changes of direction and avoids compounding rounding errors.
  function resizeLyric(style, frame, canvas, corner, dx, dy, proportional) {
    const { box, natural, region } = frame;
    const { width: W, height: H } = canvas;
    const sx = corner.endsWith('e') ? 1 : -1;
    const sy = corner.startsWith('s') ? 1 : -1;
    const fixedX = box.x + (sx > 0 ? 0 : box.w);
    const fixedY = box.y + (sy > 0 ? 0 : box.h);
    const baseW = region ? W : natural.w;
    const baseH = region ? H : natural.h;
    const min = region ? 1 : 10;
    const max = region ? 100 : 500;
    const minW = baseW * min / 100, minH = baseH * min / 100;
    // Keep a handle on the canvas, including when a pre-existing region
    // extends beyond one edge. Never flip text by crossing the fixed corner.
    const maxW = Math.min(baseW * max / 100, Math.max(box.w, sx > 0 ? W - fixedX : fixedX));
    const maxH = Math.min(baseH * max / 100, Math.max(box.h, sy > 0 ? H - fixedY : fixedY));
    let w = clamp(box.w + sx * dx, minW, maxW);
    let h = clamp(box.h + sy * dy, minH, maxH);
    if (proportional) {
      const scale = clamp(
        1 + (sx * dx * box.w + sy * dy * box.h) / (box.w ** 2 + box.h ** 2),
        Math.max(minW / box.w, minH / box.h),
        Math.min(maxW / box.w, maxH / box.h)
      );
      w = box.w * scale;
      h = box.h * scale;
    }
    const result = {};
    if (Math.abs(w - box.w) > 0.0001) {
      // A left/right aligned lyric is anchored to the edge of its wrapping
      // area. Translate its visible center back to the stored area center.
      const anchor = region || style.freeX ? 0 : style.align === 'left' ? -0.5 : style.align === 'right' ? 0.5 : 0;
      const x = fixedX + sx * w / 2 - anchor * (W * style.width / 100 - w);
      result.x = clamp(round(100 * x / W), 0, 100);
      result[region ? 'width' : 'stretchX'] = clamp(round(100 * w / baseW), min, max);
    }
    if (Math.abs(h - box.h) > 0.0001) {
      result.y = clamp(round(100 * (fixedY + sy * h / 2) / H), 0, 100);
      result[region ? 'height' : 'stretchY'] = clamp(round(100 * h / baseH), min, max);
    }
    return result;
  }

  function parseLrc(src, duration) {
    const list = [];
    const offset = Number(src.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1] || 0) / 1000;
    for (const line of src.split(/\r?\n/)) {
      const regex = /\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
      const text = line.replace(regex, '').trim().slice(0, 500);
      for (const [, m, s, f = '0'] of line.matchAll(regex)) {
        const a = Math.max(0, round(60 * Number(m) + Number(s) + Number('0.' + f) + offset));
        if (a < duration) list.push({ a, text });
      }
    }
    list.sort((a, b) => a.a - b.a);
    return list
      .map(({ a, text }, i) => ({ a, text, b: list[i + 1]?.a ?? duration }))
      .filter((c) => c.text && c.b > c.a);
  }
  return {
    MAX_PEOPLE,
    avatarName,
    MAX_LYRIC_TRACKS,
    lyricTracks,
    bandRegion,
    addLyricTrack,
    removeLyricTrack,
    arrangeLyrics,
    clearTiming,
    newCover,
    copyCover,
    coverStyle,
    coverStylePatch,
    coverMotions,
    coverText,
    coverTiming,
    coverAt,
    lyricDefaults,
    lyricEffects,
    lyricProgress,
    cueStyle,
    cueLayout,
    resizeLyric,
    copyClip,
    create,
    copy,
    portable,
    parse,
    resetLayout,
    arrange,
    resize,
    remove,
    addHarmony,
    level,
    transitioning,
    changes,
    clamp,
    round,
    fmt,
    size,
    parseLrc,
  };
})();
if (typeof module !== 'undefined') module.exports = Model;
