import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Crop,
  Diamond,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  Hand,
  Hexagon,
  Highlighter,
  Link2,
  Link2Off,
  Loader2,
  Maximize2,
  MousePointer2,
  Paintbrush,
  PenTool,
  Pipette,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  Shapes,
  Square,
  Star,
  Triangle,
  Type,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import {
  BrushKind,
  CropAspectPreset,
  CutoutMode,
  ImageLayer,
  ShapeKind,
  ShapeStyleMode,
  ToolType,
} from '../types/editor';
import { calculateResizeDimensions } from '../utils/geometry';
import { COLOR_SWATCHES, TEXT_PRESETS } from '../utils/presets';
import {
  removeImageBackground,
  removeImageColorKey,
} from '../services/backgroundRemoval';
import { applyInnerStroke } from '../services/innerStroke';

const CHROMA_PRESETS: Array<{ hex: string; label: string }> = [
  { hex: '#00FF00', label: '绿幕' },
  { hex: '#00B140', label: '影视绿' },
  { hex: '#0047BB', label: '蓝幕' },
  { hex: '#FFFFFF', label: '纯白' },
  { hex: '#000000', label: '纯黑' },
];

const TOOL_ITEMS: Array<{
  id: ToolType;
  label: string;
  shortcut?: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'select', label: '选择', shortcut: 'V', icon: MousePointer2 },
  { id: 'hand', label: '平移', shortcut: 'H', icon: Hand },
  { id: 'crop', label: '裁剪', shortcut: 'C', icon: Crop },
  { id: 'resize', label: '缩放', icon: Maximize2 },
  { id: 'draw', label: '绘制', shortcut: 'B', icon: Paintbrush },
  { id: 'shape', label: '形状', shortcut: 'S', icon: Shapes },
  { id: 'text', label: '文本', shortcut: 'T', icon: Type },
  { id: 'cutout', label: '抠图', icon: Scissors },
  { id: 'innerStroke', label: '内描边', icon: PenTool },
];

