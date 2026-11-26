import { useEffect, useRef } from 'react';
import type React from 'react';
import { Folder, FolderInput, FolderPlus, X } from 'lucide-react';
import type { SliceGroupRef } from '../slices/sliceGroups';

/** 分组菜单的选择：移到已有分组 / 移到根级 / 新建分组并移入 */
export type GroupPick = SliceGroupRef | null | 'new';

/** 标记菜单自身元素：列表在「点击其他区域关闭菜单」时据此排除菜单内部的点击 */
export const GROUP_MENU_ATTR = { 'data-slice-group-menu': '' } as const;

interface SliceGroupMenuButtonProps {
  title: string;
  expanded: boolean;
  withText?: boolean;
  onClick: () => void;
}

/** 打开「移动到分组」菜单的按钮 */
export function SliceGroupMenuButton({ title, expanded, withText, onClick }: SliceGroupMenuButtonProps) {
  return (
    <button
      {...GROUP_MENU_ATTR}
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-expanded={expanded}
      className={`inline-flex items-center gap-1 h-7 px-1.5 rounded-md text-[var(--muted-foreground)] hover:text-[var(--primary)] hover:bg-[var(--background)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
        expanded ? 'text-[var(--primary)] bg-[var(--accent)]' : ''
      }`}
    >
      <FolderInput className="w-3.5 h-3.5" strokeWidth={1.75} />
      {withText && <span className="text-[11px]">移入分组</span>}
    </button>
  );
}

const PICK_BTN =
  'flex w-full items-center gap-2 h-7 px-2 rounded-md text-xs text-[var(--foreground)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

interface SliceGroupMenuPanelProps {
  groups: SliceGroupRef[];
  /** 选中项已全部在这个分组里：列出它是空操作，不再显示 */
  excludeGroupId: string | undefined;
  /** 选中项中有在分组内的：提供「移到根级」 */
  inGroup: boolean;
  onPick: (target: GroupPick) => void;
  onClose: () => void;
}

/** 内联展开的分组菜单（跟随列表滚动，不会被容器裁剪） */
export function SliceGroupMenuPanel({
  groups,
  excludeGroupId,
  inGroup,
  onPick,
  onClose,
}: SliceGroupMenuPanelProps) {
  const ref = useRef<HTMLDivElement>(null);

  // 面板可能出现在列表底部，挂载时确保完整可见
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);

  const others = groups.filter((g) => g.id !== excludeGroupId);

  return (
    <div
      {...GROUP_MENU_ATTR}
      ref={ref}
      role="group"
      aria-label="移动到分组"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onClose();
      }}
      className="px-2 py-2 bg-[var(--background)] border-b border-dashed border-[var(--border)]"
    >
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] font-medium text-[var(--muted-foreground)]">移动到分组</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭分组菜单"
          className="inline-flex items-center justify-center w-6 h-6 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.75} />
        </button>
      </div>
      <button type="button" onClick={() => onPick('new')} className={PICK_BTN}>
        <FolderPlus className="w-3.5 h-3.5 text-[var(--primary)] shrink-0" strokeWidth={1.75} />
        新建分组并移入
      </button>
      {inGroup && (
        <button type="button" onClick={() => onPick(null)} className={PICK_BTN}>
          <FolderInput className="w-3.5 h-3.5 text-[var(--muted-foreground)] shrink-0" strokeWidth={1.75} />
          移到根级（移出分组）
        </button>
      )}
      {others.length === 0 ? (
        <div className="px-2 py-1 text-[11px] text-[var(--muted-foreground)]">暂无其他分组</div>
      ) : (
        others.map((g) => (
          <button key={g.id} type="button" onClick={() => onPick(g)} className={PICK_BTN}>
            <Folder className="w-3.5 h-3.5 text-[var(--muted-foreground)] shrink-0" strokeWidth={1.75} />
            <span className="truncate">{g.name}</span>
          </button>
        ))
      )}
    </div>
  );
}
