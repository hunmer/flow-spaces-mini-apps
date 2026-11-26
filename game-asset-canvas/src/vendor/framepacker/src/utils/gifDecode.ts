/**
 * GIF 解码（gifuct-js）：GIF ArrayBuffer → 逐帧完整合成的 ImageData[]。
 *
 * 移植自 game-asset-canvas 主应用 utils/image-ops/gif.js 的 decodeGifToFrames
 * + compositeFrame（原 FrameRonin GifFrameConverter 实现）。
 * 相比 WebCodecs ImageDecoder 的优势：正确处理 disposalType 2（恢复背景色）
 * 与 patch 型帧合成，不会出现残影/叠加错误。
 *
 * gifuct-js 以静态资源形式经 `?url` 导入（esm.sh bundle，js-binary-schema-parser
 * 已内联），运行时 fetch 源码 → Blob URL → 浏览器原生 dynamic import，
 * 不经 vite/babel 转译，避免对已编译第三方库的二次改写。
 */
import gifuctUrl from '../vendor/gifuct-js.js?url';

interface GifuctModule {
  parseGIF: (buffer: ArrayBuffer | Uint8Array) => ParsedGif;
  decompressFrames: (gif: ParsedGif, buildImagePatches: boolean) => DecompressedFrame[];
}

interface ParsedGif {
  lsd: { width: number; height: number };
}

interface DecompressedFrame {
  patch: Uint8ClampedArray;
  dims: { top: number; left: number; width: number; height: number };
  disposalType?: number;
  delay?: number;
}

let modulePromise: Promise<GifuctModule> | null = null;

/** esm.sh 的 CJS→ESM 转译常把命名导出收进 default，unwrap 合并两层。 */
function unwrap(mod: any): any {
  if (!mod || typeof mod !== 'object') return mod;
  const d = mod.default;
  if (d && typeof d === 'object') {
    const { default: _drop, ...rest } = mod;
    return { ...d, ...rest };
  }
  return mod;
}

/** 加载 gifuct-js（结果缓存）。fetch 相对 URL（基于当前文档 base，dist 与 dev 均适用）。 */
async function loadGifuct(): Promise<GifuctModule> {
  if (!modulePromise) {
    modulePromise = (async () => {
      // gifuctUrl 是 vite 构建后的资源 URL（含 hash，相对 base './'），
      // 直接 fetch + blob import，保持库的运行时求值不被打包器触碰
      const url = new URL(gifuctUrl, document.baseURI).href;
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`gifuct-js 加载失败(${resp.status})`);
      const code = await resp.text();
      const blob = new Blob([code], { type: 'text/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      // new Function 包裹 import，防止打包器静态分析改写 import()
      const dynImport = new Function('u', 'return import(u)');
      const mod = unwrap(await dynImport(blobUrl));
      if (typeof mod.parseGIF !== 'function' || typeof mod.decompressFrames !== 'function') {
        throw new Error('gifuct-js 导出异常：缺少 parseGIF/decompressFrames');
      }
      return mod as GifuctModule;
    })();
  }
  return modulePromise;
}

/**
 * GIF 帧合成（处理 disposal type 2 清屏 + patch 覆盖）。
 * @param prevBuf 上一帧合成缓冲（RGBA）
 */
function compositeFrame(
  prevBuf: Uint8ClampedArray,
  frame: DecompressedFrame,
  width: number,
  height: number
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(prevBuf);
  const { patch, dims, disposalType = 1 } = frame;
  const { top, left, width: pw, height: ph } = dims;

  if (disposalType === 2) {
    for (let i = 0; i < buf.length; i += 4) {
      buf[i] = 0; buf[i + 1] = 0; buf[i + 2] = 0; buf[i + 3] = 0;
    }
  }

  for (let py = 0; py < ph; py++) {
    for (let px = 0; px < pw; px++) {
      const idx = (py * pw + px) * 4;
      const a = patch[idx + 3];
      const outY = top + py;
      const outX = left + px;
      if (outY >= 0 && outY < height && outX >= 0 && outX < width) {
        const outIdx = (outY * width + outX) * 4;
        if (a === 0) {
          buf[outIdx] = 0; buf[outIdx + 1] = 0; buf[outIdx + 2] = 0; buf[outIdx + 3] = 0;
        } else {
          buf[outIdx] = patch[idx];
          buf[outIdx + 1] = patch[idx + 1];
          buf[outIdx + 2] = patch[idx + 2];
          buf[outIdx + 3] = a;
        }
      }
    }
  }
  return buf;
}

export interface DecodedGif {
  frames: ImageData[];
  /** 每帧时间戳（秒），由 delay 累积而来 */
  timestamps: number[];
  width: number;
  height: number;
}

/**
 * GIF 拆帧：GIF ArrayBuffer → 每帧完整合成的 ImageData[] + 时间戳。
 * @throws 解析失败（非法 GIF / 库加载失败）时抛错，调用方可回退其它解码路径
 */
export async function decodeGifToFrames(gifBuffer: ArrayBuffer): Promise<DecodedGif> {
  const { parseGIF, decompressFrames } = await loadGifuct();
  const gif = parseGIF(gifBuffer);
  const frames = decompressFrames(gif, true);
  const w = gif.lsd.width;
  const h = gif.lsd.height;

  let prevBuf: Uint8ClampedArray<ArrayBufferLike> = new Uint8ClampedArray(w * h * 4);
  prevBuf.fill(0);

  const out: ImageData[] = [];
  const timestamps: number[] = [];
  let elapsedMs = 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    prevBuf = compositeFrame(prevBuf, f, w, h);
    out.push(new ImageData(new Uint8ClampedArray(prevBuf), w, h));
    elapsedMs += f.delay ?? 100;
    timestamps.push(elapsedMs / 1000);
  }
  return { frames: out, timestamps, width: w, height: h };
}
