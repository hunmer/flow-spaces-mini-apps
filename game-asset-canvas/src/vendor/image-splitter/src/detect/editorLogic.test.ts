import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { detectBoundingBoxes, removeNestedRects } from './autoDetect';
import { applySecondaryCutoutToBuffer, hasOpaqueSliceBorder } from './secondaryCutout';
import { createGridParams, generateGridSlices, updateGuidePosition } from './gridSplit';
import { translateGridAfterCrop, translateSlicesAfterCrop } from './cropImage';
import { mergeAllGroups, mergeSlicesById } from '../slices/sliceOps';
import { clusterByOverlap, computeOverlapInfo, rectsOverlap } from '../slices/grouping';
import { parseAiWidgetsResponse } from '../ai/parseAiWidgets';
import { DEFAULT_AI_TIMEOUT_MS } from '../ai/aiClient';
import {
  buildUniqueFileNames,
  createSlice,
  moveSlices,
  resizeSliceRect,
  sanitizeFileName,
} from '../slices/sliceOps';
import {
  createFileTab,
  editorReducer,
  initialEditorState,
  MAX_HISTORY_STEPS,
} from '../files/fileModel';
import { resolveTabExportSlices } from '../export/exporter';
import { screenToImage, zoomAtPoint } from '../canvas/coordUtils';

test('autoDetect: alpha, color tolerance, eyedropper, minArea, and padding', () => {
  const w = 40;
  const h = 30;
  const buf = new Uint8ClampedArray(w * h * 4);

  const paintRect = (rx: number, ry: number, rw: number, rh: number, rgba: [number, number, number, number]) => {
    for (let y = ry; y < ry + rh; y++) {
      for (let x = rx; x < rx + rw; x++) {
        const idx = (y * w + x) * 4;
        buf[idx] = rgba[0];
        buf[idx + 1] = rgba[1];
        buf[idx + 2] = rgba[2];
        buf[idx + 3] = rgba[3];
      }
    }
  };

  paintRect(4, 5, 10, 8, [37, 99, 235, 255]);
  paintRect(22, 6, 12, 10, [220, 38, 38, 255]);
  paintRect(36, 26, 2, 2, [16, 185, 129, 255]); // 4px noise

  const alphaBoxes = detectBoundingBoxes(buf, w, h, {
    method: 'alpha',
    tolerance: 10,
    minArea: 10,
    padding: 2,
    referenceColor: [255, 255, 255],
  });
  assert.equal(alphaBoxes.length, 2);
  assert.deepEqual(alphaBoxes[0], { x: 2, y: 3, w: 14, h: 12 });
  assert.deepEqual(alphaBoxes[1], { x: 20, y: 4, w: 16, h: 14 });

  // Solid light background test for color & eyedropper modes
  paintRect(0, 0, w, h, [240, 244, 248, 255]);
  paintRect(5, 5, 8, 8, [20, 30, 180, 255]);
  paintRect(20, 10, 10, 12, [200, 40, 40, 255]);

  const colorBoxes = detectBoundingBoxes(buf, w, h, {
    method: 'color',
    tolerance: 15,
    minArea: 20,
    padding: 0,
    referenceColor: [255, 255, 255],
  });
  assert.equal(colorBoxes.length, 2);
  assert.deepEqual(colorBoxes[0], { x: 5, y: 5, w: 8, h: 8 });
  assert.deepEqual(colorBoxes[1], { x: 20, y: 10, w: 10, h: 12 });

  const eyeBoxes = detectBoundingBoxes(buf, w, h, {
    method: 'eyedropper',
    tolerance: 10,
    minArea: 20,
    padding: 1,
    referenceColor: [240, 244, 248],
  });
  assert.equal(eyeBoxes.length, 2);
  assert.deepEqual(eyeBoxes[0], { x: 4, y: 4, w: 10, h: 10 });
});

