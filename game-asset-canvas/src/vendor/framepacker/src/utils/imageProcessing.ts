import { CurvePoint, FrameEditParams } from '../types/FrameStudio';

export function buildBrightnessContrastLut(brightness: number, contrast: number): Uint8Array {
  const lut = new Uint8Array(256);
  const cFactor = (contrast + 100) / 100;
  const bOffset = (brightness / 100) * 0.5;
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    const out = (v - 0.5) * cFactor + 0.5 + bOffset;
    lut[i] = Math.max(0, Math.min(255, Math.round(out * 255)));
  }
  return lut;
}

export function buildLevelsLut(
  inBlack: number,
  inWhite: number,
  gamma: number,
  outBlack: number,
  outWhite: number
): Uint8Array {
  const lut = new Uint8Array(256);
  const range = Math.max(1, inWhite - inBlack);
  const invGamma = 1 / Math.max(0.1, gamma);
  const outRange = outWhite - outBlack;
  for (let i = 0; i < 256; i++) {
    const norm = Math.max(0, Math.min(1, (i - inBlack) / range));
    const gammaCorrected = Math.pow(norm, invGamma);
    const out = outBlack + gammaCorrected * outRange;
    lut[i] = Math.max(0, Math.min(255, Math.round(out)));
  }
  return lut;
}

export function buildCurveLut(points: CurvePoint[]): Uint8Array {
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const lut = new Uint8Array(256);
  if (sorted.length < 2) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    let y = x;
    if (x <= sorted[0].x) {
      y = sorted[0].y;
    } else if (x >= sorted[sorted.length - 1].x) {
      y = sorted[sorted.length - 1].y;
    } else {
      for (let p = 0; p < sorted.length - 1; p++) {
        const p0 = sorted[p];
        const p1 = sorted[p + 1];
        if (x >= p0.x && x <= p1.x) {
          const t = p1.x === p0.x ? 0 : (x - p0.x) / (p1.x - p0.x);
          y = p0.y + t * (p1.y - p0.y);
          break;
        }
      }
    }
    lut[i] = Math.max(0, Math.min(255, Math.round(y * 255)));
  }
  return lut;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hue2rgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const gray = Math.round(l * 255);
    return [gray, gray, gray];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

