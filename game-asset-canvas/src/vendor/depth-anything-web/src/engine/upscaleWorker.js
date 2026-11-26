import { env, pipeline, RawImage } from '@huggingface/transformers';

const MODEL_SCALES = {
  'Xenova/swin2SR-lightweight-x2-64': 2,
  'Xenova/swin2SR-classical-sr-x2-64': 2,
  'Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr': 4,
  'Xenova/swin2SR-classical-sr-x4-64': 4,
  'Xenova/swin2SR-compressed-sr-x4-48': 4,
};

const DEFAULT_MODEL_BY_SCALE = {
  2: 'Xenova/swin2SR-lightweight-x2-64',
  4: 'Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr',
};

const DEFAULT_OVERLAP = 16;

env.allowLocalModels = false;
if (env.backends?.onnx?.wasm) {
  // 相对 worker 自身 URL 推导资源目录：
  // dev: middleware 在根路径 /ort/ 提供；build: worker 位于 dist/assets/，ort 与 assets 平级
  const isDev = Boolean(import.meta.env?.DEV);
  const assetDir = isDev
    ? new URL('/', self.location.origin).href
    : new URL('../', self.location.href).href;
  env.backends.onnx.wasm.wasmPaths = `${assetDir}ort/`;
  env.backends.onnx.wasm.proxy = false;
}

let activeEntry = null;
const cancelledIds = new Set();
let jobQueue = Promise.resolve();

function normalizeScale(scale) {
  return scale === 4 ? 4 : 2;
}

function resolveModelConfig(modelId, scale) {
  if (typeof modelId === 'string' && Object.prototype.hasOwnProperty.call(MODEL_SCALES, modelId)) {
    const nativeScale = MODEL_SCALES[modelId];
    return { modelId, nativeScale, scale: nativeScale };
  }
  const normalizedScale = normalizeScale(scale);
  return {
    modelId: DEFAULT_MODEL_BY_SCALE[normalizedScale],
    nativeScale: normalizedScale,
    scale: normalizedScale,
  };
}

