import JSZip from 'jszip';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import { decodeGifToFrames } from './gifDecode';
import {
  ExportConfig,
  ExtractionStats,
  FrameEditParams,
  FrameItem,
  GlobalLayerConfig,
  VideoSourceMeta,
} from '../types/FrameStudio';
import {
  applyPixelAdjustments,
  buildApngFromPngBuffers,
  calculateSpriteLayout,
} from './imageProcessing';
import { buildTargetTimestamps, padFrameNumber } from './timecode';

const THUMB_MAX_DIM = 480;
const SIG_WIDTH = 48;
const SIG_HEIGHT = 36;

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png'): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('无法生成图像数据'));
    }, type);
  });
}

export function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = url;
  });
}

export function computeGrayscaleSignatureFromSource(
  source: CanvasImageSource
): Uint8Array {
  const c = document.createElement('canvas');
  c.width = SIG_WIDTH;
  c.height = SIG_HEIGHT;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, SIG_WIDTH, SIG_HEIGHT);
  ctx.drawImage(source, 0, 0, SIG_WIDTH, SIG_HEIGHT);
  const { data } = ctx.getImageData(0, 0, SIG_WIDTH, SIG_HEIGHT);
  const sig = new Uint8Array(SIG_WIDTH * SIG_HEIGHT);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    // Weighted luma modulated by alpha
    const alpha = data[i + 3] / 255;
    const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    sig[p] = Math.round(luma * alpha);
  }
  return sig;
}

export async function createThumbUrlFromSource(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number
): Promise<string> {
  const scale = Math.min(1, THUMB_MAX_DIM / Math.max(srcWidth, srcHeight, 1));
  const tw = Math.max(1, Math.round(srcWidth * scale));
  const th = Math.max(1, Math.round(srcHeight * scale));
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, tw, th);
  ctx.drawImage(source, 0, 0, tw, th);
  const blob = await canvasToBlob(c, 'image/png');
  return URL.createObjectURL(blob);
}

export async function createFrameFromCanvas(
  canvas: HTMLCanvasElement,
  index: number,
  timestamp: number,
  uidPrefix = 'extract'
): Promise<FrameItem> {
  const originalBlob = await canvasToBlob(canvas, 'image/png');
  const originalUrl = URL.createObjectURL(originalBlob);
  const originalThumbUrl = await createThumbUrlFromSource(canvas, canvas.width, canvas.height);
  const grayscaleSig = computeGrayscaleSignatureFromSource(canvas);

  return {
    uid: `${uidPrefix}_${padFrameNumber(index + 1, 6)}`,
    originalIndex: index,
    timestamp,
    width: canvas.width,
    height: canvas.height,
    originalBlob,
    originalUrl,
    originalThumbUrl,
    editedBlob: null,
    editedUrl: null,
    editedThumbUrl: null,
    selected: false,
    marker: null,
    grayscaleSig,
    fileSize: originalBlob.size,
  };
}

export function revokeFrameUrls(frames: FrameItem[]): void {
  for (const f of frames) {
    if (f.originalUrl) URL.revokeObjectURL(f.originalUrl);
    if (f.originalThumbUrl) URL.revokeObjectURL(f.originalThumbUrl);
    if (f.editedUrl) URL.revokeObjectURL(f.editedUrl);
    if (f.editedThumbUrl) URL.revokeObjectURL(f.editedThumbUrl);
  }
}

export async function captureVideoPosterThumb(videoUrl: string): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = videoUrl;

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
    };

    const timer = window.setTimeout(() => {
      cleanup();
      resolve(null);
    }, 3000);

    video.onloadeddata = async () => {
      window.clearTimeout(timer);
      try {
        const w = video.videoWidth || 240;
        const h = video.videoHeight || 180;
        const thumbUrl = await createThumbUrlFromSource(video, w, h);
        cleanup();
        resolve(thumbUrl);
      } catch {
        cleanup();
        resolve(null);
      }
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(null);
    };
  });
}

