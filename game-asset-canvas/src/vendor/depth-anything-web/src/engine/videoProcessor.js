import { renderDepthMap } from './depthClient.js';

const VIDEO_MIME_CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

function selectSupportedMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of VIDEO_MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitAnimationFrame() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

function seekVideo(videoEl, targetTime, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }

    if (Math.abs(videoEl.currentTime - targetTime) < 1e-4 && videoEl.readyState >= 2) {
      resolve(true);
      return;
    }

    const cleanup = () => {
      videoEl.removeEventListener('seeked', onSeeked);
      videoEl.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };

    const onSeeked = () => {
      cleanup();
      resolve(true);
    };

    const onError = () => {
      cleanup();
      reject(new Error('Video seek failed'));
    };

    const onAbort = () => {
      cleanup();
      resolve(false);
    };

    videoEl.addEventListener('seeked', onSeeked, { once: true });
    videoEl.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    videoEl.currentTime = targetTime;
  });
}

async function resolveVideoDuration(videoEl, signal) {
  if (videoEl.readyState < 1) {
    await new Promise((resolve, reject) => {
      const cleanup = () => {
        videoEl.removeEventListener('loadedmetadata', onMeta);
        videoEl.removeEventListener('error', onError);
        signal?.removeEventListener('abort', onAbort);
      };
      const onMeta = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Failed to load video metadata'));
      };
      const onAbort = () => {
        cleanup();
        resolve();
      };
      videoEl.addEventListener('loadedmetadata', onMeta, { once: true });
      videoEl.addEventListener('error', onError, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  if (signal?.aborted) return 0;

  if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
    return videoEl.duration;
  }

  if (videoEl.duration === Infinity) {
    await seekVideo(videoEl, 1e6, signal);
    const measured = Number.isFinite(videoEl.duration) && videoEl.duration > 0
      ? videoEl.duration
      : videoEl.currentTime;
    await seekVideo(videoEl, 0, signal);
    return measured;
  }

  return 0;
}

let probeCanvas = null;
let probeCtx = null;

function isVideoFrameBlank(videoEl) {
  if (!videoEl.videoWidth || !videoEl.videoHeight) return true;
  if (!probeCanvas) {
    if (typeof OffscreenCanvas !== 'undefined') {
      probeCanvas = new OffscreenCanvas(16, 16);
    } else {
      probeCanvas = document.createElement('canvas');
      probeCanvas.width = 16;
      probeCanvas.height = 16;
    }
    probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (!probeCtx) return false;
  probeCtx.clearRect(0, 0, 16, 16);
  probeCtx.drawImage(videoEl, 0, 0, 16, 16);
  const pixels = probeCtx.getImageData(0, 0, 16, 16).data;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] !== 0 || pixels[i + 1] !== 0 || pixels[i + 2] !== 0) {
      return false;
    }
  }
  return true;
}

function waitForCanPlay(videoEl, signal) {
  if (videoEl.readyState >= 3 || signal?.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, 1500);
    const cleanup = () => {
      clearTimeout(timer);
      videoEl.removeEventListener('canplay', onReady);
      videoEl.removeEventListener('error', onReady);
      signal?.removeEventListener('abort', onReady);
    };
    const onReady = () => {
      cleanup();
      resolve();
    };
    videoEl.addEventListener('canplay', onReady, { once: true });
    videoEl.addEventListener('error', onReady, { once: true });
    signal?.addEventListener('abort', onReady, { once: true });
  });
}

async function ensureDecodedFrame(videoEl, signal) {
  await waitForCanPlay(videoEl, signal);
  if (signal?.aborted) return;
  await waitAnimationFrame();
  if (signal?.aborted) return;

  if (videoEl.paused && videoEl.currentTime < 0.005 && isVideoFrameBlank(videoEl)) {
    const duration = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 0.02;
    const nudgeTime = Math.min(0.01, duration / 2);
    if (nudgeTime > videoEl.currentTime + 1e-4) {
      await seekVideo(videoEl, nudgeTime, signal);
      if (signal?.aborted) return;
      await waitAnimationFrame();
    }
  }
}

