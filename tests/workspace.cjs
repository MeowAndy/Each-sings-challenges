'use strict';

// Run through the actual Windows editor, using fresh preferences and no live updates.
const { _electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { loadExample, seconds, handleQuestions } = require('./ui-helpers.cjs');

const root = path.resolve(__dirname, '..');
const exe = process.env.ESC_EXE;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'esc-appearance-'));

async function run(reopen) {
  const app = await _electron.launch({
    cwd: root,
    executablePath: exe ? path.resolve(exe) : require('electron'),
    args: [
      '--user-data-dir=' + profile,
      '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND',
      ...(exe ? [] : [root]),
    ],
    timeout: 60000,
  });
  try {
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    });
    const page = await app.firstWindow();
    const errors = [];
    page.setDefaultTimeout(18000);
    page.on('pageerror', (e) => errors.push(e.message));
    await handleQuestions(page);
    const click = (id) => page.click('#' + id);
    const wait = async () =>
      page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      });
    const theme = () => page.locator('html').getAttribute('data-style');
    const focus = () => page.evaluate(() => document.activeElement.id);
    await loadExample(page);
    assert.equal(await page.locator('.lyr .clip').count(), 12);
    const info = await page.evaluate(() => desktop.info());
    console.log(info, 'reopen', reopen);
    if (info.preview) {
      assert.match(await page.title(), /试用版/);
      assert.match(await app.evaluate(({ app }) => app.getName()), /试用版/);
      assert.equal(await page.evaluate(async () => (await desktop.checkUpdates()).status), 'preview');
      await click('checkTop');
      await page.waitForSelector('#currentDlg[open]');
      assert.match(await page.innerText('#currentTitle'), /试用版/);
      await click('closeCurrent');
    }
    if (reopen) {
      assert.equal(await theme(), 'night');
      assert.equal(await page.evaluate(() => dirty || past.length > 0 || future.length > 0), false);
      await click('theme');
      assert.equal(await theme(), 'day');
      assert.deepEqual(errors, []);
      return;
    }

    // UI preferences never touch history or the canvas.
    assert.equal(await theme(), 'day');
    await page.evaluate(() => {
      window.beforeTest = { project: JSON.stringify(p), pixels: $('stage').toDataURL() };
    });
    await click('theme');
    await wait();
    assert.equal(await theme(), 'night');
    assert.equal(await page.getAttribute('#theme', 'aria-label'), '切换到浅色界面');
    assert(
      await page.evaluate(
        () =>
          !dirty &&
          !past.length &&
          !future.length &&
          beforeTest.project === JSON.stringify(p) &&
          beforeTest.pixels === $('stage').toDataURL()
      )
    );
    assert(await page.isDisabled('#undo'));
    await click('files');
    assert.equal(await focus(), 'new');
    assert.equal(await page.getAttribute('#saveAs', 'data-keys'), 'Ctrl+Shift+S');
    await page.keyboard.press('ArrowUp');
    assert.equal(await focus(), 'template');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    assert.equal(await focus(), 'open');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !working);
    assert(!(await page.isVisible('#fileMenu')));
    await click('files');
    await page.keyboard.press('Escape');
    assert.equal(await focus(), 'files');
    await click('files');
    await click('theme');
    assert(!(await page.isVisible('#fileMenu')));
    assert.equal(await theme(), 'day');

    await page.fill('#project', '长标题'.repeat(22));
    await page.locator('#project').blur();
    for (const [width, height] of [
      [1070, 615],
      [1280, 720],
      [1366, 768],
      [1440, 860],
      [1536, 901],
      [1600, 960],
      [1920, 1080],
    ]) {
      await page.setViewportSize({ width, height });
      await wait();
      const problems = await page.evaluate(() => {
        const box = (sel) => document.querySelector(sel).getBoundingClientRect();
        const issues = [];
        for (const sel of [
          'header',
          'main',
          '#transport',
          '#viewerTop',
          '.right',
          '.left',
          '#scroll',
          '#rangeBar',
          '.applyBtns',
          '#another',
          '.rosterBar',
        ]) {
          const n = document.querySelector(sel);
          if (n.scrollWidth > n.clientWidth + 1)
            issues.push(sel + ' overflow ' + (n.scrollWidth - n.clientWidth));
        }
        if (box('#projectText').x < box('nav').right || box('#projectText').right > box('#theme').x)
          issues.push('title');
        if (box('#split').bottom > box('.left').bottom + 1) issues.push('split');
        // Fixed 28px rows must stay usable on compact displays. Allow
        // scrolling there without sacrificing the preview to fit all eight.
        if (box('#lane7').height !== 28) issues.push('track height');
        if (box('#lane7').bottom > box('#scroll').bottom + 1) {
          if (innerHeight >= 768) issues.push('last track');
          const sc = document.querySelector('#scroll');
          sc.scrollTop = sc.scrollHeight;
          if (box('#lane7').bottom > box('#scroll').bottom + 1 || box('#lane7').top < box('#lane8').bottom - 1)
            issues.push('last track unreachable');
          sc.scrollTop = 0;
        }
        if (box('#head7').y !== box('#lane7').y) issues.push('sync');
        if (box('#avatar').bottom > box('.right').bottom) issues.push('inspector');
        if (box('#stage').height < 200 || box('#stage').right > box('#screen').right) issues.push('preview');
        if (Math.abs(box('#selection').width - box('#stage').height * 0.2) > 1.5) issues.push('ring');
        return issues;
      });
      assert.deepEqual(problems, [], width + 'x' + height + ' ' + problems);
    }
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !working);
    assert(await page.evaluate(() => beforeTest.project === JSON.stringify(p)));
    console.log('Title, controls, timeline and preview fit all seven content sizes');

    await page.setViewportSize({ width: 1280, height: 720 });
    await click('head2');
    assert.equal(await seconds(page, 'a'), 60);
    assert.equal(await seconds(page, 'b'), 90);
    await page.fill('#a', '01:01.123');
    await page.fill('#b', '84.625');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !working);
    assert.deepEqual(await page.evaluate(() => [selected().a, selected().b]), [61.123, 84.625]);
    assert.equal(await seconds(page, 'a'), 61.123);
    assert.equal(await seconds(page, 'b'), 84.625);
    await page.focus('#b');
    await page.keyboard.press('ArrowDown');
    assert.equal(await seconds(page, 'b'), 84.624);
    await page.keyboard.press('Escape');
    assert.equal(await seconds(page, 'b'), 84.625);
    await page.fill('#b', '00:61.7');
    assert.equal(await page.innerText('#timeStatus'), '时间格式有误');
    await page.locator('#b').blur();
    assert.equal(await page.evaluate(() => selected().b), 84.625);
    await click('head2');
    await page.click('[data-tab=scene]');
    await page.fill('#duration', '02：03.125');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => p.duration), 123.125);
    await page.focus('#duration');
    await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => p.duration), 124.125);
    await page.fill('#duration', 'bad');
    await page.locator('#duration').blur();
    assert.equal(await seconds(page, 'duration'), 124.125);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !working);
    assert.equal(await page.evaluate(() => p.duration), 123.125);
    console.log('Millisecond edits, direct seconds, arrows, Escape, Enter, invalid values and undo passed');

    await click('head2');
    for (const n of [2, 5, 6]) await page.check('#head' + n + ' .batchCheck');
    assert.equal(await page.locator('#groupRings .otherPick').count(), 2);
    assert.equal(await page.locator('#members button.inGroup').count(), 3);
    await click('files');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#heads input:checked').count(), 3);
    await click('play');
    await page.waitForFunction(() => playing);
    assert.equal(await page.locator('#groupRings .otherPick').count(), 0);
    assert(!(await page.isVisible('#selection')));
    await click('play');
    assert.equal(await page.locator('#groupRings .otherPick').count(), 2);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#groupRings .otherPick').count(), 0);
    await click('home');
    await click('moreZoom');
    assert.equal(await page.inputValue('#zoom'), '1.5');
    await click('lessZoom');
    assert.equal(await page.inputValue('#zoom'), '1');
    for (const end of [false, true]) {
      await page.evaluate((end) => {
        seek(end ? p.duration : 0);
        followPlayhead();
      }, end);
      await wait();
      const fits = await page.evaluate(() => {
        const a = document.querySelector('.headTime').getBoundingClientRect();
        const b = $('scale').getBoundingClientRect();
        return (
          a.left >= b.left - 1 &&
          a.right <= b.right + 1 &&
          $('scroll').scrollWidth <= $('scroll').clientWidth + 1
        );
      });
      assert(fits, 'Cursor label must remain inside the scale at both endpoints');
    }
    await page.click('[data-tab=lyrics]');
    assert.equal(await page.getAttribute('#selection', 'data-layer'), 'lyric');
    assert.match(await page.innerText('#phraseNumber'), /1 \/ 12/);
    await click('theme');
    await click('export');
    for (const ratio of ['9:16', '4:3', '1:1', '16:9', '256:135']) {
      await page.selectOption('#exportRatio', ratio);
      await page.selectOption('#format', ratio === '9:16' ? 'webm' : 'mp4');
      await wait();
      const frame = await page.evaluate(() => {
        const rect = $('mini').getBoundingClientRect();
        const host = $('outputFrame').getBoundingClientRect();
        return [
          rect.width / rect.height,
          $('mini').width / $('mini').height,
          rect.width <= host.width + 0.5 && rect.height <= host.height + 0.5,
          $('outputAspect').textContent,
        ];
      });
      assert(Math.abs(frame[0] - frame[1]) < 0.01 && frame[2], ratio + ': ' + frame);
      assert(frame[3].endsWith(ratio === '9:16' ? 'WebM' : 'MP4'));
    }
    await page.click('#exportDlg [data-close]');
    assert.deepEqual(errors, []);
    console.log('Menu, theme, group selection, playhead and export ratios passed');
  } finally {
    await app.close();
  }
}

run(false)
  .then(() => run(true))
  .then(() => console.log('Workspace relaunch OK'))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
