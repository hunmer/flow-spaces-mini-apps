import { useCallback, useRef, useState } from 'react';
import type React from 'react';
import type { DragState, FileTab, GridParams, Rect, Slice, ViewportState } from '../types/editor';
import { hitTestSlice, screenToImage, zoomAtPoint } from './coordUtils';
import { hitTestGridGuide, resolveIdleCursor } from './cursorUtils';
import { createPinchTracker } from './pinchTracker';
import { handleSelectedSliceDown, upgradeClickAnchor } from './polygonEditing';
import { makeSliceContextMenu } from './contextMenuHandlers';
import { applyDragMove, applyDragUp, type DragContext } from './dragHandlers';
import { usePenDraft } from './usePenDraft';
import { pickPixelColor } from '../files/imageLoader';

interface UseCanvasInteractionProps {
  tab: FileTab;
  img: HTMLImageElement | undefined;
  spacePressed: boolean;
  onViewportChange: (vp: ViewportState) => void;
  onSelectChange: (ids: string[]) => void;
  onHoverChange: (id: string | null) => void;
  onPreviewSlices: (slices: Slice[], gridParams?: GridParams) => void;
  onCommitSlices: (slices: Slice[], selectedIds?: string[], gridParams?: GridParams) => void;
  onCropRectChange: (rect: Rect | null) => void;
  onEyedropperPick: (rgb: [number, number, number]) => void;
  /** 右键命中切片时请求弹出上下文菜单（坐标为视口像素，供 fixed 定位）。 */
  onSliceContextMenu?: (info: { sliceId: string; x: number; y: number }) => void;
}

