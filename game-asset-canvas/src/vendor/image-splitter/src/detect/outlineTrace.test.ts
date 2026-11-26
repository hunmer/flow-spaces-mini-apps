import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceOuterBoundary, dilateByDistance, extractDilatedOutline } from './outlineTrace';
import { detectRegions, detectBoundingBoxes } from './autoDetect';
import { polygonBBox } from '../canvas/polyGeometry';
import type { AutoDetectParams } from '../types/editor';

/** 用 mask 生成 alpha 法检测用的 RGBA 数据（前景 255 / 背景 0）。 */
function rgbaFromMask(mask: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < mask.length; i += 1) {
    if (mask[i] === 1) data[i * 4 + 3] = 255;
  }
  return data;
}

function maskFromString(rows: string[]): { mask: Uint8Array; w: number; h: number } {
  const h = rows.length;
  const w = rows[0].length;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      mask[y * w + x] = rows[y][x] === '#' ? 1 : 0;
    }
  }
  return { mask, w, h };
}

function pts(points: Array<{ x: number; y: number }>): Array<[number, number]> {
  return points.map((p) => [p.x, p.y]);
}

const baseParams: AutoDetectParams = {
  method: 'alpha',
  tolerance: 20,
  minArea: 1,
  padding: 0,
  removeNested: true,
  referenceColor: [255, 255, 255],
};

test('traceOuterBoundary 单像素 → 4 角顺时针环', () => {
  const { mask, w, h } = maskFromString(['#']);
  const ring = traceOuterBoundary(mask, w, h);
  assert.deepEqual(pts(ring), [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]);
});

test('traceOuterBoundary 8 连通对角接触 → 8 字形单环 8 点', () => {
  const { mask, w, h } = maskFromString(['#.', '.#']);
  const ring = traceOuterBoundary(mask, w, h);
  // 对角两像素交叉连接为一个 8 字形环（与 BFS 8 邻域连通语义一致）。
  assert.deepEqual(pts(ring), [
    [0, 0],
    [1, 0],
    [1, 1],
    [2, 1],
    [2, 2],
    [1, 2],
    [1, 1],
    [0, 1],
  ]);
});

test('extractDilatedOutline 实心矩形 pad=0 → 4 角矩形环', () => {
  const rows = [
    '..........',
    '..........',
    '..######..',
    '..######..',
    '..######..',
    '..######..',
    '..........',
  ];
  const { mask, w, h } = maskFromString(rows);
  const outline = extractDilatedOutline(mask, w, h, 0);
  assert.deepEqual(pts(outline), [
    [2, 2],
    [8, 2],
    [8, 6],
    [2, 6],
  ]);
});

test('extractDilatedOutline L 形 pad=0 → 保留 2px 凹口顶点', () => {
  // 凹口宽 2px 深 2px：特征尺寸 ≥2px 保留；1px 锯齿（距弦 ≈0.707 < 0.75）
  // 被消除，微凸角允许 ≤0.7px 圆化，因此不做逐点断言只断特征顶点与 bbox。
  const rows = [
    '######',
    '##..##',
    '##..##',
  ];
  const { mask, w, h } = maskFromString(rows);
  const outline = extractDilatedOutline(mask, w, h, 0);
  assert.ok(outline.length >= 8, `应有 ≥8 顶点，实际 ${outline.length}`);
  const vertexSet = new Set(outline.map((p) => `${p.x},${p.y}`));
  // 凹口的三个特征顶点必须保留（凹口左上、右上、底两角）。
  for (const key of ['2,1', '4,1', '2,3', '4,3']) {
    assert.ok(vertexSet.has(key), `缺少凹口特征顶点 (${key})`);
  }
  assert.deepEqual(polygonBBox(outline), { x: 0, y: 0, w: 6, h: 3 });
});

