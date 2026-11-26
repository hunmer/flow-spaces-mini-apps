import type { Slice } from '../types/editor';
import { subtractPolygons } from '../canvas/polygonBooleans';
import { withPolygonPoints, ensurePolygonPoints } from './sliceOps';

/** 与目标 bbox 相交的其他切片（「减去部分」子菜单的数据源）。 */
export function findOverlappingSlices(slices: Slice[], targetId: string): Slice[] {
  const target = slices.find((s) => s.id === targetId);
  if (!target) return [];
  return slices.filter((s) => {
    if (s.id === targetId) return false;
    const ax2 = target.x + target.w;
    const ay2 = target.y + target.h;
    const bx2 = s.x + s.w;
    const by2 = s.y + s.h;
    return target.x < bx2 && s.x < ax2 && target.y < by2 && s.y < ay2;
  });
}

/**
 * 对目标切片依次减去 subtractIds 的重叠区域（几何差集，让出重叠部分，
 * 被减切片原样不动）。结果为空（完全被覆盖）时删除目标并清空选择；
 * 否则用 withPolygonPoints 落成显式 points 提交（bbox 恒等于顶点包围盒）。
 * 返回 null 表示无需提交（目标缺失、无有效减数或差集无实质变化）。
 */
export function subtractFromSlice(
  slices: Slice[],
  targetId: string,
  subtractIds: string[]
): { slices: Slice[]; selectedIds: string[] } | null {
  const target = slices.find((s) => s.id === targetId);
  if (!target) return null;
  const others = subtractIds
    .map((id) => slices.find((s) => s.id === id))
    .filter((s): s is Slice => Boolean(s));
  if (others.length === 0) return null;
  let points = (ensurePolygonPoints(target).points ?? []).slice();
  for (const other of others) {
    // bbox 预检：不相交直接跳过（省去逐边求交）。
    const interLeft = Math.max(target.x, other.x);
    const interTop = Math.max(target.y, other.y);
    const interRight = Math.min(target.x + target.w, other.x + other.w);
    const interBottom = Math.min(target.y + target.h, other.y + other.h);
    if (interRight <= interLeft || interBottom <= interTop) continue;
    const clipPts = ensurePolygonPoints(other).points ?? [];
    points = subtractPolygons(points, clipPts);
    if (points.length < 3) break;
  }
  if (points.length < 3) {
    // 差集退化：目标被完全覆盖，从画布删除（与删除切片同一撤销管线）。
    return { slices: slices.filter((s) => s.id !== targetId), selectedIds: [] };
  }
  const next = withPolygonPoints(target, points);
  // 自检：顶点序列发生实质变化才提交（洞场景/相离时保持原样，无操作）。
  if (!pointSetDiffers(next.points, ensurePolygonPoints(target).points)) return null;
  return {
    slices: slices.map((s) => (s.id === targetId ? next : s)),
    selectedIds: [targetId],
  };
}

/** 顶点序列是否发生实质变化（长度或任一坐标偏移 > 0.5px）。 */
function pointSetDiffers(next: PolyPointList | undefined, prev: PolyPointList | undefined): boolean {
  if (!next || !prev) return true;
  if (next.length !== prev.length) return true;
  return next.some((p, i) => Math.abs(p.x - prev[i].x) > 0.5 || Math.abs(p.y - prev[i].y) > 0.5);
}

type PolyPointList = NonNullable<Slice['points']>;
