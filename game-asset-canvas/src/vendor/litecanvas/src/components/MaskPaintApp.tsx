/**
 * 蒙版绘制模式应用（`dist/index.html?mode=mask`）。
 *
 * 替代原 game-asset-canvas 内置 fabric.js 版 MaskPaintDialog 的画布部分：
 * - 不渲染编辑器的 TopBar / LeftToolbar / RightPanel（工具栏全部隐藏）
 * - 自带一条精简蒙版工具条：画笔（可调大小）/ 自由套索 / 矩形 / 橡皮 + 撤销/重做/清空
 * - 数据模型与原实现完全一致（brush/lasso/rect ops，图片像素坐标），
 *   宿主侧持久化的 paintData 快照可直接恢复
 * - 导出黑白 / alpha 蒙版 PNG，经 maskBridge postMessage 回传宿主
 * - 底图交互（缩放/切换多图/笔画挖洞预览）与原对话框行为对齐
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Lasso, Pencil, Redo2, Square, Trash2, Undo2 } from 'lucide-react';
import {
  MaskExportMode,
  MaskImageInput,
  MaskLoadPayload,
  MaskMode,
  MaskOp,
  postMaskChange,
  postMaskExported,
  useMaskBridge,
} from '../services/maskBridge';

type MaskTool = 'brush' | 'lasso' | 'rect' | 'erase';

const COLOR_PRESETS = ['#ffffff', '#000000', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff'];

const TOOLS: { id: MaskTool; label: string; icon: typeof Pencil }[] = [
  { id: 'brush', label: '画笔', icon: Pencil },
  { id: 'lasso', label: '套索', icon: Lasso },
  { id: 'rect', label: '矩形', icon: Square },
  { id: 'erase', label: '橡皮', icon: Eraser },
];

interface MaskEntry {
  /** 宿主侧图片 URL（持久化 key，原样透传） */
  url: string;
  fileName: string;
  img: HTMLImageElement | null;
  imgW: number;
  imgH: number;
  ops: MaskOp[];
  redo: MaskOp[];
}

interface DrawState {
  tool: MaskTool;
  /** brush/lasso 图片像素点序列 */
  points: number[][];
  /** rect 起点/终点（图片像素） */
  startImg: number[];
  endImg: number[];
}

// ============ 渲染工具函数（与原 MaskPaintDialog.renderMaskToCanvas 逻辑一致） ============

function loadImageEl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = dataUrl;
  });
}

/** 画一段笔触（图片像素坐标，round cap）。erase 用 destination-out 挖洞。 */
function drawBrushSegment(
  ctx: CanvasRenderingContext2D,
  from: number[],
  to: number[],
  color: string,
  size: number,
  erase: boolean
): void {
  ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  ctx.strokeStyle = color;
  ctx.lineWidth = size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(from[0], from[1]);
  ctx.lineTo(to[0], to[1]);
  ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
}

/** 透明底蒙版层：includeSource 时先铺底图（binary-mask 模式），再按 op 顺序绘制。 */
function renderMaskLayer(entry: MaskEntry, includeSource: boolean): HTMLCanvasElement {
  const w = Math.max(1, entry.imgW);
  const h = Math.max(1, entry.imgH);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  if (includeSource && entry.img) ctx.drawImage(entry.img, 0, 0, w, h);
  for (const op of entry.ops) drawOp(ctx, op);
  return canvas;
}

