import test from 'node:test';
import assert from 'node:assert/strict';
import type { Slice, ViewportState } from '../types/editor';
import {
  createSlice,
  ensurePolygonPoints,
  moveSlices,
  normalizeSlices,
  resizeSliceRect,
  resizeSliceWithPoints,
  withPolygonPoints,
} from '../slices/sliceOps';
import { translateSlicesAfterCrop } from '../detect/cropImage';
import {
  clampPolyPoint,
  hitTestVertex,
  isRectQuad,
  nearestEdgePoint,
  pointInPolygon,
  pointsSignature,
  polygonBBox,
  rectCorners,
  sutherlandHodgmanClip,
  translatePoints,
} from './polyGeometry';

/** 三角形 + 单点集的常用样本 */
const TRIANGLE = [
  { x: 10, y: 10 },
  { x: 60, y: 10 },
  { x: 35, y: 60 },
];

const VIEWPORT: ViewportState = { scale: 1, panX: 0, panY: 0 };

function makePolySlice(points: Array<{ x: number; y: number }>): Slice {
  const base = createSlice(polygonBBox(points), 0, 1000, 1000, 'pen');
  return withPolygonPoints(base, points);
}

test('polygonBBox: 计算顶点包围盒，空数组回退零矩形', () => {
  assert.deepEqual(polygonBBox(TRIANGLE), { x: 10, y: 10, w: 50, h: 50 });
  assert.deepEqual(polygonBBox([]), { x: 0, y: 0, w: 0, h: 0 });
});

test('translatePoints: 整体平移且不修改原数组', () => {
  const moved = translatePoints(TRIANGLE, 5, -3);
  assert.deepEqual(moved[0], { x: 15, y: 7 });
  assert.deepEqual(moved[2], { x: 40, y: 57 });
  // 原数组不可变
  assert.deepEqual(TRIANGLE[0], { x: 10, y: 10 });
});

test('clampPolyPoint: 顶点被钳制到图像边界内', () => {
  assert.deepEqual(clampPolyPoint(-5, 12, 100, 80), { x: 0, y: 12 });
  assert.deepEqual(clampPolyPoint(50, 999, 100, 80), { x: 50, y: 80 });
});

test('pointInPolygon: 射线法命中内部、排除外部', () => {
  assert.equal(pointInPolygon(35, 20, TRIANGLE), true);
  assert.equal(pointInPolygon(10, 40, TRIANGLE), false);
  assert.equal(pointInPolygon(200, 200, TRIANGLE), false);
});

test('nearestEdgePoint: 返回最近边上的插入点与边索引', () => {
  // 底边 (60,10)->(35,60)：垂足落在边上
  const hit = nearestEdgePoint(48, 35, TRIANGLE);
  assert.ok(hit);
  assert.equal(hit.edgeIndex, 1);
  // 顶点正上方命中第一条边 (10,10)->(60,10)
  const top = nearestEdgePoint(30, 10, TRIANGLE);
  assert.ok(top);
  assert.deepEqual(top.point, { x: 30, y: 10 });
});

test('hitTestVertex: 屏幕半径内命中顶点索引', () => {
  const vp: ViewportState = { scale: 2, panX: 100, panY: 50 };
  // 图像坐标 (10,10) → 屏幕 (100+20, 50+20) = (120,70)
  assert.equal(hitTestVertex(122, 72, TRIANGLE, vp, 7), 0);
  assert.equal(hitTestVertex(200, 200, TRIANGLE, vp, 7), -1);
  assert.equal(hitTestVertex(120, 70, TRIANGLE, VIEWPORT, 7), -1);
});

test('sutherlandHodgmanClip: 包含/相交/相离三种裁剪结果', () => {
  // 裁剪窗口完全包含三角形 → 原样返回（顶点数一致）
  const inside = sutherlandHodgmanClip(TRIANGLE, { x: 0, y: 0, w: 100, h: 100 });
  assert.equal(inside.length, 3);
  // 裁剪窗口切掉右半 → 顶点数增加（凸多边形被平面切割）
  const cut = sutherlandHodgmanClip(TRIANGLE, { x: 0, y: 0, w: 40, h: 100 });
  assert.ok(cut.length >= 3);
  // 所有裁剪结果的顶点都必须落在窗口内（二分求交有 ~1e-5 量级浮点误差）
  for (const p of cut) {
    assert.ok(p.x >= -1e-4 && p.x <= 40 + 1e-4);
    assert.ok(p.y >= -1e-4 && p.y <= 100 + 1e-4);
  }
  // 完全相离 → 空数组
  const outside = sutherlandHodgmanClip(TRIANGLE, { x: 500, y: 500, w: 10, h: 10 });
  assert.equal(outside.length, 0);
});

