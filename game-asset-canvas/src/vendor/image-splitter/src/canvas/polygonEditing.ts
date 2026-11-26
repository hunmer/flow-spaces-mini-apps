import type { DragState, PolyPoint, ResizeHandle, Slice, ViewportState } from '../types/editor';
import { clampPolyPoint, hitTestVertex, isRectQuad, nearestEdgePoint, polygonBBox } from './polyGeometry';
import { hitTestResizeHandle } from './coordUtils';
import { withPolygonPoints } from '../slices/sliceOps';

/** move_vertex 拖拽态的窄化类型。 */
export type MoveVertexDrag = Extract<DragState, { kind: 'move_vertex' }>;

/** click_anchor 挂起态的窄化类型。 */
export type ClickAnchorDrag = Extract<DragState, { kind: 'click_anchor' }>;

/** 矩形四角顶点（nw→ne→se→sw）对应的 resize 手柄。 */
const RECT_VERTEX_HANDLE: ResizeHandle[] = ['nw', 'ne', 'se', 'sw'];

/**
 * 锚点悬停信息：type='vertex' 且 handle 非空 = 矩形角顶点（用对应 resize 光标）；
 * type='vertex' 且 handle 为空 = 多边形顶点（move 光标）；type='resize' = 整体缩放手柄。
 */
export type AnchorHover =
  | { type: 'vertex'; handle: ResizeHandle | null }
  | { type: 'resize'; handle: ResizeHandle }
  | null;

/**
 * 顶点手柄命中：选中切片在屏幕半径 7px 内的顶点索引，未命中返回 -1。
 * 命中后由调用方构造 move_vertex 拖拽态（beginVertexDrag）。
 */
export function hitSelectedVertex(
  sel: Slice,
  sx: number,
  sy: number,
  viewport: ViewportState
): number {
  if (!sel.points || sel.points.length < 3) return -1;
  return hitTestVertex(sx, sy, sel.points, viewport);
}

/** 构造顶点拖拽态：从当前指针位置开始拖动多边形的第 vertexIndex 个顶点。 */
export function beginVertexDrag(
  sel: Slice,
  vertexIndex: number,
  imgX: number,
  imgY: number,
  baseSlices: Slice[]
): DragState {
  return {
    kind: 'move_vertex',
    sliceId: sel.id,
    vertexIndex,
    startImgX: imgX,
    startImgY: imgY,
    initialSlice: sel,
    baseSlices,
  };
}

/** 在 edgeIndex+1 处插入顶点（click_anchor 边模式的提交动作）。 */
export function insertVertexAt(sel: Slice, edgeIndex: number, point: PolyPoint): Slice {
  const base = sel.points ?? [];
  const nextPoints = [...base.slice(0, edgeIndex + 1), point, ...base.slice(edgeIndex + 1)];
  return withPolygonPoints(sel, nextPoints);
}

/** 删除第 vertexIndex 个顶点（保持 ≥3 点；不足或越界时原样返回）。 */
export function deleteVertexAt(sel: Slice, vertexIndex: number): Slice {
  const base = sel.points ?? [];
  if (base.length <= 3 || vertexIndex < 0 || vertexIndex >= base.length) return sel;
  return withPolygonPoints(sel, base.filter((_, i) => i !== vertexIndex));
}

/** 双击边中点附近插入顶点（8/scale 像素内）；未命中返回 null。瞬时提交。 */
export function insertVertexOnEdge(
  sel: Slice,
  imgX: number,
  imgY: number,
  viewport: ViewportState
): Slice | null {
  if (!sel.points || sel.points.length < 3) return null;
  const edge = nearestEdgePoint(imgX, imgY, sel.points);
  if (!edge) return null;
  const dist = Math.hypot(edge.point.x - imgX, edge.point.y - imgY);
  if (dist > 8 / viewport.scale) return null;
  return insertVertexAt(sel, edge.edgeIndex, edge.point);
}

/** 右键删除顶点：命中返回删点后的切片（保持 ≥3 点），未命中返回 null。 */
export function deleteVertexAtScreen(
  sel: Slice,
  sx: number,
  sy: number,
  viewport: ViewportState
): Slice | null {
  if (!sel.points || sel.points.length <= 3) return null;
  const vi = hitTestVertex(sx, sy, sel.points, viewport);
  if (vi < 0) return null;
  const deleted = deleteVertexAt(sel, vi);
  return deleted === sel ? null : deleted;
}

