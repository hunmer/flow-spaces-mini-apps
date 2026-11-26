import { Download, Scissors, Trash2 } from 'lucide-react';
import type { Slice } from '../types/editor';
import { clampRectToBounds } from '../slices/sliceOps';

interface PropertyFormProps {
  slices: Slice[];
  selectedIds: string[];
  maxW: number;
  maxH: number;
  onUpdateSlice: (sliceId: string, patch: Partial<Slice>, recordHistory: boolean) => void;
  onBatchIncluded: (ids: string[], included: boolean) => void;
  onOpenBatchCutout: () => void;
  onOpenSingleCutout: (slice: Slice) => void;
  onDeleteSelected: () => void;
  onDownloadSingle: (slice: Slice) => void;
}

export function PropertyForm({
  slices,
  selectedIds,
  maxW,
  maxH,
  onUpdateSlice,
  onBatchIncluded,
  onOpenBatchCutout,
  onOpenSingleCutout,
  onDeleteSelected,
  onDownloadSingle,
}: PropertyFormProps) {
  if (selectedIds.length === 0) {
    return (
      <section className="p-3 border-b border-[var(--border)]">
        <div className="text-xs text-[var(--muted-foreground)]">
          未选中切片。点击画布或列表中的切片编辑属性。
        </div>
      </section>
    );
  }

  if (selectedIds.length > 1) {
    const selectedSlices = slices.filter((s) => selectedIds.includes(s.id));
    const allIncluded = selectedSlices.every((s) => s.included);
    return (
      <section className="flex flex-col gap-2.5 p-3 border-b border-[var(--border)]">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--foreground)]">
            已多选 {selectedIds.length} 个切片
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenBatchCutout}
              title="批量二次扣图已选切片（打开自动检测参数）"
              aria-label="批量二次扣图已选切片"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border)] text-[var(--foreground)] hover:text-[var(--primary)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <Scissors className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={onDeleteSelected}
              title="删除选中切片 (Delete)"
              aria-label="删除选中切片"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border)] text-[var(--destructive)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 h-8 text-xs text-[var(--foreground)] cursor-pointer">
          <input
            type="checkbox"
            checked={allIncluded}
            onChange={(e) => onBatchIncluded(selectedIds, e.target.checked)}
            className="w-4 h-4 accent-[var(--primary)] rounded"
          />
          <span>全部纳入导出</span>
        </label>
      </section>
    );
  }

  const slice = slices.find((s) => s.id === selectedIds[0]);
  if (!slice) return null;

  // 统一路径模型：x/y 编辑=整体平移顶点；w/h 编辑=以旧 bbox 为基准线性映射顶点。
  const hasPoints = (slice.points?.length ?? 0) >= 3;

  const commitCoord = (field: 'x' | 'y' | 'w' | 'h', val: number) => {
    const next = clampRectToBounds({ ...slice, [field]: val }, maxW, maxH);
    let patch: Partial<Slice> = next;
    if (hasPoints && slice.points) {
      const dx = next.x - slice.x;
      const dy = next.y - slice.y;
      const sx = slice.w > 0 ? next.w / slice.w : 1;
      const sy = slice.h > 0 ? next.h / slice.h : 1;
      if (dx !== 0 || dy !== 0 || sx !== 1 || sy !== 1) {
        patch = {
          ...next,
          points: slice.points.map((p) => ({
            x: slice.x + dx + (p.x - slice.x) * sx,
            y: slice.y + dy + (p.y - slice.y) * sy,
          })),
        };
      }
    }
    onUpdateSlice(slice.id, patch, true);
  };

  const inputCls =
    'h-8 w-full px-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

  return (
    <section aria-label="选中切片属性" className="flex flex-col gap-2.5 p-3 border-b border-[var(--border)]">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[var(--foreground)]">选中属性</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onOpenSingleCutout(slice)}
            title={`单个切片扣图：${slice.name}（打开自动检测参数）`}
            aria-label="单个切片扣图"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border)] text-[var(--foreground)] hover:text-[var(--primary)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Scissors className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => onDownloadSingle(slice)}
            title={`下载 ${slice.name}.png`}
            aria-label={`下载 ${slice.name}.png`}
            className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={onDeleteSelected}
            title="删除切片 (Delete)"
            aria-label="删除选中切片"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border)] text-[var(--destructive)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--muted-foreground)]">名称</span>
          <input
            type="text"
            value={slice.name}
            onChange={(e) => onUpdateSlice(slice.id, { name: e.target.value }, true)}
            className="h-8 w-full px-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--muted-foreground)]">类型</span>
          <input
            type="text"
            list="slice-type-presets"
            value={slice.type}
            onChange={(e) => onUpdateSlice(slice.id, { type: e.target.value }, true)}
            className="h-8 w-full px-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          />
          <datalist id="slice-type-presets">
            <option value="manual" />
            <option value="pen" />
            <option value="ui" />
            <option value="button" />
            <option value="icon" />
            <option value="grid" />
            <option value="detected" />
          </datalist>
        </label>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {(
          [
            { key: 'x', label: 'X' },
            { key: 'y', label: 'Y' },
            { key: 'w', label: 'W' },
            { key: 'h', label: 'H' },
          ] as const
        ).map(({ key, label }) => {
          // 统一路径模型：宽高输入按 bbox 比例映射顶点，全部可编辑。
          return (
            <label key={key} className="flex flex-col gap-1 text-xs">
              <span className="text-[var(--muted-foreground)]">{label}</span>
              <input
                type="number"
                min={key === 'w' || key === 'h' ? 2 : 0}
                value={slice[key]}
                onChange={(e) => commitCoord(key, Number(e.target.value) || 0)}
                title={key === 'w' || key === 'h' ? '修改宽高会按包围盒比例缩放顶点' : undefined}
                className={inputCls}
              />
            </label>
          );
        })}
      </div>

      <label className="inline-flex items-center gap-2 h-8 text-xs text-[var(--foreground)] cursor-pointer">
        <input
          type="checkbox"
          checked={slice.included}
          onChange={(e) => onUpdateSlice(slice.id, { included: e.target.checked }, true)}
          className="w-4 h-4 accent-[var(--primary)] rounded"
        />
        <span>纳入导出（未勾选仅作参考标记）</span>
      </label>
    </section>
  );
}
