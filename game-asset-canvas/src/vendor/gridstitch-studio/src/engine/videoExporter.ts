import type { CutoutConfig, Frame, GridConfig } from '../types';
import { formatExportFilename, MAX_EXPORT_DIM } from './exporter';
import {
  getCroppedSourceBounds,
  imageDataToCanvas,
  processFramePixels,
} from './imageOps';
import {
  computeGridLayout,
  drawGridStrokeLines,
  type PlacedFrame,
} from './layout';

export interface VideoExportOptions {
  fps?: number;
  loopShorter?: boolean;
  filenameTemplate?: string;
  presetName?: string;
  signal?: AbortSignal;
}

export interface VideoExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  duration: number;
}

export function formatDurationShort(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '0:00';
  }
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function selectSupportedVideoMime(): {
  mimeType: string;
  ext: string;
} | null {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof MediaRecorder.isTypeSupported !== 'function'
  ) {
    return null;
  }

  const candidates: Array<{ mimeType: string; ext: string }> = [
    { mimeType: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];

  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return null;
}

function loadExportVideoElement(
  url: string,
  loop: boolean,
  signal?: AbortSignal,
): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('已取消导出', 'AbortError'));
      return;
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.loop = loop;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';

    const timeout = setTimeout(() => {
      cleanup();
      if (video.readyState >= 2) {
        resolve(video);
      } else {
        reject(new Error('视频加载超时，无法完成合成导出'));
      }
    }, 15000);

    const onReady = () => {
      cleanup();
      resolve(video);
    };
    const onError = () => {
      cleanup();
      reject(new Error('视频解码失败，无法完成合成导出'));
    };
    const onAbort = () => {
      cleanup();
      video.pause();
      video.removeAttribute('src');
      video.load();
      reject(new DOMException('已取消导出', 'AbortError'));
    };
    const cleanup = () => {
      clearTimeout(timeout);
      video.removeEventListener('canplay', onReady);
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };

    video.addEventListener('canplay', onReady, { once: true });
    video.addEventListener('loadeddata', onReady, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });

    video.src = url;
    video.load();
  });
}

function seekVideoZero(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime) < 0.01) {
      resolve();
      return;
    }
    const timeout = setTimeout(() => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    }, 1500);
    const onSeeked = () => {
      clearTimeout(timeout);
      resolve();
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    try {
      video.currentTime = 0;
    } catch {
      clearTimeout(timeout);
      video.removeEventListener('seeked', onSeeked);
      resolve();
    }
  });
}

function drawVideoPlacedFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  p: PlacedFrame,
  grid: GridConfig,
): void {
  const vw = video.videoWidth || p.frame.width;
  const vh = video.videoHeight || p.frame.height;
  if (vw <= 0 || vh <= 0) return;

  const posterBounds = getCroppedSourceBounds(
    p.frame.width,
    p.frame.height,
    grid.uniformCrop,
    p.frame.crop,
  );
  const scaleX = vw / Math.max(1, p.frame.width);
  const scaleY = vh / Math.max(1, p.frame.height);

  const sx = posterBounds.x * scaleX;
  const sy = posterBounds.y * scaleY;
  const sw = Math.max(1, posterBounds.width * scaleX);
  const sh = Math.max(1, posterBounds.height * scaleY);

  const { flipH, flipV, opacity } = p.frame.transforms;
  const alpha = Math.max(0, Math.min(100, opacity)) / 100;

  ctx.save();
  ctx.globalAlpha = alpha;
  if (flipH || flipV) {
    const cx = p.drawX + p.drawW / 2;
    const cy = p.drawY + p.drawH / 2;
    ctx.translate(cx, cy);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.drawImage(video, sx, sy, sw, sh, -p.drawW / 2, -p.drawH / 2, p.drawW, p.drawH);
  } else {
    ctx.drawImage(video, sx, sy, sw, sh, p.drawX, p.drawY, p.drawW, p.drawH);
  }
  ctx.restore();
}

