import { zipSync } from 'fflate';
import type { ExportOptions, ExportProgress, FileTab, Slice } from '../types/editor';
import { buildUniqueFileNames, filterSlices, sanitizeFileName } from '../slices/sliceOps';
import { buildGroupFolderNames } from '../slices/sliceGroups';

export function resolveTabExportSlices(tab: FileTab, scope: ExportOptions['scope']): Slice[] {
  if (scope === 'all') return tab.slices;
  if (scope === 'included') return tab.slices.filter((s) => s.included);
  return filterSlices(tab.slices, tab.typeFilter, tab.searchQuery);
}

/**
 * 把切片内容绘制到新画布：
 * - 矩形切片：直接按 bbox 拷贝原图区域（原有行为不变）；
 * - 多边形切片（points ≥ 3）：画布尺寸 = bbox，顶点平移 (-bbox.x, -bbox.y) 构建
 *   Path2D 并 ctx.clip，clip 后拷贝原图区域，多边形外保持全透明（PNG alpha）。
 */
function drawSliceToCanvas(img: HTMLImageElement, slice: Slice): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(slice.w));
  canvas.height = Math.max(1, Math.round(slice.h));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画布上下文不可用');
  const sx = Math.round(slice.x);
  const sy = Math.round(slice.y);
  const sw = Math.max(1, Math.round(slice.w));
  const sh = Math.max(1, Math.round(slice.h));
  if (slice.points && slice.points.length >= 3) {
    const path = new Path2D();
    slice.points.forEach((p, i) => {
      const px = Math.round(p.x) - sx;
      const py = Math.round(p.y) - sy;
      if (i === 0) {
        path.moveTo(px, py);
      } else {
        path.lineTo(px, py);
      }
    });
    path.closePath();
    ctx.save();
    ctx.clip(path);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  } else {
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

export async function renderSliceToPngBytes(
  img: HTMLImageElement,
  slice: Slice
): Promise<Uint8Array> {
  const canvas = drawSliceToCanvas(img, slice);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('切片导出失败'))), 'image/png');
  });
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadSingleSlicePng(
  img: HTMLImageElement,
  slice: Slice
): Promise<void> {
  const bytes = await renderSliceToPngBytes(img, slice);
  const cleanName = `${sanitizeFileName(slice.name, 'slice')}.png`;
  triggerBlobDownload(new Blob([bytes.buffer as ArrayBuffer], { type: 'image/png' }), cleanName);
}

function stripExt(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '') || fileName;
}

/** ZIP 内的条目路径：多文件时带文件目录；切片所在分组再套一层分组目录，未分组切片放在其上层 */
export function buildZipEntryPath(
  folderName: string | undefined,
  groupFolder: string | undefined,
  fileName: string
): string {
  return [folderName, groupFolder, fileName].filter(Boolean).join('/');
}