export async function probeVideoMetadata(file: File): Promise<VideoSourceMeta> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
    };

    const finish = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;
      cleanup();
      if (duration <= 0) {
        URL.revokeObjectURL(url);
        reject(new Error('无法读取视频时长或格式不受支持'));
        return;
      }
      resolve({
        name: file.name,
        size: file.size,
        mimeType: file.type || 'video/mp4',
        width,
        height,
        duration,
        url,
      });
    };

    video.onloadedmetadata = () => {
      // Handle streaming WebM with Infinity duration (PRD 3.2.5)
      if (video.duration === Infinity || Number.isNaN(video.duration)) {
        video.currentTime = 1e9;
        video.ontimeupdate = () => {
          video.ontimeupdate = null;
          video.currentTime = 0;
          finish();
        };
      } else {
        finish();
      }
    };

    video.onerror = () => {
      cleanup();
      URL.revokeObjectURL(url);
      reject(new Error('浏览器无法解码此视频格式'));
    };

    video.src = url;
  });
}

export interface ExtractProgressCallback {
  (progress: { stage: 'parsing' | 'extracting'; current: number; total: number }): void;
}

/**
 * Extracts frames from a real video URL using seek-accurate frame capture with 10s timeout resilience.
 */
export async function extractFramesFromVideoUrl(
  videoUrl: string,
  start: number,
  end: number,
  fps: number,
  signal: AbortSignal,
  onProgress: ExtractProgressCallback
): Promise<{ frames: FrameItem[]; stats: ExtractionStats }> {
  const startedAt = performance.now();
  const timestamps = buildTargetTimestamps(start, end, fps);
  onProgress({ stage: 'parsing', current: 0, total: timestamps.length });

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.src = videoUrl;

  await new Promise<void>((resolve, reject) => {
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error('视频解码失败'));
  });

  const width = video.videoWidth || 640;
  const height = video.videoHeight || 360;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const frames: FrameItem[] = [];
  let skipped = 0;
  let consecutiveFailures = 0;

  const seekTo = (time: number): Promise<boolean> =>
    new Promise((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          video.onseeked = null;
          resolve(false);
        }
      }, 10000);

      const onSeeked = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          video.onseeked = null;
          resolve(true);
        }
      };

      video.onseeked = onSeeked;
      try {
        video.currentTime = Math.min(Math.max(0, time), Math.max(0, video.duration - 0.001));
      } catch {
        window.clearTimeout(timer);
        resolve(false);
      }
    });

  for (let i = 0; i < timestamps.length; i++) {
    if (signal.aborted) break;
    const ok = await seekTo(timestamps[i]);
    if (!ok) {
      skipped++;
      consecutiveFailures++;
      if (consecutiveFailures >= 5 && frames.length === 0) {
        throw new Error('视频解码连续超时');
      }
      onProgress({ stage: 'extracting', current: i + 1, total: timestamps.length });
      continue;
    }

    consecutiveFailures = 0;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(video, 0, 0, width, height);
    const frame = await createFrameFromCanvas(canvas, frames.length, timestamps[i]);
    frames.push(frame);
    onProgress({ stage: 'extracting', current: i + 1, total: timestamps.length });
  }

  video.removeAttribute('src');
  video.load();

  if (frames.length === 0 && !signal.aborted) {
    throw new Error('未提取到任何帧');
  }

  return {
    frames,
    stats: {
      path: 'seek',
      durationMs: Math.round(performance.now() - startedAt),
      frameCount: frames.length,
      skippedFrames: skipped,
    },
  };
}

/**
 * Decodes an animated GIF into full frames.
 *
 * Primary path: gifuct-js (ported from the game-asset-canvas GIF-split node) —
 * correct disposal handling (disposalType 2 clears the canvas, patch frames
 * composite over the previous buffer), no ghosting artifacts.
 * Fallback: WebCodecs ImageDecoder when gifuct-js fails to load or parse.
 * Returns [] when the file is not an animated GIF, so callers can fall back
 * to static image import.
 */
