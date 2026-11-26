import type { Rect } from '../types/editor';
import { MAX_FILE_SIZE_BYTES } from './fileModel';

const SUPPORTED_EXT_RE = /\.(png|jpe?g|webp|bmp|gif)$/i;
const SUPPORTED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/bmp',
  'image/x-ms-bmp',
  'image/gif',
]);

export interface LoadedImageRecord {
  imageId: string;
  blob: Blob;
  element: HTMLImageElement;
  width: number;
  height: number;
  thumbnailUrl: string;
}

export function decodeBlobToImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        reject(new Error('图片尺寸无效'));
        return;
      }
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片已损坏或格式不支持'));
    };
    img.src = url;
  });
}

export function makeSmallThumbnail(img: HTMLImageElement, maxSide = 56): string {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(img, 0, 0, w, h);
  }
  return canvas.toDataURL('image/png');
}

function normalizeFirstFrameBlob(img: HTMLImageElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('无法初始化画布上下文'));
      return;
    }
    ctx.drawImage(img, 0, 0);
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('生成图片缓存失败'));
    }, 'image/png');
  });
}

export async function readImageFile(
  file: File
): Promise<{ ok: true; record: LoadedImageRecord } | { ok: false; reason: string }> {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return { ok: false, reason: `${file.name} 超过 50MB 上限，已跳过` };
  }
  if (file.size === 0) {
    return { ok: false, reason: `${file.name} 为空文件，已跳过` };
  }
  if (file.type && !SUPPORTED_MIMES.has(file.type) && !SUPPORTED_EXT_RE.test(file.name)) {
    return { ok: false, reason: `${file.name} 格式不支持，已跳过` };
  }

  try {
    let img = await decodeBlobToImage(file);
    let finalBlob: Blob = file;
    if (file.type === 'image/gif' || /\.gif$/i.test(file.name)) {
      finalBlob = await normalizeFirstFrameBlob(img);
      img = await decodeBlobToImage(finalBlob);
    }
    const imageId = `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    return {
      ok: true,
      record: {
        imageId,
        blob: finalBlob,
        element: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        thumbnailUrl: makeSmallThumbnail(img),
      },
    };
  } catch {
    return { ok: false, reason: `${file.name} 无法解析或已损坏，已跳过` };
  }
}

export async function cropHtmlImage(
  source: HTMLImageElement,
  rect: Rect
): Promise<LoadedImageRecord> {
  const canvas = document.createElement('canvas');
  canvas.width = rect.w;
  canvas.height = rect.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画布上下文不可用');
  ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('裁切导出失败'))), 'image/png');
  });
  const element = await decodeBlobToImage(blob);
  const imageId = `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    imageId,
    blob,
    element,
    width: element.naturalWidth,
    height: element.naturalHeight,
    thumbnailUrl: makeSmallThumbnail(element),
  };
}

export function extractImagePixels(
  img: HTMLImageElement,
  maxAnalysisDim = 1600
): { data: Uint8ClampedArray; width: number; height: number; ratioX: number; ratioY: number } {
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const scale = Math.min(1, maxAnalysisDim / Math.max(nw, nh));
  const w = Math.max(1, Math.round(nw * scale));
  const h = Math.max(1, Math.round(nh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { data: new Uint8ClampedArray(0), width: 0, height: 0, ratioX: 1, ratioY: 1 };
  }
  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);
  return {
    data: imageData.data,
    width: w,
    height: h,
    ratioX: nw / w,
    ratioY: nh / h,
  };
}

