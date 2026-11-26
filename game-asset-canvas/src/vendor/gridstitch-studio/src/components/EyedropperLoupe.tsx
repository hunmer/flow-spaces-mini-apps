import React, { useEffect, useRef } from 'react';

export interface EyedropperLoupeProps {
  clientX: number;
  clientY: number;
  /** 9x9 RGBA pixel grid (324 bytes) centered on the hovered pixel */
  pixels: Uint8ClampedArray | null;
  hex: string;
}

const GRID_SIZE = 9;
const CELL_PX = 14;
const LENS_PX = GRID_SIZE * CELL_PX; // 126px
const LOUPE_EST_W = LENS_PX + 8;
const LOUPE_EST_H = LENS_PX + 36;
const CURSOR_OFFSET = 18;

export const EyedropperLoupe: React.FC<EyedropperLoupeProps> = ({
  clientX,
  clientY,
  pixels,
  hex,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !pixels) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const styles = getComputedStyle(document.documentElement);
    const checkerA = styles.getPropertyValue('--checker-a').trim() || '#ffffff';
    const checkerB = styles.getPropertyValue('--checker-b').trim() || '#e6eef9';
    const accent = styles.getPropertyValue('--accent').trim() || '#2563eb';

    // Draw crisp 9x9 cells with mini checkerboard behind transparent pixels
    for (let gy = 0; gy < GRID_SIZE; gy++) {
      for (let gx = 0; gx < GRID_SIZE; gx++) {
        const px = gx * CELL_PX;
        const py = gy * CELL_PX;
        const half = CELL_PX / 2;

        // 2x2 sub-checker per cell
        ctx.fillStyle = checkerA;
        ctx.fillRect(px, py, half, half);
        ctx.fillRect(px + half, py + half, half, half);
        ctx.fillStyle = checkerB;
        ctx.fillRect(px + half, py, half, half);
        ctx.fillRect(px, py + half, half, half);

        const idx = (gy * GRID_SIZE + gx) * 4;
        const r = pixels[idx] ?? 0;
        const g = pixels[idx + 1] ?? 0;
        const b = pixels[idx + 2] ?? 0;
        const a = (pixels[idx + 3] ?? 0) / 255;

        if (a > 0) {
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a})`;
          ctx.fillRect(px, py, CELL_PX, CELL_PX);
        }
      }
    }

    // Subtle pixel grid lines
    ctx.strokeStyle = 'rgba(15, 29, 58, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < GRID_SIZE; i++) {
      const p = i * CELL_PX + 0.5;
      ctx.moveTo(p, 0);
      ctx.lineTo(p, LENS_PX);
      ctx.moveTo(0, p);
      ctx.lineTo(LENS_PX, p);
    }
    ctx.stroke();

    // Center pixel highlight crosshair box
    const center = Math.floor(GRID_SIZE / 2) * CELL_PX;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(center + 0.5, center + 0.5, CELL_PX - 1, CELL_PX - 1);

    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(center + 2, center + 2, CELL_PX - 4, CELL_PX - 4);
  }, [pixels]);

  if (!pixels) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  const left =
    clientX + CURSOR_OFFSET + LOUPE_EST_W > vw - 10
      ? Math.max(8, clientX - CURSOR_OFFSET - LOUPE_EST_W)
      : clientX + CURSOR_OFFSET;
  const top =
    clientY + CURSOR_OFFSET + LOUPE_EST_H > vh - 10
      ? Math.max(8, clientY - CURSOR_OFFSET - LOUPE_EST_H)
      : clientY + CURSOR_OFFSET;

  const displayHex = hex.toUpperCase();

  return (
    <div className="loupe" style={{ left, top }} aria-hidden="true">
      <div className="loupe-lens" style={{ width: LENS_PX, height: LENS_PX }}>
        <canvas
          ref={canvasRef}
          width={LENS_PX}
          height={LENS_PX}
          style={{ display: 'block', width: LENS_PX, height: LENS_PX }}
        />
      </div>
      <div
        className="loupe-hex"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
      >
        <span
          style={{
            width: 10,
            height: 10,
            borderRadius: 3,
            backgroundColor: displayHex,
            border: '1px solid var(--border-strong)',
            flexShrink: 0,
          }}
        />
        <span>{displayHex}</span>
      </div>
    </div>
  );
};