export function useCanvasInteraction(p: UseCanvasInteractionProps) {
  const dragRef = useRef<DragState | null>(null);
  const viewportZoomRef = useRef(p.onViewportChange);
  viewportZoomRef.current = p.onViewportChange;
  const pinch = useRef(createPinchTracker((vp) => viewportZoomRef.current(vp))).current;
  const [draftRect, setDraftRect] = useState<Rect | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<Rect | null>(null);
  const [cursor, setCursor] = useState<string>('default');
  // Ctrl 等比缩放提示（拖 resize 四角手柄且按住 Ctrl/Meta 时为真）。
  const [uniformHint, setUniformHint] = useState(false);
  const didMutateRef = useRef(false);
  const latestSlicesRef = useRef<Slice[]>(p.tab.slices);
  const latestGridRef = useRef<GridParams>(p.tab.gridParams);
  latestSlicesRef.current = p.tab.slices;
  latestGridRef.current = p.tab.gridParams;

  // 钢笔草稿状态机（加点/闭合/键盘），独立模块以控制本文件规模。
  const pen = usePenDraft({ tab: p.tab, onCommitSlices: p.onCommitSlices, onSelectChange: p.onSelectChange });

  const getLocal = (
    e: React.PointerEvent<HTMLCanvasElement> | React.WheelEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>
  ) => {
    const b = e.currentTarget.getBoundingClientRect();
    return { sx: e.clientX - b.left, sy: e.clientY - b.top };
  };

  /** 拖拽处理上下文：把状态与回调打包给 dragHandlers 的拖拽状态机（uniform=当前 Ctrl 等比态）。 */
  const makeCtx = (imgX: number, imgY: number, uniform: boolean): DragContext => ({
    imgX,
    imgY,
    maxW: p.tab.width,
    maxH: p.tab.height,
    uniform,
    setDraftRect,
    setMarqueeRect,
    onCropRectChange: p.onCropRectChange,
    onViewportChange: p.onViewportChange,
    onPreviewSlices: p.onPreviewSlices,
    onCommitSlices: p.onCommitSlices,
    latestSlicesRef,
    latestGridRef,
    didMutateRef,
  });

  const onWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const { sx, sy } = getLocal(e);
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      p.onViewportChange(zoomAtPoint(p.tab.viewport, sx, sy, p.tab.viewport.scale * factor));
    },
    [p.tab.viewport, p.onViewportChange]
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!p.img) return;
      const { sx, sy } = getLocal(e);
      const imgPt = screenToImage(sx, sy, p.tab.viewport);
      e.currentTarget.setPointerCapture(e.pointerId);
      didMutateRef.current = false;

      if (pinch.down(e.pointerId, sx, sy, p.tab.viewport)) {
        dragRef.current = null;
        setDraftRect(null);
        setMarqueeRect(null);
        setCursor('default');
        return;
      }

      if (e.button === 1 || p.spacePressed || p.tab.tool === 'pan') {
        dragRef.current = { kind: 'pan', startScreenX: sx, startScreenY: sy, initialViewport: p.tab.viewport };
        setCursor('grabbing');
        return;
      }
      if (e.button !== 0) return;

      // 钢笔工具优先于 alt 框选：pen 模式下 alt+点击仍为加点（草稿内）。
      if (p.tab.tool === 'pen') {
        pen.handlePenPointerDown(e, sx, sy, imgPt);
        return;
      }
      if (e.altKey) {
        dragRef.current = { kind: 'create_slice', startImgX: imgPt.x, startImgY: imgPt.y };
        setCursor('crosshair');
        return;
      }
      if (p.tab.tool === 'crop') {
        dragRef.current = { kind: 'crop_box', startImgX: imgPt.x, startImgY: imgPt.y };
        p.onCropRectChange(null);
        return;
      }
      if (p.tab.tool === 'detect' && p.tab.detectParams.method === 'eyedropper') {
        if (imgPt.x >= 0 && imgPt.x < p.tab.width && imgPt.y >= 0 && imgPt.y < p.tab.height) {
          p.onEyedropperPick(pickPixelColor(p.img, imgPt.x, imgPt.y));
          return;
        }
      }
      if (p.tab.tool === 'grid') {
        const guideHit = hitTestGridGuide(p.tab, sx, sy);
        if (guideHit) {
          dragRef.current = {
            kind: 'drag_guide',
            axis: guideHit.axis,
            index: guideHit.index,
            baseGrid: p.tab.gridParams,
            initialSlices: p.tab.slices,
          };
          return;
        }
      }
      if (p.tab.selectedIds.length === 1) {
        const sel = p.tab.slices.find((s) => s.id === p.tab.selectedIds[0]);
        if (sel) {
          // 单选中统一入口：双击边=插点、顶点/手柄=拖拽、Ctrl/Alt 点=增删锚点挂起。
          const r = handleSelectedSliceDown(
            sel, e, sx, sy, imgPt.x, imgPt.y, p.tab.viewport, p.tab.slices, p.onCommitSlices
          );
          if (r === 'committed') return;
          if (r) {
            dragRef.current = r;
            return;
          }
        }
      }

      const hit = hitTestSlice(imgPt.x, imgPt.y, p.tab.slices);
      if (hit) {
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          const next = p.tab.selectedIds.includes(hit.id)
            ? p.tab.selectedIds.filter((id) => id !== hit.id)
            : [...p.tab.selectedIds, hit.id];
          p.onSelectChange(next);
          return;
        }
        const nextSelected = p.tab.selectedIds.includes(hit.id) ? p.tab.selectedIds : [hit.id];
        p.onSelectChange(nextSelected);
        dragRef.current = {
          kind: 'move_slices',
          startImgX: imgPt.x,
          startImgY: imgPt.y,
          initialSlices: p.tab.slices,
          selectedSet: new Set(nextSelected),
        };
        return;
      }

      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        dragRef.current = { kind: 'marquee', startImgX: imgPt.x, startImgY: imgPt.y, additive: true };
        return;
      }
      p.onSelectChange([]);
      if (p.tab.tool === 'select') {
        dragRef.current = { kind: 'create_slice', startImgX: imgPt.x, startImgY: imgPt.y };
      }
    },
    [p.img, p.tab, p.spacePressed, p.onSelectChange, p.onCropRectChange, p.onEyedropperPick, pen]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const { sx, sy } = getLocal(e);
      const imgPt = screenToImage(sx, sy, p.tab.viewport);

      if (pinch.move(e.pointerId, sx, sy)) return;

      const drag = dragRef.current;

      if (!drag) {
        if (p.tab.tool === 'pen') {
          // pen 模式：统一十字光标；草稿激活时更新橡皮筋预览与闭合提示。
          setCursor('crosshair');
          if (p.tab.hoveredId !== null) p.onHoverChange(null);
          pen.updatePenCursor(sx, sy, imgPt);
          return;
        }
        const idle = resolveIdleCursor(p.tab, sx, sy, imgPt.x, imgPt.y, p.spacePressed);
        setCursor(idle.cursor);
        if (idle.hoveredSliceId !== p.tab.hoveredId) p.onHoverChange(idle.hoveredSliceId);
        return;
      }
      if (drag.kind === 'pan') {
        p.onViewportChange({
          scale: drag.initialViewport.scale,
          panX: drag.initialViewport.panX + (sx - drag.startScreenX),
          panY: drag.initialViewport.panY + (sy - drag.startScreenY),
        });
        return;
      }
      let activeDrag: DragState = drag;
      if (drag.kind === 'click_anchor') {
        // 修饰键点击挂起态：位移 >2px 升级为拖拽（边模式不可升级=取消），否则保持挂起。
        const moved = Math.hypot(sx - drag.startScreenX, sy - drag.startScreenY);
        if (moved > 2) {
          const upgraded = upgradeClickAnchor(drag);
          if (!upgraded) {
            dragRef.current = null;
            return;
          }
          dragRef.current = upgraded;
          activeDrag = upgraded;
        } else return;
      }
      const uniform = e.ctrlKey || e.metaKey;
      // 等比提示实时切换：仅 resize 四角手柄 + Ctrl/Meta 时显示。
      const showHint = activeDrag.kind === 'resize_slice' && activeDrag.handle.length === 2 && uniform;
      if (showHint !== uniformHint) setUniformHint(showHint);
      applyDragMove(activeDrag, makeCtx(imgPt.x, imgPt.y, uniform));
    },
    [p.tab, p.spacePressed, p.onHoverChange, p.onViewportChange, pen, uniformHint]
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      pinch.up(e.pointerId);
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;

      if (drag.kind === 'pan') {
        setCursor(p.spacePressed || p.tab.tool === 'pan' ? 'grab' : 'default');
        return;
      }
      const { sx, sy } = getLocal(e);
      const imgPt = screenToImage(sx, sy, p.tab.viewport);
      applyDragUp(drag, makeCtx(imgPt.x, imgPt.y, false), {
        draftRect,
        marqueeRect,
        slices: p.tab.slices,
        selectedIds: p.tab.selectedIds,
        onSelectChange: p.onSelectChange,
        endScreenX: sx,
        endScreenY: sy,
      });
      setUniformHint(false);
    },
    [draftRect, marqueeRect, p.spacePressed, p.tab, p.onSelectChange]
  );

  /** 右键点中选中多边形的顶点：删除该顶点（保持 ≥3 点），直接提交进撤销栈。 */
  const onContextMenu = useCallback(
    makeSliceContextMenu({
      tab: p.tab,
      img: p.img,
      penDraftRef: pen.penDraftRef,
      onSelectChange: p.onSelectChange,
      onCommitSlices: p.onCommitSlices,
      onSliceContextMenu: p.onSliceContextMenu ?? (() => {}),
    }),
    [p.tab, p.img, p.onCommitSlices, p.onSelectChange, p.onSliceContextMenu, pen.penDraftRef]
  );

  return {
    draftRect,
    marqueeRect,
    penDraft: pen.penDraft,
    cursor,
    uniformHint,
    onWheel,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onContextMenu,
  };
}
