const FORMAT_META = {
  webp: { mimeType: 'image/webp', ext: 'webp' },
  jpeg: { mimeType: 'image/jpeg', ext: 'jpg' },
  png: { mimeType: 'image/png', ext: 'png' },
  avif: { mimeType: 'image/avif', ext: 'avif' },
};

let supportedFormatsPromise = null;

function clamp(value, min, max) {
  return value < min ? min : (value > max ? max : value);
}

function createAbortError() {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Compression aborted', 'AbortError');
  }
  const error = new Error('Compression aborted');
  error.name = 'AbortError';
  return error;
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

async function isGenuineAvifBlob(blob) {
  if (!blob || blob.type !== 'image/avif' || blob.size < 12) {
    return false;
  }
  try {
    const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    return header[4] === 0x66 && header[5] === 0x74 && header[6] === 0x79 && header[7] === 0x70;
  } catch {
    return false;
  }
}

async function probeAvifSupport() {
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const canvas = new OffscreenCanvas(4, 4);
      const ctx = canvas.getContext('2d');
      if (ctx && typeof canvas.convertToBlob === 'function') {
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(0, 0, 4, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, 2, 2);
        const blob = await canvas.convertToBlob({ type: 'image/avif', quality: 0.7 });
        if (await isGenuineAvifBlob(blob)) {
          return true;
        }
      }
    } catch {}
  }

  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 4;
      canvas.height = 4;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(0, 0, 4, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, 2, 2);
        const blob = await new Promise((resolve) => {
          canvas.toBlob((result) => resolve(result), 'image/avif', 0.7);
        });
        if (await isGenuineAvifBlob(blob)) {
          return true;
        }
      }
    } catch {}
  }

  return false;
}

export async function getSupportedFormats() {
  if (!supportedFormatsPromise) {
    supportedFormatsPromise = (async () => {
      const formats = ['webp', 'jpeg', 'png'];
      if (await probeAvifSupport()) {
        formats.push('avif');
      }
      return formats;
    })();
  }
  const resolved = await supportedFormatsPromise;
  return [...resolved];
}

function normalizeFormat(format) {
  const key = String(format || 'webp').toLowerCase();
  if (key === 'jpg') return 'jpeg';
  if (FORMAT_META[key]) return key;
  return 'webp';
}

function getSourceDimensions(source) {
  if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    return {
      width: source.naturalWidth || source.width,
      height: source.naturalHeight || source.height,
    };
  }
  return {
    width: source?.width || 0,
    height: source?.height || 0,
  };
}

function computeTargetDimensions(srcWidth, srcHeight, scale, maxDimension) {
  const scaleFactor = clamp(Number.isFinite(scale) ? scale : 100, 10, 100) / 100;
  let targetW = srcWidth * scaleFactor;
  let targetH = srcHeight * scaleFactor;

  if (maxDimension > 0) {
    const longest = Math.max(targetW, targetH);
    if (longest > maxDimension) {
      const capFactor = maxDimension / longest;
      targetW *= capFactor;
      targetH *= capFactor;
    }
  }

  return {
    width: Math.max(1, Math.round(targetW)),
    height: Math.max(1, Math.round(targetH)),
  };
}

async function extractResizedPixels(source, { format, scale, maxDimension, signal }, scratch) {
  throwIfAborted(signal);

  let drawable = source;
  let bitmap = null;

  if (typeof Blob !== 'undefined' && source instanceof Blob) {
    bitmap = await createImageBitmap(source);
    drawable = bitmap;
  }

  try {
    throwIfAborted(signal);
    const { width: srcWidth, height: srcHeight } = getSourceDimensions(drawable);
    if (!srcWidth || !srcHeight) {
      throw new Error('Invalid image dimensions');
    }

    const { width, height } = computeTargetDimensions(srcWidth, srcHeight, scale, maxDimension);

    if (!scratch.canvas) {
      scratch.canvas = typeof document !== 'undefined'
        ? document.createElement('canvas')
        : new OffscreenCanvas(width, height);
      scratch.ctx = scratch.canvas.getContext('2d', { willReadFrequently: true });
    }
    if (scratch.canvas.width !== width) scratch.canvas.width = width;
    if (scratch.canvas.height !== height) scratch.canvas.height = height;

    const ctx = scratch.ctx;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (format === 'jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.clearRect(0, 0, width, height);
    }

    ctx.drawImage(drawable, 0, 0, width, height);
    throwIfAborted(signal);

    const imageData = ctx.getImageData(0, 0, width, height);
    return {
      buffer: imageData.data.buffer,
      width,
      height,
    };
  } finally {
    bitmap?.close?.();
  }
}

