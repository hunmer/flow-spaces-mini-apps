import encodeJpeg, { init as initJpeg } from '@jsquash/jpeg/encode.js';
import encodeWebp, { init as initWebp } from '@jsquash/webp/encode.js';
import initOxipng, { optimise_raw as optimiseRawPng } from '@jsquash/oxipng/codec/pkg/squoosh_oxipng.js';

const cancelled = new Set();
let jpegInitPromise = null;
let webpInitPromise = null;
let oxipngInitPromise = null;
let scratchCanvas = null;
let scratchCtx = null;

function clamp(value, min, max) {
  return value < min ? min : (value > max ? max : value);
}

function getCodecUrl(filename) {
  const cleanName = String(filename || '').split('/').pop();
  // 相对 worker 自身 URL 推导：dev: 根路径 /codecs/；build: worker 位于 dist/assets/，codecs 与 assets 平级
  const isDev = Boolean(import.meta.env?.DEV);
  const assetDir = isDev
    ? new URL('/', self.location.origin).href
    : new URL('../', self.location.href).href;
  return new URL(`codecs/${cleanName}`, assetDir).href;
}

async function ensureJpegReady() {
  if (!jpegInitPromise) {
    jpegInitPromise = Promise.resolve(
      initJpeg({ locateFile: (file) => getCodecUrl(file) }),
    ).catch((error) => {
      jpegInitPromise = null;
      throw error;
    });
  }
  return jpegInitPromise;
}

async function ensureWebpReady() {
  if (!webpInitPromise) {
    webpInitPromise = Promise.resolve(
      initWebp({ locateFile: (file) => getCodecUrl(file) }),
    ).catch((error) => {
      webpInitPromise = null;
      throw error;
    });
  }
  return webpInitPromise;
}

async function ensureOxipngReady() {
  if (!oxipngInitPromise) {
    oxipngInitPromise = initOxipng(getCodecUrl('squoosh_oxipng_bg.wasm')).catch((error) => {
      oxipngInitPromise = null;
      throw error;
    });
  }
  return oxipngInitPromise;
}

function createBox(bins, start, end) {
  let minR = 255;
  let maxR = 0;
  let minG = 255;
  let maxG = 0;
  let minB = 255;
  let maxB = 0;
  let minA = 255;
  let maxA = 0;
  let pixelCount = 0;

  for (let i = start; i < end; i++) {
    const bin = bins[i];
    if (bin.r < minR) minR = bin.r;
    if (bin.r > maxR) maxR = bin.r;
    if (bin.g < minG) minG = bin.g;
    if (bin.g > maxG) maxG = bin.g;
    if (bin.b < minB) minB = bin.b;
    if (bin.b > maxB) maxB = bin.b;
    if (bin.a < minA) minA = bin.a;
    if (bin.a > maxA) maxA = bin.a;
    pixelCount += bin.count;
  }

  const rangeR = (maxR - minR) * 2;
  const rangeG = (maxG - minG) * 4;
  const rangeB = (maxB - minB) * 3;
  const rangeA = (maxA - minA) * 4;

  let splitChannel = 'g';
  let maxRange = rangeG;
  if (rangeR > maxRange) {
    maxRange = rangeR;
    splitChannel = 'r';
  }
  if (rangeB > maxRange) {
    maxRange = rangeB;
    splitChannel = 'b';
  }
  if (rangeA > maxRange) {
    maxRange = rangeA;
    splitChannel = 'a';
  }

  const priority = maxRange > 0 && end - start > 1
    ? maxRange * Math.log2(pixelCount + 1)
    : 0;

  return { start, end, pixelCount, splitChannel, priority };
}

