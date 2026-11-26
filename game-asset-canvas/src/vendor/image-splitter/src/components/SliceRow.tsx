import type React from 'react';
import { Crosshair, Download, Merge, Scissors } from 'lucide-react';
import type { Slice } from '../types/editor';
import { hexWithAlpha } from '../slices/grouping';

const ROW_ICON_BTN =
  'inline-flex items-center justify-center w-7 h-7 rounded-md text-[var(--muted-foreground)] hover:text-[var(--primary)] hover:bg-[var(--background)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

interface OverlapHeadRowProps {
  ids: string[];
  color: string | undefined;
  onMerge: (ids: string[]) => void;
}

/** 重叠簇提示条：出现在每个重叠簇的首个成员之前 */
export function OverlapHeadRow({ ids, color, onMerge }: OverlapHeadRowProps) {
  return (
    <div className="flex items-center gap-2 px-2.5 py-1 bg-[var(--surface)] border-y border-dashed border-[var(--border)]">
      <span
        className="w-2.5 h-2.5 rounded-xs shrink-0"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
      <span className="flex-1 text-[11px] text-[var(--muted-foreground)] tabular-nums">
        {ids.length} 个切片重叠
      </span>
      <button
        type="button"
        onClick={() => onMerge(ids)}
        className="inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-medium text-[var(--primary)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
      >
        <Merge className="w-3 h-3" strokeWidth={1.75} />
        合并
      </button>
    </div>
  );
}

/** 列表内拖放：把切片行拖到分组标题或其他切片行上即可移动分组 */
export interface SliceRowDnd {
  isTarget: boolean;
  onDragStart: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave: (e: React.DragEvent<HTMLDivElement>) => void;
  onDrop: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
}

interface SliceRowProps {
  slice: Slice;
  thumb: string | undefined;
  isSelected: boolean;
  isHovered: boolean;
  overlapColor: string | undefined;
  rowRef: (el: HTMLDivElement | null) => void;
  /** 右键切片行打开的分组菜单 */
  onOpenGroupMenu: () => void;
  onHoverSlice: (id: string | null) => void;
  onSelectSlice: (slice: Slice, additive: boolean) => void;
  /** 定位：选中该切片并把画布视口移到它 */
  onFocusSlice: (slice: Slice) => void;
  onToggleIncluded: (sliceId: string, included: boolean) => void;
  onOpenSingleCutout: (slice: Slice) => void;
  onDownloadSingle: (slice: Slice) => void;
  dnd: SliceRowDnd;
}

export function SliceRow({
  slice,
  thumb,
  isSelected,
  isHovered,
  overlapColor,
  rowRef,
  onOpenGroupMenu,
  onHoverSlice,
  onSelectSlice,
  onFocusSlice,
  onToggleIncluded,
  onOpenSingleCutout,
  onDownloadSingle,
  dnd,
}: SliceRowProps) {
  return (
    <div
      ref={rowRef}
      draggable
      onDragStart={dnd.onDragStart}
      onDragEnd={dnd.onDragEnd}
      onDragOver={dnd.onDragOver}
      onDragLeave={dnd.onDragLeave}
      onDrop={dnd.onDrop}
      onContextMenu={(e) => {
        e.preventDefault();
        onOpenGroupMenu();
      }}
      onMouseEnter={() => onHoverSlice(slice.id)}
      onMouseLeave={() => onHoverSlice(null)}
      style={
        !isSelected && !isHovered && overlapColor
          ? { backgroundColor: hexWithAlpha(overlapColor, 0.1) }
          : undefined
      }
      className={`flex items-center gap-2 px-2.5 py-1.5 text-xs transition-colors ${
        isSelected
          ? 'bg-[var(--accent)] shadow-[inset_2px_0_0_var(--primary)] font-medium'
          : isHovered
            ? 'bg-[var(--surface)]'
            : ''
      } ${dnd.isTarget ? 'inset-ring-2 inset-ring-[var(--primary)]' : ''}`}
    >
      <input
        type="checkbox"
        checked={slice.included}
        onChange={(e) => onToggleIncluded(slice.id, e.target.checked)}
        title={`纳入导出：${slice.name}`}
        aria-label={`纳入导出 ${slice.name}`}
        className="w-4 h-4 accent-[var(--primary)] rounded shrink-0 cursor-pointer"
      />

      <button
        type="button"
        onClick={(e) => onSelectSlice(slice, e.shiftKey || e.ctrlKey || e.metaKey)}
        className="flex-1 flex items-center gap-2.5 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] rounded"
      >
        <div className="w-8 h-8 rounded border border-[var(--border)] bg-[var(--surface)] flex items-center justify-center overflow-hidden shrink-0">
          {thumb ? (
            <img
              src={thumb}
              alt={slice.name}
              referrerPolicy="no-referrer"
              draggable={false}
              className="max-w-full max-h-full object-contain"
            />
          ) : (
            <span className="w-3 h-3 rounded-xs bg-[var(--border)]" />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="font-medium text-[var(--foreground)] truncate">{slice.name}</div>
          <div className="text-[11px] text-[var(--muted-foreground)] tabular-nums truncate">
            {slice.w} × {slice.h} · {slice.type}
          </div>
        </div>
      </button>

      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={() => onFocusSlice(slice)}
          title={`定位 ${slice.name}（在画布上居中）`}
          aria-label={`定位 ${slice.name}`}
          className={ROW_ICON_BTN}
        >
          <Crosshair className="w-3.5 h-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={() => onOpenSingleCutout(slice)}
          title={`单个切片扣图：${slice.name}（打开自动检测参数）`}
          aria-label={`单个切片扣图 ${slice.name}`}
          className={ROW_ICON_BTN}
        >
          <Scissors className="w-3.5 h-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={() => onDownloadSingle(slice)}
          title={`下载 ${slice.name}.png`}
          aria-label={`下载 ${slice.name}.png`}
          className={`${ROW_ICON_BTN} hover:text-[var(--foreground)]`}
        >
          <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}