async function detectWebGPU() {
  if (typeof navigator === 'undefined' || !navigator.gpu) {
    return false;
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function buildLoadCandidates(scale, forceWasm = false) {
  const candidates = [];
  if (!forceWasm && (await detectWebGPU())) {
    candidates.push({ device: 'webgpu', dtype: 'fp32' });
  }
  if (scale === 4) {
    candidates.push({ device: 'wasm', dtype: 'q8' });
    candidates.push({ device: 'wasm', dtype: 'fp32' });
  } else {
    candidates.push({ device: 'wasm', dtype: 'fp32' });
    candidates.push({ device: 'wasm', dtype: 'q8' });
  }
  return candidates;
}

function createProgressTracker(requestId, device, modelId, scale) {
  const files = new Map();
  let lastReported = -1;

  return (info) => {
    const file = info?.file;
    if (file) {
      const prev = files.get(file) || { loaded: 0, total: 0, progress: 0 };
      if (info.status === 'done') {
        const total = prev.total || info.total || 1;
        files.set(file, { loaded: total, total, progress: 100 });
      } else if (info.status === 'progress') {
        files.set(file, {
          loaded: info.loaded ?? prev.loaded,
          total: info.total ?? prev.total,
          progress: typeof info.progress === 'number' ? info.progress : prev.progress,
        });
      } else if (!files.has(file)) {
        files.set(file, prev);
      }
    }

    let totalBytes = 0;
    let loadedBytes = 0;
    let progressSum = 0;
    for (const entry of files.values()) {
      totalBytes += entry.total;
      loadedBytes += entry.loaded;
      progressSum += entry.progress;
    }

    let percent = 0;
    if (totalBytes > 0) {
      percent = Math.round((loadedBytes / totalBytes) * 100);
    } else if (files.size > 0) {
      percent = Math.round(progressSum / files.size);
    }
    const clamped = Math.max(0, Math.min(99, percent));
    if (clamped !== lastReported || info?.status === 'initiate') {
      lastReported = clamped;
      self.postMessage({
        type: 'progress',
        id: requestId,
        status: 'loading',
        progress: clamped,
        file,
        device,
        modelId,
        scale,
      });
    }
  };
}

async function disposeActiveEntry() {
  const previous = activeEntry;
  activeEntry = null;
  if (previous?.pipe) {
    try {
      await previous.pipe.dispose?.();
    } catch {}
  }
}

async function loadModelEntry(config, requestId, forceWasm = false) {
  await disposeActiveEntry();
  const candidates = await buildLoadCandidates(config.scale, forceWasm);
  let lastError = null;

  for (const candidate of candidates) {
    self.postMessage({
      type: 'progress',
      id: requestId,
      status: 'loading',
      progress: 0,
      device: candidate.device,
      modelId: config.modelId,
      scale: config.scale,
    });
    try {
      const instance = await pipeline('image-to-image', config.modelId, {
        device: candidate.device,
        dtype: candidate.dtype,
        session_options: { logSeverityLevel: 3 },
        progress_callback: createProgressTracker(
          requestId,
          candidate.device,
          config.modelId,
          config.scale,
        ),
      });
      activeEntry = {
        pipe: instance,
        device: candidate.device,
        dtype: candidate.dtype,
        modelId: config.modelId,
        nativeScale: config.nativeScale,
        scale: config.scale,
        passes: 1,
        hasCompletedInference: false,
      };
      return activeEntry;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error(`Failed to load ${config.modelId}`);
}

async function ensureModel(config, requestId, forceWasm = false) {
  if (
    activeEntry &&
    activeEntry.modelId === config.modelId &&
    (!forceWasm || activeEntry.device === 'wasm')
  ) {
    return activeEntry;
  }
  return loadModelEntry(config, requestId, forceWasm);
}

function computeTileStarts(length, tileSize, overlap) {
  if (length <= tileSize) return [0];
  const stride = Math.max(1, tileSize - overlap);
  const starts = [];
  for (let pos = 0; pos < length; pos += stride) {
    const clamped = Math.min(pos, length - tileSize);
    if (starts.length === 0 || starts[starts.length - 1] !== clamped) {
      starts.push(clamped);
    }
    if (clamped + tileSize >= length) break;
  }
  return starts;
}

function extractTileRgb(srcRgb, srcW, tx, ty, tw, th) {
  const tile = new Uint8ClampedArray(tw * th * 3);
  const rowBytes = tw * 3;
  for (let y = 0; y < th; y++) {
    const srcStart = ((ty + y) * srcW + tx) * 3;
    tile.set(srcRgb.subarray(srcStart, srcStart + rowBytes), y * rowBytes);
  }
  return tile;
}

async function inferTile(entry, tileRgb, tw, th) {
  const image = new RawImage(tileRgb, tw, th, 3);
  try {
    const output = await entry.pipe(image);
    entry.hasCompletedInference = true;
    return { output, entry };
  } catch (error) {
    if (entry.device === 'webgpu' && !entry.hasCompletedInference) {
      error.needsWasmFallback = true;
    }
    throw error;
  }
}

function buildRampWeights(size, feather, blendStart, blendEnd) {
  const weights = new Float32Array(size);
  weights.fill(1);
  const f = Math.max(1, Math.min(feather, Math.floor(size / 2)));
  const denom = f + 1;
  if (blendStart) {
    for (let i = 0; i < f; i++) {
      weights[i] = Math.min(weights[i], (i + 1) / denom);
    }
  }
  if (blendEnd) {
    for (let i = 0; i < f; i++) {
      const idx = size - 1 - i;
      weights[idx] = Math.min(weights[idx], (i + 1) / denom);
    }
  }
  return weights;
}

async function runTiledPass(
  srcRgb,
  srcW,
  srcH,
  entry,
  tileSize,
  overlap,
  requestId,
  progressState,
) {
  const modelScale = entry.nativeScale;
  const xs = computeTileStarts(srcW, tileSize, overlap);
  const ys = computeTileStarts(srcH, tileSize, overlap);
  const outW = srcW * modelScale;
  const outH = srcH * modelScale;
  const singleTile = xs.length === 1 && ys.length === 1;

  let currentEntry = entry;

  if (singleTile) {
    if (cancelledIds.has(requestId)) {
      return { aborted: true, entry: currentEntry };
    }
    const inferred = await inferTile(currentEntry, srcRgb, srcW, srcH);
    currentEntry = inferred.entry;
    if (cancelledIds.has(requestId)) {
      return { aborted: true, entry: currentEntry };
    }

    const rawOut = inferred.output;
    const rawData = rawOut.data;
    const rawStride = rawOut.width;
    const rawChannels = rawOut.channels || 3;
    const outRgb = new Uint8ClampedArray(outW * outH * 3);
    const copyW = Math.min(outW, rawOut.width);
    const copyH = Math.min(outH, rawOut.height);

    for (let y = 0; y < copyH; y++) {
      const srcRow = y * rawStride * rawChannels;
      const dstRow = y * outW * 3;
      if (rawChannels === 3) {
        outRgb.set(rawData.subarray(srcRow, srcRow + copyW * 3), dstRow);
      } else {
        for (let x = 0; x < copyW; x++) {
          const s = srcRow + x * rawChannels;
          const d = dstRow + x * 3;
          outRgb[d] = rawData[s];
          outRgb[d + 1] = rawData[s + 1];
          outRgb[d + 2] = rawData[s + 2];
        }
      }
    }

    progressState.completed += 1;
    self.postMessage({
      type: 'progress',
      id: requestId,
      status: 'processing',
      progress: Math.round((progressState.completed / progressState.total) * 100),
      completedTiles: progressState.completed,
      totalTiles: progressState.total,
      device: currentEntry.device,
      modelId: currentEntry.modelId,
      scale: currentEntry.scale,
    });

    return { aborted: false, rgb: outRgb, width: outW, height: outH, entry: currentEntry };
  }

  const accumRgb = new Float32Array(outW * outH * 3);
  const accumW = new Float32Array(outW * outH);
  const feather = overlap * modelScale;

  for (let yi = 0; yi < ys.length; yi++) {
    const ty = ys[yi];
    const th = Math.min(tileSize, srcH - ty);
    const oh = th * modelScale;
    const wy = buildRampWeights(oh, feather, ty > 0, ty + th < srcH);

    for (let xi = 0; xi < xs.length; xi++) {
      if (cancelledIds.has(requestId)) {
        return { aborted: true, entry: currentEntry };
      }

      const tx = xs[xi];
      const tw = Math.min(tileSize, srcW - tx);
      const ow = tw * modelScale;
      const wx = buildRampWeights(ow, feather, tx > 0, tx + tw < srcW);

      const tileRgb = extractTileRgb(srcRgb, srcW, tx, ty, tw, th);
      const inferred = await inferTile(currentEntry, tileRgb, tw, th);
      currentEntry = inferred.entry;

      if (cancelledIds.has(requestId)) {
        return { aborted: true, entry: currentEntry };
      }

      const rawOut = inferred.output;
      const rawData = rawOut.data;
      const rawStride = rawOut.width;
      const rawChannels = rawOut.channels || 3;
      const copyW = Math.min(ow, rawOut.width);
      const copyH = Math.min(oh, rawOut.height);
      const outStartX = tx * modelScale;
      const outStartY = ty * modelScale;

      for (let oy = 0; oy < copyH; oy++) {
        const wRow = wy[oy];
        const rawRowOff = oy * rawStride * rawChannels;
        const dstYOff = (outStartY + oy) * outW + outStartX;

        for (let ox = 0; ox < copyW; ox++) {
          const w = wRow * wx[ox];
          const srcIdx = rawRowOff + ox * rawChannels;
          const pixIdx = dstYOff + ox;
          const rgbIdx = pixIdx * 3;
          accumRgb[rgbIdx] += rawData[srcIdx] * w;
          accumRgb[rgbIdx + 1] += rawData[srcIdx + 1] * w;
          accumRgb[rgbIdx + 2] += rawData[srcIdx + 2] * w;
          accumW[pixIdx] += w;
        }
      }

      progressState.completed += 1;
      self.postMessage({
        type: 'progress',
        id: requestId,
        status: 'processing',
        progress: Math.round((progressState.completed / progressState.total) * 100),
        completedTiles: progressState.completed,
        totalTiles: progressState.total,
        device: currentEntry.device,
        modelId: currentEntry.modelId,
        scale: currentEntry.scale,
      });
    }
  }

  const outRgb = new Uint8ClampedArray(outW * outH * 3);
  const pixelCount = outW * outH;
  for (let i = 0; i < pixelCount; i++) {
    const inv = accumW[i] > 0 ? 1 / accumW[i] : 1;
    const base = i * 3;
    outRgb[base] = Math.round(accumRgb[base] * inv);
    outRgb[base + 1] = Math.round(accumRgb[base + 1] * inv);
    outRgb[base + 2] = Math.round(accumRgb[base + 2] * inv);
  }

  return { aborted: false, rgb: outRgb, width: outW, height: outH, entry: currentEntry };
}

function upscaleAlphaBilinear(srcAlpha, srcW, srcH, outW, outH) {
  const dst = new Uint8ClampedArray(outW * outH);
  const scaleX = srcW / outW;
  const scaleY = srcH / outH;
  const maxX = srcW - 1;
  const maxY = srcH - 1;

  for (let y = 0; y < outH; y++) {
    const fy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(maxY, Math.floor(fy)));
    const y1 = Math.min(maxY, y0 + 1);
    const dy = Math.max(0, fy - y0);
    const row0 = y0 * srcW;
    const row1 = y1 * srcW;
    const dstRow = y * outW;

    for (let x = 0; x < outW; x++) {
      const fx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(maxX, Math.floor(fx)));
      const x1 = Math.min(maxX, x0 + 1);
      const dx = Math.max(0, fx - x0);

      const top = srcAlpha[row0 + x0] * (1 - dx) + srcAlpha[row0 + x1] * dx;
      const bot = srcAlpha[row1 + x0] * (1 - dx) + srcAlpha[row1 + x1] * dx;
      dst[dstRow + x] = Math.round(top * (1 - dy) + bot * dy);
    }
  }
  return dst;
}

function splitRgba(rgba, width, height) {
  const count = width * height;
  const rgb = new Uint8ClampedArray(count * 3);
  let hasAlpha = false;

  for (let i = 0; i < count; i++) {
    const s = i * 4;
    const d = i * 3;
    rgb[d] = rgba[s];
    rgb[d + 1] = rgba[s + 1];
    rgb[d + 2] = rgba[s + 2];
    if (rgba[s + 3] !== 255) {
      hasAlpha = true;
    }
  }

  let alpha = null;
  if (hasAlpha) {
    alpha = new Uint8ClampedArray(count);
    for (let i = 0; i < count; i++) {
      alpha[i] = rgba[i * 4 + 3];
    }
  }

  return { rgb, alpha };
}

function composeRgba(rgb, alpha, width, height) {
  const count = width * height;
  const rgba = new Uint8ClampedArray(count * 4);
  if (alpha) {
    for (let i = 0; i < count; i++) {
      const s = i * 3;
      const d = i * 4;
      rgba[d] = rgb[s];
      rgba[d + 1] = rgb[s + 1];
      rgba[d + 2] = rgb[s + 2];
      rgba[d + 3] = alpha[i];
    }
  } else {
    for (let i = 0; i < count; i++) {
      const s = i * 3;
      const d = i * 4;
      rgba[d] = rgb[s];
      rgba[d + 1] = rgb[s + 1];
      rgba[d + 2] = rgb[s + 2];
      rgba[d + 3] = 255;
    }
  }
  return rgba;
}

async function handleLoad(message) {
  const config = resolveModelConfig(message.modelId, message.scale);
  const forceWasm = Boolean(message.forceWasm);

  if (
    activeEntry &&
    activeEntry.modelId === config.modelId &&
    (!forceWasm || activeEntry.device === 'wasm')
  ) {
    self.postMessage({
      type: 'progress',
      id: message.id,
      status: 'ready',
      progress: 100,
      device: activeEntry.device,
      modelId: activeEntry.modelId,
      scale: activeEntry.scale,
    });
    self.postMessage({
      type: 'loaded',
      id: message.id,
      device: activeEntry.device,
      dtype: activeEntry.dtype,
      modelId: activeEntry.modelId,
      scale: activeEntry.scale,
    });
    return;
  }

  try {
    const entry = await ensureModel(config, message.id, forceWasm);
    self.postMessage({
      type: 'progress',
      id: message.id,
      status: 'ready',
      progress: 100,
      device: entry.device,
      modelId: entry.modelId,
      scale: entry.scale,
    });
    self.postMessage({
      type: 'loaded',
      id: message.id,
      device: entry.device,
      dtype: entry.dtype,
      modelId: entry.modelId,
      scale: entry.scale,
    });
  } catch (error) {
    self.postMessage({
      type: 'progress',
      id: message.id,
      status: 'error',
      progress: 0,
      device: null,
      modelId: config.modelId,
      scale: config.scale,
    });
    self.postMessage({
      type: 'error',
      id: message.id,
      message: error?.message || 'Failed to load upscale model',
      modelId: config.modelId,
      scale: config.scale,
    });
  }
}

async function handleUpscale(message) {
  const { id, buffer, width, height } = message;
  const config = resolveModelConfig(message.modelId, message.scale);
  const forceWasm = Boolean(message.forceWasm);
  const tileSize = Math.max(64, Math.min(512, Math.round(Number(message.tileSize) || 128)));
  const overlap = Math.min(DEFAULT_OVERLAP, Math.floor(tileSize / 4));

  if (cancelledIds.has(id)) {
    cancelledIds.delete(id);
    self.postMessage({ type: 'aborted', id });
    return;
  }

  try {
    let entry = await ensureModel(config, id, forceWasm);
    if (cancelledIds.has(id)) {
      cancelledIds.delete(id);
      self.postMessage({ type: 'aborted', id });
      return;
    }

    const start = performance.now();
    const rgbaInput = new Uint8ClampedArray(buffer);
    const { rgb: inputRgb, alpha: inputAlpha } = splitRgba(rgbaInput, width, height);

    let totalTiles = 0;
    let curW = width;
    let curH = height;
    for (let pass = 0; pass < entry.passes; pass++) {
      const xs = computeTileStarts(curW, tileSize, overlap);
      const ys = computeTileStarts(curH, tileSize, overlap);
      totalTiles += xs.length * ys.length;
      curW *= entry.nativeScale;
      curH *= entry.nativeScale;
    }

    const progressState = { completed: 0, total: Math.max(1, totalTiles) };
    self.postMessage({
      type: 'progress',
      id,
      status: 'processing',
      progress: 0,
      completedTiles: 0,
      totalTiles: progressState.total,
      device: entry.device,
      modelId: entry.modelId,
      scale: entry.scale,
    });

    let currentRgb = inputRgb;
    let currentW = width;
    let currentH = height;

    for (let pass = 0; pass < entry.passes; pass++) {
      const passResult = await runTiledPass(
        currentRgb,
        currentW,
        currentH,
        entry,
        tileSize,
        overlap,
        id,
        progressState,
      );
      entry = passResult.entry;
      if (passResult.aborted) {
        cancelledIds.delete(id);
        self.postMessage({ type: 'aborted', id });
        return;
      }
      currentRgb = passResult.rgb;
      currentW = passResult.width;
      currentH = passResult.height;
    }

    const outAlpha = inputAlpha
      ? upscaleAlphaBilinear(inputAlpha, width, height, currentW, currentH)
      : null;
    const outRgba = composeRgba(currentRgb, outAlpha, currentW, currentH);
    const durationMs = Math.round(performance.now() - start);

    cancelledIds.delete(id);
    self.postMessage(
      {
        type: 'result',
        id,
        buffer: outRgba.buffer,
        width: currentW,
        height: currentH,
        durationMs,
        device: entry.device,
        modelId: entry.modelId,
        scale: entry.scale,
      },
      [outRgba.buffer],
    );
  } catch (error) {
    cancelledIds.delete(id);
    self.postMessage({
      type: 'error',
      id,
      message: error?.message || 'Image upscaling failed',
      needsWasmFallback: Boolean(error?.needsWasmFallback),
      modelId: config.modelId,
      scale: config.scale,
    });
  }
}

self.addEventListener('message', (event) => {
  const message = event.data;
  if (!message || !message.type) return;

  if (message.type === 'cancel') {
    cancelledIds.add(message.id);
    return;
  }

  if (message.type === 'load') {
    jobQueue = jobQueue.then(() => handleLoad(message));
    return;
  }

  if (message.type === 'upscale') {
    jobQueue = jobQueue.then(() => handleUpscale(message));
  }
});
