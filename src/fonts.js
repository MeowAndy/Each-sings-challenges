// Only fixed family identifiers are sent to the main process. Project data never supplies URLs.
(() => {
  'use strict';

  const sources = [
    ['Noto 简体黑体', '黑体', 'ESCNotoSansSC', 'notosanssc/NotoSansSC[wght].ttf'],
    ['霞鹜漫黑', '手绘', 'ESCMarker', 'lxgwmarkergothic/LXGWMarkerGothic-Regular.ttf'],
    ['站酷小薇体', '复古', 'ESCXiaoWei', 'zcoolxiaowei/ZCOOLXiaoWei-Regular.ttf'],
    ['站酷庆科黄油体', '圆角标题', 'ESCHuangYou', 'zcoolqingkehuangyou/ZCOOLQingKeHuangYou-Regular.ttf'],
    ['站酷快乐体', '活泼', 'ESCKuaiLe', 'zcoolkuaile/ZCOOLKuaiLe-Regular.ttf'],
    ['马善政毛笔楷书', '毛笔', 'ESCMaShan', 'mashanzheng/MaShanZheng-Regular.ttf'],
    ['龙藏体', '手写', 'ESCLongCang', 'longcang/LongCang-Regular.ttf'],
    ['志莽行书', '行书', 'ESCZhiMang', 'zhimangxing/ZhiMangXing-Regular.ttf'],
    ['流江毛笔草体', '草书', 'ESCLiuJian', 'liujianmaocao/LiuJianMaoCao-Regular.ttf'],
  ];
  const list = Object.freeze(sources.map(([name, style, family]) => Object.freeze({ name, style, family })));
  const files = new Map(sources.map(([, , family, file]) => [family, file]));
  const loaded = new Map();
  const available = new Set();

  const remote = /^(?:ESCCloud|ESCLocal)[a-f0-9]{20}$/;
  const info = new Map();
  async function catalog(refresh) {
    const result = await desktop.fontCatalog(refresh);
    for (const f of result.fonts) info.set(f.family, f);
    return result;
  }
  async function importFiles() {
    const added = await desktop.fontImport();
    for (const f of added) info.set(f.family, f);
    return added;
  }
  function load(family, network = true) {
    if (loaded.has(family)) return loaded.get(family);
    if (!files.has(family) && !remote.test(family)) return Promise.resolve();
    const ready = (async () => {
      let face;
      if (files.has(family)) {
        const url = new URL('fonts/' + files.get(family), document.baseURI);
        face = new FontFace(
          family,
          'url("' + url.href + '") format("truetype")',
          family === 'ESCNotoSansSC' ? { weight: '100 900' } : {}
        );
      } else {
        const bytes = await desktop.fontRead(family, network);
        face = new FontFace(family, bytes);
      }
      await face.load();
      document.fonts.add(face);
      available.add(family);
      Stage.resetMetrics();
      if (remote.test(family)) {
        for (const control of ['textStyles-font', 'nameStyles-nameFont']) {
          const sel = document.getElementById(control);
          if (sel && ![...sel.options].some((o) => o.value === family))
            sel.add(new Option(info.get(family)?.name || family, family));
        }
      }
      return face;
    })().catch((e) => {
      loaded.delete(family);
      throw e;
    });
    loaded.set(family, ready);
    return ready;
  }
  function missing(project) {
    return [
      ...new Set([
        ...Model.lyricTracks(project).flatMap(({ style, clips }) => [
          style.font, ...clips.filter((clip) => clip.typography).map((clip) => clip.typography.font),
        ]),
        project.intro?.font,
        project.intro?.subtitleFont,
        project.outro?.font,
        project.outro?.subtitleFont,
        ...project.people.map((p) => p.nameFont),
      ]),
    ].filter((f) => remote.test(f) && !available.has(f));
  }
  async function restore(project) {
    await Promise.allSettled(
      missing(project)
        .map((id) => loaded.get(id))
        .filter(Boolean)
    );
    const need = missing(project);
    if (!need.length) return [];
    await catalog(false);
    if (need.some((id) => id.startsWith('ESCCloud') && !info.has(id))) await catalog(true);
    const ask = [];
    for (const id of need) {
      const item = info.get(id);
      if (item?.cached) {
        try {
          await load(id, false);
          continue;
        } catch {}
      }
      if (item && !item.local) ask.push(item);
    }
    const mb = (ask.reduce((n, f) => n + f.size, 0) / 1048576).toFixed(1);
    if (
      ask.length &&
      await Prompts.confirm({
        icon: 'download', title: '下载工程所需字体？',
        message: '这个工程用到 ' + ask.length + ' 款本机尚未缓存的在线字体，合计约 ' + mb + ' MB。',
        hint: '取消后将暂时使用备用字体。', ok: '下载字体',
      })
    ) {
      for (const f of ask) await load(f.family).catch(() => {});
    }
    return missing(project).map(
      (id) => info.get(id)?.name || (id.startsWith('ESCLocal') ? '本地字体' : '在线字体') + ' ' + id.slice(-6)
    );
  }

  // Loading the catalogue is optional. Limit background decoding to two
  // families at a time so a selection can still load immediately.
  async function loadAll() {
    const fonts = [];
    for (let i = 0; i < list.length; i += 2) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      fonts.push(...(await Promise.all(list.slice(i, i + 2).map((f) => load(f.family)))));
    }
    return fonts;
  }

  window.FontLibrary = Object.freeze({
    list,
    load,
    loadAll,
    catalog,
    restore,
    missing,
    importFiles,
    onProgress: (fn) => desktop.fontProgress(fn),
  });
})();