test('pointsSignature: 相同形状相同、不同形状不同、矩形为空串', () => {
  const a = pointsSignature(TRIANGLE);
  const b = pointsSignature(translatePoints(TRIANGLE, 0, 0));
  const c = pointsSignature([...TRIANGLE.slice(0, 2), { x: 35, y: 61 }]);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(pointsSignature([]), '');
  assert.equal(pointsSignature(undefined as unknown as Array<{ x: number; y: number }>), '');
});

test('withPolygonPoints: 顶点取整并重算 bbox，保证一致性', () => {
  const base = createSlice({ x: 0, y: 0, w: 1, h: 1 }, 0, 1000, 1000, 'pen');
  const next = withPolygonPoints(base, [
    { x: 10.4, y: 10.6 },
    { x: 50.2, y: 10.2 },
    { x: 30, y: 55.9 },
  ]);
  assert.deepEqual(next.points, [
    { x: 10, y: 11 },
    { x: 50, y: 10 },
    { x: 30, y: 56 },
  ]);
  assert.deepEqual(polygonBBox(next.points ?? []), { x: next.x, y: next.y, w: next.w, h: next.h });
});

test('moveSlices: 多边形切片平移时顶点同步移动且 clamp', () => {
  const poly = makePolySlice(TRIANGLE);
  const moved = moveSlices([poly], new Set([poly.id]), 20, 20, 1000, 1000);
  const m = moved[0];
  assert.ok(m.points);
  assert.deepEqual(m.points[0], { x: 30, y: 30 });
  assert.deepEqual(m.points[1], { x: 80, y: 30 });
  // 平移后 bbox 与顶点包围盒仍一致
  assert.deepEqual(polygonBBox(m.points), { x: m.x, y: m.y, w: m.w, h: m.h });
  // 越界平移被钳制
  const clamped = moveSlices([poly], new Set([poly.id]), 2000, 0, 100, 100);
  const c = clamped[0];
  assert.ok(c.points);
  assert.equal(c.x + c.w, 100);
  assert.deepEqual(polygonBBox(c.points), { x: c.x, y: c.y, w: c.w, h: c.h });
});

test('translateSlicesAfterCrop: 多边形顶点级裁剪与平移', () => {
  const poly = makePolySlice(TRIANGLE); // bbox (10,10)-(60,60)
  // 完全保留
  const kept = translateSlicesAfterCrop([poly], { x: 0, y: 0, w: 100, h: 100 });
  assert.equal(kept.length, 1);
  assert.ok(kept[0].points);
  assert.deepEqual(kept[0].points, TRIANGLE);
  // 裁掉右侧 x>40 的区域：保留的顶点全部在 x≤40
  const cut = translateSlicesAfterCrop([poly], { x: 0, y: 0, w: 40, h: 100 });
  assert.equal(cut.length, 1);
  assert.ok(cut[0].points && cut[0].points.length >= 3);
  for (const p of cut[0].points ?? []) {
    assert.ok(p.x <= 40 + 1e-9);
  }
  // 裁剪后再平移：cropRect 有偏移时坐标减去偏移
  const shifted = translateSlicesAfterCrop([poly], { x: 10, y: 10, w: 100, h: 100 });
  assert.equal(shifted.length, 1);
  const sp = shifted[0].points ?? [];
  assert.deepEqual(sp[0], { x: 0, y: 0 });
  // 完全相离 → 丢弃
  const dropped = translateSlicesAfterCrop([poly], { x: 500, y: 500, w: 20, h: 20 });
  assert.equal(dropped.length, 0);
});

test('多边形裁剪后 bbox 与顶点保持一致（不变式）', () => {
  const pts = [
    { x: 5, y: 5 },
    { x: 95, y: 5 },
    { x: 95, y: 95 },
    { x: 5, y: 95 },
  ];
  const poly = makePolySlice(pts);
  const out = translateSlicesAfterCrop([poly], { x: 30, y: 30, w: 40, h: 40 });
  assert.equal(out.length, 1);
  const s = out[0];
  assert.ok(s.points && s.points.length >= 3);
  assert.deepEqual(polygonBBox(s.points), { x: s.x, y: s.y, w: s.w, h: s.h });
});

