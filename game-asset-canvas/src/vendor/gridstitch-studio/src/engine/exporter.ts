import type {
  AtlasJSON,
  CutoutConfig,
  ExportFormat,
  Frame,
  GridConfig,
} from '../types';
import type {
  ExportWorkerRequest,
  ExportWorkerResponse,
  SerializedFrame,
} from './exportWorker';
import { processFramePixels } from './imageOps';
import {
  buildAtlasJSON,
  computeGridLayout,
  drawGridStrokeLines,
} from './layout';

export const MAX_EXPORT_DIM = 16384;

export interface ExportOptions {
  format: ExportFormat;
  quality?: number;
  filenameTemplate?: string;
  presetName?: string;
}

export interface ExportResult {
  blob: Blob;
  atlas: AtlasJSON;
  imageName: string;
  jsonName: string;
  width: number;
  height: number;
}

function formatToMime(format: ExportFormat): string {
  if (format === 'jpeg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  return 'image/png';
}

export function formatToExtension(format: ExportFormat): string {
  if (format === 'jpeg') return 'jpg';
  return format;
}

function makeTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function sanitizeFilename(name: string): string {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function formatExportFilename(
  template: string,
  presetName: string,
  cols: number,
  rows: number,
  ext: string,
): string {
  const cleanExt = ext.replace(/^\./, '').toLowerCase() || 'png';
  const safePreset = sanitizeFilename(presetName || 'gridstitch') || 'gridstitch';
  const rawTemplate =
    (template || '').trim() || '{preset}_{cols}x{rows}_{timestamp}';
  const ts = makeTimestamp();

  const replaced = rawTemplate
    .replace(/\{preset\}|\{预设名\}/g, safePreset)
    .replace(/\{cols\}|\{列\}/g, String(cols))
    .replace(/\{rows\}|\{行\}/g, String(rows))
    .replace(/\{timestamp\}|\{时间戳\}/g, ts);

  let base = sanitizeFilename(replaced) || `gridstitch_${cols}x${rows}_${ts}`;
  const suffix = `.${cleanExt}`;
  if (base.toLowerCase().endsWith(suffix)) {
    return base;
  }
  // Strip another known image extension if user typed one
  base = base.replace(/\.(png|jpe?g|webp)$/i, '');
  return `${base}${suffix}`;
}

export function estimateExportSizeBytes(
  width: number,
  height: number,
  format: ExportFormat,
  quality = 0.9,
): number {
  if (width <= 0 || height <= 0) return 0;
  const pixels = width * height;
  const q = Math.max(0.1, Math.min(1, quality));
  if (format === 'png') {
    return Math.round(pixels * 1.35);
  }
  if (format === 'jpeg') {
    return Math.round(pixels * (0.1 + 0.55 * q));
  }
  // webp
  return Math.round(pixels * (0.07 + 0.36 * q));
}

function serializeFramesForWorker(frames: Frame[]): SerializedFrame[] {
  return frames
    .filter((f) => !f.excluded)
    .map((f) => {
      // Copy pixel buffer so we never detach main-thread ImageData memory
      const copy = new Uint8ClampedArray(f.imageData.data.length);
      copy.set(f.imageData.data);
      return {
        id: f.id,
        uploadIndex: f.uploadIndex,
        source: f.source,
        width: f.width,
        height: f.height,
        buffer: copy.buffer,
        crop: f.crop,
        excluded: f.excluded,
        transforms: f.transforms,
        cacheKey: f.cacheKey,
        gridPos: f.gridPos,
      };
    });
}

function runWorkerExport(
  frames: Frame[],
  grid: GridConfig,
  cutout: CutoutConfig,
  format: ExportFormat,
  quality: number,
  onProgress?: (progress: number) => void,
): Promise<{
  blob: Blob;
  processedDims: Map<string, { width: number; height: number }>;
}> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./exportWorker.ts', import.meta.url), {
      type: 'module',
    });

    const cleanup = () => {
      worker.terminate();
    };

    worker.onmessage = (event: MessageEvent<ExportWorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress?.(msg.progress);
      } else if (msg.type === 'done') {
        cleanup();
        resolve({
          blob: msg.blob,
          processedDims: new Map(msg.processedDims),
        });
      } else if (msg.type === 'error') {
        cleanup();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || '导出 Worker 执行异常'));
    };

    const serialized = serializeFramesForWorker(frames);
    const transfers = serialized.map((sf) => sf.buffer);
    const request: ExportWorkerRequest = {
      frames: serialized,
      grid,
      cutout,
      format,
      quality,
    };
    worker.postMessage(request, transfers);
  });
}

function yieldMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function runMainThreadExport(
  frames: Frame[],
  grid: GridConfig,
  cutout: CutoutConfig,
  format: ExportFormat,
  quality: number,
  onProgress?: (progress: number) => void,
): Promise<{
  blob: Blob;
  processedDims: Map<string, { width: number; height: number }>;
}> {
  const active = frames.filter((f) => !f.excluded);
  if (active.length === 0) {
    throw new Error('没有可导出的有效帧');
  }

  const processedMap = new Map<string, ImageData>();
  const dimsMap = new Map<string, { width: number; height: number }>();

  for (let i = 0; i < active.length; i++) {
    const f = active[i];
    const px = processFramePixels(f, grid, cutout);
    processedMap.set(f.id, px);
    dimsMap.set(f.id, { width: px.width, height: px.height });
    onProgress?.(Math.round(((i + 1) / active.length) * 45));
    if (i % 4 === 3) {
      await yieldMainThread();
    }
  }

  const layout = computeGridLayout(active, grid, dimsMap);
  if (
    layout.totalWidth > MAX_EXPORT_DIM ||
    layout.totalHeight > MAX_EXPORT_DIM
  ) {
    throw new Error(
      `导出尺寸 (${layout.totalWidth}×${layout.totalHeight}) 超过最大限制 ${MAX_EXPORT_DIM}×${MAX_EXPORT_DIM} px，请减少列数或调整单元格尺寸。`,
    );
  }

  const canvas = document.createElement('canvas');
  canvas.width = layout.totalWidth;
  canvas.height = layout.totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法初始化导出画布');
  }

  if (format === 'jpeg' && grid.background === 'transparent') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, layout.totalWidth, layout.totalHeight);
  } else if (grid.background !== 'transparent') {
    ctx.fillStyle = grid.background;
    ctx.fillRect(0, 0, layout.totalWidth, layout.totalHeight);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const scratch = document.createElement('canvas');
  const scratchCtx = scratch.getContext('2d');
  if (!scratchCtx) {
    throw new Error('无法初始化临时画布');
  }

  for (let i = 0; i < layout.placed.length; i++) {
    const p = layout.placed[i];
    const px = processedMap.get(p.frame.id);
    if (!px) continue;
    if (scratch.width !== px.width || scratch.height !== px.height) {
      scratch.width = px.width;
      scratch.height = px.height;
    } else {
      scratchCtx.clearRect(0, 0, scratch.width, scratch.height);
    }
    scratchCtx.putImageData(px, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.cellX, p.cellY, p.cellW, p.cellH);
    ctx.clip();
    ctx.drawImage(scratch, p.drawX, p.drawY, p.drawW, p.drawH);
    ctx.restore();
    onProgress?.(45 + Math.round(((i + 1) / layout.placed.length) * 45));
    if (i % 4 === 3) {
      await yieldMainThread();
    }
  }

  drawGridStrokeLines(ctx, layout.slots, grid);

  const mime = formatToMime(format);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error('画布导出为图片失败'));
        }
      },
      mime,
      format === 'png' ? undefined : quality,
    );
  });

  onProgress?.(100);
  return { blob, processedDims: dimsMap };
}

export async function exportCompositeImage(
  frames: Frame[],
  grid: GridConfig,
  cutout: CutoutConfig,
  options: ExportOptions,
  onProgress?: (progress: number) => void,
): Promise<ExportResult> {
  const active = frames.filter((f) => !f.excluded);
  if (active.length === 0) {
    throw new Error('没有可导出的有效帧');
  }

  const format = options.format ?? 'png';
  const quality = Math.max(0.1, Math.min(1, options.quality ?? 0.9));
  const template = options.filenameTemplate ?? '{preset}_{cols}x{rows}_{timestamp}';
  const presetName = options.presetName ?? 'gridstitch';

  onProgress?.(0);

  let blob: Blob;
  let processedDims: Map<string, { width: number; height: number }>;

  const canUseWorker =
    typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

  if (canUseWorker) {
    try {
      const res = await runWorkerExport(
        active,
        grid,
        cutout,
        format,
        quality,
        onProgress,
      );
      blob = res.blob;
      processedDims = res.processedDims;
    } catch (err) {
      // Do not silently swallow dimension limit errors; only fallback on Worker/OffscreenCanvas failures
      if (err instanceof Error && err.message.includes('超过最大限制')) {
        throw err;
      }
      const res = await runMainThreadExport(
        active,
        grid,
        cutout,
        format,
        quality,
        onProgress,
      );
      blob = res.blob;
      processedDims = res.processedDims;
    }
  } else {
    const res = await runMainThreadExport(
      active,
      grid,
      cutout,
      format,
      quality,
      onProgress,
    );
    blob = res.blob;
    processedDims = res.processedDims;
  }

  const layout = computeGridLayout(active, grid, processedDims);
  const ext = formatToExtension(format);
  const imageName = formatExportFilename(
    template,
    presetName,
    layout.columns,
    layout.rows,
    ext,
  );
  const jsonName = imageName.replace(/\.[^.]+$/, '') + '.json';
  const atlas = buildAtlasJSON(imageName, layout, grid);

  return {
    blob,
    atlas,
    imageName,
    jsonName,
    width: layout.totalWidth,
    height: layout.totalHeight,
  };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