export async function importGifAsFrames(file: File): Promise<FrameItem[]> {
  // ---- 主路径：gifuct-js 解码（正确处理 disposal，无残影） ----
  try {
    const buffer = await file.arrayBuffer();
    const decoded = await decodeGifToFrames(buffer);
    if (decoded.frames.length > 1) {
      const canvas = document.createElement('canvas');
      canvas.width = decoded.width;
      canvas.height = decoded.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const frames: FrameItem[] = [];
        for (let i = 0; i < decoded.frames.length; i++) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.putImageData(decoded.frames[i], 0, 0);
          const frame = await createFrameFromCanvas(
            canvas,
            frames.length,
            decoded.timestamps[i] ?? frames.length / 20,
            'gif'
          );
          frames.push(frame);
        }
        return frames;
      }
    }
    // 帧数 ≤1：静态 GIF，落到静态图导入（返回 []）
    if (decoded.frames.length === 1) return [];
    // frames.length === 0：解析成功但无帧（异常 GIF），走 WebCodecs 兜底
  } catch (err) {
    console.warn('[mediaEngine] gifuct decode failed, falling back to WebCodecs:', err);
  }

  // ---- 兜底：WebCodecs ImageDecoder ----
  if (typeof ImageDecoder === 'undefined') return [];
  const buffer = await file.arrayBuffer();

  try {
    const decoder = new ImageDecoder({
      data: buffer,
      type: 'image/gif',
      preferAnimation: true,
    });
    await decoder.completed;
    const track = decoder.tracks.selectedTrack;
    if (!track || !track.animated) return [];
    // lib.dom types here predate ImageTrack.ready; frameCount is 0 until it resolves
    const trackWithReady = track as ImageTrack & { ready?: Promise<void> };
    if (trackWithReady.ready) await trackWithReady.ready;
    if (track.frameCount <= 1) return [];

    const frames: FrameItem[] = [];
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];

    for (let i = 0; i < track.frameCount; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      if (frames.length === 0) {
        canvas.width = image.displayWidth || image.codedWidth;
        canvas.height = image.displayHeight || image.codedHeight;
      }
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const timestampSec = Number(image.timestamp ?? 0) / 1_000_000;
      const frame = await createFrameFromCanvas(canvas, frames.length, timestampSec, 'gif');
      frames.push(frame);
      image.close();
    }
    return frames;
  } catch {
    return [];
  }
}

export async function importImagesAsFrames(
  files: File[],
  startIndex = 0
): Promise<FrameItem[]> {
  const sorted = [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true })
  );
  const results: FrameItem[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const file = sorted[i];
    const tmpUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageFromUrl(tmpUrl);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 320;
      canvas.height = img.naturalHeight || 240;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      const frame = await createFrameFromCanvas(
        canvas,
        startIndex + results.length,
        (startIndex + results.length) / 20,
        'import'
      );
      results.push(frame);
    } finally {
      URL.revokeObjectURL(tmpUrl);
    }
  }
  return results;
}

export async function importZipAsFrames(
  zipFile: File,
  startIndex = 0
): Promise<FrameItem[]> {
  const zip = await JSZip.loadAsync(zipFile);
  const imageEntries: Array<{ name: string; file: JSZip.JSZipObject }> = [];
  zip.forEach((relativePath, entry) => {
    if (!entry.dir && /\.(png|jpe?g|webp|gif)$/i.test(relativePath) && !relativePath.startsWith('__MACOSX')) {
      imageEntries.push({ name: relativePath, file: entry });
    }
  });

  imageEntries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const files: File[] = [];
  for (const item of imageEntries) {
    const blob = await item.file.async('blob');
    files.push(new File([blob], item.name, { type: blob.type || 'image/png' }));
  }
  return importImagesAsFrames(files, startIndex);
}

/**
 * Renders a frame through geometry transforms, pixel adjustments, optional alpha brush mask,
 * global background layer, and canvas resolution adaptation.
 */
