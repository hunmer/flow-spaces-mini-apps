import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AssetMode,
  AutoDetectParams,
  CanvasBgSettings,
  CutoutControllerProps,
  FileTab,
  GridParams,
  Rect,
  Slice,
  ToolMode,
  ViewportState,
} from '../types/editor';
import { renderEditorCanvas } from '../canvas/renderCanvas';
import { useCanvasInteraction } from '../canvas/useCanvasInteraction';
import { CanvasTopHud } from './CanvasTopHud';
import { CanvasBottomToolbar } from './CanvasBottomToolbar';
import { SliceContextMenu, type SliceMenuState } from './SliceContextMenu';

interface CanvasStageProps {
  tab: FileTab | undefined;
  img: HTMLImageElement | undefined;
  cutout: CutoutControllerProps;
  effectiveTheme: 'light' | 'dark';
  canvasBg: CanvasBgSettings;
  spacePressed: boolean;
  onStageResize: (w: number, h: number) => void;
  onOpenFiles: () => void;
  onLoadDemoFiles: () => void;
  onViewportChange: (vp: ViewportState) => void;
  onCanvasBgChange: (next: CanvasBgSettings) => void;
  onAssetModeChange: (mode: AssetMode) => void;
  onSelectChange: (ids: string[]) => void;
  onHoverChange: (id: string | null) => void;
  onPreviewSlices: (slices: Slice[], gridParams?: GridParams) => void;
  onCommitSlices: (slices: Slice[], selectedIds?: string[], gridParams?: GridParams) => void;
  onCropRectChange: (rect: Rect | null) => void;
  onEyedropperPick: (rgb: [number, number, number]) => void;
  onSelectTool: (tool: ToolMode) => void;
  onDetectParamsChange: (patch: Partial<AutoDetectParams>) => void;
  onRunAutoDetectNow: () => void;
  onApplyCrop: () => void;
  onCancelCrop: () => void;
  aiLoading: boolean;
  onTriggerAi: () => void;
  onCancelAi: () => void;
  selectedCount: number;
  onMergeSelected: () => void;
}

