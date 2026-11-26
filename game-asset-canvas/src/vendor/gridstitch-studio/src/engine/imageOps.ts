import type {
  CropRect,
  CutoutConfig,
  CutoutMethod,
  Frame,
  GridConfig,
  UniformCrop,
} from '../types';

export interface EffectiveCutout {
  method: CutoutMethod;
  tolerance: number;
  pickedColor: string | null;
}

export interface SampledPixel {
  hex: string;
  r: number;
  g: number;
  b: number;
  a: number;
}

function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return value < min ? min : value > max ? max : value;
}

/**
 * Creates an ImageData instance safely in both Browser/Worker and jsdom/Node test environments.
 */
export function createImageData(
  data: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
): ImageData {
  if (typeof ImageData !== 'undefined') {
    return new ImageData(data, width, height);
  }
  return {
    data,
    width,
    height,
    colorSpace: 'srgb',
  } as ImageData;
}

export function hexToRgb(hex: string): [number, number, number] {
  const cleaned = (hex || '').trim().replace(/^#/, '');
  if (cleaned.length === 3) {
    const r = parseInt(cleaned[0] + cleaned[0], 16);
    const g = parseInt(cleaned[1] + cleaned[1], 16);
    const b = parseInt(cleaned[2] + cleaned[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  } else if (cleaned.length === 6) {
    const r = parseInt(cleaned.slice(0, 2), 16);
    const g = parseInt(cleaned.slice(2, 4), 16);
    const b = parseInt(cleaned.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return [255, 255, 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.round(clamp(n, 0, 255))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function getEffectiveCutout(
  frameId: string,
  cutout: CutoutConfig,
): EffectiveCutout {
  const ov = cutout.perFrameOverrides?.[frameId];
  if (!ov) {
    return {
      method: cutout.method,
      tolerance: cutout.tolerance,
      pickedColor: cutout.pickedColor,
    };
  }
  return {
    method: ov.method ?? cutout.method,
    tolerance: ov.tolerance ?? cutout.tolerance,
    pickedColor: ov.pickedColor !== undefined ? ov.pickedColor : cutout.pickedColor,
  };
}

export function computeFrameFingerprint(
  frame: Frame,
  grid: GridConfig,
  cutout: CutoutConfig,
): string {
  const eff = getEffectiveCutout(frame.id, cutout);
  const uc = grid.uniformCrop;
  const mc = frame.crop;
  const tr = frame.transforms;
  return [
    frame.id,
    frame.cacheKey,
    frame.width,
    frame.height,
    uc.top,
    uc.right,
    uc.bottom,
    uc.left,
    uc.unit,
    mc ? `${mc.x},${mc.y},${mc.width},${mc.height}` : '',
    eff.method,
    eff.tolerance,
    eff.pickedColor ?? '',
    grid.trim ? 1 : 0,
    tr.flipH ? 1 : 0,
    tr.flipV ? 1 : 0,
    tr.opacity,
  ].join('|');
}

/**
 * Computes the final source crop rectangle in original image coordinates.
 * Applies uniformCrop (px or %) first, then manualCrop relative to the uniform-cropped region.
 * Always clamped safely to >= 1x1 within [0..width, 0..height].
 */
export function getCroppedSourceBounds(
  width: number,
  height: number,
  uniformCrop: UniformCrop,
  manualCrop?: CropRect,
): CropRect {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));

  let topPx = 0;
  let rightPx = 0;
  let bottomPx = 0;
  let leftPx = 0;

  if (uniformCrop.unit === 'percent') {
    topPx = Math.round((safeH * clamp(uniformCrop.top, 0, 50)) / 100);
    bottomPx = Math.round((safeH * clamp(uniformCrop.bottom, 0, 50)) / 100);
    leftPx = Math.round((safeW * clamp(uniformCrop.left, 0, 50)) / 100);
    rightPx = Math.round((safeW * clamp(uniformCrop.right, 0, 50)) / 100);
  } else {
    topPx = Math.round(Math.max(0, uniformCrop.top));
    bottomPx = Math.round(Math.max(0, uniformCrop.bottom));
    leftPx = Math.round(Math.max(0, uniformCrop.left));
    rightPx = Math.round(Math.max(0, uniformCrop.right));
  }

  const ux = clamp(leftPx, 0, safeW - 1);
  const uy = clamp(topPx, 0, safeH - 1);
  const uw = Math.max(1, Math.min(safeW - ux, safeW - ux - rightPx));
  const uh = Math.max(1, Math.min(safeH - uy, safeH - uy - bottomPx));

  if (!manualCrop) {
    return { x: ux, y: uy, width: uw, height: uh };
  }

  const mx = clamp(Math.round(manualCrop.x), 0, uw - 1);
  const my = clamp(Math.round(manualCrop.y), 0, uh - 1);
  const mw = clamp(Math.round(manualCrop.width), 1, uw - mx);
  const mh = clamp(Math.round(manualCrop.height), 1, uh - my);

  return {
    x: ux + mx,
    y: uy + my,
    width: mw,
    height: mh,
  };
}

export function sliceImageData(source: ImageData, rect: CropRect): ImageData {
  const sx = clamp(Math.round(rect.x), 0, Math.max(0, source.width - 1));
  const sy = clamp(Math.round(rect.y), 0, Math.max(0, source.height - 1));
  const sw = clamp(Math.round(rect.width), 1, source.width - sx);
  const sh = clamp(Math.round(rect.height), 1, source.height - sy);

  const out = new Uint8ClampedArray(sw * sh * 4);
  const src = source.data;
  const srcStride = source.width * 4;
  const dstStride = sw * 4;

  for (let row = 0; row < sh; row++) {
    const srcOffset = (sy + row) * srcStride + sx * 4;
    const dstOffset = row * dstStride;
    out.set(src.subarray(srcOffset, srcOffset + dstStride), dstOffset);
  }

  return createImageData(out, sw, sh);
}

function sampleModalCornerRgb(data: ImageData): [number, number, number] {
  const { width, height, data: px } = data;
  const counts = new Map<number, number>();
  const patch = Math.min(3, width, height);

  const corners: Array<[number, number]> = [
    [0, 0],
    [Math.max(0, width - patch), 0],
    [0, Math.max(0, height - patch)],
    [Math.max(0, width - patch), Math.max(0, height - patch)],
  ];

  let bestKey = -1;
  let bestCount = 0;

  for (const [cx, cy] of corners) {
    for (let dy = 0; dy < patch; dy++) {
      const y = cy + dy;
      if (y >= height) continue;
      for (let dx = 0; dx < patch; dx++) {
        const x = cx + dx;
        if (x >= width) continue;
        const idx = (y * width + x) * 4;
        if (px[idx + 3] === 0) continue;
        const key = (px[idx] << 16) | (px[idx + 1] << 8) | px[idx + 2];
        const next = (counts.get(key) ?? 0) + 1;
        counts.set(key, next);
        if (next > bestCount) {
          bestCount = next;
          bestKey = key;
        }
      }
    }
  }

  if (bestKey < 0) {
    return [255, 255, 255];
  }
  return [(bestKey >> 16) & 0xff, (bestKey >> 8) & 0xff, bestKey & 0xff];
}

export function applyCutoutToImageData(
  data: ImageData,
  method: CutoutMethod,
  tolerance: number,
  pickedColor: string | null,
): ImageData {
  const out = new Uint8ClampedArray(data.data.length);
  out.set(data.data);

  if (method === 'none' || method === 'alpha') {
    return createImageData(out, data.width, data.height);
  }

  const tol = clamp(tolerance, 0, 765);

  if (method === 'corner' || method === 'picked') {
    if (method === 'picked' && !pickedColor) {
      return createImageData(out, data.width, data.height);
    }
    const [br, bg, bb] =
      method === 'corner'
        ? sampleModalCornerRgb(data)
        : hexToRgb(pickedColor as string);

    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      const dist =
        Math.abs(out[i] - br) +
        Math.abs(out[i + 1] - bg) +
        Math.abs(out[i + 2] - bb);
      if (dist <= tol) {
        out[i + 3] = 0;
      }
    }
    return createImageData(out, data.width, data.height);
  }

  if (method === 'brightness') {
    // Perceived luminance scaled to 0..765. Higher tolerance removes more bright pixels.
    const threshold = 765 - tol - 1e-6;
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      const lum = (0.299 * out[i] + 0.587 * out[i + 1] + 0.114 * out[i + 2]) * 3;
      if (lum >= threshold) {
        out[i + 3] = 0;
      }
    }
    return createImageData(out, data.width, data.height);
  }

  return createImageData(out, data.width, data.height);
}

/**
 * Finds the tightest bounding box of pixels with alpha > 0.
 * Falls back to the full image rect if every pixel is transparent.
 */
export function computeAutoTrimBounds(data: ImageData): CropRect {
  const { width, height, data: px } = data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowStart = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (px[rowStart + x * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width, height };
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

function applyTransforms(
  source: ImageData,
  flipH: boolean,
  flipV: boolean,
  opacity: number,
): ImageData {
  const alphaScale = clamp(opacity, 0, 100) / 100;
  const needsAlpha = alphaScale < 1;

  if (!flipH && !flipV && !needsAlpha) {
    return source;
  }

  const { width, height, data: src } = source;
  const out = new Uint8ClampedArray(src.length);

  for (let y = 0; y < height; y++) {
    const dstY = flipV ? height - 1 - y : y;
    for (let x = 0; x < width; x++) {
      const dstX = flipH ? width - 1 - x : x;
      const si = (y * width + x) * 4;
      const di = (dstY * width + dstX) * 4;
      out[di] = src[si];
      out[di + 1] = src[si + 1];
      out[di + 2] = src[si + 2];
      out[di + 3] = needsAlpha ? Math.round(src[si + 3] * alphaScale) : src[si + 3];
    }
  }

  return createImageData(out, width, height);
}

/**
 * Pure pixel pipeline:
 * uniformCrop -> manualCrop -> cutout -> auto-trim (if grid.trim) -> flipH/flipV -> opacity
 */
export function processFramePixels(
  frame: Frame,
  grid: GridConfig,
  cutout: CutoutConfig,
): ImageData {
  const bounds = getCroppedSourceBounds(
    frame.width,
    frame.height,
    grid.uniformCrop,
    frame.crop,
  );

  let pixels: ImageData;
  if (
    bounds.x === 0 &&
    bounds.y === 0 &&
    bounds.width === frame.width &&
    bounds.height === frame.height
  ) {
    const copy = new Uint8ClampedArray(frame.imageData.data.length);
    copy.set(frame.imageData.data);
    pixels = createImageData(copy, frame.width, frame.height);
  } else {
    pixels = sliceImageData(frame.imageData, bounds);
  }

  const eff = getEffectiveCutout(frame.id, cutout);
  if (eff.method !== 'none' && eff.method !== 'alpha') {
    pixels = applyCutoutToImageData(
      pixels,
      eff.method,
      eff.tolerance,
      eff.pickedColor,
    );
  }

  if (grid.trim) {
    const trimRect = computeAutoTrimBounds(pixels);
    if (
      trimRect.x !== 0 ||
      trimRect.y !== 0 ||
      trimRect.width !== pixels.width ||
      trimRect.height !== pixels.height
    ) {
      pixels = sliceImageData(pixels, trimRect);
    }
  }

  pixels = applyTransforms(
    pixels,
    frame.transforms.flipH,
    frame.transforms.flipV,
    frame.transforms.opacity,
  );

  return pixels;
}

export function imageDataToCanvas(
  pixels: ImageData,
  maxDim?: number,
): HTMLCanvasElement {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = pixels.width;
  srcCanvas.height = pixels.height;
  const srcCtx = srcCanvas.getContext('2d');
  if (srcCtx) {
    srcCtx.putImageData(pixels, 0, 0);
  }

  if (!maxDim || maxDim <= 0 || (pixels.width <= maxDim && pixels.height <= maxDim)) {
    return srcCanvas;
  }

  const scale = Math.min(maxDim / pixels.width, maxDim / pixels.height);
  const dstW = Math.max(1, Math.round(pixels.width * scale));
  const dstH = Math.max(1, Math.round(pixels.height * scale));

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = dstW;
  dstCanvas.height = dstH;
  const dstCtx = dstCanvas.getContext('2d');
  if (dstCtx) {
    dstCtx.imageSmoothingEnabled = true;
    dstCtx.imageSmoothingQuality = 'high';
    dstCtx.drawImage(srcCanvas, 0, 0, dstW, dstH);
  }

  return dstCanvas;
}

export function processFrameToCanvas(
  frame: Frame,
  grid: GridConfig,
  cutout: CutoutConfig,
  maxDim?: number,
): HTMLCanvasElement {
  const pixels = processFramePixels(frame, grid, cutout);
  return imageDataToCanvas(pixels, maxDim);
}

export function samplePixelHex(
  canvas: HTMLCanvasElement,
  x: number,
  y: number,
): SampledPixel {
  const cx = clamp(Math.floor(x), 0, Math.max(0, canvas.width - 1));
  const cy = clamp(Math.floor(y), 0, Math.max(0, canvas.height - 1));
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width === 0 || canvas.height === 0) {
    return { hex: '#000000', r: 0, g: 0, b: 0, a: 0 };
  }
  const pixel = ctx.getImageData(cx, cy, 1, 1).data;
  const r = pixel[0];
  const g = pixel[1];
  const b = pixel[2];
  const a = pixel[3];
  return { hex: rgbToHex(r, g, b), r, g, b, a };
}
