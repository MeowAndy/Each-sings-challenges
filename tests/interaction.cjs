const { fileAction, handleQuestions } = require('./ui-helpers.cjs');
const { _electron } = require('playwright-core');
const path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'esc-controls-'));
const root = process.cwd();
const delay = (t) => new Promise((r) => setTimeout(r, t));
(async () => {
  const app = await _electron.launch({
    executablePath: process.env.ESC_EXE || require('electron'),
    args: ['--user-data-dir=' + path.join(dir, 'test'), ...(process.env.ESC_EXE ? [] : [root])],
  });
  const pg = await app.firstWindow();
  pg.setDefaultTimeout(6000);
  const ev = (s) => pg.evaluate(s);
  const click = (s) => pg.click('#' + s);
  const change = async (id, value) => {
    await pg.fill('#' + id, String(value));
    await pg.locator('#' + id).blur();
  };
  const errors = [];
  pg.on('pageerror', (e) => {
    errors.push(e);
    console.log(e.message);
  });
  await handleQuestions(pg);
  try {
    await app.evaluate(({ dialog }, dir) => {
      const path = { join: (a, b) => a + '/' + b };
      dialog.showSaveDialog = async (_, opts) => ({
        canceled: false,
        filePath: path.join(dir, '合唱.' + opts.filters[0].extensions[0]),
      });
      dialog.showOpenDialog = async (_, opts) => ({
        canceled: false,
        filePaths: [path.join(dir, '合唱.escproj')],
      });
    }, dir);
    await pg.waitForFunction(() => document.querySelector('#time').textContent.includes('01:12'));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1250, 680));
    await delay(200);
    await pg.screenshot({ path: path.join(dir, 'compact.png') });
    async function drag(selector, ax, ay, bx, by) {
      const box = await pg.locator(selector).first().boundingBox();
      await pg.mouse.move(box.x + ax * box.width, box.y + ay * box.height);
      await pg.mouse.down();
      await pg.mouse.move(box.x + bx * box.width, box.y + by * box.height, { steps: 10 });
      await pg.mouse.up();
      await delay(40);
    }
    await click('clear');
    await drag('#lane2', 0.5, 0.5, 0.75, 0.5);
    console.log('add', await ev('p.rows[2]'));
    assert(await ev('Math.abs(p.rows[2][0].a-60)<.2&&Math.abs(p.rows[2][0].b-90)<.2'));
    await drag('#lane2 .clip', 0.98, 0.5, 0.83, 0.5);
    console.log('trim', await ev('p.rows[2]'));
    assert(await ev('Math.abs(p.rows[2][0].b-85)<.4'));
    await drag('#lane2 .clip', 0.5, 0.5, 0.6, 0.5);
    console.log('move', await ev('p.rows[2]'));
    assert(await ev('p.rows[2][0].a>61'));
    await click('undo');
    await click('redo');
    await drag('#stage', 0.625, 0.16, 0.67, 0.17);
    console.log('avatar', await ev('p.people[2].x'));
    assert(await ev('p.people[2].x>65'));
    await drag('#stage', 0.67, 0.306, 0.69, 0.335);
    console.log('name', await ev('p.people[2].dy'));
    assert(await ev('p.people[2].dy>1'));
    await drag('#stage', 0.5, 0.5, 0.44, 0.52);
    console.log('lyrics', await ev('p.lyric.x'));
    assert(await ev('p.lyric.x<46'));
    await drag('#stage', 0.1, 0.5, 0.1, 0.54);
    console.log('band', await ev('p.band.y'));
    assert(await ev('p.band.y>52'));
    await click('head2');
    await change('name', '测试歌手');
    await pg.setInputFiles('#img', path.join(dir, 'compact.png'));
    await pg.waitForFunction(() => p.people[0].art.startsWith('data:image/webp'));
    await fileAction(pg, 'saveAs');
    await delay(180);
    await fileAction(pg, 'new');
    await fileAction(pg, 'open');
    await pg.waitForFunction(() => p.people[2].name === '测试歌手');
    assert(await ev('p.people[0].art.startsWith("data:image/webp")'));
    console.log('image project opened');
    await click('head8');
    fs.writeFileSync(
      path.join(dir, 'sample.lrc'),
      '[00:00.00]第一行\n[00:01.00]第二行\n[00:01.50]\n[00:01.70]第三行'
    );
    const [lrc] = await Promise.all([pg.waitForEvent('filechooser'), click('importLrc')]);
    await lrc.setFiles(path.join(dir, 'sample.lrc'));
    await pg.waitForFunction(() => p.rows[8].length === 3);
    assert.deepEqual(await ev('p.rows[8].map(c => c.text)'), ['第一行', '第二行', '第三行']);
    console.log('LRC OK');
    await pg.selectOption('#ratio', '9:16');
    await pg.click('[data-tab=scene]');
    await change('duration', '2');
    assert(await ev('p.duration===2'));
    await click('export');
    await pg.selectOption('#res', '720');
    await pg.selectOption('#format', 'webm');
    await pg.screenshot({ path: path.join(dir, 'export.png') });
    await click('render');
    await pg.waitForSelector('#result[open]', { timeout: 40000 });
    console.log('vertical webm passed');
    await pg.click('#result [data-close]');
    await pg.click('[data-tab=scene]');
    await change('duration', '180');
    await click('export');
    await pg.selectOption('#res', '2160');
    await pg.selectOption('#format', 'mp4');
    await click('render');
    await click('cancel');
    await pg.waitForFunction(() => !working);
    assert.equal(fs.existsSync(path.join(dir, '合唱.mp4')), false);
    console.log('cancel OK', errors);
    assert.equal(errors.length, 0);
  } catch (e) {
    console.log('failed', e, await pg.textContent('#message'));
    await pg.screenshot({ path: path.join(dir, 'bug.png') });
    process.exitCode = 1;
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
