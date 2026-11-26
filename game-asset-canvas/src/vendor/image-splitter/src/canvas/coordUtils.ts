import type { Rect, ResizeHandle, Slice, ViewportState } from '../types/editor';
import { pointInPolygon } from './polyGeometry';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

export function clampZoom(scale: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, scale));
}

export function screenToImage(
  screenX: number,
  screenY: number,
  viewport: ViewportState
): { x: number; y: number } {
  return {
    x: (screenX - viewport.panX) / viewport.scale,
    y: (screenY - viewport.panY) / viewport.scale,
  };
}

export function imageToScreen(
  imgX: number,
  imgY: number,
  viewport: ViewportState
): { x: number; y: number } {
  return {
    x: imgX * viewport.scale + viewport.panX,
    y: imgY * viewport.scale + viewport.panY,
  };
}

export function zoomAtPoint(
  viewport: ViewportState,
  cursorScreenX: number,
  cursorScreenY: number,
  nextScaleRaw: number
): ViewportState {
  const nextScale = clampZoom(nextScaleRaw);
  const imgPt = screenToImage(cursorScreenX, cursorScreenY, viewport);
  return {
    scale: nextScale,
    panX: cursorScreenX - imgPt.x * nextScale,
    panY: cursorScreenY - imgPt.y * nextScale,
  };
}

export function fitImageToStage(
  imgW: number,
  imgH: number,
  stageW: number,
  stageH: number,
  padding = 48
): ViewportState {
  if (imgW <= 0 || imgH <= 0 || stageW <= 0 || stageH <= 0) {
    return { scale: 1, panX: 24, panY: 24 };
  }
  const availW = Math.max(64, stageW - padding * 2);
  const availH = Math.max(64, stageH - padding * 2);
  const scale = clampZoom(Math.min(availW / imgW, availH / imgH, 2));
  return {
    scale,
    panX: Math.round((stageW - imgW * scale) / 2),
    panY: Math.round((stageH - imgH * scale) / 2),
  };
}

export function zoomOriginalCenter(
  imgW: number,
  imgH: number,
  stageW: number,
  stageH: number
): ViewportState {
  return {
    scale: 1,
    panX: Math.round((stageW - imgW) / 2),
    panY: Math.round((stageH - imgH) / 2),
  };
}

export function focusRectInStage(
  rect: Rect,
  stageW: number,
  stageH: number
): ViewportState {
  const pad = 96;
  const availW = Math.max(80, stageW - pad * 2);
  const availH = Math.max(80, stageH - pad * 2);
  const targetScale = clampZoom(Math.min(availW / Math.max(1, rect.w), availH / Math.max(1, rect.h), 4));
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  return {
    scale: targetScale,
    panX: Math.round(stageW / 2 - cx * targetScale),
    panY: Math.round(stageH / 2 - cy * targetScale),
  };
}

export function getHandlePositions(rect: Rect): Record<ResizeHandle, { x: number; y: number }> {
  const mx = rect.x + rect.w / 2;
  const my = rect.y + rect.h / 2;
  const r = rect.x + rect.w;
  const b = rect.y + rect.h;
  return {
    nw: { x: rect.x, y: rect.y },
    n: { x: mx, y: rect.y },
    ne: { x: r, y: rect.y },
    e: { x: r, y: my },
    se: { x: r, y: b },
    s: { x: mx, y: b },
    sw: { x: rect.x, y: b },
    w: { x: rect.x, y: my },
  };
}

export function hitTestResizeHandle(
  screenX: number,
  screenY: number,
  rect: Rect,
  viewport: ViewportState,
  hitRadiusPx = 7
): ResizeHandle | null {
  const handles = getHandlePositions(rect);
  const order: ResizeHandle[] = ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'];
  for (const key of order) {
    const pt = imageToScreen(handles[key].x, handles[key].y, viewport);
    if (Math.abs(screenX - pt.x) <= hitRadiusPx && Math.abs(screenY - pt.y) <= hitRadiusPx) {
      return key;
    }
  }
  return null;
}

export function hitTestSlice(imgX: number, imgY: number, slices: Slice[]): Slice | null {
  for (let i = slices.length - 1; i >= 0; i--) {
    const s = slices[i];
    if (imgX >= s.x && imgX <= s.x + s.w && imgY >= s.y && imgY <= s.y + s.h) {
      // 多边形切片在 bbox 命中后再做精确的点在多边形内测试，
      // 避免 hover/点选高亮到多边形外的透明区域；矩形切片不受影响。
      if (s.points && s.points.length >= 3) {
        if (pointInPolygon(imgX, imgY, s.points)) {
          return s;
        }
        continue;
      }
      return s;
    }
  }
  return null;
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
