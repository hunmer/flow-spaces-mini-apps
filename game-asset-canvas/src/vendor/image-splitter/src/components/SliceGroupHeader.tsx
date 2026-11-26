import { useRef, useState } from 'react';
import type React from 'react';
import { ChevronDown, ChevronRight, Folder, Ungroup } from 'lucide-react';

const ICON_BTN =
  'inline-flex items-center justify-center w-7 h-7 rounded-md text-[var(--muted-foreground)] hover:text-[var(--primary)] hover:bg-[var(--background)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

/** 分组标题作为放置目标时的拖放处理 */
interface GroupHeaderDnd {
  isTarget: boolean;
  onDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave: (e: React.DragEvent<HTMLDivElement>) => void;
  onDrop: (e: React.DragEvent<HTMLDivElement>) => void;
}

interface SliceGroupHeaderProps {
  id: string;
  name: string;
  /** 当前筛选下可见的成员数 */
  memberCount: number;
  /** 组内被选中的切片数（折叠时据此提示选中项在组里） */
  selectedCount: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onRename: (name: string) => void;
  onDissolve: () => void;
  dnd: GroupHeaderDnd;
}

/** 分组标题行：折叠/展开、点击名称重命名、解散；也是列表内拖放的放置目标 */
export function SliceGroupHeader({
  id,
  name,
  memberCount,
  selectedCount,
  collapsed,
  onToggleCollapse,
  onRename,
  onDissolve,
  dnd,
}: SliceGroupHeaderProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const cancelRef = useRef(false);

  const finishEdit = () => {
    setEditing(false);
    const clean = draft.trim();
    if (!cancelRef.current && clean && clean !== name) onRename(clean);
  };

  return (
    <div
      onDragOver={dnd.onDragOver}
      onDragLeave={dnd.onDragLeave}
      onDrop={dnd.onDrop}
      className={`flex items-center gap-1.5 pl-1.5 pr-1.5 py-1 border-y border-dashed border-[var(--border)] transition-colors ${
        dnd.isTarget
          ? 'bg-[var(--accent)] inset-ring-2 inset-ring-[var(--primary)]'
          : 'bg-[var(--surface)]'
      }`}
    >
      <button
        type="button"
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        aria-label={collapsed ? `展开分组 ${name}` : `折叠分组 ${name}`}
        title={collapsed ? '展开分组' : '折叠分组'}
        className={ICON_BTN}
      >
        {collapsed ? (
          <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
        ) : (
          <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.75} />
        )}
      </button>
      <Folder
        className={`w-3.5 h-3.5 shrink-0 ${
          selectedCount > 0 ? 'text-[var(--primary)]' : 'text-[var(--muted-foreground)]'
        }`}
        strokeWidth={1.75}
      />

      {editing ? (
        <input
          autoFocus
          value={draft}
          maxLength={60}
          aria-label="分组名称"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={finishEdit}
          onKeyDown={(e) => {
            // 不让编辑器快捷键（如 Delete 删除切片）在输入时触发
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
            else if (e.key === 'Escape') {
              cancelRef.current = true;
              e.currentTarget.blur();
            }
          }}
          className="flex-1 min-w-0 h-6 px-1.5 rounded border border-[var(--primary)] bg-[var(--background)] text-xs text-[var(--foreground)] focus-visible:outline-none"
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft(name);
            cancelRef.current = false;
            setEditing(true);
          }}
          title="点击重命名分组"
          className="flex-1 min-w-0 text-left text-xs font-medium text-[var(--foreground)] truncate hover:underline"
        >
          {name}
        </button>
      )}

      {selectedCount > 0 && (
        <span
          className="text-[11px] text-[var(--primary)] tabular-nums shrink-0"
          title={`组内有 ${selectedCount} 个选中切片`}
        >
          已选 {selectedCount}
        </span>
      )}
      <span
        className="text-[11px] text-[var(--muted-foreground)] tabular-nums shrink-0"
        title={`可见成员 ${memberCount} 个`}
      >
        {memberCount}
      </span>
      <button
        type="button"
        onClick={onDissolve}
        title="解散分组"
        aria-label={`解散分组 ${name}`}
        className={ICON_BTN}
      >
        <Ungroup className="w-3.5 h-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );
}