test('removeNestedRects: drop fully contained rects, dedupe identical, keep partial overlaps', () => {
  const rects = [
    { x: 0, y: 0, w: 100, h: 100 },
    { x: 10, y: 10, w: 20, h: 20 },
    { x: 200, y: 0, w: 40, h: 40 },
    { x: 40, y: 40, w: 80, h: 80 },
    { x: 5, y: 5, w: 100, h: 100 },
  ];
  const kept = removeNestedRects(rects);
  assert.deepEqual(kept, [
    { x: 0, y: 0, w: 100, h: 100 },
    { x: 200, y: 0, w: 40, h: 40 },
    { x: 40, y: 40, w: 80, h: 80 },
    { x: 5, y: 5, w: 100, h: 100 },
  ]);
  assert.deepEqual(removeNestedRects([
    { x: 1, y: 1, w: 10, h: 10 },
    { x: 1, y: 1, w: 10, h: 10 },
  ]), [{ x: 1, y: 1, w: 10, h: 10 }]);
  assert.deepEqual(removeNestedRects([{ x: 0, y: 0, w: 10, h: 10 }]), [{ x: 0, y: 0, w: 10, h: 10 }]);
});

test('autoDetect: removeNested filters nested connected components, off keeps them', () => {
  const w = 60;
  const h = 40;
  const buf = new Uint8ClampedArray(w * h * 4);
  const fill = (rx: number, ry: number, rw: number, rh: number, rgba: [number, number, number, number]) => {
    for (let y = ry; y < ry + rh; y++) {
      for (let x = rx; x < rx + rw; x++) {
        const idx = (y * w + x) * 4;
        buf[idx] = rgba[0]; buf[idx + 1] = rgba[1]; buf[idx + 2] = rgba[2]; buf[idx + 3] = rgba[3];
      }
    }
  };
  const clear = (rx: number, ry: number, rw: number, rh: number) => fill(rx, ry, rw, rh, [0, 0, 0, 0]);
  fill(2, 2, 50, 36, [37, 99, 235, 255]);
  clear(6, 6, 34, 22);
  fill(10, 10, 12, 8, [220, 38, 38, 255]);

  const base = { method: 'alpha' as const, tolerance: 10, minArea: 4, padding: 0, referenceColor: [255, 255, 255] as [number, number, number] };
  const on = detectBoundingBoxes(buf, w, h, { ...base, removeNested: true });
  assert.equal(on.length, 1);
  assert.deepEqual(on[0], { x: 2, y: 2, w: 50, h: 36 });

  const off = detectBoundingBoxes(buf, w, h, { ...base, removeNested: false });
  assert.equal(off.length, 2);
  assert.deepEqual(off.find((r) => r.w === 12) ?? off[0], { x: 10, y: 10, w: 12, h: 8 });

  const legacy = detectBoundingBoxes(buf, w, h, base);
  assert.equal(legacy.length, 1);
});

test('gridSplit: uniform cells and draggable guide clamping', () => {
  const grid = createGridParams(300, 200, 2, 3, 12);
  assert.deepEqual(grid.colGuides, [100, 200]);
  assert.deepEqual(grid.rowGuides, [100]);

  const cells = generateGridSlices(300, 200, grid);
  assert.equal(cells.length, 6);
  assert.deepEqual({ x: cells[0].x, y: cells[0].y, w: cells[0].w, h: cells[0].h }, { x: 0, y: 0, w: 100, h: 100 });
  assert.deepEqual({ x: cells[5].x, y: cells[5].y, w: cells[5].w, h: cells[5].h }, { x: 200, y: 100, w: 100, h: 100 });

  const movedCols = updateGuidePosition(grid.colGuides, 0, 250, 300);
  assert.equal(movedCols[0], 198); // Clamped before second guide at 200
});

