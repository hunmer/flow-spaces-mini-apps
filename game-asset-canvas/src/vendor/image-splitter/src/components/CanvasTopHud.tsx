import { useEffect, useRef, useState } from 'react';
import { Grid2X2, Maximize2, Minus, Plus, Scan, Square } from 'lucide-react';
import type { AssetMode, CanvasBgSettings, ToolMode, ViewportState } from '../types/editor';
import { fitImageToStage, zoomAtPoint, zoomOriginalCenter } from '../canvas/coordUtils';

interface CanvasTopHudProps {
  assetMode: AssetMode;
  tool: ToolMode;
  spacePressed: boolean;
  viewport: ViewportState;
  imgW: number;
  imgH: number;
  stageW: number;
  stageH: number;
  canvasBg: CanvasBgSettings;
  onAssetModeChange: (mode: AssetMode) => void;
  onViewportChange: (vp: ViewportState) => void;
  onCanvasBgChange: (next: CanvasBgSettings) => void;
}

const MODE_LABELS: Record<ToolMode, string> = {
  select: '框选模式',
  pen: '钢笔模式',
  pan: '平移模式',
  detect: '自动检测',
  grid: '网格切分',
  crop: '裁切模式',
};

const BG_SWATCHES: Array<{ color: string; label: string }> = [
  { color: '#ffffff', label: '纯白背景' },
  { color: '#e2e8f0', label: '浅灰背景' },
  { color: '#64748b', label: '中灰背景' },
  { color: '#1e293b', label: '深灰背景' },
  { color: '#000000', label: '纯黑背景' },
];

