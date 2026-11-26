import { useRef, useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, Maximize2, Minus, Plus, RotateCcw,
  ReactCompareSlider, ReactCompareSliderImage,
} from '@flow-spaces/ui';

const ZOOM_MIN = 0.2;
const ZOOM_MAX = 8;

/**
 * 原图/结果滑块对比；allowFullscreen 可选开启右上角大图查看入口。
 * fill 可选撑满父容器宽高，并启用滚轮缩放：
 * - 滚轮：以光标位置为中心缩放（0.2×–8×）；
 * - 放大后按住拖拽平移；双击复位。
 */
export default function ImageComparePreview({ before, after, allowFullscreen = false, fill = false }) {
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const zoomViewportRef = useRef(null);
  const dragRef = useRef(null);
  if (!before || !after) return null;

  // 滚轮缩放：以光标为不动点，scale 变化时同步修正平移量，保证光标下的像素不漂移。
  const handleWheel = (event) => {
    event.preventDefault();
    const el = zoomViewportRef.current;
    if (!el) return;
    const nextZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom * Math.exp(-event.deltaY * 0.0015)));
    if (nextZoom === zoom) return;
    const rect = el.getBoundingClientRect();
    const px = event.clientX - rect.left - rect.width / 2;
    const py = event.clientY - rect.top - rect.height / 2;
    const ratio = nextZoom / zoom;
    setOffset({ x: px - (px - offset.x) * ratio, y: py - (py - offset.y) * ratio });
    setZoom(nextZoom);
  };

  const handlePointerDown = (event) => {
    if (zoom === 1) return; // 未缩放时把拖拽留给滑块手柄
    // 命中滑块手柄（react-compare-slider 内部 .__rcs-handle-root，含圆钮/线条/箭头）时不平移，
    // 让事件继续交给库自己的拖拽逻辑，避免「拖手柄却把整张图拖走」的手势冲突。
    if (event.target?.closest?.('[class*="__rcs-handle-root"]')) return;
    dragRef.current = { x: event.clientX - offset.x, y: event.clientY - offset.y };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const handlePointerMove = (event) => {
    if (!dragRef.current) return;
    setOffset({ x: event.clientX - dragRef.current.x, y: event.clientY - dragRef.current.y });
  };
  const handlePointerUp = () => { dragRef.current = null; };
  const handleResetZoom = () => { setZoom(1); setOffset({ x: 0, y: 0 }); };

  // 按钮缩放：以视口中心为不动点，按固定步长（×1.25）放大/缩小，平移量随倍率修正。
  const zoomBy = (factor) => {
    const nextZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom * factor));
    if (nextZoom === zoom) return;
    const ratio = nextZoom / zoom;
    setOffset({ x: offset.x * ratio, y: offset.y * ratio });
    setZoom(nextZoom);
  };
  const handleZoomIn = () => zoomBy(1.25);
  const handleZoomOut = () => zoomBy(1 / 1.25);

  const comparison = (expanded = false) => (
    <div className={`nodrag nopan nowheel relative overflow-hidden rounded-md border border-border ${fill ? 'h-full w-full' : ''}`}>
      {/* fill 模式：滚轮缩放 + 拖拽平移的视口；内部 transform 只作用于滑块本身。 */}
      <div
        ref={zoomViewportRef}
        onWheel={fill && !expanded ? handleWheel : undefined}
        onPointerDown={fill && !expanded ? handlePointerDown : undefined}
        onPointerMove={fill && !expanded ? handlePointerMove : undefined}
        onPointerUp={fill && !expanded ? handlePointerUp : undefined}
        onPointerCancel={fill && !expanded ? handlePointerUp : undefined}
        onDoubleClick={fill && !expanded ? handleResetZoom : undefined}
        className={`relative h-full w-full ${fill && zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
        title={fill && !expanded ? '滚轮缩放 · 拖拽平移 · 双击复位' : undefined}
      >
        {/* 保留库内部 grid 布局，不能覆盖为 display:block。 */}
        <ReactCompareSlider
          defaultPosition={50}
          itemOne={<ReactCompareSliderImage src={before} alt="原图" style={{ objectFit: 'contain', ...(expanded ? { height: '70vh' } : {}) }} />}
          itemTwo={<ReactCompareSliderImage src={after} alt="降采样结果" style={{ objectFit: 'contain', ...(expanded ? { height: '70vh' } : {}) }} />}
          style={{
            width: '100%',
            transform: fill && !expanded ? `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` : undefined,
            transformOrigin: 'center center',
            ...(expanded ? { height: '70vh' } : fill ? { height: '100%' } : { maxHeight: '320px' }),
          }}
        />
      </div>
      <span className="pointer-events-none absolute bottom-1 left-2 z-10 rounded bg-background/85 px-1.5 py-0.5 text-[10px] text-foreground/90">原图</span>
      <span className="pointer-events-none absolute bottom-1 right-2 z-10 rounded bg-background/85 px-1.5 py-0.5 text-[10px] text-foreground/90">结果</span>
      {fill && !expanded && (
        <div
          className="absolute left-2 top-2 z-20 flex items-center gap-0.5 rounded-md border border-border bg-background/90 p-0.5 text-foreground shadow-sm"
          onPointerDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            title="缩小"
            aria-label="缩小"
            disabled={zoom <= ZOOM_MIN}
            onClick={handleZoomOut}
            className="flex h-6 w-6 items-center justify-center rounded transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span
            title="当前缩放比例（双击复位）"
            onDoubleClick={handleResetZoom}
            className="min-w-11 select-none text-center text-[10px] font-medium tabular-nums text-muted-foreground"
          >
            {`${Math.round(zoom * 100)}%`}
          </span>
          <button
            type="button"
            title="放大"
            aria-label="放大"
            disabled={zoom >= ZOOM_MAX}
            onClick={handleZoomIn}
            className="flex h-6 w-6 items-center justify-center rounded transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="重置缩放"
            aria-label="重置缩放"
            disabled={zoom === 1 && offset.x === 0 && offset.y === 0}
            onClick={handleResetZoom}
            className="flex h-6 w-6 items-center justify-center rounded transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {allowFullscreen && !expanded && (
        <button
          type="button"
          title="全屏查看图片对比"
          aria-label="全屏查看图片对比"
          className="nodrag nopan flex items-center justify-center rounded border border-border bg-background/85 p-1 text-foreground hover:bg-muted"
          style={{ position: 'absolute', top: 8, right: 8, zIndex: 20 }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => { event.stopPropagation(); setOpen(true); }}
        >
          <Maximize2 className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  return (
    <>
      {comparison()}
      {allowFullscreen && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent
            className="nodrag nopan nowheel overflow-auto"
            style={{ width: '80vw', maxWidth: '80vw', maxHeight: '90vh' }}
            aria-describedby={undefined}
          >
            <DialogHeader>
              <DialogTitle>像素画降采样 · 图片对比</DialogTitle>
            </DialogHeader>
            {open && comparison(true)}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
