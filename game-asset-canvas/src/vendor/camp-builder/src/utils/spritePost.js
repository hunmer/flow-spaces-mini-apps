/**
 * Sprite 抠图后处理 —— postprocess.py 的 JS 移植（在 iframe 内跑）。
 *  1) 修蓝影：a>0 && b>r+15 && b>g → RGB(35,28,20)，alpha 上限 110
 *  2) 裁透明边：alpha>12 的 bbox 外裁掉
 *  3) splitSpriteSheet：sprite sheet 连通分量切片（批量拆分模式）
 */

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`图片加载失败: ${src}`));
    img.src = src;
  });
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** 修蓝影（原地） */
export function fixBluishShadows(ctx, w, h) {
  const data = ctx.getImageData(0, 0, w, h);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a === 0) continue;
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    if (a > 0 && b > r + 15 && b > g) {
      d[i] = 35;
      d[i + 1] = 28;
      d[i + 2] = 20;
      d[i + 3] = Math.min(a, 110);
    }
  }
  ctx.putImageData(data, 0, 0);
}

/** 求 alpha>threshold 的 bbox；全透明返回 null */
export function alphaBBox(ctx, w, h, threshold = 12) {
  const d = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/**
 * 完整后处理：url → { dataUrl, w, h, ratio }
 * ratio = w/h（高/宽比换算用，与 assets.js 的 ratio 语义一致：原始高度/宽度）。
 */
export async function postprocessSprite(url, { fixBlue = true, trim = true } = {}) {
  const img = await loadImage(url);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  if (fixBlue) fixBluishShadows(ctx, w, h);
  let box = { x: 0, y: 0, w, h };
  if (trim) {
    const b = alphaBBox(ctx, w, h, 12);
    if (b && b.w > 2 && b.h > 2) box = b;
  }
  const out = makeCanvas(box.w, box.h);
  out.getContext('2d').drawImage(c, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  return {
    dataUrl: out.toDataURL('image/png'),
    w: box.w,
    h: box.h,
    ratio: box.h > 0 ? box.w / box.h : 1, // 宽高比 w/h，与 assets.js ratio 同语义（h = w/ratio）
  };
}

/**
 * Sprite sheet 拆分：对 alpha>threshold 的像素做 4 邻域连通分量分析，
 * 每个分量按 bbox（+pad）切出一张独立 PNG。用于「批量拆分」生成结果——
 * 模型按网格输出所有物体（物体间留空隙），这里逐格切回多个 sprite。
 *
 * @param {HTMLImageElement} img 已加载的 sheet 图
 * @param {{ threshold?:number, minArea?:number, minSize?:number, pad?:number }} opts
 *   minArea 最小连通面积（过滤噪点/碎片）；minSize 最小 bbox 边长；pad bbox 外扩像素
 * @returns {{ dataUrl:string, x:number, y:number, w:number, h:number }[]} 按阅读顺序（行→列）
 */
export function splitSpriteSheet(img, { threshold = 12, minArea = 250, minSize = 16, pad = 2 } = {}) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) return [];
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, w, h).data;

  // alpha mask
  const mask = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) mask[p] = d[p * 4 + 3] > threshold ? 1 : 0;

  // 4 邻域 BFS 连通分量（visited=入队标记；queue 复用单 buffer）
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const comps = [];
  for (let p = 0; p < w * h; p++) {
    if (!mask[p] || visited[p]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = p;
    visited[p] = 1;
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    let area = 0;
    while (head < tail) {
      const cur = queue[head++];
      const x = cur % w;
      const y = (cur - x) / w;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0) {
        const n = cur - 1;
        if (mask[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (x < w - 1) {
        const n = cur + 1;
        if (mask[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (y > 0) {
        const n = cur - w;
        if (mask[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (y < h - 1) {
        const n = cur + w;
        if (mask[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
    }
    if (area >= minArea && maxX - minX + 1 >= minSize && maxY - minY + 1 >= minSize) {
      comps.push({ minX, minY, maxX, maxY, area });
    }
  }

  // 阅读顺序排序：按 y 区间重叠贪心分行（8px 容差），行内按 x
  comps.sort((a, b) => a.minY - b.minY || a.minX - b.minX);
  const rows = []; // 每行 { minY, maxY, items: [] }
  for (const comp of comps) {
    const row = rows.find(
      (r) => comp.minY < r.maxY - 8 && comp.maxY > r.minY + 8, // y 区间实质重叠 → 同一行
    );
    if (row) {
      row.items.push(comp);
      if (comp.minY < row.minY) row.minY = comp.minY;
      if (comp.maxY > row.maxY) row.maxY = comp.maxY;
    } else {
      rows.push({ minY: comp.minY, maxY: comp.maxY, items: [comp] });
    }
  }
  const ordered = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.minX - b.minX);
    ordered.push(...row.items);
  }

  // 逐分量切图（bbox + pad，clamp 到图内）
  return ordered.map((comp) => {
    const x = Math.max(0, comp.minX - pad);
    const y = Math.max(0, comp.minY - pad);
    const cw = Math.min(w, comp.maxX + 1 + pad) - x;
    const ch = Math.min(h, comp.maxY + 1 + pad) - y;
    const out = makeCanvas(cw, ch);
    out.getContext('2d').drawImage(c, x, y, cw, ch, 0, 0, cw, ch);
    return { dataUrl: out.toDataURL('image/png'), x, y, w: cw, h: ch };
  });
}
