import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Layers, PenTool, SquareMinus } from 'lucide-react';
import type { Slice } from '../types/editor';
import { isRectQuad } from '../canvas/polyGeometry';
import { ensurePolygonPoints } from '../slices/sliceOps';
import { findOverlappingSlices, subtractFromSlice } from '../slices/sliceSubtract';

/** 右键菜单状态：目标切片 + 视口像素坐标（fixed 定位，不受画布容器裁剪）。 */
export interface SliceMenuState {
  sliceId: string;
  x: number;
  y: number;
}

interface SliceContextMenuProps {
  menu: SliceMenuState | null;
  slices: Slice[];
  onClose: () => void;
  onCommitSlices: (slices: Slice[], selectedIds?: string[]) => void;
}

const MENU_W = 176;
const ITEM_H = 32;
const PAD = 12;

/** 估算菜单高度，用于视口边界夹取。 */
function estimateMenuH(isRect: boolean): number {
  return PAD + (isRect ? ITEM_H : 0) + ITEM_H;
}

/**
 * 切片右键上下文菜单：矩形切片显示「矩形转钢笔」（此后拖角=自由变形）；
 * 「减去部分」悬浮展开子菜单，逐项减去与目标 bbox 相交的其他切片（几何差集，
 * 让出重叠区域），以及「减去全部」。全部操作走 COMMIT_SLICES 撤销管线。
 */
export function SliceContextMenu({ menu, slices, onClose, onCommitSlices }: SliceContextMenuProps) {
  const [submenuOpen, setSubmenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // 菜单关闭时复位子菜单悬浮态。
  useEffect(() => {
    if (!menu) setSubmenuOpen(false);
  }, [menu]);

  // Esc 关闭；点击菜单外关闭（capture 阶段，先于画布交互拿到事件）。
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [menu, onClose]);

  if (!menu) return null;
  const target = slices.find((s) => s.id === menu.sliceId);
  if (!target) return null;

  const points = ensurePolygonPoints(target).points ?? [];
  const isRect = isRectQuad(points) && !target.freeform;
  const overlaps = findOverlappingSlices(slices, target.id);

  const commitToFreeform = () => {
    // 矩形转钢笔：仅置 freeform 标志，形状顶点保持 4 角，交互层自动切换语义。
    onCommitSlices(
      slices.map((s) => (s.id === target.id ? { ...s, freeform: true } : s)),
      [target.id]
    );
    onClose();
  };

  const doSubtract = (ids: string[]) => {
    const result = subtractFromSlice(slices, target.id, ids);
    if (result) onCommitSlices(result.slices, result.selectedIds);
    onClose();
  };

  // 视口边界夹取；子菜单在右半屏时向左弹出，避免溢出视口。
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const menuH = estimateMenuH(isRect);
  const left = Math.min(Math.max(0, menu.x), Math.max(0, vw - MENU_W));
  const top = Math.min(Math.max(0, menu.y), Math.max(0, vh - menuH));
  const SUBMENU_W = 168;
  const flipSubmenu = left + MENU_W + SUBMENU_W + 8 > vw;
  // 子菜单 fixed 定位坐标：跟随「减去部分」项对齐（转钢笔项占 32px）。
  const subLeft = flipSubmenu ? Math.max(0, left - SUBMENU_W - 4) : left + MENU_W + 4;
  const subTop = Math.min(
    Math.max(0, top + 6 + (isRect ? ITEM_H : 0)),
    Math.max(0, vh - 120)
  );

  const itemCls =
    'flex w-full items-center gap-2 h-8 px-3 rounded-[4px] text-xs text-[var(--foreground)] ' +
    'hover:bg-[var(--accent)] disabled:opacity-40 disabled:hover:bg-transparent transition-colors text-left';
  const submenuItemCls =
    'flex w-full items-center gap-2 h-8 px-3 rounded-[4px] text-xs text-[var(--foreground)] ' +
    'hover:bg-[var(--accent)] transition-colors text-left whitespace-nowrap';

  return (
    <div
      ref={rootRef}
      role="menu"
      aria-label="切片操作菜单"
      style={{ left, top, width: MENU_W }}
      className="fixed z-50 py-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] shadow-lg"
    >
      {isRect && (
        <button type="button" role="menuitem" className={itemCls} onClick={commitToFreeform}>
          <PenTool size={14} className="text-[var(--muted-foreground)] shrink-0" />
          矩形转钢笔
        </button>
      )}
      <div
        onMouseEnter={() => setSubmenuOpen(true)}
        onMouseLeave={() => setSubmenuOpen(false)}
      >
        <button
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={submenuOpen}
          disabled={overlaps.length === 0}
          title={overlaps.length === 0 ? '没有与该切片重叠的其他切片' : '减去与其他切片重叠的部分'}
          className={itemCls}
        >
          <SquareMinus size={14} className="text-[var(--muted-foreground)] shrink-0" />
          <span className="flex-1">减去部分</span>
          <span className="text-[var(--muted-foreground)] shrink-0">
            {flipSubmenu ? <ChevronLeft size={12} /> : <ChevronRight size={12} />}
          </span>
        </button>
        {submenuOpen && overlaps.length > 0 && (
          <div
            role="menu"
            aria-label="减去重叠切片"
            style={{ left: subLeft, top: subTop, minWidth: 140 }}
            className="fixed z-50 py-1.5 max-h-56 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--background)] shadow-lg"
          >
            {overlaps.map((o) => (
              <button
                key={o.id}
                type="button"
                role="menuitem"
                className={submenuItemCls}
                onClick={() => doSubtract([o.id])}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--primary)] shrink-0" />
                减去 {o.name}
              </button>
            ))}
            <div className="my-1 border-t border-[var(--border)]" />
            <button
              type="button"
              role="menuitem"
              className={submenuItemCls}
              onClick={() => doSubtract(overlaps.map((o) => o.id))}
            >
              <Layers size={14} className="text-[var(--muted-foreground)] shrink-0" />
              减去全部
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
