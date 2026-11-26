/**
 * 像素画降采样（pixel art downscale）。
 * 来源：https://voidless.dev/tools/pixel-art-downscale（经反混淆还原，本地 /Users/Zhuanz/Downloads/pixel-downscale）
 *
 * 三种块内取色模式：
 *   k-centroid —— 块内 OkLab k-means，取最大簇重心（默认，效果最好）
 *   dominant   —— 两级众数投票（12-bit 粗桶 → 精确色）
 *   nearest    —— 最近邻采样（取块中心像素）
 * 可选全局调色板量化（OkLab median-cut + 加权 k-means）。
 *
 * 另含 Perfect Pixel 自动网格对齐算法（来源 https://github.com/theamusing/perfectPixel，
 * 见第 7 节：FFT 网格检测 + Sobel 网格线精化 + center/median/majority 网格采样）。
 *
 * 画布适配（相对原工具的差异）：
 * - 输入/输出均为 ImageData（原工具内部为 {width,height,data} plain object）
 * - 输入超过 2048×2048 时先平滑预缩小到 2048 内再处理（原工具直接报错；画布场景
 *   上游常为任意尺寸大图，预缩小对块统计精度影响可忽略）
 * - 输出可按 exportScale 最近邻放大（便于预览与复用，默认 1× 保持真实像素尺寸）
 */

// ============================================================
// 1. OkLab 色彩空间（sRGB ↔ OkLab，感知均匀，比 RGB 欧氏距离更贴近人眼）
// ============================================================

const SRGB_TO_LINEAR = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function srgbToOklab(r, g, b) {
  const R = SRGB_TO_LINEAR[r], G = SRGB_TO_LINEAR[g], B = SRGB_TO_LINEAR[b];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToSrgb(L, a, b) {
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
          -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
          -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_]
    .map((v) => {
      const n = v <= 0 ? 0 : v >= 1 ? 1 : v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
      return Math.round(n * 255);
    });
}

const labDist2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

// ============================================================
// 2. 目标尺寸计算
// ============================================================

const MAX_SIDE = 2048;

function computeTargetSize(srcW, srcH, opts) {
  let w, h;
  if (opts.width) {
    w = Math.round(opts.width);
    h = Math.round(opts.height ? opts.height : (srcH * w) / srcW);
  } else if (opts.height) {
    h = Math.round(opts.height);
    w = Math.round((srcW * h) / srcH);
  } else {
    const factor = Math.max(1, opts.factor || 4);
    w = Math.round(srcW / factor);
    h = Math.round(srcH / factor);
  }
  return { width: Math.max(1, Math.min(srcW, w)), height: Math.max(1, Math.min(srcH, h)) };
}

// ============================================================
// 3. 块内 k-centroid：OkLab 小规模 k-means（取最大簇重心）
// ============================================================

const labDist2At = (labs, i, q) =>
  (labs[i * 3] - q[0]) ** 2 + (labs[i * 3 + 1] - q[1]) ** 2 + (labs[i * 3 + 2] - q[2]) ** 2;