test('isRectQuad: 矩形四角识别、轮转顺序与 0.5px 容差', () => {
  const rectPts = [
    { x: 10, y: 20 },
    { x: 110, y: 20 },
    { x: 110, y: 80 },
    { x: 10, y: 80 },
  ];
  assert.equal(isRectQuad(rectPts), true);
  // 顶点轮转后仍是同一矩形
  assert.equal(isRectQuad([...rectPts.slice(1), rectPts[0]]), true);
  // 三角形不是矩形
  assert.equal(isRectQuad(TRIANGLE), false);
  // 容差内的小数漂移仍视为矩形
  const drift = rectPts.map((p) => ({ x: p.x + 0.4, y: p.y - 0.4 }));
  assert.equal(isRectQuad(drift), true);
  assert.equal(isRectQuad(undefined), false);
});

test('ensurePolygonPoints / normalizeSlices: 旧数据隐式补矩形四角', () => {
  const legacy = createSlice({ x: 0, y: 0, w: 40, h: 20 }, 0, 100, 100);
  const upgraded = ensurePolygonPoints({ ...legacy, points: undefined });
  assert.ok(upgraded.points && upgraded.points.length === 4);
  assert.deepEqual(polygonBBox(upgraded.points), { x: 0, y: 0, w: 40, h: 20 });
  const out = normalizeSlices([
    { ...legacy, points: undefined },
    makePolySlice(TRIANGLE),
  ]);
  assert.equal(out.length, 2);
  assert.ok(isRectQuad(out[0].points));
  assert.equal(isRectQuad(out[1].points), false);
});

test('resizeSliceWithPoints: 矩形自由缩放与经典 resize 逐像素一致', () => {
  const initial = { x: 20, y: 20, w: 40, h: 30 };
  const slice = createSlice(initial, 0, 200, 200);
  const classic = resizeSliceRect(initial, 'se', 15, 25, 200, 200);
  const moved = resizeSliceWithPoints(slice, 'se', 15, 25, 200, 200, false);
  assert.deepEqual(
    { x: moved.x, y: moved.y, w: moved.w, h: moved.h },
    classic
  );
  assert.ok(isRectQuad(moved.points));
  assert.deepEqual(moved.points, rectCorners(classic));
});

test('resizeSliceWithPoints: Ctrl 等比缩放以对角为锚', () => {
  const slice = createSlice({ x: 20, y: 20, w: 100, h: 80 }, 0, 500, 500);
  // nw 往左 10px：自由宽 110，等比 k=1.1，锚=se(120,100)
  const out = resizeSliceWithPoints(slice, 'nw', -10, 0, 500, 500, true);
  assert.deepEqual(
    { x: out.x, y: out.y, w: out.w, h: out.h },
    { x: 10, y: 12, w: 110, h: 88 }
  );
  assert.ok(isRectQuad(out.points));
});

test('resizeSliceWithPoints: 等比受图像边界夹取不越界', () => {
  // x=0 的矩形无法向左放大：availW=anchorX=0
  const slice = createSlice({ x: 0, y: 20, w: 100, h: 80 }, 0, 200, 200);
  const out = resizeSliceWithPoints(slice, 'nw', -50, 0, 200, 200, true);
  assert.deepEqual(
    { x: out.x, y: out.y, w: out.w, h: out.h },
    { x: 0, y: 20, w: 100, h: 80 }
  );
});

test('resizeSliceWithPoints: 多边形顶点按 bbox 比例线性映射', () => {
  const poly = makePolySlice(TRIANGLE); // bbox {x:10,y:10,w:50,h:50}
  const out = resizeSliceWithPoints(poly, 'se', 50, 50, 1000, 1000, false);
  assert.deepEqual(
    { x: out.x, y: out.y, w: out.w, h: out.h },
    { x: 10, y: 10, w: 100, h: 100 }
  );
  assert.deepEqual(out.points, [
    { x: 10, y: 10 },
    { x: 110, y: 10 },
    { x: 60, y: 110 },
  ]);
});
