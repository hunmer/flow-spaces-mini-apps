/**
 * 裁切选区模式（`dist/index.html?mode=crop`）：LiteCanvas iframe 被宿主
 * CropDialog.jsx（游戏资产生成画布）嵌入时挂载的独立裁切应用。
 *
 * 与蒙版模式（MaskPaintApp.tsx）同架构：不渲染编辑器任何工具栏
 * （TopBar/LeftToolbar/RightPanel），只提供裁切专用交互——
 * 在首张图上画框 / 拖动 / 四角拉伸 / 比例锁定。
 *
 * 与原内置 CropDialog.jsx 的交互逻辑一致（百分比选区，0-100 相对原图宽高），
 * 确认后经 cropBridge 回传 rect；实际像素裁切仍由宿主
 * utils/image-ops PROCESSORS.crop（mode:'custom'）执行，多图应用同一选区。
 *
 * 独立浏览器打开（非 iframe）时显示空态提示，消息逻辑关闭。
 */
import { useEffect, useRef, useState } from 'react';
import { Crop, RotateCcw } from 'lucide-react';
import {
  CropImageInput, CropRectPct, useCropBridge, postCropApplied,
} from '../services/cropBridge.ts';

// 与原 CropDialog.jsx 一致的比例选项
const RATIO_OPTIONS = ['free', '1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3'];
const MIN_PCT = 2; // 最小裁切框边长（百分比），防止拖成 0 宽高
const HANDLE_SIZE = 12; // 四角手柄像素尺寸

// 四角手柄：key 与相反角（固定角）
const CORNERS = [
  { key: 'nw', style: { left: 0, top: 0 }, cursor: 'nwse-resize' },
  { key: 'ne', style: { right: 0, top: 0 }, cursor: 'nesw-resize' },
  { key: 'sw', style: { left: 0, bottom: 0 }, cursor: 'nesw-resize' },
  { key: 'se', style: { right: 0, bottom: 0 }, cursor: 'nwse-resize' },
] as const;
const OPPOSITE: Record<string, string> = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' };

interface Pct {
  x: number;
  y: number;
}

interface DragState {
  mode: 'draw' | 'move' | 'resize';
  corner?: string;
  anchor?: Pct;
  start?: Pct;
  orig?: CropRectPct;
  fixed?: Pct;
}

function clampPct(v: number): number {
  return Math.min(100, Math.max(0, v));
}

function parseRatio(s: string): number {
  const [a, b] = s.split(':').map(Number);
  return a / b;
}

// 比例锁定下从固定点 (ax,ay) 沿 (dirX,dirY) 方向展开宽 wPrimary 的矩形，约束在 0-100 内
// （与原 CropDialog.jsx 的 fitLockedRect 逻辑一致）
function fitLockedRect(ax: number, ay: number, dirX: number, dirY: number, wPrimary: number, k: number): CropRectPct {
  const availX = dirX > 0 ? 100 - ax : ax;
  const availY = dirY > 0 ? 100 - ay : ay;
  let w = Math.min(wPrimary, availX, availY / k);
  w = Math.max(w, MIN_PCT);
  const h = w * k;
  return {
    x: dirX > 0 ? ax : ax - w,
    y: dirY > 0 ? ay : ay - h,
    w,
    h,
  };
}