function kCentroid(labs, n, k) {
  const mean = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) mean[c] += labs[i * 3 + c] / n;

  // farthest-point 初始化：第 1 个中心取离均值最远的样本，
  // 之后每轮取「到已有中心的最小距离」最大的样本
  let centers = [];
  const minDist = new Float64Array(n).fill(Infinity);
  let next = 0;
  for (let i = 1; i < n; i++) if (labDist2At(labs, i, mean) > labDist2At(labs, next, mean)) next = i;
  while (centers.length < k) {
    centers.push([labs[next * 3], labs[next * 3 + 1], labs[next * 3 + 2]]);
    let cand = -1;
    for (let i = 0; i < n; i++) {
      minDist[i] = Math.min(minDist[i], labDist2At(labs, i, centers[centers.length - 1]));
      if (minDist[i] > 1e-9 && (cand < 0 || minDist[i] > minDist[cand])) cand = i;
    }
    if (cand < 0) break;
    next = cand;
  }

  // Lloyd 迭代，最多 8 轮（分配不再变化则提前退出）
  const assign = new Int8Array(n).fill(-1);
  let sums = [];
  for (let iter = 0; iter < 8; iter++) {
    sums = centers.map(() => [0, 0, 0, 0]);
    let changed = 0;
    for (let i = 0; i < n; i++) {
      let best = 0, bestD = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = labDist2At(labs, i, centers[c]);
        if (d < bestD) { best = c; bestD = d; }
      }
      if (assign[i] !== best) changed++;
      assign[i] = best;
      const s = sums[best];
      s[0] += labs[i * 3]; s[1] += labs[i * 3 + 1]; s[2] += labs[i * 3 + 2]; s[3]++;
    }
    sums.forEach((s, c) => { if (s[3]) centers[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
    if (!changed) break;
  }

  let biggest = 0;
  for (let c = 1; c < sums.length; c++) if (sums[c][3] > sums[biggest][3]) biggest = c;
  return centers[biggest];
}

// ============================================================
// 4. 主算法：像素风格化降采样
// ============================================================

/**
 * @param {{width:number,height:number,data:Uint8ClampedArray}} source 源图像（≤ 2048×2048）
 * @param {object} [opts]
 *   width | height | factor   目标尺寸（factor 默认 4）
 *   mode                        "k-centroid" | "dominant" | "nearest"
 *   k                           k-centroid 簇数 2~3（默认 2）
 *   alphaThreshold              0~1 块内不透明像素占比门限（默认 0.5）
 *   colors                      ≥2 时对结果再做一次全局调色板量化
 * @returns {{image:{width,height,data},width,height,colorsBefore,colorsAfter}}
 */
function downscalePixelArt(source, opts = {}) {
  if (source.width > MAX_SIDE || source.height > MAX_SIDE)
    throw new Error(`图片最大 ${MAX_SIDE} × ${MAX_SIDE} px，当前 ${source.width} × ${source.height}。`);

  const { width: dstW, height: dstH } = computeTargetSize(source.width, source.height, opts);
  const mode = opts.mode || "k-centroid";
  const k = Math.max(2, Math.min(3, Math.round(opts.k ?? 2)));
  const alphaThreshold = Math.max(0, Math.min(1, opts.alphaThreshold ?? 0.5));

  const srcW = source.width, srcH = source.height, src = source.data;
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const cellW = srcW / dstW, cellH = srcH / dstH;

  const maxSamples = (Math.ceil(cellW) + 1) * (Math.ceil(cellH) + 1);
  const labs = new Float64Array(maxSamples * 3);
  const packed = new Int32Array(maxSamples);

  const labCache = new Map();
  const cachedLab = (rgb) => {
    let v = labCache.get(rgb);
    if (!v) {
      v = srgbToOklab(rgb >>> 16, (rgb >>> 8) & 255, rgb & 255);
      if (labCache.size < 1 << 18) labCache.set(rgb, v);
    }
    return v;
  };

  for (let y = 0; y < dstH; y++) {
    const y0 = Math.floor(y * cellH);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * cellH));
    for (let x = 0; x < dstW; x++) {
      const x0 = Math.floor(x * cellW);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * cellW));
      const outIdx = (y * dstW + x) * 4;

      // 模式 1：nearest —— 取块中心最近邻
      if (mode === "nearest") {
        const s = (Math.min(srcH - 1, Math.floor((y + 0.5) * cellH)) * srcW
                 + Math.min(srcW - 1, Math.floor((x + 0.5) * cellW))) * 4;
        if (src[s + 3] >= 128) out.set([src[s], src[s + 1], src[s + 2], 255], outIdx);
        continue;
      }

      // 收集块内不透明像素（24-bit 打包）
      let total = 0, opaque = 0;
      for (let sy = y0; sy < y1; sy++)
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * srcW + sx) * 4;
          total++;
          if (src[i + 3] >= 128) packed[opaque++] = (src[i] << 16) | (src[i + 1] << 8) | src[i + 2];
        }

      // 覆盖度门限：不透明占比不足 → 输出透明（保住轮廓/抗锯齿边缘）
      if (!opaque || opaque < total * alphaThreshold) continue;

      let rgb;
      if (mode === "dominant") {
        // 模式 2：dominant —— 两级众数投票（12-bit 粗桶 → 桶内精确色众数）
        const bucket = new Map();
        for (let i = 0; i < opaque; i++) {
          const coarse = ((packed[i] >>> 20) << 8) | (((packed[i] >>> 12) & 15) << 4) | ((packed[i] >>> 4) & 15);
          bucket.set(coarse, (bucket.get(coarse) || 0) + 1);
        }
        let bestCoarse = -1, bestCount = 0;
        for (const [c, n] of bucket) if (n > bestCount) { bestCoarse = c; bestCount = n; }
        const exact = new Map();
        let bestExact = packed[0], bestExactCount = 0;
        for (let i = 0; i < opaque; i++) {
          const p = packed[i];
          if ((((p >>> 20) << 8) | (((p >>> 12) & 15) << 4) | ((p >>> 4) & 15)) !== bestCoarse) continue;
          const n = (exact.get(p) || 0) + 1;
          exact.set(p, n);
          if (n > bestExactCount) { bestExact = p; bestExactCount = n; }
        }
        rgb = [bestExact >>> 16, (bestExact >>> 8) & 255, bestExact & 255];
      } else {
        // 模式 3：k-centroid —— 块内 OkLab k-means，取最大簇重心
        for (let i = 0; i < opaque; i++) labs.set(cachedLab(packed[i]), i * 3);
        const lab = kCentroid(labs, opaque, k);
        rgb = oklabToSrgb(lab[0], lab[1], lab[2]);
      }
      out.set([rgb[0], rgb[1], rgb[2], 255], outIdx);
    }
  }

  let image = { width: dstW, height: dstH, data: out };
  const colorsBefore = countColors(source);
  if (opts.colors && opts.colors >= 2)
    image = reduceColors(image, { colors: opts.colors, method: "k-means" }).image;

  return { image, width: dstW, height: dstH, colorsBefore, colorsAfter: countColors(image) };
}

// ============================================================
// 5. 颜色统计 + 全局调色板量化（可选 colors 选项）
// ============================================================

function colorHistogram(img) {
  const hist = new Map(), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    hist.set(key, (hist.get(key) || 0) + 1);
  }
  return hist;
}

function countColors(img) {
  return colorHistogram(img).size;
}

function reduceColors(img, opts = {}) {
  const maxColors = Math.max(2, Math.min(256, Math.round(opts.colors ?? 16)));
  const before = countColors(img);
  if (before <= maxColors)
    return { image: { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) },
             palette: [...colorHistogram(img).keys()], before, after: before };
  const palette = buildPalette(img, maxColors, opts);
  const mapped = mapToPalette(img, palette, opts);
  return { image: mapped, palette, before, after: countColors(mapped) };
}

/** median-cut 初始化（+ 加权 k-means 精化）→ OkLab 调色板 → sRGB */
function buildPalette(img, maxColors, opts) {
  const hist = colorHistogram(img);
  if (hist.size <= maxColors) return [...hist.keys()];
  const samples = buildSamples(hist);
  let centers = medianCut(samples, maxColors);
  if ((opts.method || "k-means") === "k-means") centers = weightedKMeans(samples, centers);
  return [...new Set(centers.map((c) => {
    const [r, g, b] = oklabToSrgb(c[0], c[1], c[2]);
    return (r << 16) | (g << 8) | b;
  }))];
}

function buildSamples(hist) {
  if (hist.size <= 65536)
    return [...hist].map(([key, w]) => ({ lab: srgbToOklab(key >>> 16, (key >>> 8) & 255, key & 255), w, key }));
  const acc = new Map();
  for (const [key, w] of hist) {
    const coarse = ((key >>> 19) << 10) | (((key >>> 11) & 31) << 5) | ((key >>> 3) & 31);
    const s = acc.get(coarse) || { r: 0, g: 0, b: 0, w: 0, key, top: 0 };
    s.r += (key >>> 16) * w; s.g += ((key >>> 8) & 255) * w; s.b += (key & 255) * w; s.w += w;
    if (w > s.top) { s.top = w; s.key = key; }
    acc.set(coarse, s);
  }
  return [...acc.values()].map((s) => ({
    lab: srgbToOklab(Math.round(s.r / s.w), Math.round(s.g / s.w), Math.round(s.b / s.w)),
    w: s.w, key: s.key,
  }));
}

