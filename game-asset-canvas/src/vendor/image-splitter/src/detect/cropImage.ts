import type { GridParams, Rect, Slice } from '../types/editor';
import { MIN_SLICE_SIZE } from '../slices/sliceOps';
import { polygonBBox, sutherlandHodgmanClip } from '../canvas/polyGeometry';

/**
 * Translates and clips existing slices after cropping the image to `cropRect`,
 * ensuring remaining slices stay accurately aligned to cropped pixels.
 * 多边形切片先做 Sutherland-Hodgman 顶点级裁剪，再平移到新画布坐标系；
 * 裁剪后不足 3 个顶点或 bbox 过小的切片被丢弃（与矩形切片同一语义）。
 */
export function translateSlicesAfterCrop(slices: Slice[], cropRect: Rect): Slice[] {
  const result: Slice[] = [];
  for (const s of slices) {
    if (s.points && s.points.length >= 3) {
      // Math.round 可能把 -1e-9 之类的浮点残差归为 -0，`|| 0` 统一为正零。
      const clipped = sutherlandHodgmanClip(s.points, cropRect).map((p) => ({
        x: Math.round(p.x - cropRect.x) || 0,
        y: Math.round(p.y - cropRect.y) || 0,
      }));
      if (clipped.length < 3) continue;
      const bbox = polygonBBox(clipped);
      if (bbox.w < MIN_SLICE_SIZE || bbox.h < MIN_SLICE_SIZE) continue;
      result.push({ ...s, ...bbox, points: clipped });
      continue;
    }
    const interLeft = Math.max(cropRect.x, s.x);
    const interTop = Math.max(cropRect.y, s.y);
    const interRight = Math.min(cropRect.x + cropRect.w, s.x + s.w);
    const interBottom = Math.min(cropRect.y + cropRect.h, s.y + s.h);

    const nw = interRight - interLeft;
    const nh = interBottom - interTop;
    if (nw >= MIN_SLICE_SIZE && nh >= MIN_SLICE_SIZE) {
      result.push({
        ...s,
        x: interLeft - cropRect.x,
        y: interTop - cropRect.y,
        w: nw,
        h: nh,
      });
    }
  }
  return result;
}

export function translateGridAfterCrop(grid: GridParams, cropRect: Rect): GridParams {
  const colGuides = grid.colGuides
    .map((x) => x - cropRect.x)
    .filter((x) => x > 1 && x < cropRect.w - 1);
  const rowGuides = grid.rowGuides
    .map((y) => y - cropRect.y)
    .filter((y) => y > 1 && y < cropRect.h - 1);
  return {
    ...grid,
    cols: colGuides.length + 1,
    rows: rowGuides.length + 1,
    colGuides,
    rowGuides,
  };
}
