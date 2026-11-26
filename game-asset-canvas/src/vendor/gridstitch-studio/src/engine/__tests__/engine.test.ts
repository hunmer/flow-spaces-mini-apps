import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CUTOUT_CONFIG,
  DEFAULT_GRID_CONFIG,
  type CutoutConfig,
  type Frame,
  type GridConfig,
} from '../../types';
import {
  applyCutoutToImageData,
  buildAtlasJSON,
  computeAutoTrimBounds,
  computeFrameFingerprint,
  computeGridLayout,
  computeSampleTimestamps,
  crc32,
  createImageData,
  createZipBlob,
  createZipBytes,
  drawGridStrokeLines,
  estimateExportSizeBytes,
  formatDurationShort,
  formatExportFilename,
  getCroppedSourceBounds,
  getEffectiveCutout,
  hexToRgb,
  isImageFile,
  isVideoFile,
  naturalCompare,
  processFramePixels,
  rgbToHex,
  selectSupportedVideoMime,
  videoFramesToFrames,
} from '../index';

function makeSolidImageData(
  width: number,
  height: number,
  rgba: [number, number, number, number],
): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgba[0];
    data[i + 1] = rgba[1];
    data[i + 2] = rgba[2];
    data[i + 3] = rgba[3];
  }
  return createImageData(data, width, height);
}

function setPixel(
  img: ImageData,
  x: number,
  y: number,
  rgba: [number, number, number, number],
): void {
  const idx = (y * img.width + x) * 4;
  img.data[idx] = rgba[0];
  img.data[idx + 1] = rgba[1];
  img.data[idx + 2] = rgba[2];
  img.data[idx + 3] = rgba[3];
}

function getPixel(
  img: ImageData,
  x: number,
  y: number,
): [number, number, number, number] {
  const idx = (y * img.width + x) * 4;
  return [img.data[idx], img.data[idx + 1], img.data[idx + 2], img.data[idx + 3]];
}

function makeFrame(
  id: string,
  width: number,
  height: number,
  opts: Partial<Frame> & { rgba?: [number, number, number, number] } = {},
): Frame {
  const imageData =
    opts.imageData ??
    makeSolidImageData(width, height, opts.rgba ?? [37, 99, 235, 255]);
  return {
    id,
    uploadIndex: opts.uploadIndex ?? 0,
    source: opts.source ?? { type: 'image', fileName: `${id}.png` },
    imageData,
    width: imageData.width,
    height: imageData.height,
    crop: opts.crop,
    excluded: opts.excluded ?? false,
    transforms: opts.transforms ?? { flipH: false, flipV: false, opacity: 100 },
    cacheKey: opts.cacheKey ?? `${id}_v0`,
    gridPos: opts.gridPos,
  };
}

describe('fileLoader: naturalCompare & MIME/extension checks', () => {
  it('sorts filenames naturally (img2 before img10)', () => {
    const names = ['img10.png', 'img2.png', 'img1.png', 'img20.png', 'img3.png'];
    names.sort(naturalCompare);
    expect(names).toEqual([
      'img1.png',
      'img2.png',
      'img3.png',
      'img10.png',
      'img20.png',
    ]);
  });

  it('handles multi-segment numbers and case-insensitivity', () => {
    const names = ['Frame_2_10.png', 'frame_2_2.png', 'Frame_1_12.png'];
    names.sort(naturalCompare);
    expect(names).toEqual(['Frame_1_12.png', 'frame_2_2.png', 'Frame_2_10.png']);
  });

  it('identifies image and video files by MIME or extension', () => {
    expect(isImageFile(new File([], 'a.png', { type: 'image/png' }))).toBe(true);
    expect(isImageFile(new File([], 'a.webp', { type: '' }))).toBe(true);
    expect(isImageFile(new File([], 'a.gif', { type: 'image/gif' }))).toBe(true);
    expect(isImageFile(new File([], 'a.mp4', { type: 'video/mp4' }))).toBe(false);

    expect(isVideoFile(new File([], 'clip.mp4', { type: 'video/mp4' }))).toBe(true);
    expect(isVideoFile(new File([], 'clip.mov', { type: '' }))).toBe(true);
    expect(isVideoFile(new File([], 'clip.webm', { type: 'video/webm' }))).toBe(true);
    expect(isVideoFile(new File([], 'a.png', { type: 'image/png' }))).toBe(false);
  });
});

