export const UPSCALE_MODELS = [
  { id: 'Xenova/swin2SR-lightweight-x2-64', label: 'Swin2SR 轻量 2×', scale: 2 },
  { id: 'Xenova/swin2SR-classical-sr-x2-64', label: 'Swin2SR 标准 2×', scale: 2 },
  { id: 'Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr', label: 'Swin2SR 实景 4×', scale: 4 },
  { id: 'Xenova/swin2SR-classical-sr-x4-64', label: 'Swin2SR 标准 4×', scale: 4 },
  { id: 'Xenova/swin2SR-compressed-sr-x4-48', label: 'Swin2SR 去压缩 4×', scale: 4 },
];

export const DEFAULT_UPSCALE_MODELS = {
  2: 'Xenova/swin2SR-lightweight-x2-64',
  4: 'Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr',
};

function createAbortError() {
  const error = new Error('Upscale aborted');
  error.name = 'AbortError';
  return error;
}

function normalizeScale(scale) {
  return scale === 4 ? 4 : 2;
}

function resolveUpscaleTarget(options = {}) {
  if (typeof options?.modelId === 'string') {
    const matched = UPSCALE_MODELS.find((m) => m.id === options.modelId);
    if (matched) {
      return { modelId: matched.id, scale: matched.scale };
    }
  }
  const scale = normalizeScale(options?.scale);
  return {
    modelId: DEFAULT_UPSCALE_MODELS[scale],
    scale,
  };
}

function getSourceDimensions(source) {
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return {
      width: source.naturalWidth || source.width,
      height: source.naturalHeight || source.height,
    };
  }
  return { width: source.width, height: source.height };
}

async function extractSourcePixels(source, scratch) {
  let drawable = source;
  let bitmap = null;

  if (typeof Blob !== 'undefined' && source instanceof Blob) {
    bitmap = await createImageBitmap(source);
    drawable = bitmap;
  }

  try {
    const { width, height } = getSourceDimensions(drawable);
    if (!width || !height) {
      throw new Error('Invalid image dimensions');
    }

    if (!scratch.canvas) {
      scratch.canvas = typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : document.createElement('canvas');
      scratch.ctx = scratch.canvas.getContext('2d', { willReadFrequently: true });
    }
    if (scratch.canvas.width !== width) scratch.canvas.width = width;
    if (scratch.canvas.height !== height) scratch.canvas.height = height;

    scratch.ctx.clearRect(0, 0, width, height);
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

export function createUpscaleClient() {
  let worker = null;
  let nextId = 1;
  let disposed = false;
  let forceWasm = false;
  let loadedInfo = null;
  let inflightLoad = null;
  const pending = new Map();
  const scratch = { canvas: null, ctx: null };

  function rejectAll(error) {
    for (const entry of pending.values()) {
      entry.cleanup?.();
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
      rejectAll(new Error('Upscale worker reset for WASM fallback'));
    }
  }

  function ensureWorker() {
    if (disposed) {
      throw new Error('Upscale client has been disposed');
    }
    if (worker) return worker;

    worker = new Worker(new URL('./upscaleWorker.js', import.meta.url), { type: 'module' });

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
          completedTiles: msg.completedTiles,
          totalTiles: msg.totalTiles,
          device: msg.device ?? null,
          modelId: msg.modelId ?? entry.modelId,
          scale: msg.scale ?? entry.scale,
        };
        entry.onProgress?.(payload);
        return;
      }

      pending.delete(msg.id);
      entry.cleanup?.();

      if (msg.type === 'error') {
        const err = new Error(msg.message || 'Upscale worker error');
        if (msg.needsWasmFallback) {
          err.needsWasmFallback = true;
        }
        entry.reject(err);
      } else if (msg.type === 'aborted') {
        entry.reject(createAbortError());
      } else if (msg.type === 'loaded') {
        const info = {
          device: msg.device,
          dtype: msg.dtype,
          modelId: msg.modelId ?? entry.modelId,
          scale: msg.scale ?? entry.scale,
        };
        loadedInfo = info;
        entry.resolve(info);
      } else if (msg.type === 'result') {
        const resolvedModelId = msg.modelId ?? entry.modelId;
        const resolvedScale = msg.scale ?? entry.scale;
        if (msg.device) {
          loadedInfo = {
            ...(loadedInfo || {}),
            device: msg.device,
            modelId: resolvedModelId,
            scale: resolvedScale,
          };
        }
        entry.resolve({
          data: new Uint8ClampedArray(msg.buffer),
          width: msg.width,
          height: msg.height,
          durationMs: msg.durationMs,
          device: msg.device,
          modelId: resolvedModelId,
          scale: resolvedScale,
        });
      }
    });

    worker.addEventListener('error', (event) => {
      const error = new Error(event.message || 'Upscale worker crashed');
      loadedInfo = null;
      rejectAll(error);
    });

    worker.addEventListener('messageerror', () => {
      rejectAll(new Error('Upscale worker message deserialization failed'));
    });

    return worker;
  }

  function load(options = {}, onProgress) {
    let opts = options;
    let callback = onProgress;
    if (typeof options === 'function') {
      callback = options;
      opts = {};
    }

    const { modelId, scale } = resolveUpscaleTarget(opts);

    if (loadedInfo && loadedInfo.modelId === modelId && !inflightLoad) {
      callback?.({
        status: 'ready',
        progress: 100,
        device: loadedInfo.device,
        modelId: loadedInfo.modelId,
        scale: loadedInfo.scale,
      });
      return Promise.resolve(loadedInfo);
    }

    if (inflightLoad && inflightLoad.modelId === modelId) {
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

    if (loadedInfo && loadedInfo.modelId !== modelId) {
      loadedInfo = null;
    }

    let loadRecord = null;
    const promise = new Promise((resolve, reject) => {
      pending.set(id, {
        modelId,
        scale,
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
        modelId,
        scale,
        forceWasm,
      });
    });

    loadRecord = { modelId, scale, promise, listeners };
    inflightLoad = loadRecord;
    return promise;
  }

  async function runUpscaleOnce(source, target, tileSize, signal, onProgress) {
    let abortedDuringLoad = false;
    const loadProgress = typeof onProgress === 'function'
      ? (payload) => {
          if (!abortedDuringLoad) {
            onProgress(payload);
          }
        }
      : undefined;

    const loadTask = load({ modelId: target.modelId, scale: target.scale }, loadProgress);
    if (signal) {
      await new Promise((resolve, reject) => {
        const onAbort = () => {
          abortedDuringLoad = true;
          reject(createAbortError());
        };
        signal.addEventListener('abort', onAbort, { once: true });
        loadTask.then(
          (value) => {
            signal.removeEventListener('abort', onAbort);
            resolve(value);
          },
          (error) => {
            signal.removeEventListener('abort', onAbort);
            reject(error);
          },
        );
      });
    } else {
      await loadTask;
    }

    if (signal?.aborted) {
      throw createAbortError();
    }

    const activeWorker = ensureWorker();
    const { buffer, width, height } = await extractSourcePixels(source, scratch);

    if (signal?.aborted) {
      throw createAbortError();
    }

    const id = nextId++;

    return new Promise((resolve, reject) => {
      const onAbort = () => {
        if (!pending.has(id)) return;
        pending.delete(id);
        activeWorker.postMessage({ type: 'cancel', id });
        reject(createAbortError());
      };

      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort);
      };

      signal?.addEventListener('abort', onAbort, { once: true });

      pending.set(id, {
        modelId: target.modelId,
        scale: target.scale,
        resolve,
        reject,
        cleanup,
        onProgress: typeof onProgress === 'function' ? onProgress : undefined,
      });

      activeWorker.postMessage(
        {
          type: 'upscale',
          id,
          buffer,
          width,
          height,
          modelId: target.modelId,
          scale: target.scale,
          tileSize,
          forceWasm,
        },
        [buffer],
      );
    });
  }

  async function upscale(source, options = {}) {
    const {
      modelId: rawModelId,
      scale: rawScale = 2,
      tileSize = 128,
      signal,
      onProgress,
    } = options;
    const target = resolveUpscaleTarget({ modelId: rawModelId, scale: rawScale });

    if (signal?.aborted) {
      throw createAbortError();
    }

    try {
      return await runUpscaleOnce(source, target, tileSize, signal, onProgress);
    } catch (error) {
      if (error?.needsWasmFallback && !forceWasm && !disposed && !signal?.aborted) {
        resetWorkerForWasm();
        return runUpscaleOnce(source, target, tileSize, signal, onProgress);
      }
      throw error;
    }
  }

  function dispose() {
    disposed = true;
    loadedInfo = null;
    inflightLoad = null;
    if (worker) {
      worker.terminate();
      worker = null;
    }
    rejectAll(new Error('Upscale client disposed'));
  }

  return { load, upscale, dispose };
}