/** median-cut：按「最大 Lab 范围 × √权重」选箱，沿权重中位数切分 */
function medianCut(samples, maxColors) {
  let boxes = [samples];
  const boxInfo = (s) => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    let w = 0;
    for (const p of s) {
      for (let c = 0; c < 3; c++) { if (p.lab[c] < min[c]) min[c] = p.lab[c]; if (p.lab[c] > max[c]) max[c] = p.lab[c]; }
      w += p.w;
    }
    const range = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    const axis = range[0] >= range[1] && range[0] >= range[2] ? 0 : range[1] >= range[2] ? 1 : 2;
    return { axis, range: range[axis], w };
  };
  while (boxes.length < maxColors) {
    let pick = -1, bestScore = 0, axis = 0;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      const info = boxInfo(b);
      const score = info.range * Math.sqrt(info.w);
      if (score > bestScore) { pick = i; bestScore = score; axis = info.axis; }
    });
    if (pick < 0) break;
    const sorted = boxes[pick].sort((a, b) => a.lab[axis] - b.lab[axis]);
    const totalW = sorted.reduce((acc, p) => acc + p.w, 0);
    let acc = 0, split = 1;
    for (let i = 0; i < sorted.length - 1 && ((acc += sorted[i].w), (split = i + 1), !(acc * 2 >= totalW)); i++);
    boxes.splice(pick, 1, sorted.slice(0, split), sorted.slice(split));
  }
  return boxes.map((b) => {
    const sum = [0, 0, 0]; let w = 0;
    for (const p of b) { for (let c = 0; c < 3; c++) sum[c] += p.lab[c] * p.w; w += p.w; }
    return [sum[0] / w, sum[1] / w, sum[2] / w];
  });
}

/** 加权 k-means（Lloyd，≤ 24 轮，空簇丢弃） */
function weightedKMeans(samples, centers, maxIter = 24) {
  let cents = centers.map((c) => [...c]);
  const assign = new Int32Array(samples.length).fill(-1);
  for (let iter = 0; iter < maxIter; iter++) {
    const sums = cents.map(() => [0, 0, 0, 0]);
    let changed = 0;
    for (let i = 0; i < samples.length; i++) {
      let best = 0, bestD = Infinity;
      for (let c = 0; c < cents.length; c++) {
        const d = labDist2(samples[i].lab, cents[c]);
        if (d < bestD) { best = c; bestD = d; }
      }
      if (assign[i] !== best) changed++;
      assign[i] = best;
      const s = sums[best], p = samples[i];
      s[0] += p.lab[0] * p.w; s[1] += p.lab[1] * p.w; s[2] += p.lab[2] * p.w; s[3] += p.w;
    }
    cents = sums.filter((s) => s[3] > 0).map((s) => [s[0] / s[3], s[1] / s[3], s[2] / s[3]]);
    if (!changed) break;
  }
  return cents;
}

/** 每像素在 OkLab 空间映射到最近调色板色（不抖动） */
function mapToPalette(img, palette) {
  const out = { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
  if (!palette.length) return out;
  const labPal = palette.map((p) => srgbToOklab(p >>> 16, (p >>> 8) & 255, p & 255));
  const cache = new Map();
  const nearest = (lab) => {
    let best = 0, bestD = Infinity;
    for (let c = 0; c < labPal.length; c++) {
      const d = labDist2(lab, labPal[c]);
      if (d < bestD) { best = c; bestD = d; }
    }
    return best;
  };
  const cachedNearest = (rgb) => {
    let v = cache.get(rgb);
    if (v === undefined) cache.set(rgb, (v = nearest(srgbToOklab(rgb >>> 16, (rgb >>> 8) & 255, rgb & 255))));
    return v;
  };
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const p = palette[cachedNearest((d[i] << 16) | (d[i + 1] << 8) | d[i + 2])];
    d[i] = p >>> 16; d[i + 1] = (p >>> 8) & 255; d[i + 2] = p & 255;
  }
  return out;
}

// ============================================================
// 6. 画布节点适配层
// ============================================================

/** 平滑预缩小到 MAX_SIDE 内（超过原工具上限的大图先收敛，块统计精度影响可忽略） */
function preShrink(imageData) {
  const { width: w, height: h } = imageData;
  if (w <= MAX_SIDE && h <= MAX_SIDE) return imageData;
  const scale = Math.min(MAX_SIDE / w, MAX_SIDE / h);
  const nw = Math.max(1, Math.round(w * scale));
  const nh = Math.max(1, Math.round(h * scale));
  const cv = document.createElement('canvas');
  cv.width = nw; cv.height = nh;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  tmp.getContext('2d').putImageData(imageData, 0, 0);
  ctx.drawImage(tmp, 0, 0, nw, nh);
  return ctx.getImageData(0, 0, nw, nh);
}

/** 最近邻放大（保持像素锐利） */
function upscaleNearest(img, scale) {
  const nw = Math.max(1, Math.round(img.width * scale));
  const nh = Math.max(1, Math.round(img.height * scale));
  const out = new Uint8ClampedArray(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y * img.height) / nh));
    for (let x = 0; x < nw; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x * img.width) / nw));
      out.set(img.data.subarray(sy * img.width * 4 + sx * 4, sy * img.width * 4 + sx * 4 + 4), (y * nw + x) * 4);
    }
  }
  return { width: nw, height: nh, data: out };
}

/**
 * 像素画降采样（画布节点入口）。
 * @param {ImageData} imageData 输入图
 * @param {object} params 节点参数（与 constants.js IMAGE_PROCESSORS['pixel-downscale'] 参数表对应）
 *   by: 'width' | 'factor'；width: 目标宽度；factor: 缩小倍数
 *   mode: 'k-centroid' | 'dominant' | 'nearest'；k: 2|3（string select 也接受）
 *   colors: 0=保留全部，2~64 全局量化
 *   alphaThreshold: 0~1；exportScale: 1|2|4|8（string select 也接受）
 * @returns {Promise<{image: ImageData, width, height, colorsBefore, colorsAfter}>}
 */
