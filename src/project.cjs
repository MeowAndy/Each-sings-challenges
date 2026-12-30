'use strict';
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const MAX_JSON = 96 * 1024 * 1024,
  MAX_AUDIO = 128 * 1024 * 1024;
// 8 bytes magic, uint32 metadata length, UTF-8 JSON, original audio bytes.
async function writeProject(dest, { project, audio, template = false }, beforeReplace) {
  const content = Buffer.from(JSON.stringify({ template, project }));
  if (content.length > MAX_JSON || audio?.length > MAX_AUDIO)
    throw Error('工程太大，请压缩图片或音频后重试。');
  const header = Buffer.alloc(12);
  header.write('ESCP0001');
  header.writeUInt32LE(content.length, 8);
  const tmp = dest + '.' + crypto.randomUUID() + '.tmp';
  try {
    const fd = await fs.open(tmp, 'wx');
    try {
      await fd.writeFile(header);
      await fd.writeFile(content);
      if (!template && audio?.length) await fd.writeFile(audio);
      await fd.sync();
    } finally {
      await fd.close();
    }
    if (beforeReplace) await beforeReplace();
    await fs.rename(tmp, dest);
  } catch (e) {
    await fs.unlink(tmp).catch(() => {});
    throw e;
  }
}
async function readProject(src) {
  const fd = await fs.open(src, 'r');
  try {
    const size = (await fd.stat()).size;
    const h = Buffer.alloc(12);
    await fd.read(h, 0, 12, 0);
    const n = h.readUInt32LE(8);
    if (
      !h.subarray(0, 8).equals(Buffer.from('ESCP0001')) ||
      n > MAX_JSON ||
      size < 12 + n ||
      size - 12 - n > MAX_AUDIO
    )
      throw Error('文件损坏或工程版本不兼容。');
    const json = Buffer.alloc(n);
    const res = await fd.read(json, 0, n, 12);
    if (res.bytesRead !== n) throw Error('工程文件不完整。');
    const { project, template } = JSON.parse(json.toString('utf8'));
    if (!project || typeof template !== 'boolean') throw Error('无法读取工程。');
    let audio = null;
    if (!template && size > 12 + n) {
      audio = Buffer.alloc(size - 12 - n);
      if ((await fd.read(audio, 0, audio.length, 12 + n)).bytesRead !== audio.length)
        throw Error('工程音频不完整。');
    }
    return { project, template, audio };
  } finally {
    await fd.close();
  }
}
module.exports = { writeProject, readProject };
