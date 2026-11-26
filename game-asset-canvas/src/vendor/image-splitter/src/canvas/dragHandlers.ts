import type React from 'react';
import type { DragState, GridParams, Rect, Slice, ViewportState } from '../types/editor';
import { rectsIntersect } from './coordUtils';
import { commitVertexDrag, deleteVertexAt, insertVertexAt, previewVertexDrag } from './polygonEditing';
import {
  clampRectToBounds,
  createSlice,
  MIN_SLICE_SIZE,
  moveSlices,
  normalizeRect,
  resizeSliceWithPoints,
  withPolygonPoints,
} from '../slices/sliceOps';
import { generateGridSlices, updateGuidePosition } from '../detect/gridSplit';

/** 拖拽处理共享上下文：主交互 hook 注入状态与回调，本模块专注拖拽状态机。 */
export interface DragContext {
  imgX: number;
  imgY: number;
  maxW: number;
  maxH: number;
  /** 本次拖拽是否处于 Ctrl/Meta 等比模式（作用于 resize 四角手柄）。 */
  uniform: boolean;
  setDraftRect: (r: Rect | null) => void;
  setMarqueeRect: (r: Rect | null) => void;
  onCropRectChange: (r: Rect | null) => void;
  onViewportChange: (vp: ViewportState) => void;
  onPreviewSlices: (slices: Slice[], gridParams?: GridParams) => void;
  onCommitSlices: (slices: Slice[], selectedIds?: string[], gridParams?: GridParams) => void;
  latestSlicesRef: React.MutableRefObject<Slice[]>;
  latestGridRef: React.MutableRefObject<GridParams>;
  didMutateRef: React.MutableRefObject<boolean>;
}

/**
 * 拖拽 move 统一处理（pen 草稿与 idle 光标之外的全部 kind）：
 * 矩形创建/框选/裁切预览、切片整体移动/resize、多边形顶点拖动、网格参考线。
 */
export function applyDragMove(drag: DragState, ctx: DragContext): void {
  if (drag.kind === 'pan') {
    // pan 的屏幕位移在 ctx 外由调用方通过 drag.startScreen 计算；此处不处理。
    return;
  }
  if (drag.kind === 'create_slice') {
    const raw = normalizeRect(drag.startImgX, drag.startImgY, ctx.imgX, ctx.imgY);
    if (raw.w >= MIN_SLICE_SIZE && raw.h >= MIN_SLICE_SIZE) {
      ctx.setDraftRect(clampRectToBounds(raw, ctx.maxW, ctx.maxH));
    }
    return;
  }
  if (drag.kind === 'marquee') {
    ctx.setMarqueeRect(normalizeRect(drag.startImgX, drag.startImgY, ctx.imgX, ctx.imgY));
    return;
  }
  if (drag.kind === 'crop_box') {
    const raw = normalizeRect(drag.startImgX, drag.startImgY, ctx.imgX, ctx.imgY);
    if (raw.w >= MIN_SLICE_SIZE && raw.h >= MIN_SLICE_SIZE) {
      ctx.onCropRectChange(clampRectToBounds(raw, ctx.maxW, ctx.maxH));
    }
    return;
  }
  if (drag.kind === 'move_slices') {
    const dx = ctx.imgX - drag.startImgX;
    const dy = ctx.imgY - drag.startImgY;
    if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) {
      ctx.didMutateRef.current = true;
      const moved = moveSlices(drag.initialSlices, drag.selectedSet, dx, dy, ctx.maxW, ctx.maxH);
      ctx.latestSlicesRef.current = moved;
      ctx.onPreviewSlices(moved);
    }
    return;
  }
  if (drag.kind === 'resize_slice') {
    ctx.didMutateRef.current = true;
    // 统一路径模型：矩形沿用自由公式（逐像素一致），多边形顶点按 bbox 比例映射；
    // uniform 时四角手柄以对角为锚等比缩放。
    const updated = resizeSliceWithPoints(
      drag.initialSlice,
      drag.handle,
      ctx.imgX - drag.startImgX,
      ctx.imgY - drag.startImgY,
      ctx.maxW,
      ctx.maxH,
      ctx.uniform
    );
    const next = drag.baseSlices.map((s) => (s.id === drag.sliceId ? updated : s));
    ctx.latestSlicesRef.current = next;
    ctx.onPreviewSlices(next);
    return;
  }
  if (drag.kind === 'click_anchor') {
    // 挂起态：up 时按位移决定增删锚点；位移超阈值已由调用方升级为拖拽态。
    return;
  }
  if (drag.kind === 'move_vertex') {
    // 拖动多边形顶点：实时预览（浮点），提交时统一取整并重算 bbox。
    ctx.didMutateRef.current = true;
    const updatedSlices = previewVertexDrag(drag, ctx.imgX, ctx.imgY, ctx.maxW, ctx.maxH);
    ctx.latestSlicesRef.current = updatedSlices;
    ctx.onPreviewSlices(updatedSlices);
    return;
  }
  if (drag.kind === 'drag_guide') {
    ctx.didMutateRef.current = true;
    const nextGrid: GridParams =
      drag.axis === 'col'
        ? { ...drag.baseGrid, colGuides: updateGuidePosition(drag.baseGrid.colGuides, drag.index, ctx.imgX, ctx.maxW) }
        : { ...drag.baseGrid, rowGuides: updateGuidePosition(drag.baseGrid.rowGuides, drag.index, ctx.imgY, ctx.maxH) };
    const nextSlices = generateGridSlices(ctx.maxW, ctx.maxH, nextGrid);
    ctx.latestGridRef.current = nextGrid;
    ctx.latestSlicesRef.current = nextSlices;
    ctx.onPreviewSlices(nextSlices, nextGrid);
  }
}