export function CropApp() {
  const [img, setImg] = useState<CropImageInput | null>(null);
  const [count, setCount] = useState(0); // 宿主注入的图总数（多图提示用）
  const [rect, setRect] = useState<CropRectPct>({ x: 0, y: 0, w: 100, h: 100 });
  const [ratio, setRatio] = useState('free');
  const [natural, setNatural] = useState({ w: 0, h: 0 });

  // useCropBridge 的监听 effect deps 为 []，捕获的是首帧闭包：
  // message 回调里读 state 必须经 ref 镜像拿最新值（同 MaskPaintApp 的 entriesRef 模式）
  const imgRef = useRef<CropImageInput | null>(null);
  const rectRef = useRef<CropRectPct>({ x: 0, y: 0, w: 100, h: 100 });
  const ratioRef = useRef('free');
  const naturalRef = useRef({ w: 0, h: 0 });
  imgRef.current = img;
  rectRef.current = rect;
  ratioRef.current = ratio;
  naturalRef.current = natural;

  const dragRef = useRef<DragState | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null); // 预览容器（含遮罩）
  const overlayRef = useRef<HTMLDivElement | null>(null); // 遮罩层，pointer capture 宿主

  // 比例锁系数：像素 w/h = r 时 pctH = pctW * k
  const ratioK = ratio !== 'free' && natural.w && natural.h
    ? natural.w / (parseRatio(ratio) * natural.h)
    : null;

  // 选比例 / 图片尺寸就绪：以居中最大框套用该比例（与原 CropDialog 一致）
  const applyRatio = (r: string, nat: { w: number; h: number }) => {
    if (r === 'free' || !nat?.w || !nat?.h) return;
    const k = nat.w / (parseRatio(r) * nat.h);
    let w: number;
    let h: number;
    if (k <= 1) { w = 100; h = 100 * k; } else { h = 100; w = 100 / k; }
    setRect({ x: (100 - w) / 2, y: (100 - h) / 2, w, h });
  };

  useEffect(() => {
    applyRatio(ratio, natural);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ratio, natural.w, natural.h]);

  // 宿主注入图片：取首张做选区交互
  useCropBridge({
    onLoad: (payload) => {
      const images = Array.isArray(payload?.images) ? payload.images.filter((v) => v?.dataUrl) : [];
      setCount(images.length);
      const first = images[0] || null;
      setImg(first);
      setRect({ x: 0, y: 0, w: 100, h: 100 });
      setRatio('free');
      setNatural({ w: 0, h: 0 });
    },
    onApplyRequest: () => {
      // 宿主点了「裁切」：回传当前百分比选区（宿主转 mode:'custom' 交 PROCESSORS.crop）
      // 注意：这里读的是 ref 镜像（监听闭包捕获首帧，直接读 state 会拿到初始 null）
      if (!imgRef.current || !naturalRef.current.w) {
        postCropApplied({ error: '裁切图片未加载' });
        return;
      }
      postCropApplied({
        rect: rectRef.current,
        imgW: naturalRef.current.w,
        imgH: naturalRef.current.h,
        ratio: ratioRef.current,
      });
    },
  });

  // 客户端坐标 → 预览容器百分比（clamp 到 0-100）
  const toPct = (clientX: number, clientY: number): Pct | null => {
    const box = frameRef.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height) return null;
    return {
      x: clampPct(((clientX - box.left) / box.width) * 100),
      y: clampPct(((clientY - box.top) / box.height) * 100),
    };
  };

  const beginDrag = (e: React.PointerEvent, mode: DragState['mode'], corner?: string) => {
    if (!img) return;
    e.stopPropagation();
    e.preventDefault();
    const p = toPct(e.clientX, e.clientY);
    if (!p) return;
    if (mode === 'draw') {
      dragRef.current = { mode, anchor: p };
    } else if (mode === 'move') {
      dragRef.current = { mode, start: p, orig: rect };
    } else if (mode === 'resize') {
      // 固定角 = 被拖拽角的相反角
      const o = OPPOSITE[corner || 'se'];
      const fx = (o === 'ne' || o === 'se') ? rect.x + rect.w : rect.x;
      const fy = (o === 'sw' || o === 'se') ? rect.y + rect.h : rect.y;
      dragRef.current = { mode, corner, fixed: { x: fx, y: fy } };
    }
    overlayRef.current?.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const p = toPct(e.clientX, e.clientY);
    if (!p) return;

    if (drag.mode === 'move') {
      const { orig, start } = drag;
      if (!orig || !start) return;
      const w = orig.w;
      const h = orig.h;
      const x = Math.min(Math.max(0, orig.x + (p.x - start.x)), 100 - w);
      const y = Math.min(Math.max(0, orig.y + (p.y - start.y)), 100 - h);
      setRect({ x, y, w, h });
      return;
    }

    if (drag.mode === 'draw') {
      const a = drag.anchor;
      if (!a) return;
      const dirX = p.x >= a.x ? 1 : -1;
      const dirY = p.y >= a.y ? 1 : -1;
      if (ratioK != null) {
        // 锁比例：取指针两轴投影中较大者换算成宽（保证选区始终包含指针）
        const wPrimary = Math.max(Math.abs(p.x - a.x), Math.abs(p.y - a.y) / ratioK);
        setRect(fitLockedRect(a.x, a.y, dirX, dirY, wPrimary, ratioK));
      } else {
        // 自由画框：p 已 clamp，矩形天然在 0-100 内
        setRect({
          x: Math.min(a.x, p.x),
          y: Math.min(a.y, p.y),
          w: Math.max(Math.abs(p.x - a.x), MIN_PCT),
          h: Math.max(Math.abs(p.y - a.y), MIN_PCT),
        });
      }
      return;
    }

    // resize：以固定角为锚，向指针方向拉伸
    const f = drag.fixed;
    if (!f) return;
    const dirX = p.x >= f.x ? 1 : -1;
    const dirY = p.y >= f.y ? 1 : -1;
    if (ratioK != null) {
      const wPrimary = Math.max(Math.abs(p.x - f.x), Math.abs(p.y - f.y) / ratioK);
      setRect(fitLockedRect(f.x, f.y, dirX, dirY, wPrimary, ratioK));
    } else {
      let w = Math.max(Math.abs(p.x - f.x), MIN_PCT);
      let h = Math.max(Math.abs(p.y - f.y), MIN_PCT);
      let x = dirX > 0 ? f.x : f.x - w;
      let y = dirY > 0 ? f.y : f.y - h;
      // MIN_PCT 抬升后可能越界：收回边界内
      x = Math.min(Math.max(0, x), 100 - w);
      y = Math.min(Math.max(0, y), 100 - h);
      setRect({ x, y, w, h });
    }
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const resetRect = () => {
    setRect({ x: 0, y: 0, w: 100, h: 100 });
    if (ratio !== 'free') applyRatio(ratio, natural);
  };

  // 输出像素尺寸（按首图原始尺寸换算）
  const outW = natural.w ? Math.max(1, Math.round((natural.w * rect.w) / 100)) : 0;
  const outH = natural.h ? Math.max(1, Math.round((natural.h * rect.h) / 100)) : 0;

  return (
    <div className="flex h-screen w-screen flex-col bg-[#0f172a] text-slate-100">
      {/* 顶部精简标题条（编辑器 TopBar/LeftToolbar/RightPanel 均不渲染） */}
      <div className="flex items-center gap-2 border-b border-slate-700 px-4 py-2.5">
        <Crop className="h-4 w-4" />
        <span className="text-sm font-medium">裁切图片</span>
        <span className="text-[11px] text-slate-400">
          在图上拖动 / 画框 / 四角拉伸选区
          {count > 1 ? `，将对 ${count} 张图应用同一选区` : ''}
        </span>
      </div>

      {/* 画布区：首图 + 选区遮罩（百分比相对图片显示区域） */}
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
        {img ? (
          <div
            ref={frameRef}
            className="relative w-fit overflow-hidden rounded-md bg-slate-800"
          >
            <img
              src={img.dataUrl}
              alt="裁切预览"
              draggable={false}
              className="block max-h-[78vh] w-auto select-none"
              onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            />

            {/* 遮罩层：裁切框外暗化（box-shadow 大扩散），空白处按下=重新画框 */}
            <div
              ref={overlayRef}
              className="absolute inset-0 cursor-crosshair touch-none"
              onPointerDown={(e) => beginDrag(e, 'draw')}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <div
                className="absolute cursor-move"
                style={{
                  left: `${rect.x}%`,
                  top: `${rect.y}%`,
                  width: `${rect.w}%`,
                  height: `${rect.h}%`,
                  boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)',
                }}
                onPointerDown={(e) => beginDrag(e, 'move')}
              >
                {/* 边框 + 三分构图线（pointer-events-none 不抢手柄事件） */}
                <div className="pointer-events-none absolute inset-0 border border-white/90" />
                <div className="pointer-events-none absolute left-1/3 top-0 h-full w-px bg-white/40" />
                <div className="pointer-events-none absolute left-2/3 top-0 h-full w-px bg-white/40" />
                <div className="pointer-events-none absolute left-0 top-1/3 h-px w-full bg-white/40" />
                <div className="pointer-events-none absolute left-0 top-2/3 h-px w-full bg-white/40" />

                {/* 四角手柄 */}
                {CORNERS.map((c) => (
                  <div
                    key={c.key}
                    onPointerDown={(e) => beginDrag(e, 'resize', c.key)}
                    style={{ ...c.style, width: HANDLE_SIZE, height: HANDLE_SIZE, cursor: c.cursor }}
                    className="absolute rounded-sm border border-white bg-white/90 shadow"
                  />
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-sm text-slate-400">
            <Crop className="h-10 w-10 opacity-30" />
            <p>未收到裁切图片</p>
            <p className="text-xs">请从游戏资产生成画布的「裁切图片」入口打开本编辑器</p>
          </div>
        )}
      </div>

      {/* 底部工具条：比例锁定 + 输出尺寸 + 重置（确认按钮在宿主对话框底部） */}
      <div className="flex items-center gap-2 border-t border-slate-700 px-4 py-2">
        <span className="text-[11px] text-slate-400">裁切比例</span>
        <div className="flex flex-wrap gap-1">
          {RATIO_OPTIONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRatio(r)}
              className={`rounded px-2 py-0.5 text-[11px] transition-colors ${
                ratio === r
                  ? 'bg-emerald-500 text-slate-900'
                  : 'bg-slate-700/60 text-slate-200 hover:bg-slate-600'
              }`}
            >
              {r === 'free' ? '自由' : r}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <span className="text-[11px] text-slate-400">
          {outW ? `输出 ${outW}×${outH}px` : ''}
        </span>
        <button
          type="button"
          onClick={resetRect}
          className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
          title="重置选区"
        >
          <RotateCcw className="h-3 w-3" /> 重置
        </button>
      </div>
    </div>
  );
}
