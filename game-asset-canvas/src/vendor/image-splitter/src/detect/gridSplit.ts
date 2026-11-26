import type { GridParams, Slice } from '../types/editor';
import { createSliceId } from '../slices/sliceOps';
import { rectCorners } from '../canvas/polyGeometry';

export function buildUniformGuides(totalSize: number, count: number): number[] {
  const clampedCount = Math.max(1, Math.min(20, Math.round(count)));
  const guides: number[] = [];
  for (let i = 1; i < clampedCount; i++) {
    guides.push(Math.round((totalSize * i) / clampedCount));
  }
  return guides;
}

export function createGridParams(
  width: number,
  height: number,
  rows: number,
  cols: number,
  fps = 8
): GridParams {
  const safeRows = Math.max(1, Math.min(20, Math.round(rows)));
  const safeCols = Math.max(1, Math.min(20, Math.round(cols)));
  return {
    rows: safeRows,
    cols: safeCols,
    rowGuides: buildUniformGuides(height, safeRows),
    colGuides: buildUniformGuides(width, safeCols),
    fps: Math.max(1, Math.min(60, Math.round(fps))),
  };
}

export function updateGuidePosition(
  guides: number[],
  index: number,
  newPos: number,
  maxSize: number
): number[] {
  if (index < 0 || index >= guides.length) return guides;
  const minBound = index === 0 ? 2 : guides[index - 1] + 2;
  const maxBound = index === guides.length - 1 ? maxSize - 2 : guides[index + 1] - 2;
  const clamped = Math.max(minBound, Math.min(maxBound, Math.round(newPos)));
  const next = [...guides];
  next[index] = clamped;
  return next;
}

export function generateGridSlices(width: number, height: number, params: GridParams): Slice[] {
  const xs = [0, ...params.colGuides.filter((v) => v > 0 && v < width).sort((a, b) => a - b), width];
  const ys = [0, ...params.rowGuides.filter((v) => v > 0 && v < height).sort((a, b) => a - b), height];

  const slices: Slice[] = [];
  let idx = 1;
  for (let r = 0; r < ys.length - 1; r++) {
    for (let c = 0; c < xs.length - 1; c++) {
      const x = xs[c];
      const y = ys[r];
      const w = xs[c + 1] - x;
      const h = ys[r + 1] - y;
      if (w >= 1 && h >= 1) {
        slices.push({
          id: createSliceId(),
          name: `frame_${String(r + 1).padStart(2, '0')}_${String(c + 1).padStart(2, '0')}`,
          type: 'grid',
          x,
          y,
          w,
          h,
          included: true,
          // 统一路径模型：网格切片同样携带 4 角锚点（type 不变）。
          points: rectCorners({ x, y, w, h }),
        });
        idx += 1;
      }
    }
  }
  void idx;
  return slices;
}