export async function pixelDownscale(imageData, params = {}) {
  if (!imageData) throw new Error('像素画降采样需要输入图');
  const source = preShrink(imageData);

  const by = params.by === 'factor' ? 'factor' : 'width';
  const sizeOpts = by === 'width'
    ? { width: Math.max(1, Number(params.width) || 64) }
    : { factor: Math.max(1, Number(params.factor) || 8) };
  const mode = ['k-centroid', 'dominant', 'nearest'].includes(params.mode) ? params.mode : 'k-centroid';
  const k = Math.round(Number(params.k) || 2);
  const colors = Math.round(Number(params.colors) || 0);
  const alphaThreshold = Number(params.alphaThreshold ?? 0.5);
  const exportScale = Math.max(1, Math.round(Number(params.exportScale) || 1));

  const result = downscalePixelArt(source, {
    ...sizeOpts,
    mode,
    k,
    colors: colors >= 2 ? colors : undefined,
    alphaThreshold,
  });

  let out = result.image;
  if (exportScale > 1) out = upscaleNearest(out, exportScale);

  return {
    image: new ImageData(new Uint8ClampedArray(out.data), out.width, out.height),
    width: result.width,
    height: result.height,
    colorsBefore: result.colorsBefore,
    colorsAfter: result.colorsAfter,
  };
}

// ============================================================
// 7. Perfect Pixel：AI 像素图自动网格对齐
//    来源：https://github.com/theamusing/perfectPixel（Python/NumPy，MIT）
//    流程：FFT 幅度谱投影自动检测网格尺寸（失败回退梯度峰检测）
//        → Sobel 梯度从中心向两侧把网格线吸附到最强边缘
//        → 按网格采样（center / median / majority）→ 可选方形修正
//    相对原版的移植差异：
//    - np.fft.fft2 → 纯 JS（2 的幂 radix-2，其余尺寸 Bluestein）。原版先对
//      整幅幅度谱 minmax 再求和再 minmax，两次仿射归一化可抵消，因此直接
//      对 1-log1p|F| 的原始投影归一化，结果等价
//    - np.random.default_rng → mulberry32（仅影响 majority 的随机下采样顺序）
//    - sample_center 的负中心坐标按 OpenCV 版 clip（noCV2 版 numpy 负索引
//      会回绕，是笔误）
//    - 采样保留 RGBA 四通道（原版 RGB；灰度网格检测仍只按 RGB 加权，忽略 alpha）
//    - 网格检测失败抛错（原版 print 后返回原图）；print 日志省略，信息随返回值带出
// ============================================================

/** Python round：银行家舍入（half to even），与 numpy/py 行为一致 */
function pyRound(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

/** 原地排序取中位数（np.median：偶数个取中间两数平均） */
function medianArr(arr) {
  arr.sort((a, b) => a - b);
  const m = arr.length >> 1;
  return arr.length % 2 ? arr[m] : (arr[m - 1] + arr[m]) / 2;
}

function normalizeMinMax1d(v) {
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < v.length; i++) { if (v[i] < mn) mn = v[i]; if (v[i] > mx) mx = v[i]; }
  if (mx - mn < 1e-8) { v.fill(0); return v; }
  for (let i = 0; i < v.length; i++) v[i] = (v[i] - mn) / (mx - mn);
  return v;
}

/** 1D 高斯平滑（等价 np.convolve(v, ker, "same")：线性卷积 + 零填充取中心） */
function smooth1d(v, k = 17) {
  k = Math.trunc(k);
  if (k < 3) return v;
  if (k % 2 === 0) k += 1;
  const sigma = k / 6.0;
  const ker = new Float64Array(k);
  let sum = 0;
  for (let i = 0; i < k; i++) {
    const x = i - (k >> 1);
    ker[i] = Math.exp(-(x * x) / (2 * sigma * sigma));
    sum += ker[i];
  }
  for (let i = 0; i < k; i++) ker[i] /= sum + 1e-8;
  const n = v.length, start = (k - 1) >> 1, out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let j = 0; j < k; j++) {
      const s = i + j - start;
      if (s >= 0 && s < n) acc += ker[j] * v[s];
    }
    out[i] = acc;
  }
  return out;
}

/** reflect 边界索引（np.pad mode="reflect"，不含边缘重复，周期 2n-2） */
function reflectIndex(i, n) {
  const p = 2 * n - 2;
  i %= p;
  if (i < 0) i += p;
  return i < n ? i : p - i;
}

/** 2D 互相关 same（noCV2 conv2d_same：reflect padding，kernel 为 [ky][kx] 行主序扁平数组） */
function conv2dSame(img, w, h, kernel, kw, kh) {
  const ph = kh >> 1, pw = kw >> 1;
  const out = new Float64Array(w * h);
  for (let dy = 0; dy < kh; dy++) {
    for (let dx = 0; dx < kw; dx++) {
      const wt = kernel[dy * kw + dx];
      if (wt === 0) continue;
      for (let y = 0; y < h; y++) {
        const sy = reflectIndex(y + dy - ph, h);
        const rowBase = sy * w, outBase = y * w;
        for (let x = 0; x < w; x++)
          out[outBase + x] += wt * img[rowBase + reflectIndex(x + dx - pw, w)];
      }
    }
  }
  return out;
}

/** Sobel 3×3（返回 [gx, gy]，Float64Array(w*h)） */
function sobelXy3(gray, w, h) {
  const kx = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
  const ky = [-1, -2, -1, 0, 0, 0, 1, 2, 1];
  return [conv2dSame(gray, w, h, kx, 3, 3), conv2dSame(gray, w, h, ky, 3, 3)];
}

/** RGBA → 灰度（0.299/0.587/0.114；忽略 alpha，与原版一致） */
function rgbaToGray(image) {
  const { width: w, height: h, data } = image;
  const gray = new Float64Array(w * h);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4)
    gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  return gray;
}

