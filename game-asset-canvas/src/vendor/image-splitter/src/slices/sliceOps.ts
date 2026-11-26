import type { PolyPoint, Rect, ResizeHandle, Slice } from '../types/editor';
import { polygonBBox, rectCorners } from '../canvas/polyGeometry';

export const MIN_SLICE_SIZE = 2;

let idCounter = 0;

export function createSliceId(): string {
  idCounter += 1;
  return `slice_${Date.now().toString(36)}_${idCounter}`;
}

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): Rect {
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

export function clampRectToBounds(rect: Rect, maxW: number, maxH: number): Rect {
  const x = Math.max(0, Math.min(Math.round(rect.x), Math.max(0, maxW - MIN_SLICE_SIZE)));
  const y = Math.max(0, Math.min(Math.round(rect.y), Math.max(0, maxH - MIN_SLICE_SIZE)));
  const w = Math.max(MIN_SLICE_SIZE, Math.min(Math.round(rect.w), maxW - x));
  const h = Math.max(MIN_SLICE_SIZE, Math.min(Math.round(rect.h), maxH - y));
  return { x, y, w, h };
}

export function createSlice(rect: Rect, index: number, maxW: number, maxH: number, type = 'slice'): Slice {
  const clamped = clampRectToBounds(rect, maxW, maxH);
  return {
    id: createSliceId(),
    name: `slice_${String(index).padStart(2, '0')}`,
    type,
    ...clamped,
    included: true,
    // 统一路径模型：矩形切片即 4 角锚点的闭合路径；钢笔切片创建后会被
    // withPolygonPoints 覆盖为真实顶点，其余类型（manual/grid/detected）保持 4 角。
    points: rectCorners(clamped),
  };
}

/** 旧数据归一化：无 points（或不足 3 点）的矩形切片补全 4 角隐式路径。 */
export function ensurePolygonPoints(slice: Slice): Slice {
  if (slice.points && slice.points.length >= 3) return slice;
  return { ...slice, points: rectCorners(slice) };
}

/** 批量归一化（会话恢复/撤销恢复等数据流入入口调用）。 */
export function normalizeSlices(slices: Slice[]): Slice[] {
  return slices.map(ensurePolygonPoints);
}

export function moveSlices(
  slices: Slice[],
  selectedIds: Set<string>,
  dx: number,
  dy: number,
  maxW: number,
  maxH: number
): Slice[] {
  return slices.map((s) => {
    if (!selectedIds.has(s.id)) return s;
    const nx = Math.max(0, Math.min(Math.round(s.x + dx), Math.max(0, maxW - s.w)));
    const ny = Math.max(0, Math.min(Math.round(s.y + dy), Math.max(0, maxH - s.h)));
    // 多边形切片：x/y 被 clamp 后的实际位移同步施加到每个顶点（整数位移，不可变数组）。
    if (s.points && s.points.length > 0) {
      const realDx = nx - s.x;
      const realDy = ny - s.y;
      return {
        ...s,
        x: nx,
        y: ny,
        points: s.points.map((p) => ({ x: p.x + realDx, y: p.y + realDy })),
      };
    }
    return { ...s, x: nx, y: ny };
  });
}

/**
 * 用新顶点序列更新多边形切片：顶点取整到图像像素网格、重算包围盒并保持
 * bbox 与 points 严格一致（x/y/w/h 永远等于 polygonBBox(points)）。
 * 供钢笔闭合创建、顶点拖动/插点/删点提交时统一调用。
 */
export function withPolygonPoints(slice: Slice, points: PolyPoint[]): Slice {
  // `|| 0` 把 round 产生的 -0 归为正零，保证序列化/断言稳定。
  const rounded = points.map((p) => ({ x: Math.round(p.x) || 0, y: Math.round(p.y) || 0 }));
  const bbox = polygonBBox(rounded);
  return { ...slice, ...bbox, points: rounded };
}

export function resizeSliceRect(
  initial: Rect,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  maxW: number,
  maxH: number
): Rect {
  let left = initial.x;
  let top = initial.y;
  let right = initial.x + initial.w;
  let bottom = initial.y + initial.h;

  if (handle.includes('w')) {
    left = Math.max(0, Math.min(right - MIN_SLICE_SIZE, Math.round(initial.x + dx)));
  }
  if (handle.includes('e')) {
    right = Math.min(maxW, Math.max(left + MIN_SLICE_SIZE, Math.round(initial.x + initial.w + dx)));
  }
  if (handle.includes('n')) {
    top = Math.max(0, Math.min(bottom - MIN_SLICE_SIZE, Math.round(initial.y + dy)));
  }
  if (handle.includes('s')) {
    bottom = Math.min(maxH, Math.max(top + MIN_SLICE_SIZE, Math.round(initial.y + initial.h + dy)));
  }

  return {
    x: left,
    y: top,
    w: Math.max(MIN_SLICE_SIZE, right - left),
    h: Math.max(MIN_SLICE_SIZE, bottom - top),
  };
}

/**
 * 统一路径模型下的切片 resize：顶点从旧 bbox 线性映射到新 bbox。
 * 自由模式沿用 resizeSliceRect 的矩形公式（bbox 语义，经典行为不变）；
 * uniform（Ctrl 等比）仅对四角手柄生效——以拖动对角为锚点，按宽比同步缩放高。
 * 矩形 4 点映射结果恒为新矩形四角，与经典矩形 resize 逐像素一致；
 * 多边形整体按 bbox 比例映射（简报语义）。
 */
export function resizeSliceWithPoints(
  slice: Slice,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  maxW: number,
  maxH: number,
  uniform: boolean
): Slice {
  const initial: Rect = { x: slice.x, y: slice.y, w: slice.w, h: slice.h };
  let rect = resizeSliceRect(initial, handle, dx, dy, maxW, maxH);
  if (uniform && handle.length === 2) {
    rect = uniformResizeRect(initial, handle, rect, maxW, maxH);
  }
  const points = slice.points && slice.points.length >= 3 ? slice.points : rectCorners(initial);
  const sx = initial.w > 0 ? rect.w / initial.w : 1;
  const sy = initial.h > 0 ? rect.h / initial.h : 1;
  const mapped = points.map((p) => ({
    x: rect.x + (p.x - initial.x) * sx,
    y: rect.y + (p.y - initial.y) * sy,
  }));
  return { ...slice, ...rect, points: mapped };
}

/** 等比缩放：锚点为 handle 的对角，k 取自由 resize 的宽比（宽未变时退化为高比）。 */
function uniformResizeRect(
  initial: Rect,
  handle: ResizeHandle,
  free: Rect,
  maxW: number,
  maxH: number
): Rect {
  const anchorX = handle.includes('w') ? initial.x + initial.w : initial.x;
  const anchorY = handle.includes('n') ? initial.y + initial.h : initial.y;
  let k = initial.w > 0 ? free.w / initial.w : 1;
  if (Math.abs(k - 1) < 1e-9 && initial.h > 0) k = free.h / initial.h;
  // 锚点固定后两轴可用空间（等比不改变锚点侧），据此夹住 k。
  const availW = handle.includes('w') ? anchorX : maxW - anchorX;
  const availH = handle.includes('n') ? anchorY : maxH - anchorY;
  const maxK = Math.min(
    initial.w > 0 ? availW / initial.w : Number.POSITIVE_INFINITY,
    initial.h > 0 ? availH / initial.h : Number.POSITIVE_INFINITY
  );
  const minK = Math.max(
    initial.w > 0 ? MIN_SLICE_SIZE / initial.w : 0,
    initial.h > 0 ? MIN_SLICE_SIZE / initial.h : 0
  );
  if (k > maxK) k = maxK;
  if (k < minK) k = minK;
  const w = Math.max(MIN_SLICE_SIZE, Math.round(initial.w * k));
  const h = Math.max(MIN_SLICE_SIZE, Math.round(initial.h * k));
  return {
    x: handle.includes('w') ? anchorX - w : anchorX,
    y: handle.includes('n') ? anchorY - h : anchorY,
    w,
    h,
  };
}

export function filterSlices(slices: Slice[], typeFilter: string, searchQuery: string): Slice[] {
  const q = searchQuery.trim().toLowerCase();
  return slices.filter((s) => {
    if (typeFilter && typeFilter !== 'all' && s.type !== typeFilter) return false;
    if (q && !s.name.toLowerCase().includes(q) && !s.type.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function sanitizeFileName(rawName: string, fallback = 'slice'): string {
  const cleaned = rawName
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .replace(/\s+/g, '_');
  return cleaned.length > 0 ? cleaned.slice(0, 120) : fallback;
}

export function buildUniqueFileNames(names: string[], ext = '.png'): string[] {
  const used = new Map<string, number>();
  return names.map((raw, idx) => {
    const base = sanitizeFileName(raw, `slice_${idx + 1}`);
    const lower = base.toLowerCase();
    const count = used.get(lower) ?? 0;
    used.set(lower, count + 1);
    if (count === 0) return `${base}${ext}`;
    let suffix = count;
    while (used.has(`${lower}_${suffix}`)) {
      suffix += 1;
    }
    used.set(`${lower}_${suffix}`, 1);
    return `${base}_${suffix}${ext}`;
  });
}

export function mergeSlicesById(
  slices: Slice[],
  ids: Set<string>,
  maxW: number,
  maxH: number
): { next: Slice[]; merged: Slice | null } {
  const members = slices.filter((s) => ids.has(s.id));
  if (members.length < 2) return { next: slices, merged: null };
  const unionRect = {
    x: Math.min(...members.map((s) => s.x)),
    y: Math.min(...members.map((s) => s.y)),
    w: 0,
    h: 0,
  };
  unionRect.w = Math.max(...members.map((s) => s.x + s.w)) - unionRect.x;
  unionRect.h = Math.max(...members.map((s) => s.y + s.h)) - unionRect.y;
  const first = members[0];
  const merged = {
    ...createSlice(unionRect, 1, maxW, maxH, first.type),
    name: members.map((m) => m.name).join('+'),
    included: members.every((m) => m.included),
    // 合并结果继承首成员所在的分组
    ...(first.groupId ? { groupId: first.groupId, groupName: first.groupName } : {}),
  };
  const firstIdx = slices.findIndex((s) => ids.has(s.id));
  const rest = slices.filter((s) => !ids.has(s.id));
  const next = [...rest.slice(0, firstIdx), merged, ...rest.slice(firstIdx)];
  return { next, merged };
}

export function mergeAllGroups(slices: Slice[], groups: string[][], maxW: number, maxH: number): Slice[] {
  const mergedIds = new Set(groups.flat());
  const mergedByFirstId = new Map<string, string[]>();
  groups.forEach((ids) => mergedByFirstId.set(ids[0], ids));
  const result: Slice[] = [];
  slices.forEach((s) => {
    const ids = mergedByFirstId.get(s.id);
    if (ids) {
      const { merged } = mergeSlicesById(slices, new Set(ids), maxW, maxH);
      if (merged) result.push(merged);
      return;
    }
    if (!mergedIds.has(s.id)) result.push(s);
  });
  return result;
}
