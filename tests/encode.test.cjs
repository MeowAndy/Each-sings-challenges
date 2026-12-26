'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { encode } = require('../src/encode.cjs');

const ffmpeg = process.env.FFMPEG_PATH || path.resolve(__dirname, '../vendor/ffmpeg.exe');
let dir, tone;

function media(...args) {
  return execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], {
    windowsHide: true,
    timeout: 30000,
    maxBuffer: 4 * 1024 * 1024,
  });
}

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), '各唱各挑战 编码-'));
  for (const color of ['black', 'white']) {
    media(
      '-f',
      'lavfi',
      '-i',
      'color=c=' + color + ':s=160x90,format=rgba',
      '-frames:v',
      '1',
      path.join(dir, color + '.png')
    );
  }
  tone = path.join(dir, '测试 0.32 秒.wav');
  media('-f', 'lavfi', '-i', 'sine=f=1000:r=44100:d=0.32', tone);
});
after(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

function settings(updates) {
  return {
    ffmpeg,
    dir,
    quality: 'standard',
    fps: 30,
    format: 'mp4',
    duration: 1,
    output: path.join(dir, '测试成片.mp4'),
    audio: null,
    frames: [{ start: 0, file: 'black.png' }],
    ...updates,
  };
}

// Decode actual video and audio instead of inferring timing from the manifest.
function pixels(output) {
  const raw = media(
    '-i',
    output,
    '-map',
    '0:v:0',
    '-vf',
    'scale=2:2,format=gray',
    '-fps_mode',
    'passthrough',
    '-f',
    'rawvideo',
    'pipe:1'
  );
  return [...raw].filter((_, i) => i % 4 === 0).map((x) => x > 128);
}

function samples(output) {
  const raw = media('-i', output, '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 's16le', 'pipe:1');
  return new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
}

for (const [format, fps, quality] of [
  ['mp4', 30, 'high'],
  ['mov', 60, 'standard'],
  ['mkv', 25, 'small'],
  ['webm', 24, 'master'],
  ['mp4', 50, 'standard'],
]) {
  test(format + ' / ' + fps + ' fps: exact visual transitions and padded audio', async () => {
    const output = path.join(dir, '测试 成片 ' + fps + '.' + format);
    const progress = [];
    const duration = 2.173;
    const count = Math.ceil(fps * duration);
    const times = [0, 1, 2, 7, fps - 1, fps, count - 1];
    const frames = times.map((start, i) => ({ start, file: i % 2 ? 'white.png' : 'black.png' }));
    await encode(
      settings({
        output,
        format,
        fps,
        quality,
        duration,
        frames,
        audio: tone,
        onProgress: (n) => progress.push(n),
      })
    );
    assert.equal(progress[0], 0);
    assert.equal(progress.at(-1), 1);
    assert.ok(progress.every((p, i) => i === 0 || p > progress[i - 1]));
    assert.deepEqual(
      pixels(output),
      Array.from({ length: count }, (_, frame) => times.findLastIndex((t) => frame >= t) % 2 === 1)
    );
    const pcm = samples(output);
    assert.ok(Math.abs(pcm.length / 48000 - duration) < 0.025);
    assert.ok(pcm.subarray(4800, 9600).some((n) => Math.abs(n) > 300));
    assert.ok(pcm.subarray(24000).every((n) => Math.abs(n) < 10));
    if (format === 'mp4' || format === 'mov') {
      const data = fs.readFileSync(output);
      assert.ok(data.indexOf('moov') >= 0 && data.indexOf('moov') < data.indexOf('mdat'));
    }
  });
}

for (const format of ['mp4', 'webm']) {
  test(format + ': decoded audio respects percentage gain, mute and trailing silence', async () => {
    const output = path.join(dir, '音量测试.' + format);
    async function rms(volume) {
      await encode(settings({ format, output, audio: tone, duration: 0.6, volume }));
      const pcm = samples(output);
      assert.ok(Math.abs(pcm.length / 48000 - 0.6) < 0.025);
      assert.ok(pcm.subarray(22000).every((n) => Math.abs(n) < 10));
      const active = pcm.subarray(4800, 9600);
      return Math.sqrt(active.reduce((sum, sample) => sum + sample * sample, 0) / active.length);
    }
    const baseline = await rms();
    assert.ok(baseline > 500);
    assert.ok((await rms(0)) < 1);
    for (const volume of [50, 150, 200]) {
      const ratio = (await rms(volume)) / baseline;
      assert.ok(Math.abs(ratio - volume / 100) < 0.04, volume + '% decoded at ' + ratio);
    }
  });
}

test('single screenshot holds until the end with a silent audio track', async () => {
  const options = settings({ fps: 60, duration: 12.25 });
  await encode(options);
  assert.deepEqual(pixels(options.output), Array(735).fill(false));
  const pcm = samples(options.output);
  assert.ok(pcm.length >= 12 * 48000 && pcm.every((n) => n === 0));
});

test('short video replaces an existing file only after encoding and trims long audio', async () => {
  const options = settings({ duration: 0.1, audio: tone });
  fs.writeFileSync(options.output, 'old');
  await encode(options);
  assert.equal(pixels(options.output).length, 3);
  assert.ok(Math.abs(samples(options.output).length / 48000 - 0.1) < 0.025);
});

test('invalid inputs, encoder failure and cancellation preserve previous output', async () => {
  const options = settings({ output: path.join(dir, '需要保留.mp4') });
  fs.writeFileSync(options.output, 'previous video');
  const existing = fs.readdirSync(dir);
  const failed = async (changes, matcher) => {
    await assert.rejects(encode({ ...options, ...changes }), matcher);
    assert.equal(fs.readFileSync(options.output, 'utf8'), 'previous video');
    assert.deepEqual(fs.readdirSync(dir), existing);
  };
  await failed({ frames: [{ file: '../unknown.png', start: 0 }] }, /快照/);
  for (const volume of [-1, 201, 1.5, null, Infinity, '50']) await failed({ volume }, /音量/);
  await failed({ ffmpeg: path.join(dir, 'missing.exe') }, /启动/);
  await failed({ frames: [{ file: 'unknown.png', start: 0 }] }, /编码失败/);
  await failed({ signal: AbortSignal.abort() }, { name: 'AbortError' });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    await failed(
      {
        duration: 3600,
        signal: controller.signal,
        onProgress: (value) => {
          if (value > 0 && value < 1) controller.abort();
        },
      },
      { name: 'AbortError', code: 'ABORT_ERR' }
    );
  } finally {
    clearTimeout(timer);
  }
});
