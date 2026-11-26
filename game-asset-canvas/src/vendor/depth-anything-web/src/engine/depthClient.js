export const DEPTH_MODELS = [
  { id: 'onnx-community/depth-anything-v2-small', label: 'Depth Anything V2 Small' },
  { id: 'onnx-community/depth-anything-v2-base', label: 'Depth Anything V2 Base' },
  { id: 'onnx-community/depth-anything-v2-large', label: 'Depth Anything V2 Large' },
  { id: 'Xenova/depth-anything-small-hf', label: 'Depth Anything V1 Small' },
];

export const DEFAULT_DEPTH_MODEL = DEPTH_MODELS[0].id;

const HEAT_COLORMAP_STOPS = [
  { pos: 0.0, rgb: [48, 18, 59] },
  { pos: 0.14, rgb: [63, 74, 181] },
  { pos: 0.28, rgb: [33, 145, 212] },
  { pos: 0.42, rgb: [34, 197, 152] },
  { pos: 0.56, rgb: [132, 224, 72] },
  { pos: 0.70, rgb: [253, 224, 37] },
  { pos: 0.85, rgb: [249, 128, 18] },
  { pos: 1.0, rgb: [220, 38, 38] },
];

const HEAT_LUT = (() => {
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let left = HEAT_COLORMAP_STOPS[0];
    let right = HEAT_COLORMAP_STOPS[HEAT_COLORMAP_STOPS.length - 1];
    for (let s = 0; s < HEAT_COLORMAP_STOPS.length - 1; s++) {
      if (t >= HEAT_COLORMAP_STOPS[s].pos && t <= HEAT_COLORMAP_STOPS[s + 1].pos) {
        left = HEAT_COLORMAP_STOPS[s];
        right = HEAT_COLORMAP_STOPS[s + 1];
        break;
      }
    }
    const span = right.pos - left.pos || 1;
    const local = (t - left.pos) / span;
    const offset = i * 3;
    lut[offset] = Math.round(left.rgb[0] + (right.rgb[0] - left.rgb[0]) * local);
    lut[offset + 1] = Math.round(left.rgb[1] + (right.rgb[1] - left.rgb[1]) * local);
    lut[offset + 2] = Math.round(left.rgb[2] + (right.rgb[2] - left.rgb[2]) * local);
  }
  return lut;
})();

const blurScratch = {
  bufA: null,
  bufB: null,
  colSums: null,
};

function resolveDepthModelId(modelId, fallbackModelId) {
  if (typeof modelId === 'string') {
    const match = DEPTH_MODELS.find((m) => m.id === modelId);
    if (match) return match.id;
  }
  return fallbackModelId || DEFAULT_DEPTH_MODEL;
}

function clamp(value, min, max) {
  return value < min ? min : (value > max ? max : value);
}

function boxBlurHorizontal(src, dst, width, height, radius) {
  const win = radius * 2 + 1;
  const maxX = width - 1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    let sum = src[rowOff] * (radius + 1);
    for (let k = 1; k <= radius; k++) {
      sum += src[rowOff + (k > maxX ? maxX : k)];
    }
    for (let x = 0; x < width; x++) {
      dst[rowOff + x] = ((sum + radius) / win) | 0;
      const outX = x - radius;
      const inX = x + radius + 1;
      sum += src[rowOff + (inX > maxX ? maxX : inX)] - src[rowOff + (outX < 0 ? 0 : outX)];
    }
  }
}

function boxBlurVertical(src, dst, width, height, radius, colSums) {
  const win = radius * 2 + 1;
  const maxY = height - 1;

  for (let x = 0; x < width; x++) {
    colSums[x] = src[x] * (radius + 1);
  }
  for (let k = 1; k <= radius; k++) {
    const rowOff = (k > maxY ? maxY : k) * width;
    for (let x = 0; x < width; x++) {
      colSums[x] += src[rowOff + x];
    }
  }

  for (let y = 0; y < height; y++) {
    const dstOff = y * width;
    const outY = y - radius;
    const inY = y + radius + 1;
    const outOff = (outY < 0 ? 0 : outY) * width;
    const inOff = (inY > maxY ? maxY : inY) * width;

    for (let x = 0; x < width; x++) {
      dst[dstOff + x] = ((colSums[x] + radius) / win) | 0;
      colSums[x] += src[inOff + x] - src[outOff + x];
    }
  }
}