export async function exportCompositeVideo(
  frames: Frame[],
  grid: GridConfig,
  cutout: CutoutConfig,
  options: VideoExportOptions = {},
  onProgress?: (pct: number) => void,
): Promise<VideoExportResult> {
  const active = frames.filter((f) => !f.excluded);
  if (active.length === 0) {
    throw new Error('没有可导出的有效内容');
  }

  const mimeInfo = selectSupportedVideoMime();
  if (!mimeInfo) {
    throw new Error('当前浏览器不支持 MediaRecorder 视频导出');
  }

  const fps = Math.max(1, Math.min(60, Math.round(options.fps ?? 30)));
  const loopShorter = options.loopShorter ?? true;
  const template = options.filenameTemplate ?? '{preset}_{cols}x{rows}_{timestamp}';
  const presetName = options.presetName ?? 'gridstitch';
  const signal = options.signal;

  if (signal?.aborted) {
    throw new DOMException('已取消导出', 'AbortError');
  }

  onProgress?.(0);

  // Pre-compute dimensions & static image canvases
  const processedDims = new Map<string, { width: number; height: number }>();
  const staticCanvasMap = new Map<string, HTMLCanvasElement>();

  for (const f of active) {
    if (f.source.type === 'video' && f.source.videoUrl) {
      const bounds = getCroppedSourceBounds(
        f.width,
        f.height,
        grid.uniformCrop,
        f.crop,
      );
      processedDims.set(f.id, { width: bounds.width, height: bounds.height });
    } else {
      const px = processFramePixels(f, grid, cutout);
      processedDims.set(f.id, { width: px.width, height: px.height });
      staticCanvasMap.set(f.id, imageDataToCanvas(px));
    }
  }

  const layout = computeGridLayout(active, grid, processedDims);
  if (
    layout.totalWidth > MAX_EXPORT_DIM ||
    layout.totalHeight > MAX_EXPORT_DIM
  ) {
    throw new Error(
      `导出尺寸 (${layout.totalWidth}×${layout.totalHeight}) 超过最大限制 ${MAX_EXPORT_DIM}×${MAX_EXPORT_DIM} px，请减少列数或调整单元格尺寸。`,
    );
  }

  const videoPlaced = layout.placed.filter(
    (p) => p.frame.source.type === 'video' && Boolean(p.frame.source.videoUrl),
  );
  if (videoPlaced.length === 0) {
    throw new Error('当前网格中不包含可播放视频');
  }

  const videoElems = new Map<string, HTMLVideoElement>();
  const cleanupVideos = () => {
    for (const v of videoElems.values()) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
    videoElems.clear();
  };

  try {
    // Load detached video elements in parallel
    await Promise.all(
      videoPlaced.map(async (p) => {
        const el = await loadExportVideoElement(
          p.frame.source.videoUrl!,
          loopShorter,
          signal,
        );
        videoElems.set(p.frame.id, el);
      }),
    );

    await Promise.all(Array.from(videoElems.values()).map(seekVideoZero));

    if (signal?.aborted) {
      throw new DOMException('已取消导出', 'AbortError');
    }

    // Determine target recording duration from longest active video
    let maxDur = 0;
    for (const p of videoPlaced) {
      const el = videoElems.get(p.frame.id);
      const d1 = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const d2 =
        p.frame.source.duration && Number.isFinite(p.frame.source.duration)
          ? p.frame.source.duration
          : 0;
      maxDur = Math.max(maxDur, d1, d2);
    }
    const targetDuration = Math.max(1, maxDur);

    const canvas = document.createElement('canvas');
    canvas.width = layout.totalWidth;
    canvas.height = layout.totalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('无法初始化视频导出画布');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const drawTick = () => {
      if (grid.background === 'transparent') {
        ctx.clearRect(0, 0, layout.totalWidth, layout.totalHeight);
        if (mimeInfo.ext === 'mp4') {
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, layout.totalWidth, layout.totalHeight);
        }
      } else {
        ctx.fillStyle = grid.background;
        ctx.fillRect(0, 0, layout.totalWidth, layout.totalHeight);
      }

      for (const p of layout.placed) {
        const video = videoElems.get(p.frame.id);
        ctx.save();
        ctx.beginPath();
        ctx.rect(p.cellX, p.cellY, p.cellW, p.cellH);
        ctx.clip();
        if (video) {
          drawVideoPlacedFrame(ctx, video, p, grid);
        } else {
          const staticCanvas = staticCanvasMap.get(p.frame.id);
          if (staticCanvas) {
            ctx.drawImage(staticCanvas, p.drawX, p.drawY, p.drawW, p.drawH);
          }
        }
        ctx.restore();
      }

      drawGridStrokeLines(ctx, layout.slots, grid);
    };

    // Paint frame 0 before starting capture
    drawTick();

    const stream = canvas.captureStream(fps);
    const recorder = new MediaRecorder(stream, {
      mimeType: mimeInfo.mimeType,
      videoBitsPerSecond: 8_000_000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const recordingPromise = new Promise<Blob>((resolve, reject) => {
      let rafId = 0;
      let stopped = false;

      const finishStop = (aborted: boolean) => {
        if (stopped) return;
        stopped = true;
        if (rafId) cancelAnimationFrame(rafId);
        signal?.removeEventListener('abort', onAbort);
        for (const v of videoElems.values()) {
          v.pause();
        }
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // ignore
          }
        }
        if (aborted) {
          stream.getTracks().forEach((t) => t.stop());
          reject(new DOMException('已取消导出', 'AbortError'));
        }
      };

      const onAbort = () => finishStop(true);
      signal?.addEventListener('abort', onAbort, { once: true });

      recorder.onerror = () => {
        finishStop(false);
        stream.getTracks().forEach((t) => t.stop());
        reject(new Error('视频录制编码异常'));
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (signal?.aborted) {
          reject(new DOMException('已取消导出', 'AbortError'));
          return;
        }
        resolve(new Blob(chunks, { type: mimeInfo.mimeType }));
      };

      recorder.start(100);
      const startTime = performance.now();

      for (const v of videoElems.values()) {
        void v.play().catch(() => {});
      }

      const step = () => {
        if (stopped) return;
        if (signal?.aborted) {
          finishStop(true);
          return;
        }
        drawTick();
        const elapsed = (performance.now() - startTime) / 1000;
        const pct = Math.min(99, Math.round((elapsed / targetDuration) * 100));
        onProgress?.(pct);

        if (elapsed >= targetDuration) {
          finishStop(false);
          return;
        }
        rafId = requestAnimationFrame(step);
      };

      rafId = requestAnimationFrame(step);
    });

    const blob = await recordingPromise;
    onProgress?.(100);

    const filename = formatExportFilename(
      template,
      presetName,
      layout.columns,
      layout.rows,
      mimeInfo.ext,
    );

    return {
      blob,
      filename,
      mimeType: mimeInfo.mimeType,
      width: layout.totalWidth,
      height: layout.totalHeight,
      duration: targetDuration,
    };
  } finally {
    cleanupVideos();
  }
}