// ---------- 7.1 纯 JS FFT（radix-2 + Bluestein 任意尺寸） ----------

/** 原地迭代 radix-2 复 FFT（n 为 2 的幂；inverse=true 做逆变换并除 n） */
function fftRadix2(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j |= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const ar = re[i + k], ai = im[i + k];
        const br = re[i + k + half], bi = im[i + k + half];
        const vr = br * cr - bi * ci;
        const vi = br * ci + bi * cr;
        re[i + k] = ar + vr; im[i + k] = ai + vi;
        re[i + k + half] = ar - vr; im[i + k + half] = ai - vi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/** 原地任意长度 DFT：2 的幂直接 radix-2，否则 Bluestein（chirp-z，M 点循环卷积） */
function dft1d(re, im) {
  const n = re.length;
  if (n <= 1) return;
  if ((n & (n - 1)) === 0) { fftRadix2(re, im, false); return; }
  let m = 1;
  while (m < 2 * n - 1) m <<= 1;
  const aRe = new Float64Array(m), aIm = new Float64Array(m);
  const cRe = new Float64Array(m), cIm = new Float64Array(m);
  for (let k = 0; k < n; k++) {
    // w[k] = e^{-iπk²/N}，相位按 k² mod 2N 折叠避免大角精度损失
    const q = ((k * k) % (2 * n)) * (Math.PI / n);
    const wr = Math.cos(q), wi = -Math.sin(q);
    aRe[k] = re[k] * wr - im[k] * wi;
    aIm[k] = re[k] * wi + im[k] * wr;
    cRe[k] = wr; cIm[k] = -wi; // c = conj(w)
    if (k > 0) { cRe[m - k] = wr; cIm[m - k] = -wi; }
  }
  fftRadix2(aRe, aIm, false);
  fftRadix2(cRe, cIm, false);
  for (let i = 0; i < m; i++) {
    const pr = aRe[i] * cRe[i] - aIm[i] * cIm[i];
    aIm[i] = aRe[i] * cIm[i] + aIm[i] * cRe[i];
    aRe[i] = pr;
  }
  fftRadix2(aRe, aIm, true);
  for (let k = 0; k < n; k++) {
    const q = ((k * k) % (2 * n)) * (Math.PI / n);
    const wr = Math.cos(q), wi = -Math.sin(q);
    const br = aRe[k], bi = aIm[k];
    re[k] = br * wr - bi * wi;
    im[k] = br * wi + bi * wr;
  }
}

/**
 * 2D FFT 幅度谱投影（estimate_grid_fft 用）。
 * g = 1 - log1p|F|；返回 fftshift（零频居中）后的 rowSum[h] 与 colSum[w]。
 */
function fft2dAxisSums(gray, w, h) {
  // 行方向 FFT，行谱 interleaved Float32（2048×2048 时约 33MB）
  const spec = new Float32Array(w * h * 2);
  const re = new Float64Array(w), im = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    re.set(gray.subarray(y * w, y * w + w));
    im.fill(0);
    dft1d(re, im);
    const base = y * w * 2;
    for (let x = 0; x < w; x++) { spec[base + x * 2] = re[x]; spec[base + x * 2 + 1] = im[x]; }
  }
  // 列方向 FFT，顺便累加 g 的行/列投影（minmax 归一化延后到 1D，等价原版）
  const rowSum = new Float64Array(h), colSum = new Float64Array(w);
  const cre = new Float64Array(h), cim = new Float64Array(h);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      const b = (y * w + x) * 2;
      cre[y] = spec[b]; cim[y] = spec[b + 1];
    }
    dft1d(cre, cim);
    let colAcc = 0;
    for (let fy = 0; fy < h; fy++) {
      const g = 1 - Math.log1p(Math.sqrt(cre[fy] * cre[fy] + cim[fy] * cim[fy]));
      rowSum[fy] += g;
      colAcc += g;
    }
    colSum[x] = colAcc;
  }
  // fftshift：零频从 0 搬到中心（循环左移半长）
  const shift = (arr) => {
    const n = arr.length, half = n >> 1, out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = arr[(i - half + n) % n];
    return out;
  };
  return { rowSum: shift(rowSum), colSum: shift(colSum) };
}

// ---------- 7.2 网格尺寸检测 ----------

/** 频谱投影主峰检测：中心死区外左右各取分数最高峰，返回半间距（频率 bin 数） */
function detectPeak(proj, peakWidth = 6, relThr = 0.35, minDist = 6) {
  const center = Math.floor(proj.length / 2);
  let mx = -Infinity;
  for (let i = 0; i < proj.length; i++) if (proj[i] > mx) mx = proj[i];
  if (mx < 1e-6) return null;
  const thr = mx * relThr;
  const candidates = [];
  for (let i = 1; i < proj.length - 1; i++) {
    let isPeak = true;
    for (let j = 1; j < peakWidth; j++) {
      if (i - j < 0 || i + j >= proj.length) continue;
      if (proj[i - j + 1] < proj[i - j] || proj[i + j - 1] < proj[i + j]) { isPeak = false; break; }
    }
    if (!isPeak || proj[i] < thr) continue;
    let leftClimb = 0;
    for (let k = i; k > 0; k--) {
      if (proj[k] > proj[k - 1]) leftClimb = Math.abs(proj[i] - proj[k - 1]);
      else break;
    }
    let rightFall = 0;
    for (let k = i; k < proj.length - 1; k++) {
      if (proj[k] > proj[k + 1]) rightFall = Math.abs(proj[i] - proj[k + 1]);
      else break;
    }
    candidates.push({ index: i, score: Math.max(leftClimb, rightFall) });
  }
  if (!candidates.length) return null;
  const left = candidates.filter((c) => c.index < center - minDist && c.index > center * 0.25);
  const right = candidates.filter((c) => c.index > center + minDist && c.index < center * 1.75);
  left.sort((a, b) => b.score - a.score);
  right.sort((a, b) => b.score - a.score);
  if (!left.length || !right.length) return null;
  return Math.abs(right[0].index - left[0].index) / 2;
}