/** 拖拽 up 的提交处理（pan 的光标恢复由调用方处理）。 */
export function applyDragUp(
  drag: DragState,
  ctx: DragContext,
  view: {
    draftRect: Rect | null;
    marqueeRect: Rect | null;
    slices: Slice[];
    selectedIds: string[];
    onSelectChange: (ids: string[]) => void;
    endScreenX: number;
    endScreenY: number;
  }
): void {
  if (drag.kind === 'pan') return;
  if (drag.kind === 'create_slice') {
    if (view.draftRect && view.draftRect.w >= MIN_SLICE_SIZE && view.draftRect.h >= MIN_SLICE_SIZE) {
      const ns = createSlice(view.draftRect, view.slices.length + 1, ctx.maxW, ctx.maxH, 'manual');
      ctx.onCommitSlices([...view.slices, ns], [ns.id]);
    }
    ctx.setDraftRect(null);
    return;
  }
  if (drag.kind === 'marquee') {
    if (view.marqueeRect && view.marqueeRect.w >= 2 && view.marqueeRect.h >= 2) {
      const hitIds = view.slices.filter((s) => rectsIntersect(view.marqueeRect as Rect, s)).map((s) => s.id);
      view.onSelectChange(
        drag.additive ? Array.from(new Set([...view.selectedIds, ...hitIds])) : hitIds
      );
    }
    ctx.setMarqueeRect(null);
    return;
  }
  if (drag.kind === 'move_slices' && ctx.didMutateRef.current) {
    ctx.onPreviewSlices(drag.initialSlices);
    ctx.onCommitSlices(ctx.latestSlicesRef.current, Array.from(drag.selectedSet));
    return;
  }
  if (drag.kind === 'resize_slice' && ctx.didMutateRef.current) {
    // 提交时把映射后的浮点顶点取整 + bbox 重算（矩形 4 角映射结果恰为新矩形四角）。
    const committed = ctx.latestSlicesRef.current.map((s) =>
      s.id === drag.sliceId && s.points && s.points.length >= 3 ? withPolygonPoints(s, s.points) : s
    );
    ctx.onPreviewSlices(drag.baseSlices);
    ctx.onCommitSlices(committed, [drag.sliceId]);
    return;
  }
  if (drag.kind === 'click_anchor') {
    // 位移 ≤2px 视为点击：vertex=删锚点（保持 ≥3 点），edge=插锚点；
    // 超阈值未升级（边模式拖动）视为取消，不产生任何变更。
    const moved = Math.hypot(view.endScreenX - drag.startScreenX, view.endScreenY - drag.startScreenY);
    if (moved > 2) return;
    const next =
      drag.mode === 'vertex'
        ? deleteVertexAt(drag.initialSlice, drag.vertexIndex)
        : insertVertexAt(drag.initialSlice, drag.edgeIndex, drag.edgePoint);
    if (next === drag.initialSlice) return;
    ctx.onCommitSlices(drag.baseSlices.map((s) => (s.id === drag.sliceId ? next : s)), [drag.sliceId]);
    return;
  }
  if (drag.kind === 'move_vertex' && ctx.didMutateRef.current) {
    const result = commitVertexDrag(drag, ctx.latestSlicesRef.current);
    if (result) {
      ctx.onPreviewSlices(drag.baseSlices);
      ctx.onCommitSlices(result.slices, result.selectedIds);
    }
    return;
  }
  if (drag.kind === 'drag_guide' && ctx.didMutateRef.current) {
    ctx.onPreviewSlices(drag.initialSlices, drag.baseGrid);
    ctx.onCommitSlices(ctx.latestSlicesRef.current, [], ctx.latestGridRef.current);
  }
}