describe('imageOps: color helpers, cutout, crop, trim, pipeline', () => {
  it('converts hex and rgb accurately', () => {
    expect(hexToRgb('#2563EB')).toEqual([37, 99, 235]);
    expect(hexToRgb('#fff')).toEqual([255, 255, 255]);
    expect(rgbToHex(37, 99, 235)).toBe('#2563eb');
    expect(rgbToHex(300, -5, 16)).toBe('#ff0010');
  });

  it('applies alpha/none cutout without mutating source or losing transparency', () => {
    const src = makeSolidImageData(4, 4, [10, 20, 30, 128]);
    const resAlpha = applyCutoutToImageData(src, 'alpha', 40, null);
    const resNone = applyCutoutToImageData(src, 'none', 40, null);
    expect(getPixel(resAlpha, 0, 0)[3]).toBe(128);
    expect(getPixel(resNone, 0, 0)[3]).toBe(128);
    resAlpha.data[3] = 0;
    expect(getPixel(src, 0, 0)[3]).toBe(128);
  });

  it('applies corner cutout using modal corner color and Manhattan tolerance', () => {
    const img = makeSolidImageData(10, 10, [255, 255, 255, 255]);
    // Put a blue subject in the center
    for (let y = 3; y <= 6; y++) {
      for (let x = 3; x <= 6; x++) {
        setPixel(img, x, y, [30, 80, 220, 255]);
      }
    }
    // Slightly off-white near edge (distance = 15)
    setPixel(img, 2, 2, [250, 250, 250, 255]);

    const res = applyCutoutToImageData(img, 'corner', 20, null);
    expect(getPixel(res, 0, 0)[3]).toBe(0);
    expect(getPixel(res, 2, 2)[3]).toBe(0);
    expect(getPixel(res, 5, 5)[3]).toBe(255);
  });

  it('applies picked cutout around target hex color', () => {
    const img = makeSolidImageData(4, 4, [0, 255, 0, 255]); // chroma green
    setPixel(img, 1, 1, [10, 245, 5, 255]); // distance = 10 + 10 + 5 = 25
    setPixel(img, 2, 2, [20, 30, 200, 255]); // blue foreground

    const res = applyCutoutToImageData(img, 'picked', 30, '#00ff00');
    expect(getPixel(res, 0, 0)[3]).toBe(0);
    expect(getPixel(res, 1, 1)[3]).toBe(0);
    expect(getPixel(res, 2, 2)[3]).toBe(255);
  });

  it('applies brightness cutout where higher tolerance removes more bright pixels', () => {
    const img = makeSolidImageData(3, 1, [255, 255, 255, 255]);
    setPixel(img, 0, 0, [255, 255, 255, 255]); // lum = 765
    setPixel(img, 1, 0, [200, 200, 200, 255]); // lum = 600
    setPixel(img, 2, 0, [20, 20, 20, 255]); // lum = 60

    const lowTol = applyCutoutToImageData(img, 'brightness', 50, null);
    expect(getPixel(lowTol, 0, 0)[3]).toBe(0);
    expect(getPixel(lowTol, 1, 0)[3]).toBe(255);
    expect(getPixel(lowTol, 2, 0)[3]).toBe(255);

    const midTol = applyCutoutToImageData(img, 'brightness', 200, null);
    expect(getPixel(midTol, 0, 0)[3]).toBe(0);
    expect(getPixel(midTol, 1, 0)[3]).toBe(0);
    expect(getPixel(midTol, 2, 0)[3]).toBe(255);
  });

  it('computes uniform crop (px and %) combined with manual crop safely', () => {
    const pxBounds = getCroppedSourceBounds(
      200,
      100,
      { top: 10, right: 20, bottom: 10, left: 20, unit: 'px' },
      { x: 10, y: 5, width: 50, height: 40 },
    );
    expect(pxBounds).toEqual({ x: 30, y: 15, width: 50, height: 40 });

    const pctBounds = getCroppedSourceBounds(
      200,
      100,
      { top: 10, right: 10, bottom: 10, left: 10, unit: 'percent' },
      { x: 0, y: 0, width: 500, height: 500 }, // clamped to uniform bounds (160x80)
    );
    expect(pctBounds).toEqual({ x: 20, y: 10, width: 160, height: 80 });

    const clamped = getCroppedSourceBounds(10, 10, {
      top: 999,
      right: 999,
      bottom: 999,
      left: 999,
      unit: 'px',
    });
    expect(clamped.width).toBeGreaterThanOrEqual(1);
    expect(clamped.height).toBeGreaterThanOrEqual(1);
  });

  it('computes auto-trim tight bounding box and falls back when fully transparent', () => {
    const img = makeSolidImageData(10, 10, [0, 0, 0, 0]);
    setPixel(img, 2, 3, [255, 0, 0, 255]);
    setPixel(img, 7, 6, [0, 0, 255, 255]);
    expect(computeAutoTrimBounds(img)).toEqual({ x: 2, y: 3, width: 6, height: 4 });

    const empty = makeSolidImageData(8, 6, [0, 0, 0, 0]);
    expect(computeAutoTrimBounds(empty)).toEqual({ x: 0, y: 0, width: 8, height: 6 });
  });

  it('runs full pixel pipeline: crop -> cutout -> trim -> flip -> opacity + override', () => {
    const img = makeSolidImageData(12, 12, [255, 255, 255, 255]);
    // 2x2 asymmetrical mark at (4,4)..(5,5): top-left red, bottom-right blue
    setPixel(img, 4, 4, [255, 0, 0, 255]);
    setPixel(img, 5, 4, [0, 255, 0, 255]);
    setPixel(img, 4, 5, [0, 255, 0, 255]);
    setPixel(img, 5, 5, [0, 0, 255, 255]);

    const frame = makeFrame('f1', 12, 12, {
      imageData: img,
      transforms: { flipH: true, flipV: false, opacity: 50 },
    });

    const grid: GridConfig = {
      ...DEFAULT_GRID_CONFIG,
      trim: true,
      uniformCrop: { top: 1, right: 1, bottom: 1, left: 1, unit: 'px' },
    };

    const cutout: CutoutConfig = {
      ...DEFAULT_CUTOUT_CONFIG,
      method: 'none',
      perFrameOverrides: {
        f1: { method: 'corner', tolerance: 10 },
      },
    };

    expect(getEffectiveCutout('f1', cutout).method).toBe('corner');
    const fp1 = computeFrameFingerprint(frame, grid, cutout);
    const out = processFramePixels(frame, grid, cutout);

    expect(out.width).toBe(2);
    expect(out.height).toBe(2);
    // Horizontally flipped: red (was x=0,y=0) is now at (x=1,y=0), opacity 50% -> alpha ~128
    const topRight = getPixel(out, 1, 0);
    expect(topRight[0]).toBe(255);
    expect(topRight[3]).toBe(128);

    // Changing layout columns should NOT invalidate pixel fingerprint
    const fp2 = computeFrameFingerprint(frame, { ...grid, columns: 8 }, cutout);
    expect(fp2).toBe(fp1);
  });
});