export function applyPixelAdjustments(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  params: FrameEditParams
): void {
  const hasBC = params.brightness !== 0 || params.contrast !== 0;
  const hasLevels =
    params.levelsBlack !== 0 ||
    params.levelsWhite !== 255 ||
    params.levelsGamma !== 1 ||
    params.levelsOutBlack !== 0 ||
    params.levelsOutWhite !== 255;
  const hasCurve = params.curvePoints.some((pt) => Math.abs(pt.x - pt.y) > 0.005);
  const hasHsl = params.hue !== 0 || params.saturation !== 0 || params.lightness !== 0;

  const bcLut = hasBC ? buildBrightnessContrastLut(params.brightness, params.contrast) : null;
  const lvlLut = hasLevels
    ? buildLevelsLut(
        params.levelsBlack,
        params.levelsWhite,
        params.levelsGamma,
        params.levelsOutBlack,
        params.levelsOutWhite
      )
    : null;
  const curveLut = hasCurve ? buildCurveLut(params.curvePoints) : null;

  const [keyR, keyG, keyB] = params.chromaEnabled ? hexToRgb(params.chromaColor) : [0, 0, 0];
  const maxDist = Math.max(1, (params.chromaTolerance / 100) * 442);
  const featherDist = Math.max(1, maxDist * (1 + params.chromaFeather * 0.12));
  const spillStrength = params.chromaSpill / 100;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];
    let a = data[i + 3];

    if (params.chromaEnabled && a > 0) {
      const dr = r - keyR;
      const dg = g - keyG;
      const db = b - keyB;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist <= maxDist) {
        a = 0;
      } else if (dist < featherDist) {
        const ratio = (dist - maxDist) / (featherDist - maxDist);
        a = Math.round(a * ratio);
      }

      if (a > 0 && a <= params.chromaAlphaLow) {
        a = 0;
      } else if (a >= params.chromaAlphaHigh) {
        a = 255;
      }

      if (a > 0 && spillStrength > 0) {
        // Despill dominant key channel relative to average of other two channels
        if (keyG >= keyR && keyG >= keyB) {
          const avg = (r + b) * 0.5;
          if (g > avg) g = Math.round(g - (g - avg) * spillStrength);
        } else if (keyB >= keyR && keyB >= keyG) {
          const avg = (r + g) * 0.5;
          if (b > avg) b = Math.round(b - (b - avg) * spillStrength);
        } else {
          const avg = (g + b) * 0.5;
          if (r > avg) r = Math.round(r - (r - avg) * spillStrength);
        }
      }
    }

    if (bcLut) {
      r = bcLut[r];
      g = bcLut[g];
      b = bcLut[b];
    }
    if (lvlLut) {
      r = lvlLut[r];
      g = lvlLut[g];
      b = lvlLut[b];
    }
    if (curveLut) {
      r = curveLut[r];
      g = curveLut[g];
      b = curveLut[b];
    }
    if (hasHsl) {
      let [h, s, l] = rgbToHsl(r, g, b);
      h = (h + params.hue / 360 + 1) % 1;
      s = Math.max(0, Math.min(1, s + params.saturation / 100));
      l = Math.max(0, Math.min(1, l + (params.lightness / 100) * 0.5));
      [r, g, b] = hslToRgb(h, s, l);
    }

    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }

  if (params.sharpenAmount > 0 && width > 2 && height > 2) {
    const copy = new Uint8ClampedArray(data);
    const amount = params.sharpenAmount / 50;
    const thresh = params.sharpenThreshold;
    const step = Math.max(1, Math.round(params.sharpenRadius));
    for (let y = step; y < height - step; y++) {
      for (let x = step; x < width - step; x++) {
        const idx = (y * width + x) * 4;
        if (copy[idx + 3] === 0) continue;
        const up = ((y - step) * width + x) * 4;
        const down = ((y + step) * width + x) * 4;
        const left = (y * width + (x - step)) * 4;
        const right = (y * width + (x + step)) * 4;
        for (let c = 0; c < 3; c++) {
          const blur = (copy[up + c] + copy[down + c] + copy[left + c] + copy[right + c]) * 0.25;
          const diff = copy[idx + c] - blur;
          if (Math.abs(diff) >= thresh) {
            data[idx + c] = Math.max(0, Math.min(255, Math.round(copy[idx + c] + diff * amount)));
          }
        }
      }
    }
  }
}

export interface SpriteSheetLayout {
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  padding: number;
  totalWidth: number;
  totalHeight: number;
  positions: Array<{ x: number; y: number }>;
}

export function calculateSpriteLayout(
  frameCount: number,
  cellWidth: number,
  cellHeight: number,
  columns: number,
  padding: number
): SpriteSheetLayout {
  const safeCount = Math.max(0, frameCount);
  const safeCols = Math.max(1, Math.min(Math.max(1, safeCount), Math.round(columns)));
  const rows = safeCount === 0 ? 0 : Math.ceil(safeCount / safeCols);
  const safePad = Math.max(0, Math.round(padding));
  const totalWidth = safeCols * cellWidth + Math.max(0, safeCols - 1) * safePad;
  const totalHeight = rows * cellHeight + Math.max(0, rows - 1) * safePad;
  const positions: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < safeCount; i++) {
    const col = i % safeCols;
    const row = Math.floor(i / safeCols);
    positions.push({
      x: col * (cellWidth + safePad),
      y: row * (cellHeight + safePad),
    });
  }

  return {
    columns: safeCols,
    rows,
    cellWidth,
    cellHeight,
    padding: safePad,
    totalWidth,
    totalHeight,
    positions,
  };
}

