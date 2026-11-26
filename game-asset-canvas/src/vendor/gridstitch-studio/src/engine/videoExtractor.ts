import type { Frame, VideoExtractConfig } from '../types';

export const MAX_VIDEO_FRAMES = 256;

export interface VideoSupportResult {
  supported: boolean;
  reason?: string;
}

export interface VideoMetadata {
  duration: number;
  width: number;
  height: number;
  objectUrl: string;
}

export interface ExtractedVideoFrame {
  id: string;
  time: number;
  duration: number;
  width: number;
  height: number;
  imageData: ImageData;
  thumbnailUrl: string;
  selected: boolean;
}

export interface ExtractVideoOptions {
  signal?: AbortSignal;
  maxDimension?: number;
  onProgress?: (progress: number, extracted: number, total: number) => void;
}

function clamp(v: number, min: number, max: number): number {
  if (Number.isNaN(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function makeUid(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function checkVideoSupport(file: File): VideoSupportResult {
  const ext = getFileExtension(file.name);
  const mime = (file.type || '').toLowerCase();

  const allowedExts = new Set(['mp4', 'webm', 'mov']);
  const allowedMimes = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

  if (!allowedExts.has(ext) && !allowedMimes.has(mime)) {
    return {
      supported: false,
      reason: '仅支持 MP4、WebM、MOV 格式的视频文件，请转换为 MP4 后重试。',
    };
  }

  if (typeof document === 'undefined') {
    return { supported: true };
  }

  const video = document.createElement('video');
  if (typeof video.canPlayType !== 'function') {
    return { supported: true };
  }

  if (ext === 'mov' || mime === 'video/quicktime') {
    const canMov = video.canPlayType('video/quicktime');
    const canMp4Avc = video.canPlayType('video/mp4; codecs="avc1.42E01E"');
    if (canMov === '' && canMp4Avc === '') {
      return {
        supported: false,
        reason: '当前浏览器不支持该 MOV 编码，建议转换为 MP4 (H.264) 后再导入。',
      };
    }
    return { supported: true };
  }

  const probeMime = mime || (ext === 'webm' ? 'video/webm' : 'video/mp4');
  if (video.canPlayType(probeMime) === '') {
    return {
      supported: false,
      reason: `当前浏览器无法解码 ${ext.toUpperCase() || probeMime} 视频，建议转换为 MP4 (H.264) 后再导入。`,
    };
  }

  return { supported: true };
}

export function probeVideoMetadata(file: File): Promise<VideoMetadata> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    const cleanupListeners = () => {
      video.onloadedmetadata = null;
      video.onerror = null;
    };

    video.onloadedmetadata = () => {
      cleanupListeners();
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      if (width <= 0 || height <= 0 || duration <= 0) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('无法读取该视频画面（可能为不支持的编码），建议转换为 MP4 (H.264) 后重试。'));
        return;
      }
      resolve({ duration, width, height, objectUrl });
    };

    video.onerror = () => {
      cleanupListeners();
      URL.revokeObjectURL(objectUrl);
      reject(new Error('浏览器无法解码该视频文件，建议转换为 MP4 (H.264) 后导入。'));
    };

    video.src = objectUrl;
    video.load();
  });
}

export function computeSampleTimestamps(
  config: VideoExtractConfig,
  videoDuration: number,
): { times: number[]; stepDuration: number } {
  const safeDur = Math.max(0, videoDuration);
  const start = clamp(config.startTime, 0, safeDur);
  const end = clamp(config.endTime, start, safeDur);
  const span = Math.max(0, end - start);
  const cap = Math.min(
    MAX_VIDEO_FRAMES,
    Math.max(1, Math.round(config.maxFrames || MAX_VIDEO_FRAMES)),
  );
  // Avoid seeking past the final decodable frame
  const maxSeekTime = Math.max(0, safeDur - 0.001);

  const times: number[] = [];
  let stepDuration = 0;

  if (config.mode === 'fps') {
    const fps = clamp(config.fps || 1, 0.1, 60);
    stepDuration = 1 / fps;
    for (let i = 0; i < cap; i++) {
      const t = start + i * stepDuration;
      if (i > 0 && t > end + 1e-6) break;
      times.push(Math.min(t, maxSeekTime));
    }
  } else if (config.mode === 'interval') {
    stepDuration = clamp(config.intervalSeconds || 1, 0.1, 60);
    for (let i = 0; i < cap; i++) {
      const t = start + i * stepDuration;
      if (i > 0 && t > end + 1e-6) break;
      times.push(Math.min(t, maxSeekTime));
    }
  } else {
    // 'count'
    const n = clamp(Math.round(config.count || 1), 1, cap);
    if (n === 1) {
      times.push(Math.min(start, maxSeekTime));
      stepDuration = span || safeDur;
    } else {
      stepDuration = span / (n - 1);
      for (let i = 0; i < n; i++) {
        const t = start + (span * i) / (n - 1);
        times.push(Math.min(t, maxSeekTime));
      }
    }
  }

  return { times, stepDuration };
}

