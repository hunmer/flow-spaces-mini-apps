/**
 * 冒烟测试：验证 framepacker 移植的 gifuct-js GIF 解码 + compositeFrame 合成逻辑。
 * Node 侧执行：直接 import vendor/gifuct-js.js（纯 ESM bundle 无 DOM 依赖），
 * 复制 gifDecode.ts 的合成算法（Node 无 ImageData，用 {data,width,height} 替代），
 * 用 gifenc 生成两个 GIF（disposal 0 叠加 / disposal 2 清屏）断言输出像素。
 */
import gifencPkg from 'gifenc';
const { GIFEncoder, quantize, applyPalette } = gifencPkg;
import { parseGIF, decompressFrames } from '../src/vendor/gifuct-js.js';

function compositeFrame(prevBuf, frame, width, height) {
  const buf = new Uint8ClampedArray(prevBuf);
  const { patch, dims, disposalType = 1 } = frame;
  const { top, left, width: pw, height: ph } = dims;
  if (disposalType === 2) {
    for (let i = 0; i < buf.length; i += 4) {
      buf[i] = 0; buf[i + 1] = 0; buf[i + 2] = 0; buf[i + 3] = 0;
    }
  }
  for (let py = 0; py < ph; py++) {
    for (let px = 0; px < pw; px++) {
      const idx = (py * pw + px) * 4;
      const a = patch[idx + 3];
      const outY = top + py;
      const outX = left + px;
      if (outY >= 0 && outY < height && outX >= 0 && outX < width) {
        const outIdx = (outY * width + outX) * 4;
        if (a === 0) {
          buf[outIdx] = 0; buf[outIdx + 1] = 0; buf[outIdx + 2] = 0; buf[outIdx + 3] = 0;
        } else {
          buf[outIdx] = patch[idx];
          buf[outIdx + 1] = patch[idx + 1];
          buf[outIdx + 2] = patch[idx + 2];
          buf[outIdx + 3] = a;
        }
      }
    }
  }
  return buf;
}

function decode(buf) {
  const gif = parseGIF(new Uint8Array(buf));
  const frames = decompressFrames(gif, true);
  const w = gif.lsd.width, h = gif.lsd.height;
  let prev = new Uint8ClampedArray(w * h * 4);
  const out = [], timestamps = [];
  let elapsed = 0;
  for (const f of frames) {
    prev = compositeFrame(prev, f, w, h);
    out.push(new Uint8ClampedArray(prev));
    elapsed += f.delay ?? 100;
    timestamps.push(elapsed / 1000);
  }
  return { frames: out, timestamps, width: w, height: h };
}

function solidFrame(w, h, [r, g, b]) {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255;
  }
  return data;
}

function buildGif(w, h, colors, dispose) {
  const enc = GIFEncoder();
  for (const c of colors) {
    const data = solidFrame(w, h, c);
    const palette = quantize(data, 256);
    const index = applyPalette(data, palette);
    enc.writeFrame(index, w, h, { palette, delay: 100, dispose });
  }
  enc.finish();
  return enc.bytes();
}

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failures++;
};

// 用例 1：disposal 0（不处置，叠加保留）—— 后帧覆盖前帧
{
  const buf = buildGif(8, 8, [[255, 0, 0], [0, 0, 255]], 0);
  const { frames, timestamps } = decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  check('dispose=0 帧数=2', frames.length === 2, `got ${frames.length}`);
  const f1 = frames[0], f2 = frames[1];
  check('帧1红色', f1[0] === 255 && f1[1] === 0 && f1[2] === 0, `rgb(${f1[0]},${f1[1]},${f1[2]})`);
  check('帧2蓝色(覆盖)', f2[0] === 0 && f2[1] === 0 && f2[2] === 255, `rgb(${f2[0]},${f2[1]},${f2[2]})`);
  check('时间戳递增 秒', Math.abs(timestamps[0] - 0.1) < 0.001 && Math.abs(timestamps[1] - 0.2) < 0.001, JSON.stringify(timestamps));
}

// 用例 2：disposal 2（恢复背景）—— 两帧独立无残影
{
  const buf = buildGif(8, 8, [[0, 255, 0], [255, 255, 0]], 2);
  const { frames } = decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const f2 = frames[1];
  check('dispose=2 帧数=2', frames.length === 2);
  check('帧2黄色(无残影)', f2[0] === 255 && f2[1] === 255 && f2[2] === 0, `rgb(${f2[0]},${f2[1]},${f2[2]})`);
}

// 用例 3：非正方形 12x5，尺寸正确
{
  const buf = buildGif(12, 5, [[9, 9, 9]], 0);
  const { width, height } = decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  check('尺寸 12x5', width === 12 && height === 5, `${width}x${height}`);
}

process.exit(failures > 0 ? 1 : 0);
