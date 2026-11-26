import type { PolyPoint, Rect, ViewportState } from '../types/editor';

/**
 * 多边形切片（钢笔工具）的纯几何工具集。
 * 坐标约定：除 hitTestVertex 以屏幕像素为半径外，其余输入输出均为图像自然像素坐标。
 */

/** 计算多边形顶点序列的包围盒（x/y 为最小值，w/h 为跨度）。空数组返回退化矩形。 */
export function polygonBBox(points: PolyPoint[]): Rect {
  if (points.length === 0) {
    return { x: 0, y: 0, w: 0, h: 0 };
  }
  let minX = points[0].x;
  let minY = points[0].y;
  let maxX = points[0].x;
  let maxY = points[0].y;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** 将整组顶点平移 dx/dy，返回新数组（不可变更新，供撤销快照安全共享）。 */
export function translatePoints(points: PolyPoint[], dx: number, dy: number): PolyPoint[] {
  return points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

/** 把顶点限制在图像范围 [0,maxW]×[0,maxH] 内（钢笔落点防溢出）。 */
export function clampPolyPoint(x: number, y: number, maxW: number, maxH: number): PolyPoint {
  return {
    x: Math.min(Math.max(x, 0), Math.max(0, maxW)),
    y: Math.min(Math.max(y, 0), Math.max(0, maxH)),
  };
}

/** 求点 p 到线段 a-b 的最近点（含投影钳制）。 */
function closestPointOnSegment(px: number, py: number, a: PolyPoint, b: PolyPoint): PolyPoint {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) {
    return { x: a.x, y: a.y };
  }
  let t = ((px - a.x) * abx + (py - a.y) * aby) / lenSq;
  t = Math.min(Math.max(t, 0), 1);
  return { x: a.x + abx * t, y: a.y + aby * t };
}

/**
 * 顶点命中测试：把顶点换算到屏幕坐标后按屏幕像素半径比较（缩放无关的命中手感，
 * 与矩形 8 向手柄的 hitTestResizeHandle 一致）。返回顶点下标，未命中返回 -1。
 */
export function hitTestVertex(
  screenX: number,
  screenY: number,
  points: PolyPoint[],
  viewport: ViewportState,
  radiusPx = 7
): number {
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    const vx = p.x * viewport.scale + viewport.panX;
    const vy = p.y * viewport.scale + viewport.panY;
    if (Math.hypot(vx - screenX, vy - screenY) <= radiusPx) {
      return i;
    }
  }
  return -1;
}

/**
 * 查找图像坐标点到多边形边界的最近点：返回 { edgeIndex, point }，
 * edgeIndex 表示「插入到第 edgeIndex+1 个顶点之前」的边（点 i → 点 i+1），
 * point 为该边上的最近点（双击插点即插入该点）。空/退化多边形返回 null。
 */
export function nearestEdgePoint(
  imgX: number,
  imgY: number,
  points: PolyPoint[]
): { edgeIndex: number; point: PolyPoint } | null {
  if (points.length < 2) {
    return null;
  }
  let bestDistSq = Number.POSITIVE_INFINITY;
  let bestIndex = 0;
  let bestPoint: PolyPoint = { x: points[0].x, y: points[0].y };
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const c = closestPointOnSegment(imgX, imgY, a, b);
    const distSq = (c.x - imgX) * (c.x - imgX) + (c.y - imgY) * (c.y - imgY);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIndex = i;
      bestPoint = c;
    }
  }
  return { edgeIndex: bestIndex, point: bestPoint };
}

