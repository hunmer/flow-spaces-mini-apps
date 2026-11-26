import { useEffect, useRef, useState } from 'react';
import type { Slice } from '../types/editor';
import { pointsSignature } from '../canvas/polyGeometry';

/**
 * Generates slice thumbnails asynchronously in small idle batches,
 * discarding stale generation runs immediately when slices or active image change.
 */
export function useSliceThumbnails(
  img: HTMLImageElement | undefined,
  imageId: string | undefined,
  slices: Slice[]
): Record<string, string> {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const tokenRef = useRef(0);
  const cacheRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    tokenRef.current += 1;
    const currentToken = tokenRef.current;

    if (!img || !imageId || slices.length === 0) {
      setThumbs((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }

    const immediate: Record<string, string> = {};
    const pending: Array<{ slice: Slice; key: string }> = [];

    for (const s of slices) {
      // 缓存 key：矩形切片与原格式完全一致；多边形切片附加顶点签名，
      // 顶点编辑后签名变化即可重新生成缩略图。
      const sig = pointsSignature(s.points ?? []);
      const key = `${imageId}:${s.x},${s.y},${s.w},${s.h}${sig ? `:${sig}` : ''}`;
      const hit = cacheRef.current.get(key);
      if (hit) {
        immediate[s.id] = hit;
      } else {
        pending.push({ slice: s, key });
      }
    }

    setThumbs(immediate);
    if (pending.length === 0) return;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cursor = 0;
    let timerId: number | null = null;

    const processBatch = () => {
      if (tokenRef.current !== currentToken) return;
      const batchUpdates: Record<string, string> = {};
      const end = Math.min(pending.length, cursor + 12);

      for (; cursor < end; cursor++) {
        const { slice, key } = pending[cursor];
        const maxSide = 40;
        const scale = Math.min(1, maxSide / Math.max(1, slice.w, slice.h));
        const tw = Math.max(1, Math.round(slice.w * scale));
        const th = Math.max(1, Math.round(slice.h * scale));
        canvas.width = tw;
        canvas.height = th;
        ctx.clearRect(0, 0, tw, th);
        if (slice.points && slice.points.length >= 3) {
          // 多边形切片：按缩放后的顶点路径 clip，多边形外保持透明。
          ctx.save();
          const path = new Path2D();
          slice.points.forEach((p, i) => {
            const px = (p.x - slice.x) * scale;
            const py = (p.y - slice.y) * scale;
            if (i === 0) {
              path.moveTo(px, py);
            } else {
              path.lineTo(px, py);
            }
          });
          path.closePath();
          ctx.clip(path);
          ctx.drawImage(img, slice.x, slice.y, slice.w, slice.h, 0, 0, tw, th);
          ctx.restore();
        } else {
          ctx.drawImage(img, slice.x, slice.y, slice.w, slice.h, 0, 0, tw, th);
        }
        const url = canvas.toDataURL('image/png');
        cacheRef.current.set(key, url);
        batchUpdates[slice.id] = url;
      }

      if (tokenRef.current !== currentToken) return;
      setThumbs((prev) => ({ ...prev, ...batchUpdates }));

      if (cursor < pending.length) {
        timerId = window.setTimeout(processBatch, 16);
      }
    };

    timerId = window.setTimeout(processBatch, 16);

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [img, imageId, slices]);

  return thumbs;
}
