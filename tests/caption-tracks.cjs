'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { runEditor } = require('./editor-driver.cjs');
const { fileAction } = require('./ui-helpers.cjs');
const { writeProject, readProject } = require('../src/project.cjs');

runEditor(async ({ app, page, dir, idle, history, shot, errors }) => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
  const chooseFile = (file) => app.evaluate(({ dialog }, filePath) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, file);
  const click = (id) => page.click('#' + id);
  const key = (combo) => page.keyboard.press(combo);
  const box = (selector) => page.locator(selector).boundingBox();
  const tab = (name) => page.click('[data-tab=' + name + ']');
  const read = () => page.evaluate(() => ({ tracks: Model.lyricTracks(p), band: p.band }));
  const selectTrack = (index) => page.selectOption('#lyricTrack', String(index));
  async function drag(x, y, dx, dy, cancel = false, button = 'left') {
    await page.mouse.move(x, y);
    await page.mouse.down({ button });
    await page.mouse.move(x + dx, y + dy, { steps: 7 });
    if (cancel) await key('Escape');
    await page.mouse.up({ button });
    await idle();
  }
  async function handle(dx, dy, cancel) {
    const b = await box('[data-corner=se]');
    assert.ok(b?.width);
    await drag(b.x + b.width / 2, b.y + b.height / 2, dx, dy, cancel);
  }
  const pixels = () => page.evaluate(() => {
    const canvas = $('stage'), ctx = canvas.getContext('2d');
    const b = Stage.layout(canvas, p, t).band;
    const sample = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
    const y = Math.floor(b.y + b.h / 2);
    return { strip: [0, 15, canvas.width / 5, canvas.width - 16, canvas.width - 1].map((x) => sample(x, y)),
      outside: sample(0, 0), x: b.x, width: b.w, W: canvas.width };
  });
  async function checkFull() {
    const data = await pixels();
    assert.equal(data.x, 0);
    assert.equal(data.width, data.W);
    assert.ok(data.strip.every((color) => color.join() === data.strip[2].join()));
    assert.ok(data.strip[0][0] > data.outside[0] + 70);
    assert.ok(data.strip[0][0] < 180);
  }
  const legacy = path.join(dir, '旧版局部底色.escproj');
  const project = path.join(dir, '三条歌词.escproj');
  const template = path.join(dir, '多层排版.esctpl');
  const file = await page.evaluate(() => {
    const old = Model.portable(p);
    old.duration = 4;
    old.band = { x: 50.5, y: 50, w: 96, h: 24, color: '#ffffff', opacity: 45 };
    delete old.extraLyrics;
    for (const k of ['trackName', 'hidden', 'locked']) delete old.lyric[k];
    return old;
  });
  await writeProject(legacy, { project: file });
  await tab('scene');
  await checkFull();
  assert.equal((await read()).band.opacity, 40);
  await click('sceneBandToggle');
  assert.equal((await read()).band.opacity, 0);
  await history();
  await checkFull();
  assert.equal((await read()).band.opacity, 40);
  await chooseFile(legacy);
  await fileAction(page, 'open');
  if (await page.isVisible('#actionDlg')) await click('actionOk');
  await idle();
  await tab('scene');
  assert.equal((await read()).band.fullWidth, false);
  const custom = await pixels();
  assert.deepEqual(custom.strip[0], custom.outside);
  assert.deepEqual(custom.strip[4], custom.outside);
  await click('sceneBandFull');
  for (const ratio of ['9:16', '1:1', '4:3', '16:9']) {
    await page.selectOption('#ratio', ratio);
    await checkFull();
  }
  // Wait for the final canvas layout and Chromium hit-testing to agree after
  // cycling through four very different aspect ratios in rapid succession.
  const canvas = page.locator('#stage');
  await canvas.hover({ trial: true });
  const stage = await box('#stage');
  const previous = await read();
  await drag(stage.x + stage.width * 0.25, stage.y + stage.height * 0.5, -70, 32);
  await checkFull();
  const shifted = await read();
  assert.ok(shifted.band.y > 53, 'Vertical band position after drag: ' + shifted.band.y);
  await history();
  assert.deepEqual(await read(), previous);
  await handle(-35, 23);
  await checkFull();
  assert.ok((await read()).band.h > previous.band.h + 2);
  await history();
  assert.deepEqual(await read(), previous);
  await click('sceneBandFull');
  const partial = await pixels();
  assert.deepEqual(partial.strip[0], partial.outside);
  assert.deepEqual(partial.strip[4], partial.outside);
  assert.ok(Math.abs(partial.width / partial.W - 0.96) < 0.0001);
  assert.equal((await read()).band.w, 96);
  await handle(-65, 0, true);
  assert.equal((await read()).band.w, 96);
  await handle(-65, 0);
  assert.ok((await read()).band.w < 92);
  await history();
  await click('sceneBandFull');
  await checkFull();
  const picker = page.waitForEvent('filechooser');
  await click('sceneBandPhoto');
  await (await picker).setFiles(path.resolve('src/icon.png'));
  await page.waitForFunction(() => !working && !!p.band.image);
  assert.ok(await page.evaluate(() => !p.background && p.band.image.startsWith('data:image/webp')));
  await chooseFile(template);
  await fileAction(page, 'template'); await idle();
  const savedImage = (await readProject(template)).project.band.image;
  assert.equal(savedImage, (await read()).band.image);
  await click('sceneBandWhite'); await checkFull();
  await history();
  assert.equal((await read()).band.image, savedImage);
  await history('y');
  await checkFull();
  await tab('lyrics');
  await page.click('#bandPanel summary');
  assert.ok(await page.isChecked('#bandFull'));
  await click('bandToggle');
  assert.deepEqual((await pixels()).strip[0], custom.outside);
  await click('bandToggle');
  await checkFull();
  await page.click('#bandPanel summary');
  console.log('Blank and legacy layers: restored custom width, four ratios, canvas drag, resize, image and synced inspectors.');

  async function lrc(label, content, index, length) {
    const picked = page.waitForEvent('filechooser');
    await click('importLrc');
    await (await picked).setFiles({ name: label + '.lrc', mimeType: 'text/plain', buffer: Buffer.from(content) });
    await page.waitForFunction(([i, n]) => Model.lyricTracks(p)[i]?.clips.length === n, [index, length]);
  }
  await lrc('主唱', '[00:00.20]主唱第一句\n[00:02.90]主唱第二句\n[00:03.40]', 0, 2);
  const single = await read();
  await click('addLyricTrack');
  assert.deepEqual((await read()).tracks[0], single.tracks[0]);
  assert.equal((await read()).tracks[1].style.y, 82);
  const empty = await box('#selection');
  assert.ok(empty?.width > 0);
  assert.equal((await page.textContent('#selection')).trim(), '');
  assert.equal(await page.locator('#emptyLyricGrip').count(), 0);
  for (const [x, y] of [[0.05, 0.2], [0.5, 0.5], [0.95, 0.8]]) {
    await drag(empty.x + empty.width * x, empty.y + empty.height * y, 15, -12);
    assert.ok((await read()).tracks[1].style.x > 51);
    assert.deepEqual((await read()).band, single.band);
    await history();
  }
  await drag(empty.x + empty.width * 0.87, empty.y + empty.height * 0.7, -stage.width * 0.32, -stage.height * 0.64);
  const emptyPlaced = await read();
  assert.ok(Math.abs(emptyPlaced.tracks[1].style.x - 18) < 1 && Math.abs(emptyPlaced.tracks[1].style.y - 18) < 1);
  await lrc('和声', '[00:00.60]和声第一句\n[00:02.40]', 1, 1);
  assert.deepEqual((await read()).tracks[1].style, emptyPlaced.tracks[1].style);
  const two = await read();
  await click('addLyricTrack');
  assert.deepEqual((await read()).tracks.slice(0, 2), two.tracks);
  await lrc('译文', '[00:01.10]第三条独立歌词\n[00:01.95]', 2, 1);
  await click('lyricPlacement');
  await page.click('#lyricPositions [data-x="82"][data-y="82"]');
  assert.deepEqual((await read()).tracks.slice(0, 2), two.tracks);
  await click('lyricPlacement');
  assert.equal(await page.locator('.lane.lyr').count(), 3);
  assert.ok(await page.isEnabled('#words'));
  await click('trackSettings');
  await page.fill('#lyricTrackName', '合唱');
  await page.locator('#lyricTrackName').blur();
  const positioned = await read();
  await click('arrangeLyrics');
  assert.deepEqual((await read()).tracks.map(({ style }) => Math.round(style.y)), [17, 50, 83]);
  await history();
  assert.deepEqual(await read(), positioned);
  await click('trackSettings');
  const wave = await box('#wave');
  await page.mouse.click(wave.x + wave.width * 0.4, wave.y + wave.height / 2);
  const full = await read();
  assert.deepEqual(full.tracks.map(({ style }) => style.trackName), ['主唱', '和声', '合唱']);
  assert.deepEqual(full.tracks.map(({ style }) => Math.round(style.y)), [50, 18, 82]);
  assert.deepEqual(full.tracks.map(({ style }) => style.height), [25, 25, 25]);
  assert.deepEqual(full.band, single.band);
  await checkFull();
  const textCenters = await page.evaluate(() => {
    const canvas = $('stage'), r = canvas.getBoundingClientRect();
    return Stage.layout(canvas, p, t).lyrics.map((b) => [
      r.left + (b.x + b.w / 2) * r.width / canvas.width,
      r.top + (b.y + b.h / 2) * r.height / canvas.height,
    ]);
  });
  await drag(...textCenters[1], 117, 62, true);
  assert.deepEqual(await read(), full);
  // When two lyrics overlap the selected track gets the pointer, even if
  // another track was created later and is drawn on top of it.
  await selectTrack(2);
  await click('lyricPlacement');
  await page.click('#lyricPositions [data-x="18"][data-y="18"]');
  await click('lyricPlacement');
  const overlapped = await read();
  await click('head1');
  await drag(...textCenters[1], 112, 41);
  const unstacked = await read();
  assert.ok(unstacked.tracks[1].style.x > 28);
  assert.deepEqual(unstacked.tracks[2], overlapped.tracks[2]);
  await history(); await history();
  assert.deepEqual(await read(), full);
  // Move from the top left across the whole canvas to the other side of
  // the strip, then drag a corner. Neither operation may change a neighbor.
  await drag(...textCenters[1], stage.width * 0.44, stage.height * 0.52);
  const manual = await read();
  assert.equal(await page.inputValue('#lyricTrack'), '1');
  assert.ok(manual.tracks[1].style.x > 60 && manual.tracks[1].style.y > 68);
  assert.deepEqual(manual.band, full.band);
  for (const i of [0, 2]) assert.deepEqual(manual.tracks[i], full.tracks[i]);
  await handle(15, 9);
  assert.ok((await read()).tracks[1].style.stretchX > 100);
  await history(); await history();
  assert.deepEqual(await read(), full);
  await tab('scene');
  await drag(stage.x + stage.width * 0.1, stage.y + stage.height * 0.5, 5, 55);
  assert.ok((await read()).band.y > 59);
  assert.deepEqual((await read()).tracks, full.tracks);
  await history();
  await tab('lyrics');
  await selectTrack(1);
  console.log('Empty frame, whole-canvas placement, independent position and backing movement passed.');
  await click('trackSettings');
  await click('showLyricTrack');
  assert.ok((await read()).tracks[1].style.hidden);
  assert(await page.isHidden('#selection'));
  await click('showLyricTrack');
  await click('trackSettings');
  await click('lyricEffects');
  await page.selectOption('#fx-fill', 'linear');
  await click('fxApply');
  const fx = await read();
  assert.equal(fx.tracks[1].style.fx.fill, 'linear');
  for (const i of [0, 2]) assert.deepEqual(fx.tracks[i], full.tracks[i]);
  await click('lyricEffects');
  await page.selectOption('#fxScope', 'cue');
  await page.selectOption('#fx-fill', 'radial');
  await click('fxApply');
  const overridden = await read();
  assert.equal(overridden.tracks[1].clips[0].style.fx.fill, 'radial');
  await selectTrack(0);
  await click('trackSettings');
  await click('removeLyricTrack');
  await click('actionOk'); await idle();
  assert.equal((await read()).tracks[0].style.trackName, '和声');
  await history();
  assert.deepEqual(await read(), overridden);
  await click('trackSettings');
  await selectTrack(1);
  await page.click('#head1 .trackLock');
  assert(await page.isDisabled('#importLrc'));
  assert(await page.isDisabled('#words'));
  await click('head1');
  await key('Delete');
  assert.deepEqual((await read()).tracks[1].clips, overridden.tracks[1].clips);
  await page.click('#head1 .trackLock');
  await click('head1');
  await page.fill('#words', '独立和声轨');
  await page.locator('#words').blur();
  await idle();
  const edited = await read();
  assert.equal(edited.tracks[1].clips[0].text, '独立和声轨');
  await click('lyricPlacement');
  await page.mouse.move(4, 4);
  await page.waitForSelector('#toast', { state: 'hidden' });
  await shot('captions');
  await click('lyricPlacement');
  console.log('Independent LRC, manual layout, track and cue effects, visibility, primary removal, lock, text editing passed.');

  await chooseFile(project);
  await fileAction(page, 'saveAs'); await idle();
  await chooseFile(template);
  await fileAction(page, 'template'); await idle();
  const layout = (await readProject(template)).project;
  assert.equal(layout.extraLyrics.length, 2);
  assert.equal(layout.extraLyrics[1].style.trackName, '合唱');
  assert.equal(layout.extraLyrics[0].clips.length, 0);
  await fileAction(page, 'new'); await idle();
  await chooseFile(project);
  await fileAction(page, 'open'); await idle();
  assert.deepEqual(await read(), edited);
  await tab('scene');
  await page.mouse.click(...await page.evaluate(() => {
    const r = $('wave').getBoundingClientRect();
    return [r.x + 0.40 * r.width, r.y + r.height / 2];
  }));
  await page.mouse.move(5, 5);
  await page.waitForSelector('#toast', { state: 'hidden' });
  await shot('band');
  await checkFull();
  await click('head1');
  const lane = await box('#lane1');
  await drag(lane.x + lane.width * 0.22, lane.y + lane.height / 2, lane.width * 0.3, 0, false, 'right');
  await key('Delete');
  assert.equal((await read()).tracks[1].clips.length, 0);
  await history();
  assert.deepEqual(await read(), edited);
  await key('Escape');
  await idle();
  console.log('Template clears times, project preserves edits, extra-track right selection and undo passed.');

  const movie = path.join(dir, '歌词底层与三轨.mp4');
  await chooseFile(movie);
  await click('export');
  for (const [id, value] of Object.entries({ format: 'mp4', exportRatio: 'project', res: '720', fps: '30', quality: 'standard' }))
    await page.selectOption('#' + id, value);
  await click('render');
  await page.waitForSelector('#result[open], #error[open]', { timeout: 90000 });
  await idle();
  const ffmpeg = process.env.FFMPEG_PATH || path.resolve('vendor/ffmpeg.exe');
  const extract = (filter, limit) => execFileSync(ffmpeg, [
    '-nostdin', '-v', 'error', '-i', movie, '-vf', filter + ',format=gray',
    '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1',
  ], { windowsHide: true, maxBuffer: limit });
  const strip = extract('crop=1280:4:0:358', 1024 * 1024);
  assert.equal(strip.length, 1280 * 4 * 120);
  for (let i = 0; i < 120; i++) {
    const off = i * 1280 * 4;
    const baseline = strip[off + 230];
    assert.ok(baseline > 95 && baseline < 155);
    for (const x of [0, 1, 14, 1266, 1278, 1279])
      assert.ok(Math.abs(strip[off + x] - baseline) < 5, 'Visible edge gap at frame ' + i + ', x=' + x);
  }
  const width = 320, height = 180;
  const frames = extract('scale=320:180:flags=area', 8 * 1024 * 1024);
  assert.equal(frames.length, width * height * 120);
  // Independent 80 x 20 pixel regions: main at center, harmony above the
  // backing on the left, and the third track below the backing on the right.
  const centers = [[160, 90], [58, 32], [262, 148]];
  function diff(frame, line) {
    const [cx, cy] = centers[line];
    let total = 0;
    for (let y = cy - 10; y < cy + 10; y++) {
      for (let x = cx - 40; x < cx + 40; x++) {
        const pos = y * width + x;
        total += Math.abs(frames[pos + frame * width * height] - frames[pos]);
      }
    }
    return total / (20 * 80);
  }
  for (const [frame, mask] of [[0, '000'], [17, '100'], [31, '110'], [48, '111'], [65, '110'], [78, '100'], [114, '000']]) {
    const evidence = [...mask].map((_, i) => diff(frame, i));
    for (let i = 0; i < 3; i++) {
      assert(mask[i] === '1' ? evidence[i] > 1.5 : evidence[i] < 1.2, 'Unexpected line ' + i + ' at frame ' + frame + ': ' + evidence);
    }
  }
  assert.deepEqual(errors, []);
  console.log('All 120 MP4 frames touch both edges. Decoded active and blank intervals at center, top left and bottom right.');
}).catch((err) => { console.error(err); process.exitCode = 1; });