function quantizeRgba(rgba, width, height, quality) {
  const maxColors = clamp(Math.round(16 + ((quality - 1) / 98) * 240), 16, 256);
  const pixelTotal = width * height;
  const exactColors = new Set();
  const bucketMap = new Map();
  let hasTransparent = false;
  let hasSemiAlpha = false;
  let exceededExact = false;

  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const a = rgba[i + 3];

    if (!exceededExact) {
      const exactKey = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
      exactColors.add(exactKey);
      if (exactColors.size > maxColors) {
        exceededExact = true;
      }
    }

    if (a === 0) {
      hasTransparent = true;
      continue;
    }
    if (a < 255) {
      hasSemiAlpha = true;
    }

    const key = (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10) | ((a >> 4) << 15);
    const existing = bucketMap.get(key);
    if (existing) {
      existing.count += 1;
      existing.sumR += r;
      existing.sumG += g;
      existing.sumB += b;
      existing.sumA += a;
    } else {
      bucketMap.set(key, { count: 1, sumR: r, sumG: g, sumB: b, sumA: a });
    }
  }

  if (!exceededExact) {
    return { pixels: rgba, hasAlpha: hasTransparent || hasSemiAlpha, quantized: false };
  }

  const bins = new Array(bucketMap.size);
  let binIdx = 0;
  for (const entry of bucketMap.values()) {
    bins[binIdx++] = {
      count: entry.count,
      r: entry.sumR / entry.count,
      g: entry.sumG / entry.count,
      b: entry.sumB / entry.count,
      a: entry.sumA / entry.count,
    };
  }

  const targetColors = Math.max(1, hasTransparent ? maxColors - 1 : maxColors);
  const boxes = bins.length > 0 ? [createBox(bins, 0, bins.length)] : [];

  while (boxes.length < targetColors) {
    let bestIdx = -1;
    let bestPriority = 0;
    for (let i = 0; i < boxes.length; i++) {
      if (boxes[i].priority > bestPriority) {
        bestPriority = boxes[i].priority;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;

    const box = boxes[bestIdx];
    const ch = box.splitChannel;
    const slice = bins.slice(box.start, box.end);
    slice.sort((a, b) => a[ch] - b[ch]);
    for (let i = 0; i < slice.length; i++) {
      bins[box.start + i] = slice[i];
    }

    const halfCount = box.pixelCount * 0.5;
    let running = 0;
    let mid = box.start + 1;
    for (let i = box.start; i < box.end - 1; i++) {
      running += bins[i].count;
      if (running >= halfCount) {
        mid = i + 1;
        break;
      }
    }

    boxes[bestIdx] = createBox(bins, box.start, mid);
    boxes.push(createBox(bins, mid, box.end));
  }

  const palCount = boxes.length + (hasTransparent ? 1 : 0);
  const palR = new Uint8Array(palCount);
  const palG = new Uint8Array(palCount);
  const palB = new Uint8Array(palCount);
  const palA = new Uint8Array(palCount);

  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i];
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumA = 0;
    let total = 0;
    for (let j = box.start; j < box.end; j++) {
      const bin = bins[j];
      sumR += bin.r * bin.count;
      sumG += bin.g * bin.count;
      sumB += bin.b * bin.count;
      sumA += bin.a * bin.count;
      total += bin.count;
    }
    palR[i] = clamp(Math.round(sumR / total), 0, 255);
    palG[i] = clamp(Math.round(sumG / total), 0, 255);
    palB[i] = clamp(Math.round(sumB / total), 0, 255);
    palA[i] = clamp(Math.round(sumA / total), 0, 255);
  }

  const transparentIdx = hasTransparent ? boxes.length : -1;
  if (hasTransparent) {
    palR[transparentIdx] = 0;
    palG[transparentIdx] = 0;
    palB[transparentIdx] = 0;
    palA[transparentIdx] = 0;
  }

  const nonTransparentCount = boxes.length;
  const opaqueCache = !hasSemiAlpha ? new Int16Array(32768).fill(-1) : null;
  const alphaCache = hasSemiAlpha ? new Map() : null;

  function findNearest(r, g, b, a) {
    if (a === 0 && transparentIdx >= 0) {
      return transparentIdx;
    }
    if (opaqueCache) {
      const key = (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10);
      const cached = opaqueCache[key];
      if (cached !== -1) return cached;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < nonTransparentCount; i++) {
        const dr = r - palR[i];
        const dg = g - palG[i];
        const db = b - palB[i];
        const dist = dr * dr * 2 + dg * dg * 4 + db * db * 3;
        if (dist < bestDist) {
          bestDist = dist;
          best = i;
          if (dist === 0) break;
        }
      }
      opaqueCache[key] = best;
      return best;
    }

    const key = (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10) | ((a >> 4) << 15);
    const cached = alphaCache.get(key);
    if (cached !== undefined) return cached;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < nonTransparentCount; i++) {
      const dr = r - palR[i];
      const dg = g - palG[i];
      const db = b - palB[i];
      const da = a - palA[i];
      const dist = dr * dr * 2 + dg * dg * 4 + db * db * 3 + da * da * 4;
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
        if (dist === 0) break;
      }
    }
    alphaCache.set(key, best);
    return best;
  }

  const out = new Uint8ClampedArray(pixelTotal * 4);
  const ditherStrength = 0.35;
  const rowStride = (width + 2) * 3;
  let errCurr = new Float32Array(rowStride);
  let errNext = new Float32Array(rowStride);

  for (let y = 0; y < height; y++) {
    errNext.fill(0);
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const srcA = rgba[idx + 3];
      if (srcA === 0 && transparentIdx >= 0) {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
        continue;
      }

      const eOff = (x + 1) * 3;
      const r = clamp(Math.round(rgba[idx] + errCurr[eOff]), 0, 255);
      const g = clamp(Math.round(rgba[idx + 1] + errCurr[eOff + 1]), 0, 255);
      const b = clamp(Math.round(rgba[idx + 2] + errCurr[eOff + 2]), 0, 255);

      const palIdx = findNearest(r, g, b, srcA);
      const pr = palR[palIdx];
      const pg = palG[palIdx];
      const pb = palB[palIdx];
      const pa = palA[palIdx];

      out[idx] = pr;
      out[idx + 1] = pg;
      out[idx + 2] = pb;
      out[idx + 3] = pa;

      const er = clamp((r - pr) * ditherStrength, -28, 28);
      const eg = clamp((g - pg) * ditherStrength, -28, 28);
      const eb = clamp((b - pb) * ditherStrength, -28, 28);

      if (Math.abs(er) > 1 || Math.abs(eg) > 1 || Math.abs(eb) > 1) {
        const right = eOff + 3;
        errCurr[right] += er * 0.4375;
        errCurr[right + 1] += eg * 0.4375;
        errCurr[right + 2] += eb * 0.4375;

        const bl = eOff - 3;
        errNext[bl] += er * 0.1875;
        errNext[bl + 1] += eg * 0.1875;
        errNext[bl + 2] += eb * 0.1875;

        errNext[eOff] += er * 0.3125;
        errNext[eOff + 1] += eg * 0.3125;
        errNext[eOff + 2] += eb * 0.3125;

        errNext[right] += er * 0.0625;
        errNext[right + 1] += eg * 0.0625;
        errNext[right + 2] += eb * 0.0625;
      }
    }
    const swap = errCurr;
    errCurr = errNext;
    errNext = swap;
  }

  return { pixels: out, hasAlpha: hasTransparent || hasSemiAlpha, quantized: true };
}