test('cropImage: slice coordinate translation and clipping after crop', () => {
  const s1 = createSlice({ x: 50, y: 60, w: 100, h: 80 }, 1, 500, 500);
  const s2 = createSlice({ x: 10, y: 10, w: 30, h: 30 }, 2, 500, 500); // Outside crop
  const s3 = createSlice({ x: 30, y: 40, w: 60, h: 60 }, 3, 500, 500); // Partially overlapping

  const translated = translateSlicesAfterCrop([s1, s2, s3], { x: 40, y: 50, w: 200, h: 200 });
  assert.equal(translated.length, 2);
  assert.deepEqual(
    { x: translated[0].x, y: translated[0].y, w: translated[0].w, h: translated[0].h },
    { x: 10, y: 10, w: 100, h: 80 }
  );
  assert.deepEqual(
    { x: translated[1].x, y: translated[1].y, w: translated[1].w, h: translated[1].h },
    { x: 0, y: 0, w: 50, h: 50 }
  );

  const grid = createGridParams(400, 400, 4, 4, 8);
  const croppedGrid = translateGridAfterCrop(grid, { x: 50, y: 50, w: 200, h: 200 });
  assert.deepEqual(croppedGrid.colGuides, [50, 150]);
  assert.deepEqual(croppedGrid.rowGuides, [50, 150]);
});

test('parseAiWidgetsResponse: markdown code block extraction, 0-1000 bbox scaling, and 200-char invalid preview', () => {
  const markdownWrapped = `识别结果如下：
\`\`\`json
[
  { "id": "btn_1", "label": "start_button", "type": "button", "bbox": [100, 200, 350, 400] },
  { "id": "icon_1", "label": "shield_icon", "type": "icon", "bbox": [500, 500, 750, 1000] }
]
\`\`\`
以上共 2 个控件。`;

  const res1 = parseAiWidgetsResponse(markdownWrapped, 800, 400);
  assert.equal(res1.ok, true);
  if (res1.ok) {
    assert.equal(res1.slices.length, 2);
    assert.equal(res1.slices[0].name, 'start_button');
    assert.equal(res1.slices[0].type, 'button');
    assert.equal(res1.slices[0].included, true);
    assert.deepEqual(
      { x: res1.slices[0].x, y: res1.slices[0].y, w: res1.slices[0].w, h: res1.slices[0].h },
      { x: 80, y: 80, w: 200, h: 80 }
    );
    assert.deepEqual(
      { x: res1.slices[1].x, y: res1.slices[1].y, w: res1.slices[1].w, h: res1.slices[1].h },
      { x: 400, y: 200, w: 200, h: 200 }
    );
  }

  // Invalid JSON returns exact <= 200 char raw preview
  const longInvalid = `抱歉无法识别：${'X'.repeat(240)}`;
  const badRes = parseAiWidgetsResponse(longInvalid, 800, 400);
  assert.equal(badRes.ok, false);
  if (!badRes.ok) {
    assert.equal(badRes.rawPreview.length, 200);
    assert.ok(badRes.rawPreview.startsWith('抱歉无法识别：'));
  }
  assert.equal(DEFAULT_AI_TIMEOUT_MS, 180_000);
});

