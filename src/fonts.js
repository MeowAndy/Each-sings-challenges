// Only bundled family identifiers map to URLs. Names from project files
// or system fonts are never interpreted as paths or remote resources.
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

  async function load(family) {
    if (!files.has(family)) return;
    if (loaded.has(family)) return loaded.get(family);
    const url = new URL('fonts/' + files.get(family), document.baseURI);
    const options = family === 'ESCNotoSansSC' ? { weight: '100 900' } : {};
    const face = new FontFace(family, 'url("' + url.href + '") format("truetype")', options);
    const ready = face
      .load()
      .then((font) => {
        document.fonts.add(font);
        return font;
      })
      .catch((error) => {
        loaded.delete(family);
        throw error;
      });
    loaded.set(family, ready);
    return ready;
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

  window.FontLibrary = Object.freeze({ list, load, loadAll });
})();