describe('layout: computeGridLayout & buildAtlasJSON', () => {
  it('skips excluded frames and assigns sequential activeIndex', () => {
    const frames = [
      makeFrame('a', 100, 100),
      makeFrame('b', 100, 100, { excluded: true }),
      makeFrame('c', 100, 100),
      makeFrame('d', 100, 100),
    ];
    const grid: GridConfig = { ...DEFAULT_GRID_CONFIG, columns: 2, spacing: 10 };
    const layout = computeGridLayout(frames, grid);

    expect(layout.rows).toBe(2);
    expect(layout.placed.map((p) => p.frame.id)).toEqual(['a', 'c', 'd']);
    expect(layout.placed.map((p) => p.activeIndex)).toEqual([0, 1, 2]);
    expect(layout.totalWidth).toBe(210);
    expect(layout.totalHeight).toBe(210);
    expect(layout.placed[1].cellX).toBe(110);
    expect(layout.placed[2].cellY).toBe(110);
  });

  it('supports LTR, RTL, and snake flow directions', () => {
    const frames = Array.from({ length: 6 }, (_, i) => makeFrame(`f${i}`, 50, 50));

    const ltr = computeGridLayout(frames, {
      ...DEFAULT_GRID_CONFIG,
      columns: 3,
      direction: 'ltr',
    });
    expect(ltr.placed.map((p) => [p.row, p.col])).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 0],
      [1, 1],
      [1, 2],
    ]);

    const rtl = computeGridLayout(frames, {
      ...DEFAULT_GRID_CONFIG,
      columns: 3,
      direction: 'rtl',
    });
    expect(rtl.placed.map((p) => [p.row, p.col])).toEqual([
      [0, 2],
      [0, 1],
      [0, 0],
      [1, 2],
      [1, 1],
      [1, 0],
    ]);

    const snake = computeGridLayout(frames, {
      ...DEFAULT_GRID_CONFIG,
      columns: 3,
      direction: 'snake',
    });
    expect(snake.placed.map((p) => [p.row, p.col])).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 2],
      [1, 1],
      [1, 0],
    ]);
  });

  it('supports uniform (max/min/manual) and contain modes with alignment', () => {
    const frames = [
      makeFrame('tall', 100, 200),
      makeFrame('wide', 400, 200),
    ];

    const uniManual = computeGridLayout(frames, {
      ...DEFAULT_GRID_CONFIG,
      columns: 2,
      cellMode: 'uniform',
      uniformSource: 'manual',
      cellSize: { width: 200, height: 200 },
      align: 'center',
    });
    expect(uniManual.totalWidth).toBe(400);
    expect(uniManual.totalHeight).toBe(200);
    // tall (100x200) contained in 200x200 -> 100x200 centered at x=50
    expect(uniManual.placed[0].drawW).toBe(100);
    expect(uniManual.placed[0].drawH).toBe(200);
    expect(uniManual.placed[0].drawX).toBe(50);
    // wide (400x200) contained in 200x200 -> 200x100 centered at y=50
    expect(uniManual.placed[1].drawW).toBe(200);
    expect(uniManual.placed[1].drawH).toBe(100);
    expect(uniManual.placed[1].drawY).toBe(50);

    const containBottom = computeGridLayout(frames, {
      ...DEFAULT_GRID_CONFIG,
      columns: 2,
      cellMode: 'contain',
      cellSize: { width: 200, height: 200 },
      align: 'bottom',
    });
    expect(containBottom.placed[1].drawY).toBe(100);
  });

  it('supports lastRowFill: left, right, center, justify', () => {
    // 6 frames in 4 columns -> row 0 has 4 frames, row 1 has 2 frames
    const frames = Array.from({ length: 6 }, (_, i) => makeFrame(`f${i}`, 100, 100));
    const base: GridConfig = {
      ...DEFAULT_GRID_CONFIG,
      columns: 4,
      spacing: 20,
      cellMode: 'uniform',
      uniformSource: 'max',
    };
    // totalWidth = 4*100 + 3*20 = 460

    const left = computeGridLayout(frames, { ...base, lastRowFill: 'left' });
    expect([left.placed[4].cellX, left.placed[5].cellX]).toEqual([0, 120]);

    const right = computeGridLayout(frames, { ...base, lastRowFill: 'right' });
    expect([right.placed[4].cellX, right.placed[5].cellX]).toEqual([240, 360]);

    const center = computeGridLayout(frames, { ...base, lastRowFill: 'center' });
    // rowSpan = 220, offset = (460 - 220)/2 = 120
    expect([center.placed[4].cellX, center.placed[5].cellX]).toEqual([120, 240]);

    const justify = computeGridLayout(frames, { ...base, lastRowFill: 'justify' });
    expect([justify.placed[4].cellX, justify.placed[5].cellX]).toEqual([0, 360]);
  });

  it('distinguishes lastRowFill left vs right in RTL and snake partial last rows', () => {
    // 6 frames in 4 columns -> row 0 full (4), row 1 partial (2) and reversed in rtl/snake
    const frames = Array.from({ length: 6 }, (_, i) => makeFrame(`f${i}`, 100, 100));
    const base: GridConfig = {
      ...DEFAULT_GRID_CONFIG,
      columns: 4,
      spacing: 20,
      cellMode: 'uniform',
      uniformSource: 'max',
    };

    const rtlLeft = computeGridLayout(frames, {
      ...base,
      direction: 'rtl',
      lastRowFill: 'left',
    });
    expect([rtlLeft.placed[4].col, rtlLeft.placed[5].col]).toEqual([1, 0]);
    expect([rtlLeft.placed[4].cellX, rtlLeft.placed[5].cellX]).toEqual([120, 0]);

    const rtlRight = computeGridLayout(frames, {
      ...base,
      direction: 'rtl',
      lastRowFill: 'right',
    });
    expect([rtlRight.placed[4].col, rtlRight.placed[5].col]).toEqual([3, 2]);
    expect([rtlRight.placed[4].cellX, rtlRight.placed[5].cellX]).toEqual([360, 240]);

    const snakeLeft = computeGridLayout(frames, {
      ...base,
      direction: 'snake',
      lastRowFill: 'left',
    });
    expect([snakeLeft.placed[4].col, snakeLeft.placed[5].col]).toEqual([1, 0]);

    const snakeRight = computeGridLayout(frames, {
      ...base,
      direction: 'snake',
      lastRowFill: 'right',
    });
    expect([snakeRight.placed[4].col, snakeRight.placed[5].col]).toEqual([3, 2]);
  });

  it('supports sparse gridPos leaving empty gap cells in between', () => {
    const frames = [
      makeFrame('a', 100, 100, { gridPos: { row: 0, col: 0 } }),
      makeFrame('b', 100, 100, { gridPos: { row: 1, col: 2 } }),
    ];
    const grid: GridConfig = {
      ...DEFAULT_GRID_CONFIG,
      columns: 3,
      spacing: 10,
      cellMode: 'uniform',
      uniformSource: 'max',
    };
    const layout = computeGridLayout(frames, grid);

    expect(layout.rows).toBe(2);
    expect(layout.totalWidth).toBe(320); // 3*100 + 2*10
    expect(layout.totalHeight).toBe(210); // 2*100 + 1*10
    expect(layout.placed).toHaveLength(2);
    expect(layout.placed[0]).toMatchObject({
      row: 0,
      col: 0,
      cellX: 0,
      cellY: 0,
      activeIndex: 0,
    });
    expect(layout.placed[1]).toMatchObject({
      row: 1,
      col: 2,
      cellX: 220,
      cellY: 110,
      activeIndex: 1,
    });
    // 6 total slots: 2 occupied + 4 empty gap slots
    expect(layout.slots).toHaveLength(6);
    expect(layout.slots.filter((s) => s.frame === null)).toHaveLength(4);
  });

  it('computes 2x2 merged cell span including inner spacing and proportional scaling', () => {
    const frames = [
      makeFrame('hero', 100, 50), // 2:1 aspect ratio inside 2x2 merged cell
      makeFrame('s1', 100, 100),
      makeFrame('s2', 100, 100),
    ];
    const grid: GridConfig = {
      ...DEFAULT_GRID_CONFIG,
      columns: 3,
      spacing: 10,
      cellMode: 'original',
      align: 'center',
      mergedCells: [{ id: 'm1', row: 0, col: 0, rowSpan: 2, colSpan: 2 }],
      minRows: 2,
    };
    const layout = computeGridLayout(frames, grid);

    // 3 cols of 100 + 2*10 = 320; 2 rows of 100 + 1*10 = 210
    expect(layout.totalWidth).toBe(320);
    expect(layout.totalHeight).toBe(210);
    expect(layout.slots).toHaveLength(3); // 1 merged 2x2 + 2 single 1x1

    const hero = layout.placed[0];
    expect(hero.rowSpan).toBe(2);
    expect(hero.colSpan).toBe(2);
    expect(hero.cellW).toBe(210); // 100 + 10 + 100
    expect(hero.cellH).toBe(210);
    // 100x50 scaled proportionally into 210x210 -> 210x105 centered vertically at y=53
    expect(hero.drawW).toBe(210);
    expect(hero.drawH).toBe(105);
    expect(hero.drawX).toBe(0);
    expect(hero.drawY).toBe(53);

    // Small cells occupy (0,2) and (1,2)
    expect(layout.placed[1]).toMatchObject({ row: 0, col: 2, cellX: 220, cellY: 0, cellW: 100, cellH: 100 });
    expect(layout.placed[2]).toMatchObject({ row: 1, col: 2, cellX: 220, cellY: 110, cellW: 100, cellH: 100 });

    const atlas = buildAtlasJSON('bento.png', layout, grid);
    expect(atlas.size).toEqual({ width: 320, height: 210 });
    expect(atlas.frames).toEqual([
      { index: 0, name: 'hero.png', x: 0, y: 53, width: 210, height: 105 },
      { index: 1, name: 's1.png', x: 220, y: 0, width: 100, height: 100 },
      { index: 2, name: 's2.png', x: 220, y: 110, width: 100, height: 100 },
    ]);
  });

  it('emits empty bento template slots when 0 frames are loaded', () => {
    const grid: GridConfig = {
      ...DEFAULT_GRID_CONFIG,
      columns: 3,
      spacing: 8,
      cellSize: { width: 100, height: 100 },
      mergedCells: [{ id: 'm1', row: 0, col: 0, rowSpan: 2, colSpan: 2 }],
      minRows: 2,
    };
    const layout = computeGridLayout([], grid);
    expect(layout.rows).toBe(2);
    expect(layout.placed).toHaveLength(0);
    expect(layout.slots).toHaveLength(3);
    expect(layout.slots[0]).toMatchObject({
      row: 0,
      col: 0,
      rowSpan: 2,
      colSpan: 2,
      isMerged: true,
      cellW: 208,
      cellH: 208,
      frame: null,
      activeIndex: null,
    });
  });

  it('draws inset grid stroke lines for merged and 1x1 slots when enabled, and skips when disabled', () => {
    const calls: Array<{ x: number; y: number; w: number; h: number; lw: number; color: string }> = [];
    let saved = 0;
    let restored = 0;
    const mockState = {
      strokeStyle: '',
      lineWidth: 0,
      lineJoin: 'miter',
      save() {
        saved++;
      },
      restore() {
        restored++;
      },
      strokeRect(x: number, y: number, w: number, h: number) {
        calls.push({
          x,
          y,
          w,
          h,
          lw: mockState.lineWidth,
          color: String(mockState.strokeStyle),
        });
      },
    };
    const mockCtx = mockState as unknown as CanvasRenderingContext2D;

    const slots = [
      { cellX: 0, cellY: 0, cellW: 210, cellH: 210 }, // merged 2x2
      { cellX: 220, cellY: 0, cellW: 100, cellH: 100 }, // 1x1
    ];

    drawGridStrokeLines(mockCtx, slots, {
      showGridLines: false,
      gridLineColor: '#2563EB',
      gridLineWidth: 4,
    });
    expect(calls).toHaveLength(0);
    expect(saved).toBe(0);

    drawGridStrokeLines(mockCtx, slots, {
      showGridLines: true,
      gridLineColor: '#2563EB',
      gridLineWidth: 4,
    });
    expect(saved).toBe(1);
    expect(restored).toBe(1);
    expect(calls).toEqual([
      { x: 2, y: 2, w: 206, h: 206, lw: 4, color: '#2563EB' },
      { x: 222, y: 2, w: 96, h: 96, lw: 4, color: '#2563EB' },
    ]);
  });

  it('keeps grid cell sizes invariant when manual crop or uniformCrop is applied (trim: false)', () => {
    const frames = [
      makeFrame('f0', 200, 200, {
        crop: { x: 50, y: 50, width: 100, height: 100 },
      }),
      makeFrame('f1', 200, 200),
      makeFrame('f2', 200, 200),
      makeFrame('f3', 200, 200),
    ];

    const manualCropLayout = computeGridLayout(frames, {
      ...DEFAULT_GRID_CONFIG,
      columns: 4,
      spacing: 0,
      cellMode: 'original',
      align: 'center',
      trim: false,
    });
    expect(manualCropLayout.totalWidth).toBe(800);
    expect(manualCropLayout.totalHeight).toBe(200);
    expect(manualCropLayout.placed[0]).toMatchObject({
      cellX: 0,
      cellY: 0,
      cellW: 200,
      cellH: 200,
      drawX: 50,
      drawY: 50,
      drawW: 100,
      drawH: 100,
    });

    // Global uniformCrop also preserves grid cell dimensions
    const uniformCropLayout = computeGridLayout(
      [
        makeFrame('u0', 200, 200),
        makeFrame('u1', 200, 200),
        makeFrame('u2', 200, 200),
        makeFrame('u3', 200, 200),
      ],
      {
        ...DEFAULT_GRID_CONFIG,
        columns: 4,
        spacing: 0,
        cellMode: 'original',
        align: 'center',
        trim: false,
        uniformCrop: { top: 20, right: 20, bottom: 20, left: 20, unit: 'px' },
      },
    );
    expect(uniformCropLayout.totalWidth).toBe(800);
    expect(uniformCropLayout.totalHeight).toBe(200);
    expect(uniformCropLayout.placed[0]).toMatchObject({
      cellW: 200,
      cellH: 200,
      drawX: 20,
      drawY: 20,
      drawW: 160,
      drawH: 160,
    });

    // When auto-trim (trim: true) is active, cells tighten to trimmed bounds
    const trimmedDims = new Map<string, { width: number; height: number }>([
      ['f0', { width: 100, height: 100 }],
      ['f1', { width: 100, height: 100 }],
      ['f2', { width: 100, height: 100 }],
      ['f3', { width: 100, height: 100 }],
    ]);
    const trimLayout = computeGridLayout(
      frames,
      {
        ...DEFAULT_GRID_CONFIG,
        columns: 4,
        spacing: 0,
        cellMode: 'original',
        trim: true,
      },
      trimmedDims,
    );
    expect(trimLayout.totalWidth).toBe(400);
    expect(trimLayout.totalHeight).toBe(100);
    expect(trimLayout.placed[0].cellW).toBe(100);
  });

  it('applies transforms.offsetX and offsetY to drawX/drawY while keeping cell geometry unchanged', () => {
    const frames = [
      makeFrame('a', 100, 100, {
        transforms: { flipH: false, flipV: false, opacity: 100, offsetX: 15, offsetY: -20 },
      }),
      makeFrame('b', 100, 100),
    ];

    // Classic dense layout
    const dense = computeGridLayout(frames, {
      ...DEFAULT_GRID_CONFIG,
      columns: 2,
      spacing: 10,
      cellMode: 'uniform',
      uniformSource: 'manual',
      cellSize: { width: 120, height: 120 },
      align: 'center',
    });
    expect(dense.placed[0]).toMatchObject({
      cellX: 0,
      cellY: 0,
      cellW: 120,
      cellH: 120,
      drawX: 15,
      drawY: -20,
      drawW: 120,
      drawH: 120,
    });

    // Sparse / merged layout
    const merged = computeGridLayout(frames, {
      ...DEFAULT_GRID_CONFIG,
      columns: 3,
      spacing: 10,
      cellMode: 'original',
      align: 'center',
      mergedCells: [{ id: 'm1', row: 0, col: 0, rowSpan: 2, colSpan: 2 }],
      minRows: 2,
    });
    expect(merged.placed[0]).toMatchObject({
      cellX: 0,
      cellY: 0,
      cellW: 210,
      cellH: 210,
      drawX: 15,
      drawY: -20,
      drawW: 210,
      drawH: 210,
    });
  });

  it('sizes tracks from divided span dimensions when only merged cells are occupied in original mode', () => {
    const heroOnly = [makeFrame('hero', 1920, 1080)];
    const layout = computeGridLayout(heroOnly, {
      ...DEFAULT_GRID_CONFIG,
      columns: 3,
      spacing: 0,
      cellMode: 'original',
      mergedCells: [{ id: 'm1', row: 0, col: 0, rowSpan: 2, colSpan: 2 }],
      minRows: 2,
    });

    // Base tracks: 1920/2 = 960 wide, 1080/2 = 540 tall -> 2x2 hero cell is exact 1920x1080 (not 3840x2160!)
    expect(layout.placed[0]).toMatchObject({
      cellX: 0,
      cellY: 0,
      cellW: 1920,
      cellH: 1080,
      drawW: 1920,
      drawH: 1080,
    });
    expect(layout.totalWidth).toBe(2880); // 3 * 960
    expect(layout.totalHeight).toBe(1080); // 2 * 540
  });

  it('builds PRD 3.8 compliant Atlas JSON including video naming and duration', () => {
    const frames = [
      makeFrame('img1', 256, 256, {
        source: { type: 'image', fileName: 'hero_idle.png' },
      }),
      makeFrame('vid1', 256, 256, {
        source: {
          type: 'video',
          fileName: 'walk.mp4',
          videoTime: 1.5,
          duration: 0.1,
        },
      }),
    ];
    const grid: GridConfig = { ...DEFAULT_GRID_CONFIG, columns: 2, spacing: 0 };
    const layout = computeGridLayout(frames, grid);
    const atlas = buildAtlasJSON('sheet_2x1_1699.png', layout, grid);

    expect(atlas).toEqual({
      image: 'sheet_2x1_1699.png',
      size: { width: 512, height: 256 },
      grid: { columns: 2, rows: 1, spacing: 0 },
      frames: [
        {
          index: 0,
          name: 'hero_idle.png',
          x: 0,
          y: 0,
          width: 256,
          height: 256,
        },
        {
          index: 1,
          name: 'video_00:01.5',
          x: 256,
          y: 0,
          width: 256,
          height: 256,
          duration: 0.1,
        },
      ],
    });
  });
});

