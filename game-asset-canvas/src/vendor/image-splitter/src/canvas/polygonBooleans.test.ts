import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PolyPoint, Slice } from '../types/editor';
import { pointInPolygon, polygonBBox, rectCorners } from './polyGeometry';
import { convexHull, subtractPolygons } from './polygonBooleans';
import { createSlice, withPolygonPoints } from '../slices/sliceOps';
import { subtractFromSlice } from '../slices/sliceSubtract';

/** 构造矩形环（nw→ne→se→sw）。 */
const rect = (x: number, y: number, w: number, h: number): PolyPoint[] =>
  rectCorners({ x, y, w, h });

/** 顶点集合近似相等（忽略顺序，容差 0.01px）。 */
function samePointSet(a: PolyPoint[], b: PolyPoint[]): boolean {
  if (a.length !== b.length) return false;
  const rest = b.slice();
  for (const p of a) {
    const i = rest.findIndex((q) => Math.abs(q.x - p.x) <= 0.01 && Math.abs(q.y - p.y) <= 0.01);
    if (i < 0) return false;
    rest.splice(i, 1);
  }
  return true;
}

test('convexHull 对凹形输入给出凸包四角', () => {
  const concave: PolyPoint[] = [
    { x: 0, y: 0 },
    { x: 50, y: 50 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];
  const hull = convexHull(concave);
  assert.equal(hull.length, 4);
  assert.ok(samePointSet(hull, rect(0, 0, 100, 100)));
});

test('subtractPolygons：角重叠得到 L 形单环（顶点+包含+bbox）', () => {
  const A = rect(0, 0, 100, 100);
  const B = rect(50, 50, 150, 150);
  const out = subtractPolygons(A, B);
  assert.equal(out.length, 6);
  assert.ok(samePointSet(out, [
    { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 },
    { x: 50, y: 50 }, { x: 50, y: 100 }, { x: 0, y: 100 },
  ]));
  // L 形内部保留、被减角丢弃。
  assert.ok(pointInPolygon(25, 25, out));
  assert.ok(pointInPolygon(75, 25, out));
  assert.ok(pointInPolygon(25, 75, out));
  assert.ok(!pointInPolygon(75, 75, out));
  const bb = polygonBBox(out);
  assert.equal(bb.x, 0);
  assert.equal(bb.y, 0);
  assert.equal(bb.w, 100);
  assert.equal(bb.h, 100);
});

test('subtractPolygons：完全被覆盖返回空（删除目标语义）', () => {
  const A = rect(10, 10, 50, 50);
  const B = rect(0, 0, 100, 100);
  assert.deepEqual(subtractPolygons(A, B), []);
});

test('subtractPolygons：相离返回主体原样', () => {
  const A = rect(0, 0, 100, 100);
  const B = rect(200, 200, 50, 50);
  const out = subtractPolygons(A, B);
  assert.equal(out.length, 4);
  assert.ok(samePointSet(out, A));
});

test('subtractPolygons：clip 落在 subject 内部（洞）返回原样', () => {
  const A = rect(0, 0, 100, 100);
  const B = rect(25, 25, 50, 50);
  const out = subtractPolygons(A, B);
  assert.ok(samePointSet(out, A));
});

test('subtractPolygons：同高贴边切片（端点落在边上）正确减去左半', () => {
  // 网格相邻切片的典型形态：B 与 A 同高、右边缘切入 A 内部。
  const A = rect(0, 0, 100, 100);
  const B = rect(-50, 0, 100, 100);
  const out = subtractPolygons(A, B);
  assert.equal(out.length, 4);
  assert.ok(samePointSet(out, rect(50, 0, 50, 100)));
});

test('subtractPolygons：共线零重叠（贴边相切）返回主体原样', () => {
  const A = rect(0, 0, 100, 100);
  const B = rect(-100, 0, 100, 100);
  const out = subtractPolygons(A, B);
  assert.ok(samePointSet(out, A));
});

test('subtractFromSlice：减去角重叠替换目标且被减切片不动', () => {
  const slices: Slice[] = [
    createSlice({ x: 0, y: 0, w: 100, h: 100 }, 0, 1000, 1000, 'manual'),
    createSlice({ x: 50, y: 50, w: 100, h: 100 }, 1, 1000, 1000, 'manual'),
  ];
  const [a, b] = slices;
  const res = subtractFromSlice(slices, a.id, [b.id]);
  assert.ok(res);
  const target = res.slices.find((s) => s.id === a.id);
  assert.ok(target);
  assert.equal(target.points?.length, 6);
  // 被减切片保持不变。
  const kept = res.slices.find((s) => s.id === b.id);
  assert.deepEqual(kept, b);
  // bbox 恒等于顶点包围盒。
  const bb = polygonBBox(target.points ?? []);
  assert.deepEqual({ x: target.x, y: target.y, w: target.w, h: target.h }, bb);
  assert.deepEqual(res.selectedIds, [a.id]);
});

test('subtractFromSlice：完全覆盖删除目标并清空选择', () => {
  const slices: Slice[] = [
    createSlice({ x: 10, y: 10, w: 50, h: 50 }, 0, 1000, 1000, 'manual'),
    createSlice({ x: 0, y: 0, w: 100, h: 100 }, 1, 1000, 1000, 'manual'),
  ];
  const res = subtractFromSlice(slices, slices[0].id, [slices[1].id]);
  assert.ok(res);
  assert.equal(res.slices.length, 1);
  assert.deepEqual(res.selectedIds, []);
});

test('subtractFromSlice：无实质变化（洞场景）返回 null 不提交', () => {
  const a = createSlice({ x: 0, y: 0, w: 100, h: 100 }, 0, 1000, 1000, 'manual');
  const b = createSlice({ x: 25, y: 25, w: 50, h: 50 }, 1, 1000, 1000, 'manual');
  assert.equal(subtractFromSlice([a, b], a.id, [b.id]), null);
});

test('subtractFromSlice：贴边相切（零面积重叠）返回 null', () => {
  const a = createSlice({ x: 0, y: 0, w: 100, h: 100 }, 0, 1000, 1000, 'manual');
  // 手动覆写 x 绕过 createSlice 的边界钳制（clamp 会把 -50 拉回 0 变成真实重叠）。
  const b = { ...createSlice({ x: 0, y: 0, w: 50, h: 100 }, 1, 1000, 1000, 'manual'), x: -50 };
  assert.equal(subtractFromSlice([a, b], a.id, [b.id]), null);
});

test('subtractFromSlice：多边形目标减矩形得到剩余多边形', () => {
  const tri = withPolygonPoints(
    createSlice({ x: 0, y: 0, w: 100, h: 100 }, 0, 1000, 1000, 'pen'),
    [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }]
  );
  // 矩形切掉三角右侧角块，剩余主体单块（不分裂）。
  const rectSlice = createSlice({ x: 50, y: 0, w: 50, h: 50 }, 1, 1000, 1000, 'manual');
  const res = subtractFromSlice([tri, rectSlice], tri.id, [rectSlice.id]);
  assert.ok(res);
  const target = res.slices.find((s) => s.id === tri.id);
  assert.ok(target);
  assert.ok((target.points?.length ?? 0) >= 3);
  // 剩余部分不含被减块内部点，保留未重叠区域。
  assert.ok(!pointInPolygon(70, 20, target.points ?? []));
  assert.ok(pointInPolygon(25, 25, target.points ?? []));
});
