import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { FileTab, PenDraftState, PolyPoint, Slice } from '../types/editor';
import { imageToScreen } from './coordUtils';
import { clampPolyPoint, polygonBBox } from './polyGeometry';
import { createSlice, withPolygonPoints } from '../slices/sliceOps';

interface UsePenDraftArgs {
  tab: FileTab;
  onCommitSlices: (slices: Slice[], selectedIds?: string[]) => void;
  onSelectChange: (ids: string[]) => void;
}

export interface PenDraftApi {
  /** 当前钢笔草稿（顶点 + 橡皮筋光标 + 可闭合提示），供渲染层读取。 */
  penDraft: PenDraftState | null;
  /** 渲染期同步的草稿镜像，供回调内读取最新值。 */
  penDraftRef: React.RefObject<PenDraftState | null>;
  /** 草稿闭合提交：≥3 顶点时按 bbox 走现有创建管线（自动命名/撤销栈）。 */
  commitPenDraft: (points: PolyPoint[]) => void;
  /** 判断屏幕点是否落在草稿首点的闭合范围内（10px）。 */
  isNearDraftFirstPoint: (draft: PenDraftState, sx: number, sy: number) => boolean;
  /** pen 工具的按下处理：点击加点 / 点回首点闭合 / 双击闭合；已消费返回 true。 */
  handlePenPointerDown: (
    e: React.PointerEvent<HTMLCanvasElement>,
    sx: number,
    sy: number,
    imgPt: PolyPoint
  ) => boolean;
  /** pen 工具的空闲移动处理：更新橡皮筋预览与闭合提示。 */
  updatePenCursor: (sx: number, sy: number, imgPt: PolyPoint) => void;
}

/** 钢笔草稿状态机：加点/闭合/取消/删点，独立于主交互 hook 以控制文件规模。 */
export function usePenDraft(args: UsePenDraftArgs): PenDraftApi {
  const { tab, onCommitSlices, onSelectChange } = args;
  const [penDraft, setPenDraft] = useState<PenDraftState | null>(null);
  const penDraftRef = useRef<PenDraftState | null>(null);
  penDraftRef.current = penDraft;

  const commitPenDraft = useCallback(
    (points: PolyPoint[]) => {
      if (points.length < 3) return;
      const penBBox = polygonBBox(points);
      const base = createSlice(penBBox, tab.slices.length + 1, tab.width, tab.height, 'pen');
      const ns = withPolygonPoints(base, points);
      onCommitSlices([...tab.slices, ns], [ns.id]);
    },
    [tab.slices, tab.width, tab.height, onCommitSlices]
  );

  const isNearDraftFirstPoint = useCallback(
    (draft: PenDraftState, sx: number, sy: number) => {
      if (draft.points.length < 3) return false;
      const fp = imageToScreen(draft.points[0].x, draft.points[0].y, tab.viewport);
      return Math.hypot(fp.x - sx, fp.y - sy) <= 10;
    },
    [tab.viewport]
  );

  const handlePenPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>, sx: number, sy: number, imgPt: PolyPoint) => {
      const draft = penDraftRef.current;
      if (draft && isNearDraftFirstPoint(draft, sx, sy)) {
        commitPenDraft(draft.points);
        setPenDraft(null);
        return true;
      }
      if (e.detail >= 2 && draft && draft.points.length >= 3) {
        // 双击的第二次点击直接闭合（不再追加重复顶点）。
        commitPenDraft(draft.points);
        setPenDraft(null);
        return true;
      }
      const pt = clampPolyPoint(imgPt.x, imgPt.y, tab.width, tab.height);
      const nextPoints = draft ? [...draft.points, pt] : [pt];
      if (nextPoints.length === 1 && tab.selectedIds.length > 0) {
        // 草稿开始时清空选择，避免 Backspace 同时触发删除选中切片。
        onSelectChange([]);
      }
      setPenDraft({ points: nextPoints, cursor: pt, canClose: false });
      return true;
    },
    [tab.width, tab.height, tab.selectedIds, onSelectChange, commitPenDraft, isNearDraftFirstPoint]
  );

  const updatePenCursor = useCallback(
    (sx: number, sy: number, imgPt: PolyPoint) => {
      const draft = penDraftRef.current;
      if (!draft) return;
      const cur = clampPolyPoint(imgPt.x, imgPt.y, tab.width, tab.height);
      const canClose = isNearDraftFirstPoint(draft, sx, sy);
      setPenDraft({ ...draft, cursor: cur, canClose });
    },
    [tab.width, tab.height, isNearDraftFirstPoint]
  );

  // 钢笔草稿的键盘操作：Esc 取消 / Enter 闭合 / Backspace 删最后一点。
  useEffect(() => {
    if (tab.tool !== 'pen') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const draft = penDraftRef.current;
      if (!draft || draft.points.length === 0) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        setPenDraft(null);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (draft.points.length >= 3) {
          commitPenDraft(draft.points);
        }
        setPenDraft(null);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        const nextPoints = draft.points.slice(0, -1);
        if (nextPoints.length === 0) {
          setPenDraft(null);
        } else {
          setPenDraft({ ...draft, points: nextPoints });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab.tool, commitPenDraft]);

  // 切换工具或切换标签页时丢弃未闭合的钢笔草稿。
  useEffect(() => {
    setPenDraft(null);
  }, [tab.id, tab.tool]);

  // 草稿激活期间强制清空选择：防止全局 Backspace（删除选中切片）与删草稿顶点同时触发。
  useEffect(() => {
    if (penDraft && penDraft.points.length > 0 && tab.selectedIds.length > 0) {
      onSelectChange([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [penDraft]);

  return {
    penDraft,
    penDraftRef,
    commitPenDraft,
    isNearDraftFirstPoint,
    handlePenPointerDown,
    updatePenCursor,
  };
}
