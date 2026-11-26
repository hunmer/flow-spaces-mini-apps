import { useState } from 'react';
import { ChevronDown, ChevronUp, Grid3X3 } from 'lucide-react';
import type { FileTab } from '../types/editor';

interface GridSplitSectionProps {
  tab: FileTab;
  onSelectTool: (tool: 'grid' | 'select') => void;
  onGridDimensionsChange: (rows: number, cols: number) => void;
  onGridFpsChange: (fps: number) => void;
}

/**
 * 右侧面板「网格切分」区块（精灵图模式）。
 * 原底部工具栏网格工具的参数表单移到这里，并承担进入/退出网格参考线工具的入口。
 */
export function GridSplitSection({
  tab,
  onSelectTool,
  onGridDimensionsChange,
  onGridFpsChange,
}: GridSplitSectionProps) {
  const [expanded, setExpanded] = useState(true);
  const gridActive = tab.tool === 'grid';

  return (
    <section aria-label="网格切分" className="border-b border-[var(--border)]">
      <div className="flex items-center justify-between h-9 px-3">
        <span className="text-xs font-semibold text-[var(--foreground)] tabular-nums">
          网格切分 · {tab.gridParams.rows} × {tab.gridParams.cols}
        </span>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          title={expanded ? '收起网格切分' : '展开网格切分'}
          aria-label={expanded ? '收起网格切分' : '展开网格切分'}
          aria-expanded={expanded}
          className="inline-flex items-center justify-center w-7 h-7 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.75} />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.75} />
          )}
        </button>
      </div>

      {expanded && (
        <div className="px-3 pb-3 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => onSelectTool(gridActive ? 'select' : 'grid')}
            aria-pressed={gridActive}
            title={gridActive ? '隐藏画布网格参考线，回到框选工具' : '在画布上显示网格参考线（可拖拽微调）'}
            className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
              gridActive
                ? 'bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)]'
                : 'border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--accent)] text-[var(--foreground)]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Grid3X3 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              {gridActive ? '参考线已显示（点击隐藏）' : '显示网格参考线'}
            </span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[var(--muted-foreground)]">行数 (1-20)</span>
              <input
                type="number"
                min={1}
                max={20}
                value={tab.gridParams.rows}
                onChange={(e) =>
                  onGridDimensionsChange(
                    Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                    tab.gridParams.cols
                  )
                }
                className="h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[var(--muted-foreground)]">列数 (1-20)</span>
              <input
                type="number"
                min={1}
                max={20}
                value={tab.gridParams.cols}
                onChange={(e) =>
                  onGridDimensionsChange(
                    tab.gridParams.rows,
                    Math.max(1, Math.min(20, Number(e.target.value) || 1))
                  )
                }
                className="h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-xs">
            <div className="flex justify-between">
              <span className="text-[var(--muted-foreground)]">动画预览帧率 (FPS)</span>
              <span className="tabular-nums text-[var(--foreground)]">{tab.gridParams.fps}</span>
            </div>
            <input
              type="range"
              min={1}
              max={30}
              value={tab.gridParams.fps}
              onChange={(e) => onGridFpsChange(Number(e.target.value))}
              className="h-8 accent-[var(--primary)]"
            />
          </label>

          <button
            type="button"
            onClick={() => onGridDimensionsChange(tab.gridParams.rows, tab.gridParams.cols)}
            className="h-8 px-3 rounded-md border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--accent)] text-[var(--foreground)] text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            均分重置参考线
          </button>
          <div className="text-[11px] text-[var(--muted-foreground)]">
            显示参考线后可直接拖拽画布上的虚线微调各行列位置
          </div>
        </div>
      )}
    </section>
  );
}
