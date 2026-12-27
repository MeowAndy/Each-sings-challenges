'use strict';

// Developer-only cleanup after UI tests. Never recurse into profiles or projects.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const tmp = path.resolve(__dirname, '../tmp');
const dryRun = process.argv.includes('--dry-run');
let count = 0;
let bytes = 0;

function directory(dir) {
  return fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory();
}

function clean(root, pattern, names, profile) {
  if (!directory(root)) return;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !pattern.test(entry.name)) continue;
    const dir = path.join(root, entry.name);
    if (profile && !directory(path.join(dir, profile))) continue;
    for (const name of names) {
      const file = path.join(dir, name + '.png');
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      if (!stat?.isFile()) continue;
      if (dryRun) console.log(file);
      else fs.unlinkSync(file);
      bytes += stat.size;
      count++;
    }
  }
}

if (directory(tmp)) {
  const runs = /^(dev|installed|packaged)(-fade)?-[a-zA-Z0-9]{6}$/;
  const captures = {
    smoke: ['initial', 'edited', 'exported', 'failure'],
    group: ['baseline', 'choose-singers', 'lyric-sync', 'partial', 'rectangle', 'failure'],
    hires: ['1920x1080-120', '3840x2160-120', '7680x4320-30', '8192x4320-30', 'failure'],
    lyrics: ['art', 'effects', 'timeline', 'error'],
    volume: ['boost', 'failure'],
    wordart: ['compact', 'gallery', 'failure'],
  };
  for (const [suite, names] of Object.entries(captures)) clean(path.join(tmp, suite), runs, names);
  clean(tmp, /^fontcheck-[a-zA-Z0-9]{6}$/, ['catalog', 'error'], 'profile');
  // Only the known UI probes and delivered copies in the local test folder.
  // Never remove a proof until the fixed output holds the exact same picture.
  const ui = path.join(tmp, 'redesign');
  const proofs = path.join(ui, 'new-captures');
  const output = path.resolve(tmp, '../output');
  if (directory(ui) && directory(proofs) && directory(output)) {
    const delivered = {
      'blank-start': '浅色主界面',
      'name-font-menu': '姓名字体菜单',
      'font-day': '字体库-浅色',
      'font-night': '字体库-深色',
      'lyric-move': '歌词整体移动',
      'lyric-selection': '歌词批量选择',
    };
    const copies = Object.keys(delivered).filter((name) => {
      const src = path.join(proofs, name + '.png');
      const dest = path.join(output, delivered[name] + '.png');
      return [src, dest].every((f) => fs.lstatSync(f, { throwIfNoEntry: false })?.isFile()) &&
        fs.readFileSync(src).equals(fs.readFileSync(dest));
    });
    clean(ui, /^new-captures$/, [
      ...copies, 'blank-probe', 'blank-1070', 'blank-1510', 'scene-1070', 'scene-1510',
      'name-prototype', 'name-scroll', 'name-menu-after', 'font-before', 'font-after',
      'thin-before', 'thin-after', 'thin-light',
    ]);
  }
}
clean(os.tmpdir(), /^esc-controls-[a-zA-Z0-9]{6}$/, ['compact', 'export', 'bug'], 'test');
clean(os.tmpdir(), /^esc-editing-[a-zA-Z0-9]{6}$/, ['fonts', 'harmony', 'keys', 'issue'], 'user');
clean(os.tmpdir(), /^esc-roster-[a-zA-Z0-9]{6}$/, ['twenty', 'issue'], 'user');
console.log(dryRun ? '待清理' : '已清理', count, '张测试截图，共', bytes, '字节');