/** FFT 法估计网格数（返回 {gridW, gridH} 或 null） */
function estimateGridFft(gray, w, h, peakWidth = 6) {
  const { rowSum, colSum } = fft2dAxisSums(gray, w, h);
  normalizeMinMax1d(rowSum);
  normalizeMinMax1d(colSum);
  const scaleRow = detectPeak(smooth1d(rowSum, 17), peakWidth);
  const scaleCol = detectPeak(smooth1d(colSum, 17), peakWidth);
  if (scaleRow == null || scaleCol == null || scaleCol <= 0) return null;
  return { gridW: pyRound(scaleCol), gridH: pyRound(scaleRow) };
}

/** Sobel 梯度投影：|gx| 按列求和（长度 w）、|gy| 按行求和（长度 h） */
function gradientSums(gray, w, h) {
  const [gx, gy] = sobelXy3(gray, w, h);
  const sumX = new Float64Array(w), sumY = new Float64Array(h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      sumX[x] += Math.abs(gx[row + x]);
      sumY[y] += Math.abs(gy[row + x]);
    }
  }
  return { sumX, sumY };
}

/** 梯度峰回退法：峰间距中位数 → 网格数（返回 {gridW, gridH} 或 null） */
function estimateGridGradient(gray, w, h, relThr = 0.2) {
  const { sumX, sumY } = gradientSums(gray, w, h);
  const pickPeaks = (proj) => {
    let mx = -Infinity;
    for (let i = 0; i < proj.length; i++) if (proj[i] > mx) mx = proj[i];
    const thr = relThr * mx;
    const peaks = [];
    const minInterval = 4;
    for (let i = 1; i < proj.length - 1; i++)
      if (proj[i] > proj[i - 1] && proj[i] > proj[i + 1] && proj[i] >= thr)
        if (!peaks.length || i - peaks[peaks.length - 1] >= minInterval) peaks.push(i);
    return peaks;
  };
  const medianInterval = (p) => {
    const arr = [];
    for (let i = 1; i < p.length; i++) arr.push(p[i] - p[i - 1]);
    return medianArr(arr);
  };
  const peakX = pickPeaks(sumX), peakY = pickPeaks(sumY);
  if (peakX.length < 4 || peakY.length < 4) return null;
  return { gridW: pyRound(w / medianInterval(peakX)), gridH: pyRound(h / medianInterval(peakY)) };
}

/** 网格尺寸自动检测（FFT 主检测 + 梯度峰回退 + 合理性校验），失败返回 null */
function detectGridScale(gray, w, h, { peakWidth = 6, maxRatio = 1.5, minSize = 4.0 } = {}) {
  let grid = estimateGridFft(gray, w, h, peakWidth);
  let method = "fft";
  const fallback = () => { grid = estimateGridGradient(gray, w, h); method = "gradient"; };
  if (!grid) fallback();
  else {
    const pxX = w / grid.gridW, pxY = h / grid.gridH;
    const maxPixelSize = 20.0;
    if (Math.min(pxX, pxY) < minSize || Math.max(pxX, pxY) > maxPixelSize
        || pxX / pxY > maxRatio || pxY / pxX > maxRatio) fallback();
  }
  if (!grid) return null;
  const pxX = w / grid.gridW, pxY = h / grid.gridH;
  const pixelSize = pxX / pxY > maxRatio || pxY / pxX > maxRatio
    ? Math.min(pxX, pxY) : (pxX + pxY) / 2;
  return { gridW: pyRound(w / pixelSize), gridH: pyRound(h / pixelSize), method, pixelSize };
}

// ---------- 7.3 网格线精化（吸附到 Sobel 梯度峰） ----------

/** 在 origin ± 搜索半径内找梯度投影最强局部极大，找不到回退 pyRound(origin) */
function findBestGrid(origin, rangeMin, rangeMax, gradMag, thr = 0) {
  let best = pyRound(origin);
  let mx = -Infinity;
  for (let i = 0; i < gradMag.length; i++) if (gradMag[i] > mx) mx = gradMag[i];
  if (mx < 1e-6) return best;
  const relThr = mx * thr;
  let bestVal = -Infinity;
  for (let i = -pyRound(rangeMin); i <= pyRound(rangeMax); i++) {
    const cand = pyRound(origin + i);
    if (cand <= 0 || cand >= gradMag.length - 1) continue;
    if (gradMag[cand] > gradMag[cand - 1] && gradMag[cand] > gradMag[cand + 1] && gradMag[cand] >= relThr) {
      if (gradMag[cand] > bestVal) { bestVal = gradMag[cand]; best = cand; }
    }
  }
  return best;
}

/** 从图像中心向两侧逐条吸附网格线（越界线保留负/超宽坐标，采样时裁剪） */
function refineGrids(gray, w, h, gridW, gridH, refineIntensity = 0.25) {
  const { sumX, sumY } = gradientSums(gray, w, h);
  const cellW = w / gridW, cellH = h / gridH;
  const xCoords = [], yCoords = [];

  let x = findBestGrid(w / 2, cellW, cellW, sumX);
  while (x < w + cellW / 2) {
    x = findBestGrid(x, cellW * refineIntensity, cellW * refineIntensity, sumX);
    xCoords.push(x);
    x += cellW;
  }
  x = findBestGrid(w / 2, cellW, cellW, sumX) - cellW;
  while (x > -cellW / 2) {
    x = findBestGrid(x, cellW * refineIntensity, cellW * refineIntensity, sumX);
    xCoords.push(x);
    x -= cellW;
  }

  let y = findBestGrid(h / 2, cellH, cellH, sumY);
  while (y < h + cellH / 2) {
    y = findBestGrid(y, cellH * refineIntensity, cellH * refineIntensity, sumY);
    yCoords.push(y);
    y += cellH;
  }
  y = findBestGrid(h / 2, cellH, cellH, sumY) - cellH;
  while (y > -cellH / 2) {
    y = findBestGrid(y, cellH * refineIntensity, cellH * refineIntensity, sumY);
    yCoords.push(y);
    y -= cellH;
  }

  xCoords.sort((a, b) => a - b);
  yCoords.sort((a, b) => a - b);
  return { xCoords, yCoords };
}