export async function renderEditedFrameCanvas(
  sourceUrl: string,
  params: FrameEditParams,
  globalLayer: GlobalLayerConfig,
  brushMaskCanvas?: HTMLCanvasElement | null
): Promise<HTMLCanvasElement> {
  const img = await loadImageFromUrl(sourceUrl);
  const rotRad = ((params.rotation % 360) * Math.PI) / 180;
  const swapped = Math.abs(params.rotation % 180) === 90;
  const baseW = swapped ? img.naturalHeight : img.naturalWidth;
  const baseH = swapped ? img.naturalWidth : img.naturalHeight;

  const outW = globalLayer.canvasWidth && globalLayer.canvasWidth > 0 ? globalLayer.canvasWidth : baseW;
  const outH = globalLayer.canvasHeight && globalLayer.canvasHeight > 0 ? globalLayer.canvasHeight : baseH;

  const fgCanvas = document.createElement('canvas');
  fgCanvas.width = outW;
  fgCanvas.height = outH;
  const fgCtx = fgCanvas.getContext('2d', { willReadFrequently: true })!;

  fgCtx.save();
  fgCtx.translate(outW / 2 + params.offsetX, outH / 2 + params.offsetY);
  fgCtx.rotate(rotRad);
  const fitScale = Math.min(outW / baseW, outH / baseH);
  fgCtx.scale(
    (params.flipH ? -1 : 1) * params.scaleX * fitScale,
    (params.flipV ? -1 : 1) * params.scaleY * fitScale
  );
  fgCtx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  fgCtx.restore();

  const imgData = fgCtx.getImageData(0, 0, outW, outH);
  applyPixelAdjustments(imgData.data, outW, outH, params);

  // Apply optional alpha brush mask (mask red channel = erase alpha, blue channel = restore alpha)
  if (brushMaskCanvas && brushMaskCanvas.width > 0 && brushMaskCanvas.height > 0) {
    const scaledMask = document.createElement('canvas');
    scaledMask.width = outW;
    scaledMask.height = outH;
    const mCtx = scaledMask.getContext('2d', { willReadFrequently: true })!;
    mCtx.drawImage(brushMaskCanvas, 0, 0, outW, outH);
    const maskData = mCtx.getImageData(0, 0, outW, outH).data;
    for (let i = 0; i < imgData.data.length; i += 4) {
      const eraseStrength = maskData[i] / 255;
      if (eraseStrength > 0.01) {
        imgData.data[i + 3] = Math.round(imgData.data[i + 3] * (1 - eraseStrength));
      }
    }
  }

  fgCtx.putImageData(imgData, 0, 0);

  if (!globalLayer.backgroundEnabled) {
    return fgCanvas;
  }

  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = outW;
  finalCanvas.height = outH;
  const finalCtx = finalCanvas.getContext('2d')!;
  finalCtx.fillStyle = globalLayer.backgroundColor;
  finalCtx.fillRect(0, 0, outW, outH);
  finalCtx.drawImage(fgCanvas, 0, 0);
  return finalCanvas;
}

export async function applyEditsToFrameItem(
  frame: FrameItem,
  params: FrameEditParams,
  globalLayer: GlobalLayerConfig,
  brushMaskCanvas?: HTMLCanvasElement | null
): Promise<FrameItem> {
  const rendered = await renderEditedFrameCanvas(
    frame.originalUrl,
    params,
    globalLayer,
    brushMaskCanvas
  );
  const editedBlob = await canvasToBlob(rendered, 'image/png');
  const editedUrl = URL.createObjectURL(editedBlob);
  const editedThumbUrl = await createThumbUrlFromSource(rendered, rendered.width, rendered.height);
  const grayscaleSig = computeGrayscaleSignatureFromSource(rendered);

  if (frame.editedUrl) URL.revokeObjectURL(frame.editedUrl);
  if (frame.editedThumbUrl) URL.revokeObjectURL(frame.editedThumbUrl);

  return {
    ...frame,
    width: rendered.width,
    height: rendered.height,
    editedBlob,
    editedUrl,
    editedThumbUrl,
    grayscaleSig,
    fileSize: editedBlob.size,
    editParams: { ...params, curvePoints: params.curvePoints.map((p) => ({ ...p })) },
    editBrushMaskUrl: brushMaskCanvas ? brushMaskCanvas.toDataURL('image/png') : null,
  };
}