function seekVideoTo(
  video: HTMLVideoElement,
  targetTime: number,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('已取消抽帧', 'AbortError'));
      return;
    }

    const onAbort = () => {
      cleanup();
      reject(new DOMException('已取消抽帧', 'AbortError'));
    };

    const onSeeked = () => {
      cleanup();
      resolve();
    };

    const onError = () => {
      cleanup();
      reject(new Error('视频解码定位失败'));
    };

    const timeout = setTimeout(() => {
      cleanup();
      resolve();
    }, 5000);

    const cleanup = () => {
      clearTimeout(timeout);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });

    // If already at exact target time, seeked might not fire in some browsers
    if (Math.abs(video.currentTime - targetTime) < 1e-4 && video.readyState >= 2) {
      cleanup();
      resolve();
      return;
    }

    video.currentTime = targetTime;
  });
}

export async function extractVideoFrames(
  file: File,
  config: VideoExtractConfig,
  options: ExtractVideoOptions = {},
): Promise<ExtractedVideoFrame[]> {
  const { signal, onProgress } = options;

  if (signal?.aborted) {
    throw new DOMException('已取消抽帧', 'AbortError');
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';

  try {
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        cleanup();
        reject(new DOMException('已取消抽帧', 'AbortError'));
      };
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('无法解码该视频文件，建议转换为 MP4 (H.264) 格式。'));
      };
      const cleanup = () => {
        video.removeEventListener('loadeddata', onLoaded);
        video.removeEventListener('error', onError);
        signal?.removeEventListener('abort', onAbort);
      };
      video.addEventListener('loadeddata', onLoaded, { once: true });
      video.addEventListener('error', onError, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });
      video.src = objectUrl;
      video.load();
    });

    const videoDuration = Number.isFinite(video.duration) ? video.duration : 0;
    const rawW = video.videoWidth;
    const rawH = video.videoHeight;
    if (rawW <= 0 || rawH <= 0 || videoDuration <= 0) {
      throw new Error('视频不包含有效画面轨道');
    }

    const { times, stepDuration } = computeSampleTimestamps(config, videoDuration);
    const total = times.length;
    if (total === 0) {
      return [];
    }

    // Auto-downsample large video frames when extracting many frames to protect RAM
    const autoMaxDim = total > 64 ? 1024 : 1920;
    const maxDim = options.maxDimension ?? autoMaxDim;
    const scale =
      maxDim > 0 && (rawW > maxDim || rawH > maxDim)
        ? Math.min(maxDim / rawW, maxDim / rawH)
        : 1;
    const dstW = Math.max(1, Math.round(rawW * scale));
    const dstH = Math.max(1, Math.round(rawH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('无法创建视频抽帧画布');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const thumbMax = 160;
    const thumbScale = Math.min(1, thumbMax / Math.max(dstW, dstH));
    const thumbW = Math.max(1, Math.round(dstW * thumbScale));
    const thumbH = Math.max(1, Math.round(dstH * thumbScale));
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = thumbW;
    thumbCanvas.height = thumbH;
    const thumbCtx = thumbCanvas.getContext('2d');
    if (thumbCtx) {
      thumbCtx.imageSmoothingEnabled = true;
      thumbCtx.imageSmoothingQuality = 'high';
    }

    const extracted: ExtractedVideoFrame[] = [];

    for (let i = 0; i < total; i++) {
      if (signal?.aborted) {
        throw new DOMException('已取消抽帧', 'AbortError');
      }

      const t = times[i];
      await seekVideoTo(video, t, signal);

      if (signal?.aborted) {
        throw new DOMException('已取消抽帧', 'AbortError');
      }

      ctx.clearRect(0, 0, dstW, dstH);
      ctx.drawImage(video, 0, 0, dstW, dstH);
      const imageData = ctx.getImageData(0, 0, dstW, dstH);

      let thumbnailUrl = '';
      if (thumbCtx) {
        thumbCtx.clearRect(0, 0, thumbW, thumbH);
        thumbCtx.drawImage(canvas, 0, 0, thumbW, thumbH);
        thumbnailUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);
      }

      const frameDur =
        i < total - 1
          ? Math.max(0.001, times[i + 1] - t)
          : Math.max(0.001, stepDuration || 0.1);

      extracted.push({
        id: makeUid('vframe'),
        time: t,
        duration: frameDur,
        width: dstW,
        height: dstH,
        imageData,
        thumbnailUrl,
        selected: true,
      });

      const progress = Math.round(((i + 1) / total) * 100);
      onProgress?.(progress, i + 1, total);
    }

    return extracted;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

export function videoFramesToFrames(
  extracted: ExtractedVideoFrame[],
  fileName: string,
  startUploadIndex: number,
): Frame[] {
  const chosen = extracted.filter((f) => f.selected !== false);
  return chosen.map((item, idx) => {
    const id = makeUid('frame');
    return {
      id,
      uploadIndex: startUploadIndex + idx,
      source: {
        type: 'video',
        fileName,
        videoTime: item.time,
        duration: item.duration,
      },
      imageData: item.imageData,
      width: item.width,
      height: item.height,
      excluded: false,
      transforms: {
        flipH: false,
        flipV: false,
        opacity: 100,
      },
      cacheKey: `${id}_v0`,
    };
  });
}