export async function runBatchExport(params: {
  tabs: FileTab[];
  imageMap: Map<string, HTMLImageElement>;
  options: ExportOptions;
  signal: AbortSignal;
  onProgress: (p: ExportProgress) => void;
}): Promise<{ exportedCount: number; cancelled: boolean }> {
  const { tabs, imageMap, options, signal, onProgress } = params;

  const jobs: Array<{
    tab: FileTab;
    img: HTMLImageElement;
    slices: Slice[];
    folderName: string;
  }> = [];

  const rawFolderNames = tabs.map((t) => stripExt(t.fileName));
  const uniqueFolderNames = buildUniqueFileNames(rawFolderNames, '');

  for (let i = 0; i < tabs.length; i++) {
    const tab = tabs[i];
    const img = imageMap.get(tab.imageId);
    if (!img) continue;
    const slices = resolveTabExportSlices(tab, options.scope);
    if (slices.length > 0) {
      jobs.push({ tab, img, slices, folderName: uniqueFolderNames[i] });
    }
  }

  const total = jobs.reduce((acc, j) => acc + j.slices.length, 0);
  if (total === 0) {
    onProgress({ completed: 0, total: 0, running: false });
    return { exportedCount: 0, cancelled: false };
  }

  onProgress({ completed: 0, total, running: true });
  const multiTab = jobs.length > 1;
  const zipEntries: Record<string, Uint8Array> = {};
  let completed = 0;

  for (const job of jobs) {
    const fileNames = buildUniqueFileNames(
      job.slices.map((s) => s.name),
      '.png'
    );
    const folderByGroup = buildGroupFolderNames(job.slices);

    for (let i = 0; i < job.slices.length; i++) {
      if (signal.aborted) {
        onProgress({ completed, total, running: false });
        return { exportedCount: completed, cancelled: true };
      }

      const slice = job.slices[i];
      const pngBytes = await renderSliceToPngBytes(job.img, slice);
      const entryName = buildZipEntryPath(
        multiTab ? job.folderName : undefined,
        slice.groupId ? folderByGroup.get(slice.groupId) : undefined,
        fileNames[i]
      );

      if (options.format === 'zip') {
        zipEntries[entryName] = pngBytes;
      } else {
        const dlName = multiTab ? `${job.folderName}_${fileNames[i]}` : fileNames[i];
        triggerBlobDownload(new Blob([pngBytes.buffer as ArrayBuffer], { type: 'image/png' }), dlName);
      }

      completed += 1;
      onProgress({ completed, total, running: true });
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  if (signal.aborted) {
    onProgress({ completed, total, running: false });
    return { exportedCount: completed, cancelled: true };
  }

  if (options.format === 'zip') {
    const zipped = zipSync(zipEntries, { level: 6 });
    const zipBase =
      jobs.length === 1 ? sanitizeFileName(stripExt(jobs[0].tab.fileName), 'slices') : 'all_slices';
    triggerBlobDownload(
      new Blob([zipped.buffer as ArrayBuffer], { type: 'application/zip' }),
      `${zipBase}_slices.zip`
    );
  }

  onProgress({ completed, total, running: false });
  return { exportedCount: completed, cancelled: false };
}

export function renderSliceToDataUrl(img: HTMLImageElement, slice: Slice): string {
  const canvas = drawSliceToCanvas(img, slice);
  return canvas.toDataURL('image/png');
}

export async function collectHostExportImages(params: {
  tabs: FileTab[];
  imageMap: Map<string, HTMLImageElement>;
  onProgress?: (completed: number, total: number) => void;
}): Promise<
  Array<{
    dataUrl: string;
    fileName: string;
    /** 切片在原图（自然像素）中的位置与尺寸：宿主可据此做原位摆放 */
    box?: { x: number; y: number; w: number; h: number };
    /** 原图自然尺寸（供宿主换算缩放比例） */
    imageWidth?: number;
    imageHeight?: number;
  }>
> {
  const { tabs, imageMap, onProgress } = params;
  const jobs = tabs
    .map((tab) => {
      const img = imageMap.get(tab.imageId);
      const slices = resolveTabExportSlices(tab, 'all');
      return img && slices.length > 0 ? { tab, img, slices } : null;
    })
    .filter((j): j is { tab: FileTab; img: HTMLImageElement; slices: Slice[] } => j !== null);

  const total = jobs.reduce((acc, j) => acc + j.slices.length, 0);
  if (total === 0) return [];

  const multiTab = jobs.length > 1;
  const folderNames = buildUniqueFileNames(
    jobs.map((j) => j.tab.fileName.replace(/\.[^.]+$/, '') || j.tab.fileName),
    ''
  );

  const out: Array<{
    dataUrl: string;
    fileName: string;
    box?: { x: number; y: number; w: number; h: number };
    imageWidth?: number;
    imageHeight?: number;
  }> = [];
  let completed = 0;
  for (let j = 0; j < jobs.length; j++) {
    const { img, slices } = jobs[j];
    const fileNames = buildUniqueFileNames(
      slices.map((s) => s.name),
      '.png'
    );
    for (let i = 0; i < slices.length; i++) {
      out.push({
        dataUrl: renderSliceToDataUrl(img, slices[i]),
        fileName: multiTab ? `${folderNames[j]}_${fileNames[i]}` : fileNames[i],
        box: {
          x: Math.round(slices[i].x),
          y: Math.round(slices[i].y),
          w: Math.round(slices[i].w),
          h: Math.round(slices[i].h),
        },
        imageWidth: img.naturalWidth,
        imageHeight: img.naturalHeight,
      });
      completed += 1;
      onProgress?.(completed, total);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return out;
}
