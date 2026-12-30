'use strict';

const assert = require('node:assert/strict');
const { runEditor } = require('./editor-driver.cjs');

// Measure only the painted sample, excluding the card's name and buttons.
// DOM text color alone cannot catch white-on-white transparent PNGs.
async function checkInk(app, sample, theme) {
  const image = await sample.screenshot();
  const ink = await app.evaluate(({ nativeImage }, base64) => {
    const bytes = nativeImage.createFromBuffer(Buffer.from(base64, 'base64')).toBitmap();
    let dark = 0, light = 0;
    for (let i = 0; i < bytes.length; i += 4) {
      const average = (bytes[i] + bytes[i + 1] + bytes[i + 2]) / 3;
      if (average < 115) dark++;
      if (average > 160) light++;
    }
    return { dark, light };
  }, image.toString('base64'));
  assert(ink.dark > 50 && ink.light > 50, theme + ' sample lacks contrast ' + JSON.stringify(ink));
  assert.equal(ink.dark < ink.light, theme === 'day', 'wrong ink for ' + theme);
}

runEditor(async ({ app, page, history, idle, shot }) => {
  const click = (id) => page.click('#' + id);
  const key = (value) => page.keyboard.press(value);
  const close = async () => {
    await key('Escape');
    await page.waitForSelector('#fontDlg', { state: 'hidden' });
  };
  const cloud = async (title) => {
    await page.waitForSelector('#fontDlg[open]');
    assert.equal(await page.innerText('#fontTitle'), title);
    await page.click('#fontTabs [data-scope=cloud]');
    await page.waitForFunction(() => !$('fontRefresh').disabled && $('fontCloudCards').childElementCount);
    const card = page.locator('#fontCloudCards .fontPick').filter({ hasText: '玄冬楷书' });
    const image = card.locator('img.fontSample');
    await image.evaluate((img) => img.decode());
    return image;
  };
  const state = () => page.evaluate(() => [JSON.stringify(p), dirty, past.length, future.length]);
  const start = await state();
  for (const theme of ['day', 'night']) {
    if (theme === 'night') await click('theme');
    await page.click('[data-tab=lyrics]');
    await click('lyricLibrary');
    await checkInk(app, page.locator('#fontCards span.fontSample').first(), theme);
    const image = await cloud('歌词字体库');
    await page.mouse.move(2, 2);
    await checkInk(app, image, theme);
    await shot('font-' + theme);
    await image.hover();
    await checkInk(app, image, theme);
    await page.fill('#fontSearch', '方舟像素');
    await checkInk(app, page.locator('#fontCloudCards img.fontSample:visible').first(), theme);
    await close();
    assert.deepEqual(await state(), start);
  }
  await click('theme');
  await click('editCovers');
  for (const [side, title, subtitle] of [['片头', '歌名', '名单'], ['片尾', '标题', '寄语']]) {
    if (side === '片尾') await click('coverOutro');
    for (const [button, label] of [['coverLibrary', title], ['coverSubtitleLibrary', subtitle]]) {
      await click(button);
      await checkInk(app, await cloud(side + label + '字体库'), 'day');
      await close();
      assert(await page.isVisible('#coverDlg'));
    }
  }
  await click('coverCancel');
  assert.deepEqual(await state(), start);
  assert.equal(await page.evaluate(() => [...document.fonts].some((f) => f.family.startsWith('ESCCloud'))), false);
  console.log('Real image and native font samples in light and dark, hover, search and both cover pickers passed.');

  await page.click('[data-tab=people]');
  await click('addMember');
  await idle();
  await click('addMember');
  await idle();
  const before = await state();
  const menu = '#nameStyles-nameFont';
  const browse = page.locator('#nameLibrary');
  assert.equal(await page.locator(menu + ' > #nameLibrary:first-child').count(), 1);
  await page.click('details:has(#nameStyles) summary');
  await page.locator('.right').evaluate((panel) => { panel.scrollTop = panel.scrollHeight; });
  await page.click(menu);
  await page.waitForSelector(menu + ':open');
  await shot('name-font-menu');
  const anchor = await browse.boundingBox();
  await page.mouse.move(anchor.x + 35, anchor.y + anchor.height + 50);
  await page.mouse.wheel(0, 900);
  await page.waitForFunction(() => {
    const last = $('nameStyles-nameFont').options.item($('nameStyles-nameFont').length - 1);
    const r = last.getBoundingClientRect();
    return last.contains(document.elementFromPoint(r.x + 10, r.y + r.height / 2));
  });
  const scrolled = await browse.boundingBox();
  assert(Math.abs(scrolled.y - anchor.y) < 1, 'Library must stay at top when scrolling');
  await page.mouse.click(anchor.x + 30, anchor.y + anchor.height / 2);
  await checkInk(app, await cloud('姓名字体库'), 'day');
  await close();
  assert.equal(await page.evaluate(() => document.activeElement.id), menu.slice(1));
  assert.deepEqual(await state(), before);
  assert.equal(await page.inputValue(menu), '微软雅黑');
  await key('Enter');
  await page.waitForSelector(menu + ':open');
  await key('Home');
  await key('Enter');
  await page.waitForSelector('#fontDlg[open]');
  await page.click('#fontCards [data-family=ESCNotoSansSC] .fontPick');
  await page.waitForSelector('#fontDlg', { state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => p.people.map((person) => person.nameFont)), ['微软雅黑', 'ESCNotoSansSC']);
  assert.equal(await page.inputValue(menu), 'ESCNotoSansSC');
  assert.equal((await state())[2], before[2] + 1);
  await page.hover(menu);
  await page.evaluate(() => {
    window.wheelSeen = false;
    window.addEventListener('wheel', () => { window.wheelSeen = true; }, { once: true });
  });
  await page.mouse.wheel(0, -120);
  await page.waitForFunction(() => window.wheelSeen);
  assert.equal(await page.isVisible('#fontDlg'), false);
  assert.equal(await page.inputValue(menu), 'ESCNotoSansSC');
  await history();
  assert.equal((await state())[0], before[0]);
  await history('y');
  assert.equal(await page.inputValue(menu), 'ESCNotoSansSC');
  await page.click(menu);
  await browse.click();
  await checkInk(app, page.locator('#fontCards .fontPick.active .fontSample'), 'day');
  await close();
  console.log('Pinned library, keyboard, focus, wheel, active sample, single-singer apply and history passed.');
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