describe('exporter: filename templates & size estimation', () => {
  it('formats both English and Chinese filename templates cleanly', () => {
    const en = formatExportFilename(
      '{preset}_{cols}x{rows}_{timestamp}',
      'Sprite Sheet',
      4,
      2,
      'png',
    );
    expect(en).toMatch(/^Sprite_Sheet_4x2_\d{8}_\d{6}\.png$/);

    const zh = formatExportFilename(
      '{预设名}_{列}x{行}_{时间戳}',
      '九宫格',
      3,
      3,
      '.webp',
    );
    expect(zh).toMatch(/^九宫格_3x3_\d{8}_\d{6}\.webp$/);
  });

  it('estimates export size monotonically by format and quality', () => {
    const pngBytes = estimateExportSizeBytes(1024, 1024, 'png', 0.9);
    const jpgHi = estimateExportSizeBytes(1024, 1024, 'jpeg', 0.95);
    const jpgLo = estimateExportSizeBytes(1024, 1024, 'jpeg', 0.3);
    const webp = estimateExportSizeBytes(1024, 1024, 'webp', 0.8);

    expect(pngBytes).toBeGreaterThan(jpgHi);
    expect(jpgHi).toBeGreaterThan(jpgLo);
    expect(webp).toBeGreaterThan(0);
  });
});