export function extractFullImageRgba(img: HTMLImageElement): {
  data: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const w = Math.max(1, img.naturalWidth);
  const h = Math.max(1, img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { data: new Uint8ClampedArray(0), width: 0, height: 0 };
  ctx.drawImage(img, 0, 0, w, h);
  return { data: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
}

export async function encodeRgbaToImageRecord(
  data: Uint8ClampedArray,
  width: number,
  height: number
): Promise<LoadedImageRecord> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画布上下文不可用');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('二次扣图缓存生成失败'))), 'image/png');
  });
  const element = await decodeBlobToImage(blob);
  const imageId = `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    imageId,
    blob,
    element,
    width: element.naturalWidth,
    height: element.naturalHeight,
    thumbnailUrl: makeSmallThumbnail(element),
  };
}

export function pickPixelColor(
  img: HTMLImageElement,
  imgX: number,
  imgY: number
): [number, number, number] {
  const x = Math.max(0, Math.min(img.naturalWidth - 1, Math.floor(imgX)));
  const y = Math.max(0, Math.min(img.naturalHeight - 1, Math.floor(imgY)));
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [255, 255, 255];
  ctx.drawImage(img, x, y, 1, 1, 0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}

/**
 * Builds deterministic offline demo images (1 transparent UI atlas + 1 4-frame sprite strip)
 * so users can immediately explore manual slicing, auto-detection, and sprite animation.
 */
export async function createDemoFiles(): Promise<File[]> {
  const uiCanvas = document.createElement('canvas');
  uiCanvas.width = 640;
  uiCanvas.height = 400;
  const uctx = uiCanvas.getContext('2d')!;
  uctx.clearRect(0, 0, 640, 400);

  const cards = [
    { x: 36, y: 36, w: 160, h: 56, fill: '#2563eb', label: 'START' },
    { x: 236, y: 36, w: 160, h: 56, fill: '#0f172a', label: 'OPTIONS' },
    { x: 436, y: 36, w: 160, h: 56, fill: '#dc2626', label: 'EXIT' },
    { x: 48, y: 140, w: 96, h: 96, fill: '#0ea5e9', label: 'SHIELD' },
    { x: 188, y: 140, w: 96, h: 96, fill: '#16a34a', label: 'POTION' },
    { x: 328, y: 140, w: 96, h: 96, fill: '#d97706', label: 'COIN' },
    { x: 468, y: 140, w: 120, h: 96, fill: '#4f46e5', label: 'CHEST' },
    { x: 48, y: 280, w: 540, h: 80, fill: '#1e293b', label: 'DIALOG_PANEL' },
  ];

  for (const c of cards) {
    uctx.fillStyle = c.fill;
    uctx.beginPath();
    uctx.roundRect(c.x, c.y, c.w, c.h, 10);
    uctx.fill();
    uctx.strokeStyle = '#ffffff';
    uctx.lineWidth = 3;
    uctx.stroke();
    uctx.fillStyle = '#ffffff';
    uctx.font = 'bold 15px sans-serif';
    uctx.textAlign = 'center';
    uctx.textBaseline = 'middle';
    uctx.fillText(c.label, c.x + c.w / 2, c.y + c.h / 2);
  }

  const spriteCanvas = document.createElement('canvas');
  spriteCanvas.width = 512;
  spriteCanvas.height = 128;
  const sctx = spriteCanvas.getContext('2d')!;
  sctx.clearRect(0, 0, 512, 128);
  const offsets = [0, -10, -18, -8];
  for (let i = 0; i < 4; i++) {
    const cx = i * 128 + 64;
    const cy = 72 + offsets[i];
    sctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
    sctx.beginPath();
    sctx.ellipse(cx, 108, 26 - Math.abs(offsets[i]) * 0.4, 7, 0, 0, Math.PI * 2);
    sctx.fill();

    sctx.fillStyle = '#2563eb';
    sctx.beginPath();
    sctx.arc(cx, cy, 28, 0, Math.PI * 2);
    sctx.fill();

    sctx.fillStyle = '#ffffff';
    sctx.beginPath();
    sctx.arc(cx - 8, cy - 5, 5, 0, Math.PI * 2);
    sctx.arc(cx + 10, cy - 5, 5, 0, Math.PI * 2);
    sctx.fill();
  }

  const toFile = (canvas: HTMLCanvasElement, name: string): Promise<File> =>
    new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error('Failed to create demo blob'));
        resolve(new File([blob], name, { type: 'image/png' }));
      }, 'image/png');
    });

  return Promise.all([
    toFile(uiCanvas, 'ui_kit_atlas.png'),
    toFile(spriteCanvas, 'character_jump_sheet.png'),
  ]);
}
