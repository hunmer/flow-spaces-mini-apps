import type { CutoutConfig, Frame, GridConfig } from '../types';
import {
  computeFrameFingerprint,
  imageDataToCanvas,
  processFramePixels,
} from './imageOps';

interface CacheEntry {
  fingerprint: string;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

export class PreviewCache {
  private readonly store = new Map<string, CacheEntry>();
  private readonly maxDim: number;

  constructor(maxDim = 256) {
    this.maxDim = maxDim;
  }

  private resolve(
    frame: Frame,
    grid: GridConfig,
    cutout: CutoutConfig,
  ): CacheEntry {
    const fingerprint = computeFrameFingerprint(frame, grid, cutout);
    const existing = this.store.get(frame.id);
    if (existing && existing.fingerprint === fingerprint) {
      return existing;
    }

    const pixels = processFramePixels(frame, grid, cutout);
    const canvas = imageDataToCanvas(pixels, this.maxDim);
    const entry: CacheEntry = {
      fingerprint,
      canvas,
      width: pixels.width,
      height: pixels.height,
    };
    this.store.set(frame.id, entry);
    return entry;
  }

  get(
    frame: Frame,
    grid: GridConfig,
    cutout: CutoutConfig,
  ): HTMLCanvasElement {
    return this.resolve(frame, grid, cutout).canvas;
  }

  getDimensions(
    frame: Frame,
    grid: GridConfig,
    cutout: CutoutConfig,
  ): { width: number; height: number } {
    const entry = this.resolve(frame, grid, cutout);
    return { width: entry.width, height: entry.height };
  }

  prune(validIds: Set<string>): void {
    for (const id of this.store.keys()) {
      if (!validIds.has(id)) {
        this.store.delete(id);
      }
    }
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

export const previewCache = new PreviewCache(256);
