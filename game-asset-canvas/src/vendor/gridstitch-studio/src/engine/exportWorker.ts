import type {
  CutoutConfig,
  ExportFormat,
  Frame,
  GridConfig,
} from '../types';
import { createImageData, processFramePixels } from './imageOps';
import { computeGridLayout, drawGridStrokeLines } from './layout';

export const WORKER_MAX_EXPORT_DIM = 16384;

export interface SerializedFrame {
  id: string;
  uploadIndex: number;
  source: Frame['source'];
  width: number;
  height: number;
  buffer: ArrayBuffer;
  crop?: Frame['crop'];
  excluded: boolean;
  transforms: Frame['transforms'];
  cacheKey: string;
  gridPos?: Frame['gridPos'];
}

export interface ExportWorkerRequest {
  frames: SerializedFrame[];
  grid: GridConfig;
  cutout: CutoutConfig;
  format: ExportFormat;
  quality: number;
}

export type ExportWorkerResponse =
  | { type: 'progress'; progress: number }
  | {
      type: 'done';
      blob: Blob;
      processedDims: Array<[string, { width: number; height: number }]>;
      totalWidth: number;
      totalHeight: number;
    }
  | { type: 'error'; message: string };

interface MinimalWorkerScope {
  onmessage: ((ev: MessageEvent<ExportWorkerRequest>) => void) | null;
  postMessage: (msg: ExportWorkerResponse) => void;
}

const workerScope = self as unknown as MinimalWorkerScope;

function formatToMime(format: ExportFormat): string {
  if (format === 'jpeg') return 'image/jpeg';
  if (format === 'webp') return 'image/webp';
  return 'image/png';
}

workerScope.onmessage = async (event: MessageEvent<ExportWorkerRequest>) => {
  try {
    const { frames: serialized, grid, cutout, format, quality } = event.data;

    if (typeof OffscreenCanvas === 'undefined') {
      workerScope.postMessage({
        type: 'error',
        message: 'OffscreenCanvas unavailable in worker',
      });
      return;
    }

    const activeSerialized = serialized.filter((f) => !f.excluded);
    if (activeSerialized.length === 0) {
      workerScope.postMessage({
        type: 'error',
        message: '没有可导出的有效帧',
      });
      return;
    }

    const frames: Frame[] = activeSerialized.map((sf) => ({
      id: sf.id,
      uploadIndex: sf.uploadIndex,
      source: sf.source,
      width: sf.width,
      height: sf.height,
      imageData: createImageData(
        new Uint8ClampedArray(sf.buffer),
        sf.width,
        sf.height,
      ),
      crop: sf.crop,
      excluded: sf.excluded,
      transforms: sf.transforms,
      cacheKey: sf.cacheKey,
      gridPos: sf.gridPos,
    }));

    const processedMap = new Map<string, ImageData>();
    const dimsMap = new Map<string, { width: number; height: number }>();

    for (let i = 0; i < frames.length; i++) {
      const frame = frames[i];
      const px = processFramePixels(frame, grid, cutout);
      processedMap.set(frame.id, px);
      dimsMap.set(frame.id, { width: px.width, height: px.height });
      const pct = Math.round(((i + 1) / frames.length) * 45);
      workerScope.postMessage({ type: 'progress', progress: pct });
    }

    const layout = computeGridLayout(frames, grid, dimsMap);
    if (
      layout.totalWidth > WORKER_MAX_EXPORT_DIM ||
      layout.totalHeight > WORKER_MAX_EXPORT_DIM
    ) {
      workerScope.postMessage({
        type: 'error',
        message: `导出尺寸 (${layout.totalWidth}×${layout.totalHeight}) 超过最大限制 ${WORKER_MAX_EXPORT_DIM}×${WORKER_MAX_EXPORT_DIM} px，请减少列数或调整单元格尺寸。`,
      });
      return;
    }

    const canvas = new OffscreenCanvas(layout.totalWidth, layout.totalHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      workerScope.postMessage({
        type: 'error',
        message: '无法初始化导出画布上下文',
      });
      return;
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

    const scratch = new OffscreenCanvas(1, 1);
    const scratchCtx = scratch.getContext('2d');
    if (!scratchCtx) {
      workerScope.postMessage({
        type: 'error',
        message: '无法初始化临时渲染画布',
      });
      return;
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

      const pct = 45 + Math.round(((i + 1) / layout.placed.length) * 45);
      workerScope.postMessage({ type: 'progress', progress: pct });
    }

    drawGridStrokeLines(ctx, layout.slots, grid);

    const mime = formatToMime(format);
    const blob = await canvas.convertToBlob({
      type: mime,
      quality: format === 'png' ? undefined : quality,
    });

    workerScope.postMessage({ type: 'progress', progress: 100 });
    workerScope.postMessage({
      type: 'done',
      blob,
      processedDims: Array.from(dimsMap.entries()),
      totalWidth: layout.totalWidth,
      totalHeight: layout.totalHeight,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '导出合成失败';
    workerScope.postMessage({ type: 'error', message });
  }
};
