'use strict';

// This dialog only chooses a family. The editor owns project changes and history.
window.FontGallery = (() => {
  const $ = (id) => document.getElementById(id);
  const dialog = $('fontDlg');
  const tabs = [...$('fontTabs').querySelectorAll('button')];
  const builtins = FontLibrary.list.map((font) => ({ ...font, builtin: true, cached: true }));
  const hint = '点击样字即可使用。在线字体按需下载到本机，缺少的字符由备用字体显示。';
  const scopes = {
    all: () => true,
    ready: (f) => f.cached || f.local,
    cloud: (f) => !f.builtin && !f.local,
    local: (f) => f.local,
  };
  let session;

  function element(tag, className, text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }
  function message(text = hint, error = false) {
    $('fontStatus').textContent = text;
    $('fontStatus').dataset.error = error;
  }
  function errorText(error) {
    return String(error?.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }
  function failure(error) {
    message(errorText(error), true);
  }
  function connection(state) {
    $('fontConnection').textContent = {
      loading: '正在同步 GitHub 目录…',
      online: 'GitHub 目录已同步',
      offline: '同步失败，显示本机目录',
    }[state];
    $('fontConnection').dataset.state = state;
    $('fontRefresh').disabled = state === 'loading';
  }
  function sizeOf(bytes) {
    if (!bytes) return 'TTF';
    return bytes < 1048576 ? Math.ceil(bytes / 1024) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB';
  }
  function progress({ family, percent }) {
    if (!session || session.pending !== family) return;
    const bar = $('fontProgress');
    bar.hidden = false;
    if (Number.isFinite(percent)) bar.value = percent;
    else bar.removeAttribute('value');
    const card = session.tiles.get(family);
    if (card) {
      const status = bar.hasAttribute('value') ? Math.floor(bar.value) + '%' : '连接中…';
      card.querySelector('.fontUse').textContent = status;
      message('正在下载「' + card.querySelector('b').textContent + '」　' + status);
    }
  }
  async function choose(f) {
    const view = session;
    if (!view || view.pending) return;
    view.pending = f.family;
    $('fontImport').disabled = true;
    $('geziOpen').disabled = true;
    message(f.cached || f.local ? '正在加载「' + f.name + '」…' : '正在下载「' + f.name + '」…');
    const pick = view.tiles.get(f.family).querySelector('.fontPick');
    const action = pick.querySelector('.fontUse');
    const label = action.textContent;
    pick.setAttribute('aria-busy', 'true');
    try {
      await FontLibrary.load(f.family);
      // A completed background download must never change a later project.
      if (view !== session || !dialog.open) return;
      view.apply(f.family);
      dialog.close();
    } catch (error) {
      if (view === session) failure(error);
    } finally {
      if (view === session) {
        view.pending = null;
        $('fontProgress').hidden = true;
        $('fontImport').disabled = false;
        $('geziOpen').disabled = false;
        pick.removeAttribute('aria-busy');
        action.textContent = label;
      }
    }
  }
  function card(f, loaded) {
    const tile = element('article', 'fontTile');
    tile.dataset.family = f.family;
    const ready = !!(f.cached || f.local);
    const active = f.family === session.family && (ready || loaded);
    const pick = element('button', 'fontPick' + (active ? ' active' : ''));
    pick.setAttribute('aria-pressed', active);
    pick.title = [f.name, f.designer, f.license].filter(Boolean).join(' · ');
    const info = element('span', 'fontInfo');
    info.append(element('b', '', f.name), element('em', '', f.style));
    const sample = f.style === '西文' ? 'Sing Together' : session.sample;
    let preview;
    if (!loaded && f.preview?.startsWith('data:image/png;base64,')) {
      preview = element('img', 'fontSample');
      preview.alt = '';
      preview.loading = 'lazy';
      preview.src = f.preview;
    } else {
      preview = element('span', 'fontSample', sample);
      preview.style.fontFamily = f.family;
      preview.setAttribute('aria-hidden', 'true');
      // Many local TTFs can be large. Load a missing sample on focus or hover,
      // never download cloud files simply because a card scrolled into view.
      if (!loaded && f.local) {
        const show = () => {
          pick.onmouseenter = pick.onfocus = null;
          FontLibrary.load(f.family).catch(() => {});
        };
        pick.onmouseenter = pick.onfocus = show;
      }
    }
    const details = element('span', 'fontDetails');
    const storage = f.builtin ? '内置' : f.local ? '本地导入' : f.cached ? '已下载' : sizeOf(f.size);
    details.append(
      element('span', '', storage),
      element('span', 'fontUse', active ? '使用中' : ready ? '使用' : '下载并使用')
    );
    pick.append(info, preview, details);
    pick.onclick = () => choose(f);
    tile.append(pick);
    if (!f.local) {
      const license = element('a', 'fontLicense', '授权');
      license.href = '#';
      license.title = f.license || 'SIL Open Font License 1.1';
      license.setAttribute('aria-label', '查看' + f.name + '的授权');
      license.onclick = (event) => {
        event.preventDefault();
        desktop.fontLicense(f.family).catch(failure);
      };
      tile.append(license);
    }
    return tile;
  }
  function filter(reset = true) {
    const { fonts, tiles, scope } = session;
    const query = $('fontSearch').value.trim().toLowerCase();
    const style = $('fontCategory').value;
    const results = fonts.filter(
      (f) =>
        (!style || f.style === style) &&
        [f.name, f.designer, f.style, f.license].some((v) => v?.toLowerCase().includes(query))
    );
    for (const tab of tabs) {
      tab.setAttribute('aria-pressed', scope === tab.dataset.scope);
      tab.querySelector('span').textContent = results.filter(scopes[tab.dataset.scope]).length;
    }
    const visible = new Set(results.filter(scopes[scope]).map((f) => f.family));
    for (const [family, tile] of tiles) tile.hidden = !visible.has(family);
    $('fontEmpty').hidden = visible.size > 0;
    $('fontEmpty').querySelector('b').textContent =
      query || style
        ? '没有匹配的字体，试试其他名称或风格。'
        : scope === 'local'
          ? '还没有导入字体，点击右上角“导入 TTF”添加。'
          : '暂无在线字体，请刷新目录。';
    if (reset) $('fontResults').scrollTop = 0;
  }
  function render(items) {
    const { tiles } = session;
    const fonts = [...builtins, ...items];
    session.fonts = fonts;
    const loaded = new Set(Array.from(document.fonts, (face) => face.family));
    const families = new Set();
    for (const f of fonts) {
      families.add(f.family);
      // Keep focus and the current download visible when an online refresh arrives.
      if (tiles.has(f.family) && (f.builtin || session.pending === f.family)) continue;
      const tile = card(f, loaded.has(f.family));
      if (tiles.has(f.family)) tiles.get(f.family).replaceWith(tile);
      else $(f.builtin ? 'fontCards' : 'fontCloudCards').append(tile);
      tiles.set(f.family, tile);
    }
    for (const [family, tile] of tiles)
      if (!families.has(family)) {
        tile.remove();
        tiles.delete(family);
      }
    const dropdown = $('fontCategory');
    const previous = dropdown.value;
    const styles = new Set(fonts.map((f) => f.style).filter(Boolean));
    dropdown.replaceChildren(new Option('全部风格', ''), ...[...styles].map((s) => new Option(s, s)));
    if (styles.has(previous)) dropdown.value = previous;
    filter(false);
  }
  async function refresh(online = true) {
    const view = session;
    if (online) connection('loading');
    try {
      const data = await FontLibrary.catalog(online);
      if (view !== session || !dialog.open) return;
      if (online) {
        connection(data.online ? 'online' : 'offline');
        view.synced = true;
      } else if (view.synced) return;
      const fonts = new Map(data.fonts.map((f) => [f.family, f]));
      for (const f of view.imports) fonts.set(f.family, f);
      render([...fonts.values()]);
    } catch {
      if (view === session && online) connection('offline');
    }
  }
  async function importFiles() {
    const view = session;
    $('fontImport').disabled = true;
    try {
      const files = await FontLibrary.importFiles();
      if (!files.length || view !== session || !dialog.open) return;
      view.imports.push(...files);
      const items = new Map(view.fonts.filter((f) => !f.builtin).map((f) => [f.family, f]));
      for (const f of files) items.set(f.family, f);
      view.scope = files.every((font) => font.local) ? 'local' : 'ready';
      $('fontSearch').value = $('fontCategory').value = '';
      render([...items.values()]);
      view.tiles.get(files[0].family)?.scrollIntoView({ block: 'nearest' });
      message('已导入 ' + files.length + ' 款字体。点击样字使用，发布前请确认字体授权。');
    } catch (error) {
      if (view === session) failure(error);
    } finally {
      if (view === session) $('fontImport').disabled = false;
    }
  }
  function open({ name, title, sample, family, apply }) {
    if (dialog.open) return;
    session?.unsubscribe?.();
    session = {
      sample: sample || '山湖之间的歌',
      family,
      apply,
      scope: 'all',
      imports: [],
      tiles: new Map(),
    };
    $('fontTitle').textContent = title || (name ? '姓名字体库' : '歌词字体库');
    $('fontSearch').value = $('fontCategory').value = '';
    $('fontProgress').hidden = true;
    $('fontImport').disabled = false;
    $('geziOpen').disabled = false;
    $('fontCards').replaceChildren();
    $('fontCloudCards').replaceChildren();
    message();
    render([]);
    dialog.showModal();
    $('fontResults').scrollTop = 0;
    session.unsubscribe = FontLibrary.onProgress(progress);
    refresh(false);
    refresh(true);
  }
  dialog.onclose = () => {
    if (dialog.open) return;
    session?.unsubscribe?.();
    session = null;
    $('fontCards').replaceChildren();
    $('fontCloudCards').replaceChildren();
  };
  for (const tab of tabs)
    tab.onclick = () => {
      session.scope = tab.dataset.scope;
      filter();
    };
  $('fontSearch').oninput = $('fontCategory').onchange = () => filter();
  $('fontSearch').onkeydown = (e) => {
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault();
      dialog.close();
    }
  };
  $('fontReset').onclick = () => {
    session.scope = 'all';
    $('fontSearch').value = $('fontCategory').value = '';
    filter();
  };
  $('fontFolder').onclick = () => desktop.fontFolder().catch(failure);
  $('fontRefresh').onclick = () => refresh();
  $('fontImport').onclick = importFiles;

  const gezi = $('geziDlg');
  function geziNote(text, error = false) {
    $('geziFeedback').textContent = text;
    $('geziFeedback').dataset.error = error;
  }
  $('geziOpen').onclick = () => {
    geziNote(
      '已打开 GeZi 时，选“仅复制链接”。首次打开请选择解压好的 GeZi-download.exe，再到 GeZi 中粘贴链接并解析。'
    );
    gezi.showModal();
  };
  gezi.onclose = () => {
    $('geziLink').value = '';
  };
  for (const site of gezi.querySelectorAll('[data-site]')) {
    site.onclick = () =>
      desktop.gezi('site', site.dataset.site).catch((err) => geziNote(errorText(err), true));
  }
  async function handoff(action) {
    $('geziCopy').disabled = $('geziLaunch').disabled = true;
    try {
      const copied = await desktop.gezi(action, $('geziLink').value);
      if (copied) geziNote('链接已复制。在 GeZi 中按 Ctrl+V 粘贴并解析，选择要下载的字体文件。');
      else geziNote('已取消打开 GeZi。');
    } catch (err) {
      geziNote(errorText(err), true);
      $('geziLink').focus();
    } finally {
      $('geziCopy').disabled = $('geziLaunch').disabled = false;
    }
  }
  $('geziCopy').onclick = () => handoff('copy');
  $('geziLaunch').onclick = () => handoff('launch');
  $('geziImport').onclick = () => {
    gezi.close();
    return importFiles();
  };
  return Object.freeze({ open });
})();