function hasFtypHeader(buffer) {
  if (!buffer || buffer.byteLength < 12) return false;
  const bytes = new Uint8Array(buffer, 0, 12);
  return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
}

async function encodeWithOffscreenCanvas(rgba, width, height, mimeType, quality) {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  if (!scratchCanvas) {
    scratchCanvas = new OffscreenCanvas(width, height);
    scratchCtx = scratchCanvas.getContext('2d');
  }
  if (!scratchCtx || typeof scratchCanvas.convertToBlob !== 'function') {
    return null;
  }
  if (scratchCanvas.width !== width) scratchCanvas.width = width;
  if (scratchCanvas.height !== height) scratchCanvas.height = height;

  const imageData = new ImageData(rgba, width, height);
  scratchCtx.putImageData(imageData, 0, 0);

  const opts = mimeType === 'image/png'
    ? { type: mimeType }
    : { type: mimeType, quality: clamp(quality / 100, 0.01, 1) };

  const blob = await scratchCanvas.convertToBlob(opts);
  if (!blob || blob.size === 0) {
    return null;
  }
  if (mimeType === 'image/avif' && blob.type !== 'image/avif') {
    return null;
  }

  const buffer = await blob.arrayBuffer();
  if (mimeType === 'image/avif' && !hasFtypHeader(buffer)) {
    return null;
  }

  return { buffer, mimeType: blob.type || mimeType };
}