describe('zip: pure TypeScript STORE ZIP & CRC32 integrity', () => {
  it('computes standard IEEE CRC32', () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it('creates valid ZIP binary structure with local, central, and EOCD headers', () => {
    const contentA = new TextEncoder().encode('hello gridstitch');
    const contentB = new TextEncoder().encode('{"frames":[]}');
    const zipBytes = createZipBytes([
      { name: 'sheet_测试.png', data: contentA },
      { name: 'sheet_测试.json', data: contentB },
    ]);
    const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);

    // Local file header signature at offset 0
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // UTF-8 bit flag (0x0800)
    expect(view.getUint16(6, true)).toBe(0x0800);
    // STORE compression method (0)
    expect(view.getUint16(8, true)).toBe(0);
    // Entry 0 CRC32 & size
    expect(view.getUint32(14, true)).toBe(crc32(contentA));
    expect(view.getUint32(18, true)).toBe(contentA.length);

    // EOCD record at the end (last 22 bytes)
    const eocdOffset = zipBytes.length - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    expect(view.getUint16(eocdOffset + 8, true)).toBe(2);
    expect(view.getUint16(eocdOffset + 10, true)).toBe(2);

    // Central directory signature at the offset recorded in EOCD
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    expect(view.getUint32(cdOffset, true)).toBe(0x02014b50);

    const blob = createZipBlob([{ name: 'a.txt', data: contentA }]);
    expect(blob.type).toBe('application/zip');
    expect(blob.size).toBeGreaterThan(contentA.length);
  });
});