export function CanvasTopHud({
  assetMode,
  tool,
  spacePressed,
  viewport,
  imgW,
  imgH,
  stageW,
  stageH,
  canvasBg,
  onAssetModeChange,
  onViewportChange,
  onCanvasBgChange,
}: CanvasTopHudProps) {
  const [bgPopoverOpen, setBgPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!bgPopoverOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setBgPopoverOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [bgPopoverOpen]);

  const zoomPercent = Math.round(viewport.scale * 100);
  const hudIconBtn =
    'inline-flex items-center justify-center w-7 h-7 sm:w-8 sm:h-8 rounded-md text-[var(--foreground)] hover:bg-[var(--accent)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

  return (
    <div
      ref={popoverRef}
      className="absolute top-2.5 right-2.5 z-20 flex flex-col items-end max-w-[calc(100%-1.25rem)]"
    >
      <div className="flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--background)]/94 backdrop-blur-xs shadow-xs text-xs">
        <div
          role="group"
          aria-label="素材类型切换"
          className="inline-flex items-center h-8 p-0.5 rounded-md border border-[var(--border)] bg-[var(--surface)] shrink-0"
        >
          {(
            [
              { mode: 'ui', label: 'UI图' },
              { mode: 'sprite', label: '精灵图' },
            ] as const
          ).map(({ mode, label }) => {
            const active = assetMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onAssetModeChange(mode)}
                title={mode === 'ui' ? 'UI图模式（隐藏网格切分与帧动画预览）' : '精灵图模式（显示网格切分与帧动画预览）'}
                aria-pressed={active}
                className={`inline-flex items-center justify-center h-7 px-2 sm:px-2.5 rounded text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                  active
                    ? 'bg-[var(--background)] text-[var(--primary)] font-medium shadow-xs'
                    : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="h-4 w-px bg-[var(--border)] mx-0.5 shrink-0" />

        <span className="hidden xl:inline text-[var(--muted-foreground)] whitespace-nowrap pl-0.5">
          {spacePressed ? '临时平移' : MODE_LABELS[tool]}
        </span>
        <span aria-hidden="true" className="hidden xl:inline text-[var(--muted-foreground)]">
          ·
        </span>
        <span className="hidden sm:inline font-mono tabular-nums text-[var(--foreground)] min-w-[2.75rem] text-right pr-0.5">
          {zoomPercent}%
        </span>

        <div className="hidden sm:block h-4 w-px bg-[var(--border)] mx-0.5 shrink-0" />

        <div
          role="group"
          aria-label="画布背景显示设置"
          className="inline-flex items-center h-8 p-0.5 rounded-md border border-[var(--border)] bg-[var(--surface)] shrink-0"
        >
          <button
            type="button"
            onClick={() => {
              onCanvasBgChange({ ...canvasBg, mode: 'checker' });
              setBgPopoverOpen(false);
            }}
            title="透明网格背景"
            aria-label="透明网格背景"
            aria-pressed={canvasBg.mode === 'checker'}
            className={`inline-flex items-center justify-center w-7 h-7 rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
              canvasBg.mode === 'checker'
                ? 'bg-[var(--background)] text-[var(--primary)] shadow-xs'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            <Grid2X2 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>

          <button
            type="button"
            onClick={() => {
              if (canvasBg.mode !== 'solid') {
                onCanvasBgChange({ ...canvasBg, mode: 'solid' });
                setBgPopoverOpen(true);
              } else {
                setBgPopoverOpen((v) => !v);
              }
            }}
            title="纯色背景（点击选择背景色）"
            aria-label="纯色背景"
            aria-pressed={canvasBg.mode === 'solid'}
            aria-expanded={bgPopoverOpen}
            className={`inline-flex items-center justify-center w-7 h-7 rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
              canvasBg.mode === 'solid'
                ? 'bg-[var(--background)] text-[var(--primary)] shadow-xs'
                : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
            }`}
          >
            {canvasBg.mode === 'solid' ? (
              <span
                className="w-3.5 h-3.5 rounded-xs border border-[var(--border)] shrink-0"
                style={{ backgroundColor: canvasBg.color }}
              />
            ) : (
              <Square className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
          </button>
        </div>

        <div className="h-4 w-px bg-[var(--border)] mx-0.5 shrink-0" />

        <button
          type="button"
          onClick={() =>
            onViewportChange(zoomAtPoint(viewport, stageW / 2, stageH / 2, viewport.scale / 1.25))
          }
          title="缩小视图"
          aria-label="缩小视图"
          className={hudIconBtn}
        >
          <Minus className="w-4 h-4" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          onClick={() =>
            onViewportChange(zoomAtPoint(viewport, stageW / 2, stageH / 2, viewport.scale * 1.25))
          }
          title="放大视图"
          aria-label="放大视图"
          className={hudIconBtn}
        >
          <Plus className="w-4 h-4" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          onClick={() => onViewportChange(fitImageToStage(imgW, imgH, stageW, stageH))}
          title="适应窗口 (Ctrl+0)"
          aria-label="适应窗口"
          className={hudIconBtn}
        >
          <Maximize2 className="w-4 h-4" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          onClick={() => onViewportChange(zoomOriginalCenter(imgW, imgH, stageW, stageH))}
          title="1:1 原始尺寸 (Ctrl+1)"
          aria-label="1:1 原始尺寸"
          className={hudIconBtn}
        >
          <Scan className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {bgPopoverOpen && (
        <div
          role="dialog"
          aria-label="选择画布纯色背景"
          className="mt-1.5 p-2.5 rounded-lg border border-[var(--border)] bg-[var(--background)] shadow-md flex items-center gap-2 text-xs"
        >
          <span className="text-[var(--muted-foreground)] whitespace-nowrap">背景色</span>
          <div className="flex items-center gap-1.5">
            {BG_SWATCHES.map((sw) => {
              const selected =
                canvasBg.mode === 'solid' && canvasBg.color.toLowerCase() === sw.color;
              return (
                <button
                  key={sw.color}
                  type="button"
                  onClick={() => onCanvasBgChange({ mode: 'solid', color: sw.color })}
                  title={sw.label}
                  aria-label={sw.label}
                  className={`w-6 h-6 rounded border transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                    selected
                      ? 'border-[var(--primary)] scale-110 ring-1 ring-[var(--primary)]'
                      : 'border-[var(--border)] hover:scale-105'
                  }`}
                  style={{ backgroundColor: sw.color }}
                />
              );
            })}
            <label
              title="自定义纯色背景"
              className="inline-flex items-center justify-center h-6 px-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] cursor-pointer hover:bg-[var(--accent)]"
            >
              <span className="text-[11px]">自选</span>
              <input
                type="color"
                aria-label="自定义纯色背景"
                value={canvasBg.color}
                onChange={(e) => onCanvasBgChange({ mode: 'solid', color: e.target.value })}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
