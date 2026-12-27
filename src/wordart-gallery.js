'use strict';

// Styles are plain data. The sample text, chosen font and all artwork stay on this machine.
const WordArt = (() => {
  const finishes = Object.freeze({
    plain: '无纹样',
    chrome: '镜面金属',
    foil: '镭射箔',
    ribbon: '三色渐变',
    split: '上下双色',
    prism: '棱镜色带',
    stripe: '斜条纹',
    dot: '波点',
    scan: '扫描线',
    grid: '方格',
    spark: '点点星光',
    cross: '菱格',
    wave: '水波纹',
    beam: '斜光',
    plaid: '格纹布',
    stitch: '缝线',
  });
  const id = (name) => document.getElementById(name);
  const cards = id('fxCards'),
    search = id('artSearch'),
    category = id('artCategory'),
    saved = id('artSaved'),
    reload = id('artReload'),
    status = id('artConnection'),
    empty = id('artEmpty');
  const storageKey = 'esc-wordart-favorites-v1';
  const favorites = new Set();
  try {
    const ids = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(ids)) for (const key of ids) if (typeof key === 'string') favorites.add(key);
  } catch {
    /* The gallery also works without persistent preferences. */
  }
  let view,
    lastCheck = 0;
  function mark(selected) {
    if (!view || selected === view.selected) return;
    view.tiles.get(view.selected)?.pick.setAttribute('aria-pressed', 'false');
    view.selected = selected;
    view.tiles.get(selected)?.pick.setAttribute('aria-pressed', 'true');
  }
  const clean = (text) => text.toLowerCase().replace(/\s/g, '');
  function keywords(item) {
    const fx = Model.lyricEffects(item.fx);
    return clean(
      [
        item.name,
        item.category,
        item.source,
        finishes[fx.finish],
        fx.depth ? '立体 3D' : '',
        fx.outline ? '双层 套边 描边' : '',
        fx.shadow === 'glow' ? '霓虹 发光' : '',
        fx.skew ? '倾斜' : '',
        fx.fill === 'hollow'
          ? '空心 镂空'
          : fx.fill === 'linear'
            ? '线性渐变'
            : fx.fill === 'radial'
              ? '径向渐变'
              : '纯色',
      ].join(' ')
    );
  }
  function filter(reset = true) {
    if (!view) return;
    let n = 0;
    const query = search.value.trim().toLowerCase().split(/\s+/);
    for (const { item, wrapper, terms } of view.tiles.values()) {
      const show =
        (!category.value || category.value === item.category) &&
        (!view.onlySaved || favorites.has(item.id)) &&
        query.every((q) => terms.includes(q));
      wrapper.hidden = !show;
      if (show) n++;
    }
    if (reset) cards.scrollTop = 0;
    saved.setAttribute('aria-pressed', String(view.onlySaved));
    saved.dataset.icon = 'star';
    saved.textContent = '收藏' + (favorites.size ? ' ' + favorites.size : '');
    id('artCount').textContent =
      n === view.tiles.size ? '共 ' + n + ' 套' : n + ' / ' + view.tiles.size + ' 套';
    empty.hidden = !!n;
    cards.hidden = !n;
    empty.firstElementChild.textContent =
      view.onlySaved && !favorites.size ? '点样式旁的星标，收藏常用艺术字' : '没有匹配的样式';
  }
  function starState(star, item) {
    const on = favorites.has(item.id);
    star.dataset.icon = on ? 'star-filled' : 'star';
    star.setAttribute('aria-pressed', String(on));
    star.title = (on ? '取消收藏' : '收藏') + '「' + item.name + '」';
    star.setAttribute('aria-label', star.title);
  }
  function tile(item) {
    const wrapper = document.createElement('article');
    const pick = document.createElement('button'),
      star = document.createElement('button');
    wrapper.dataset.id = item.id;
    pick.className = 'artPick';
    pick.title = item.name + ' · ' + item.category + ' · ' + item.source;
    pick.setAttribute('aria-pressed', String(item.id === view.selected));
    const canvas = document.createElement('canvas');
    const name = document.createElement('span');
    name.textContent = item.name;
    pick.append(canvas, name);
    pick.onclick = () => view?.choose(item);
    star.className = 'artStar';
    starState(star, item);
    star.onclick = () => {
      if (favorites.has(item.id)) favorites.delete(item.id);
      else favorites.add(item.id);
      try {
        localStorage.setItem(storageKey, JSON.stringify([...favorites]));
      } catch {
        status.textContent = '本次收藏仅在当前会话有效';
      }
      starState(star, item);
      filter(false);
    };
    wrapper.append(pick, star);
    view.tiles.set(item.id, { item, wrapper, pick, terms: keywords(item) });
    cards.append(wrapper);
    view.observer.observe(wrapper);
  }
  function populate(data) {
    if (view.revision === data.revision) return;
    const old = category.value;
    const categories = [...new Set(data.styles.map((s) => s.category))];
    category.replaceChildren(new Option('全部分类', ''), ...categories.map((c) => new Option(c, c)));
    if (categories.includes(old)) category.value = old;
    view.revision = data.revision;
    view.observer.disconnect();
    cards.replaceChildren();
    view.tiles.clear();
    for (const item of data.styles) tile(item);
    filter();
  }
  async function load(sync) {
    const current = view;
    reload.disabled = true;
    status.textContent = sync ? '正在同步…' : '读取本机样式…';
    try {
      const data = await desktop.wordArtCatalog(sync);
      if (current !== view) return;
      populate(data);
      if (data.online) lastCheck = Date.now();
      status.textContent =
        data.online || (!sync && Date.now() - lastCheck < 60000)
          ? 'GitHub 已同步'
          : sync
            ? '同步失败 · 使用本机样式'
            : '本机样式';
    } catch {
      if (current === view)
        status.textContent = view.tiles.size ? '同步失败 · 使用本机样式' : '读取失败，请刷新重试';
    } finally {
      if (current === view) reload.disabled = false;
    }
  }
  function close() {
    view?.observer.disconnect();
    view = null;
    cards.replaceChildren();
  }
  async function open(text, font, choose) {
    close();
    const sample =
      Array.from(
        new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(text.trim().split(/\r?\n/)[0]),
        (s) => s.segment
      )
        .slice(0, 6)
        .join('') || '山湖之间';
    search.value = '';
    category.replaceChildren(new Option('全部分类', ''));
    empty.hidden = true;
    cards.hidden = false;
    id('artCount').textContent = '';
    saved.setAttribute('aria-pressed', 'false');
    // Defer canvases until a row approaches the viewport. A large remote library
    // should not slow down the first dialog frame or allocate all bitmaps up front.
    const observer = new IntersectionObserver(
      (entries) => {
        if (view?.observer !== observer) return;
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting || !target.isConnected) continue;
          observer.unobserve(target);
          const { item } = view.tiles.get(target.dataset.id);
          const canvas = target.querySelector('canvas');
          canvas.width = 420;
          canvas.height = 124;
          const style = {
            ...item,
            fx: Model.lyricEffects(item.fx),
            font,
            size: 6.6,
            align: 'center',
            opacity: 100,
          };
          Stage.drawLyric(canvas.getContext('2d'), style, sample, { x: 16, y: 10, w: 388, h: 104 }, 10);
        }
      },
      { root: cards, rootMargin: '220px 0px' }
    );
    const current = (view = { observer, choose, onlySaved: false, selected: null, tiles: new Map() });
    await load(false);
    if (current === view && Date.now() - lastCheck >= 60000) await load(true);
  }
  search.oninput = category.onchange = () => filter();
  search.onkeydown = (e) => {
    if (e.key === 'Escape' && !e.isComposing && search.value) {
      e.preventDefault();
      search.value = '';
      filter();
    }
  };
  saved.onclick = () => {
    if (view) {
      view.onlySaved = !view.onlySaved;
      filter();
    }
  };
  empty.querySelector('button').onclick = () => {
    category.value = search.value = '';
    view.onlySaved = false;
    filter();
  };
  reload.onclick = () => load(true);
  id('artHome').onclick = () =>
    desktop.wordArtHome().catch(() => {
      status.textContent = '无法打开 GitHub';
    });
  return Object.freeze({ open, close, mark, finishes });
})();
