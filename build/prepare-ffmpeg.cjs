// Unmodified GyanD FFmpeg 9.1 x64 static build. See vendor/notices.
// Keep the executable outside Git and inside the final offline installer.
const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const { mkdir, mkdtemp, rename, rm } = require('node:fs/promises');
const { join } = require('node:path');

const { execFileSync } = require('node:child_process');

const base = 'ffmpeg-9.1-essentials_build';
const release = 'https://github.com/GyanD/codexffmpeg/releases/download/9.1/' + base + '.7z';
const archiveHash = '835b9a733445ba7a56a37a26cf7bde84e2f3ce7da2a8ec984276bb2abb1b922c';
const binaryHash = 'ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07';
const vendor = join(__dirname, '..', 'vendor');
const target = join(vendor, 'ffmpeg.exe');

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function prepare() {
  try {
    if ((await sha256(target)) === binaryHash) return;
    throw new Error('vendor/ffmpeg.exe 校验失败。请先移开旧文件，再运行 npm run vendor。');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  await mkdir(vendor, { recursive: true });
  const dir = await mkdtemp(join(vendor, '.build-'));
  try {
    console.log('正在下载 FFmpeg 9.1 Windows x64 (35 MiB)…');
    const file = join(dir, base + '.7z');
    // Use Windows' bundled curl, including its retry and proxy support.
    execFileSync(
      process.platform === 'win32' ? 'curl.exe' : 'curl',
      [
        '-fsSL',
        '--proto',
        '=https',
        '--retry',
        '3',
        '--max-time',
        '300',
        '--connect-timeout',
        '20',
        '--output',
        file,
        release,
      ],
      { windowsHide: true, stdio: 'inherit' }
    );
    if ((await sha256(file)) !== archiveHash) throw new Error('FFmpeg 压缩包校验失败。');
    execFileSync(require('7zip-bin').path7za, ['e', file, '-o' + dir, base + '/bin/ffmpeg.exe', '-y'], {
      windowsHide: true,
    });
    const extracted = join(dir, 'ffmpeg.exe');
    if ((await sha256(extracted)) !== binaryHash) throw new Error('FFmpeg 程序校验失败。');
    await rename(extracted, target);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

prepare().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
