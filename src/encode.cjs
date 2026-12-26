'use strict';

const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const profiles = require('./export-profiles.js');

const vp9Quality = { small: 38, standard: 31, high: 24, master: 17 };

function checkAbort(signal) {
  if (signal?.aborted) {
    const error = new Error('已取消视频导出');
    error.name = 'AbortError';
    error.code = 'ABORT_ERR';
    throw error;
  }
}

function timeline(frames, count, fps) {
  if (!Array.isArray(frames) || !frames.length || frames[0].start !== 0) {
    throw new Error('视频缺少起始画面。');
  }
  const lines = ['ffconcat version 1.0'];
  let previous = -1;
  let last;
  for (let i = 0; i < frames.length; i++) {
    const { file, start } = frames[i];
    if (
      typeof file !== 'string' ||
      !/^[a-z0-9_-]+\.png$/i.test(file) ||
      !Number.isSafeInteger(start) ||
      start <= previous
    ) {
      throw new Error('视频快照名称或顺序无效。');
    }
    previous = start;
    if (start >= count) continue;
    const end = Math.min(count, frames[i + 1]?.start ?? count);
    // Round absolute boundaries before subtracting to avoid cumulative
    // microsecond error over long songs with many changes.
    const us = Math.round((end * 1e6) / fps) - Math.round((start * 1e6) / fps);
    last = ['file ' + file, 'option framerate ' + fps];
    lines.push(...last, 'duration ' + (us / 1e6).toFixed(6));
  }
  // A single sentinel packet makes the final hold explicit for the fps filter.
  lines.push(...last, '');
  return lines.join('\n');
}

async function frameSize(dir, file) {
  const fd = await fs.open(path.join(dir, file), 'r').catch(() => {
    throw Error('视频编码失败，无法读取视频快照。');
  });
  try {
    const head = Buffer.alloc(24);
    const { bytesRead } = await fd.read(head, 0, head.length, 0);
    return profiles.pngSize(head.subarray(0, bytesRead));
  } finally {
    await fd.close();
  }
}

async function inspect({ dir, frames, width, height, fps, signal }) {
  // Read only PNG headers. Also cover callers that omit the advertised size.
  const [w, h] = await frameSize(dir, frames[0].file);
  if ((width !== undefined || height !== undefined) && (width !== w || height !== h))
    throw Error('视频快照尺寸与导出设置不一致。');
  if (!profiles.validate(w, h, fps)) throw Error('不支持此分辨率或帧率组合。');
  const files = [...new Set(frames.map(({ file }) => file))];
  for (let start = 1; start < files.length; start += 8) {
    checkAbort(signal);
    const sizes = await Promise.all(files.slice(start, start + 8).map((file) => frameSize(dir, file)));
    if (sizes.some(([x, y]) => x !== w || y !== h)) throw Error('视频快照尺寸不一致。');
  }
  return { width: w, height: h };
}

