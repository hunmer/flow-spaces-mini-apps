import type { PolyPoint } from '../types/editor';
import { pointInPolygon } from './polyGeometry';

/** 2D 叉积：>0 表示 c 在有向线段 a→b 左侧，<0 右侧，=0 共线。 */
function cross(a: PolyPoint, b: PolyPoint, c: PolyPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** 求凸包（Andrew 单调链）。输出逆时针环（signedArea2 > 0）。 */
export function convexHull(points: PolyPoint[]): PolyPoint[] {
  if (points.length < 3) return points.slice();
  const pts = points.slice().sort((p, q) => (p.x === q.x ? p.y - q.y : p.x - q.x));
  const build = (items: PolyPoint[]): PolyPoint[] => {
    const out: PolyPoint[] = [];
    for (const p of items) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) {
        out.pop();
      }
      out.push(p);
    }
    return out;
  };
  // 下链（正向）+ 上链（反向）拼接成完整凸包（去掉重复端点）。
  return build(pts).slice(0, -1).concat(build(pts.slice().reverse()).slice(0, -1));
}

/** 环有向面积（两倍）：符号区分环方向。 */
function signedArea2(points: PolyPoint[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s;
}

/** 规范环方向（两环同向是 Weiler-Atherton 组装规则的前提）。 */
function normalizeRing(points: PolyPoint[]): PolyPoint[] {
  return signedArea2(points) < 0 ? points.slice().reverse() : points.slice();
}

/** 判断点是否落在环的某条边上（含端点），返回边号与参数。 */
function pointOnRingEdge(p: PolyPoint, ring: PolyPoint[]): { edge: number; t: number } | null {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-12) continue;
    if (Math.abs(cross(a, b, p)) > 1e-9 * (len + 1)) continue;
    const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len);
    if (t >= -1e-9 && t <= 1 + 1e-9) return { edge: i, t: Math.max(0, Math.min(1, t)) };
  }
  return null;
}

/** 交点（跨边或顶点贴边产生）：kind 描述 A 环行进方向上对 B 的进出。 */
interface XPoint {
  p: PolyPoint;
  kind: 'in' | 'out';
  aIsVertex: boolean;
  aEdge: number;
  aT: number;
  bIsVertex: boolean;
  bEdge: number;
  bT: number;
  aIndex: number;
  bIndex: number;
}

/** 环顶点（组装期）：普通顶点或交点（x 非空）。 */
interface RingVertex {
  p: PolyPoint;
  x: XPoint | null;
}

const EPS = 1e-9;

/**
 * 多边形差集 subject - clip（Weiler-Atherton 顶点追踪）。
 * clip 为凸形（矩形/常见切片）时结果精确；clip 为凹形时按其凸包近似。
 * 交点收集含两类：边-边严格跨越、顶点贴边（同高/共线切片场景）。
 * 结果可能分裂成多块（clip 横穿 subject），此时返回面积最大的一块
 * （其余块被舍弃，简化语义，见任务简报定案）。
 * 特殊情形：subject 完全被 clip 覆盖 → 空；clip 完全落在 subject 内部
 * （洞）→ 返回 subject 原样（洞无法用单环表示，暂不支持）。
 */
