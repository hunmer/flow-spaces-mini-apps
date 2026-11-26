import React, { useEffect, useRef, useState } from 'react';
import {
  Brush,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns2,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  GripVertical,
  Layers,
  Paintbrush,
  Pause,
  Pipette,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Spline,
  Square,
  Undo2,
} from 'lucide-react';
import {
  DEFAULT_EDIT_PARAMS,
  FrameEditParams,
  FrameItem,
  GlobalLayerConfig,
} from '../types/FrameStudio';
import { loadImageFromUrl, renderEditedFrameCanvas } from '../utils/mediaEngine';

type EditorTab = 'color' | 'transform' | 'chroma' | 'brush' | 'curve' | 'layer';

interface FrameEditorProps {
  frames: FrameItem[];
  activeIndex: number;
  /** Optional: position of each frame in the full workspace frame list (for labels) */
  globalIndices?: number[];
  onActiveIndexChange: (index: number) => void;
  globalLayer: GlobalLayerConfig;
  onGlobalLayerChange: (layer: GlobalLayerConfig) => void;
  onApplyCurrent: (
    index: number,
    params: FrameEditParams,
    brushMask: HTMLCanvasElement | null
  ) => Promise<void>;
  onApplySelected: (
    params: FrameEditParams,
    brushMask: HTMLCanvasElement | null
  ) => Promise<void>;
  onRevertOriginal: (index: number) => void;
  onCloseEditor: () => void;
}