function boxBlurDepth(data, width, height, radius, iterations) {
  const count = width * height;
  if (!blurScratch.bufA || blurScratch.bufA.length < count) {
    blurScratch.bufA = new Uint8Array(count);
    blurScratch.bufB = new Uint8Array(count);
  }
  if (!blurScratch.colSums || blurScratch.colSums.length < width) {
    blurScratch.colSums = new Int32Array(width);
  }

  const bufA = blurScratch.bufA;
  const bufB = blurScratch.bufB;
  const colSums = blurScratch.colSums;

  let current = data;
  for (let iter = 0; iter < iterations; iter++) {
    boxBlurHorizontal(current, bufA, width, height, radius);
    boxBlurVertical(bufA, bufB, width, height, radius, colSums);
    current = bufB;
  }

  return bufB;
}

function buildValueLut({ invert, minClip, maxClip, contrast, gamma }) {
  const lut = new Uint8Array(256);
  const lo = clamp(Number.isFinite(minClip) ? minClip : 0, 0, 99) / 100;
  const hi = Math.max(lo + 0.01, clamp(Number.isFinite(maxClip) ? maxClip : 100, 1, 100) / 100);
  const span = hi - lo;
  const invGamma = 1 / Math.max(0.1, Number.isFinite(gamma) ? gamma : 1);
  const safeContrast = Number.isFinite(contrast) ? contrast : 1;

  for (let i = 0; i < 256; i++) {
    const raw = i / 255;
    let v = invert ? 1 - raw : raw;
    v = clamp((v - lo) / span, 0, 1);
    v = Math.pow(v, invGamma);
    v = clamp((v - 0.5) * safeContrast + 0.5, 0, 1);
    lut[i] = Math.round(v * 255);
  }

  return lut;
}

function getSourceDimensions(source) {
  if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
    return { width: source.videoWidth, height: source.videoHeight };
  }
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return {
      width: source.naturalWidth || source.width,
      height: source.naturalHeight || source.height,
    };
  }
  return { width: source.width, height: source.height };
}

async function extractPixels(source, maxSize, scratch) {
  let drawable = source;
  let bitmap = null;

  if (typeof Blob !== 'undefined' && source instanceof Blob) {
    bitmap = await createImageBitmap(source);
    drawable = bitmap;
  }

  try {
    const { width: srcWidth, height: srcHeight } = getSourceDimensions(drawable);
    if (!srcWidth || !srcHeight) {
      throw new Error('Invalid image or video dimensions');
    }

    const longest = Math.max(srcWidth, srcHeight);
    const scale = maxSize > 0 && longest > maxSize ? maxSize / longest : 1;
    const width = Math.max(1, Math.round(srcWidth * scale));
    const height = Math.max(1, Math.round(srcHeight * scale));

    if (!scratch.canvas) {
      scratch.canvas = typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : document.createElement('canvas');
      scratch.ctx = scratch.canvas.getContext('2d', { willReadFrequently: true });
    }
    if (scratch.canvas.width !== width) scratch.canvas.width = width;
    if (scratch.canvas.height !== height) scratch.canvas.height = height;

    scratch.ctx.drawImage(drawable, 0, 0, width, height);
    const imageData = scratch.ctx.getImageData(0, 0, width, height);

    return {
      buffer: imageData.data.buffer,
      width,
      height,
    };
  } finally {
    bitmap?.close?.();
  }
}

