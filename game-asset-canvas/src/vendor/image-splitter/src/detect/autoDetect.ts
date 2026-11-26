import type { AutoDetectParams, PolyPoint, Rect, Slice } from '../types/editor';
import { createSlice } from '../slices/sliceOps';
import { polygonBBox } from '../canvas/polyGeometry';
import { extractDilatedOutline } from './outlineTrace';

/** 自动检测结果：外接矩形 + 描边模式下的轮廓多边形（格点坐标，null = 矩形模式或提取失败）。 */
export interface DetectedRegion {
  rect: Rect;
  outline: PolyPoint[] | null;
}

/**
 * Samples perimeter pixels to estimate the dominant background RGB color.
 */
export function sampleBackgroundColor(
  data: Uint8ClampedArray,
  width: number,
  height: number
): [number, number, number] {
  const samplesR: number[] = [];
  const samplesG: number[] = [];
  const samplesB: number[] = [];

  const pushPixel = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    if (data[idx + 3] > 8) {
      samplesR.push(data[idx]);
      samplesG.push(data[idx + 1]);
      samplesB.push(data[idx + 2]);
    }
  };

  const stepX = Math.max(1, Math.floor(width / 24));
  const stepY = Math.max(1, Math.floor(height / 24));
  for (let x = 0; x < width; x += stepX) {
    pushPixel(x, 0);
    pushPixel(x, height - 1);
  }
  for (let y = 0; y < height; y += stepY) {
    pushPixel(0, y);
    pushPixel(width - 1, y);
  }

  if (samplesR.length === 0) return [255, 255, 255];
  samplesR.sort((a, b) => a - b);
  samplesG.sort((a, b) => a - b);
  samplesB.sort((a, b) => a - b);
  const mid = Math.floor(samplesR.length / 2);
  return [samplesR[mid], samplesG[mid], samplesB[mid]];
}

/**
 * Detects connected foreground bounding boxes from raw RGBA pixel buffer.
 */
function containsRect(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

/**
 * 移除完全被其他矩形包含的嵌套矩形；完全相同的矩形只保留先出现的一个。
 * flags 版本供 detectRegions 内部使用（outline 与 rect 需按下标同步过滤）。
 */
function removeNestedFlags(rects: Rect[]): boolean[] {
  return rects.map((r, i) => {
    for (let j = 0; j < rects.length; j++) {
      if (i === j) continue;
      const o = rects[j];
      if (!containsRect(o, r)) continue;
      const identical = containsRect(r, o);
      if (!identical || j < i) return false;
    }
    return true;
  });
}

export function removeNestedRects(rects: Rect[]): Rect[] {
  const flags = removeNestedFlags(rects);
  return rects.filter((_, i) => flags[i]);
}

/** 构建二值前景 mask（alpha / eyedropper / color 三种方法，逻辑与原实现一致）。 */
function buildDetectMask(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  params: AutoDetectParams
): Uint8Array {
  const total = width * height;
  const mask = new Uint8Array(total);
  const bgColor =
    params.method === 'eyedropper'
      ? params.referenceColor
      : params.method === 'color'
      ? sampleBackgroundColor(data, width, height)
      : [0, 0, 0];

  const maxDist = (Math.max(0, Math.min(100, params.tolerance)) / 100) * 441.67;
  const maxDistSq = maxDist * maxDist;
  const alphaThreshold = Math.max(1, Math.round((Math.max(0, Math.min(100, params.tolerance)) / 100) * 245));

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const a = data[p + 3];
    if (params.method === 'alpha') {
      mask[i] = a >= alphaThreshold ? 1 : 0;
    } else {
      if (a <= 10) {
        mask[i] = 0;
      } else {
        const dr = data[p] - bgColor[0];
        const dg = data[p + 1] - bgColor[1];
        const db = data[p + 2] - bgColor[2];
        const distSq = dr * dr + dg * dg + db * db;
        mask[i] = distSq > maxDistSq ? 1 : 0;
      }
    }
  }
  return mask;
}

interface FloodComponent {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  pixelCount: number;
  /** 前景像素线性下标（仅 outline 模式收集，rect 模式为 null 省内存）。 */
  pixels: number[] | null;
}

