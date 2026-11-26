import { env, pipeline, RawImage } from '@huggingface/transformers';

const DEFAULT_MODEL_ID = 'onnx-community/depth-anything-v2-small';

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

let estimator = null;
let activeModelId = null;
let activeDevice = null;
let activeDtype = null;
let hasCompletedInference = false;
let jobQueue = Promise.resolve();

async function detectWebGPU() {
  if (typeof navigator === 'undefined' || !navigator.gpu) {
    return { available: false, fp16: false };
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      return { available: false, fp16: false };
    }
    return {
      available: true,
      fp16: Boolean(adapter.features?.has('shader-f16')),
    };
  } catch {
    return { available: false, fp16: false };
  }
}

async function buildLoadCandidates(includeWebGPU = true) {
  const candidates = [];
  if (includeWebGPU) {
    const gpu = await detectWebGPU();
    if (gpu.available) {
      if (gpu.fp16) {
        candidates.push({ device: 'webgpu', dtype: 'fp16' });
      }
      candidates.push({ device: 'webgpu', dtype: 'fp32' });
    }
  }
  candidates.push({ device: 'wasm', dtype: 'q8' });
  candidates.push({ device: 'wasm', dtype: 'fp32' });
  return candidates;
}

function createProgressTracker(requestId, device, modelId) {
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
      });
    }
  };
}

async function disposeEstimator() {
  const previous = estimator;
  estimator = null;
  activeModelId = null;
  activeDevice = null;
  activeDtype = null;
  hasCompletedInference = false;
  if (previous) {
    try {
      await previous.dispose?.();
    } catch {}
  }
}

async function loadPipeline(modelId, requestId, includeWebGPU = true) {
  await disposeEstimator();
  const candidates = await buildLoadCandidates(includeWebGPU);
  let lastError = null;

  for (const candidate of candidates) {
    self.postMessage({
      type: 'progress',
      id: requestId,
      status: 'loading',
      progress: 0,
      device: candidate.device,
      modelId,
    });
    try {
      const instance = await pipeline('depth-estimation', modelId, {
        device: candidate.device,
        dtype: candidate.dtype,
        session_options: { logSeverityLevel: 3 },
        progress_callback: createProgressTracker(requestId, candidate.device, modelId),
      });
      estimator = instance;
      activeModelId = modelId;
      activeDevice = candidate.device;
      activeDtype = candidate.dtype;
      hasCompletedInference = false;
      return {
        device: activeDevice,
        dtype: activeDtype,
        modelId: activeModelId,
      };
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error(`Failed to load depth estimation model: ${modelId}`);
}

function extractDepthMap(output) {
  const tensor = output?.predicted_depth;
  if (tensor?.data && Array.isArray(tensor.dims) && tensor.dims.length >= 2) {
    const height = tensor.dims[tensor.dims.length - 2];
    const width = tensor.dims[tensor.dims.length - 1];
    const raw = tensor.data;
    const count = width * height;

    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < count; i++) {
      const v = raw[i];
      if (Number.isFinite(v)) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }

    const data = new Uint8ClampedArray(count);
    const range = max - min;
    if (Number.isFinite(range) && range > 1e-8) {
      const scale = 255 / range;
      for (let i = 0; i < count; i++) {
        const v = raw[i];
        data[i] = Number.isFinite(v) ? Math.round((v - min) * scale) : 0;
      }
    }
    try {
      tensor.dispose?.();
    } catch {}
    return { data, width, height };
  }

  const depthImage = output?.depth;
  if (depthImage?.data && depthImage.width && depthImage.height) {
    const width = depthImage.width;
    const height = depthImage.height;
    const channels = depthImage.channels || 1;
    const count = width * height;
    const data = new Uint8ClampedArray(count);
    if (channels === 1) {
      data.set(depthImage.data.subarray(0, count));
    } else {
      for (let i = 0; i < count; i++) {
        data[i] = depthImage.data[i * channels];
      }
    }
    return { data, width, height };
  }

  throw new Error('Unexpected depth estimation output');
}

async function runEstimate(buffer, width, height, channels) {
  const pixels = new Uint8ClampedArray(buffer);
  const image = new RawImage(pixels, width, height, channels);

  try {
    const start = performance.now();
    const output = await estimator(image);
    const mapped = extractDepthMap(output);
    hasCompletedInference = true;
    return {
      ...mapped,
      durationMs: Math.round(performance.now() - start),
    };
  } catch (error) {
    if (activeDevice === 'webgpu' && !hasCompletedInference) {
      error.needsWasmFallback = true;
    }
    throw error;
  }
}

async function handleLoad(message) {
  const modelId = message.modelId || DEFAULT_MODEL_ID;
  const forceWasm = Boolean(message.forceWasm);

  if (estimator && activeModelId === modelId && (!forceWasm || activeDevice === 'wasm')) {
    self.postMessage({
      type: 'progress',
      id: message.id,
      status: 'ready',
      progress: 100,
      device: activeDevice,
      modelId: activeModelId,
    });
    self.postMessage({
      type: 'loaded',
      id: message.id,
      device: activeDevice,
      dtype: activeDtype,
      modelId: activeModelId,
    });
    return;
  }

  try {
    const info = await loadPipeline(modelId, message.id, !forceWasm);
    self.postMessage({
      type: 'progress',
      id: message.id,
      status: 'ready',
      progress: 100,
      device: info.device,
      modelId: info.modelId,
    });
    self.postMessage({
      type: 'loaded',
      id: message.id,
      device: info.device,
      dtype: info.dtype,
      modelId: info.modelId,
    });
  } catch (error) {
    self.postMessage({
      type: 'progress',
      id: message.id,
      status: 'error',
      progress: 0,
      device: null,
      modelId,
    });
    self.postMessage({
      type: 'error',
      id: message.id,
      message: error?.message || 'Failed to load model',
      modelId,
    });
  }
}

async function handleEstimate(message) {
  const requestedModelId = message.modelId || activeModelId || DEFAULT_MODEL_ID;
  const forceWasm = Boolean(message.forceWasm);

  try {
    if (!estimator || activeModelId !== requestedModelId || (forceWasm && activeDevice !== 'wasm')) {
      const info = await loadPipeline(requestedModelId, message.id, !forceWasm);
      self.postMessage({
        type: 'progress',
        id: message.id,
        status: 'ready',
        progress: 100,
        device: info.device,
        modelId: info.modelId,
      });
    }

    const result = await runEstimate(
      message.buffer,
      message.width,
      message.height,
      message.channels || 4,
    );
    self.postMessage(
      {
        type: 'result',
        id: message.id,
        buffer: result.data.buffer,
        width: result.width,
        height: result.height,
        durationMs: result.durationMs,
        device: activeDevice,
        modelId: activeModelId,
      },
      [result.data.buffer],
    );
  } catch (error) {
    self.postMessage({
      type: 'error',
      id: message.id,
      message: error?.message || 'Depth estimation failed',
      needsWasmFallback: Boolean(error?.needsWasmFallback),
      modelId: requestedModelId,
    });
  }
}

self.addEventListener('message', (event) => {
  const message = event.data;
  if (!message || !message.type) return;

  if (message.type === 'load') {
    jobQueue = jobQueue.then(() => handleLoad(message));
    return;
  }

  if (message.type === 'estimate') {
    jobQueue = jobQueue.then(() => handleEstimate(message));
  }
});