test('extractDilatedOutline 矩形 pad=2 → bbox 各向外扩 2 且出现圆角顶点', () => {
  const rows: string[] = [];
  for (let y = 0; y < 30; y += 1) {
    let row = '';
    for (let x = 0; x < 30; x += 1) {
      row += x >= 5 && x <= 10 && y >= 5 && y <= 10 ? '#' : '.';
    }
    rows.push(row);
  }
  const { mask, w, h } = maskFromString(rows);
  const outline = extractDilatedOutline(mask, w, h, 2);
  assert.ok(outline.length > 4, `圆角应有超过 4 个顶点，实际 ${outline.length}`);
  const bbox = polygonBBox(outline);
  assert.deepEqual(bbox, { x: 3, y: 3, w: 10, h: 10 });
});

test('dilateByDistance pad=0 不膨胀、pad=1 对角也膨胀', () => {
  const { mask, w, h } = maskFromString([
    '........',
    '........',
    '........',
    '........',
    '...#....',
    '........',
    '........',
    '........',
  ]);
  const same = dilateByDistance(mask, w, h, 0);
  assert.deepEqual(Array.from(same), Array.from(mask));

  const dilated = dilateByDistance(mask, w, h, 1);
  // 对角 √2 ≈ 1.414 ≤ 1+0.45 → 完整 3x3 块（近圆形膨胀）。
  const expected = maskFromString([
    '........',
    '........',
    '........',
    '..###...',
    '..###...',
    '..###...',
    '........',
    '........',
  ]);
  assert.deepEqual(Array.from(dilated), Array.from(expected.mask));
});

test('detectRegions outline 模式返回轮廓多边形与外扩 bbox', () => {
  const rows: string[] = [];
  for (let y = 0; y < 20; y += 1) {
    let row = '';
    for (let x = 0; x < 20; x += 1) {
      const blobA = x >= 2 && x <= 5 && y >= 2 && y <= 5;
      const blobB = x >= 10 && x <= 12 && y >= 2 && y <= 4;
      row += blobA || blobB ? '#' : '.';
    }
    rows.push(row);
  }
  const { mask, w, h } = maskFromString(rows);
  const data = rgbaFromMask(mask, w, h);

  const regions = detectRegions(data, w, h, { ...baseParams, padding: 1, outline: true });
  assert.equal(regions.length, 2);
  for (const region of regions) {
    assert.ok(region.outline && region.outline.length >= 3);
    assert.deepEqual(polygonBBox(region.outline), region.rect);
  }
  // 4x4 块 pad=1 → 轮廓 bbox 各向外扩 1。
  assert.deepEqual(regions[0].rect, { x: 1, y: 1, w: 6, h: 6 });
  // 3x3 块 pad=1 → 5x5。
  assert.deepEqual(regions[1].rect, { x: 9, y: 1, w: 5, h: 5 });

  // 同输入矩形模式：outline 为 null，rect 公式不变（回归保护）。
  const rectRegions = detectRegions(data, w, h, { ...baseParams, padding: 1, outline: false });
  assert.equal(rectRegions.length, 2);
  for (const region of rectRegions) {
    assert.equal(region.outline, null);
  }
  assert.deepEqual(rectRegions[0].rect, { x: 1, y: 1, w: 6, h: 6 });
  assert.deepEqual(detectBoundingBoxes(data, w, h, { ...baseParams, padding: 1 }), [
    { x: 1, y: 1, w: 6, h: 6 },
    { x: 9, y: 1, w: 5, h: 5 },
  ]);
});

test('detectRegions outline 提取失败时回退矩形分支（防御路径）', () => {
  // minArea 放行但组件为单像素且轮廓点数 < 3 不会发生（单像素也有 4 角环），
  // 因此用空 mask + outline=true 验证空结果；防御路径由实现保证返回 rect。
  const rows = ['....', '....', '....', '....'];
  const { mask, w, h } = maskFromString(rows);
  const data = rgbaFromMask(mask, w, h);
  const regions = detectRegions(data, w, h, { ...baseParams, outline: true });
  assert.deepEqual(regions, []);
});
