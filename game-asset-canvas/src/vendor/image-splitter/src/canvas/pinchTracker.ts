import type { ViewportState } from '../types/editor';
import { zoomAtPoint } from './coordUtils';

type PointerPos = { x: number; y: number };

export interface PinchTracker {
  down(id: number, x: number, y: number, viewport: ViewportState): boolean;
  move(id: number, x: number, y: number): boolean;
  up(id: number): void;
}

export function createPinchTracker(zoomTo: (viewport: ViewportState) => void): PinchTracker {
  const pointers = new Map<number, PointerPos>();
  let pinch: { dist: number; viewport: ViewportState } | null = null;

  const frontTwo = (): [PointerPos, PointerPos] => {
    const values = Array.from(pointers.values());
    return [values[0], values[1]];
  };

  return {
    down(id, x, y, viewport) {
      pointers.set(id, { x, y });
      if (pointers.size < 2) return false;
      const [a, b] = frontTwo();
      pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), viewport };
      return true;
    },
    move(id, x, y) {
      if (!pinch || !pointers.has(id)) return false;
      pointers.set(id, { x, y });
      if (pointers.size < 2) return false;
      const [a, b] = frontTwo();
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist > 1) {
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        zoomTo(zoomAtPoint(pinch.viewport, cx, cy, pinch.viewport.scale * (dist / pinch.dist)));
      }
      return true;
    },
    up(id) {
      pointers.delete(id);
      if (pointers.size < 2) pinch = null;
    },
  };
}