describe('videoExtractor: timestamp sampling & frame conversion', () => {
  it('computes fps, interval, and count timestamps within hard 256 cap', () => {
    const byCount = computeSampleTimestamps(
      {
        startTime: 0,
        endTime: 10,
        mode: 'count',
        fps: 2,
        intervalSeconds: 1,
        count: 6,
        maxFrames: 256,
      },
      10,
    );
    expect(byCount.times).toHaveLength(6);
    expect(byCount.times[0]).toBe(0);
    expect(byCount.times[1]).toBeCloseTo(2, 3);
    expect(byCount.stepDuration).toBeCloseTo(2, 3);

    const capped = computeSampleTimestamps(
      {
        startTime: 0,
        endTime: 100,
        mode: 'fps',
        fps: 30,
        intervalSeconds: 1,
        count: 10,
        maxFrames: 500, // should be clamped to hard 256
      },
      100,
    );
    expect(capped.times).toHaveLength(256);

    const byInterval = computeSampleTimestamps(
      {
        startTime: 2,
        endTime: 6,
        mode: 'interval',
        fps: 1,
        intervalSeconds: 2,
        count: 10,
        maxFrames: 256,
      },
      10,
    );
    expect(byInterval.times).toEqual([2, 4, 6]);
  });

  it('converts selected extracted video frames to Frame objects', () => {
    const img = makeSolidImageData(16, 16, [0, 0, 0, 255]);
    const frames = videoFramesToFrames(
      [
        {
          id: 'v1',
          time: 0.5,
          duration: 0.25,
          width: 16,
          height: 16,
          imageData: img,
          thumbnailUrl: '',
          selected: true,
        },
        {
          id: 'v2',
          time: 0.75,
          duration: 0.25,
          width: 16,
          height: 16,
          imageData: img,
          thumbnailUrl: '',
          selected: false,
        },
      ],
      'demo.mp4',
      10,
    );
    expect(frames).toHaveLength(1);
    expect(frames[0].uploadIndex).toBe(10);
    expect(frames[0].source).toEqual({
      type: 'video',
      fileName: 'demo.mp4',
      videoTime: 0.5,
      duration: 0.25,
    });
  });
});