test('secondaryCutout: single-slice background removal, interior white preservation, and batch sub-slice split', () => {
  const w = 60;
  const h = 40;
  const buf = new Uint8ClampedArray(w * h * 4);
  const paint = (rx: number, ry: number, rw: number, rh: number, rgba: [number, number, number, number]) => {
    for (let y = ry; y < ry + rh; y++) {
      for (let x = rx; x < rx + rw; x++) {
        const idx = (y * w + x) * 4;
        buf[idx] = rgba[0];
        buf[idx + 1] = rgba[1];
        buf[idx + 2] = rgba[2];
        buf[idx + 3] = rgba[3];
      }
    }
  };

  // Opaque white screenshot background
  paint(0, 0, w, h, [255, 255, 255, 255]);
  // Button at (8, 8, 16, 12) in blue, containing enclosed white text pixels at (12, 12, 6, 4)
  paint(8, 8, 16, 12, [37, 99, 235, 255]);
  paint(12, 12, 6, 4, [255, 255, 255, 255]);
  // Two icons on the right inside one coarse slice (30..58, 4..28)
  paint(34, 8, 8, 10, [22, 163, 74, 255]);
  paint(46, 8, 8, 10, [220, 38, 38, 255]);

  const sBtn = { ...createSlice({ x: 2, y: 2, w: 26, h: 24 }, 1, w, h, 'button'), name: 'btn_start' };
  const sIcons = { ...createSlice({ x: 30, y: 4, w: 28, h: 22 }, 2, w, h, 'icon'), name: 'icon_pair' };

  assert.equal(hasOpaqueSliceBorder(buf, w, h, sBtn), true);

  // 1. Single-slice cutout on sBtn only
  const singleRes = applySecondaryCutoutToBuffer({
    data: buf,
    width: w,
    height: h,
    slices: [sBtn, sIcons],
    targetIds: new Set([sBtn.id]),
    detectParams: { method: 'color', tolerance: 18, minArea: 10, padding: 0, referenceColor: [255, 255, 255] },
    options: { removeBg: true, tightenBounds: true, splitSubSlices: false },
  });

  assert.equal(singleRes.processedCount, 1);
  assert.equal(singleRes.pixelMutated, true);
  assert.deepEqual(
    { x: singleRes.nextSlices[0].x, y: singleRes.nextSlices[0].y, w: singleRes.nextSlices[0].w, h: singleRes.nextSlices[0].h },
    { x: 8, y: 8, w: 16, h: 12 }
  );
  // Untargeted second slice remains untouched
  assert.deepEqual(
    { x: singleRes.nextSlices[1].x, y: singleRes.nextSlices[1].y, w: singleRes.nextSlices[1].w, h: singleRes.nextSlices[1].h },
    { x: 30, y: 4, w: 28, h: 22 }
  );
  // Outer white pixel (4, 4) inside sBtn became transparent (alpha === 0)
  assert.equal(buf[(4 * w + 4) * 4 + 3], 0);
  // Enclosed white text pixel (13, 13) inside blue button stayed opaque (alpha === 255)
  assert.equal(buf[(13 * w + 13) * 4 + 3], 255);

  // 2. Cutout on sIcons with splitSubSlices = true splits into 2 tight slices
  const splitRes = applySecondaryCutoutToBuffer({
    data: buf,
    width: w,
    height: h,
    slices: singleRes.nextSlices,
    targetIds: new Set([sIcons.id]),
    detectParams: { method: 'color', tolerance: 18, minArea: 10, padding: 0, referenceColor: [255, 255, 255] },
    options: { removeBg: true, tightenBounds: true, splitSubSlices: true },
  });
  assert.equal(splitRes.nextSlices.length, 3);
  assert.equal(splitRes.nextSlices[1].name, 'icon_pair_1');
  assert.equal(splitRes.nextSlices[2].name, 'icon_pair_2');
  assert.deepEqual(
    { x: splitRes.nextSlices[1].x, y: splitRes.nextSlices[1].y, w: splitRes.nextSlices[1].w, h: splitRes.nextSlices[1].h },
    { x: 34, y: 8, w: 8, h: 10 }
  );
  // Clear the 4 corner pixels of the blue button (simulating rounded corners) and verify repeat batch cutout is idempotent
  buf[(8 * w + 8) * 4 + 3] = 0;
  buf[(8 * w + 23) * 4 + 3] = 0;
  buf[(19 * w + 8) * 4 + 3] = 0;
  buf[(19 * w + 23) * 4 + 3] = 0;

  const repeatRes = applySecondaryCutoutToBuffer({
    data: buf,
    width: w,
    height: h,
    slices: splitRes.nextSlices,
    targetIds: new Set(splitRes.nextSlices.map((s) => s.id)),
    detectParams: { method: 'color', tolerance: 18, minArea: 10, padding: 0, referenceColor: [255, 255, 255] },
    options: { removeBg: true, tightenBounds: true, splitSubSlices: false },
  });
  assert.deepEqual(
    { x: repeatRes.nextSlices[0].x, y: repeatRes.nextSlices[0].y, w: repeatRes.nextSlices[0].w, h: repeatRes.nextSlices[0].h },
    { x: 8, y: 8, w: 16, h: 12 }
  );
});