// ---------- 7.4 网格采样（center / median / majority） ----------

/** 网格坐标 → 像素区间 [lo, hi)，clip 到 [0, limit]，空区间补 1px */
function cellBounds(coords, i, limit) {
  let lo = Math.trunc(coords[i]), hi = Math.trunc(coords[i + 1]);
  lo = Math.max(0, Math.min(limit, lo));
  hi = Math.max(0, Math.min(limit, hi));
  if (hi <= lo) hi = Math.min(lo + 1, limit);
  return [lo, hi];
}

/** 块中心像素采样（负/越界中心 clip，防 numpy 负索引回绕） */
function ppSampleCenter(image, xCoords, yCoords) {
  const { width: w, height: h, data } = image;
  const nx = xCoords.length - 1, ny = yCoords.length - 1;
  const out = new Uint8ClampedArray(nx * ny * 4);
  const cx = new Int32Array(nx), cy = new Int32Array(ny);
  for (let i = 0; i < nx; i++)
    cx[i] = Math.max(0, Math.min(w - 1, Math.trunc((xCoords[i + 1] + xCoords[i]) * 0.5)));
  for (let j = 0; j < ny; j++)
    cy[j] = Math.max(0, Math.min(h - 1, Math.trunc((yCoords[j + 1] + yCoords[j]) * 0.5)));
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const s = (cy[j] * w + cx[i]) * 4;
      out.set(data.subarray(s, s + 4), (j * nx + i) * 4);
    }
  return { width: nx, height: ny, data: out };
}

/** 块内逐通道中位数采样（RGBA 四通道独立） */
function ppSampleMedian(image, xCoords, yCoords) {
  const { width: w, height: h, data } = image;
  const nx = xCoords.length - 1, ny = yCoords.length - 1;
  const out = new Uint8ClampedArray(nx * ny * 4);
  const chan = [[], [], [], []];
  for (let j = 0; j < ny; j++) {
    const [y0, y1] = cellBounds(yCoords, j, h);
    for (let i = 0; i < nx; i++) {
      const [x0, x1] = cellBounds(xCoords, i, w);
      const n = (y1 - y0) * (x1 - x0);
      if (n === 0) continue; // 空块保持 0（透明）
      for (let c = 0; c < 4; c++) chan[c].length = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const p = (yy * w + xx) * 4;
          chan[0].push(data[p]); chan[1].push(data[p + 1]);
          chan[2].push(data[p + 2]); chan[3].push(data[p + 3]);
        }
      const o = (j * nx + i) * 4;
      for (let c = 0; c < 4; c++) out[o + c] = pyRound(medianArr(chan[c]));
    }
  }
  return { width: nx, height: ny, data: out };
}

/** mulberry32 确定性 PRNG（替代 numpy default_rng，仅影响随机下采样顺序） */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cellDist2(cell, s, v) {
  let d = 0;
  for (let c = 0; c < 4; c++) { const t = cell[s * 4 + c] - v[c]; d += t * t; }
  return d;
}

/** 块内 2-means 多数簇采样（noCV2 版算法：首样本 + 最远样本初始化，Lloyd 迭代） */
function ppSampleMajority(image, xCoords, yCoords, { maxSamples = 128, iters = 6, seed = 0 } = {}) {
  const { width: w, height: h, data } = image;
  const nx = xCoords.length - 1, ny = yCoords.length - 1;
  const out = new Uint8ClampedArray(nx * ny * 4);
  const rand = mulberry32(seed);
  for (let j = 0; j < ny; j++) {
    const [y0, y1] = cellBounds(yCoords, j, h);
    for (let i = 0; i < nx; i++) {
      const [x0, x1] = cellBounds(xCoords, i, w);
      const cellW = x1 - x0, cellH = y1 - y0;
      const o = (j * nx + i) * 4;
      const n = cellW * cellH;
      if (n === 0) continue;
      // 收集块内像素（float RGBA 向量），超过 maxSamples 时随机下采样
      const cnt = Math.min(n, maxSamples);
      const cell = new Float64Array(cnt * 4);
      for (let s = 0; s < cnt; s++) {
        let idx = s;
        if (n > maxSamples) idx = Math.min(n - 1, Math.floor(rand() * n));
        const yy = y0 + Math.floor(idx / cellW), xx = x0 + (idx % cellW);
        const p = (yy * w + xx) * 4;
        cell[s * 4] = data[p]; cell[s * 4 + 1] = data[p + 1];
        cell[s * 4 + 2] = data[p + 2]; cell[s * 4 + 3] = data[p + 3];
      }
      // 初始中心：c0 = 首样本，c1 = 离 c0 最远的样本
      const c0 = [cell[0], cell[1], cell[2], cell[3]];
      let c1 = [cell[0], cell[1], cell[2], cell[3]];
      let far = -1;
      for (let s = 0; s < cnt; s++) {
        const d = cellDist2(cell, s, c0);
        if (d > far) { far = d; c1 = [cell[s * 4], cell[s * 4 + 1], cell[s * 4 + 2], cell[s * 4 + 3]]; }
      }
      // Lloyd 2-means；输出成员较多的簇中心
      let n1 = 0;
      for (let it = 0; it < iters; it++) {
        const s0 = [0, 0, 0, 0], s1 = [0, 0, 0, 0];
        n1 = 0;
        for (let s = 0; s < cnt; s++) {
          if (cellDist2(cell, s, c1) < cellDist2(cell, s, c0)) {
            n1++;
            for (let c = 0; c < 4; c++) s1[c] += cell[s * 4 + c];
          } else {
            for (let c = 0; c < 4; c++) s0[c] += cell[s * 4 + c];
          }
        }
        const n0 = cnt - n1;
        if (n0) for (let c = 0; c < 4; c++) c0[c] = s0[c] / n0;
        if (n1) for (let c = 0; c < 4; c++) c1[c] = s1[c] / n1;
      }
      const win = n1 >= cnt - n1 ? c1 : c0;
      for (let c = 0; c < 4; c++) out[o + c] = pyRound(win[c]);
    }
  }
  return { width: nx, height: ny, data: out };
}

