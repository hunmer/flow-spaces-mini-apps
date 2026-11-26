import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { CropRect } from '../types';
import { useAppStore } from '../store/useAppStore';
import { getCroppedSourceBounds, sliceImageData } from '../engine';

type HandleKind = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

interface DragState {
  handle: HandleKind;
  startClientX: number;
  startClientY: number;
  startRect: CropRect;
  aspect: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function clampRect(rect: CropRect, maxW: number, maxH: number): CropRect {
  const x = clamp(Math.round(rect.x), 0, Math.max(0, maxW - 1));
  const y = clamp(Math.round(rect.y), 0, Math.max(0, maxH - 1));
  const width = clamp(Math.round(rect.width), 1, Math.max(1, maxW - x));
  const height = clamp(Math.round(rect.height), 1, Math.max(1, maxH - y));
  return { x, y, width, height };
}

export const CropModal: React.FC = () => {
  const {
    frames,
    gridConfig,
    croppingFrameId,
    setCroppingFrameId,
    updateFrameCrop,
  } = useAppStore();

  const frame = useMemo(
    () => (croppingFrameId ? frames.find((f) => f.id === croppingFrameId) ?? null : null),
    [frames, croppingFrameId]
  );

  // Base region after uniformCrop (manual crop is relative to this region)
  const baseBounds = useMemo(() => {
    if (!frame) return null;
    return getCroppedSourceBounds(frame.width, frame.height, gridConfig.uniformCrop);
  }, [frame, gridConfig.uniformCrop]);

  const baseImageData = useMemo(() => {
    if (!frame || !baseBounds) return null;
    if (
      baseBounds.x === 0 &&
      baseBounds.y === 0 &&
      baseBounds.width === frame.width &&
      baseBounds.height === frame.height
    ) {
      return frame.imageData;
    }
    return sliceImageData(frame.imageData, baseBounds);
  }, [frame, baseBounds]);

  const [rect, setRect] = useState<CropRect>({ x: 0, y: 0, width: 1, height: 1 });
  const [dragging, setDragging] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 640,
    height: 440,
  });

  // Reset local crop rect whenever opening a frame
  useEffect(() => {
    if (!frame || !baseBounds) return;
    if (frame.crop) {
      setRect(clampRect(frame.crop, baseBounds.width, baseBounds.height));
    } else {
      setRect({ x: 0, y: 0, width: baseBounds.width, height: baseBounds.height });
    }
  }, [frame, baseBounds]);

  // Observe stage container dimensions
  useEffect(() => {
    const el = stageRef.current;
    if (!el || !frame) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setStageSize({ width: r.width, height: r.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [frame]);

  // Draw base image onto modal canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !baseImageData) return;
    canvas.width = baseImageData.width;
    canvas.height = baseImageData.height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.putImageData(baseImageData, 0, 0);
    }
  }, [baseImageData]);

  const imgW = baseBounds?.width ?? 1;
  const imgH = baseBounds?.height ?? 1;

  // Compute display scale to fit inside stage with padding
  const pad = 24;
  const availW = Math.max(120, stageSize.width - pad * 2);
  const availH = Math.max(120, stageSize.height - pad * 2);
  const displayScale = Math.min(availW / imgW, availH / imgH, 4);
  const dispW = Math.max(1, imgW * displayScale);
  const dispH = Math.max(1, imgH * displayScale);

  const handleClose = useCallback(() => {
    setCroppingFrameId(null);
  }, [setCroppingFrameId]);

  const handleConfirm = useCallback(() => {
    if (!frame || !baseBounds) return;
    const clamped = clampRect(rect, baseBounds.width, baseBounds.height);
    const isFull =
      clamped.x === 0 &&
      clamped.y === 0 &&
      clamped.width === baseBounds.width &&
      clamped.height === baseBounds.height;
    updateFrameCrop(frame.id, isFull ? undefined : clamped);
    setCroppingFrameId(null);
  }, [frame, baseBounds, rect, updateFrameCrop, setCroppingFrameId]);

  const handleReset = useCallback(() => {
    if (!baseBounds) return;
    setRect({ x: 0, y: 0, width: baseBounds.width, height: baseBounds.height });
  }, [baseBounds]);

  // Keyboard shortcuts: Esc cancels, Enter confirms
  useEffect(() => {
    if (!frame) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        handleClose();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        handleConfirm();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [frame, handleClose, handleConfirm]);

  const startDrag = (handle: HandleKind, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startRect: { ...rect },
      aspect: rect.width / Math.max(1, rect.height),
    };
    setDragging(true);
  };

  useEffect(() => {
    if (!dragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const st = dragRef.current;
      if (!st) return;

      const dx = (e.clientX - st.startClientX) / displayScale;
      const dy = (e.clientY - st.startClientY) / displayScale;
      const sr = st.startRect;
      const preserveRatio = e.shiftKey;

      if (st.handle === 'move') {
        const nx = clamp(Math.round(sr.x + dx), 0, imgW - sr.width);
        const ny = clamp(Math.round(sr.y + dy), 0, imgH - sr.height);
        setRect({ x: nx, y: ny, width: sr.width, height: sr.height });
        return;
      }

      let left = sr.x;
      let top = sr.y;
      let right = sr.x + sr.width;
      let bottom = sr.y + sr.height;

      const isCorner =
        st.handle === 'nw' ||
        st.handle === 'ne' ||
        st.handle === 'sw' ||
        st.handle === 'se';

      if (st.handle.includes('w')) {
        left = clamp(Math.round(sr.x + dx), 0, right - 1);
      }
      if (st.handle.includes('e')) {
        right = clamp(Math.round(sr.x + sr.width + dx), left + 1, imgW);
      }
      if (st.handle.includes('n')) {
        top = clamp(Math.round(sr.y + dy), 0, bottom - 1);
      }
      if (st.handle.includes('s')) {
        bottom = clamp(Math.round(sr.y + sr.height + dy), top + 1, imgH);
      }

      if (isCorner && preserveRatio && st.aspect > 0) {
        const anchorRight = st.handle.includes('w');
        const anchorBottom = st.handle.includes('n');

        let w = Math.max(1, right - left);
        let h = Math.max(1, bottom - top);

        const maxW = anchorRight ? right : imgW - left;
        const maxH = anchorBottom ? bottom : imgH - top;

        // Pick dominant axis change
        if (Math.abs(dx) >= Math.abs(dy)) {
          h = Math.max(1, Math.round(w / st.aspect));
          if (h > maxH) {
            h = maxH;
            w = Math.max(1, Math.round(h * st.aspect));
          }
        } else {
          w = Math.max(1, Math.round(h * st.aspect));
          if (w > maxW) {
            w = maxW;
            h = Math.max(1, Math.round(w / st.aspect));
          }
        }

        w = clamp(w, 1, maxW);
        h = clamp(h, 1, maxH);

        left = anchorRight ? right - w : left;
        right = left + w;
        top = anchorBottom ? bottom - h : top;
        bottom = top + h;
      }

      setRect(
        clampRect(
          { x: left, y: top, width: right - left, height: bottom - top },
          imgW,
          imgH
        )
      );
    };

    const handleMouseUp = () => {
      dragRef.current = null;
      setDragging(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragging, displayScale, imgW, imgH]);

  if (!frame || !baseBounds) return null;

  const updateNumeric = (field: keyof CropRect, raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num)) return;
    setRect((prev) => {
      const next = { ...prev, [field]: Math.round(num) };
      if (field === 'x') {
        next.x = clamp(next.x, 0, Math.max(0, imgW - 1));
        next.width = clamp(next.width, 1, imgW - next.x);
      } else if (field === 'y') {
        next.y = clamp(next.y, 0, Math.max(0, imgH - 1));
        next.height = clamp(next.height, 1, imgH - next.y);
      } else if (field === 'width') {
        next.width = clamp(next.width, 1, imgW - next.x);
      } else if (field === 'height') {
        next.height = clamp(next.height, 1, imgH - next.y);
      }
      return next;
    });
  };

  const selLeft = rect.x * displayScale;
  const selTop = rect.y * displayScale;
  const selW = rect.width * displayScale;
  const selH = rect.height * displayScale;

  const cornerHandleStyle: React.CSSProperties = {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 2,
    background: 'var(--bg-surface)',
    border: '2px solid var(--accent)',
    boxShadow: 'var(--shadow-sm)',
    transform: 'translate(-50%, -50%)',
  };

  const edgeHandleH: React.CSSProperties = {
    position: 'absolute',
    width: 24,
    height: 6,
    borderRadius: 3,
    background: 'var(--bg-surface)',
    border: '1.5px solid var(--accent)',
    transform: 'translate(-50%, -50%)',
  };

  const edgeHandleV: React.CSSProperties = {
    position: 'absolute',
    width: 6,
    height: 24,
    borderRadius: 3,
    background: 'var(--bg-surface)',
    border: '1.5px solid var(--accent)',
    transform: 'translate(-50%, -50%)',
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="modal-dialog modal-dialog--xl" role="dialog" aria-modal="true">
        <div className="modal-header">
          <h3 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>裁切帧</span>
            <span
              style={{
                fontSize: 12,
                fontWeight: 400,
                color: 'var(--ink-secondary)',
                maxWidth: 320,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {frame.source.fileName}
            </span>
          </h3>
          <button
            type="button"
            className="btn-icon btn-sm"
            onClick={handleClose}
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: 14, gap: 12 }}>
          {/* Interactive Crop Stage */}
          <div
            ref={stageRef}
            style={{
              position: 'relative',
              width: '100%',
              height: 'min(56vh, 480px)',
              minHeight: 260,
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-md)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            <div
              className="checkerboard"
              style={{
                position: 'relative',
                width: dispW,
                height: dispH,
                boxShadow: 'var(--shadow-md)',
                flexShrink: 0,
              }}
            >
              <canvas
                ref={canvasRef}
                style={{
                  display: 'block',
                  width: dispW,
                  height: dispH,
                  imageRendering: displayScale >= 2 ? 'pixelated' : 'auto',
                }}
              />

              {/* Dimmed regions outside the crop selection */}
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: dispW,
                  height: Math.max(0, selTop),
                  background: 'rgba(10, 18, 36, 0.56)',
                  pointerEvents: 'none',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: selTop + selH,
                  width: dispW,
                  height: Math.max(0, dispH - (selTop + selH)),
                  background: 'rgba(10, 18, 36, 0.56)',
                  pointerEvents: 'none',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: selTop,
                  width: Math.max(0, selLeft),
                  height: selH,
                  background: 'rgba(10, 18, 36, 0.56)',
                  pointerEvents: 'none',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: selLeft + selW,
                  top: selTop,
                  width: Math.max(0, dispW - (selLeft + selW)),
                  height: selH,
                  background: 'rgba(10, 18, 36, 0.56)',
                  pointerEvents: 'none',
                }}
              />

              {/* Bright interactive crop window */}
              <div
                onMouseDown={(e) => startDrag('move', e)}
                style={{
                  position: 'absolute',
                  left: selLeft,
                  top: selTop,
                  width: selW,
                  height: selH,
                  border: '1.5px solid var(--accent)',
                  boxShadow: '0 0 0 1px rgba(255,255,255,0.65) inset',
                  cursor: 'move',
                }}
              >
                {/* Rule-of-thirds guides */}
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    backgroundImage:
                      'linear-gradient(to right, transparent 33.33%, rgba(255,255,255,0.28) 33.33%, rgba(255,255,255,0.28) calc(33.33% + 1px), transparent calc(33.33% + 1px), transparent 66.66%, rgba(255,255,255,0.28) 66.66%, rgba(255,255,255,0.28) calc(66.66% + 1px), transparent calc(66.66% + 1px)), linear-gradient(to bottom, transparent 33.33%, rgba(255,255,255,0.28) 33.33%, rgba(255,255,255,0.28) calc(33.33% + 1px), transparent calc(33.33% + 1px), transparent 66.66%, rgba(255,255,255,0.28) 66.66%, rgba(255,255,255,0.28) calc(66.66% + 1px), transparent calc(66.66% + 1px))',
                  }}
                />

                {/* 4 Corner Handles */}
                <div
                  onMouseDown={(e) => startDrag('nw', e)}
                  style={{ ...cornerHandleStyle, left: 0, top: 0, cursor: 'nwse-resize' }}
                />
                <div
                  onMouseDown={(e) => startDrag('ne', e)}
                  style={{ ...cornerHandleStyle, left: '100%', top: 0, cursor: 'nesw-resize' }}
                />
                <div
                  onMouseDown={(e) => startDrag('sw', e)}
                  style={{ ...cornerHandleStyle, left: 0, top: '100%', cursor: 'nesw-resize' }}
                />
                <div
                  onMouseDown={(e) => startDrag('se', e)}
                  style={{ ...cornerHandleStyle, left: '100%', top: '100%', cursor: 'nwse-resize' }}
                />

                {/* 4 Edge Handles */}
                <div
                  onMouseDown={(e) => startDrag('n', e)}
                  style={{ ...edgeHandleH, left: '50%', top: 0, cursor: 'ns-resize' }}
                />
                <div
                  onMouseDown={(e) => startDrag('s', e)}
                  style={{ ...edgeHandleH, left: '50%', top: '100%', cursor: 'ns-resize' }}
                />
                <div
                  onMouseDown={(e) => startDrag('w', e)}
                  style={{ ...edgeHandleV, left: 0, top: '50%', cursor: 'ew-resize' }}
                />
                <div
                  onMouseDown={(e) => startDrag('e', e)}
                  style={{ ...edgeHandleV, left: '100%', top: '50%', cursor: 'ew-resize' }}
                />
              </div>
            </div>
          </div>

          {/* Single-row numeric inputs */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span className="panel-label">X</span>
                <input
                  type="number"
                  className="input input-num"
                  min={0}
                  max={Math.max(0, imgW - 1)}
                  value={rect.x}
                  onChange={(e) => updateNumeric('x', e.target.value)}
                />
              </label>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span className="panel-label">Y</span>
                <input
                  type="number"
                  className="input input-num"
                  min={0}
                  max={Math.max(0, imgH - 1)}
                  value={rect.y}
                  onChange={(e) => updateNumeric('y', e.target.value)}
                />
              </label>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span className="panel-label">W</span>
                <input
                  type="number"
                  className="input input-num"
                  min={1}
                  max={Math.max(1, imgW - rect.x)}
                  value={rect.width}
                  onChange={(e) => updateNumeric('width', e.target.value)}
                />
              </label>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span className="panel-label">H</span>
                <input
                  type="number"
                  className="input input-num"
                  min={1}
                  max={Math.max(1, imgH - rect.y)}
                  value={rect.height}
                  onChange={(e) => updateNumeric('height', e.target.value)}
                />
              </label>
            </div>

            <span
              className="panel-label"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {imgW} × {imgH} px
            </span>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="btn btn-ghost" onClick={handleReset}>
            <RotateCcw size={14} />
            <span>重置</span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={handleClose}>
              取消
            </button>
            <button type="button" className="btn btn-primary" onClick={handleConfirm}>
              确定
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
