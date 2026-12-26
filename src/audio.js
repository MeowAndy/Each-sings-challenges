// The media element always plays the original file. A short-lived lower-rate
// decode is used only for the waveform; no PCM buffer is retained by the UI.
(() => {
  'use strict';
  const types = {
    wav: 'audio/wav',
    mp3: 'audio/mpeg',
    flac: 'audio/flac',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    ogg: 'audio/ogg',
    opus: 'audio/ogg; codecs=opus',
    webm: 'audio/webm',
  };

  function preload(player, url) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('读取音频超时，请检查文件后重试。')), 30000);
      function finish(error) {
        clearTimeout(timer);
        player.oncanplay = player.onerror = null;
        if (error) reject(error);
        else resolve();
      }
      player.onerror = () =>
        finish(new Error('无法播放音频，请检查文件是否完整，或改用 WAV、MP3、FLAC 格式。'));
      player.oncanplay = () => finish();
      player.preload = 'auto';
      player.src = url;
      player.load();
    });
  }

  async function waveform(blob, duration) {
    const context = new OfflineAudioContext(1, 1, duration > 480 ? 8000 : 16000);
    // decodeAudioData takes ownership of its input buffer. Use the blob's
    // private copy, leaving the caller's bytes intact for saving and muxing.
    let pcm;
    try {
      pcm = await context.decodeAudioData(await blob.arrayBuffer());
    } catch {
      throw new Error('音频解码失败，请改用 WAV、MP3 或 FLAC 格式。');
    }
    const peaks = new Float32Array(6144);
    const stride = pcm.length / peaks.length;
    let max = 0;
    for (let channel = 0; channel < pcm.numberOfChannels; channel++) {
      const data = pcm.getChannelData(channel);
      for (let i = 0; i < peaks.length; i++) {
        let peak = peaks[i];
        const stop = Math.ceil((i + 1) * stride);
        for (let j = Math.floor(i * stride); j < stop; j++) {
          const sample = Math.abs(data[j]);
          if (sample > peak) peak = sample;
        }
        peaks[i] = peak;
        if (peak > max) max = peak;
      }
    }
    if (max > 0) {
      for (let i = 0; i < peaks.length; i++) peaks[i] /= max;
    }
    // ADTS AAC and unindexed VBR MP3 files can report an approximate duration
    // in HTMLMediaElement. Use the length of the decoded audio for the timeline.
    return { peaks, duration: pcm.duration };
  }

  async function load(bytes, name) {
    if (!bytes?.byteLength) throw new Error('音频文件为空。');
    const extension = String(name).split('.').pop().toLowerCase();
    const blob = new Blob([bytes], { type: types[extension] || '' });
    const url = URL.createObjectURL(blob);
    const player = new Audio();
    let disposed = false;
    let context, source, gain;
    let level = 1;
    function setVolume(volume = 100, muted = false) {
      if (disposed) return;
      if (!Number.isInteger(volume) || volume < 0 || volume > 200)
        throw new Error('音量必须是 0 到 200 的整数。');
      const next = muted ? 0 : volume / 100;
      if (next === level) return;
      level = next;
      if (!gain) return;
      const now = context.currentTime;
      // Ramp only while playing. A changed paused track must start at the new level.
      gain.gain.cancelAndHoldAtTime(now);
      if (player.paused) gain.gain.setValueAtTime(level, now);
      else gain.gain.linearRampToValueAtTime(level, now + 0.012);
    }
    async function play() {
      if (disposed) throw new DOMException('音频已关闭。', 'AbortError');
      // Keep the waveform and source file untouched. Create the playback graph
      // during a user gesture so the browser can start or resume the context.
      if (!context) {
        context = new AudioContext();
        source = context.createMediaElementSource(player);
        gain = context.createGain();
        gain.gain.value = level;
        source.connect(gain).connect(context.destination);
      }
      await Promise.all([context.resume(), player.play()]);
    }
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      player.pause();
      source?.disconnect();
      gain?.disconnect();
      context?.close().catch(() => {});
      player.removeAttribute('src');
      player.load();
      URL.revokeObjectURL(url);
    };
    try {
      await preload(player, url);
      const { peaks, duration } = await waveform(blob, player.duration);
      if (!Number.isFinite(duration) || duration <= 0) throw new Error('无法确定音频时长，请检查源文件。');
      return { player, peaks, duration, setVolume, play, dispose };
    } catch (error) {
      dispose();
      throw error;
    }
  }

  window.Soundtrack = Object.freeze({ load });
})();