// ---------- 7.5 主流程 + 画布节点适配 ----------

function dropLastCol(img) {
  const { width: w, height: h, data } = img;
  const nw = w - 1, out = new Uint8ClampedArray(nw * h * 4);
  for (let y = 0; y < h; y++)
    out.set(data.subarray(y * w * 4, y * w * 4 + nw * 4), y * nw * 4);
  return { width: nw, height: h, data: out };
}

function dupFirstRow(img) {
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(w * (h + 1) * 4);
  out.set(data.subarray(0, w * 4), 0);
  out.set(data, w * 4);
  return { width: w, height: h + 1, data: out };
}

function dropLastRow(img) {
  const { width: w, height: h, data } = img;
  return { width: w, height: h - 1, data: new Uint8ClampedArray(data.subarray(0, w * (h - 1) * 4)) };
}

function dupFirstCol(img) {
  const { width: w, height: h, data } = img;
  const nw = w + 1, out = new Uint8ClampedArray(nw * h * 4);
  for (let y = 0; y < h; y++) {
    out.set(data.subarray(y * w * 4, y * w * 4 + 4), y * nw * 4);
    out.set(data.subarray(y * w * 4, (y + 1) * w * 4), y * nw * 4 + 4);
  }
  return { width: nw, height: h, data: out };
}

/**
 * Perfect Pixel 核心（get_perfect_pixel 移植）。
 * @param {{width:number,height:number,data:Uint8ClampedArray}} image RGBA 输入（推荐 512~1024）
 * @param {object} [opts]
 *   sampleMethod "center"|"median"|"majority"（默认 center）
 *   gridSize     [w,h] 手动指定网格（默认自动检测）
 *   minSize      最小像素块尺寸（默认 4）
 *   peakWidth    峰检测宽度（默认 6）
 *   refineIntensity 网格线精化幅度 0~0.5（默认 0.25）
 *   fixSquare    检测结果近方（差 1）时强制方形（默认 true）
 * @returns {{image:{width,height,data},width,height,detectedGrid:{width,height},method,pixelSize}}
 */
function getPerfectPixel(image, opts = {}) {
  const { width: w, height: h } = image;
  const sampleMethod = ["majority", "median", "center"].includes(opts.sampleMethod)
    ? opts.sampleMethod : "center";
  const refineIntensity = Number.isFinite(Number(opts.refineIntensity)) ? Number(opts.refineIntensity) : 0.25;

  const gray = rgbaToGray(image);
  let grid, method = "manual", pixelSize = null;
  if (Array.isArray(opts.gridSize) && opts.gridSize.length === 2) {
    grid = { gridW: pyRound(opts.gridSize[0]), gridH: pyRound(opts.gridSize[1]) };
  } else {
    grid = detectGridScale(gray, w, h, {
      peakWidth: Number.isFinite(Number(opts.peakWidth)) ? Number(opts.peakWidth) : 6,
      maxRatio: 1.5,
      minSize: Number.isFinite(Number(opts.minSize)) ? Number(opts.minSize) : 4.0,
    });
    if (!grid)
      throw new Error("Perfect Pixel：网格尺寸检测失败（图片可能没有明显像素网格，可尝试手动指定网格）");
    method = grid.method;
    pixelSize = grid.pixelSize;
  }

  const { xCoords, yCoords } = refineGrids(gray, w, h, grid.gridW, grid.gridH, refineIntensity);
  let scaled = sampleMethod === "majority"
    ? ppSampleMajority(image, xCoords, yCoords)
    : sampleMethod === "median"
      ? ppSampleMedian(image, xCoords, yCoords)
      : ppSampleCenter(image, xCoords, yCoords);

  // 方形修正：两维差 1 时对齐（奇数删尾、偶数复制首行/列）
  const refinedX = xCoords.length - 1, refinedY = yCoords.length - 1;
  if (opts.fixSquare !== false && Math.abs(refinedX - refinedY) === 1) {
    if (refinedX > refinedY)
      scaled = refinedX % 2 === 1 ? dropLastCol(scaled) : dupFirstRow(scaled);
    else
      scaled = refinedY % 2 === 1 ? dropLastRow(scaled) : dupFirstCol(scaled);
  }

  return {
    image: scaled,
    width: scaled.width,
    height: scaled.height,
    detectedGrid: { width: grid.gridW, height: grid.gridH },
    method,
    pixelSize,
  };
}

/**
 * Perfect Pixel 自动网格对齐（画布节点入口）。
 * @param {ImageData} imageData 输入图（像素风格，网格无需对齐）
 * @param {object} params
 *   gridW/gridH: 手动网格数（0=自动检测）；sampleMethod: 'center'|'median'|'majority'
 *   refineIntensity: 0~0.5；fixSquare: bool；exportScale: 1|2|4|8
 * @returns {Promise<{image:ImageData,width,height,gridWidth,gridHeight,method}>}
 */
export async function perfectPixel(imageData, params = {}) {
  if (!imageData) throw new Error("Perfect Pixel 网格对齐需要输入图");
  const gridW = Math.round(Number(params.gridW) || 0);
  const gridH = Math.round(Number(params.gridH) || 0);
  const result = getPerfectPixel(
    { width: imageData.width, height: imageData.height, data: imageData.data },
    {
      sampleMethod: params.sampleMethod,
      gridSize: gridW > 0 && gridH > 0 ? [gridW, gridH] : undefined,
      minSize: params.minSize,
      peakWidth: params.peakWidth,
      refineIntensity: params.refineIntensity,
      fixSquare: params.fixSquare !== false,
    },
  );

  let out = result.image;
  const exportScale = Math.max(1, Math.round(Number(params.exportScale) || 1));
  if (exportScale > 1) out = upscaleNearest(out, exportScale);

  return {
    image: new ImageData(new Uint8ClampedArray(out.data), out.width, out.height),
    width: result.width,
    height: result.height,
    gridWidth: result.detectedGrid.width,
    gridHeight: result.detectedGrid.height,
    method: result.method,
  };
}