export function createDepthClient() {
  let worker = null;
  let nextId = 1;
  let disposed = false;
  let forceWasm = false;
  let currentModelId = DEFAULT_DEPTH_MODEL;
  let loadedInfo = null;
  let inflightLoad = null;
  let lastProgressListener = null;
  const pending = new Map();
  const scratch = { canvas: null, ctx: null };

  function rejectAll(error) {
    for (const entry of pending.values()) {
      entry.reject(error);
    }
    pending.clear();
    inflightLoad = null;
  }

  function resetWorkerForWasm() {
    forceWasm = true;
    loadedInfo = null;
    inflightLoad = null;
    if (worker) {
      worker.terminate();
      worker = null;
    }
    if (pending.size > 0) {
      rejectAll(new Error('Depth worker reset for WASM fallback'));
    }
  }

  function ensureWorker() {
    if (disposed) {
      throw new Error('Depth client has been disposed');
    }
    if (worker) return worker;

    worker = new Worker(new URL('./depthWorker.js', import.meta.url), { type: 'module' });

    worker.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg || !msg.type) return;

      const entry = pending.get(msg.id);
      if (!entry) return;

      if (msg.type === 'progress') {
        const payload = {
          status: msg.status,
          progress: msg.progress,
          file: msg.file,
          device: msg.device ?? null,
          modelId: msg.modelId ?? entry.modelId,
        };
        entry.onProgress?.(payload);
        return;
      }

      pending.delete(msg.id);

      if (msg.type === 'error') {
        const err = new Error(msg.message || 'Worker error');
        if (msg.needsWasmFallback) {
          err.needsWasmFallback = true;
        }
        entry.reject(err);
      } else if (msg.type === 'loaded') {
        const info = {
          device: msg.device,
          dtype: msg.dtype,
          modelId: msg.modelId ?? entry.modelId,
        };
        loadedInfo = info;
        entry.resolve(info);
      } else if (msg.type === 'result') {
        const resolvedModelId = msg.modelId ?? entry.modelId;
        if (msg.device) {
          loadedInfo = {
            ...(loadedInfo || {}),
            device: msg.device,
            modelId: resolvedModelId,
          };
        }
        entry.resolve({
          data: new Uint8ClampedArray(msg.buffer),
          width: msg.width,
          height: msg.height,
          durationMs: msg.durationMs,
          device: msg.device ?? loadedInfo?.device ?? null,
          modelId: resolvedModelId,
        });
      }
    });

    worker.addEventListener('error', (event) => {
      const error = new Error(event.message || 'Depth worker crashed');
      loadedInfo = null;
      for (const entry of pending.values()) {
        entry.onProgress?.({
          status: 'error',
          progress: 0,
          device: null,
          modelId: entry.modelId,
        });
      }
      rejectAll(error);
    });

    worker.addEventListener('messageerror', () => {
      rejectAll(new Error('Depth worker message deserialization failed'));
    });

    return worker;
  }

  function load(optionsOrCallback, maybeOnProgress) {
    let opts = {};
    let callback = maybeOnProgress;
    if (typeof optionsOrCallback === 'function') {
      callback = optionsOrCallback;
    } else if (optionsOrCallback && typeof optionsOrCallback === 'object') {
      opts = optionsOrCallback;
    }

    const targetModelId = resolveDepthModelId(opts.modelId, currentModelId);
    currentModelId = targetModelId;

    if (typeof callback === 'function') {
      lastProgressListener = callback;
    }

    if (loadedInfo && loadedInfo.modelId === targetModelId && !inflightLoad) {
      callback?.({
        status: 'ready',
        progress: 100,
        device: loadedInfo.device,
        modelId: loadedInfo.modelId,
      });
      return Promise.resolve(loadedInfo);
    }

    if (inflightLoad && inflightLoad.modelId === targetModelId) {
      if (typeof callback === 'function') {
        inflightLoad.listeners.add(callback);
      }
      return inflightLoad.promise;
    }

    const activeWorker = ensureWorker();
    const id = nextId++;
    const listeners = new Set();
    if (typeof callback === 'function') {
      listeners.add(callback);
    }

    if (loadedInfo && loadedInfo.modelId !== targetModelId) {
      loadedInfo = null;
    }

    let loadRecord = null;
    const promise = new Promise((resolve, reject) => {
      pending.set(id, {
        modelId: targetModelId,
        resolve: (info) => {
          if (inflightLoad === loadRecord) {
            inflightLoad = null;
          }
          resolve(info);
        },
        reject: (error) => {
          if (inflightLoad === loadRecord) {
            inflightLoad = null;
          }
          reject(error);
        },
        onProgress: (payload) => {
          for (const listener of listeners) {
            listener(payload);
          }
        },
      });
      activeWorker.postMessage({
        type: 'load',
        id,
        modelId: targetModelId,
        forceWasm,
      });
    });

    loadRecord = { modelId: targetModelId, promise, listeners };
    inflightLoad = loadRecord;
    return promise;
  }

  async function runEstimateOnce(source, maxSize, targetModelId, onProgress) {
    if (!loadedInfo || loadedInfo.modelId !== targetModelId || inflightLoad) {
      await load({ modelId: targetModelId }, onProgress);
    }
    const activeWorker = ensureWorker();
    const { buffer, width, height } = await extractPixels(source, maxSize, scratch);
    const id = nextId++;

    return new Promise((resolve, reject) => {
      pending.set(id, {
        modelId: targetModelId,
        resolve,
        reject,
        onProgress: typeof onProgress === 'function' ? onProgress : undefined,
      });
      activeWorker.postMessage(
        {
          type: 'estimate',
          id,
          buffer,
          width,
          height,
          channels: 4,
          modelId: targetModelId,
          forceWasm,
        },
        [buffer],
      );
    });
  }

  async function estimate(source, options = {}) {
    const { maxSize = 1024, modelId, onProgress } = options;
    const targetModelId = resolveDepthModelId(modelId, currentModelId);
    currentModelId = targetModelId;

    try {
      return await runEstimateOnce(source, maxSize, targetModelId, onProgress);
    } catch (error) {
      if (error?.needsWasmFallback && !forceWasm && !disposed) {
        resetWorkerForWasm();
        return runEstimateOnce(source, maxSize, targetModelId, onProgress || lastProgressListener);
      }
      throw error;
    }
  }

  function getModelId() {
    return currentModelId;
  }

  function dispose() {
    disposed = true;
    loadedInfo = null;
    inflightLoad = null;
    lastProgressListener = null;
    if (worker) {
      worker.terminate();
      worker = null;
    }
    rejectAll(new Error('Depth client disposed'));
  }

  return { load, estimate, getModelId, dispose };
}

