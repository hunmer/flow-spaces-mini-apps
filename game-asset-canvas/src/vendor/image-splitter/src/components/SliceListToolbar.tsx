import type React from 'react';
import { Merge, Scissors, Search, Trash2 } from 'lucide-react';

const ICON_BTN =
  'inline-flex items-center justify-center w-7 h-7 rounded text-[var(--muted-foreground)] hover:text-[var(--primary)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

interface SliceListToolbarProps {
  total: number;
  visibleCount: number;
  overlapGroupCount: number;
  searchQuery: string;
  typeFilter: string;
  uniqueTypes: string[];
  onSearch: (query: string) => void;
  onTypeFilter: (typeFilter: string) => void;
  onMergeAll: () => void;
  onOpenBatchCutout: () => void;
  onClearAll: () => void;
}

/** 切片列表的标题栏与筛选行 */
export function SliceListToolbar({
  total,
  visibleCount,
  overlapGroupCount,
  searchQuery,
  typeFilter,
  uniqueTypes,
  onSearch,
  onTypeFilter,
  onMergeAll,
  onOpenBatchCutout,
  onClearAll,
}: SliceListToolbarProps) {
  return (
    <>
      <div className="flex items-center justify-between h-9 px-3 border-b border-[var(--border)] shrink-0">
        <span className="text-xs font-semibold text-[var(--foreground)] tabular-nums">
          切片列表 · {visibleCount} / {total}
        </span>
        {total > 0 && (
          <div className="flex items-center gap-1">
            {overlapGroupCount > 0 && (
              <button
                type="button"
                onClick={onMergeAll}
                title={`合并全部重叠切片组（${overlapGroupCount} 组）`}
                aria-label="合并全部重叠切片组"
                className={ICON_BTN}
              >
                <Merge className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenBatchCutout}
              title="批量二次扣图（打开自动检测参数）"
              aria-label="批量二次扣图"
              className={ICON_BTN}
            >
              <Scissors className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={onClearAll}
              title="清空全部切片"
              aria-label="清空全部切片"
              className={`${ICON_BTN} hover:text-[var(--destructive)]`}
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>

      {total > 0 && (
        <div className="flex items-center gap-1.5 p-2 border-b border-[var(--border)] shrink-0">
          <div className="relative flex-1">
            <Search
              className="w-3.5 h-3.5 text-[var(--muted-foreground)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.75}
            />
            <input
              type="search"
              placeholder="搜索名称..."
              aria-label="搜索切片名称"
              value={searchQuery}
              onChange={(e) => onSearch(e.target.value)}
              className="h-8 w-full pl-8 pr-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            />
          </div>

          <select
            aria-label="按切片类型筛选"
            value={typeFilter}
            onChange={(e) => onTypeFilter(e.target.value)}
            className="h-8 px-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs max-w-[96px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <option value="all">全部类型</option>
            {uniqueTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  );
}