/** 射线法判断点是否在多边形内（边界按半开区间处理，用于精确 hover 命中）。 */
export function pointInPolygon(imgX: number, imgY: number, points: PolyPoint[]): boolean {
  let inside = false;
  const n = points.length;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const pi = points[i];
    const pj = points[j];
    const intersects = pi.y > imgY !== pj.y > imgY;
    if (intersects) {
      const xAtY = pj.x + ((imgY - pj.y) * (pi.x - pj.x)) / (pi.y - pj.y);
      if (imgX < xAtY) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/**
 * Sutherland-Hodgman 多边形裁剪：把 subject 裁到 clipRect 内（图像边界/裁切框）。
 * 对矩形凸裁剪窗口逐边裁剪；结果顶点数 <3 视为退化，由调用方丢弃。
 */
export function sutherlandHodgmanClip(points: PolyPoint[], clipRect: Rect): PolyPoint[] {
  if (points.length < 3) {
    return [];
  }
  let polygon = points.slice();
  // 依次对矩形的四条内侧边（left/right/top/bottom）裁剪。
  const edges: Array<(p: PolyPoint) => boolean> = [
    (p) => p.x >= clipRect.x,
    (p) => p.x <= clipRect.x + clipRect.w,
    (p) => p.y >= clipRect.y,
    (p) => p.y <= clipRect.y + clipRect.h,
  ];
  for (let edgeIdx = 0; edgeIdx < edges.length; edgeIdx += 1) {
    const test = edges[edgeIdx];
    if (polygon.length === 0) break;
    const input = polygon;
    polygon = [];
    for (let i = 0; i < input.length; i += 1) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      const curIn = test(cur);
      const prevIn = test(prev);
      if (curIn) {
        if (!prevIn) {
          polygon.push(intersectEdge(prev, cur, test));
        }
        polygon.push(cur);
      } else if (prevIn) {
        polygon.push(intersectEdge(prev, cur, test));
      }
    }
  }
  return polygon;
}

/** 求线段 prev→cur 与半平面边界的交点（配合 sutherlandHodgmanClip 的边测试函数）。 */
function intersectEdge(
  prev: PolyPoint,
  cur: PolyPoint,
  test: (p: PolyPoint) => boolean
): PolyPoint {
  let lo = 0;
  let hi = 1;
  // 二分求参数 t，使 test(lerp(prev,cur,t)) 恰好在边界附近翻转。
  for (let iter = 0; iter < 24; iter += 1) {
    const mid = (lo + hi) / 2;
    const mx = prev.x + (cur.x - prev.x) * mid;
    const my = prev.y + (cur.y - prev.y) * mid;
    if (test({ x: mx, y: my }) === test(prev)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const t = (lo + hi) / 2;
  return { x: prev.x + (cur.x - prev.x) * t, y: prev.y + (cur.y - prev.y) * t };
}

/** 缩略图缓存用的顶点签名：粗量化到 0.5px 防止浮点噪声打穿缓存。 */
export function pointsSignature(points: PolyPoint[]): string {
  if (!points || points.length === 0) {
    return '';
  }
  return points.map((p) => `${Math.round(p.x * 2)},${Math.round(p.y * 2)}`).join('|');
}

/**
 * 判断顶点序列是否为轴对齐矩形的四角（统一路径模型下区分「矩形交互」与
 * 「多边形交互」：矩形拖角=resize，多边形拖顶点=形状编辑）。
 * 容差 0.5px，允许取整误差；4 点须与 bbox 四角一一对应。
 */
export function isRectQuad(points: PolyPoint[] | undefined): boolean {
  if (!points || points.length !== 4) return false;
  const b = polygonBBox(points);
  const corners: Array<[number, number]> = [
    [b.x, b.y],
    [b.x + b.w, b.y],
    [b.x + b.w, b.y + b.h],
    [b.x, b.y + b.h],
  ];
  const used = [false, false, false, false];
  for (const p of points) {
    let matched = false;
    for (let i = 0; i < 4; i += 1) {
      if (used[i]) continue;
      if (Math.abs(p.x - corners[i][0]) <= 0.5 && Math.abs(p.y - corners[i][1]) <= 0.5) {
        used[i] = true;
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }
  return true;
}

/** 矩形四角顶点（统一路径模型的矩形隐式路径），顺序 nw → ne → se → sw。 */
export function rectCorners(rect: Rect): PolyPoint[] {
  return [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.w, y: rect.y },
    { x: rect.x + rect.w, y: rect.y + rect.h },
    { x: rect.x, y: rect.y + rect.h },
  ];
}