export function renderDepthMap(result, canvas, options = {}) {
  const {
    invert = false,
    colormap = 'gray',
    minClip = 0,
    maxClip = 100,
    contrast = 1,
    gamma = 1,
    blur = 0,
  } = options;
  const { data, width, height } = result;

  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(width, height);
  const rgba = imageData.data;
  const count = width * height;
  const radius = Math.max(0, Math.min(10, Math.round(Number(blur) || 0)));
  const source = radius > 0 && count > 1 ? boxBlurDepth(data, width, height, radius, 2) : data;
  const valueLut = buildValueLut({ invert, minClip, maxClip, contrast, gamma });

  if (colormap === 'heat') {
    for (let i = 0; i < count; i++) {
      const mapped = valueLut[source[i]];
      const lutOffset = mapped * 3;
      const outOffset = i * 4;
      rgba[outOffset] = HEAT_LUT[lutOffset];
      rgba[outOffset + 1] = HEAT_LUT[lutOffset + 1];
      rgba[outOffset + 2] = HEAT_LUT[lutOffset + 2];
      rgba[outOffset + 3] = 255;
    }
  } else {
    for (let i = 0; i < count; i++) {
      const mapped = valueLut[source[i]];
      const outOffset = i * 4;
      rgba[outOffset] = mapped;
      rgba[outOffset + 1] = mapped;
      rgba[outOffset + 2] = mapped;
      rgba[outOffset + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

export function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Failed to export PNG'));
      }
    }, 'image/png');
  });
}
