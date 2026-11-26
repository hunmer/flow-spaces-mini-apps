import type {
  AutoDetectParams,
  CutoutControllerProps,
  DetectMethod,
  FileTab,
} from '../types/editor';

interface DetectParamsFormProps {
  tab: FileTab;
  cutout: CutoutControllerProps;
  onDetectParamsChange: (patch: Partial<AutoDetectParams>) => void;
  onRunAutoDetectNow: () => void;
}

export function DetectParamsForm({
  tab,
  cutout,
  onDetectParamsChange,
  onRunAutoDetectNow,
}: DetectParamsFormProps) {
  const { config, onConfigChange, onRunSecondaryCutout } = cutout;
  const rgb = tab.detectParams.referenceColor;
  const rgbHex = `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

  const effectiveScope = tab.slices.length === 0 ? 'whole' : config.scopeMode;
  const singleSlice =
    (config.targetSliceId ? tab.slices.find((s) => s.id === config.targetSliceId) : undefined) ??
    (tab.selectedIds.length === 1 ? tab.slices.find((s) => s.id === tab.selectedIds[0]) : undefined) ??
    tab.slices[0];

  const batchCount =
    config.batchTarget === 'selected' && tab.selectedIds.length > 0
      ? tab.selectedIds.length
      : tab.slices.length;

  const isCutoutMode = effectiveScope === 'single' || effectiveScope === 'batch';
  const isWorkflow = tab.detectParams.method === 'workflow';
  const canExecuteCutout =
    isCutoutMode &&
    (isWorkflow || config.removeBg || config.tightenBounds || config.splitSubSlices) &&
    (effectiveScope === 'single' ? Boolean(singleSlice) : batchCount > 0);

  return (
    <div className="flex flex-col gap-3">
      {tab.slices.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div
            role="group"
            aria-label="检测作用范围"
            className="grid grid-cols-3 gap-1 p-0.5 rounded-md border border-[var(--border)] bg-[var(--surface)]"
          >
            <button
              type="button"
              onClick={() => onConfigChange({ scopeMode: 'whole' })}
              aria-pressed={effectiveScope === 'whole'}
              className={`h-7 px-2 rounded text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                effectiveScope === 'whole'
                  ? 'bg-[var(--background)] text-[var(--primary)] border border-[var(--border)]'
                  : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
              }`}
            >
              整图检测
            </button>
            <button
              type="button"
              onClick={() => onConfigChange({ scopeMode: 'batch' })}
              aria-pressed={effectiveScope === 'batch'}
              className={`h-7 px-2 rounded text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                effectiveScope === 'batch'
                  ? 'bg-[var(--background)] text-[var(--primary)] border border-[var(--border)]'
                  : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
              }`}
            >
              批量二次扣图
            </button>
            <button
              type="button"
              onClick={() =>
                onConfigChange({
                  scopeMode: 'single',
                  targetSliceId: singleSlice?.id ?? null,
                })
              }
              aria-pressed={effectiveScope === 'single'}
              className={`h-7 px-2 rounded text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                effectiveScope === 'single'
                  ? 'bg-[var(--background)] text-[var(--primary)] border border-[var(--border)]'
                  : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
              }`}
            >
              单切片扣图
            </button>
          </div>

          {effectiveScope === 'single' && singleSlice && (
            <div className="text-[11px] text-[var(--muted-foreground)] tabular-nums truncate">
              当前目标：{singleSlice.name} · {singleSlice.w} × {singleSlice.h} px
            </div>
          )}

          {effectiveScope === 'batch' && tab.selectedIds.length > 1 && (
            <div className="grid grid-cols-2 gap-1 text-xs">
              <button
                type="button"
                onClick={() => onConfigChange({ batchTarget: 'selected' })}
                aria-pressed={config.batchTarget === 'selected'}
                className={`h-7 px-2 rounded border text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                  config.batchTarget === 'selected'
                    ? 'border-[var(--primary)]/50 bg-[var(--accent)] text-[var(--primary)] font-medium'
                    : 'border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                }`}
              >
                已选切片 ({tab.selectedIds.length})
              </button>
              <button
                type="button"
                onClick={() => onConfigChange({ batchTarget: 'all' })}
                aria-pressed={config.batchTarget === 'all'}
                className={`h-7 px-2 rounded border text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                  config.batchTarget === 'all'
                    ? 'border-[var(--primary)]/50 bg-[var(--accent)] text-[var(--primary)] font-medium'
                    : 'border-[var(--border)] bg-[var(--background)] text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                }`}
              >
                全部切片 ({tab.slices.length})
              </button>
            </div>
          )}
        </div>
      )}

      <label className="flex flex-col gap-1 text-xs">
        <span className="text-[var(--muted-foreground)]">检测方式</span>
        <select
          value={tab.detectParams.method}
          onChange={(e) => onDetectParamsChange({ method: e.target.value as DetectMethod })}
          className="h-8 px-2 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <option value="alpha">透明 Alpha 通道</option>
          <option value="color">背景颜色容差（边缘采样）</option>
          <option value="eyedropper">参考色吸管（点击画布取色）</option>
          <option value="workflow">AI 工作流（宿主抠图）</option>
        </select>
      </label>

      {isWorkflow && (
        <div className="text-[11px] leading-relaxed text-[var(--muted-foreground)] px-2.5 py-2 rounded-md border border-[var(--border)] bg-[var(--surface)]">
          将图片发送至画布宿主的 AI 抠图工作流处理，返回透明背景后写回；完成后可切回透明 Alpha
          通道检测切片。
        </div>
      )}

      {tab.detectParams.method === 'eyedropper' && (
        <div className="flex items-center justify-between gap-2 h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-xs">
          <span className="text-[var(--muted-foreground)]">点击画布取色</span>
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[var(--foreground)]">
            <span
              className="w-3.5 h-3.5 rounded-xs border border-[var(--border)]"
              style={{ backgroundColor: rgbHex }}
            />
            {rgbHex.toUpperCase()}
          </span>
        </div>
      )}

      {!isWorkflow && (
        <>
          <label className="flex flex-col gap-1 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--muted-foreground)]">容差</span>
              <span className="tabular-nums text-[var(--foreground)]">{tab.detectParams.tolerance}</span>
            </div>
            <input
              type="range"
              min={0}
              max={95}
              value={tab.detectParams.tolerance}
              onChange={(e) => onDetectParamsChange({ tolerance: Number(e.target.value) })}
              className="h-8 accent-[var(--primary)]"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[var(--muted-foreground)]">最小面积 (px²)</span>
              <input
                type="number"
                min={1}
                max={50000}
                value={tab.detectParams.minArea}
                onChange={(e) =>
                  onDetectParamsChange({ minArea: Math.max(1, Number(e.target.value) || 1) })
                }
                className="h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[var(--muted-foreground)]">
                {tab.detectParams.outline ? '外扩边距 (px，沿轮廓)' : '外扩边距 (px)'}
              </span>
              <input
                type="number"
                min={0}
                max={32}
                value={tab.detectParams.padding}
                onChange={(e) =>
                  onDetectParamsChange({
                    padding: Math.max(0, Math.min(32, Number(e.target.value) || 0)),
                  })
                }
                className="h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              />
            </label>
          </div>

          <label className="inline-flex items-center gap-2 h-6 text-[var(--foreground)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={tab.detectParams.outline ?? false}
              onChange={(e) => onDetectParamsChange({ outline: e.target.checked })}
              className="w-3.5 h-3.5 accent-[var(--primary)] rounded"
            />
            <span>描边框选（沿对象轮廓生成多边形，边距沿轮廓扩充）</span>
          </label>

          <label className="inline-flex items-center gap-2 h-6 text-[var(--foreground)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={tab.detectParams.removeNested ?? true}
              onChange={(e) => onDetectParamsChange({ removeNested: e.target.checked })}
              className="w-3.5 h-3.5 accent-[var(--primary)] rounded"
            />
            <span>移除嵌套矩形（完全包含于其他框的切片不添加）</span>
          </label>
        </>
      )}

      {isCutoutMode ? (
        <>
          {!isWorkflow && (
            <div className="flex flex-col gap-1.5 pt-2 border-t border-[var(--border)] text-xs">
              <label className="inline-flex items-center gap-2 h-6 text-[var(--foreground)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.removeBg}
                  onChange={(e) => onConfigChange({ removeBg: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--primary)] rounded"
                />
                <span>抠除背景为透明像素</span>
              </label>
              <label className="inline-flex items-center gap-2 h-6 text-[var(--foreground)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.tightenBounds}
                  onChange={(e) => onConfigChange({ tightenBounds: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--primary)] rounded"
                />
                <span>紧缩边界框贴合前景</span>
              </label>
              <label className="inline-flex items-center gap-2 h-6 text-[var(--foreground)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.splitSubSlices}
                  onChange={(e) => onConfigChange({ splitSubSlices: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--primary)] rounded"
                />
                <span>按连通域拆分子切片</span>
              </label>
            </div>
          )}

          <button
            type="button"
            disabled={!canExecuteCutout}
            onClick={onRunSecondaryCutout}
            className="h-8 px-3 rounded-md bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] disabled:opacity-40 disabled:pointer-events-none text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            {isWorkflow
              ? effectiveScope === 'single'
                ? '执行单切片工作流抠图'
                : `执行工作流抠图 (${batchCount} 个)`
              : effectiveScope === 'single'
                ? '执行单切片二次扣图'
                : `执行批量二次扣图 (${batchCount} 个)`}
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={onRunAutoDetectNow}
          className="h-8 px-3 rounded-md bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          {isWorkflow ? '整图工作流抠图' : '重新检测切片'}
        </button>
      )}
    </div>
  );
}
