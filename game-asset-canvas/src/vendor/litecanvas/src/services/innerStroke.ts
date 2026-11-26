/**
 * 内描边（inner stroke）：以图像自身透明区域为源做多源 BFS 距离场，
 * 将距离 ∈ [1, strokeWidth] 的不透明像素染成描边色（alpha 保持）。
 * 算法移植自 game-asset-canvas utils/image-ops/stroke.js innerStroke
 * （源头 FrameRonin ParamsStep/utils.ts），零依赖。
 */
import { hexToRgb } from './backgroundRemoval';

/**
 * 对 ImageData 做内描边，返回新的 ImageData（不修改入参）。
 */
export function innerStrokeImageData(
  img: ImageData,
  strokeWidth: number,
  rgb: { r: number; g: number; b: number }
): ImageData {
  const w = img.width;
  const h = img.height;
  const data = img.data;
  const sw = Math.max(1, Math.floor(strokeWidth));

  // 多源 BFS：透明像素（alpha < 128）距离为 0
  const dist = new Int32Array(w * h).fill(-1);
  const queue = new Int32Array(w * h);
  let qh = 0;
  let qt = 0;
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3] < 128) {
      dist[i] = 0;
      queue[qt++] = i;
    }
  }

  const dx = [-1, 1, 0, 0];
  const dy = [0, 0, -1, 1];
  while (qh < qt) {
    const cur = queue[qh++];
    const cx = cur % w;
    const cy = (cur - cx) / w;
    const nd = dist[cur] + 1;
    for (let k = 0; k < 4; k++) {
      const nx = cx + dx[k];
      const ny = cy + dy[k];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (dist[ni] !== -1) continue;
      if (data[ni * 4 + 3] < 128) continue; // 只在实心像素上传播
      dist[ni] = nd;
      queue[qt++] = ni;
    }
  }

  // 染色：距离 ∈ [1, sw] 的像素改为描边色，alpha 不动
  const out = new Uint8ClampedArray(data);
  for (let i = 0; i < w * h; i++) {
    const d = dist[i];
    if (d >= 1 && d <= sw) {
      out[i * 4] = rgb.r;
      out[i * 4 + 1] = rgb.g;
      out[i * 4 + 2] = rgb.b;
    }
  }
  return new ImageData(out, w, h);
}

/**
 * 加载图片 → 内描边 → 返回 PNG dataUrl。
 * @param imageSrc 图像地址（http/dataUrl）
 * @param strokeWidth 描边宽度（像素，取整，>=1）
 * @param strokeColor 描边色（#RRGGBB）
 */
export function applyInnerStroke(
  imageSrc: string,
  strokeWidth: number,
  strokeColor: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('无法创建 2D 画布上下文'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);

        // 让出一帧，保证 loading 状态先渲染
        requestAnimationFrame(() => {
          try {
            const stroked = innerStrokeImageData(
              imageData,
              strokeWidth,
              hexToRgb(strokeColor)
            );
            ctx.putImageData(stroked, 0, 0);
            resolve(canvas.toDataURL('image/png'));
          } catch (err) {
            reject(err);
          }
        });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('图片加载失败，无法执行内描边'));
    img.src = imageSrc;
  });
}
