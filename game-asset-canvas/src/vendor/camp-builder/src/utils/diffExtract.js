/**
 * 差异提取（十七改）：已有「场景原图 + 擦除后的空地图」时，纯本地算法逐像素差分，
 * 把差异部分（建筑/物体）抠出、其余透明——不依赖生图 workflow 的兜底通道。
 *
 * 输出以【空地图尺寸】为准（场景图重采样对齐），因此连通分量 bbox 即舞台坐标，
 * 可直接走 autoPlace 原位摆放（scale = map.width / naturalWidth = 1）。
 *
 * 假设：两张图视角/构图一致（同一场景的原始与擦除版）。整体光照漂移由容差吸收，
 * 残余噪点由 1px 腐蚀 + splitSpriteSheet 的 minArea 连通分量过滤兜底。
 *
 * 二十改：fill（闭合）——透明像素若被不透明区域完全包围（内部孔洞，如建筑
 * 窗户/物体内与地图同色的区域）则填回不透明（保留场景图像素）。实现：对透明区
 * 从图像边界 flood fill，能到达的为外部背景，到达不了的即为孔洞。
 */

import { loadImage } from './spritePost.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** 将图像绘制到 w×h 画布并返回 ImageData（用于重采样对齐） */
function resampleTo(img, w, h) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/**
 * 3×3 腐蚀（1 轮）：mask 收缩 1px——去掉差分边缘的背景残边/孤立噪点。
 * 输入输出都是 Uint8Array(w*h)，0/1。
 */
function erode(mask, w, h) {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      let keep = 1;
      // 边界像素视为 0（收缩贴边区域）
      if (x === 0 || x === w - 1 || y === 0 || y === h - 1) keep = 0;
      else {
        for (let dy = -1; dy <= 1 && keep; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!mask[i + dy * w + dx]) { keep = 0; break; }
          }
        }
      }
      out[i] = keep;
    }
  }
  return out;
}

/**
 * 孔洞填充（闭合）：从图像边界对透明区（mask=0）做 4 邻域 flood fill，
 * 能到达的透明区是外部背景；到达不了的透明区是被不透明区域包围的内部
 * 孔洞——置为不透明。返回新 mask（不修改入参）。
 */
function fillHoles(mask, w, h) {
  const len = mask.length;
  const seen = new Uint8Array(len); // 1 = 已访问的外部透明
  const stack = new Int32Array(len);
  let sp = 0;
  const push = (i) => {
    if (!mask[i] && !seen[i]) { seen[i] = 1; stack[sp++] = i; }
  };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (sp > 0) {
    const i = stack[--sp];
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < len - w) push(i + w);
  }
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    // 不透明保持；透明且未被边界 flood fill 访问 = 孔洞 → 填充
    out[i] = mask[i] || !seen[i] ? 1 : 0;
  }
  return out;
}

/**
 * 连通分量过滤（只显示建筑）：保留面积足够大的块（建筑），去掉小碎片
 * （杂草/阴影/压缩噪点）。阈值自适应：绝对下限 800px² 与最大分量面积 2% 取大。
 */
function filterSmallBlobs(mask, w, h) {
  const len = mask.length;
  const labels = new Int32Array(len); // 0=未标记；>0 = 分量 id
  const areas = [0, 0]; // areas[label] = 该分量面积（index 0 占位）
  const stack = new Int32Array(len);
  let nextLabel = 0;
  for (let i = 0; i < len; i++) {
    if (!mask[i] || labels[i]) continue;
    nextLabel++;
    let area = 0;
    let sp = 0;
    stack[sp++] = i;
    labels[i] = nextLabel;
    while (sp > 0) {
      const j = stack[--sp];
      area++;
      const x = j % w;
      if (x > 0 && mask[j - 1] && !labels[j - 1]) { labels[j - 1] = nextLabel; stack[sp++] = j - 1; }
      if (x < w - 1 && mask[j + 1] && !labels[j + 1]) { labels[j + 1] = nextLabel; stack[sp++] = j + 1; }
      if (j >= w && mask[j - w] && !labels[j - w]) { labels[j - w] = nextLabel; stack[sp++] = j - w; }
      if (j < len - w && mask[j + w] && !labels[j + w]) { labels[j + w] = nextLabel; stack[sp++] = j + w; }
    }
    areas.push(area);
  }
  if (nextLabel === 0) return mask;
  let maxArea = 0;
  for (let l = 1; l <= nextLabel; l++) if (areas[l] > maxArea) maxArea = areas[l];
  const threshold = Math.max(800, maxArea * 0.02);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const l = labels[i];
    if (l && areas[l] >= threshold) out[i] = 1;
  }
  return out;
}

/**
 * 差异提取主函数。
 * @param {HTMLImageElement|string} sceneImg 场景原图（含建筑）
 * @param {HTMLImageElement|string} mapImg 空地图（擦除后）
 * @param {{tol?:number, erode?:boolean, fill?:boolean, buildingsOnly?:boolean}} opts
 *   tol=RGB 欧氏距离阈值（默认 46）；erode 默认 true；fill（闭合孔洞）默认 true；
 *   buildingsOnly（只显示建筑：连通分量过滤小碎片）默认 false
 * @returns {Promise<{dataUrl:string,w:number,h:number,diffRatio:number}>}
 *   diffRatio=差异像素占比（<0.001 视为两图几乎一致，调用方可提示）
 */
export async function extractDiff(sceneImg, mapImg, opts = {}) {
  const tol = opts.tol ?? 46;
  const doErode = opts.erode !== false;
  const doFill = opts.fill !== false;
  const buildingsOnly = opts.buildingsOnly === true;
  const a = typeof sceneImg === 'string' ? await loadImage(sceneImg) : sceneImg;
  const b = typeof mapImg === 'string' ? await loadImage(mapImg) : mapImg;

  // 以空地图尺寸为准（保证 bbox 原位）；场景图重采样对齐
  const w = b.naturalWidth || b.width;
  const h = b.naturalHeight || b.height;
  const sa = resampleTo(a, w, h);
  const sb = resampleTo(b, w, h);

  // 逐像素差分 → mask
  const da = sa.data;
  const db = sb.data;
  const mask = new Uint8Array(w * h);
  const tol2 = tol * tol; // 欧氏距离平方比较，免开方
  let diffCount = 0;
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    const dr = da[p] - db[p];
    const dg = da[p + 1] - db[p + 1];
    const dbl = da[p + 2] - db[p + 2];
    if (dr * dr + dg * dg + dbl * dbl > tol2) {
      mask[i] = 1;
      diffCount++;
    }
  }

  // 腐蚀去残边噪点 → 闭合孔洞 → 只显示建筑（过滤小碎片）
  let cleaned = doErode ? erode(mask, w, h) : mask;
  if (doFill) cleaned = fillHoles(cleaned, w, h);
  if (buildingsOnly) cleaned = filterSmallBlobs(cleaned, w, h);

  // 合成输出：差异处保留场景图像素（含 alpha），其余透明
  const out = makeCanvas(w, h);
  const octx = out.getContext('2d');
  const od = octx.createImageData(w, h);
  const dd = od.data;
  for (let i = 0, p = 0; i < cleaned.length; i++, p += 4) {
    if (cleaned[i]) {
      dd[p] = da[p];
      dd[p + 1] = da[p + 1];
      dd[p + 2] = da[p + 2];
      dd[p + 3] = da[p + 3];
    }
  }
  octx.putImageData(od, 0, 0);

  return {
    dataUrl: out.toDataURL('image/png'),
    w,
    h,
    diffRatio: diffCount / (w * h),
  };
}
