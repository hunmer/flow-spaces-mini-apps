import { useEffect, useState } from 'react';
import {
  Crop,
  Hand,
  Loader2,
  MousePointer,
  Merge,
  PenTool,
  ScanEye,
  ScanSearch,
  X,
} from 'lucide-react';
import type {
  AutoDetectParams,
  CutoutControllerProps,
  FileTab,
  ToolMode,
} from '../types/editor';
import { ToolParamsSection } from './ToolParamsSection';

interface CanvasBottomToolbarProps {
  tab: FileTab;
  cutout: CutoutControllerProps;
  aiLoading: boolean;
  onTriggerAi: () => void;
  onCancelAi: () => void;
  onSelectTool: (tool: ToolMode) => void;
  onDetectParamsChange: (patch: Partial<AutoDetectParams>) => void;
  onRunAutoDetectNow: () => void;
  onApplyCrop: () => void;
  onCancelCrop: () => void;
  selectedCount: number;
  onMergeSelected: () => void;
}

// 网格切分不在底部工具栏：入口移至右侧面板「网格切分」区块（RightPanel/GridSplitSection）
const TOOLS: Array<{
  mode: ToolMode;
  label: string;
  shortcut: string;
  hasPopover: boolean;
  Icon: typeof MousePointer;
}> = [
  { mode: 'select', label: '手动框选', shortcut: 'V', hasPopover: false, Icon: MousePointer },
  { mode: 'pen', label: '钢笔工具', shortcut: 'P', hasPopover: false, Icon: PenTool },
  { mode: 'pan', label: '平移视图', shortcut: 'H / Space', hasPopover: false, Icon: Hand },
  { mode: 'detect', label: '自动检测', shortcut: 'A', hasPopover: true, Icon: ScanSearch },
  { mode: 'crop', label: '画布裁切', shortcut: 'C', hasPopover: true, Icon: Crop },
];

const POPOVER_TITLES: Partial<Record<ToolMode, string>> = {
  detect: '自动检测参数',
  crop: '画布裁切选区',
};

function toolHasForm(tool: ToolMode): boolean {
  return tool === 'detect' || tool === 'crop';
}

export function CanvasBottomToolbar({
  tab,
  cutout,
  aiLoading,
  onTriggerAi,
  onCancelAi,
  onSelectTool,
  onDetectParamsChange,
  onRunAutoDetectNow,
  onApplyCrop,
  onCancelCrop,
  selectedCount,
  onMergeSelected,
}: CanvasBottomToolbarProps) {
  const [popoverOpen, setPopoverOpen] = useState<boolean>(() => toolHasForm(tab.tool));

  useEffect(() => {
    setPopoverOpen(toolHasForm(tab.tool));
  }, [tab.id, tab.tool]);

  useEffect(() => {
    if (cutout.popoverVersion > 0) {
      setPopoverOpen(true);
    }
  }, [cutout.popoverVersion]);

  useEffect(() => {
    if (tab.tool === 'crop' && tab.cropRect) {
      setPopoverOpen(true);
    }
  }, [tab.tool, tab.cropRect]);

  useEffect(() => {
    if (!popoverOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPopoverOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [popoverOpen]);

  const visibleTools = TOOLS;
  const showToolPopover = popoverOpen && toolHasForm(tab.tool);

  return (
    <div
      role="toolbar"
      aria-label="画布拆分工具栏"
      className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[calc(100%-1.5rem)]"
    >
      {showToolPopover && (
        <div
          role="region"
          aria-label={POPOVER_TITLES[tab.tool] ?? '工具参数'}
          className={`mb-2.5 rounded-lg border border-[var(--border)] bg-[var(--background)] shadow-md overflow-hidden ${
            tab.tool === 'detect' ? 'w-80 sm:w-88' : 'w-72 sm:w-80'
          }`}
        >
          <div className="flex items-center justify-between h-9 px-3 border-b border-[var(--border)] bg-[var(--surface)]">
            <span className="text-xs font-semibold text-[var(--foreground)]">
              {POPOVER_TITLES[tab.tool]}
            </span>
            <button
              type="button"
              onClick={() => setPopoverOpen(false)}
              title="收起参数面板 (Esc)"
              aria-label="收起参数面板"
              className="inline-flex items-center justify-center w-6 h-6 rounded text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
          <div className="p-3">
            <ToolParamsSection
              tab={tab}
              cutout={cutout}
              onDetectParamsChange={onDetectParamsChange}
              onRunAutoDetectNow={onRunAutoDetectNow}
              onApplyCrop={onApplyCrop}
              onCancelCrop={onCancelCrop}
            />
          </div>
        </div>
      )}

      <div className="flex items-center gap-1 p-1 rounded-lg border border-[var(--border)] bg-[var(--background)]/95 backdrop-blur-xs shadow-sm">
        {visibleTools.map(({ mode, label, shortcut, hasPopover, Icon }) => {
          const active = tab.tool === mode;
          return (
            <button
              key={mode}
              type="button"
              onClick={() => {
                if (active && hasPopover) {
                  setPopoverOpen((prev) => !prev);
                } else {
                  onSelectTool(mode);
                  setPopoverOpen(hasPopover);
                }
              }}
              title={`${label} (${shortcut})`}
              aria-label={label}
              aria-pressed={active}
              aria-expanded={hasPopover ? active && showToolPopover : undefined}
              className={`inline-flex items-center justify-center w-8 h-8 rounded-md transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                active
                  ? 'bg-[var(--accent)] text-[var(--primary)] border border-[var(--primary)]/40'
                  : 'border border-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--surface)]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            </button>
          );
        })}

        <div className="h-4 w-px bg-[var(--border)] mx-0.5 shrink-0" />

        {selectedCount > 1 && (
          <button
            type="button"
            onClick={onMergeSelected}
            title={`合并选中的 ${selectedCount} 个切片`}
            aria-label={`合并选中的 ${selectedCount} 个切片`}
            className="inline-flex items-center justify-center w-8 h-8 rounded-md transition-colors shrink-0 border border-transparent text-[var(--primary)] hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <Merge className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          </button>
        )}

        <button
          type="button"
          onClick={aiLoading ? onCancelAi : onTriggerAi}
          title={aiLoading ? '识别中，点击取消识别 (Ctrl+I)' : 'AI 识别 (Ctrl+I)'}
          aria-label="AI 识别"
          aria-busy={aiLoading}
          className={`inline-flex items-center justify-center w-8 h-8 rounded-md transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
            aiLoading
              ? 'bg-[var(--accent)] text-[var(--primary)] border border-[var(--primary)]/40'
              : 'border border-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--surface)]'
          }`}
        >
          {aiLoading ? (
            <Loader2 className="w-4 h-4 shrink-0 animate-spin" strokeWidth={1.75} />
          ) : (
            <ScanEye className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          )}
        </button>

      </div>
    </div>
  );
}
