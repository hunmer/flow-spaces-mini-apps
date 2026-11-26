import type { AutoDetectParams, Rect, Slice } from '../types/editor';
import { clampRectToBounds, sanitizeFileName } from '../slices/sliceOps';
import { sampleBackgroundColor } from './autoDetect';

export interface SecondaryCutoutOptions {
  removeBg: boolean;
  tightenBounds: boolean;
  splitSubSlices: boolean;
}

interface ComponentBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  pixelIndices: number[];
}

export function hasOpaqueSliceBorder(
  data: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  rect: Rect
): boolean {
  if (imgW <= 0 || imgH <= 0 || data.length === 0) return false;
  const r = clampRectToBounds(rect, imgW, imgH);
  let total = 0;
  let opaque = 0;
  const check = (x: number, y: number) => {
    total += 1;
    if (data[(y * imgW + x) * 4 + 3] >= 245) opaque += 1;
  };
  for (let x = r.x; x < r.x + r.w; x++) {
    check(x, r.y);
    if (r.h > 1) check(x, r.y + r.h - 1);
  }
  for (let y = r.y + 1; y < r.y + r.h - 1; y++) {
    check(r.x, y);
    if (r.w > 1) check(r.x + r.w - 1, y);
  }
  return total > 0 && opaque / total >= 0.85;
}

function sampleCornerFirstBgColor(
  subData: Uint8ClampedArray,
  rw: number,
  rh: number
): [number, number, number] {
  const cornerPts: Array<[number, number]> = [
    [0, 0], [rw - 1, 0], [0, rh - 1], [rw - 1, rh - 1],
    [Math.min(1, rw - 1), 0], [0, Math.min(1, rh - 1)],
    [Math.max(0, rw - 2), 0], [Math.max(0, rw - 1), Math.min(1, rh - 1)],
    [0, Math.max(0, rh - 2)], [Math.min(1, rw - 1), Math.max(0, rh - 1)],
    [Math.max(0, rw - 2), Math.max(0, rh - 1)], [Math.max(0, rw - 1), Math.max(0, rh - 2)],
  ];
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (const [cx, cy] of cornerPts) {
    const p = (cy * rw + cx) * 4;
    if (subData[p + 3] > 10) {
      rs.push(subData[p]);
      gs.push(subData[p + 1]);
      bs.push(subData[p + 2]);
    }
  }
  if (rs.length >= 4) {
    rs.sort((a, b) => a - b);
    gs.sort((a, b) => a - b);
    bs.sort((a, b) => a - b);
    const mid = Math.floor(rs.length / 2);
    return [rs[mid], gs[mid], bs[mid]];
  }
  return sampleBackgroundColor(subData, rw, rh);
}

function hasTransparentOuterCorners(subData: Uint8ClampedArray, rw: number, rh: number): boolean {
  const corners: Array<[number, number]> = [[0, 0], [rw - 1, 0], [0, rh - 1], [rw - 1, rh - 1]];
  let transparentCorners = 0;
  for (const [cx, cy] of corners) {
    if (subData[(cy * rw + cx) * 4 + 3] <= 10) transparentCorners += 1;
  }
  if (transparentCorners >= 2) return true;
  let borderTransparent = 0;
  for (let x = 0; x < rw; x++) {
    if (subData[x * 4 + 3] <= 10) borderTransparent += 1;
    if (subData[((rh - 1) * rw + x) * 4 + 3] <= 10) borderTransparent += 1;
  }
  return rw > 0 && borderTransparent / (rw * 2) >= 0.15;
}

function buildBackgroundMask(
  subData: Uint8ClampedArray,
  rw: number,
  rh: number,
  params: AutoDetectParams
): Uint8Array {
  const count = rw * rh;
  const bgMask = new Uint8Array(count);
  const tol = Math.max(0, Math.min(100, params.tolerance));

  if (
    params.method === 'alpha' ||
    (params.method === 'color' && hasTransparentOuterCorners(subData, rw, rh))
  ) {
    const alphaThreshold = params.method === 'alpha' ? Math.max(1, Math.round((tol / 100) * 245)) : 10;
    for (let i = 0; i < count; i++) {
      if (subData[i * 4 + 3] < alphaThreshold) bgMask[i] = 1;
    }
    return bgMask;
  }

  const bgColor =
    params.method === 'eyedropper' ? params.referenceColor : sampleCornerFirstBgColor(subData, rw, rh);
  const maxDist = (tol / 100) * 441.67;
  const maxDistSq = maxDist * maxDist;
  const matchesBg = (idx: number): boolean => {
    const p = idx * 4;
    if (subData[p + 3] <= 10) return true;
    const dr = subData[p] - bgColor[0];
    const dg = subData[p + 1] - bgColor[1];
    const db = subData[p + 2] - bgColor[2];
    return dr * dr + dg * dg + db * db <= maxDistSq;
  };

  const queue = new Int32Array(count);
  let head = 0;
  let tail = 0;
  const trySeed = (x: number, y: number) => {
    const idx = y * rw + x;
    if (bgMask[idx] === 0 && matchesBg(idx)) {
      bgMask[idx] = 1;
      queue[tail++] = idx;
    }
  };
  for (let x = 0; x < rw; x++) {
    trySeed(x, 0);
    if (rh > 1) trySeed(x, rh - 1);
  }
  for (let y = 1; y < rh - 1; y++) {
    trySeed(0, y);
    if (rw > 1) trySeed(rw - 1, y);
  }
  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % rw;
    const cy = (curr / rw) | 0;
    if (cx > 0) trySeed(cx - 1, cy);
    if (cx + 1 < rw) trySeed(cx + 1, cy);
    if (cy > 0) trySeed(cx, cy - 1);
    if (cy + 1 < rh) trySeed(cx, cy + 1);
  }
  return bgMask;
}