export function renderUpscaleResult(result, canvas, options = {}) {
  const { sharpen = 0 } = options;
  const { data, width, height } = result;

  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(width, height);
  const rgba = imageData.data;

  const strength = Math.max(0, Math.min(1, Number.isFinite(sharpen) ? sharpen : 0));

  if (strength <= 0 || width < 2 || height < 2) {
    rgba.set(data);
    ctx.putImageData(imageData, 0, 0);
    return;
  }

  const amount = strength * 1.6;
  const maxX = width - 1;
  const maxY = height - 1;

  for (let y = 0; y < height; y++) {
    const upY = y > 0 ? y - 1 : 0;
    const dnY = y < maxY ? y + 1 : maxY;
    const rowOff = y * width;
    const upOff = upY * width;
    const dnOff = dnY * width;

    for (let x = 0; x < width; x++) {
      const lX = x > 0 ? x - 1 : 0;
      const rX = x < maxX ? x + 1 : maxX;

      const cIdx = (rowOff + x) * 4;
      const lIdx = (rowOff + lX) * 4;
      const rIdx = (rowOff + rX) * 4;
      const uIdx = (upOff + x) * 4;
      const dIdx = (dnOff + x) * 4;

      for (let ch = 0; ch < 3; ch++) {
        const center = data[cIdx + ch];
        const avg = (data[lIdx + ch] + data[rIdx + ch] + data[uIdx + ch] + data[dIdx + ch]) * 0.25;
        const val = Math.round(center + amount * (center - avg));
        rgba[cIdx + ch] = val < 0 ? 0 : (val > 255 ? 255 : val);
      }
      rgba[cIdx + 3] = data[cIdx + 3];
    }
  }

  ctx.putImageData(imageData, 0, 0);
}