describe('videoExporter & multi-video grid layout', () => {
  it('formats short durations cleanly', () => {
    expect(formatDurationShort(0)).toBe('0:00');
    expect(formatDurationShort(-5)).toBe('0:00');
    expect(formatDurationShort(NaN)).toBe('0:00');
    expect(formatDurationShort(8.4)).toBe('0:08');
    expect(formatDurationShort(84.9)).toBe('1:24');
    expect(formatDurationShort(605)).toBe('10:05');
  });

  it('selects supported MediaRecorder MIME in priority order', () => {
    const orig = globalThis.MediaRecorder;
    try {
      // When MediaRecorder is unavailable
      // @ts-expect-error testing missing MediaRecorder
      delete globalThis.MediaRecorder;
      expect(selectSupportedVideoMime()).toBeNull();

      // Mock MediaRecorder supporting vp9 webm only
      globalThis.MediaRecorder = {
        isTypeSupported: (mime: string) => mime === 'video/webm;codecs=vp9',
      } as unknown as typeof MediaRecorder;
      expect(selectSupportedVideoMime()).toEqual({
        mimeType: 'video/webm;codecs=vp9',
        ext: 'webm',
      });

      // Mock MediaRecorder preferring mp4 avc1
      globalThis.MediaRecorder = {
        isTypeSupported: (mime: string) =>
          mime === 'video/mp4;codecs=avc1' || mime === 'video/webm',
      } as unknown as typeof MediaRecorder;
      expect(selectSupportedVideoMime()).toEqual({
        mimeType: 'video/mp4;codecs=avc1',
        ext: 'mp4',
      });
    } finally {
      globalThis.MediaRecorder = orig;
    }
  });

  it('lays out mixed playable video cells and static image cells in 1大+2小 bento layout', () => {
    const videoHero = makeFrame('v1', 320, 180, {
      source: {
        type: 'video',
        fileName: 'hero_clip.mp4',
        videoUrl: 'blob:mock-hero',
        duration: 12.5,
      },
    });
    const imgSmall = makeFrame('i1', 160, 160, {
      source: { type: 'image', fileName: 'still.png' },
    });
    const videoSmall = makeFrame('v2', 160, 160, {
      source: {
        type: 'video',
        fileName: 'side_clip.webm',
        videoUrl: 'blob:mock-side',
        duration: 4.2,
      },
    });

    const grid: GridConfig = {
      ...DEFAULT_GRID_CONFIG,
      columns: 3,
      spacing: 8,
      cellMode: 'uniform',
      uniformSource: 'manual',
      cellSize: { width: 160, height: 160 },
      mergedCells: [{ id: 'm1', row: 0, col: 0, rowSpan: 2, colSpan: 2 }],
      minRows: 2,
    };

    const layout = computeGridLayout([videoHero, imgSmall, videoSmall], grid);
    expect(layout.totalWidth).toBe(496); // 3*160 + 2*8
    expect(layout.totalHeight).toBe(328); // 2*160 + 1*8
    expect(layout.placed).toHaveLength(3);

    // Video hero in 2x2 merged cell (328x328), 320x180 scaled to 328x184 centered vertically
    expect(layout.placed[0].frame.source.videoUrl).toBe('blob:mock-hero');
    expect(layout.placed[0].cellW).toBe(328);
    expect(layout.placed[0].cellH).toBe(328);
    expect(layout.placed[0].drawW).toBe(328);
    expect(layout.placed[0].drawH).toBe(184);

    // Mixed image & second video in right column
    expect(layout.placed[1]).toMatchObject({
      row: 0,
      col: 2,
      cellX: 336,
      cellY: 0,
    });
    expect(layout.placed[2]).toMatchObject({
      row: 1,
      col: 2,
      cellX: 336,
      cellY: 168,
    });
    expect(layout.placed[2].frame.source.videoUrl).toBe('blob:mock-side');
  });
});
