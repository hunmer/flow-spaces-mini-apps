/**
 * 裁切选区模式宿主桥接：当 LiteCanvas 以 `dist/index.html?mode=crop` 形式
 * 被 iframe 嵌入 flow-spaces「游戏资产生成画布」时，与父页面
 * （CropDialog.jsx）通过同源 postMessage 通信。
 *
 * 与蒙版模式（maskBridge.ts）不同：iframe 只负责「可视化选区交互」，
 * 确认后把百分比选区回传宿主，实际像素裁切仍由宿主
 * utils/image-ops PROCESSORS.crop（mode:'custom'）本地执行，
 * 执行/持久化/生成记录链路保持不变。
 *
 * 协议（与 hostBridge.ts / maskBridge.ts 同风格）：
 *   - iframe→父 `litecanvas:crop-ready`：裁切器挂载完成，可接收数据
 *   - 父→iframe `litecanvas:crop-load`：
 *       payload = { images: [{ url, dataUrl, fileName? }] }
 *       裁切选区在首张图上交互（多图由宿主应用同一选区）；url 为宿主侧
 *       http URL，仅作诊断透传
 *   - 父→iframe `litecanvas:crop-apply`：请求确认当前选区
 *   - iframe→父 `litecanvas:crop-applied`：
 *       payload = { rect: { x, y, w, h }, imgW, imgH, ratio }
 *       rect 为 0-100 百分比（相对原图宽高），宿主转成
 *       { mode:'custom', x, y, w, h } 交 PROCESSORS.crop；
 *       失败时 rect 为空且带 error 字段
 *
 * 独立打开（非 iframe）时消息逻辑自动关闭，仅显示空态提示。
 */
import { useEffect } from 'react';

export const CROP_MSG_READY = 'litecanvas:crop-ready';
export const CROP_MSG_LOAD = 'litecanvas:crop-load';
export const CROP_MSG_APPLY = 'litecanvas:crop-apply';
export const CROP_MSG_APPLIED = 'litecanvas:crop-applied';

export interface CropImageInput {
  /** 宿主侧图片 URL（仅作诊断透传，不参与选区计算） */
  url: string;
  /** 图片内容 dataURL（选区交互基于首张图） */
  dataUrl: string;
  fileName?: string;
}

export interface CropLoadPayload {
  images?: CropImageInput[];
}

/** 百分比选区（0-100，相对原图宽高，与 PROCESSORS.crop custom 模式一致）。 */
export interface CropRectPct {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CropAppliedPayload {
  rect?: CropRectPct;
  /** 首图原始像素尺寸（宿主显示用） */
  imgW?: number;
  imgH?: number;
  /** iframe 内当前比例锁定（'free' | '1:1' | ...，诊断透传） */
  ratio?: string;
  error?: string;
}

/** URL 是否请求裁切选区模式：`?mode=crop` 或 `?crop=1`。 */
export function isCropMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('mode') === 'crop' || params.get('crop') === '1';
}

export function isCropEmbedded(): boolean {
  return typeof window !== 'undefined' && window.parent !== window;
}

function postToParent(type: string, payload: Record<string, unknown> = {}): void {
  if (!isCropEmbedded()) return;
  try {
    window.parent?.postMessage({ type, payload }, window.location.origin);
  } catch (err) {
    console.error('[litecanvas-cropbridge] postMessage failed:', err);
  }
}

/** App 挂载完成上报（父页面据此注入图片）。 */
export function postCropReady(): void {
  postToParent(CROP_MSG_READY);
}

/** 确认选区回传宿主（宿主转 { mode:'custom', x,y,w,h } 执行本地裁切）。 */
export function postCropApplied(payload: CropAppliedPayload): void {
  postToParent(CROP_MSG_APPLIED, payload as unknown as Record<string, unknown>);
}

/**
 * 裁切模式消息监听 hook：
 * - onLoad：收到父页面注入的图片
 * - onApplyRequest：父页面请求确认当前选区（即宿主点了「裁切」按钮）
 */
export function useCropBridge(handlers: {
  onLoad: (payload: CropLoadPayload) => void;
  onApplyRequest: () => void;
}): void {
  useEffect(() => {
    if (!isCropEmbedded()) return;

    postCropReady();

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
      if (msg.type === CROP_MSG_LOAD) {
        handlers.onLoad((msg.payload || {}) as CropLoadPayload);
      } else if (msg.type === CROP_MSG_APPLY) {
        handlers.onApplyRequest();
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
