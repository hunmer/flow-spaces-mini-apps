import { Group, Ungroup } from 'lucide-react';
import type { SliceGroupRef } from '../slices/sliceGroups';
import { SliceGroupMenuButton, SliceGroupMenuPanel } from './SliceGroupMenu';
import type { GroupPick } from './SliceGroupMenu';

const BAR_BTN =
  'inline-flex items-center gap-1 h-6 px-1.5 rounded-md text-[11px] text-[var(--foreground)] hover:text-[var(--primary)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

interface SliceSelectionBarProps {
  count: number;
  /** 选中项中是否有已在分组内的 */
  hasGrouped: boolean;
  groups: SliceGroupRef[];
  /** 选中项已全部在同一个分组里时为该分组：菜单不再列出它 */
  excludeGroupId: string | undefined;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onPick: (target: GroupPick) => void;
}

/** 有选中切片时显示的分组操作条：编组 / 移入分组 / 取消编组 */
export function SliceSelectionBar({
  count,
  hasGrouped,
  groups,
  excludeGroupId,
  menuOpen,
  onToggleMenu,
  onGroup,
  onUngroup,
  onPick,
}: SliceSelectionBarProps) {
  return (
    <div className="border-b border-[var(--border)] shrink-0">
      <div className="flex items-center gap-0.5 pl-2.5 pr-1.5 py-1 text-xs">
        <span className="mr-auto text-[var(--muted-foreground)] tabular-nums">已选 {count}</span>
        <button type="button" onClick={onGroup} title="编组（Ctrl+G）" className={BAR_BTN}>
          <Group className="w-3.5 h-3.5" strokeWidth={1.75} />
          编组
        </button>
        <SliceGroupMenuButton title="移入分组" withText expanded={menuOpen} onClick={onToggleMenu} />
        {hasGrouped && (
          <button
            type="button"
            onClick={onUngroup}
            title="取消编组（Ctrl+Shift+G）"
            className={BAR_BTN}
          >
            <Ungroup className="w-3.5 h-3.5" strokeWidth={1.75} />
            取消编组
          </button>
        )}
      </div>
      {menuOpen && (
        <SliceGroupMenuPanel
          groups={groups}
          excludeGroupId={excludeGroupId}
          inGroup={hasGrouped}
          onPick={onPick}
          onClose={onToggleMenu}
        />
      )}
    </div>
  );
}