async function compressPayload({ buffer, width, height, format, quality, effort }) {
  const rgba = new Uint8ClampedArray(buffer);

  if (format === 'webp') {
    try {
      await ensureWebpReady();
      const imageData = new ImageData(rgba, width, height);
      const outBuffer = await encodeWebp(imageData, {
        quality,
        method: clamp(effort, 1, 6),
        lossless: 0,
      });
      return { buffer: outBuffer, mimeType: 'image/webp', encoder: 'jsquash-webp' };
    } catch {
      const canvasResult = await encodeWithOffscreenCanvas(rgba, width, height, 'image/webp', quality);
      if (canvasResult) {
        return { ...canvasResult, encoder: 'canvas-webp' };
      }
      return { fallback: true, buffer: rgba.buffer };
    }
  }

  if (format === 'jpeg') {
    try {
      await ensureJpegReady();
      const imageData = new ImageData(rgba, width, height);
      const outBuffer = await encodeJpeg(imageData, {
        quality,
        progressive: effort >= 2,
        optimize_coding: true,
        trellis_multipass: effort >= 4,
        trellis_opt_zero: effort >= 4,
        trellis_opt_table: effort >= 5,
        trellis_loops: effort >= 6 ? 2 : 1,
      });
      return { buffer: outBuffer, mimeType: 'image/jpeg', encoder: 'jsquash-mozjpeg' };
    } catch {
      const canvasResult = await encodeWithOffscreenCanvas(rgba, width, height, 'image/jpeg', quality);
      if (canvasResult) {
        return { ...canvasResult, encoder: 'canvas-jpeg' };
      }
      return { fallback: true, buffer: rgba.buffer };
    }
  }

  if (format === 'png') {
    const pngInput = quality < 100
      ? quantizeRgba(rgba, width, height, quality)
      : { pixels: rgba, hasAlpha: true, quantized: false };
    const level = clamp(effort, 1, 6);

    try {
      await ensureOxipngReady();
      const bytes = optimiseRawPng(
        pngInput.pixels,
        width,
        height,
        level,
        false,
        pngInput.hasAlpha,
      );
      const outBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      return {
        buffer: outBuffer,
        mimeType: 'image/png',
        encoder: pngInput.quantized ? 'jsquash-quant-oxipng' : 'jsquash-oxipng',
      };
    } catch {
      const canvasResult = await encodeWithOffscreenCanvas(pngInput.pixels, width, height, 'image/png', 100);
      if (canvasResult) {
        return {
          ...canvasResult,
          encoder: pngInput.quantized ? 'canvas-quant-png' : 'canvas-png',
        };
      }
      return { fallback: true, buffer: pngInput.pixels.buffer };
    }
  }

  if (format === 'avif') {
    const canvasResult = await encodeWithOffscreenCanvas(rgba, width, height, 'image/avif', quality);
    if (canvasResult) {
      return { ...canvasResult, encoder: 'canvas-avif' };
    }
    return { fallback: true, buffer: rgba.buffer };
  }

  throw new Error(`Unsupported format: ${format}`);
}

self.addEventListener('message', async (event) => {
  const msg = event.data;
  if (!msg || !msg.type) return;

  if (msg.type === 'cancel') {
    cancelled.add(msg.id);
    return;
  }

  if (msg.type === 'compress') {
    const { id, width, height } = msg;
    if (cancelled.has(id)) {
      cancelled.delete(id);
      return;
    }

    try {
      const result = await compressPayload(msg);
      if (cancelled.has(id)) {
        cancelled.delete(id);
        return;
      }

      if (result.fallback) {
        self.postMessage(
          {
            type: 'fallback',
            id,
            buffer: result.buffer,
            width,
            height,
          },
          [result.buffer],
        );
        return;
      }

      self.postMessage(
        {
          type: 'result',
          id,
          buffer: result.buffer,
          width,
          height,
          mimeType: result.mimeType,
          encoder: result.encoder,
        },
        [result.buffer],
      );
    } catch (error) {
      cancelled.delete(id);
      self.postMessage({
        type: 'error',
        id,
        message: error?.message || 'Compression failed',
      });
    }
  }
});