function drawOp(ctx: CanvasRenderingContext2D, op: MaskOp): void {
  const opColor = op.color || '#ffffff';
  if (op.type === 'brush') {
    const pts = op.points;
    if (!pts || pts.length < 2) return;
    const size = op.size || 24;
    ctx.globalCompositeOperation = op.erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = opColor;
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  } else if (op.type === 'lasso') {
    const pts = op.points;
    if (!pts || pts.length < 3) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = opColor;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
  } else if (op.type === 'rect') {
    const r = op.rect;
    if (!r) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = opColor;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
}

/**
 * 导出蒙版 canvas（图片原始尺寸）：
 * - black-white（默认）：黑底 + 白色绘制所有 ops
 * - alpha-mask：RGB 全黑，涂出区 alpha=0（可编辑），未涂区 alpha=255（保留）
 * - includeSource（binary-mask）：输入图作为初始蒙版参与导出
 */
function exportMaskCanvas(
  entry: MaskEntry,
  options: { includeSource: boolean; alphaMask: boolean }
): HTMLCanvasElement {
  const w = Math.max(1, entry.imgW);
  const h = Math.max(1, entry.imgH);
  const layer = renderMaskLayer(entry, options.includeSource);

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d')!;
  octx.fillStyle = '#000000';
  octx.fillRect(0, 0, w, h);
  if (options.alphaMask) {
    // 黑不透明（保留区），蒙版覆盖处以 destination-out 挖出可编辑区（alpha=0）
    octx.globalCompositeOperation = 'destination-out';
    octx.drawImage(layer, 0, 0);
    octx.globalCompositeOperation = 'source-over';
  } else {
    octx.drawImage(layer, 0, 0);
  }
  return out;
}

// ============ 组件 ============

export function MaskPaintApp() {
  // ---- refs：编辑状态（频繁变化，避免 React 重渲染抖动） ----
  const entriesRef = useRef<MaskEntry[]>([]);
  const activeIndexRef = useRef(0);
  const modeRef = useRef<MaskMode>('default');
  const exportModeRef = useRef<MaskExportMode>('black-white');
  const toolRef = useRef<MaskTool>('brush');
  const brushSizeRef = useRef(24);
  const eraseSizeRef = useRef(36);
  const colorRef = useRef('#ffffff');
  // 背景图变换（画布坐标 ↔ 图片像素坐标）
  const bgRef = useRef({ left: 0, top: 0, scale: 1, imgW: 1, imgH: 1 });
  // 蒙版离屏缓存（透明底 + includeSource + 已提交 ops + 进行中笔迹）
  const maskCacheRef = useRef<HTMLCanvasElement | null>(null);
  const drawStateRef = useRef<DrawState | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const changeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- state：仅 UI 展示 ----
  const [entryCount, setEntryCount] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [tool, setTool] = useState<MaskTool>('brush');
  const [brushSize, setBrushSize] = useState(24);
  const [eraseSize, setEraseSize] = useState(36);
  const [color, setColor] = useState('#ffffff');
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [hasContent, setHasContent] = useState(false);
  const [binaryMaskMode, setBinaryMaskMode] = useState(false);

  const activeEntry = (): MaskEntry | null =>
    entriesRef.current[activeIndexRef.current] || null;

  // ---- 布局与绘制 ----
  const fitBg = useCallback(() => {
    const canvas = canvasRef.current;
    const entry = activeEntry();
    const bg = bgRef.current;
    if (!canvas || !entry) return;
    const cw = canvas.width;
    const ch = canvas.height;
    bg.imgW = Math.max(1, entry.imgW);
    bg.imgH = Math.max(1, entry.imgH);
    const s = Math.min(cw / bg.imgW, ch / bg.imgH);
    bg.scale = s > 0 ? s : 1;
    bg.left = (cw - bg.imgW * bg.scale) / 2;
    bg.top = (ch - bg.imgH * bg.scale) / 2;
  }, []);

  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const entry = activeEntry();
    if (!canvas || !ctx) return;
    const bg = bgRef.current;
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);
    // 背景：binary-mask 纯黑，否则深蓝灰（与原对话框一致）
    ctx.fillStyle = binaryMaskMode ? '#000000' : '#0f172a';
    ctx.fillRect(0, 0, cw, ch);
    if (!entry) return;
    const dw = bg.imgW * bg.scale;
    const dh = bg.imgH * bg.scale;
    // 底图（binary-mask 模式底图在蒙版层内）
    if (!binaryMaskMode && entry.img) {
      ctx.drawImage(entry.img, bg.left, bg.top, dw, dh);
    }
    // 蒙版层缓存
    if (maskCacheRef.current) {
      ctx.drawImage(maskCacheRef.current, bg.left, bg.top, dw, dh);
    }
    // 套索/矩形进行中预览（半透明白）
    const ds = drawStateRef.current;
    if (ds) {
      ctx.save();
      if (ds.tool === 'lasso' && ds.points.length > 1) {
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 2 / Math.max(bg.scale, 1e-6);
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.beginPath();
        ctx.moveTo(ds.points[0][0], ds.points[0][1]);
        for (let i = 1; i < ds.points.length; i++) ctx.lineTo(ds.points[i][0], ds.points[i][1]);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (ds.tool === 'rect') {
        const x = Math.min(ds.startImg[0], ds.endImg[0]);
        const y = Math.min(ds.startImg[1], ds.endImg[1]);
        const w = Math.abs(ds.endImg[0] - ds.startImg[0]);
        const h = Math.abs(ds.endImg[1] - ds.startImg[1]);
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1 / Math.max(bg.scale, 1e-6);
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
      }
      ctx.restore();
    }
  }, [binaryMaskMode]);

  /** 全量重建蒙版缓存（图片原始尺寸）。 */
  const rebuildMaskCache = useCallback(() => {
    const entry = activeEntry();
    if (!entry) {
      maskCacheRef.current = null;
      return;
    }
    maskCacheRef.current = renderMaskLayer(entry, binaryMaskMode);
  }, [binaryMaskMode]);

  const updateHistoryButtons = useCallback(() => {
    const entry = activeEntry();
    setCanUndo(!!entry && entry.ops.length > 0);
    setCanRedo(!!entry && entry.redo && entry.redo.length > 0);
    setHasContent(!!entry && (binaryMaskMode || entry.ops.length > 0));
  }, [binaryMaskMode]);

  // ---- 桥接回传（防抖持久化） ----
  const scheduleChange = useCallback(() => {
    if (changeTimerRef.current) clearTimeout(changeTimerRef.current);
    changeTimerRef.current = setTimeout(() => {
      const perImage: Record<string, { imgW: number; imgH: number; ops: MaskOp[] }> = {};
      let canExport = false;
      for (const entry of entriesRef.current) {
        perImage[entry.url] = { imgW: entry.imgW, imgH: entry.imgH, ops: entry.ops };
        if (entry.ops.length > 0 || binaryMaskMode) canExport = true;
      }
      postMaskChange({ perImage, canExport });
    }, 250);
  }, [binaryMaskMode]);

  // ---- 载入图片 ----
  const handleLoad = useCallback(async (payload: MaskLoadPayload) => {
    const images: MaskImageInput[] = Array.isArray(payload?.images) ? payload.images : [];
    modeRef.current = payload?.mode === 'binary-mask' ? 'binary-mask' : 'default';
    exportModeRef.current = payload?.exportMode === 'alpha-mask' ? 'alpha-mask' : 'black-white';
    setBinaryMaskMode(modeRef.current === 'binary-mask');
    if (modeRef.current === 'binary-mask') {
      colorRef.current = '#ffffff';
      setColor('#ffffff');
    }
    if (!images.length) return;

    const entries: MaskEntry[] = [];
    for (let i = 0; i < images.length; i++) {
      const item = images[i];
      if (!item?.dataUrl) continue;
      try {
        const img = await loadImageEl(item.dataUrl);
        entries.push({
          url: item.url || `image-${i + 1}`,
          fileName: item.fileName || `图片 ${i + 1}.png`,
          img,
          imgW: img.naturalWidth || 1,
          imgH: img.naturalHeight || 1,
          ops: Array.isArray(item.initialOps) ? item.initialOps.filter((op) => op && op.type) : [],
          redo: [],
        });
      } catch (err) {
        console.error('[MaskPaintApp] load image failed:', err);
      }
    }
    if (!entries.length) return;
    entriesRef.current = entries;
    activeIndexRef.current = 0;
    setEntryCount(entries.length);
    setActiveIndex(0);
    rebuildMaskCache();
    fitBg();
    drawFrame();
    updateHistoryButtons();
    scheduleChange();
  }, [rebuildMaskCache, fitBg, drawFrame, updateHistoryButtons, scheduleChange]);

  // ---- 导出请求 ----
  const handleExportRequest = useCallback(() => {
    try {
      const out: { dataUrl: string; fileName: string }[] = [];
      const entries = entriesRef.current;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const canvas = exportMaskCanvas(entry, {
          includeSource: modeRef.current === 'binary-mask',
          alphaMask: exportModeRef.current === 'alpha-mask',
        });
        out.push({
          dataUrl: canvas.toDataURL('image/png'),
          fileName: `mask-${i + 1}.png`,
        });
      }
      if (!out.length) {
        postMaskExported({ images: [], error: '没有可导出的蒙版' });
        return;
      }
      postMaskExported({ images: out });
    } catch (err) {
      postMaskExported({ images: [], error: String((err as Error)?.message || err) });
    }
  }, []);

  // 桥接 hook（handlers 经 ref 镜像，避免闭包过期）
  const bridgeHandlersRef = useRef({ onLoad: handleLoad, onExportRequest: handleExportRequest });
  bridgeHandlersRef.current = { onLoad: handleLoad, onExportRequest: handleExportRequest };
  useMaskBridge({
    onLoad: (payload) => { bridgeHandlersRef.current.onLoad(payload); },
    onExportRequest: () => { bridgeHandlersRef.current.onExportRequest(); },
  });

  // ---- 撤销/重做/清空 ----
  const undo = useCallback(() => {
    const entry = activeEntry();
    if (!entry || !entry.ops.length) return;
    const last = entry.ops.pop()!;
    entry.redo.push(last);
    rebuildMaskCache();
    drawFrame();
    updateHistoryButtons();
    scheduleChange();
  }, [rebuildMaskCache, drawFrame, updateHistoryButtons, scheduleChange]);

  const redo = useCallback(() => {
    const entry = activeEntry();
    if (!entry || !entry.redo || !entry.redo.length) return;
    const op = entry.redo.pop()!;
    entry.ops.push(op);
    rebuildMaskCache();
    drawFrame();
    updateHistoryButtons();
    scheduleChange();
  }, [rebuildMaskCache, drawFrame, updateHistoryButtons, scheduleChange]);

  const clearAll = useCallback(() => {
    const entry = activeEntry();
    if (!entry) return;
    entry.redo = entry.ops.slice();
    entry.ops = [];
    rebuildMaskCache();
    drawFrame();
    updateHistoryButtons();
    scheduleChange();
  }, [rebuildMaskCache, drawFrame, updateHistoryButtons, scheduleChange]);

  // ---- 切换激活图 ----
  const switchImage = useCallback((index: number) => {
    if (index < 0 || index >= entriesRef.current.length || index === activeIndexRef.current) return;
    activeIndexRef.current = index;
    setActiveIndex(index);
    rebuildMaskCache();
    fitBg();
    drawFrame();
    updateHistoryButtons();
  }, [rebuildMaskCache, fitBg, drawFrame, updateHistoryButtons]);

  // ---- 指针绘制交互 ----
  const canvasToImg = useCallback((cx: number, cy: number) => {
    const bg = bgRef.current;
    return { x: (cx - bg.left) / bg.scale, y: (cy - bg.top) / bg.scale };
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const entry = activeEntry();
    if (!entry) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const ip = canvasToImg(px, py);
    const t = toolRef.current;
    canvas.setPointerCapture(e.pointerId);
    drawStateRef.current = {
      tool: t,
      points: [[ip.x, ip.y]],
      startImg: [ip.x, ip.y],
      endImg: [ip.x, ip.y],
    };
    if (t === 'brush' || t === 'erase') {
      // 画一个落点（round cap 单点）
      const cache = maskCacheRef.current;
      const cctx = cache?.getContext('2d');
      if (cache && cctx) {
        drawBrushSegment(
          cctx, [ip.x, ip.y], [ip.x + 0.01, ip.y],
          t === 'erase' ? '#ffffff' : colorRef.current,
          t === 'erase' ? eraseSizeRef.current : brushSizeRef.current,
          t === 'erase'
        );
        drawFrame();
      }
    }
  }, [canvasToImg, drawFrame]);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const ds = drawStateRef.current;
    const canvas = canvasRef.current;
    if (!ds || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const ip = canvasToImg(px, py);
    if (ds.tool === 'brush' || ds.tool === 'erase') {
      const cache = maskCacheRef.current;
      const cctx = cache?.getContext('2d');
      const pts = ds.points;
      if (cache && cctx && pts.length) {
        const from = pts[pts.length - 1];
        drawBrushSegment(
          cctx, from, [ip.x, ip.y],
          ds.tool === 'erase' ? '#ffffff' : colorRef.current,
          ds.tool === 'erase' ? eraseSizeRef.current : brushSizeRef.current,
          ds.tool === 'erase'
        );
      }
      pts.push([ip.x, ip.y]);
      drawFrame();
    } else if (ds.tool === 'lasso') {
      ds.points.push([ip.x, ip.y]);
      drawFrame();
    } else if (ds.tool === 'rect') {
      ds.endImg = [ip.x, ip.y];
      drawFrame();
    }
  }, [canvasToImg, drawFrame]);

  const onPointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const ds = drawStateRef.current;
    const canvas = canvasRef.current;
    const entry = activeEntry();
    drawStateRef.current = null;
    if (!ds || !canvas || !entry) {
      drawFrame();
      return;
    }
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* 未捕获可忽略 */ }
    if (ds.tool === 'brush' || ds.tool === 'erase') {
      // 全量重建（丢弃 <2 点的进行中笔迹）
      if (ds.points.length >= 2) {
        const isErase = ds.tool === 'erase';
        entry.ops.push({
          type: 'brush',
          points: ds.points,
          erase: isErase,
          color: isErase ? '#ffffff' : colorRef.current,
          size: isErase ? eraseSizeRef.current : brushSizeRef.current,
        });
        entry.redo = [];
      }
    } else if (ds.tool === 'lasso') {
      if (ds.points.length >= 3) {
        entry.ops.push({ type: 'lasso', points: ds.points, color: colorRef.current });
        entry.redo = [];
      }
    } else if (ds.tool === 'rect') {
      const rect = canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const ip = canvasToImg(px, py);
      const sx = ds.startImg[0], sy = ds.startImg[1];
      const r = {
        x: Math.min(sx, ip.x),
        y: Math.min(sy, ip.y),
        w: Math.abs(ip.x - sx),
        h: Math.abs(ip.y - sy),
      };
      if (r.w >= 2 && r.h >= 2) {
        entry.ops.push({ type: 'rect', rect: r, color: colorRef.current });
        entry.redo = [];
      }
    }
    rebuildMaskCache();
    drawFrame();
    updateHistoryButtons();
    scheduleChange();
  }, [canvasToImg, rebuildMaskCache, drawFrame, updateHistoryButtons, scheduleChange]);

  // ---- 画布尺寸自适应 ----
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const resize = () => {
      canvas.width = Math.max(1, container.clientWidth);
      canvas.height = Math.max(1, container.clientHeight);
      fitBg();
      drawFrame();
    };
    resize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(resize);
      ro.observe(container);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [fitBg, drawFrame, entryCount]);

  // binaryMaskMode 变化时重建缓存（includeSource 切换）
  useEffect(() => {
    rebuildMaskCache();
    fitBg();
    drawFrame();
    updateHistoryButtons();
  }, [binaryMaskMode, rebuildMaskCache, fitBg, drawFrame, updateHistoryButtons]);

  // ---- 参数 state → ref 镜像 ----
  useEffect(() => { toolRef.current = tool; }, [tool]);
  useEffect(() => { brushSizeRef.current = brushSize; }, [brushSize]);
  useEffect(() => { eraseSizeRef.current = eraseSize; }, [eraseSize]);
  useEffect(() => { colorRef.current = color; }, [color]);
  useEffect(() => {
    if (binaryMaskMode) {
      colorRef.current = '#ffffff';
      setColor('#ffffff');
    }
  }, [binaryMaskMode]);

  const brushSliderValue = tool === 'erase' ? eraseSize : brushSize;
  const setBrushSliderValue = (v: number) => {
    if (tool === 'erase') setEraseSize(v);
    else setBrushSize(v);
  };

  const entries = entriesRef.current;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
      {/* 顶部工具条（蒙版模式专属，替代被隐藏的编辑器工具栏） */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <span className="mr-1 text-xs font-semibold">
          {binaryMaskMode ? '重绘部件蒙版' : '蒙版绘制'}
        </span>
        <div className="flex gap-1">
          {TOOLS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTool(t.id)}
                title={t.label}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  tool === t.id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:bg-muted/70'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="mx-1 h-5 w-px bg-border" />

        {(tool === 'brush' || tool === 'erase') && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {(tool === 'erase' ? '橡皮' : '画笔') + '大小'}
            <input
              type="range"
              min={2}
              max={120}
              value={brushSliderValue}
              onChange={(e) => setBrushSliderValue(Number(e.target.value))}
              className="w-24"
            />
            <span className="w-7 text-center text-[11px] tabular-nums">{brushSliderValue}</span>
          </label>
        )}

        {tool !== 'erase' && !binaryMaskMode && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            颜色
            <div className="flex gap-1">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  title={c}
                  onClick={() => setColor(c)}
                  className={`h-4 w-4 rounded-sm border transition ${
                    color === c ? 'ring-2 ring-primary ring-offset-1' : 'border-border'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
        )}

        <div className="mx-1 h-5 w-px bg-border" />

        <button type="button" onClick={undo} disabled={!canUndo} title="撤销"
          className="rounded-md p-1.5 text-muted-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40">
          <Undo2 className="h-4 w-4" />
        </button>
        <button type="button" onClick={redo} disabled={!canRedo} title="重做"
          className="rounded-md p-1.5 text-muted-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40">
          <Redo2 className="h-4 w-4" />
        </button>
        <button type="button" onClick={clearAll} disabled={!hasContent} title={binaryMaskMode ? '重置修改' : '清空当前图'}
          className="rounded-md p-1.5 text-muted-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40">
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {/* 缩略图条（多图） */}
      {entries.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto border-b border-border bg-muted/40 px-3 py-1.5">
          {entries.map((entry, i) => (
            <button
              key={entry.url + i}
              type="button"
              onClick={() => switchImage(i)}
              title={entry.fileName}
              className={`relative h-12 w-12 shrink-0 overflow-hidden rounded border-2 transition ${
                i === activeIndex ? 'border-primary' : 'border-transparent hover:border-border'
              }`}
            >
              <img src={entry.img?.src || ''} alt="" draggable={false} className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {/* 画布区 */}
      <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden bg-[#0f172a]">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full"
          style={{ touchAction: 'none', cursor: 'crosshair' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
        {!entries.length && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            等待宿主注入图片（通过画布节点的「蒙版绘制」对话框打开）
          </div>
        )}
      </div>

      {/* 底部状态 */}
      <div className="flex items-center justify-between border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">
        <div>
          {entries.length
            ? `当前：${activeIndex + 1} / ${entries.length}${hasContent ? (binaryMaskMode ? ' · 可编辑原蒙版' : ' · 已绘制蒙版') : ' · 尚未绘制'}`
            : ''}
        </div>
        <div>
          {binaryMaskMode
            ? '白色为保留区域。使用白色画笔、套索或矩形补画，使用橡皮删除区域。'
            : '白色=选中区域，橡皮挖洞。完成后在对话框底部点击「导出蒙版」。'}
        </div>
      </div>
    </div>
  );
}