export function CanvasStage({
  tab,
  img,
  cutout,
  effectiveTheme,
  canvasBg,
  spacePressed,
  onStageResize,
  onOpenFiles,
  onLoadDemoFiles,
  onViewportChange,
  onCanvasBgChange,
  onAssetModeChange,
  onSelectChange,
  onHoverChange,
  onPreviewSlices,
  onCommitSlices,
  onCropRectChange,
  onEyedropperPick,
  onSelectTool,
  onDetectParamsChange,
  onRunAutoDetectNow,
  onApplyCrop,
  onCancelCrop,
  aiLoading,
  onTriggerAi,
  onCancelAi,
  selectedCount,
  onMergeSelected,
}: CanvasStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 800, h: 600 });
  // 切片右键上下文菜单（矩形转钢笔/减去部分），fixed 定位在视口上。
  const [sliceMenu, setSliceMenu] = useState<SliceMenuState | null>(null);
  const closeSliceMenu = useCallback(() => setSliceMenu(null), []);
  const openSliceMenu = useCallback(
    (info: { sliceId: string; x: number; y: number }) => setSliceMenu(info),
    []
  );
  const onStageResizeRef = useRef(onStageResize);
  onStageResizeRef.current = onStageResize;

  const hasCanvas = Boolean(tab && img);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(100, Math.floor(entry.contentRect.width));
      const h = Math.max(100, Math.floor(entry.contentRect.height));
      setStageSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      onStageResizeRef.current(w, h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasCanvas]);

  const fallbackTab: FileTab = tab ?? {
    id: '',
    fileName: '',
    mimeType: '',
    imageId: '',
    width: 1,
    height: 1,
    thumbnailUrl: '',
    slices: [],
    selectedIds: [],
    hoveredId: null,
    viewport: { scale: 1, panX: 0, panY: 0 },
    assetMode: 'ui',
    tool: 'select',
    detectParams: { method: 'alpha', tolerance: 20, minArea: 36, padding: 0, outline: false, referenceColor: [255, 255, 255] },
    gridParams: { rows: 2, cols: 2, rowGuides: [], colGuides: [], fps: 8 },
    cropRect: null,
    typeFilter: 'all',
    searchQuery: '',
    dirty: false,
    undoStack: [],
    redoStack: [],
  };

  const {
    draftRect,
    marqueeRect,
    penDraft,
    cursor,
    uniformHint,
    onWheel,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onContextMenu,
  } = useCanvasInteraction({
    tab: fallbackTab,
    img,
    spacePressed,
    onViewportChange,
    onSelectChange,
    onHoverChange,
    onPreviewSlices,
    onCommitSlices,
    onCropRectChange,
    onEyedropperPick,
    onSliceContextMenu: openSliceMenu,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !tab || !img) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(stageSize.w * dpr);
    canvas.height = Math.floor(stageSize.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderEditorCanvas({
      ctx,
      stageW: stageSize.w,
      stageH: stageSize.h,
      dpr,
      img,
      viewport: tab.viewport,
      slices: tab.slices,
      selectedIds: new Set(tab.selectedIds),
      hoveredId: tab.hoveredId,
      draftRect,
      marqueeRect,
      cropRect: tab.cropRect,
      penDraft,
      uniformHint,
      tool: tab.tool,
      gridParams: tab.gridParams,
      effectiveTheme,
      canvasBg,
    });
  }, [tab, img, stageSize, draftRect, marqueeRect, penDraft, uniformHint, effectiveTheme, canvasBg]);

  if (!tab || !img) {
    return (
      <main
        ref={containerRef}
        className="flex-1 flex flex-col items-center justify-center p-8 bg-[var(--background)] text-center overflow-hidden"
      >
        <div className="flex flex-col items-center gap-4 max-w-sm">
          <p className="text-sm text-[var(--muted-foreground)]">
            拖入一张或多张图片，开始手动框选或自动检测切分
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenFiles}
              className="inline-flex items-center justify-center h-8 px-4 rounded-md bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              打开图片
            </button>
            <button
              type="button"
              onClick={onLoadDemoFiles}
              className="inline-flex items-center justify-center h-8 px-3.5 rounded-md border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--accent)] text-[var(--foreground)] text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              载入示例素材
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main
      ref={containerRef}
      data-slice-count={tab.slices.length}
      className="relative flex-1 bg-[var(--canvas-bg)] overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        data-testid="editor-canvas"
        style={{ width: stageSize.w, height: stageSize.h, cursor }}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onContextMenu={onContextMenu}
        onPointerLeave={() => onHoverChange(null)}
        className="block touch-none"
      />

      <CanvasTopHud
        assetMode={tab.assetMode}
        tool={tab.tool}
        spacePressed={spacePressed}
        viewport={tab.viewport}
        imgW={tab.width}
        imgH={tab.height}
        stageW={stageSize.w}
        stageH={stageSize.h}
        canvasBg={canvasBg}
        onAssetModeChange={onAssetModeChange}
        onViewportChange={onViewportChange}
        onCanvasBgChange={onCanvasBgChange}
      />

      <CanvasBottomToolbar
        tab={tab}
        cutout={cutout}
        aiLoading={aiLoading}
        onTriggerAi={onTriggerAi}
        onCancelAi={onCancelAi}
        onSelectTool={onSelectTool}
        onDetectParamsChange={onDetectParamsChange}
        onRunAutoDetectNow={onRunAutoDetectNow}
        onApplyCrop={onApplyCrop}
        onCancelCrop={onCancelCrop}
        selectedCount={selectedCount}
        onMergeSelected={onMergeSelected}
      />

      <SliceContextMenu
        menu={sliceMenu}
        slices={tab.slices}
        onClose={closeSliceMenu}
        onCommitSlices={onCommitSlices}
      />
    </main>
  );
}