/** 8 邻域 BFS 连通域分解（遍历顺序与原实现一致，保证矩形结果 bit 级不变）。 */
function floodComponents(
  mask: Uint8Array,
  width: number,
  height: number,
  collectPixels: boolean
): FloodComponent[] {
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const components: FloodComponent[] = [];

  for (let i = 0; i < total; i++) {
    if (mask[i] === 0 || visited[i] === 1) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    let minX = i % width;
    let maxX = minX;
    let minY = (i / width) | 0;
    let maxY = minY;
    let pixelCount = 0;
    const pixels: number[] | null = collectPixels ? [] : null;

    while (head < tail) {
      const curr = queue[head++];
      pixelCount += 1;
      const cx = curr % width;
      const cy = (curr / width) | 0;

      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
      if (pixels) pixels.push(curr);

      for (let ny = Math.max(0, cy - 1); ny <= Math.min(height - 1, cy + 1); ny++) {
        const rowOffset = ny * width;
        for (let nx = Math.max(0, cx - 1); nx <= Math.min(width - 1, cx + 1); nx++) {
          const nIdx = rowOffset + nx;
          if (visited[nIdx] === 0 && mask[nIdx] === 1) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    components.push({ minX, minY, maxX, maxY, pixelCount, pixels });
  }
  return components;
}

/** 连通域 → 区域：描边模式沿轮廓外扩 pad 提取多边形，矩形模式走原 padding 公式。 */
function componentToRegion(
  comp: FloodComponent,
  mask: Uint8Array,
  width: number,
  height: number,
  params: AutoDetectParams
): DetectedRegion {
  const pad = Math.max(0, Math.round(params.padding));

  if (params.outline) {
    // 膨胀后的轮廓不会超出组件 bbox 外 pad+1，取局部窗口提取（顺带把组件
    // 从 mask 中孤立出来：窗口内其他组件的像素不会混入）。
    const winX = Math.max(0, comp.minX - pad - 1);
    const winY = Math.max(0, comp.minY - pad - 1);
    const winRight = Math.min(width, comp.maxX + 1 + pad + 1);
    const winBottom = Math.min(height, comp.maxY + 1 + pad + 1);
    const lw = winRight - winX;
    const lh = winBottom - winY;
    if (comp.pixels && lw > 0 && lh > 0) {
      const local = new Uint8Array(lw * lh);
      for (const idx of comp.pixels) {
        local[(((idx / width) | 0) - winY) * lw + ((idx % width) - winX)] = 1;
      }
      const outline = extractDilatedOutline(local, lw, lh, pad).map((p) => ({
        x: p.x + winX,
        y: p.y + winY,
      }));
      if (outline.length >= 3) {
        return { rect: polygonBBox(outline), outline };
      }
    }
    // 提取失败（防御路径）：回退矩形分支。
  }

  const rx = Math.max(0, comp.minX - pad);
  const ry = Math.max(0, comp.minY - pad);
  const rw = Math.min(width - rx, comp.maxX - comp.minX + 1 + (comp.minX - rx) + pad);
  const rh = Math.min(height - ry, comp.maxY - comp.minY + 1 + (comp.minY - ry) + pad);
  return { rect: { x: rx, y: ry, w: rw, h: rh }, outline: null };
}

/**
 * 自动检测主流程：连通域 → 区域列表（矩形 + 可选轮廓多边形），排序与去
 * 嵌套逻辑与矩形模式完全一致。params.outline 为 true 时 rect 为轮廓
 * 多边形的外接矩形（padding 沿轮廓扩充而非矩形四边）。
 */
export function detectRegions(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  params: AutoDetectParams
): DetectedRegion[] {
  if (width <= 0 || height <= 0) return [];

  const mask = buildDetectMask(data, width, height, params);
  const components = floodComponents(mask, width, height, Boolean(params.outline));

  const minArea = Math.max(1, params.minArea);
  const regions: DetectedRegion[] = [];
  for (const comp of components) {
    const boxArea = (comp.maxX - comp.minX + 1) * (comp.maxY - comp.minY + 1);
    if (comp.pixelCount >= minArea && boxArea >= minArea) {
      regions.push(componentToRegion(comp, mask, width, height, params));
    }
  }

  regions.sort((a, b) => (Math.abs(a.rect.y - b.rect.y) <= 12 ? a.rect.x - b.rect.x : a.rect.y - b.rect.y));
  if (params.removeNested !== false) {
    const flags = removeNestedFlags(regions.map((r) => r.rect));
    return regions.filter((_, i) => flags[i]);
  }
  return regions;
}

/**
 * Detects connected foreground bounding boxes from raw RGBA pixel buffer.
 */
export function detectBoundingBoxes(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  params: AutoDetectParams
): Rect[] {
  return detectRegions(data, width, height, params).map((region) => region.rect);
}

export function detectSlicesFromPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  params: AutoDetectParams
): Slice[] {
  const rects = detectBoundingBoxes(data, width, height, params);
  return rects.map((r, idx) => createSlice(r, idx + 1, width, height, 'detected'));
}
