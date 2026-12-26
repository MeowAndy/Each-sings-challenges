'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { encode } = require('../src/encode.cjs');
const profiles = require('../src/export-profiles.js');
const ffmpeg = process.env.FFMPEG_PATH || path.resolve(__dirname, '../vendor/ffmpeg.exe');
let dir;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esc-profiles-'));
});
after(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

function media(...args) {
  const result = spawnSync(ffmpeg, ['-hide_banner', '-nostdin', ...args], {
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, String(result.stderr));
  return result;
}
function snapshot(width, height) {
  const name = 'frame-' + width + '-' + height + '.png';
  const file = path.join(dir, name);
  if (!fs.existsSync(file))
    media(
      '-filter_threads',
      '1',
      '-f',
      'lavfi',
      '-i',
      'color=black:s=' + width + 'x' + height + ':d=0.04,format=rgba',
      '-frames:v',
      '1',
      '-threads:v',
      '1',
      file
    );
  return name;
}
function options(width, height, fps, duration) {
  return {
    ffmpeg,
    dir,
    width,
    height,
    fps,
    duration,
    format: 'mp4',
    quality: 'small',
    output: path.join(dir, 'out-' + width + '.mp4'),
    frames: [{ file: snapshot(width, height), start: 0 }],
  };
}

test('browser and Node share size, rotation, frame rate, and bitrate rules', () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve('../src/export-profiles.js'), 'utf8'), context);
  assert.equal(vm.runInContext('ExportProfiles.kbps(8192,4320,"small")', context), 48000);
  for (const [w, h, floor] of [
    [1920, 1080, 6000],
    [3840, 2160, 20000],
    [7680, 4320, 40000],
    [8192, 4320, 40000],
  ]) {
    let previous = floor;
    for (const mode of ['small', 'standard', 'high', 'master']) {
      const rate = profiles.kbps(w, h, mode);
      assert(Number.isInteger(rate) && rate > previous);
      assert.equal(rate, profiles.kbps(h, w, mode));
      previous = rate;
    }
    const allowed = h === 4320 ? [24, 25, 30] : [24, 25, 30, 50, 60, 90, 100, 120];
    assert.deepEqual(profiles.fpsList(w, h), allowed);
    assert.deepEqual(profiles.fpsList(h, w), allowed);
    for (const fps of [24, 25, 30, 31, 50, 60, 90, 100, 119, 120, 121])
      assert.equal(profiles.validate(w, h, fps), allowed.includes(fps));
  }
  for (const dims of [
    [0, 2],
    [1921, 1080],
    [8192, 4322],
    [4320, 8194],
    [8192, 8192],
    ['1920', 1080],
    [NaN, 720],
  ]) {
    assert(!profiles.validate(...dims, 30));
    assert.throws(() => profiles.kbps(...dims, 'high'));
  }
  assert.throws(() => profiles.kbps(1920, 1080, 'constructor'));
  assert(profiles.validate(160, 90, 120));
});

test('rejects broken PNG headers, mismatched dimensions and excessive frame rates before encoding', async () => {
  const o = options(160, 90, 120, 0.1);
  const png = fs.readFileSync(path.join(dir, o.frames[0].file));
  assert.deepEqual(profiles.pngSize(png), [160, 90]);
  assert.throws(() => profiles.pngSize(png.subarray(0, 23)));
  assert.throws(() => profiles.pngSize(Buffer.alloc(32)));
  await assert.rejects(encode({ ...o, width: 1920, height: 1080 }), /尺寸/);
  await assert.rejects(
    encode({ ...o, frames: [...o.frames, { file: snapshot(320, 180), start: 3 }] }),
    /尺寸/
  );
  await assert.rejects(encode({ ...o, fps: 121 }), /帧率/);
  const big = Buffer.from(png);
  big.writeUInt32BE(8192, 16);
  big.writeUInt32BE(4320, 20);
  fs.writeFileSync(path.join(dir, 'big.png'), big);
  await assert.rejects(
    encode({ ...o, width: 8192, height: 4320, fps: 60, frames: [{ file: 'big.png', start: 0 }] }),
    /帧率/
  );
  assert(!fs.existsSync(o.output));
});

// Measure real video packets: neither the container size nor a nominal bitrate
// tag proves that a static PNG met its rate throughout the clip.
for (const [w, h, fps, duration, minimum] of [
  [1920, 1080, 120, 2, 6000],
  [3840, 2160, 120, 0.1, 20000],
  [8192, 4320, 30, 0.1, 40000],
]) {
  test(
    w + '×' + h + ' MP4 at ' + fps + ' fps stays above ' + minimum + ' kbps on static frames',
    async (t) => {
      const o = options(w, h, fps, duration);
      if (duration === 2) {
        // Independent noise channels give the AAC encoder actual stereo material.
        o.audio = path.join(dir, 'stereo.wav');
        media(
          '-f',
          'lavfi',
          '-i',
          'anoisesrc=r=48000:d=2:seed=9:c=pink[a];anoisesrc=r=48000:d=2:seed=23:c=pink[b];[a][b]join=inputs=2:channel_layout=stereo',
          o.audio
        );
      }
      await encode(o);
      const { stdout, stderr } = media('-i', o.output, '-map', '0:v:0', '-c', 'copy', '-f', 'data', 'pipe:1');
      const probe = String(stderr);
      const measured = (stdout.length * 8) / duration / 1000;
      t.diagnostic('H.264 ' + Math.round(measured) + ' kbps');
      assert(measured > minimum);
      assert(Math.abs(measured / profiles.kbps(w, h, 'small') - 1) < 0.05);
      assert.match(probe, new RegExp('Video: h264.*' + w + 'x' + h + '.* ' + fps + ' fps'));
      assert.equal(
        Number(
          probe
            .match(/frame=\s*(\d+)\s+fps=/g)
            ?.at(-1)
            ?.match(/\d+/)?.[0]
        ),
        Math.round(fps * duration)
      );
      const audio = /Audio: aac.*48000 Hz, stereo.*?(\d+) kb\/s/.exec(probe);
      assert(audio);
      if (o.audio) {
        t.diagnostic('AAC ' + audio[1] + ' kbps, 48 kHz stereo');
        assert(+audio[1] > 300 && +audio[1] < 340);
      }
    }
  );
}