export function subtractPolygons(subject: PolyPoint[], clip: PolyPoint[]): PolyPoint[] {
  if (subject.length < 3) return [];
  const hull = convexHull(clip);
  if (hull.length < 3) return subject.slice();
  const A = normalizeRing(subject);
  const B = normalizeRing(hull);
  // 凸包内侧符号（凸环所有边一致），用于跨边交点的进出判定。
  const inner = { x: (B[0].x + B[1].x + B[2].x) / 3, y: (B[0].y + B[1].y + B[2].y) / 3 };
  const innerSign = Math.sign(cross(B[0], B[1], inner)) || 1;
  const inHull = (p: PolyPoint): boolean => pointInPolygon(p.x, p.y, B);
  // 共线场景（同高/贴边切片）的采样点会落在 B 边界线上，此时视为「在 B 内」。
  const inOrOnHull = (p: PolyPoint): boolean => inHull(p) || pointOnRingEdge(p, B) !== null;
  const inA = (p: PolyPoint): boolean => pointInPolygon(p.x, p.y, A);
  const mid = (p: PolyPoint, q: PolyPoint): PolyPoint => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const at = (ring: PolyPoint[], i: number, d: number): PolyPoint => ring[(i + d + ring.length * 2) % ring.length];

  // 坐标去重：顶点重合场景两条规则会收到同一点。
  const xMap = new Map<string, XPoint>();
  const keyOf = (p: PolyPoint): string => `${p.x.toFixed(9)}:${p.y.toFixed(9)}`;
  const addX = (x: XPoint): void => {
    const k = keyOf(x.p);
    if (!xMap.has(k)) xMap.set(k, x);
  };

  // ① 边-边严格跨越交点。
  for (let i = 0; i < A.length; i++) {
    const a0 = A[i];
    const a1 = A[(i + 1) % A.length];
    for (let j = 0; j < B.length; j++) {
      const b0 = B[j];
      const b1 = B[(j + 1) % B.length];
      const d1 = cross(b0, b1, a0);
      const d2 = cross(b0, b1, a1);
      const d3 = cross(a0, a1, b0);
      const d4 = cross(a0, a1, b1);
      if (d1 * d2 >= 0 || d3 * d4 >= 0) continue;
      const t = d1 / (d1 - d2);
      const s = d3 / (d3 - d4);
      const p = { x: a0.x + (a1.x - a0.x) * t, y: a0.y + (a1.y - a0.y) * t };
      addX({
        p,
        kind: Math.sign(d1) * innerSign > 0 ? 'out' : 'in',
        aIsVertex: false, aEdge: i, aT: t,
        bIsVertex: false, bEdge: j, bT: s,
        aIndex: -1, bIndex: -1,
      });
    }
  }

  // ② A 顶点贴在 B 边上（含 B 顶点重合）：相邻边中点内外异侧才算穿越。
  for (let i = 0; i < A.length; i++) {
    const a = A[i];
    const hit = pointOnRingEdge(a, B);
    if (!hit) continue;
    const prevIn = inOrOnHull(mid(a, at(A, i, -1)));
    const nextIn = inOrOnHull(mid(a, at(A, i, 1)));
    if (prevIn === nextIn) continue;
    addX({
      p: { x: a.x, y: a.y },
      kind: prevIn ? 'out' : 'in',
      aIsVertex: true, aEdge: i, aT: 0,
      bIsVertex: false, bEdge: hit.edge, bT: hit.t,
      aIndex: -1, bIndex: -1,
    });
  }

  // ③ B 顶点贴在 A 边上：A 边在该点两侧的内外异侧才算穿越。
  for (let j = 0; j < B.length; j++) {
    const b = B[j];
    const hit = pointOnRingEdge(b, A);
    if (!hit) continue;
    const edgeA = A[hit.edge];
    const edgeB = at(A, hit.edge, 1);
    const dx = edgeB.x - edgeA.x;
    const dy = edgeB.y - edgeA.y;
    const len = Math.hypot(dx, dy) || 1;
    // 沿 A 边方向在 b 两侧各取 0.5px 的采样点判 B 内外（边界视为内）。
    const prevIn = inOrOnHull({ x: b.x - (0.5 * dx) / len, y: b.y - (0.5 * dy) / len });
    const nextIn = inOrOnHull({ x: b.x + (0.5 * dx) / len, y: b.y + (0.5 * dy) / len });
    if (prevIn === nextIn) continue;
    addX({
      p: { x: b.x, y: b.y },
      kind: prevIn ? 'out' : 'in',
      aIsVertex: false, aEdge: hit.edge, aT: hit.t,
      bIsVertex: true, bEdge: j, bT: 0,
      aIndex: -1, bIndex: -1,
    });
  }

  const xs = [...xMap.values()];
  // ④ 无交点：分离（或 clip 被包含 → 洞场景不支持，原样返回）。
  if (xs.length === 0) {
    const anyOutside = A.some((p) => !inHull(p));
    if (anyOutside) return A;
    // A 全在 B 内（完全被覆盖）→ 空差集。
    return [];
  }
  // A 顶点全部位于 B 内且 B 未被 A 完全包含（洞）→ 原样。
  if (A.every((p) => inHull(p)) && B.some((p) => !inA(p) && !pointOnRingEdge(p, A))) return A;

  // ⑤ 构建 A*/B* 顶点表：顶点交点挂原位，边交点按 (边号, 参数) 插入。
  const buildRing = (
    ring: PolyPoint[],
    vKey: 'aIsVertex' | 'bIsVertex',
    eKey: 'aEdge' | 'bEdge',
    tKey: 'aT' | 'bT'
  ): RingVertex[] => {
    const out: RingVertex[] = [];
    for (let i = 0; i < ring.length; i++) {
      const vx = xs.find((x) => x[vKey] && x[eKey] === i);
      out.push({ p: ring[i], x: vx ?? null });
      const onEdge = xs
        .filter((x) => !x[vKey] && x[eKey] === i)
        .sort((m, n) => m[tKey] - n[tKey]);
      for (const x of onEdge) out.push({ p: x.p, x });
    }
    return out;
  };
  const As = buildRing(A, 'aIsVertex', 'aEdge', 'aT');
  const Bs = buildRing(B, 'bIsVertex', 'bEdge', 'bT');
  As.forEach((v, i) => { if (v.x) v.x.aIndex = i; });
  Bs.forEach((v, i) => { if (v.x) v.x.bIndex = i; });

  // ⑥ 交替走环：沿 A 前进，遇入点切 B 反向绕外侧到出点回 A。
  const rings: PolyPoint[][] = [];
  const usedX = new Set<XPoint>();
  const visited = new Set<number>();
  const guardLimit = 4 * (As.length + Bs.length) + 8;
  let start = As.findIndex((v, i) => !v.x && !inHull(v.p) && !visited.has(i));
  if (start < 0) {
    const nx = xs.find((x) => x.kind === 'in' && !usedX.has(x));
    if (nx) start = nx.aIndex;
  }
  while (start >= 0) {
    const startIdx = start;
    const ring: PolyPoint[] = [];
    let ai = startIdx;
    let guard = 0;
    let ok = true;
    while (guard++ < guardLimit) {
      // 回到起点即环闭合。
      if (ring.length > 0 && ai === startIdx) break;
      const v = As[ai];
      if (v.x) {
        if (usedX.has(v.x)) break;
        usedX.add(v.x);
        ring.push(v.p);
        if (v.x.kind === 'in') {
          let bj = v.x.bIndex;
          let bg = 0;
          let back = false;
          while (bg++ <= Bs.length) {
            bj = (bj - 1 + Bs.length) % Bs.length;
            const bv = Bs[bj];
            if (bv.x && bv.x.kind === 'out') {
              usedX.add(bv.x);
              ring.push(bv.p);
              // 出点已在 B 侧入环，A 侧直接从其后继顶点继续。
              ai = (bv.x.aIndex + 1) % As.length;
              back = true;
              break;
            }
            ring.push(bv.p);
          }
          if (!back) { ok = false; break; }
          continue;
        }
      } else {
        ring.push(v.p);
        visited.add(ai);
      }
      ai = (ai + 1) % As.length;
    }
    if (ok && ring.length >= 3) {
      const dedup = dedupeRing(ring);
      if (dedup.length >= 3) rings.push(dedup);
    }
    // 下一个未访问起点：B 外且未收集过的 A 顶点。
    start = As.findIndex((v, i) => !v.x && !inHull(v.p) && !visited.has(i));
  }
  if (rings.length === 0) return A;
  // 分裂多块时保留面积最大的一块（简化语义：不生成 #2 #3 切片）。
  let best = rings[0];
  let bestArea = Math.abs(signedArea2(best));
  for (const r of rings) {
    const area = Math.abs(signedArea2(r));
    if (area > bestArea) {
      best = r;
      bestArea = area;
    }
  }
  return best;
}

/** 去除相邻/首尾重复顶点（交点与顶点重合时产生零长度边）。 */
function dedupeRing(points: PolyPoint[]): PolyPoint[] {
  const out: PolyPoint[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.abs(last.x - p.x) > 1e-9 || Math.abs(last.y - p.y) > 1e-9) {
      out.push(p);
    }
  }
  while (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (Math.abs(first.x - last.x) < 1e-9 && Math.abs(first.y - last.y) < 1e-9) out.pop();
    else break;
  }
  return out;
}
