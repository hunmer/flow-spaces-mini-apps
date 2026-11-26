import type React from 'react';
import type { FileTab, PenDraftState, Slice } from '../types/editor';
import { hitTestSlice, screenToImage } from './coordUtils';
import { deleteVertexAtScreen } from './polygonEditing';

/** 右键菜单目标（x/y 为视口像素坐标，供 fixed 定位使用）。 */
export interface SliceMenuTarget {
  sliceId: string;
  x: number;
  y: number;
}

/** makeSliceContextMenu 的依赖集合。 */
export interface SliceContextMenuDeps {
  tab: FileTab;
  img: HTMLImageElement | undefined;
  penDraftRef: { current: PenDraftState | null };
  onSelectChange: (ids: string[]) => void;
  onCommitSlices: (slices: Slice[], selectedIds?: string[]) => void;
  onSliceContextMenu: (target: SliceMenuTarget) => void;
}

/**
 * 构造画布右键处理器（从 useCanvasInteraction 抽出以控制文件规模）。
 * 命中优先级：选中多边形顶点删点（既有行为）→ 钢笔草稿放行 →
 * 命中切片弹自定义上下文菜单（矩形转钢笔/减去部分）→ 未命中放行系统菜单。
 */
export function makeSliceContextMenu(d: SliceContextMenuDeps) {
  return (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!d.img) return;
    const b = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - b.left;
    const sy = e.clientY - b.top;
    // ① 选中多边形顶点上右键：删点（优先于上下文菜单）。
    if (d.tab.selectedIds.length === 1) {
      const sel = d.tab.slices.find((s) => s.id === d.tab.selectedIds[0]);
      if (sel && sel.points) {
        const updated = deleteVertexAtScreen(sel, sx, sy, d.tab.viewport);
        if (updated) {
          e.preventDefault();
          d.onCommitSlices(
            d.tab.slices.map((s) => (s.id === sel.id ? updated : s)),
            [sel.id]
          );
          return;
        }
      }
    }
    // ② 钢笔草稿绘制中不弹菜单，放行默认行为。
    if (d.penDraftRef.current) return;
    // ③ 命中切片：阻止系统菜单，选中该切片并请求上下文菜单。
    const imgPt = screenToImage(sx, sy, d.tab.viewport);
    const hit = hitTestSlice(imgPt.x, imgPt.y, d.tab.slices);
    if (hit) {
      e.preventDefault();
      if (d.tab.selectedIds.length !== 1 || d.tab.selectedIds[0] !== hit.id) {
        d.onSelectChange([hit.id]);
      }
      d.onSliceContextMenu({ sliceId: hit.id, x: e.clientX, y: e.clientY });
    }
    // 未命中：放行系统默认菜单。
  };
}
