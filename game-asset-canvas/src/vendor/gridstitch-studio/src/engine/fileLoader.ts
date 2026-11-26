import type { Frame } from '../types';
import { checkVideoSupport } from './videoExtractor';

export const MAX_FILE_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB
export const MAX_FRAMES = 512;
const MAX_VIDEO_POSTER_DIM = 1920;

export interface LoadImageResult {
  frames: Frame[];
  warnings: string[];
  errors: string[];
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);
const IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov']);
const VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

function getExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function makeUid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `frame_${crypto.randomUUID()}`;
  }
  return `frame_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Natural filename comparison: sorts embedded numeric runs numerically (`img2` before `img10`).
 */
export function naturalCompare(a: string, b: string): number {
  const chunkRe = /(\d+|\D+)/g;
  const partsA = a.match(chunkRe) ?? [];
  const partsB = b.match(chunkRe) ?? [];
  const len = Math.min(partsA.length, partsB.length);

  for (let i = 0; i < len; i++) {
    const segA = partsA[i];
    const segB = partsB[i];
    const isNumA = /^\d+$/.test(segA);
    const isNumB = /^\d+$/.test(segB);

    if (isNumA && isNumB) {
      const numA = parseInt(segA, 10);
      const numB = parseInt(segB, 10);
      if (numA !== numB) {
        return numA - numB;
      }
      if (segA.length !== segB.length) {
        return segA.length - segB.length;
      }
    } else {
      const lowA = segA.toLowerCase();
      const lowB = segB.toLowerCase();
      if (lowA !== lowB) {
        return lowA < lowB ? -1 : 1;
      }
    }
  }

  if (partsA.length !== partsB.length) {
    return partsA.length - partsB.length;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isImageFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (IMAGE_MIMES.has(mime)) return true;
  return IMAGE_EXTS.has(getExt(file.name));
}

export function isVideoFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (VIDEO_MIMES.has(mime)) return true;
  return VIDEO_EXTS.has(getExt(file.name));
}

async function decodeImageFileToImageData(file: File): Promise<ImageData> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('无法获取 2D 画布上下文');
        }
        ctx.drawImage(bitmap, 0, 0);
        return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`无法解码图片：${file.name}`));
      el.src = url;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('无法获取 2D 画布上下文');
    }
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function loadSingleImageFile(
  file: File,
  uploadIndex: number,
): Promise<{ frame?: Frame; warning?: string; error?: string }> {
  if (!isImageFile(file)) {
    return { error: `不支持的图片格式：${file.name}` };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { error: `文件 ${file.name} 超过 100 MB 上限，已跳过。` };
  }

  let warning: string | undefined;
  const isGif =
    (file.type || '').toLowerCase() === 'image/gif' ||
    getExt(file.name) === 'gif';
  if (isGif) {
    warning = `${file.name} 为 GIF 格式，已提取首帧。`;
  }

  try {
    const imageData = await decodeImageFileToImageData(file);
    const id = makeUid();
    const frame: Frame = {
      id,
      uploadIndex,
      source: {
        type: 'image',
        fileName: file.name || `image_${uploadIndex + 1}.png`,
      },
      imageData,
      width: imageData.width,
      height: imageData.height,
      excluded: false,
      transforms: {
        flipH: false,
        flipV: false,
        opacity: 100,
      },
      cacheKey: `${id}_v0`,
    };
    return { frame, warning };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : `读取图片失败：${file.name}`,
    };
  }
}

export async function loadImageFiles(
  files: File[] | FileList,
  currentCount: number,
  nextUploadIndex: number,
): Promise<LoadImageResult> {
  const list = Array.from(files).sort((a, b) =>
    naturalCompare(a.name || '', b.name || ''),
  );
  const frames: Frame[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  if (currentCount >= MAX_FRAMES) {
    errors.push(`已达到帧数上限（${MAX_FRAMES} 帧），请拆批处理。`);
    return { frames, warnings, errors };
  }

  let uploadIdx = nextUploadIndex;
  let overflowCount = 0;

  for (const file of list) {
    if (currentCount + frames.length >= MAX_FRAMES) {
      overflowCount++;
      continue;
    }

    const res = await loadSingleImageFile(file, uploadIdx);
    if (res.error) {
      errors.push(res.error);
      continue;
    }
    if (res.warning) {
      warnings.push(res.warning);
    }
    if (res.frame) {
      frames.push(res.frame);
      uploadIdx++;
    }
  }

  if (overflowCount > 0) {
    errors.push(
      `已达到 ${MAX_FRAMES} 帧上限，另有 ${overflowCount} 个文件未导入，请拆批处理。`,
    );
  }

  return { frames, warnings, errors };
}

async function decodeVideoPosterAndMeta(
  videoUrl: string,
  fileName: string,
): Promise<{ imageData: ImageData; duration: number }> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error(`视频加载超时：${fileName}`));
      }, 15000);

      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(
          new Error(
            `浏览器无法解码视频 ${fileName}，建议转换为 MP4 (H.264) 后重试。`,
          ),
        );
      };
      const cleanup = () => {
        clearTimeout(timeout);
        video.removeEventListener('loadeddata', onLoaded);
        video.removeEventListener('error', onError);
      };

      video.addEventListener('loadeddata', onLoaded, { once: true });
      video.addEventListener('error', onError, { once: true });
      video.src = videoUrl;
      video.load();
    });

    const rawW = video.videoWidth;
    const rawH = video.videoHeight;
    if (rawW <= 0 || rawH <= 0) {
      throw new Error(`视频 ${fileName} 不包含有效画面轨道。`);
    }

    let duration =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;

    // Chrome MediaRecorder / streaming WebM files often omit the EBML duration header
    // and report video.duration === Infinity until we seek past the end.
    if (!Number.isFinite(video.duration) || duration <= 0) {
      await new Promise<void>((resolve) => {
        const timeout = setTimeout(() => {
          cleanup();
          resolve();
        }, 1500);
        const onDuration = () => {
          if (Number.isFinite(video.duration) && video.duration > 0) {
            duration = video.duration;
            cleanup();
            resolve();
          }
        };
        const onSeeked = () => {
          if (Number.isFinite(video.duration) && video.duration > 0) {
            duration = video.duration;
          } else if (
            Number.isFinite(video.currentTime) &&
            video.currentTime > 0 &&
            video.currentTime < 1e6
          ) {
            duration = video.currentTime;
          }
          cleanup();
          resolve();
        };
        const cleanup = () => {
          clearTimeout(timeout);
          video.removeEventListener('durationchange', onDuration);
          video.removeEventListener('seeked', onSeeked);
        };
        video.addEventListener('durationchange', onDuration);
        video.addEventListener('seeked', onSeeked, { once: true });
        try {
          video.currentTime = 1e7;
        } catch {
          cleanup();
          resolve();
        }
      });
    }

    // Seek to a clean early poster frame (and always rewind if we just probed duration at 1e7)
    const targetTime = Math.min(0.1, duration > 0 ? duration * 0.1 : 0);
    if (Math.abs(video.currentTime - targetTime) > 0.005) {
      await new Promise<void>((resolve) => {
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
          video.currentTime = targetTime;
        } catch {
          clearTimeout(timeout);
          video.removeEventListener('seeked', onSeeked);
          resolve();
        }
      });
    }

    const scale =
      rawW > MAX_VIDEO_POSTER_DIM || rawH > MAX_VIDEO_POSTER_DIM
        ? Math.min(MAX_VIDEO_POSTER_DIM / rawW, MAX_VIDEO_POSTER_DIM / rawH)
        : 1;
    const dstW = Math.max(1, Math.round(rawW * scale));
    const dstH = Math.max(1, Math.round(rawH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('无法获取 2D 画布上下文');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(video, 0, 0, dstW, dstH);
    const imageData = ctx.getImageData(0, 0, dstW, dstH);

    return { imageData, duration };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}

export async function loadSingleVideoFile(
  file: File,
  uploadIndex: number,
): Promise<{ frame?: Frame; warning?: string; error?: string }> {
  if (!isVideoFile(file)) {
    return { error: `不支持的视频格式：${file.name}` };
  }
  if (file.size > MAX_VIDEO_BYTES) {
    return { error: `视频 ${file.name} 超过 500 MB 上限，已跳过。` };
  }
  const support = checkVideoSupport(file);
  if (!support.supported) {
    return { error: support.reason ?? `当前浏览器无法解码：${file.name}` };
  }

  const videoUrl = URL.createObjectURL(file);
  try {
    const { imageData, duration } = await decodeVideoPosterAndMeta(
      videoUrl,
      file.name,
    );
    const id = makeUid();
    const frame: Frame = {
      id,
      uploadIndex,
      source: {
        type: 'video',
        fileName: file.name || `video_${uploadIndex + 1}.mp4`,
        duration,
        videoUrl,
      },
      imageData,
      width: imageData.width,
      height: imageData.height,
      excluded: false,
      transforms: {
        flipH: false,
        flipV: false,
        opacity: 100,
      },
      cacheKey: `${id}_v0`,
    };
    return { frame };
  } catch (err) {
    URL.revokeObjectURL(videoUrl);
    return {
      error: err instanceof Error ? err.message : `读取视频失败：${file.name}`,
    };
  }
}

export async function loadVideoFiles(
  files: File[] | FileList,
  currentCount: number,
  nextUploadIndex: number,
): Promise<LoadImageResult> {
  const list = Array.from(files).sort((a, b) =>
    naturalCompare(a.name || '', b.name || ''),
  );
  const frames: Frame[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  if (currentCount >= MAX_FRAMES) {
    errors.push(`已达到网格数量上限（${MAX_FRAMES} 格），请拆批处理。`);
    return { frames, warnings, errors };
  }

  let uploadIdx = nextUploadIndex;
  let overflowCount = 0;

  for (const file of list) {
    if (currentCount + frames.length >= MAX_FRAMES) {
      overflowCount++;
      continue;
    }

    const res = await loadSingleVideoFile(file, uploadIdx);
    if (res.error) {
      errors.push(res.error);
      continue;
    }
    if (res.warning) {
      warnings.push(res.warning);
    }
    if (res.frame) {
      frames.push(res.frame);
      uploadIdx++;
    }
  }

  if (overflowCount > 0) {
    errors.push(
      `已达到 ${MAX_FRAMES} 格上限，另有 ${overflowCount} 个视频未导入，请拆批处理。`,
    );
  }

  return { frames, warnings, errors };
}

export async function loadSingleMediaFile(
  file: File,
  uploadIndex: number,
): Promise<{ frame?: Frame; warning?: string; error?: string }> {
  if (isVideoFile(file)) {
    return loadSingleVideoFile(file, uploadIndex);
  }
  return loadSingleImageFile(file, uploadIndex);
}
