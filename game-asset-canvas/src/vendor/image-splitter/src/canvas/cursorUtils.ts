import type { FileTab, ResizeHandle } from '../types/editor';
import { hitTestSlice, imageToScreen } from './coordUtils';
import { resolveAnchorHoverCursor } from './polygonEditing';

export function hitTestGridGuide(
  tab: FileTab,
  sx: number,
  sy: number
): { axis: 'row' | 'col'; index: number } | null {
  if (tab.tool !== 'grid') return null;
  const topLeft = imageToScreen(0, 0, tab.viewport);
  const bottomRight = imageToScreen(tab.width, tab.height, tab.viewport);
  if (sy >= topLeft.y - 8 && sy <= bottomRight.y + 8) {
    for (let i = 0; i < tab.gridParams.colGuides.length; i++) {
      const gx = imageToScreen(tab.gridParams.colGuides[i], 0, tab.viewport).x;
      if (Math.abs(sx - gx) <= 6) return { axis: 'col', index: i };
    }
  }
  if (sx >= topLeft.x - 8 && sx <= bottomRight.x + 8) {
    for (let i = 0; i < tab.gridParams.rowGuides.length; i++) {
      const gy = imageToScreen(0, tab.gridParams.rowGuides[i], tab.viewport).y;
      if (Math.abs(sy - gy) <= 6) return { axis: 'row', index: i };
    }
  }
  return null;
}

const HANDLE_CURSOR_MAP: Record<ResizeHandle, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

export function resolveIdleCursor(
  tab: FileTab,
  sx: number,
  sy: number,
  imgX: number,
  imgY: number,
  spacePressed: boolean
): { cursor: string; hoveredSliceId: string | null } {
  if (spacePressed || tab.tool === 'pan') {
    return { cursor: 'grab', hoveredSliceId: tab.hoveredId };
  }
  if (tab.tool === 'crop' || (tab.tool === 'detect' && tab.detectParams.method === 'eyedropper')) {
    return { cursor: 'crosshair', hoveredSliceId: tab.hoveredId };
  }
  if (tab.tool === 'pen') {
    // 钢笔工具统一十字光标，不做切片 hover 高亮（草稿视觉优先）。
    return { cursor: 'crosshair', hoveredSliceId: null };
  }
  const guideHit = hitTestGridGuide(tab, sx, sy);
  if (guideHit) {
    return {
      cursor: guideHit.axis === 'col' ? 'col-resize' : 'row-resize',
      hoveredSliceId: tab.hoveredId,
    };
  }
  if (tab.selectedIds.length === 1) {
    const sel = tab.slices.find((s) => s.id === tab.selectedIds[0]);
    if (sel) {
      // 统一路径锚点光标：矩形角顶点/整体缩放手柄 → 对应 resize 光标；
      // 多边形顶点 → move（拖动改形状）。矩形选中态同样显示锚点光标。
      const anchor = resolveAnchorHoverCursor(sel, sx, sy, tab.viewport);
      if (anchor) {
        const cursorName =
          anchor.type === 'vertex'
            ? anchor.handle
              ? HANDLE_CURSOR_MAP[anchor.handle]
              : 'move'
            : HANDLE_CURSOR_MAP[anchor.handle];
        return { cursor: cursorName, hoveredSliceId: tab.hoveredId };
      }
    }
  }
  const hovered = hitTestSlice(imgX, imgY, tab.slices);
  return {
    cursor: hovered ? 'move' : tab.tool === 'select' ? 'crosshair' : 'default',
    hoveredSliceId: hovered?.id ?? null,
  };
}
