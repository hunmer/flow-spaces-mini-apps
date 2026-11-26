export interface BackgroundRemovalOptions {
  /** Color distance tolerance (10 - 90, default 36) */
  tolerance?: number;
  /** Soft edge feathering radius in pixels (0 - 6, default 2) */
  feather?: number;
}

interface ColorCluster {
  r: number;
  g: number;
  b: number;
  count: number;
}

function perceptualColorDistSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  // Compuphase human-perception weighted RGB distance squared
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const weightR = 2 + rMean / 256;
  const weightG = 4.0;
  const weightB = 2 + (255 - rMean) / 256;
  return (weightR * dr * dr + weightG * dg * dg + weightB * db * db) / 9;
}

function extractBorderClusters(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  k: number = 4
): ColorCluster[] {
  const samples: Array<[number, number, number]> = [];
  const stepX = Math.max(1, Math.floor(width / 64));
  const stepY = Math.max(1, Math.floor(height / 64));
  const band = Math.max(1, Math.min(4, Math.floor(Math.min(width, height) * 0.02)));

  const pushPixel = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    if (data[idx + 3] > 20) {
      samples.push([data[idx], data[idx + 1], data[idx + 2]]);
    }
  };

  for (let x = 0; x < width; x += stepX) {
    for (let b = 0; b < band; b++) {
      pushPixel(x, b);
      pushPixel(x, height - 1 - b);
    }
  }
  for (let y = 0; y < height; y += stepY) {
    for (let b = 0; b < band; b++) {
      pushPixel(b, y);
      pushPixel(width - 1 - b, y);
    }
  }

  if (samples.length === 0) {
    return [{ r: 255, g: 255, b: 255, count: 1 }];
  }

  const clusterCount = Math.min(k, samples.length);
  const clusters: ColorCluster[] = [];
  for (let i = 0; i < clusterCount; i++) {
    const sampleIdx = Math.floor((i * samples.length) / clusterCount);
    const [r, g, b] = samples[sampleIdx];
    clusters.push({ r, g, b, count: 1 });
  }

  // Run 6 iterations of K-means on border pixels
  for (let iter = 0; iter < 6; iter++) {
    const sums = clusters.map(() => ({ r: 0, g: 0, b: 0, count: 0 }));
    for (let i = 0; i < samples.length; i++) {
      const [sr, sg, sb] = samples[i];
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let c = 0; c < clusters.length; c++) {
        const d = perceptualColorDistSq(
          sr,
          sg,
          sb,
          clusters[c].r,
          clusters[c].g,
          clusters[c].b
        );
        if (d < bestDist) {
          bestDist = d;
          bestIdx = c;
        }
      }
      sums[bestIdx].r += sr;
      sums[bestIdx].g += sg;
      sums[bestIdx].b += sb;
      sums[bestIdx].count += 1;
    }

    for (let c = 0; c < clusters.length; c++) {
      if (sums[c].count > 0) {
        clusters[c] = {
          r: sums[c].r / sums[c].count,
          g: sums[c].g / sums[c].count,
          b: sums[c].b / sums[c].count,
          count: sums[c].count,
        };
      }
    }
  }

  // Filter out tiny outlier clusters (< 6% of border samples) so a subject touching one edge doesn't eat the subject
  const minClusterSamples = Math.max(1, samples.length * 0.06);
  const dominant = clusters.filter((c) => c.count >= minClusterSamples);
  return dominant.length > 0 ? dominant : [clusters[0]];
}

/**
 * Pure pixel-buffer foreground segmentation & alpha matting.
 * Uses border K-means background modeling + gradient-stopped flood fill
 * + soft transition ramp + boundary color decontamination.
 */