export function FrameEditor({
  frames,
  activeIndex,
  globalIndices,
  onActiveIndexChange,
  globalLayer,
  onGlobalLayerChange,
  onApplyCurrent,
  onApplySelected,
  onRevertOriginal,
  onCloseEditor,
}: FrameEditorProps) {
  const frame = frames[activeIndex];
  // Human-readable label for a frame in the editor list (global position when known)
  const frameLabel = (i: number) =>
    globalIndices && globalIndices[i] !== undefined
      ? `#${String(globalIndices[i] + 1).padStart(3, '0')}`
      : `#${String(i + 1).padStart(3, '0')}`;
  const [tab, setTab] = useState<EditorTab>('color');
  const [params, setParams] = useState<FrameEditParams>(
    frame?.editParams ? { ...frame.editParams } : { ...DEFAULT_EDIT_PARAMS }
  );
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [brushActive, setBrushActive] = useState(false);
  const [brushTool, setBrushTool] = useState<'brush' | 'rect' | 'ellipse'>('brush');
  const [shapePreview, setShapePreview] = useState<
    { x0: number; y0: number; x1: number; y1: number } | null
  >(null);
  const shapeStartRef = useRef<{ x: number; y: number } | null>(null);
  const [brushSize, setBrushSize] = useState(24);
  const [brushHardness, setBrushHardness] = useState(80);
  const [splitCompare, setSplitCompare] = useState(false);
  const [splitPos, setSplitPos] = useState(50);
  const [applying, setApplying] = useState(false);
  const [maskVersion, setMaskVersion] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [showNeighborFrames, setShowNeighborFrames] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const brushMaskRef = useRef<HTMLCanvasElement | null>(null);
  const isPaintingRef = useRef(false);
  const renderedRef = useRef<HTMLCanvasElement | null>(null);
  const refImgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevTintRef = useRef<HTMLCanvasElement | null>(null);
  const nextTintRef = useRef<HTMLCanvasElement | null>(null);
  const activeIndexRef = useRef(activeIndex);

  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);

  const selectedCount = frames.filter((f) => f.selected).length;

  useEffect(() => {
    if (!frame) return;
    setParams(
      frame.editParams
        ? {
            ...frame.editParams,
            curvePoints: frame.editParams.curvePoints.map((p) => ({ ...p })),
          }
        : {
            ...DEFAULT_EDIT_PARAMS,
            curvePoints: DEFAULT_EDIT_PARAMS.curvePoints.map((p) => ({ ...p })),
          }
    );
    // Reset brush mask when switching frames, then restore the persisted one (if any)
    const mask = document.createElement('canvas');
    mask.width = frame.width;
    mask.height = frame.height;
    brushMaskRef.current = mask;
    setMaskVersion((v) => v + 1);
    if (frame.editBrushMaskUrl) {
      let cancelled = false;
      void loadImageFromUrl(frame.editBrushMaskUrl)
        .then((img) => {
          if (cancelled || brushMaskRef.current !== mask) return;
          mask.getContext('2d')!.drawImage(img, 0, 0, mask.width, mask.height);
          setMaskVersion((v) => v + 1);
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }
  }, [frame?.uid]);

  // Build a solid-color tinted silhouette of a frame (keeps alpha, replaces RGB)
  const makeTintCanvas = async (url: string, color: string, w: number, h: number) => {
    const img = await loadImageFromUrl(url);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const cx = c.getContext('2d')!;
    cx.drawImage(img, 0, 0, w, h);
    cx.globalCompositeOperation = 'source-atop';
    cx.fillStyle = color;
    cx.fillRect(0, 0, w, h);
    return c;
  };

  // Cheap composition step: only re-draws cached offscreen canvases (no async work),
  // so dragging the split line is instant.
  const composePreview = () => {
    const canvas = previewCanvasRef.current;
    const rendered = renderedRef.current;
    if (!canvas || !rendered) return;
    if (canvas.width !== rendered.width || canvas.height !== rendered.height) {
      canvas.width = rendered.width;
      canvas.height = rendered.height;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const refCanvas = refImgCanvasRef.current;
    if (splitCompare && refCanvas) {
      const splitX = Math.round((canvas.width * splitPos) / 100);

      // Left side: reference
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitX, canvas.height);
      ctx.clip();
      ctx.drawImage(refCanvas, 0, 0);
      ctx.restore();

      // Right side: edited
      ctx.save();
      ctx.beginPath();
      ctx.rect(splitX, 0, canvas.width - splitX, canvas.height);
      ctx.clip();
      ctx.drawImage(rendered, 0, 0);
      ctx.restore();

      // Divider line
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(splitX, 0);
      ctx.lineTo(splitX, canvas.height);
      ctx.stroke();
    } else {
      ctx.drawImage(rendered, 0, 0);
    }

    // Neighbor-frame overlays (previous = red, next = blue)
    if (showNeighborFrames) {
      const prev = prevTintRef.current;
      const next = nextTintRef.current;
      if (prev) {
        ctx.globalAlpha = 0.35;
        ctx.drawImage(prev, 0, 0, canvas.width, canvas.height);
      }
      if (next) {
        ctx.globalAlpha = 0.35;
        ctx.drawImage(next, 0, 0, canvas.width, canvas.height);
      }
      ctx.globalAlpha = 1;
    }
  };

  // Render live preview into offscreen caches (expensive, async)
  useEffect(() => {
    if (!frame) return;
    let cancelled = false;

    const render = async () => {
      try {
        const rendered = await renderEditedFrameCanvas(
          frame.originalUrl,
          params,
          globalLayer,
          brushMaskRef.current
        );
        if (cancelled) return;
        renderedRef.current = rendered;

        if (splitCompare) {
          // Always compare against the untouched original of the active frame
          const refImg = await loadImageFromUrl(frame.originalUrl);
          if (cancelled) return;
          const refCanvas = document.createElement('canvas');
          refCanvas.width = rendered.width;
          refCanvas.height = rendered.height;
          const rctx = refCanvas.getContext('2d')!;
          rctx.drawImage(refImg, 0, 0, rendered.width, rendered.height);
          refImgCanvasRef.current = refCanvas;
        } else {
          refImgCanvasRef.current = null;
        }

        // Neighbor-frame onion skins: previous = red tint, next = blue tint
        if (showNeighborFrames) {
          const prevFrame = activeIndex > 0 ? frames[activeIndex - 1] : null;
          const nextFrame = activeIndex < frames.length - 1 ? frames[activeIndex + 1] : null;
          prevTintRef.current = prevFrame
            ? await makeTintCanvas(
                prevFrame.editedUrl ?? prevFrame.originalUrl,
                '#DC2626',
                rendered.width,
                rendered.height
              )
            : null;
          if (cancelled) return;
          nextTintRef.current = nextFrame
            ? await makeTintCanvas(
                nextFrame.editedUrl ?? nextFrame.originalUrl,
                '#2563EB',
                rendered.width,
                rendered.height
              )
            : null;
          if (cancelled) return;
        } else {
          prevTintRef.current = null;
          nextTintRef.current = null;
        }

        composePreview();
      } catch {
        // Ignore transient decode errors during rapid slider scrubbing
      }
    };

    void render();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, params, globalLayer, splitCompare, maskVersion, frames, showNeighborFrames]);

  // Split-line position changes only trigger the cheap composition path
  useEffect(() => {
    composePreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splitPos]);

  // Playback: cycle through frames while playing
  useEffect(() => {
    if (!playing) return;
    if (frames.length <= 1) {
      setPlaying(false);
      return;
    }
    const id = window.setInterval(() => {
      onActiveIndexChange((activeIndexRef.current + 1) % frames.length);
    }, 150);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, frames.length]);

  // Wheel zoom on the preview stage (non-passive listener so we can preventDefault)
  useEffect(() => {
    const container = previewContainerRef.current;
    if (!container) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => {
        const next = z * (e.deltaY < 0 ? 1.12 : 1 / 1.12);
        return Math.max(0.2, Math.min(5, Math.round(next * 1000) / 1000));
      });
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, []);

  if (!frame) return null;

  const paintBrushAtEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = previewCanvasRef.current;
    const mask = brushMaskRef.current;
    if (!canvas || !mask) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * mask.width;
    const y = ((e.clientY - rect.top) / rect.height) * mask.height;

    const ctx = mask.getContext('2d')!;
    const r = brushSize / 2;
    const inner = r * (brushHardness / 100);
    const grad = ctx.createRadialGradient(x, y, Math.max(0.1, inner), x, y, Math.max(1, r));
    grad.addColorStop(0, 'rgba(255, 0, 0, 1)');
    grad.addColorStop(1, 'rgba(255, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    setMaskVersion((v) => v + 1);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;

    if (eyedropperActive) {
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor(((e.clientX - rect.left) / rect.width) * canvas.width);
      const y = Math.floor(((e.clientY - rect.top) / rect.height) * canvas.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        const px = ctx.getImageData(
          Math.max(0, Math.min(canvas.width - 1, x)),
          Math.max(0, Math.min(canvas.height - 1, y)),
          1,
          1
        ).data;
        const hex = `#${[px[0], px[1], px[2]]
          .map((c) => c.toString(16).padStart(2, '0'))
          .join('')}`;
        setParams((p) => ({ ...p, chromaEnabled: true, chromaColor: hex }));
      }
      setEyedropperActive(false);
      return;
    }

    if (brushActive) {
      if (brushTool === 'brush') {
        isPaintingRef.current = true;
        paintBrushAtEvent(e);
        return;
      }
      // Shape tools: record the drag start (in mask coordinates) and preview while dragging
      const mask = brushMaskRef.current;
      if (!mask) return;
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * mask.width;
      const y = ((e.clientY - rect.top) / rect.height) * mask.height;
      shapeStartRef.current = { x, y };
      isPaintingRef.current = true;
      setShapePreview({ x0: 0, y0: 0, x1: 0, y1: 0 });
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (brushActive && isPaintingRef.current) {
      if (brushTool === 'brush') {
        paintBrushAtEvent(e);
        return;
      }
      const canvas = previewCanvasRef.current;
      const start = shapeStartRef.current;
      if (!canvas || !start) return;
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      setShapePreview({
        x0: (start.x / canvas.width) * 100,
        y0: (start.y / canvas.height) * 100,
        x1: Math.max(0, Math.min(100, x)),
        y1: Math.max(0, Math.min(100, y)),
      });
    }
  };

  const handleCanvasPointerUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    const start = shapeStartRef.current;
    const mask = brushMaskRef.current;
    if (
      brushActive &&
      brushTool !== 'brush' &&
      isPaintingRef.current &&
      start &&
      mask &&
      e
    ) {
      const canvas = previewCanvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * mask.width;
        const y = ((e.clientY - rect.top) / rect.height) * mask.height;
        const x0 = Math.max(0, Math.min(mask.width, start.x));
        const y0 = Math.max(0, Math.min(mask.height, start.y));
        const x1 = Math.max(0, Math.min(mask.width, x));
        const y1 = Math.max(0, Math.min(mask.height, y));
        const w = Math.abs(x1 - x0);
        const h = Math.abs(y1 - y0);
        const ctx = mask.getContext('2d')!;
        if (w < 2 || h < 2) {
          // Degenerate drag: fall back to a soft dot at the start point
          const r = brushSize / 2;
          const inner = r * (brushHardness / 100);
          const grad = ctx.createRadialGradient(
            x0,
            y0,
            Math.max(0.1, inner),
            x0,
            y0,
            Math.max(1, r)
          );
          grad.addColorStop(0, 'rgba(255, 0, 0, 1)');
          grad.addColorStop(1, 'rgba(255, 0, 0, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(x0, y0, r, 0, Math.PI * 2);
          ctx.fill();
        } else if (brushTool === 'rect') {
          ctx.fillStyle = 'rgba(255, 0, 0, 1)';
          ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), w, h);
        } else {
          ctx.fillStyle = 'rgba(255, 0, 0, 1)';
          ctx.beginPath();
          ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        setMaskVersion((v) => v + 1);
      }
    }
    shapeStartRef.current = null;
    setShapePreview(null);
    isPaintingRef.current = false;
  };

  const clearBrushMask = () => {
    const mask = brushMaskRef.current;
    if (!mask) return;
    mask.getContext('2d')?.clearRect(0, 0, mask.width, mask.height);
    setMaskVersion((v) => v + 1);
  };

  const updateCurveMid = (yNorm: number) => {
    setParams((p) => ({
      ...p,
      curvePoints: [
        p.curvePoints[0] ?? { x: 0, y: 0 },
        { x: 0.5, y: Math.max(0, Math.min(1, yNorm)) },
        p.curvePoints[2] ?? { x: 1, y: 1 },
      ],
    }));
  };

  const handleApplyOne = async () => {
    setApplying(true);
    try {
      await onApplyCurrent(activeIndex, params, brushMaskRef.current);
    } finally {
      setApplying(false);
    }
  };

  const handleApplyBatch = async () => {
    setApplying(true);
    try {
      await onApplySelected(params, brushMaskRef.current);
    } finally {
      setApplying(false);
    }
  };

  const tabs: Array<{ id: EditorTab; label: string; icon: React.ReactNode }> = [
    { id: 'color', label: '调色', icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
    { id: 'transform', label: '变换', icon: <RotateCw className="w-3.5 h-3.5" /> },
    { id: 'chroma', label: '抠图', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'brush', label: '画笔', icon: <Brush className="w-3.5 h-3.5" /> },
    { id: 'curve', label: '曲线', icon: <Spline className="w-3.5 h-3.5" /> },
    { id: 'layer', label: '图层', icon: <Layers className="w-3.5 h-3.5" /> },
  ];

  const midCurveY = params.curvePoints[1]?.y ?? 0.5;
  // Aspect ratio of the current frame; used to fit (tile) the preview inside the 4/3 stage
  const frameAspect = frame && frame.height > 0 ? frame.width / frame.height : 4 / 3;

  return (
    <div className="space-y-4" data-testid="frame-editor-panel">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Stage Canvas */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="上一帧"
                disabled={activeIndex <= 0}
                onClick={() => onActiveIndexChange(Math.max(0, activeIndex - 1))}
                className="p-1.5 rounded-lg border border-[#D9E6FA] bg-white text-[#1E3A8A] hover:bg-[#EFF6FF] disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono text-xs font-semibold text-[#0F2140] px-2 tabular-nums">
                {frameLabel(activeIndex)} · {activeIndex + 1}/{frames.length}
              </span>
              <button
                type="button"
                aria-label="下一帧"
                disabled={activeIndex >= frames.length - 1}
                onClick={() => onActiveIndexChange(Math.min(frames.length - 1, activeIndex + 1))}
                className="p-1.5 rounded-lg border border-[#D9E6FA] bg-white text-[#1E3A8A] hover:bg-[#EFF6FF] disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label={playing ? '暂停播放' : '播放'}
                aria-pressed={playing}
                disabled={frames.length <= 1}
                onClick={() => setPlaying((p) => !p)}
                className={`p-1.5 rounded-lg border transition-colors disabled:opacity-40 ${
                  playing
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'border-[#D9E6FA] bg-white text-[#1E3A8A] hover:bg-[#EFF6FF]'
                }`}
              >
                {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={splitCompare}
                onClick={() => setSplitCompare((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  splitCompare
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'bg-white text-[#1E3A8A] border-[#D9E6FA] hover:bg-[#EFF6FF]'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                分屏对比
              </button>

              <button
                type="button"
                onClick={() => setZoom(1)}
                title="滚轮缩放预览，点击平铺适配整个区域"
                className="font-mono text-xs text-[#4A658C] px-1.5 py-1 rounded-md hover:bg-[#EFF6FF] tabular-nums"
              >
                {Math.round(zoom * 100)}%
              </button>
            </div>
          </div>

          <div
            ref={previewContainerRef}
            className="relative rounded-xl border border-[#D9E6FA] checkerboard-bg aspect-[4/3] flex overflow-auto p-3"
          >
            <div
              className="relative m-auto"
              style={{
                width: `calc(min(100%, ${(72 * frameAspect).toFixed(2)}%) * ${zoom})`,
              }}
            >
              <canvas
                ref={previewCanvasRef}
                data-testid="editor-preview-canvas"
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerLeave={handleCanvasPointerUp}
                className={`block w-full h-auto shadow-sm rounded-md ${
                  eyedropperActive || brushActive ? 'cursor-crosshair' : 'cursor-default'
                }`}
              />
              {shapePreview && brushTool === 'rect' && (
                <div
                  aria-hidden
                  className="absolute pointer-events-none border-2 border-dashed border-[#DC2626]"
                  style={{
                    left: `${Math.min(shapePreview.x0, shapePreview.x1)}%`,
                    top: `${Math.min(shapePreview.y0, shapePreview.y1)}%`,
                    width: `${Math.abs(shapePreview.x1 - shapePreview.x0)}%`,
                    height: `${Math.abs(shapePreview.y1 - shapePreview.y0)}%`,
                  }}
                />
              )}
              {shapePreview && brushTool === 'ellipse' && (
                <div
                  aria-hidden
                  className="absolute pointer-events-none border-2 border-dashed border-[#DC2626] rounded-full"
                  style={{
                    left: `${Math.min(shapePreview.x0, shapePreview.x1)}%`,
                    top: `${Math.min(shapePreview.y0, shapePreview.y1)}%`,
                    width: `${Math.abs(shapePreview.x1 - shapePreview.x0)}%`,
                    height: `${Math.abs(shapePreview.y1 - shapePreview.y0)}%`,
                  }}
                />
              )}
              {splitCompare && (
                <div
                  role="separator"
                  aria-label="分屏分割线"
                  aria-orientation="vertical"
                  aria-valuenow={splitPos}
                  tabIndex={0}
                  className="absolute top-0 bottom-0 z-10 w-5 -translate-x-1/2 flex items-center justify-center cursor-ew-resize touch-none"
                  style={{ left: `${splitPos}%` }}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    const parent = e.currentTarget.parentElement;
                    if (!parent) return;
                    const rect = parent.getBoundingClientRect();
                    if (rect.width <= 0) return;
                    const pct = ((e.clientX - rect.left) / rect.width) * 100;
                    setSplitPos(Math.max(0, Math.min(100, Math.round(pct))));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      setSplitPos((p) => Math.max(0, p - 2));
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      setSplitPos((p) => Math.min(100, p + 2));
                    }
                  }}
                >
                  <div className="absolute top-0 bottom-0 left-1/2 w-0.5 -translate-x-1/2 bg-[#2563EB]/80" />
                  <div className="relative w-4 h-4 rounded-full bg-[#2563EB] text-white flex items-center justify-center shadow ring-2 ring-white">
                    <GripVertical className="w-3 h-3" />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Controls Panel */}
        <div className="lg:col-span-5 space-y-4">
          {/* Tabs */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFF6FF] overflow-x-auto">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (item.id !== 'brush') setBrushActive(false);
                  if (item.id !== 'chroma') setEyedropperActive(false);
                }}
                className={`flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? 'bg-white text-[#1D4ED8] shadow-xs'
                    : 'text-[#4A658C] hover:text-[#0F2140]'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>

          {/* Tab Body */}
          <div className="space-y-3.5 min-h-[290px]">
            {tab === 'color' && (
              <div className="space-y-3">
                <SliderRow
                  label="亮度"
                  min={-100}
                  max={100}
                  value={params.brightness}
                  onChange={(v) => setParams((p) => ({ ...p, brightness: v }))}
                />
                <SliderRow
                  label="对比度"
                  min={-100}
                  max={100}
                  value={params.contrast}
                  onChange={(v) => setParams((p) => ({ ...p, contrast: v }))}
                />
                <SliderRow
                  label="饱和度"
                  min={-100}
                  max={100}
                  value={params.saturation}
                  onChange={(v) => setParams((p) => ({ ...p, saturation: v }))}
                />
                <SliderRow
                  label="色相"
                  min={-180}
                  max={180}
                  value={params.hue}
                  onChange={(v) => setParams((p) => ({ ...p, hue: v }))}
                />
                <SliderRow
                  label="明度"
                  min={-100}
                  max={100}
                  value={params.lightness}
                  onChange={(v) => setParams((p) => ({ ...p, lightness: v }))}
                />
                <div className="pt-2 border-t border-[#EDF3FC] grid grid-cols-2 gap-3">
                  <SliderRow
                    label="黑场"
                    min={0}
                    max={250}
                    value={params.levelsBlack}
                    onChange={(v) =>
                      setParams((p) => ({
                        ...p,
                        levelsBlack: Math.min(v, p.levelsWhite - 1),
                      }))
                    }
                  />
                  <SliderRow
                    label="白场"
                    min={5}
                    max={255}
                    value={params.levelsWhite}
                    onChange={(v) =>
                      setParams((p) => ({
                        ...p,
                        levelsWhite: Math.max(v, p.levelsBlack + 1),
                      }))
                    }
                  />
                  <SliderRow
                    label="Gamma"
                    min={20}
                    max={300}
                    value={Math.round(params.levelsGamma * 100)}
                    displayValue={params.levelsGamma.toFixed(2)}
                    onChange={(v) => setParams((p) => ({ ...p, levelsGamma: v / 100 }))}
                  />
                  <SliderRow
                    label="锐化"
                    min={0}
                    max={100}
                    value={params.sharpenAmount}
                    onChange={(v) => setParams((p) => ({ ...p, sharpenAmount: v }))}
                  />
                </div>
              </div>
            )}

            {tab === 'transform' && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setParams((p) => ({ ...p, rotation: (p.rotation + 90) % 360 }))
                    }
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#D9E6FA] bg-[#FAFCFF] text-[#0F2140] hover:bg-[#EFF6FF]"
                  >
                    <RotateCw className="w-3.5 h-3.5 text-[#2563EB]" />
                    旋转 90° ({params.rotation}°)
                  </button>
                  <button
                    type="button"
                    aria-pressed={params.flipH}
                    onClick={() => setParams((p) => ({ ...p, flipH: !p.flipH }))}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                      params.flipH
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-[#FAFCFF] text-[#0F2140] border-[#D9E6FA] hover:bg-[#EFF6FF]'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    水平镜像
                  </button>
                  <button
                    type="button"
                    aria-pressed={params.flipV}
                    onClick={() => setParams((p) => ({ ...p, flipV: !p.flipV }))}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                      params.flipV
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-[#FAFCFF] text-[#0F2140] border-[#D9E6FA] hover:bg-[#EFF6FF]'
                    }`}
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" />
                    垂直镜像
                  </button>
                </div>

                <SliderRow
                  label="偏移 X"
                  min={-200}
                  max={200}
                  value={params.offsetX}
                  onChange={(v) => setParams((p) => ({ ...p, offsetX: v }))}
                />
                <SliderRow
                  label="偏移 Y"
                  min={-200}
                  max={200}
                  value={params.offsetY}
                  onChange={(v) => setParams((p) => ({ ...p, offsetY: v }))}
                />
                <SliderRow
                  label="缩放 X"
                  min={20}
                  max={200}
                  value={Math.round(params.scaleX * 100)}
                  displayValue={`${Math.round(params.scaleX * 100)}%`}
                  onChange={(v) => setParams((p) => ({ ...p, scaleX: v / 100 }))}
                />
                <SliderRow
                  label="缩放 Y"
                  min={20}
                  max={200}
                  value={Math.round(params.scaleY * 100)}
                  displayValue={`${Math.round(params.scaleY * 100)}%`}
                  onChange={(v) => setParams((p) => ({ ...p, scaleY: v / 100 }))}
                />

                <div className="flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F2140] cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label="展示前后帧"
                      checked={showNeighborFrames}
                      onChange={(e) => setShowNeighborFrames(e.target.checked)}
                      className="rounded border-[#93C5FD] accent-[#2563EB]"
                    />
                    展示前后帧
                  </label>
                  <span className="flex items-center gap-3 text-[10px] text-[#738EB5]">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-sm bg-[#DC2626]" />
                      前一帧
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-sm bg-[#2563EB]" />
                      后一帧
                    </span>
                  </span>
                </div>
              </div>
            )}

            {tab === 'chroma' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F2140] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={params.chromaEnabled}
                      onChange={(e) =>
                        setParams((p) => ({ ...p, chromaEnabled: e.target.checked }))
                      }
                      className="rounded border-[#93C5FD] accent-[#2563EB]"
                    />
                    启用色键抠图
                  </label>

                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      aria-label="抠图颜色"
                      value={params.chromaColor}
                      onChange={(e) =>
                        setParams((p) => ({
                          ...p,
                          chromaEnabled: true,
                          chromaColor: e.target.value,
                        }))
                      }
                      className="w-7 h-7 rounded border border-[#D9E6FA] cursor-pointer bg-white"
                    />
                    <button
                      type="button"
                      aria-pressed={eyedropperActive}
                      onClick={() => {
                        setBrushActive(false);
                        setEyedropperActive((v) => !v);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                        eyedropperActive
                          ? 'bg-[#2563EB] text-white border-[#2563EB]'
                          : 'bg-[#FAFCFF] text-[#1E3A8A] border-[#D9E6FA] hover:bg-[#EFF6FF]'
                      }`}
                    >
                      <Pipette className="w-3.5 h-3.5" />
                      取色
                    </button>
                  </div>
                </div>

                <SliderRow
                  label="容差"
                  min={0}
                  max={100}
                  value={params.chromaTolerance}
                  onChange={(v) => setParams((p) => ({ ...p, chromaTolerance: v }))}
                />
                <SliderRow
                  label="去溢色"
                  min={0}
                  max={100}
                  value={params.chromaSpill}
                  onChange={(v) => setParams((p) => ({ ...p, chromaSpill: v }))}
                />
                <SliderRow
                  label="边缘羽化"
                  min={0}
                  max={10}
                  value={params.chromaFeather}
                  onChange={(v) => setParams((p) => ({ ...p, chromaFeather: v }))}
                />
                <div className="grid grid-cols-2 gap-3">
                  <SliderRow
                    label="Alpha 低"
                    min={0}
                    max={250}
                    value={params.chromaAlphaLow}
                    onChange={(v) => setParams((p) => ({ ...p, chromaAlphaLow: v }))}
                  />
                  <SliderRow
                    label="Alpha 高"
                    min={5}
                    max={255}
                    value={params.chromaAlphaHigh}
                    onChange={(v) => setParams((p) => ({ ...p, chromaAlphaHigh: v }))}
                  />
                </div>
              </div>
            )}

            {tab === 'brush' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={brushActive}
                    onClick={() => {
                      setEyedropperActive(false);
                      setBrushActive((v) => !v);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                      brushActive
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'bg-[#FAFCFF] text-[#1E3A8A] border-[#D9E6FA] hover:bg-[#EFF6FF]'
                    }`}
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    Alpha 擦除画笔
                  </button>
                  <button
                    type="button"
                    onClick={clearBrushMask}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#D9E6FA] bg-white text-[#4A658C] hover:bg-[#F5F9FF]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    清除笔迹
                  </button>
                </div>

                {brushActive && (
                  <div className="flex items-center gap-2">
                    {(
                      [
                        { id: 'brush', label: '画笔', Icon: Paintbrush },
                        { id: 'rect', label: '矩形', Icon: Square },
                        { id: 'ellipse', label: '圆形', Icon: Circle },
                      ] as const
                    ).map(({ id, label, Icon }) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={brushTool === id}
                        onClick={() => setBrushTool(id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                          brushTool === id
                            ? 'bg-[#2563EB] text-white border-[#2563EB]'
                            : 'bg-[#FAFCFF] text-[#1E3A8A] border-[#D9E6FA] hover:bg-[#EFF6FF]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {brushTool === 'brush' && (
                  <>
                    <SliderRow
                      label="笔刷大小"
                      min={4}
                      max={96}
                      value={brushSize}
                      displayValue={`${brushSize}px`}
                      onChange={setBrushSize}
                    />
                    <SliderRow
                      label="笔刷硬度"
                      min={10}
                      max={100}
                      value={brushHardness}
                      displayValue={`${brushHardness}%`}
                      onChange={setBrushHardness}
                    />
                  </>
                )}
              </div>
            )}

            {tab === 'curve' && (
              <div className="space-y-3">
                <div className="rounded-lg border border-[#D9E6FA] bg-[#FAFCFF] p-3">
                  <svg viewBox="0 0 200 140" className="w-full h-36 overflow-visible">
                    {[35, 70, 105].map((y) => (
                      <line
                        key={y}
                        x1="0"
                        y1={y}
                        x2="200"
                        y2={y}
                        stroke="#E2ECFA"
                        strokeWidth="1"
                      />
                    ))}
                    {[50, 100, 150].map((x) => (
                      <line
                        key={x}
                        x1={x}
                        y1="0"
                        x2={x}
                        y2="140"
                        stroke="#E2ECFA"
                        strokeWidth="1"
                      />
                    ))}
                    <line
                      x1="0"
                      y1="140"
                      x2="200"
                      y2="0"
                      stroke="#BFDBFE"
                      strokeDasharray="4 4"
                      strokeWidth="1"
                    />
                    <path
                      d={`M 0 140 Q 100 ${140 - midCurveY * 140} 200 0`}
                      fill="none"
                      stroke="#2563EB"
                      strokeWidth="2.5"
                    />
                    <circle
                      cx={100}
                      cy={140 - midCurveY * 140}
                      r={5}
                      fill="#FFFFFF"
                      stroke="#2563EB"
                      strokeWidth="2.5"
                    />
                  </svg>
                </div>

                <SliderRow
                  label="中间调"
                  min={0}
                  max={100}
                  value={Math.round(midCurveY * 100)}
                  displayValue={`${Math.round(midCurveY * 100)}%`}
                  onChange={(v) => updateCurveMid(v / 100)}
                />
              </div>
            )}

            {tab === 'layer' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F2140] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={globalLayer.backgroundEnabled}
                      onChange={(e) =>
                        onGlobalLayerChange({
                          ...globalLayer,
                          backgroundEnabled: e.target.checked,
                        })
                      }
                      className="rounded border-[#93C5FD] accent-[#2563EB]"
                    />
                    全局背景图层
                  </label>
                  <input
                    type="color"
                    aria-label="全局背景颜色"
                    value={globalLayer.backgroundColor}
                    onChange={(e) =>
                      onGlobalLayerChange({
                        ...globalLayer,
                        backgroundEnabled: true,
                        backgroundColor: e.target.value,
                      })
                    }
                    className="w-7 h-7 rounded border border-[#D9E6FA] cursor-pointer bg-white"
                  />
                </div>

                <div className="pt-3 border-t border-[#EDF3FC] space-y-2.5">
                  <span className="text-xs font-medium text-[#0F2140]">画布分辨率</span>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-[#D9E6FA] bg-[#FAFCFF]">
                      <span className="text-xs text-[#4A658C]">宽</span>
                      <input
                        type="number"
                        min={16}
                        max={4096}
                        placeholder={String(frame.width)}
                        value={globalLayer.canvasWidth ?? ''}
                        onChange={(e) =>
                          onGlobalLayerChange({
                            ...globalLayer,
                            canvasWidth: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="w-20 text-right font-mono text-xs text-[#0F2140] bg-transparent focus:outline-none tabular-nums"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-[#D9E6FA] bg-[#FAFCFF]">
                      <span className="text-xs text-[#4A658C]">高</span>
                      <input
                        type="number"
                        min={16}
                        max={4096}
                        placeholder={String(frame.height)}
                        value={globalLayer.canvasHeight ?? ''}
                        onChange={(e) =>
                          onGlobalLayerChange({
                            ...globalLayer,
                            canvasHeight: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="w-20 text-right font-mono text-xs text-[#0F2140] bg-transparent focus:outline-none tabular-nums"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Action Footer */}
          <div className="pt-3 border-t border-[#EDF3FC] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setParams({
                    ...DEFAULT_EDIT_PARAMS,
                    curvePoints: DEFAULT_EDIT_PARAMS.curvePoints.map((p) => ({ ...p })),
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#4A658C] bg-[#F4F8FF] border border-[#D9E6FA] rounded-lg hover:bg-[#E8F1FF]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重置
              </button>
              {frame.editedBlob && (
                <button
                  type="button"
                  onClick={() => onRevertOriginal(activeIndex)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] bg-white border border-[#D9E6FA] rounded-lg hover:bg-[#F5F9FF]"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  还原原图
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={applying}
                onClick={() => void handleApplyOne()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                应用当前帧
              </button>
              {selectedCount > 0 && (
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => void handleApplyBatch()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg hover:bg-[#DBEAFE] transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  应用选中 ({selectedCount})
                </button>
              )}
              <button
                type="button"
                onClick={onCloseEditor}
                className="px-3 py-1.5 text-xs font-medium text-[#4A658C] hover:text-[#0F2140]"
              >
                返回网格
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface SliderRowProps {
  label: string;
  min: number;
  max: number;
  value: number;
  displayValue?: string;
  onChange: (value: number) => void;
}

function SliderRow({ label, min, max, value, displayValue, onChange }: SliderRowProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[#4A658C]">{label}</span>
        <span className="font-mono text-[#0F2140] tabular-nums">{displayValue ?? value}</span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="fp-slider w-full"
      />
    </div>
  );
}
