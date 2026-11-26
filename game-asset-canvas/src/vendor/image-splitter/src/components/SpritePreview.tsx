import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import type { Slice } from '../types/editor';

interface SpritePreviewProps {
  img: HTMLImageElement | undefined;
  slices: Slice[];
  fps: number;
  defaultOpen: boolean;
  onFpsChange: (fps: number) => void;
}

export function SpritePreview({
  img,
  slices,
  fps,
  defaultOpen,
  onFpsChange,
}: SpritePreviewProps) {
  const [expanded, setExpanded] = useState(defaultOpen);
  const [playing, setPlaying] = useState(false);
  const [frameIndex, setFrameIndex] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const frames = useMemo(() => slices.filter((s) => s.included), [slices]);

  useEffect(() => {
    if (defaultOpen) setExpanded(true);
  }, [defaultOpen]);

  useEffect(() => {
    if (frameIndex >= frames.length) {
      setFrameIndex(0);
    }
  }, [frames.length, frameIndex]);

  useEffect(() => {
    if (!playing || frames.length <= 1) return;
    const interval = Math.max(25, Math.round(1000 / Math.max(1, fps)));
    const id = window.setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % frames.length);
    }, interval);
    return () => window.clearInterval(id);
  }, [playing, fps, frames.length]);

  useEffect(() => {
    if (!expanded) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    const frame = frames[frameIndex];
    if (!img || !frame) return;

    const scale = Math.min((cw - 16) / Math.max(1, frame.w), (ch - 16) / Math.max(1, frame.h), 3);
    const dw = Math.round(frame.w * scale);
    const dh = Math.round(frame.h * scale);
    const dx = Math.round((cw - dw) / 2);
    const dy = Math.round((ch - dh) / 2);
    ctx.imageSmoothingEnabled = scale < 1.5;
    ctx.drawImage(img, frame.x, frame.y, frame.w, frame.h, dx, dy, dw, dh);
  }, [expanded, img, frames, frameIndex]);

  const btnIcon =
    'inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--accent)] disabled:opacity-40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

  return (
    <section aria-label="帧动画预览" className="border-b border-[var(--border)]">
      <div className="flex items-center justify-between h-9 px-3">
        <span className="text-xs font-semibold text-[var(--foreground)] tabular-nums">
          帧动画预览 · {frames.length} 帧
        </span>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          title={expanded ? '收起帧动画预览' : '展开帧动画预览'}
          aria-label={expanded ? '收起帧动画预览' : '展开帧动画预览'}
          aria-expanded={expanded}
          className="inline-flex items-center justify-center w-7 h-7 rounded text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {expanded &&
        (slices.length === 0 ? (
          <div className="px-3 pb-3">
            <div className="flex items-center justify-center h-20 px-3 rounded-md border border-[var(--border)] bg-[var(--surface)] text-xs text-[var(--muted-foreground)] text-center">
              暂无序列帧，可使用下方网格切分生成帧
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5 px-3 pb-3">
            <div className="flex items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
              <canvas ref={canvasRef} width={220} height={110} className="block" />
            </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={frames.length <= 1}
                onClick={() => {
                  setPlaying(false);
                  setFrameIndex((prev) => (prev - 1 + Math.max(1, frames.length)) % Math.max(1, frames.length));
                }}
                title="上一帧"
                aria-label="上一帧"
                className={btnIcon}
              >
                <SkipBack className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                disabled={frames.length <= 1}
                onClick={() => setPlaying((p) => !p)}
                title={playing ? '暂停动画' : '播放动画'}
                aria-label={playing ? '暂停动画' : '播放动画'}
                className={btnIcon}
              >
                {playing ? (
                  <Pause className="w-3.5 h-3.5" strokeWidth={1.75} />
                ) : (
                  <Play className="w-3.5 h-3.5" strokeWidth={1.75} />
                )}
              </button>
              <button
                type="button"
                disabled={frames.length <= 1}
                onClick={() => {
                  setPlaying(false);
                  setFrameIndex((prev) => (prev + 1) % Math.max(1, frames.length));
                }}
                title="下一帧"
                aria-label="下一帧"
                className={btnIcon}
              >
                <SkipForward className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-[var(--muted-foreground)] tabular-nums">
                {frames.length === 0 ? '0 / 0' : `${frameIndex + 1} / ${frames.length}`}
              </span>
              <label className="inline-flex items-center gap-1 text-[var(--muted-foreground)]">
                <span>FPS</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={fps}
                  onChange={(e) => onFpsChange(Math.max(1, Math.min(60, Number(e.target.value) || 8)))}
                  aria-label="动画帧率 FPS"
                  className="h-8 w-12 px-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                />
              </label>
            </div>
          </div>
          </div>
        ))}
    </section>
  );
}