test('fileModel: multi-tab isolation, undo/redo, crop undo, and 100-step limit', () => {
  const mkTab = (id: string, name: string) =>
    createFileTab({
      id,
      fileName: name,
      mimeType: 'image/png',
      imageId: `img_${id}`,
      width: 400,
      height: 300,
      thumbnailUrl: 'data:image/png;base64,',
      viewport: { scale: 1, panX: 0, panY: 0 },
    });

  let state = editorReducer(initialEditorState, {
    type: 'ADD_TABS',
    tabs: [mkTab('t1', 'a.png'), mkTab('t2', 'b.png'), mkTab('t3', 'c.png')],
  });
  assert.equal(state.tabs.length, 3);
  assert.equal(state.activeTabId, 't3');

  const sliceA = createSlice({ x: 10, y: 10, w: 50, h: 50 }, 1, 400, 300);
  state = editorReducer(state, { type: 'COMMIT_SLICES', tabId: 't1', slices: [sliceA] });
  assert.equal(state.tabs[0].slices.length, 1);
  assert.equal(state.tabs[0].dirty, true);
  assert.equal(state.tabs[1].slices.length, 0);
  assert.equal(state.tabs[1].dirty, false);

  // Undo only affects t1
  state = editorReducer(state, { type: 'UNDO', tabId: 't1' });
  assert.equal(state.tabs[0].slices.length, 0);
  assert.equal(state.tabs[0].redoStack.length, 1);

  state = editorReducer(state, { type: 'REDO', tabId: 't1' });
  assert.equal(state.tabs[0].slices.length, 1);

  // AssetMode: defaults to 'ui', blocks 'grid' in 'ui', allows 'grid' in 'sprite', and resets 'grid' -> 'select' when switching back to 'ui'
  assert.equal(state.tabs[0].assetMode, 'ui');
  state = editorReducer(state, { type: 'SET_TOOL', tabId: 't1', tool: 'grid' });
  assert.equal(state.tabs[0].tool, 'select');
  state = editorReducer(state, { type: 'SET_ASSET_MODE', tabId: 't1', assetMode: 'sprite' });
  assert.equal(state.tabs[0].assetMode, 'sprite');
  state = editorReducer(state, { type: 'SET_TOOL', tabId: 't1', tool: 'grid' });
  assert.equal(state.tabs[0].tool, 'grid');
  state = editorReducer(state, { type: 'SET_ASSET_MODE', tabId: 't1', assetMode: 'ui' });
  assert.equal(state.tabs[0].assetMode, 'ui');
  assert.equal(state.tabs[0].tool, 'select');

  // Secondary cutout COMMIT_SLICES with newImageId undoes and redoes imageId + slices atomically
  const cutSlice = createSlice({ x: 12, y: 12, w: 40, h: 40 }, 1, 400, 300);
  state = editorReducer(state, {
    type: 'COMMIT_SLICES',
    tabId: 't1',
    slices: [cutSlice],
    newImageId: 'img_t1_cutout',
    thumbnailUrl: 'data:image/png;base64,cut',
  });
  assert.equal(state.tabs[0].imageId, 'img_t1_cutout');
  assert.equal(state.tabs[0].slices[0].w, 40);
  state = editorReducer(state, { type: 'UNDO', tabId: 't1' });
  assert.equal(state.tabs[0].imageId, 'img_t1');
  assert.equal(state.tabs[0].slices[0].w, 50);
  state = editorReducer(state, { type: 'REDO', tabId: 't1' });
  assert.equal(state.tabs[0].imageId, 'img_t1_cutout');
  assert.equal(state.tabs[0].slices[0].w, 40);
  state = editorReducer(state, { type: 'UNDO', tabId: 't1' });
  assert.equal(state.tabs[0].imageId, 'img_t1');

  // Crop commit and undo restores original imageId and dimensions
  state = editorReducer(state, {
    type: 'COMMIT_CROP',
    tabId: 't1',
    newImageId: 'img_t1_cropped',
    width: 200,
    height: 150,
    thumbnailUrl: 'data:image/png;base64,',
    slices: [],
    gridParams: createGridParams(200, 150, 2, 2, 8),
    viewport: { scale: 1, panX: 0, panY: 0 },
  });
  assert.equal(state.tabs[0].imageId, 'img_t1_cropped');
  assert.equal(state.tabs[0].width, 200);

  state = editorReducer(state, { type: 'UNDO', tabId: 't1' });
  assert.equal(state.tabs[0].imageId, 'img_t1');
  assert.equal(state.tabs[0].width, 400);
  assert.equal(state.tabs[0].slices.length, 1);

  // History cap <= 100
  for (let i = 0; i < 115; i++) {
    state = editorReducer(state, {
      type: 'COMMIT_SLICES',
      tabId: 't2',
      slices: [createSlice({ x: i, y: 0, w: 20, h: 20 }, i + 1, 400, 300)],
    });
  }
  assert.equal(state.tabs[1].undoStack.length, MAX_HISTORY_STEPS);
});

