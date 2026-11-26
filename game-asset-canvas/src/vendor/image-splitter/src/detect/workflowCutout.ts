import type { Rect } from '../types/editor';
import { requestHostCutout } from '../ai/aiClient';

export interface WorkflowCutoutResult {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  processedCount: number;
  failedCount: number;
  lastError: string | null;
}

function rectToDataUrl(img: HTMLImageElement, rect: Rect): string {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(rect.w));
  canvas.height = Math.max(1, Math.round(rect.h));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画布上下文不可用');
  ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

function loadDataUrlImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('抠图结果图片解析失败'));
    img.src = dataUrl;
  });
}

export async function applyWorkflowCutoutToBuffer(params: {
  img: HTMLImageElement;
  rects: Rect[];
  onProgress?: (done: number, total: number) => void;
}): Promise<WorkflowCutoutResult> {
  const { img, rects, onProgress } = params;
  const w = Math.max(1, img.naturalWidth);
  const h = Math.max(1, img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('画布上下文不可用');
  ctx.drawImage(img, 0, 0);

  let processedCount = 0;
  let failedCount = 0;
  let lastError: string | null = null;
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i];
    try {
      const inputUrl = rectToDataUrl(img, rect);
      const outcome = await requestHostCutout({ dataUrl: inputUrl });
      if (outcome.kind !== 'ok') {
        failedCount += 1;
        lastError = outcome.message;
      } else {
        const cutImg = await loadDataUrlImage(outcome.dataUrl);
        ctx.clearRect(rect.x, rect.y, rect.w, rect.h);
        ctx.drawImage(cutImg, rect.x, rect.y, rect.w, rect.h);
        processedCount += 1;
      }
    } catch (err) {
      failedCount += 1;
      lastError = err instanceof Error ? err.message : String(err);
    }
    onProgress?.(i + 1, rects.length);
  }

  const imageData = ctx.getImageData(0, 0, w, h);
  return { data: imageData.data, width: w, height: h, processedCount, failedCount, lastError };
}