const ASPECT_PRESETS: Array<{ id: CropAspectPreset; label: string }> = [
  { id: 'free', label: '自由' },
  { id: '1:1', label: '1:1' },
  { id: '4:3', label: '4:3' },
  { id: '3:2', label: '3:2' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
  { id: '3:4', label: '3:4' },
];

export function LeftToolbar() {
  const {
    documents,
    activeDocId,
    activeTool,
    setActiveTool,
    leftDrawerOpen,
    setLeftDrawerOpen,
    cropState,
    updateCropState,
    setCropAspectPreset,
    resetCropState,
    applyCrop,
    rotateDocument,
    flipDocument,
    resizeDocument,
    brushKind,
    brushColor,
    brushSize,
    setBrushSettings,
    shapeKind,
    shapeStyleMode,
    shapeFill,
    shapeGradientStart,
    shapeGradientEnd,
    shapeStroke,
    shapeStrokeWidth,
    shapeCornerRadius,
    setShapeSettings,
    addShapeLayer,
    addTextLayer,
    addBlankLayer,
    cutoutMode,
    cutoutKeyColor,
    isPickingCutoutColor,
    isRemovingBg,
    cutoutTolerance,
    cutoutFeather,
    cutoutError,
    setCutoutSettings,
    applyCutoutToLayer,
    applyStrokeToLayer,
  } = useEditorStore();

  const activeDoc = documents.find((d) => d.id === activeDocId) || null;

  // Local state for Resize form synced to activeDoc
  const [resizeW, setResizeW] = useState<number>(activeDoc?.width || 960);
  const [resizeH, setResizeH] = useState<number>(activeDoc?.height || 640);
  const [lockAspect, setLockAspect] = useState<boolean>(true);
  const [scaleContent, setScaleContent] = useState<boolean>(true);
  const [strokeWidth, setStrokeWidth] = useState<number>(2);
  const [strokeColor, setStrokeColor] = useState<string>('#000000');
  const [isStroking, setIsStroking] = useState<boolean>(false);
  const [strokeError, setStrokeError] = useState<string | null>(null);

  useEffect(() => {
    if (activeDoc) {
      setResizeW(activeDoc.width);
      setResizeH(activeDoc.height);
    }
  }, [activeDoc?.id, activeDoc?.width, activeDoc?.height]);

  const targetImageLayer: ImageLayer | null = React.useMemo(() => {
    if (!activeDoc) return null;
    if (activeDoc.selectedLayerId) {
      const sel = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId);
      if (sel && sel.type === 'image') return sel;
    }
    for (let i = activeDoc.layers.length - 1; i >= 0; i--) {
      const l = activeDoc.layers[i];
      if (l.type === 'image' && l.visible && !l.locked) {
        return l;
      }
    }
    return null;
  }, [activeDoc]);

  const selectedPaintLayer = React.useMemo(() => {
    if (!activeDoc || !activeDoc.selectedLayerId) return null;
    const sel = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId);
    return sel && sel.type === 'paint' && sel.visible && !sel.locked ? sel : null;
  }, [activeDoc]);

  const handleRunCutout = async () => {
    if (!targetImageLayer || isRemovingBg) return;
    setCutoutSettings({
      isRemovingBg: true,
      isPickingCutoutColor: false,
      cutoutError: null,
    });
    try {
      const resultDataUrl =
        cutoutMode === 'color'
          ? await removeImageColorKey(targetImageLayer.src, cutoutKeyColor, {
              tolerance: cutoutTolerance,
              feather: cutoutFeather,
            })
          : await removeImageBackground(targetImageLayer.src, {
              tolerance: cutoutTolerance,
              feather: cutoutFeather,
            });
      applyCutoutToLayer(targetImageLayer.id, resultDataUrl);
    } catch (err) {
      setCutoutSettings({
        isRemovingBg: false,
        cutoutError: err instanceof Error ? err.message : '抠图处理失败',
      });
    }
  };

  const handleRunStroke = async () => {
    if (!targetImageLayer || isStroking) return;
    setIsStroking(true);
    setStrokeError(null);
    try {
      const resultDataUrl = await applyInnerStroke(
        targetImageLayer.src,
        strokeWidth,
        strokeColor
      );
      applyStrokeToLayer(targetImageLayer.id, resultDataUrl);
    } catch (err) {
      setStrokeError(
        err instanceof Error ? err.message : '内描边处理失败'
      );
    } finally {
      setIsStroking(false);
    }
  };

  const hasDrawerContent =
    activeTool === 'crop' ||
    activeTool === 'resize' ||
    activeTool === 'draw' ||
    activeTool === 'shape' ||
    activeTool === 'text' ||
    activeTool === 'cutout' ||
    activeTool === 'innerStroke';

  return (
    <aside
      aria-label="编辑工具栏"
      className="flex h-full shrink-0 z-20 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800"
    >
      {/* Icon Rail */}
      <div className="w-14 flex flex-col items-center justify-between py-2.5 border-r border-slate-100 dark:border-slate-800/80">
        <div className="flex flex-col items-center gap-1 w-full px-1.5">
          {TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={
                  item.shortcut ? `${item.label} (${item.shortcut})` : item.label
                }
                aria-pressed={isActive}
                onClick={() => {
                  if (isActive && hasDrawerContent) {
                    setLeftDrawerOpen(!leftDrawerOpen);
                  } else {
                    setActiveTool(item.id);
                  }
                }}
                className={`w-11 h-11 rounded-lg flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  isActive
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
                title={
                  item.shortcut ? `${item.label} (${item.shortcut})` : item.label
                }
              >
                <Icon className="w-4 h-4" strokeWidth={1.85} />
                <span className="text-[10px] leading-none font-medium whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        {hasDrawerContent && (
          <button
            type="button"
            aria-label={leftDrawerOpen ? '折叠工具抽屉' : '展开工具抽屉'}
            onClick={() => setLeftDrawerOpen(!leftDrawerOpen)}
            className="w-9 h-9 rounded-md flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {leftDrawerOpen ? (
              <ChevronLeft className="w-4 h-4" />
            ) : (
              <ChevronRight className="w-4 h-4" />
            )}
          </button>
        )}
      </div>

      {/* Contextual Tool Drawer */}
      {hasDrawerContent && leftDrawerOpen && activeDoc && (
        <div className="w-64 h-full overflow-y-auto p-4 space-y-5">
          {/* CROP DRAWER */}
          {activeTool === 'crop' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  裁剪与旋转
                </h2>
                <button
                  type="button"
                  onClick={resetCropState}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
                >
                  重置
                </button>
              </div>

              {/* Aspect Ratio Presets */}
              <div className="space-y-1.5">
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  比例
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {ASPECT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setCropAspectPreset(preset.id)}
                      className={`py-1.5 px-2 rounded-md text-xs font-medium border transition-colors whitespace-nowrap tabular-nums ${
                        cropState.aspectPreset === preset.id
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Exact Left / Top / Width / Height Inputs */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="crop-left"
                    className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                  >
                    Left
                  </label>
                  <input
                    id="crop-left"
                    type="number"
                    value={cropState.left}
                    onChange={(e) =>
                      updateCropState({ left: Number(e.target.value) })
                    }
                    className="w-full h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="crop-top"
                    className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                  >
                    Top
                  </label>
                  <input
                    id="crop-top"
                    type="number"
                    value={cropState.top}
                    onChange={(e) =>
                      updateCropState({ top: Number(e.target.value) })
                    }
                    className="w-full h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="crop-width"
                    className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                  >
                    Width
                  </label>
                  <input
                    id="crop-width"
                    type="number"
                    min={16}
                    value={cropState.width}
                    onChange={(e) =>
                      updateCropState({ width: Number(e.target.value) })
                    }
                    className="w-full h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="crop-height"
                    className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                  >
                    Height
                  </label>
                  <input
                    id="crop-height"
                    type="number"
                    min={16}
                    value={cropState.height}
                    onChange={(e) =>
                      updateCropState({ height: Number(e.target.value) })
                    }
                    className="w-full h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              {/* Rotate & Flip */}
              <div className="space-y-1.5">
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  旋转与翻转
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    aria-label="向左旋转90度"
                    onClick={() => rotateDocument('ccw')}
                    className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors"
                    title="左转 90°"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="向右旋转90度"
                    onClick={() => rotateDocument('cw')}
                    className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors"
                    title="右转 90°"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="水平翻转"
                    onClick={() => flipDocument('horizontal')}
                    className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors"
                    title="水平翻转"
                  >
                    <FlipHorizontal2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="垂直翻转"
                    onClick={() => flipDocument('vertical')}
                    className="h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors"
                    title="垂直翻转"
                  >
                    <FlipVertical2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Straighten */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor="crop-straighten"
                    className="text-slate-500 dark:text-slate-400"
                  >
                    拉直角度
                  </label>
                  <button
                    type="button"
                    onClick={() => updateCropState({ straighten: 0 })}
                    className="text-slate-700 dark:text-slate-300 tabular-nums hover:text-[#2563EB]"
                  >
                    {cropState.straighten > 0
                      ? `+${cropState.straighten}°`
                      : `${cropState.straighten}°`}
                  </button>
                </div>
                <input
                  id="crop-straighten"
                  type="range"
                  min={-45}
                  max={45}
                  step={0.5}
                  value={cropState.straighten}
                  onChange={(e) =>
                    updateCropState({ straighten: Number(e.target.value) })
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              {/* Corner Radius */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor="crop-radius"
                    className="text-slate-500 dark:text-slate-400"
                  >
                    圆角
                  </label>
                  <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                    {cropState.cornerRadius} px
                  </span>
                </div>
                <input
                  id="crop-radius"
                  type="range"
                  min={0}
                  max={Math.min(
                    200,
                    Math.floor(Math.min(cropState.width, cropState.height) / 2)
                  )}
                  value={cropState.cornerRadius}
                  onChange={(e) =>
                    updateCropState({ cornerRadius: Number(e.target.value) })
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              <button
                type="button"
                onClick={applyCrop}
                className="w-full py-2 px-4 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>应用裁剪</span>
              </button>
            </div>
          )}

          {/* RESIZE DRAWER */}
          {activeTool === 'resize' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  画布缩放
                </h2>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {activeDoc.width} × {activeDoc.height}
                </span>
              </div>

              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label
                    htmlFor="resize-width"
                    className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                  >
                    宽度 (px)
                  </label>
                  <input
                    id="resize-width"
                    type="number"
                    min={16}
                    max={8192}
                    value={resizeW}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      const next = calculateResizeDimensions(
                        'width',
                        val,
                        activeDoc.width,
                        activeDoc.height,
                        lockAspect
                      );
                      setResizeW(next.width);
                      setResizeH(next.height);
                    }}
                    className="w-full h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                <button
                  type="button"
                  aria-label={lockAspect ? '解除宽高比锁定' : '锁定宽高比'}
                  aria-pressed={lockAspect}
                  onClick={() => setLockAspect(!lockAspect)}
                  className={`w-8 h-8 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                    lockAspect
                      ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-950/50 text-[#2563EB]'
                      : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700'
                  }`}
                  title={lockAspect ? '已锁定宽高比' : '未锁定宽高比'}
                >
                  {lockAspect ? (
                    <Link2 className="w-3.5 h-3.5" />
                  ) : (
                    <Link2Off className="w-3.5 h-3.5" />
                  )}
                </button>

                <div className="flex-1">
                  <label
                    htmlFor="resize-height"
                    className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                  >
                    高度 (px)
                  </label>
                  <input
                    id="resize-height"
                    type="number"
                    min={16}
                    max={8192}
                    value={resizeH}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      const next = calculateResizeDimensions(
                        'height',
                        val,
                        activeDoc.width,
                        activeDoc.height,
                        lockAspect
                      );
                      setResizeW(next.width);
                      setResizeH(next.height);
                    }}
                    className="w-full h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={scaleContent}
                  onChange={(e) => setScaleContent(e.target.checked)}
                  className="rounded accent-[#2563EB]"
                />
                <span>等比缩放图层内容</span>
              </label>

              {/* Quick Presets */}
              <div className="space-y-1.5">
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  快捷尺寸
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setResizeW(Math.max(16, Math.round(activeDoc.width * 0.5)));
                      setResizeH(Math.max(16, Math.round(activeDoc.height * 0.5)));
                    }}
                    className="py-1.5 px-2 rounded-md text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 tabular-nums"
                  >
                    50% 缩小
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResizeW(1080);
                      setResizeH(1080);
                    }}
                    className="py-1.5 px-2 rounded-md text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 tabular-nums"
                  >
                    1080 × 1080
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResizeW(1920);
                      setResizeH(1080);
                    }}
                    className="py-1.5 px-2 rounded-md text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 tabular-nums"
                  >
                    1920 × 1080
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setResizeW(1200);
                      setResizeH(900);
                    }}
                    className="py-1.5 px-2 rounded-md text-xs border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 tabular-nums"
                  >
                    1200 × 900
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => resizeDocument(resizeW, resizeH, scaleContent)}
                className="w-full py-2 px-4 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>应用尺寸</span>
              </button>
            </div>
          )}

          {/* DRAW DRAWER */}
          {activeTool === 'draw' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  画笔与橡皮
                </h2>
                <button
                  type="button"
                  onClick={() => addBlankLayer()}
                  className="h-6 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  <span>空白图层</span>
                </button>
              </div>

              {selectedPaintLayer && (
                <div className="px-2.5 py-1.5 rounded-md bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900 text-[11px] text-slate-700 dark:text-slate-200 truncate">
                  当前绘制于：{selectedPaintLayer.name}
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'pencil', label: '铅笔', icon: PenTool },
                    { id: 'marker', label: '马克笔', icon: Highlighter },
                    { id: 'soft', label: '柔边笔', icon: Paintbrush },
                    { id: 'eraser', label: '橡皮擦', icon: Eraser },
                  ] as Array<{
                    id: BrushKind;
                    label: string;
                    icon: React.ComponentType<{ className?: string }>;
                  }>
                ).map((b) => {
                  const BIcon = b.icon;
                  const active = brushKind === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBrushSettings({ brushKind: b.id })}
                      className={`h-9 px-2.5 rounded-md border text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <BIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>{b.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor="brush-size"
                    className="text-slate-500 dark:text-slate-400"
                  >
                    笔触大小
                  </label>
                  <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                    {brushSize} px
                  </span>
                </div>
                <input
                  id="brush-size"
                  type="range"
                  min={1}
                  max={80}
                  value={brushSize}
                  onChange={(e) =>
                    setBrushSettings({ brushSize: Number(e.target.value) })
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              {brushKind !== 'eraser' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      颜色
                    </span>
                    <input
                      type="color"
                      aria-label="自定义画笔颜色"
                      value={brushColor}
                      onChange={(e) =>
                        setBrushSettings({ brushColor: e.target.value })
                      }
                      className="w-6 h-6 rounded cursor-pointer border border-slate-200 dark:border-slate-700 bg-transparent p-0"
                    />
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`选择画笔颜色 ${hex}`}
                        onClick={() => setBrushSettings({ brushColor: hex })}
                        style={{ backgroundColor: hex }}
                        className={`w-7 h-7 rounded-md border transition-transform ${
                          brushColor.toLowerCase() === hex.toLowerCase()
                            ? 'ring-2 ring-[#2563EB] ring-offset-1 dark:ring-offset-slate-900 scale-105'
                            : 'border-slate-300 dark:border-slate-700 hover:scale-105'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SHAPE DRAWER */}
          {activeTool === 'shape' && (
            <div className="space-y-4">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                形状工具
              </h2>

              {/* Style Mode: Filled / Outline / Gradient */}
              <div className="space-y-1.5">
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  样式
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800">
                  {(
                    [
                      { id: 'filled', label: '填充' },
                      { id: 'outline', label: '描边' },
                      { id: 'gradient', label: '渐变' },
                    ] as Array<{ id: ShapeStyleMode; label: string }>
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setShapeSettings({ shapeStyleMode: mode.id })}
                      className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                        shapeStyleMode === mode.id
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Shape Grid (Click adds directly to canvas) */}
              <div className="space-y-1.5">
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  点击添加形状
                </span>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'rect', label: '矩形', icon: Square },
                      { id: 'circle', label: '圆形', icon: Circle },
                      { id: 'triangle', label: '三角形', icon: Triangle },
                      {
                        id: 'ellipse',
                        label: '椭圆',
                        icon: ({ className }: { className?: string }) => (
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            className={className}
                          >
                            <ellipse cx="12" cy="12" rx="10" ry="6" />
                          </svg>
                        ),
                      },
                      { id: 'star', label: '星形', icon: Star },
                      { id: 'polygon', label: '六边形', icon: Hexagon },
                      { id: 'diamond', label: '菱形', icon: Diamond },
                      { id: 'arrow', label: '箭头', icon: ArrowUpRight },
                    ] as Array<{
                      id: ShapeKind;
                      label: string;
                      icon: React.ComponentType<{ className?: string }>;
                    }>
                  ).map((s) => {
                    const SIcon = s.icon;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-label={`添加${s.label}`}
                        onClick={() => {
                          setShapeSettings({ shapeKind: s.id });
                          addShapeLayer(s.id);
                        }}
                        className={`h-14 rounded-lg border flex flex-col items-center justify-center gap-1 transition-colors ${
                          shapeKind === s.id
                            ? 'border-[#2563EB] bg-blue-50/60 dark:bg-blue-950/30 text-[#2563EB]'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                        }`}
                      >
                        <SIcon className="w-4 h-4" />
                        <span className="text-[10px] whitespace-nowrap">
                          {s.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Colors */}
              {shapeStyleMode === 'gradient' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      起始色
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label="渐变起始色"
                        value={shapeGradientStart}
                        onChange={(e) =>
                          setShapeSettings({ shapeGradientStart: e.target.value })
                        }
                        className="w-7 h-7 rounded cursor-pointer border border-slate-200 dark:border-slate-700 bg-transparent p-0"
                      />
                      <span className="text-xs font-mono text-slate-600 dark:text-slate-300 uppercase">
                        {shapeGradientStart}
                      </span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      结束色
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label="渐变结束色"
                        value={shapeGradientEnd}
                        onChange={(e) =>
                          setShapeSettings({ shapeGradientEnd: e.target.value })
                        }
                        className="w-7 h-7 rounded cursor-pointer border border-slate-200 dark:border-slate-700 bg-transparent p-0"
                      />
                      <span className="text-xs font-mono text-slate-600 dark:text-slate-300 uppercase">
                        {shapeGradientEnd}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      主色
                    </span>
                    <input
                      type="color"
                      aria-label="自定义形状颜色"
                      value={shapeFill}
                      onChange={(e) =>
                        setShapeSettings({ shapeFill: e.target.value })
                      }
                      className="w-6 h-6 rounded cursor-pointer border border-slate-200 dark:border-slate-700 bg-transparent p-0"
                    />
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    {COLOR_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`选择形状颜色 ${hex}`}
                        onClick={() => setShapeSettings({ shapeFill: hex })}
                        style={{ backgroundColor: hex }}
                        className={`w-7 h-7 rounded-md border transition-transform ${
                          shapeFill.toLowerCase() === hex.toLowerCase()
                            ? 'ring-2 ring-[#2563EB] ring-offset-1 dark:ring-offset-slate-900 scale-105'
                            : 'border-slate-300 dark:border-slate-700 hover:scale-105'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor="shape-stroke-w"
                    className="text-slate-500 dark:text-slate-400"
                  >
                    描边宽度
                  </label>
                  <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                    {shapeStrokeWidth} px
                  </span>
                </div>
                <input
                  id="shape-stroke-w"
                  type="range"
                  min={0}
                  max={20}
                  value={shapeStrokeWidth}
                  onChange={(e) =>
                    setShapeSettings({ shapeStrokeWidth: Number(e.target.value) })
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              {shapeStrokeWidth > 0 && shapeStyleMode !== 'outline' && (
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    描边颜色
                  </span>
                  <input
                    type="color"
                    aria-label="形状描边颜色"
                    value={shapeStroke}
                    onChange={(e) =>
                      setShapeSettings({ shapeStroke: e.target.value })
                    }
                    className="w-6 h-6 rounded cursor-pointer border border-slate-200 dark:border-slate-700 bg-transparent p-0"
                  />
                </div>
              )}

              {shapeKind === 'rect' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor="shape-corner-r"
                      className="text-slate-500 dark:text-slate-400"
                    >
                      矩形圆角
                    </label>
                    <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                      {shapeCornerRadius} px
                    </span>
                  </div>
                  <input
                    id="shape-corner-r"
                    type="range"
                    min={0}
                    max={80}
                    value={shapeCornerRadius}
                    onChange={(e) =>
                      setShapeSettings({
                        shapeCornerRadius: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#2563EB]"
                  />
                </div>
              )}
            </div>
          )}

          {/* TEXT DRAWER */}
          {activeTool === 'text' && (
            <div className="space-y-4">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                文本样式
              </h2>

              <button
                type="button"
                onClick={() => addTextLayer('heading')}
                className="w-full py-2 px-4 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Type className="w-3.5 h-3.5" />
                <span>新建文本</span>
              </button>

              {/* Basic Presets */}
              <div className="space-y-1.5">
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  预设样式
                </span>
                <div className="space-y-1.5">
                  {TEXT_PRESETS.filter((p) => p.category === 'basic').map(
                    (preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => addTextLayer(preset.id)}
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:border-[#2563EB] text-left transition-colors"
                      >
                        <div
                          style={{
                            fontFamily: preset.defaults.fontFamily,
                            fontWeight: preset.id === 'heading' ? 700 : 500,
                          }}
                          className={`text-slate-900 dark:text-slate-100 truncate ${
                            preset.id === 'heading' ? 'text-base' : 'text-sm'
                          }`}
                        >
                          {preset.label}
                        </div>
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Handwriting Styles */}
              <div className="space-y-1.5">
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  手写风格
                </span>
                <div className="grid grid-cols-1 gap-1.5">
                  {TEXT_PRESETS.filter((p) => p.category === 'handwriting').map(
                    (preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => addTextLayer(preset.id)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:border-[#2563EB] text-left transition-colors"
                      >
                        <span
                          style={{
                            fontFamily: preset.defaults.fontFamily,
                            fontStyle: preset.defaults.fontStyle.includes('italic')
                              ? 'italic'
                              : 'normal',
                            fontWeight: preset.defaults.fontStyle.includes('bold')
                              ? 700
                              : 500,
                          }}
                          className="text-sm text-slate-900 dark:text-slate-100"
                        >
                          {preset.label}
                        </span>
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Effects */}
              <div className="space-y-1.5">
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  特效
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {TEXT_PRESETS.filter((p) => p.category === 'effect').map(
                    (preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => addTextLayer(preset.id)}
                        className="px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:border-[#2563EB] text-center transition-colors"
                      >
                        <span
                          style={{
                            fontFamily: preset.defaults.fontFamily,
                            WebkitTextStroke:
                              preset.id === 'outline'
                                ? '1.2px #2563EB'
                                : '1px #0F172A',
                            color:
                              preset.id === 'outline' ? 'transparent' : '#FFFFFF',
                          }}
                          className="text-sm font-bold tracking-wide"
                        >
                          {preset.label}
                        </span>
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          )}

          {/* CUTOUT (BACKGROUND REMOVAL) DRAWER */}
          {activeTool === 'cutout' && (
            <div className="space-y-4">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                抠图去背
              </h2>

              {/* Segmented Mode Selector: Color-Pick (Default Green Screen) vs Auto */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { id: 'color', label: '吸色抠图' },
                    { id: 'auto', label: '自动去背' },
                  ] as Array<{ id: CutoutMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() =>
                      setCutoutSettings({
                        cutoutMode: mode.id,
                        isPickingCutoutColor: false,
                        cutoutError: null,
                      })
                    }
                    className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                      cutoutMode === mode.id
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                  {targetImageLayer
                    ? `目标：${targetImageLayer.name}`
                    : '未找到可用图片图层'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {cutoutMode === 'color'
                    ? '默认绿幕色度抠像，支持吸管点击画布取色'
                    : '本地边缘感知分割算法，不上传服务器'}
                </div>
              </div>

              {cutoutMode === 'color' && (
                <div className="space-y-3">
                  {/* Target Key Color & Canvas Eyedropper */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        抠除颜色
                      </span>
                      <span className="font-mono text-slate-700 dark:text-slate-200 uppercase tabular-nums">
                        {cutoutKeyColor}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="relative flex items-center justify-center w-9 h-9 rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden cursor-pointer shrink-0">
                        <span
                          className="w-full h-full block"
                          style={{ backgroundColor: cutoutKeyColor }}
                        />
                        <input
                          type="color"
                          aria-label="选择抠除颜色"
                          value={cutoutKeyColor}
                          onChange={(e) =>
                            setCutoutSettings({
                              cutoutKeyColor: e.target.value.toUpperCase(),
                              isPickingCutoutColor: false,
                            })
                          }
                          className="sr-only"
                        />
                      </label>

                      <button
                        type="button"
                        aria-label={
                          isPickingCutoutColor ? '取消画布吸色' : '吸取画布颜色'
                        }
                        aria-pressed={isPickingCutoutColor}
                        onClick={() =>
                          setCutoutSettings({
                            isPickingCutoutColor: !isPickingCutoutColor,
                          })
                        }
                        className={`flex-1 h-9 px-3 rounded-md border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                          isPickingCutoutColor
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Pipette className="w-3.5 h-3.5" />
                        <span>
                          {isPickingCutoutColor ? '点击画布取色中' : '吸取画布颜色'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Quick Chroma Key Presets (Green Screen Default) */}
                  <div className="space-y-1.5">
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      常用幕布色
                    </span>
                    <div className="grid grid-cols-5 gap-1.5">
                      {CHROMA_PRESETS.map((preset) => {
                        const isSelected =
                          cutoutKeyColor.toUpperCase() === preset.hex.toUpperCase();
                        return (
                          <button
                            key={preset.hex}
                            type="button"
                            aria-label={`选择${preset.label} ${preset.hex}`}
                            onClick={() =>
                              setCutoutSettings({
                                cutoutKeyColor: preset.hex,
                                isPickingCutoutColor: false,
                              })
                            }
                            className={`py-1.5 px-1 rounded-md border flex flex-col items-center gap-1 transition-colors ${
                              isSelected
                                ? 'border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/40'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 hover:border-slate-300'
                            }`}
                          >
                            <span
                              className="w-5 h-5 rounded border border-slate-300/80 dark:border-slate-600"
                              style={{ backgroundColor: preset.hex }}
                            />
                            <span className="text-[10px] leading-none text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {preset.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor="cutout-tolerance"
                    className="text-slate-500 dark:text-slate-400"
                  >
                    色彩容差
                  </label>
                  <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                    {cutoutTolerance}
                  </span>
                </div>
                <input
                  id="cutout-tolerance"
                  type="range"
                  min={12}
                  max={95}
                  value={cutoutTolerance}
                  onChange={(e) =>
                    setCutoutSettings({ cutoutTolerance: Number(e.target.value) })
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor="cutout-feather"
                    className="text-slate-500 dark:text-slate-400"
                  >
                    边缘羽化
                  </label>
                  <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                    {cutoutFeather} px
                  </span>
                </div>
                <input
                  id="cutout-feather"
                  type="range"
                  min={0}
                  max={5}
                  value={cutoutFeather}
                  onChange={(e) =>
                    setCutoutSettings({ cutoutFeather: Number(e.target.value) })
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              {cutoutError && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {cutoutError}
                </p>
              )}

              <button
                type="button"
                disabled={!targetImageLayer || isRemovingBg}
                onClick={handleRunCutout}
                className="w-full py-2.5 px-4 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap"
              >
                {isRemovingBg ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>正在抠图处理...</span>
                  </>
                ) : (
                  <>
                    <Scissors className="w-3.5 h-3.5" />
                    <span>
                      {cutoutMode === 'color' ? '执行吸色抠图' : '一键移除背景'}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* INNER STROKE DRAWER */}
          {activeTool === 'innerStroke' && (
            <div className="space-y-4">
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                内描边
              </h2>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                  {targetImageLayer
                    ? `目标：${targetImageLayer.name}`
                    : '未找到可用图片图层'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  沿不透明区域边缘向内绘制描边，透明区域保持不变
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    描边宽度
                  </span>
                  <span className="font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                    {strokeWidth}px
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={strokeWidth}
                  onChange={(e) =>
                    setStrokeWidth(Number(e.target.value) || 1)
                  }
                  className="w-full accent-[#2563EB]"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    描边颜色
                  </span>
                  <span className="font-mono text-slate-700 dark:text-slate-200 uppercase tabular-nums">
                    {strokeColor}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {COLOR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      title={c}
                      onClick={() => setStrokeColor(c)}
                      className={`w-6 h-6 rounded-md border transition-transform ${
                        strokeColor.toLowerCase() === c.toLowerCase()
                          ? 'border-[#2563EB] ring-2 ring-blue-200 dark:ring-blue-900 scale-110'
                          : 'border-slate-200 dark:border-slate-600 hover:scale-105'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <label className="relative flex items-center justify-center w-6 h-6 rounded-md border border-slate-200 dark:border-slate-600 overflow-hidden cursor-pointer">
                    <input
                      type="color"
                      value={strokeColor}
                      onChange={(e) => setStrokeColor(e.target.value)}
                      className="absolute inset-0 w-full h-full cursor-pointer opacity-0"
                    />
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      +
                    </span>
                  </label>
                </div>
              </div>

              {strokeError && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {strokeError}
                </p>
              )}

              <button
                type="button"
                disabled={!targetImageLayer || isStroking}
                onClick={handleRunStroke}
                className="w-full py-2.5 px-4 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap"
              >
                {isStroking ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>正在处理内描边...</span>
                  </>
                ) : (
                  <>
                    <PenTool className="w-3.5 h-3.5" />
                    <span>执行内描边</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
