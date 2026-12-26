'use strict';

// The renderer and the encoder share the exact same limits and rate ladder.
const ExportProfiles = (() => {
  const standard = Object.freeze([24, 25, 30, 50, 60, 90, 100, 120]);
  const large = Object.freeze([24, 25, 30]);
  const tiers = [
    // Long edge, short edge, and video kilobits per second in ascending quality order.
    [1280, 720, [3600, 5000, 7500, 10000]],
    [1920, 1080, [8000, 10000, 14000, 20000]],
    [2560, 1440, [12000, 16000, 22000, 30000]],
    [3840, 2160, [24000, 32000, 45000, 65000]],
    [8192, 4320, [48000, 64000, 88000, 120000]],
  ];
  function tier(width, height) {
    if (![width, height].every((n) => Number.isInteger(n) && n >= 2 && n % 2 === 0)) return;
    const x = Math.max(width, height),
      y = Math.min(width, height);
    return tiers.find(([long, short]) => x <= long && y <= short);
  }
  function fpsList(width, height) {
    const size = tier(width, height);
    if (!size) return [];
    return size[1] > 2160 ? large : standard;
  }
  function validate(width, height, fps) {
    return fpsList(width, height).includes(fps);
  }
  function kbps(width, height, quality) {
    const size = tier(width, height);
    const qualityIndex = ['small', 'standard', 'high', 'master'].indexOf(quality);
    if (!size || qualityIndex < 0) throw new RangeError('不支持此导出分辨率或画质。');
    return size[2][qualityIndex];
  }
  const signature = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];
  function pngSize(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 24 || !signature.every((v, i) => bytes[i] === v))
      throw Error('视频快照的 PNG 文件头无效。');
    const header = new DataView(bytes.buffer, bytes.byteOffset, 24);
    return [header.getUint32(16), header.getUint32(20)];
  }
  return Object.freeze({ fpsList, validate, kbps, pngSize });
})();

if (typeof module !== 'undefined') module.exports = ExportProfiles;