test('sliceOps, exporter scope, filename deduplication, and zoom anchor math', () => {
  assert.equal(sanitizeFileName('btn/play:01?.png'), 'btn_play_01_.png');
  const unique = buildUniqueFileNames(['icon*a', 'icon/a', 'icon_a', '   '], '.png');
  assert.deepEqual(unique, ['icon_a.png', 'icon_a_1.png', 'icon_a_2.png', 'slice_4.png']);

  const s1 = { ...createSlice({ x: 0, y: 0, w: 20, h: 20 }, 1, 200, 200, 'icon'), included: true };
  const s2 = { ...createSlice({ x: 30, y: 0, w: 20, h: 20 }, 2, 200, 200, 'button'), included: false };
  const tab = createFileTab({
    id: 'tx',
    fileName: 'ui.png',
    mimeType: 'image/png',
    imageId: 'ix',
    width: 200,
    height: 200,
    thumbnailUrl: '',
    viewport: { scale: 1, panX: 10, panY: 20 },
    initialSlices: [s1, s2],
  });
  assert.equal(resolveTabExportSlices(tab, 'included').length, 1);
  assert.equal(resolveTabExportSlices(tab, 'all').length, 2);

  const moved = moveSlices([s1], new Set([s1.id]), 500, -50, 200, 200);
  assert.deepEqual({ x: moved[0].x, y: moved[0].y }, { x: 180, y: 0 });

  const resized = resizeSliceRect({ x: 20, y: 20, w: 40, h: 40 }, 'nw', -30, 10, 200, 200);
  assert.deepEqual(resized, { x: 0, y: 30, w: 60, h: 30 });

  // Zoom around cursor keeps image point under cursor invariant
  const vp0 = { scale: 1, panX: 50, panY: 40 };
  const before = screenToImage(170, 140, vp0);
  const vp1 = zoomAtPoint(vp0, 170, 140, 2.5);
  const after = screenToImage(170, 140, vp1);
  assert.ok(Math.abs(before.x - after.x) < 1e-6);
  assert.ok(Math.abs(before.y - after.y) < 1e-6);
});

test('PRD compliance: zero emojis across all source files and all UI files < 300 lines', () => {
  const emojiRegex = /\p{Extended_Pictographic}/u;
  const walk = (dir: string): string[] => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const out: string[] = [];
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) out.push(...walk(full));
      else if (/\.(ts|tsx|css)$/.test(e.name) && !e.name.endsWith('.test.ts')) out.push(full);
    }
    return out;
  };

  const files = walk(path.resolve(process.cwd(), 'src'));
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      emojiRegex.test(content),
      false,
      `Found prohibited emoji character in ${file}`
    );
    const lineCount = content.split('\n').length;
    assert.ok(
      lineCount <= 300,
      `File ${file} has ${lineCount} lines, exceeding the 300-line limit`
    );
  }
});

test('rectsOverlap: 边接触不算重叠，面积重叠才算', () => {
  assert.strictEqual(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }), false);
  assert.strictEqual(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }), true);
  assert.strictEqual(rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 20, w: 5, h: 5 }), false);
});