export function removeBackgroundFromImageData(
  input: Uint8ClampedArray,
  width: number,
  height: number,
  options: BackgroundRemovalOptions = {}
): Uint8ClampedArray {
  const tolerance = options.tolerance ?? 38;
  const feather = options.feather ?? 2;
  const total = width * height;
  const out = new Uint8ClampedArray(input);

  if (width < 4 || height < 4) {
    return out;
  }

  const clusters = extractBorderClusters(input, width, height, 4);
  const hardDistSq = tolerance * tolerance;
  const softDistSq = (tolerance * 1.48) * (tolerance * 1.48);

  // Compute minimum perceptual distance to background clusters for every pixel
  const bgDistSq = new Float32Array(total);
  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    const r = input[idx];
    const g = input[idx + 1];
    const b = input[idx + 2];
    let minD = Infinity;
    for (let c = 0; c < clusters.length; c++) {
      const d = perceptualColorDistSq(r, g, b, clusters[c].r, clusters[c].g, clusters[c].b);
      if (d < minD) minD = d;
    }
    bgDistSq[p] = minD;
  }

  // Edge-stopping flood fill from all 4 image borders
  // 0 = unvisited/foreground, 1 = connected background
  const bgMask = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    const p = y * width + x;
    if (bgMask[p] === 0 && (bgDistSq[p] <= hardDistSq || input[p * 4 + 3] < 20)) {
      bgMask[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  const stepJumpLimitSq = Math.max(225, (tolerance * 0.72) * (tolerance * 0.72));

  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % width;
    const cy = (curr - cx) / width;
    const cIdx = curr * 4;
    const cr = input[cIdx];
    const cg = input[cIdx + 1];
    const cb = input[cIdx + 2];

    const checkNeighbor = (nx: number, ny: number) => {
      const np = ny * width + nx;
      if (bgMask[np] !== 0) return;
      const nIdx = np * 4;
      if (input[nIdx + 3] < 20) {
        bgMask[np] = 1;
        queue[tail++] = np;
        return;
      }
      if (bgDistSq[np] > hardDistSq) return;

      // Neighbor-to-neighbor gradient barrier check prevents leaking across subtle edges
      const stepDist = perceptualColorDistSq(
        cr,
        cg,
        cb,
        input[nIdx],
        input[nIdx + 1],
        input[nIdx + 2]
      );
      if (stepDist <= stepJumpLimitSq) {
        bgMask[np] = 1;
        queue[tail++] = np;
      }
    };

    if (cx > 0) checkNeighbor(cx - 1, cy);
    if (cx < width - 1) checkNeighbor(cx + 1, cy);
    if (cy > 0) checkNeighbor(cx, cy - 1);
    if (cy < height - 1) checkNeighbor(cx, cy + 1);
  }

  // Secondary pass: detect enclosed background apertures (e.g. mug/vase handle loops, gaps between stems)
  // Only removes interior pockets that strictly match border background clusters AND exceed minApertureArea,
  // preserving small specular highlights or eyes inside subjects.
  const apertureDistSq = (tolerance * 0.42) * (tolerance * 0.42);
  const minApertureArea = Math.max(28, Math.round(total * 0.0005));
  const visitedInterior = new Uint8Array(total);
  const componentBuf: number[] = [];

  for (let p = 0; p < total; p++) {
    if (bgMask[p] === 1 || visitedInterior[p] === 1) continue;
    if (bgDistSq[p] > apertureDistSq) continue;

    componentBuf.length = 0;
    visitedInterior[p] = 1;
    componentBuf.push(p);
    let idxHead = 0;

    while (idxHead < componentBuf.length) {
      const curr = componentBuf[idxHead++];
      const cx = curr % width;
      const cy = (curr - cx) / width;

      const tryInterior = (nx: number, ny: number) => {
        const np = ny * width + nx;
        if (bgMask[np] === 1 || visitedInterior[np] === 1) return;
        if (bgDistSq[np] <= apertureDistSq) {
          visitedInterior[np] = 1;
          componentBuf.push(np);
        }
      };

      if (cx > 0) tryInterior(cx - 1, cy);
      if (cx < width - 1) tryInterior(cx + 1, cy);
      if (cy > 0) tryInterior(cx, cy - 1);
      if (cy < height - 1) tryInterior(cx, cy + 1);
    }

    if (componentBuf.length >= minApertureArea) {
      for (let i = 0; i < componentBuf.length; i++) {
        bgMask[componentBuf[i]] = 1;
      }
    }
  }

  // Compute continuous alpha map (0..255)
  const alphaMap = new Float32Array(total);
  for (let p = 0; p < total; p++) {
    const origAlpha = input[p * 4 + 3];
    if (bgMask[p] === 1) {
      alphaMap[p] = 0;
    } else {
      alphaMap[p] = origAlpha;
    }
  }

  // Boundary alpha ramp & color decontamination on foreground pixels adjacent to background
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      if (bgMask[p] === 1) continue;

      const touchesBg =
        bgMask[p - 1] === 1 ||
        bgMask[p + 1] === 1 ||
        bgMask[p - width] === 1 ||
        bgMask[p + width] === 1 ||
        bgMask[p - width - 1] === 1 ||
        bgMask[p - width + 1] === 1 ||
        bgMask[p + width - 1] === 1 ||
        bgMask[p + width + 1] === 1;

      if (touchesBg) {
        const dSq = bgDistSq[p];
        if (dSq < softDistSq) {
          const t = Math.max(
            0.08,
            Math.min(1, (Math.sqrt(dSq) - tolerance * 0.55) / (tolerance * 0.93))
          );
          alphaMap[p] = alphaMap[p] * t;

          // Subtle foreground color decontamination against nearest background cluster
          const idx = p * 4;
          let nearest = clusters[0];
          let minD = Infinity;
          for (const c of clusters) {
            const d = perceptualColorDistSq(
              input[idx],
              input[idx + 1],
              input[idx + 2],
              c.r,
              c.g,
              c.b
            );
            if (d < minD) {
              minD = d;
              nearest = c;
            }
          }
          const invT = Math.max(0.35, t);
          out[idx] = Math.max(0, Math.min(255, Math.round((input[idx] - (1 - invT) * nearest.r) / invT)));
          out[idx + 1] = Math.max(0, Math.min(255, Math.round((input[idx + 1] - (1 - invT) * nearest.g) / invT)));
          out[idx + 2] = Math.max(0, Math.min(255, Math.round((input[idx + 2] - (1 - invT) * nearest.b) / invT)));
        }
      }
    }
  }

  // Optional soft edge feathering pass strictly on boundary band
  if (feather > 0) {
    const tempAlpha = new Float32Array(alphaMap);
    const passes = Math.min(3, Math.round(feather));
    for (let pass = 0; pass < passes; pass++) {
      for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          const p = y * width + x;
          const center = tempAlpha[p];
          // Only smooth edges where alpha transitions occur
          const nSum =
            tempAlpha[p - 1] +
            tempAlpha[p + 1] +
            tempAlpha[p - width] +
            tempAlpha[p + width];
          if (center > 0 && nSum < 1000) {
            alphaMap[p] = center * 0.55 + (nSum * 0.25) * 0.45;
          }
        }
      }
      tempAlpha.set(alphaMap);
    }
  }

  for (let p = 0; p < total; p++) {
    out[p * 4 + 3] = Math.max(0, Math.min(255, Math.round(alphaMap[p])));
  }

  return out;
}