export async function estimateVideoFrame(videoEl, outputCanvas, depthClient, options = {}) {
  const {
    maxSize = 512,
    invert = false,
    colormap = 'gray',
    minClip = 0,
    maxClip = 100,
    contrast = 1,
    gamma = 1,
    blur = 0,
    signal,
  } = options;
  await ensureDecodedFrame(videoEl, signal);
  if (signal?.aborted) {
    return { result: null, durationMs: 0 };
  }
  const result = await depthClient.estimate(videoEl, { maxSize });
  renderDepthMap(result, outputCanvas, {
    invert,
    colormap,
    minClip,
    maxClip,
    contrast,
    gamma,
    blur,
  });
  return {
    result,
    durationMs: result.durationMs,
  };
}

export async function processVideo(videoEl, outputCanvas, depthClient, options = {}) {
  const {
    fps = 12,
    maxSize = 512,
    invert = false,
    colormap = 'gray',
    minClip = 0,
    maxClip = 100,
    contrast = 1,
    gamma = 1,
    blur = 0,
    record = true,
    signal,
    onProgress,
  } = options;

  const renderOptions = {
    invert,
    colormap,
    minClip,
    maxClip,
    contrast,
    gamma,
    blur,
  };

  videoEl.pause();
  const duration = await resolveVideoDuration(videoEl, signal);
  if (signal?.aborted || !duration || duration <= 0) {
    return { blob: null, mimeType: '', frames: 0 };
  }

  const safeFps = Math.max(1, fps);
  const step = 1 / safeFps;
  const totalFrames = Math.max(1, Math.ceil(duration * safeFps));
  const frameDurationMs = Math.max(16, Math.round(1000 / safeFps));

  const mimeType = record ? selectSupportedMimeType() : '';
  const shouldRecord = Boolean(record && mimeType && typeof outputCanvas.captureStream === 'function');

  let stream = null;
  let videoTrack = null;
  let recorder = null;
  let stopPromise = null;
  const chunks = [];

  const startRecorder = () => {
    if (!shouldRecord || recorder) return;
    stream = outputCanvas.captureStream(0);
    videoTrack = stream.getVideoTracks()[0] || null;
    if (!videoTrack || typeof videoTrack.requestFrame !== 'function') {
      stream.getTracks().forEach((t) => t.stop());
      stream = outputCanvas.captureStream(safeFps);
      videoTrack = stream.getVideoTracks()[0] || null;
    }

    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 4_000_000,
    });
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    });
    stopPromise = new Promise((resolve) => {
      recorder.addEventListener('stop', () => resolve(), { once: true });
    });
    recorder.start(250);
  };

  const stopRecorder = async () => {
    if (recorder && recorder.state !== 'inactive') {
      recorder.requestData?.();
      recorder.stop();
      await stopPromise;
    }
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    videoTrack = null;
    recorder = null;
  };

  let processedFrames = 0;

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) break;

      const targetTime = i === 0 ? 0 : Math.min(i * step, Math.max(0, duration - 0.001));
      const seekOk = await seekVideo(videoEl, targetTime, signal);
      if (!seekOk || signal?.aborted) break;

      const { result, durationMs } = await estimateVideoFrame(videoEl, outputCanvas, depthClient, {
        maxSize,
        ...renderOptions,
        signal,
      });

      if (signal?.aborted || !result) break;

      if (shouldRecord && !recorder) {
        startRecorder();
        renderDepthMap(result, outputCanvas, renderOptions);
      }

      if (videoTrack && typeof videoTrack.requestFrame === 'function') {
        videoTrack.requestFrame();
      }
      await waitAnimationFrame();

      processedFrames += 1;
      onProgress?.({
        currentTime: targetTime,
        duration,
        frame: processedFrames,
        totalFrames,
        durationMs,
      });
    }

    if (recorder && !signal?.aborted) {
      await waitMs(frameDurationMs);
    }

    await stopRecorder();

    if (signal?.aborted) {
      return { blob: null, mimeType, frames: processedFrames };
    }

    const blob = shouldRecord && chunks.length > 0 ? new Blob(chunks, { type: mimeType }) : null;
    return {
      blob,
      mimeType,
      frames: processedFrames,
    };
  } catch (error) {
    await stopRecorder();
    throw error;
  }
}