test('computeOverlapInfo: 传递重叠归为一组，独立切片不分组', () => {
  const a = createSlice({ x: 0, y: 0, w: 30, h: 30 }, 1, 400, 300);
  const b = createSlice({ x: 20, y: 0, w: 30, h: 30 }, 2, 400, 300);
  const c = createSlice({ x: 45, y: 0, w: 30, h: 30 }, 3, 400, 300);
  const d = createSlice({ x: 200, y: 200, w: 30, h: 30 }, 4, 400, 300);
  const info = computeOverlapInfo([a, b, c, d]);
  assert.strictEqual(info.groups.length, 1);
  assert.deepStrictEqual(info.groups[0], [a.id, b.id, c.id]);
  assert.strictEqual(info.groupColorOf.get(a.id), info.groupColorOf.get(c.id));
  assert.strictEqual(info.groupIndexOf.has(d.id), false);
});

test('mergeSlicesById: 取包围盒，名称拼接，落位组首', () => {
  const a = createSlice({ x: 10, y: 10, w: 50, h: 50 }, 1, 400, 300);
  const b = createSlice({ x: 40, y: 30, w: 30, h: 20 }, 2, 400, 300);
  const c = createSlice({ x: 200, y: 10, w: 30, h: 30 }, 3, 400, 300);
  const { next, merged } = mergeSlicesById([a, b, c], new Set([a.id, b.id]), 400, 300);
  assert.ok(merged);
  assert.strictEqual(merged.x, 10);
  assert.strictEqual(merged.y, 10);
  assert.strictEqual(merged.w, 60);
  assert.strictEqual(merged.h, 50);
  assert.strictEqual(merged.name, `${a.name}+${b.name}`);
  assert.strictEqual(next.length, 2);
  assert.strictEqual(next[0].id, merged.id);
  assert.strictEqual(next[1].id, c.id);
});

test('mergeAllGroups: 多组一次合并并保留独立切片', () => {
  const a = createSlice({ x: 0, y: 0, w: 30, h: 30 }, 1, 400, 300);
  const b = createSlice({ x: 20, y: 0, w: 30, h: 30 }, 2, 400, 300);
  const c = createSlice({ x: 100, y: 0, w: 30, h: 30 }, 3, 400, 300);
  const d = createSlice({ x: 120, y: 0, w: 30, h: 30 }, 4, 400, 300);
  const e = createSlice({ x: 300, y: 200, w: 20, h: 20 }, 5, 400, 300);
  const info = computeOverlapInfo([a, b, c, d, e]);
  assert.strictEqual(info.groups.length, 2);
  const next = mergeAllGroups([a, b, c, d, e], info.groups, 400, 300);
  assert.strictEqual(next.length, 3);
  assert.strictEqual(next[2].id, e.id);
  assert.strictEqual(next[0].w, 50);
  assert.strictEqual(next[1].w, 50);
});

test('clusterByOverlap: 同组成员相邻，独立切片保持原位', () => {
  const a = createSlice({ x: 0, y: 0, w: 30, h: 30 }, 1, 400, 300);
  const b = createSlice({ x: 100, y: 0, w: 30, h: 30 }, 2, 400, 300);
  const c = createSlice({ x: 10, y: 10, w: 30, h: 30 }, 3, 400, 300);
  const d = createSlice({ x: 200, y: 100, w: 30, h: 30 }, 4, 400, 300);
  const info = computeOverlapInfo([a, b, c, d]);
  assert.strictEqual(info.groupIndexOf.get(a.id), info.groupIndexOf.get(c.id));
  const ordered = clusterByOverlap([a, b, c, d], info.groupIndexOf);
  assert.deepStrictEqual(ordered.map((s) => s.id), [a.id, c.id, b.id, d.id]);
});

test('clusterByOverlap: 输入为组的过滤子集时同样聚集', () => {
  const a = createSlice({ x: 0, y: 0, w: 30, h: 30 }, 1, 400, 300);
  const b = createSlice({ x: 100, y: 0, w: 30, h: 30 }, 2, 400, 300);
  const c = createSlice({ x: 10, y: 10, w: 30, h: 30 }, 3, 400, 300);
  const info = computeOverlapInfo([a, b, c]);
  const ordered = clusterByOverlap([c, b, a], info.groupIndexOf);
  assert.deepStrictEqual(ordered.map((s) => s.id), [c.id, a.id, b.id]);
});