function argumentsFor(
  { audio, fps, duration, format, quality, width, height, volume = 100 },
  list,
  target,
  count
) {
  const kbps = profiles.kbps(width, height, quality);
  const bitrate = kbps + 'k';
  const large = profiles.fpsList(width, height).at(-1) === 30;
  const webm = format === 'webm';
  const video = [
    'scale=in_range=full:out_range=tv:out_color_matrix=bt709',
    'format=yuv420p',
    // Convert each PNG only once; repeat the resulting YUV frames in memory.
    'fps=fps=' + fps + ':start_time=0:round=near',
    'trim=end_frame=' + count,
  ].join(',');
  const audioFilters = [
    'aresample=48000',
    'asetpts=N/SR/TB',
    ...(volume === 100 ? [] : ['volume=' + volume / 100]),
    'apad',
    'atrim=end_sample=' + Math.max(1, Math.round(duration * 48000)),
  ].join(',');
  return [
    '-hide_banner',
    '-nostdin',
    '-nostats',
    '-loglevel',
    'error',
    '-xerror',
    '-progress',
    'pipe:1',
    '-n',
    // Keep peak memory bounded when a single 8K RGBA surface is 135 MiB.
    '-filter_threads',
    large ? '2' : '4',
    '-threads:v',
    large ? '1' : '2',
    '-protocol_whitelist',
    'file',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    list,
    ...(audio
      ? ['-protocol_whitelist', 'file', '-i', audio]
      : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']),
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
    '-vf',
    video,
    '-af',
    audioFilters,
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-colorspace',
    'bt709',
    '-color_range',
    'tv',
    '-g',
    String(fps * 2),
    '-pix_fmt',
    'yuv420p',
    '-threads:v',
    large ? '2' : '6',
    '-b:v',
    bitrate,
    '-maxrate:v',
    bitrate,
    '-bufsize:v',
    2 * kbps + 'k',
    ...(webm
      ? [
          // VP9 constrained quality uses a rate target, without hard-CBR filler.
          '-c:v',
          'libvpx-vp9',
          '-crf',
          String(vp9Quality[quality]),
          '-deadline',
          large ? 'realtime' : 'good',
          '-cpu-used',
          large ? '6' : '4',
          '-row-mt',
          '1',
          ...(large ? ['-lag-in-frames', '0', '-tile-columns', '2'] : []),
          '-c:a',
          'libopus',
          '-vbr',
          'off',
        ]
      : [
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          ...(large ? ['-tune', 'zerolatency'] : []),
          '-minrate:v',
          bitrate,
          // Use hard-CBR filler directly. MP4 disallows the nal-hrd=cbr flag.
          // A full initial VBV also keeps a short, static clip at the target.
          '-x264-params',
          'filler=1:force-cfr=1:vbv-init=1',
          '-c:a',
          'aac',
        ]),
    '-b:a',
    '320k',
    '-ac',
    '2',
    '-ar',
    '48000',
    ...(['mp4', 'mov'].includes(format) ? ['-movflags', '+faststart'] : []),
    target,
  ];
}

async function run(ffmpeg, args, duration, signal, progress) {
  checkAbort(signal);
  const child = spawn(ffmpeg, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  let partial = '';
  let startError;
  const stop = () => child.kill('SIGKILL');
  signal?.addEventListener('abort', stop, { once: true });
  child.stderr.setEncoding('utf8').on('data', (data) => {
    stderr = (stderr + data).slice(-4096);
  });
  child.stdout.setEncoding('utf8').on('data', (data) => {
    const lines = (partial + data).split(/\r?\n/);
    partial = lines.pop();
    for (const line of lines) {
      // FFmpeg's older out_time_ms field also uses microseconds.
      const match = /^out_time_(?:us|ms)=(\d+)$/.exec(line);
      if (match) progress(Math.min(0.99, Number(match[1]) / (duration * 1e6)));
    }
  });
  // Wait for closed streams even on cancellation; Windows cannot remove an
  // unfinished container until the child has released its file handle.
  const code = await new Promise((resolve) => {
    child.once('error', (err) => {
      startError = err;
    });
    child.once('close', resolve);
  });
  signal?.removeEventListener('abort', stop);
  checkAbort(signal);
  if (startError) throw new Error('无法启动视频编码器。' + startError.message);
  if (code !== 0) throw new Error('视频编码失败（' + code + '）。' + stderr.trim());
}

async function encode(options) {
  const { ffmpeg, dir, frames, audio, output, duration, fps, format, quality, signal, onProgress } = options;
  checkAbort(signal);
  const { volume = 100 } = options;
  if (!Number.isInteger(volume) || volume < 0 || volume > 200)
    throw new Error('音量必须是 0 到 200 的整数。');
  if (
    !['mp4', 'mov', 'mkv', 'webm'].includes(format) ||
    !Object.hasOwn(vp9Quality, quality) ||
    !Number.isInteger(fps) ||
    fps < 1 ||
    fps > 120 ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > 86400
  ) {
    throw new Error('不支持此导出格式、帧率、画质或时长。');
  }
  if (
    !path.isAbsolute(output) ||
    path.extname(output).toLowerCase() !== '.' + format ||
    (audio && path.resolve(audio).toLowerCase() === path.resolve(output).toLowerCase())
  ) {
    throw new Error('请选择与导出格式匹配且不同于原音频的文件名。');
  }
  const count = Math.max(1, Math.ceil(duration * fps - 1e-8));
  const manifest = timeline(frames, count, fps);
  const size = await inspect(options);
  checkAbort(signal);
  const id = 'each-sings-' + randomUUID();
  const list = path.resolve(dir, id + '.ffconcat');
  // Encode alongside the destination so rename is a same-volume commit. In
  // particular never ask FFmpeg to overwrite the user's existing video.
  const target = path.join(path.dirname(output), '.' + id + '.' + format);
  let sent = -1;
  const progress = (value) => {
    if (value <= sent || signal?.aborted) return;
    sent = value;
    try {
      onProgress?.(value);
    } catch {
      /* A closed preview must not kill encoding. */
    }
  };
  progress(0);
  try {
    await fs.writeFile(list, manifest, { flag: 'wx' });
    await run(ffmpeg, argumentsFor({ ...options, ...size }, list, target, count), duration, signal, progress);
    const result = await fs.stat(target);
    if (!result.size) throw new Error('导出的视频为空。');
    checkAbort(signal);
    await fs.rename(target, output);
    progress(1);
  } finally {
    await Promise.allSettled([fs.rm(list, { force: true }), fs.rm(target, { force: true })]);
  }
}

module.exports = { encode };