function findForegroundComponents(
  subData: Uint8ClampedArray,
  bgMask: Uint8Array,
  rw: number,
  rh: number
): ComponentBox[] {
  const count = rw * rh;
  const visited = new Uint8Array(count);
  const queue = new Int32Array(count);
  const components: ComponentBox[] = [];

  for (let i = 0; i < count; i++) {
    if (bgMask[i] === 1 || visited[i] === 1 || subData[i * 4 + 3] === 0) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;
    let minX = i % rw;
    let maxX = minX;
    let minY = (i / rw) | 0;
    let maxY = minY;
    const pixelIndices: number[] = [];

    while (head < tail) {
      const curr = queue[head++];
      pixelIndices.push(curr);
      const cx = curr % rw;
      const cy = (curr / rw) | 0;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
      for (let ny = Math.max(0, cy - 1); ny <= Math.min(rh - 1, cy + 1); ny++) {
        const rowOff = ny * rw;
        for (let nx = Math.max(0, cx - 1); nx <= Math.min(rw - 1, cx + 1); nx++) {
          const nIdx = rowOff + nx;
          if (visited[nIdx] === 0 && bgMask[nIdx] === 0 && subData[nIdx * 4 + 3] > 0) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }
    }
    components.push({ minX, minY, maxX, maxY, pixelIndices });
  }
  components.sort((a, b) => (Math.abs(a.minY - b.minY) <= 10 ? a.minX - b.minX : a.minY - b.minY));
  return components;
}

export function applySecondaryCutoutToBuffer(params: {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  slices: Slice[];
  targetIds: Set<string>;
  detectParams: AutoDetectParams;
  options: SecondaryCutoutOptions;
}): { nextSlices: Slice[]; pixelMutated: boolean; processedCount: number } {
  const { data, width, height, slices, targetIds, detectParams, options } = params;
  const nextSlices: Slice[] = [];
  let pixelMutated = false;
  let processedCount = 0;
  const pad = Math.max(0, Math.round(detectParams.padding));

  for (const slice of slices) {
    if (!targetIds.has(slice.id)) {
      nextSlices.push(slice);
      continue;
    }
    const r = clampRectToBounds(slice, width, height);
    const count = r.w * r.h;
    const subData = new Uint8ClampedArray(count * 4);
    for (let ly = 0; ly < r.h; ly++) {
      const srcStart = ((r.y + ly) * width + r.x) * 4;
      subData.set(data.subarray(srcStart, srcStart + r.w * 4), ly * r.w * 4);
    }

    const bgMask = buildBackgroundMask(subData, r.w, r.h, detectParams);
    const allComps = findForegroundComponents(subData, bgMask, r.w, r.h);
    const minAreaCap = Math.max(1, Math.min(detectParams.minArea, Math.floor(count * 0.25)));
    const validComps = allComps.filter((c) => c.pixelIndices.length >= minAreaCap);
    if (validComps.length === 0) {
      nextSlices.push(slice);
      continue;
    }
    processedCount += 1;

    if (options.removeBg) {
      const keepFg = new Uint8Array(count);
      for (const comp of validComps) {
        for (const idx of comp.pixelIndices) keepFg[idx] = 1;
      }
      for (let ly = 0; ly < r.h; ly++) {
        const globalRow = (r.y + ly) * width + r.x;
        const localRow = ly * r.w;
        for (let lx = 0; lx < r.w; lx++) {
          if (keepFg[localRow + lx] === 0) {
            const alphaOffset = (globalRow + lx) * 4 + 3;
            if (data[alphaOffset] !== 0) {
              data[alphaOffset] = 0;
              pixelMutated = true;
            }
          }
        }
      }
    }

    const paddedBox = (minX: number, minY: number, maxX: number, maxY: number) =>
      clampRectToBounds(
        { x: r.x + minX - pad, y: r.y + minY - pad, w: maxX - minX + 1 + pad * 2, h: maxY - minY + 1 + pad * 2 },
        width,
        height
      );

    if (options.splitSubSlices && validComps.length > 1) {
      const baseName = sanitizeFileName(slice.name, 'slice');
      validComps.forEach((comp, idx) => {
        const id = idx === 0 ? slice.id : `cut_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
        nextSlices.push({ ...slice, id, name: `${baseName}_${idx + 1}`, ...paddedBox(comp.minX, comp.minY, comp.maxX, comp.maxY) });
      });
    } else if (options.tightenBounds) {
      const uMinX = Math.min(...validComps.map((c) => c.minX));
      const uMinY = Math.min(...validComps.map((c) => c.minY));
      const uMaxX = Math.max(...validComps.map((c) => c.maxX));
      const uMaxY = Math.max(...validComps.map((c) => c.maxY));
      nextSlices.push({ ...slice, ...paddedBox(uMinX, uMinY, uMaxX, uMaxY) });
    } else {
      nextSlices.push(slice);
    }
  }

  return { nextSlices, pixelMutated, processedCount };
}
