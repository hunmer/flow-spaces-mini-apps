import type { AutoDetectParams, CutoutControllerProps, FileTab } from '../types/editor';
import { DetectParamsForm } from './DetectParamsForm';

interface ToolParamsSectionProps {
  tab: FileTab;
  cutout: CutoutControllerProps;
  onDetectParamsChange: (patch: Partial<AutoDetectParams>) => void;
  onRunAutoDetectNow: () => void;
  onApplyCrop: () => void;
  onCancelCrop: () => void;
}

export function ToolParamsSection({
  tab,
  cutout,
  onDetectParamsChange,
  onRunAutoDetectNow,
  onApplyCrop,
  onCancelCrop,
}: ToolParamsSectionProps) {
  if (tab.tool === 'detect') {
    return (
      <DetectParamsForm
        tab={tab}
        cutout={cutout}
        onDetectParamsChange={onDetectParamsChange}
        onRunAutoDetectNow={onRunAutoDetectNow}
      />
    );
  }

  // 网格切分参数已移至右侧面板「网格切分」区块（GridSplitSection）

  if (tab.tool === 'crop') {
    return (
      <div className="flex flex-col gap-3">
        {tab.cropRect ? (
          <div className="text-xs tabular-nums text-[var(--muted-foreground)]">
            选区：{tab.cropRect.x}, {tab.cropRect.y} · {tab.cropRect.w} × {tab.cropRect.h} px
          </div>
        ) : (
          <div className="text-xs text-[var(--muted-foreground)]">在画布上拖拽框选需要保留的区域</div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!tab.cropRect}
            onClick={onApplyCrop}
            className="flex-1 h-8 px-3 rounded-md bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] disabled:opacity-40 disabled:pointer-events-none text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            确认裁切
          </button>
          <button
            type="button"
            onClick={onCancelCrop}
            className="h-8 px-3 rounded-md border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--accent)] text-[var(--foreground)] text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            取消
          </button>
        </div>
      </div>
    );
  }

  return null;
}