async function renderFrameForExport(
  frame: FrameItem,
  outW: number,
  outH: number,
  useEdited = true
): Promise<HTMLCanvasElement> {
  const url = useEdited && frame.editedUrl ? frame.editedUrl : frame.originalUrl;
  const img = await loadImageFromUrl(url);
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, outW, outH);
  const srcW = img.naturalWidth || outW;
  const srcH = img.naturalHeight || outH;
  const fit = Math.min(outW / srcW, outH / srcH);
  const drawW = Math.round(srcW * fit);
  const drawH = Math.round(srcH * fit);
  const dx = Math.round((outW - drawW) / 2);
  const dy = Math.round((outH - drawH) / 2);
  ctx.drawImage(img, dx, dy, drawW, drawH);
  return canvas;
}

export async function exportFramesBundle(
  frames: FrameItem[],
  config: ExportConfig,
  onProgress: (pct: number) => void
): Promise<{ blob: Blob; filename: string; durationMs: number }> {
  const startedAt = performance.now();
  const targetFrames =
    config.scope === 'selected' ? frames.filter((f) => f.selected) : frames;

  if (targetFrames.length === 0) {
    throw new Error('没有可导出的帧');
  }

  const baseW = targetFrames[0].width;
  const baseH = targetFrames[0].height;
  const outW = Math.max(16, Math.round(baseW * config.scaleX));
  const outH = Math.max(16, Math.round(baseH * config.scaleY));
  const prefix = (config.prefix || 'frame').replace(/[^\w\u4e00-\u9fa5-]/g, '_');

  if (config.format === 'png-zip') {
    const zip = new JSZip();
    for (let i = 0; i < targetFrames.length; i++) {
      const c = await renderFrameForExport(targetFrames[i], outW, outH);
      const blob = await canvasToBlob(c, 'image/png');
      zip.file(`${prefix}_${padFrameNumber(i + 1, 4)}.png`, blob);
      onProgress(Math.round(((i + 1) / targetFrames.length) * 70));
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' }, (meta) => {
      onProgress(70 + Math.round(meta.percent * 0.3));
    });
    return {
      blob: zipBlob,
      filename: `${prefix}_frames.zip`,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }

  if (config.format === 'spritesheet') {
    const layout = calculateSpriteLayout(
      targetFrames.length,
      outW,
      outH,
      config.columns,
      config.padding
    );
    const sheet = document.createElement('canvas');
    sheet.width = Math.max(1, layout.totalWidth);
    sheet.height = Math.max(1, layout.totalHeight);
    const ctx = sheet.getContext('2d')!;
    ctx.clearRect(0, 0, sheet.width, sheet.height);

    for (let i = 0; i < targetFrames.length; i++) {
      const c = await renderFrameForExport(targetFrames[i], outW, outH);
      const pos = layout.positions[i];
      ctx.drawImage(c, pos.x, pos.y);
      onProgress(Math.round(((i + 1) / targetFrames.length) * 90));
    }

    const blob = await canvasToBlob(sheet, 'image/png');
    onProgress(100);
    return {
      blob,
      filename: `${prefix}_spritesheet_${layout.columns}x${layout.rows}.png`,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }

  if (config.format === 'gif') {
    const gif = GIFEncoder();
    const delayMs = Math.max(20, Math.round(1000 / Math.max(1, config.fps)));
    for (let i = 0; i < targetFrames.length; i++) {
      const c = await renderFrameForExport(targetFrames[i], outW, outH);
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      const imgData = ctx.getImageData(0, 0, outW, outH);
      const data = imgData.data;
      let hasTransparency = false;
      for (let p = 0; p < data.length; p += 4) {
        if (data[p + 3] < config.alphaThreshold) {
          data[p + 3] = 0;
          hasTransparency = true;
        } else {
          data[p + 3] = 255;
        }
      }
      const palette = quantize(data, 256, {
        format: hasTransparency ? 'rgba4444' : 'rgb565',
        oneBitAlpha: hasTransparency,
        clearAlpha: hasTransparency,
        clearAlphaThreshold: config.alphaThreshold,
      });
      const index = applyPalette(data, palette, hasTransparency ? 'rgba4444' : 'rgb565');
      let transparentIndex = -1;
      if (hasTransparency) {
        transparentIndex = palette.findIndex((p) => p.length >= 4 && p[3] === 0);
      }
      gif.writeFrame(index, outW, outH, {
        palette,
        delay: delayMs,
        repeat: 0,
        transparent: transparentIndex >= 0,
        transparentIndex: transparentIndex >= 0 ? transparentIndex : 0,
        dispose: 2,
      });
      onProgress(Math.round(((i + 1) / targetFrames.length) * 95));
    }
    gif.finish();
    onProgress(100);
    const bytes = gif.bytes();
    return {
      blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'image/gif' }),
      filename: `${prefix}.gif`,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }

  if (config.format === 'apng') {
    const pngBuffers: Uint8Array[] = [];
    for (let i = 0; i < targetFrames.length; i++) {
      const c = await renderFrameForExport(targetFrames[i], outW, outH);
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      if (config.alphaThreshold > 0) {
        const imgData = ctx.getImageData(0, 0, outW, outH);
        for (let p = 0; p < imgData.data.length; p += 4) {
          if (imgData.data[p + 3] < config.alphaThreshold) imgData.data[p + 3] = 0;
        }
        ctx.putImageData(imgData, 0, 0);
      }
      const blob = await canvasToBlob(c, 'image/png');
      const arr = new Uint8Array(await blob.arrayBuffer());
      pngBuffers.push(arr);
      onProgress(Math.round(((i + 1) / targetFrames.length) * 85));
    }
    const apngBytes = buildApngFromPngBuffers(pngBuffers, config.fps);
    onProgress(100);
    return {
      blob: new Blob([apngBytes.buffer as ArrayBuffer], { type: 'image/apng' }),
      filename: `${prefix}.png`,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }

  // Video export: WebM (alpha VP9) or MP4 via MediaRecorder fallback
  const recCanvas = document.createElement('canvas');
  recCanvas.width = outW;
  recCanvas.height = outH;
  const recCtx = recCanvas.getContext('2d')!;
  const fps = Math.max(1, Math.min(60, config.fps));

  const preferredMimes =
    config.format === 'mp4'
      ? ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
      : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

  const mimeType =
    typeof MediaRecorder !== 'undefined'
      ? preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
      : '';

  if (!mimeType) {
    throw new Error('当前浏览器不支持此视频编码');
  }

  const stream = recCanvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 6_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  recorder.start();
  const frameDurationMs = Math.max(16, Math.round(1000 / fps));

  for (let i = 0; i < targetFrames.length; i++) {
    const c = await renderFrameForExport(targetFrames[i], outW, outH);
    recCtx.clearRect(0, 0, outW, outH);
    if (config.format === 'mp4') {
      recCtx.fillStyle = '#FFFFFF';
      recCtx.fillRect(0, 0, outW, outH);
    }
    recCtx.drawImage(c, 0, 0);
    onProgress(Math.round(((i + 1) / targetFrames.length) * 90));
    await new Promise((r) => setTimeout(r, frameDurationMs));
  }

  recorder.stop();
  await stopped;
  onProgress(100);

  const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
  return {
    blob: new Blob(chunks, { type: mimeType }),
    filename: `${prefix}.${ext}`,
    durationMs: Math.round(performance.now() - startedAt),
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