async function encodeWithMainCanvas(rgbaBuffer, width, height, format, quality, scratch) {
  const meta = FORMAT_META[format];
  if (!scratch.canvas) {
    scratch.canvas = typeof document !== 'undefined'
      ? document.createElement('canvas')
      : new OffscreenCanvas(width, height);
    scratch.ctx = scratch.canvas.getContext('2d', { willReadFrequently: true });
  }
  if (scratch.canvas.width !== width) scratch.canvas.width = width;
  if (scratch.canvas.height !== height) scratch.canvas.height = height;

  const imageData = new ImageData(new Uint8ClampedArray(rgbaBuffer), width, height);
  scratch.ctx.putImageData(imageData, 0, 0);

  const normalizedQuality = format === 'png' ? undefined : clamp(quality / 100, 0.01, 1);

  let blob;
  if (typeof scratch.canvas.convertToBlob === 'function') {
    blob = await scratch.canvas.convertToBlob({
      type: meta.mimeType,
      quality: normalizedQuality,
    });
  } else {
    blob = await new Promise((resolve, reject) => {
      scratch.canvas.toBlob(
        (result) => {
          if (result) {
            resolve(result);
          } else {
            reject(new Error(`Failed to encode ${format}`));
          }
        },
        meta.mimeType,
        normalizedQuality,
      );
    });
  }

  if (format === 'avif' && !(await isGenuineAvifBlob(blob))) {
    throw new Error('AVIF encoding is not supported in this browser');
  }

  return {
    blob,
    mimeType: blob.type || meta.mimeType,
    encoder: `canvas-${format}`,
  };
}

export function createCompressClient() {
  let worker = null;
  let nextId = 1;
  let disposed = false;
  const pending = new Map();
  const scratch = { canvas: null, ctx: null };

  function rejectAll(error) {
    for (const entry of pending.values()) {
      entry.cleanup?.();
      entry.reject(error);
    }
    pending.clear();
  }

  function ensureWorker() {
    if (disposed) {
      throw new Error('Compress client has been disposed');
    }
    if (worker) return worker;

    worker = new Worker(new URL('./compressWorker.js', import.meta.url), { type: 'module' });

    worker.addEventListener('message', async (event) => {
      const msg = event.data;
      if (!msg || !msg.type) return;

      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      entry.cleanup?.();

      if (entry.signal?.aborted) {
        entry.reject(createAbortError());
        return;
      }

      if (msg.type === 'error') {
        entry.reject(new Error(msg.message || 'Compression failed'));
        return;
      }

      if (msg.type === 'fallback') {
        try {
          const fallbackResult = await encodeWithMainCanvas(
            msg.buffer,
            msg.width,
            msg.height,
            entry.format,
            entry.quality,
            scratch,
          );
          if (entry.signal?.aborted) {
            entry.reject(createAbortError());
            return;
          }
          entry.resolve({
            blob: fallbackResult.blob,
            width: msg.width,
            height: msg.height,
            size: fallbackResult.blob.size,
            mimeType: fallbackResult.mimeType,
            ext: FORMAT_META[entry.format].ext,
            encoder: fallbackResult.encoder,
            durationMs: Math.round(performance.now() - entry.start),
          });
        } catch (error) {
          entry.reject(error);
        }
        return;
      }

      if (msg.type === 'result') {
        const mimeType = msg.mimeType || FORMAT_META[entry.format].mimeType;
        const blob = new Blob([msg.buffer], { type: mimeType });
        entry.resolve({
          blob,
          width: msg.width,
          height: msg.height,
          size: blob.size,
          mimeType,
          ext: FORMAT_META[entry.format].ext,
          encoder: msg.encoder || entry.format,
          durationMs: Math.round(performance.now() - entry.start),
        });
      }
    });

    worker.addEventListener('error', (event) => {
      const error = new Error(event.message || 'Compress worker crashed');
      worker?.terminate();
      worker = null;
      rejectAll(error);
    });

    worker.addEventListener('messageerror', () => {
      rejectAll(new Error('Compress worker message deserialization failed'));
    });

    return worker;
  }

  async function compress(source, options = {}) {
    if (disposed) {
      throw new Error('Compress client has been disposed');
    }

    const format = normalizeFormat(options.format);
    const rawQuality = Number(options.quality ?? 80);
    const rawScale = Number(options.scale ?? 100);
    const rawMaxDim = Number(options.maxDimension ?? 0);
    const rawEffort = Number(options.effort ?? 3);
    const quality = clamp(Math.round(Number.isFinite(rawQuality) ? rawQuality : 80), 1, 100);
    const scale = clamp(Number.isFinite(rawScale) ? rawScale : 100, 10, 100);
    const maxDimension = Math.max(0, Math.round(Number.isFinite(rawMaxDim) ? rawMaxDim : 0));
    const effort = clamp(Math.round(Number.isFinite(rawEffort) ? rawEffort : 3), 1, 6);
    const signal = options.signal || null;

    throwIfAborted(signal);
    const start = performance.now();

    const { buffer, width, height } = await extractResizedPixels(
      source,
      { format, scale, maxDimension, signal },
      scratch,
    );

    throwIfAborted(signal);
    const activeWorker = ensureWorker();
    const id = nextId++;

    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const current = pending.get(id);
        if (!current) return;
        pending.delete(id);
        current.cleanup?.();
        try {
          activeWorker.postMessage({ type: 'cancel', id });
        } catch {}
        reject(createAbortError());
      };

      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort);
      };

      pending.set(id, {
        resolve,
        reject,
        cleanup,
        signal,
        format,
        quality,
        start,
      });

      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      activeWorker.postMessage(
        {
          type: 'compress',
          id,
          buffer,
          width,
          height,
          format,
          quality,
          effort,
        },
        [buffer],
      );
    });
  }

  function dispose() {
    disposed = true;
    if (worker) {
      worker.terminate();
      worker = null;
    }
    rejectAll(new Error('Compress client disposed'));
  }

  return { compress, dispose };
}