/**
 * Browser async service: loads an image DataURL/URL, runs foreground segmentation,
 * and returns a transparent PNG DataURL.
 */
export async function removeImageBackground(
  imageSrc: string,
  options: BackgroundRemovalOptions = {}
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

        // Yield one animation frame so UI loading state renders smoothly
        requestAnimationFrame(() => {
          try {
            const segmented = removeBackgroundFromImageData(
              imageData.data,
              w,
              h,
              options
            );
            const outputData = new ImageData(new Uint8ClampedArray(segmented), w, h);
            ctx.putImageData(outputData, 0, 0);
            resolve(canvas.toDataURL('image/png'));
          } catch (err) {
            reject(err);
          }
        });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('图片加载失败，无法执行抠图'));
    img.src = imageSrc;
  });
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return {
      r: Number.isNaN(r) ? 0 : r,
      g: Number.isNaN(g) ? 255 : g,
      b: Number.isNaN(b) ? 0 : b,
    };
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return {
    r: Number.isNaN(r) ? 0 : r,
    g: Number.isNaN(g) ? 255 : g,
    b: Number.isNaN(b) ? 0 : b,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${clampByte(r)}${clampByte(g)}${clampByte(b)}`.toUpperCase();
}

/**
 * Pure pixel-buffer color-pick / chroma-key matting (default Green Screen #00FF00).
 * Combines YCbCr chroma distance (for saturated backdrops like green/blue screen)
 * with perceptual RGB distance, smooth alpha ramp, feathering, and color-spill suppression.
 */
export function removeColorFromImageData(
  input: Uint8ClampedArray,
  width: number,
  height: number,
  targetHex: string = '#00FF00',
  options: BackgroundRemovalOptions = {}
): Uint8ClampedArray {
  const tolerance = options.tolerance ?? 42;
  const feather = options.feather ?? 2;
  const total = width * height;
  const out = new Uint8ClampedArray(input);

  if (width < 1 || height < 1) {
    return out;
  }

  const { r: kr, g: kg, b: kb } = hexToRgb(targetHex);
  const keySaturation = Math.max(kr, kg, kb) - Math.min(kr, kg, kb);
  const isChromaScreen = keySaturation >= 50;
  const isGreenScreen = kg > kr + 35 && kg > kb + 35;

  const kCb = -0.168736 * kr - 0.331264 * kg + 0.5 * kb;
  const kCr = 0.5 * kr - 0.418688 * kg - 0.081312 * kb;

  const hardTol = Math.max(4, tolerance);
  const softTol = Math.max(hardTol + 6, tolerance * 1.55 + feather * 3.5);

  const alphaMap = new Float32Array(total);

  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    const origAlpha = input[idx + 3];
    if (origAlpha === 0) {
      alphaMap[p] = 0;
      continue;
    }

    const r = input[idx];
    const g = input[idx + 1];
    const b = input[idx + 2];

    const rgbDist = Math.sqrt(perceptualColorDistSq(r, g, b, kr, kg, kb));
    let effectiveDist = rgbDist;

    if (isChromaScreen) {
      const cb = -0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
      const chromaDist = Math.hypot(cb - kCb, cr - kCr) * 1.05;
      effectiveDist = chromaDist * 0.72 + rgbDist * 0.28;

      // Handle anti-aliased dark boundary pixels mixed with green screen
      if (isGreenScreen && g > Math.max(r, b) + 16) {
        const keyExcess = Math.max(1, kg - Math.max(kr, kb));
        const pixExcess = g - Math.max(r, b);
        const spillRatio = Math.min(1, pixExcess / keyExcess);
        const spillDist = (1 - spillRatio) * (hardTol * 1.65);
        effectiveDist = Math.min(effectiveDist, spillDist);
      }
    }

    if (effectiveDist <= hardTol) {
      alphaMap[p] = 0;
    } else if (effectiveDist < softTol) {
      const linearT = (effectiveDist - hardTol) / (softTol - hardTol);
      const smoothT = linearT * linearT * (3 - 2 * linearT);
      alphaMap[p] = origAlpha * smoothT;

      // Unmix target key color on semi-transparent boundary pixels
      const invT = Math.max(0.35, smoothT);
      let nextR = Math.max(0, Math.min(255, Math.round((r - (1 - invT) * kr) / invT)));
      let nextG = Math.max(0, Math.min(255, Math.round((g - (1 - invT) * kg) / invT)));
      let nextB = Math.max(0, Math.min(255, Math.round((b - (1 - invT) * kb) / invT)));

      if (isGreenScreen && nextG > Math.max(nextR, nextB)) {
        nextG = Math.max(nextR, nextB);
      }

      out[idx] = nextR;
      out[idx + 1] = nextG;
      out[idx + 2] = nextB;
    } else {
      alphaMap[p] = origAlpha;
      // Subtle spill suppression on near-edge pixels for green screen
      if (isGreenScreen && effectiveDist < softTol * 1.35 && g > Math.max(r, b) + 8) {
        out[idx + 1] = Math.max(r, b);
      }
    }
  }

  if (feather > 0 && width >= 4 && height >= 4) {
    const tempAlpha = new Float32Array(alphaMap);
    const passes = Math.min(3, Math.round(feather));
    for (let pass = 0; pass < passes; pass++) {
      for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          const p = y * width + x;
          const center = tempAlpha[p];
          const nSum =
            tempAlpha[p - 1] +
            tempAlpha[p + 1] +
            tempAlpha[p - width] +
            tempAlpha[p + width];
          if (center > 0 && nSum < 1000) {
            alphaMap[p] = center * 0.55 + nSum * 0.25 * 0.45;
          }
        }
      }
      tempAlpha.set(alphaMap);
    }
  }

  for (let p = 0; p < total; p++) {
    out[p * 4 + 3] = Math.max(0, Math.min(255, Math.round(alphaMap[p])));
  }

  return out;
}

/**
 * Browser async service: loads an image DataURL/URL, runs color-pick / chroma-key
 * matting against `targetHex`, and returns a transparent PNG DataURL.
 */
export async function removeImageColorKey(
  imageSrc: string,
  targetHex: string = '#00FF00',
  options: BackgroundRemovalOptions = {}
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

        requestAnimationFrame(() => {
          try {
            const keyed = removeColorFromImageData(
              imageData.data,
              w,
              h,
              targetHex,
              options
            );
            const outputData = new ImageData(new Uint8ClampedArray(keyed), w, h);
            ctx.putImageData(outputData, 0, 0);
            resolve(canvas.toDataURL('image/png'));
          } catch (err) {
            reject(err);
          }
        });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('图片加载失败，无法执行吸色抠图'));
    img.src = imageSrc;
  });
}