/** 构造 resize 拖拽态（记录完整初始切片供统一路径模型的顶点映射）。 */
function makeResizeDrag(
  sel: Slice,
  handle: ResizeHandle,
  imgX: number,
  imgY: number,
  baseSlices: Slice[]
): DragState {
  return {
    kind: 'resize_slice',
    sliceId: sel.id,
    handle,
    startImgX: imgX,
    startImgY: imgY,
    initialRect: { x: sel.x, y: sel.y, w: sel.w, h: sel.h },
    initialSlice: sel,
    baseSlices,
  };
}

/** 构造修饰键点击锚点的挂起态（up 时按位移决定增删点或升级拖拽）。 */
function makeClickAnchor(
  sel: Slice,
  mode: 'vertex' | 'edge',
  vertexIndex: number,
  edgeIndex: number,
  edgePoint: PolyPoint,
  sx: number,
  sy: number,
  imgX: number,
  imgY: number,
  upgrade: ClickAnchorDrag['upgrade'],
  baseSlices: Slice[]
): DragState {
  return {
    kind: 'click_anchor',
    sliceId: sel.id,
    mode,
    vertexIndex,
    edgeIndex,
    edgePoint,
    startScreenX: sx,
    startScreenY: sy,
    startImgX: imgX,
    startImgY: imgY,
    initialSlice: sel,
    baseSlices,
    upgrade,
  };
}

/**
 * select 工具下已单选中切片的指针按下锚点判定（双击插点由调用方先行处理，
 * 避免首击挂起+次击再插的双重点）。命中顺序：
 * ① 顶点：修饰键→click_anchor 挂起删点；无修饰：矩形角→resize、多边形→move_vertex。
 * ② bbox resize 手柄（矩形=边中点圆点，多边形=bbox 角圆点）→ resize。
 * ③ 修饰键且命中边（≤8/scale 像素）→ click_anchor(edge)（up 时插点）。
 * 未命中返回 null，由调用方走切片拖动 / 框选等后续分支。
 */
export function resolveSliceAnchorDown(
  sel: Slice,
  e: { detail: number; ctrlKey: boolean; metaKey: boolean; altKey: boolean },
  sx: number,
  sy: number,
  imgX: number,
  imgY: number,
  viewport: ViewportState,
  baseSlices: Slice[]
): DragState | null {
  const points = sel.points && sel.points.length >= 3 ? sel.points : null;
  if (!points) return null;
  const modifier = e.ctrlKey || e.metaKey || e.altKey;
  // freeform 标志：矩形转钢笔后拖角走顶点移动（自由变形），不再走 resize。
  const rect = isRectQuad(points) && !sel.freeform;
  const vi = hitTestVertex(sx, sy, points, viewport);
  if (vi >= 0) {
    // ① 顶点命中：修饰键挂起删点；矩形角走 resize、多边形顶点走形状编辑。
    if (modifier) {
      const upgrade: ClickAnchorDrag['upgrade'] = rect
        ? { kind: 'resize', handle: RECT_VERTEX_HANDLE[vi % 4] }
        : { kind: 'move_vertex' };
      return makeClickAnchor(sel, 'vertex', vi, -1, { x: 0, y: 0 }, sx, sy, imgX, imgY, upgrade, baseSlices);
    }
    if (rect) return makeResizeDrag(sel, RECT_VERTEX_HANDLE[vi % 4], imgX, imgY, baseSlices);
    return beginVertexDrag(sel, vi, imgX, imgY, baseSlices);
  }
  // ② bbox 整体缩放手柄（矩形四角已被①拦截，实际多为边中点/多边形 bbox 角）。
  const handle = hitTestResizeHandle(sx, sy, sel, viewport);
  if (handle) return makeResizeDrag(sel, handle, imgX, imgY, baseSlices);
  // ③ 修饰键 + 边命中 → 插点挂起（up 时插入 edgeIndex+1 处）。
  if (modifier) {
    const edge = nearestEdgePoint(imgX, imgY, points);
    if (edge) {
      const dist = Math.hypot(edge.point.x - imgX, edge.point.y - imgY);
      if (dist <= 8 / viewport.scale) {
        return makeClickAnchor(sel, 'edge', -1, edge.edgeIndex, edge.point, sx, sy, imgX, imgY, null, baseSlices);
      }
    }
  }
  return null;
}