// IEEE 802.3 CRC32 table for APNG chunk generation
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

interface ParsedPngChunks {
  ihdr: Uint8Array;
  width: number;
  height: number;
  idatParts: Uint8Array[];
}

function extractPngChunks(buffer: Uint8Array): ParsedPngChunks {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let offset = 8; // skip 8-byte PNG signature
  let ihdr: Uint8Array = new Uint8Array(0);
  let width = 0;
  let height = 0;
  const idatParts: Uint8Array[] = [];

  while (offset + 8 <= buffer.length) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      buffer[offset + 4],
      buffer[offset + 5],
      buffer[offset + 6],
      buffer[offset + 7]
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > buffer.length) break;
    const chunkData = buffer.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      ihdr = chunkData;
      const ihdrView = new DataView(chunkData.buffer, chunkData.byteOffset, chunkData.byteLength);
      width = ihdrView.getUint32(0, false);
      height = ihdrView.getUint32(4, false);
    } else if (type === 'IDAT') {
      idatParts.push(chunkData);
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  return { ihdr, width, height, idatParts };
}

/**
 * Pure lossless APNG encoder combining equal-dimension PNG frame buffers.
 */
export function buildApngFromPngBuffers(pngBuffers: Uint8Array[], fps: number): Uint8Array {
  if (pngBuffers.length === 0) return new Uint8Array(0);
  if (pngBuffers.length === 1) return pngBuffers[0];

  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parsed = pngBuffers.map(extractPngChunks);
  const first = parsed[0];
  const delayNum = 1000;
  const delayDen = Math.max(1, Math.round(fps)) * 1000;
  // Simplify ratio: 1 / fps
  const dNum = 1;
  const dDen = Math.max(1, Math.min(60, Math.round(fps)));
  void delayNum;
  void delayDen;

  const chunks: Uint8Array[] = [signature];
  chunks.push(makePngChunk('IHDR', first.ihdr));

  // acTL: num_frames (4 bytes), num_plays (4 bytes, 0 = infinite loop)
  const actl = new Uint8Array(8);
  const actlView = new DataView(actl.buffer);
  actlView.setUint32(0, parsed.length, false);
  actlView.setUint32(4, 0, false);
  chunks.push(makePngChunk('acTL', actl));

  let seq = 0;

  const pushFctl = (w: number, h: number) => {
    const fctl = new Uint8Array(26);
    const v = new DataView(fctl.buffer);
    v.setUint32(0, seq++, false);
    v.setUint32(4, w, false);
    v.setUint32(8, h, false);
    v.setUint32(12, 0, false); // x_offset
    v.setUint32(16, 0, false); // y_offset
    v.setUint16(20, dNum, false);
    v.setUint16(22, dDen, false);
    fctl[24] = 1; // dispose_op: APNG_DISPOSE_OP_BACKGROUND (clean alpha frames)
    fctl[25] = 0; // blend_op: APNG_BLEND_OP_SOURCE
    chunks.push(makePngChunk('fcTL', fctl));
  };

  // Frame 0 uses standard IDAT
  pushFctl(first.width, first.height);
  for (const idat of first.idatParts) {
    chunks.push(makePngChunk('IDAT', idat));
  }

  // Subsequent frames use fdAT (4-byte seq + IDAT payload)
  for (let i = 1; i < parsed.length; i++) {
    const frame = parsed[i];
    pushFctl(frame.width, frame.height);
    for (const idat of frame.idatParts) {
      const fdat = new Uint8Array(4 + idat.length);
      new DataView(fdat.buffer).setUint32(0, seq++, false);
      fdat.set(idat, 4);
      chunks.push(makePngChunk('fdAT', fdat));
    }
  }

  chunks.push(makePngChunk('IEND', new Uint8Array(0)));

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const output = new Uint8Array(totalLen);
  let cursor = 0;
  for (const c of chunks) {
    output.set(c, cursor);
    cursor += c.length;
  }
  return output;
}
