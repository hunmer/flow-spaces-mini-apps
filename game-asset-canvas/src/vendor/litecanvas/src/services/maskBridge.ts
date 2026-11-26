/**
 * 蒙版绘制模式宿主桥接：当 LiteCanvas 以 `dist/index.html?mode=mask` 形式
 * 被 iframe 嵌入 flow-spaces「游戏资产生成画布」时，与父页面
 * （MaskPaintDialog.jsx）通过同源 postMessage 通信。
 *
 * 协议（与 hostBridge.ts 同风格）：
 *   - iframe→父 `litecanvas:mask-ready`：蒙版绘制器挂载完成，可接收数据
 *   - 父→iframe `litecanvas:mask-load`：
 *       payload = { mode?: 'default'|'binary-mask', exportMode?: 'black-white'|'alpha-mask',
 *                   images: [{ url, dataUrl, fileName?, initialOps? }] }
 *       url 为宿主侧图片 http URL（持久化 perImage 的 key，回传时原样透传）
 *   - iframe→父 `litecanvas:mask-change`：
 *       payload = { perImage: { [url]: { imgW, imgH, ops } }, canExport: boolean }
 *       每次操作（笔画提交/撤销/重做/清空）后防抖回传，宿主经 onDataChange 持久化
 *   - 父→iframe `litecanvas:mask-export`：请求导出全部蒙版
 *   - iframe→父 `litecanvas:mask-exported`：
 *       payload = { images: [{ dataUrl, fileName }] }，失败时 images=[] 且带 error 字段
 *
 * 独立打开（非 iframe）时消息逻辑自动关闭，仅显示空态提示。
 */
import { useEffect } from 'react';

export const MASK_MSG_READY = 'litecanvas:mask-ready';
export const MASK_MSG_LOAD = 'litecanvas:mask-load';
export const MASK_MSG_CHANGE = 'litecanvas:mask-change';
export const MASK_MSG_EXPORT = 'litecanvas:mask-export';
export const MASK_MSG_EXPORTED = 'litecanvas:mask-exported';

/** 蒙版笔触 op（与原 MaskPaintDialog.jsx 数据模型保持一致，持久化格式不变）：
 *  brush/lasso: points=[[x,y],...]（图片像素坐标）；rect: {x,y,w,h}；
 *  erase=true 为橡皮（导出/预览按 destination-out 挖洞）；color/size 为画笔属性。 */
export interface MaskOp {
  type: 'brush' | 'lasso' | 'rect';
  points?: number[][];
  rect?: { x: number; y: number; w: number; h: number };
  erase?: boolean;
  color?: string;
  size?: number;
}

export interface MaskImageInput {
  /** 宿主侧图片 URL（作为 perImage 持久化 key 透传） */
  url: string;
  /** 图片内容 dataURL */
  dataUrl: string;
  fileName?: string;
  /** 恢复的历史笔触（initialData.perImage[url].ops） */
  initialOps?: MaskOp[];
}

export interface MaskPerImageEntry {
  imgW: number;
  imgH: number;
  ops: MaskOp[];
}

export type MaskMode = 'default' | 'binary-mask';
export type MaskExportMode = 'black-white' | 'alpha-mask';

export interface MaskLoadPayload {
  mode?: MaskMode;
  exportMode?: MaskExportMode;
  images?: MaskImageInput[];
}

export interface MaskChangePayload {
  perImage: Record<string, MaskPerImageEntry>;
  canExport: boolean;
}

export interface MaskExportedPayload {
  images: { dataUrl: string; fileName: string }[];
  error?: string;
}

/** URL 是否请求蒙版绘制模式：`?mode=mask` 或 `?mask=1`。 */
export function isMaskMode(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('mode') === 'mask' || params.get('mask') === '1';
}

export function isMaskEmbedded(): boolean {
  return typeof window !== 'undefined' && window.parent !== window;
}

function postToParent(type: string, payload: Record<string, unknown> = {}): void {
  if (!isMaskEmbedded()) return;
  try {
    window.parent?.postMessage({ type, payload }, window.location.origin);
  } catch (err) {
    console.error('[litecanvas-maskbridge] postMessage failed:', err);
  }
}

/** App 挂载完成上报（父页面据此注入图片）。 */
export function postMaskReady(): void {
  postToParent(MASK_MSG_READY);
}

/** 笔触变化回传宿主持久化（防抖由调用方控制）。 */
export function postMaskChange(payload: MaskChangePayload): void {
  postToParent(MASK_MSG_CHANGE, payload as unknown as Record<string, unknown>);
}

/** 导出结果回传宿主。 */
export function postMaskExported(payload: MaskExportedPayload): void {
  postToParent(MASK_MSG_EXPORTED, payload as unknown as Record<string, unknown>);
}

/**
 * 蒙版模式消息监听 hook：
 * - onLoad：收到父页面注入的图片与模式配置
 * - onExportRequest：父页面请求导出（可带 payload 透传，当前无参数）
 */
export function useMaskBridge(handlers: {
  onLoad: (payload: MaskLoadPayload) => void;
  onExportRequest: () => void;
}): void {
  useEffect(() => {
    if (!isMaskEmbedded()) return;

    postMaskReady();

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
      if (msg.type === MASK_MSG_LOAD) {
        handlers.onLoad((msg.payload || {}) as MaskLoadPayload);
      } else if (msg.type === MASK_MSG_EXPORT) {
        handlers.onExportRequest();
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