/** click_anchor 拖动升级：位移超阈值时按预置目标转换拖拽态；不可升级返回 null（取消）。 */
export function upgradeClickAnchor(drag: ClickAnchorDrag): DragState | null {
  const u = drag.upgrade;
  if (!u) return null;
  if (u.kind === 'resize') {
    return {
      kind: 'resize_slice',
      sliceId: drag.sliceId,
      handle: u.handle,
      startImgX: drag.startImgX,
      startImgY: drag.startImgY,
      initialRect: { x: drag.initialSlice.x, y: drag.initialSlice.y, w: drag.initialSlice.w, h: drag.initialSlice.h },
      initialSlice: drag.initialSlice,
      baseSlices: drag.baseSlices,
    };
  }
  return beginVertexDrag(drag.initialSlice, drag.vertexIndex, drag.startImgX, drag.startImgY, drag.baseSlices);
}

/**
 * 单选中切片的指针按下统一入口：双击边=插点（瞬时提交进撤销栈），
 * 其余交 resolveSliceAnchorDown。返回 DragState（拖拽/挂起）、'committed'（已提交）或 null。
 */
export function handleSelectedSliceDown(
  sel: Slice,
  e: { detail: number; ctrlKey: boolean; metaKey: boolean; altKey: boolean },
  sx: number,
  sy: number,
  imgX: number,
  imgY: number,
  viewport: ViewportState,
  baseSlices: Slice[],
  commit: (slices: Slice[], selectedIds: string[]) => void
): DragState | 'committed' | null {
  if (e.detail >= 2 && sel.points && sel.points.length >= 3) {
    const updated = insertVertexOnEdge(sel, imgX, imgY, viewport);
    if (updated) {
      commit(baseSlices.map((s) => (s.id === sel.id ? updated : s)), [sel.id]);
      return 'committed';
    }
  }
  return resolveSliceAnchorDown(sel, e, sx, sy, imgX, imgY, viewport, baseSlices);
}

/** 锚点悬停命中（供光标层使用）：矩形角顶点/整体缩放手柄 → 对应 resize 光标；多边形顶点 → move。 */
export function resolveAnchorHoverCursor(
  sel: Slice,
  sx: number,
  sy: number,
  viewport: ViewportState
): AnchorHover {
  const points = sel.points ?? [];
  if (points.length < 3) return null;
  const vi = hitTestVertex(sx, sy, points, viewport);
  if (vi >= 0) {
    const rect = isRectQuad(points) && !sel.freeform;
    return { type: 'vertex', handle: rect ? RECT_VERTEX_HANDLE[vi % 4] : null };
  }
  const handle = hitTestResizeHandle(sx, sy, sel, viewport);
  if (handle) return { type: 'resize', handle };
  return null;
}

/** 顶点拖动实时预览：被拖顶点钳制到图像边界，浮点预览（提交时取整）。 */
export function previewVertexDrag(
  drag: MoveVertexDrag,
  imgX: number,
  imgY: number,
  maxW: number,
  maxH: number
): Slice[] {
  const dx = imgX - drag.startImgX;
  const dy = imgY - drag.startImgY;
  const basePoints: PolyPoint[] = drag.initialSlice.points ?? [];
  const nextPoints = basePoints.map((pt, i) =>
    i === drag.vertexIndex
      ? clampPolyPoint(pt.x + dx, pt.y + dy, maxW, maxH)
      : pt
  );
  const bbox = polygonBBox(nextPoints);
  const updated = { ...drag.initialSlice, ...bbox, points: nextPoints };
  return drag.baseSlices.map((s) => (s.id === drag.sliceId ? updated : s));
}

/** 顶点拖动提交：浮点顶点取整 + bbox 重算，走矩形 resize 同款撤销管线。 */
export function commitVertexDrag(
  drag: MoveVertexDrag,
  latestSlices: Slice[]
): { slices: Slice[]; selectedIds: string[] } | null {
  const preview = latestSlices.find((s) => s.id === drag.sliceId);
  if (!preview || !preview.points || preview.points.length < 3) return null;
  const updated = withPolygonPoints(preview, preview.points);
  return {
    slices: latestSlices.map((s) => (s.id === drag.sliceId ? updated : s)),
    selectedIds: [drag.sliceId],
  };
}
