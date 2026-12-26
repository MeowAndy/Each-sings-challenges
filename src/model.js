'use strict';
const Model = (() => {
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
  function resetLayout(p) {
    const portrait = p.ratio === '9:16',
      square = p.ratio === '1:1';
    p.people.forEach((u, i) =>
      Object.assign(u, {
        x: 12.5 + (i % 4) * 25,
        y: i < 4 ? (portrait ? 18 : 16) : portrait ? 82 : 84,
        size: square ? 18 : 20,
        dx: 0,
        dy: 0,
      })
    );
    Object.assign(p.lyric, { x: 50, y: 50 });
    Object.assign(p.band, { x: 50, y: 50, w: 100, h: 24 });
  }
  function create(demo = false) {
    const art = Stage.defaults();
    const names = ['小雨', '星野', '阿青', '岚岚', '木子', '北辰', '阿唱', '南风'];
    const p = {
      title: demo ? '山湖合唱 · 示例' : '未命名工程',
      audioName: '',
      duration: 120,
      ratio: '4:3',
      background: art.background,
      bgOpacity: 100,
      bgZoom: 100,
      bgX: 0,
      bgY: 0,
      fog: 68,
      band: { x: 50, y: 50, w: 100, h: 24, color: '#ffffff', opacity: 32 },
      lyric: {
        x: 50,
        y: 50,
        size: 6.6,
        font: '楷体',
        color: '#fff6d9',
        opacity: 100,
        stroke: 0.3,
        strokeColor: '#594a37',
        align: 'center',
      },
      people: names.map((name, i) => ({
        name: demo ? name : '歌手 ' + (i + 1),
        art: art.avatars[i],
        opacity: 100,
        nameSize: 3.7,
        nameOpacity: 100,
        nameColor: '#ffffff',
        nameFont: '微软雅黑',
        zoom: 100,
        panX: 0,
        panY: 0,
      })),
      rows: Array.from({ length: 9 }, () => []),
    };
    resetLayout(p);
    if (demo) {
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
    return p;
  }
  function copy(p) {
    return {
      ...p,
      people: p.people.map((v) => ({ ...v })),
      lyric: { ...p.lyric },
      band: { ...p.band },
      rows: p.rows.map((r) => r.map((v) => ({ ...v }))),
    };
  }
  // Keep references to the built-in illustrations stable across releases.
  function portable(project) {
    const out = copy(project),
      art = Stage.defaults();
    if (out.background === art.background) out.background = 'builtin:sky';
    out.people.forEach((u, i) => {
      if (u.art === art.avatars[i]) u.art = 'builtin:avatar';
    });
    return out;
  }
  function parse(input) {
    const p = create();
    const check = (ok) => {
      if (!ok) throw Error('工程数据无效或版本不兼容。');
    };
    function take(src, dest) {
      for (const k of Object.keys(dest)) {
        const v = src[k];
        if (typeof dest[k] === 'object') continue;
        check(typeof v === typeof dest[k]);
        if (typeof v === 'number') {
          check(Number.isFinite(v));
          if (k === 'duration') check(v >= 0.1 && v <= 86400);
          else if (['size', 'nameSize', 'w', 'h'].includes(k)) check(v > 0 && v <= 100);
          else if (['zoom', 'bgZoom'].includes(k)) check(v >= 100 && v <= 300);
          else if (['dx', 'dy', 'bgX', 'bgY', 'panX', 'panY'].includes(k)) check(v >= -100 && v <= 100);
          else check(v >= 0 && v <= 100);
        } else if (k === 'background' || k === 'art') {
          if ((k === 'art' && v === 'builtin:avatar') || (k === 'background' && v === 'builtin:sky'))
            continue;
          check(v === dest[k] || /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v));
        } else {
          check(v.length <= 300);
          if (k.toLowerCase().includes('color')) check(/^#[a-f0-9]{6}$/i.test(v));
        }
        dest[k] = v;
      }
    }
    take(input, p);
    check(ratios.includes(p.ratio) && input.people.length === 8 && input.rows.length === 9);
    take(input.lyric, p.lyric);
    check(['left', 'center', 'right'].includes(p.lyric.align));
    take(input.band, p.band);
    p.people.forEach((u, i) => take(input.people[i], u));
    p.rows = input.rows.map((list, i) => {
      check(list.length < 20000);
      let end = 0;
      return list.map(({ a, b, text }) => {
        check(Number.isFinite(a) && a >= end && Number.isFinite(b) && b > a && b <= 86400);
        end = b;
        if (i !== 8) return { a, b };
        check(typeof text === 'string' && text.length <= 500);
        return { a, b, text };
      });
    });
    return p;
  }
  function changes(p, fps) {
    const points = new Set([0]);
    for (const r of p.rows)
      for (const c of r)
        for (const sec of [c.a, c.b]) {
          const frame = Math.ceil(sec * fps - 1e-8);
          if (frame < Math.ceil(p.duration * fps - 1e-8)) points.add(frame);
        }
    return [...points].sort((a, b) => a - b);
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
  return { create, copy, portable, parse, resetLayout, changes, clamp, round, fmt, size, parseLrc };
})();
if (typeof module !== 'undefined') module.exports = Model;
