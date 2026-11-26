/**
 * 宿主桥接：当 LiteCanvas 以 iframe 形式嵌入 flow-spaces「游戏资产生成画布」时，
 * 与父页面（LiteCanvasDialog.jsx）通过同源 postMessage 通信。
 *
 * 协议（与 DirectorDeskDialog/hostBridge 同风格）：
 *   - iframe→父 `litecanvas:ready`：编辑器挂载完成，可接收图片
 *   - 父→iframe `litecanvas:load-images`：
 *       payload = { images: [{ dataUrl, fileName }] }，逐张作为标签页文档打开
 *   - 父→iframe `litecanvas:export`：
 *       payload = { all?: boolean, format?: 'png'|'jpg'|'webp', scale?: number, quality?: number }
 *       all=true（默认）导出全部标签页；false 仅导出当前激活标签页
 *   - iframe→父 `litecanvas:exported`：
 *       payload = { images: [{ dataUrl, fileName }] }，失败时 images=[] 且带 error 字段
 *
 * 独立打开（非 iframe）时全部逻辑自动关闭，不影响本地使用。
 */
import { useEffect } from 'react';
import type Konva from 'konva';
import { useEditorStore } from '../store/editorStore';
import { exportStageDocument } from './exportService';
import { EditorDocument, ExportOptions, ExportFormat } from '../types/editor';

const MSG_READY = 'litecanvas:ready';
const MSG_LOAD_IMAGES = 'litecanvas:load-images';
const MSG_EXPORT = 'litecanvas:export';
const MSG_EXPORTED = 'litecanvas:exported';

/** 共享的当前激活文档内容图层引用（App 经 onContentLayerRef 写入，导出时读取）。 */
export const sharedContentLayer: { current: Konva.Layer | null } = { current: null };

export function isEmbedded(): boolean {
  return typeof window !== 'undefined' && window.parent !== window;
}

function postToParent(type: string, payload: Record<string, unknown> = {}): void {
  try {
    window.parent?.postMessage({ type, payload }, window.location.origin);
  } catch (err) {
    console.error('[litecanvas-hostbridge] postMessage failed:', err);
  }
}

function waitFrames(frames: number): Promise<void> {
  return new Promise((resolve) => {
    const tick = (left: number) => {
      if (left <= 0) resolve();
      else requestAnimationFrame(() => tick(left - 1));
    };
    tick(frames);
  });
}

function loadImageMeta(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = dataUrl;
  });
}

function ensureExtension(name: string, format: ExportFormat): string {
  const base = name.replace(/\.[^.]+$/, '') || 'image';
  return `${base}.${format}`;
}

/**
 * 逐个文档导出：非激活文档先切换激活（CanvasStage 只渲染激活文档的图层），
 * 等待两帧让 Konva 图层重绘后再调用 exportStageDocument。
 */
async function exportDocuments(
  docs: EditorDocument[],
  options: ExportOptions
): Promise<{ dataUrl: string; fileName: string }[]> {
  const out: { dataUrl: string; fileName: string }[] = [];
  for (const doc of docs) {
    const state = useEditorStore.getState();
    if (state.activeDocId !== doc.id) {
      state.setActiveDoc(doc.id);
      await waitFrames(2);
    }
    const layer = sharedContentLayer.current;
    if (!layer) continue;
    const dataUrl = exportStageDocument(layer, doc, options);
    out.push({ dataUrl, fileName: ensureExtension(doc.name, options.format) });
  }
  return out;
}

/** TopBar「保存到画布」按钮入口：导出全部标签页并回传父页面。 */
export async function exportToParent(
  options: Partial<{ all: boolean; format: ExportFormat; scale: number; quality: number }> = {}
): Promise<void> {
  const state = useEditorStore.getState();
  const docs = options.all === false
    ? state.documents.filter((d) => d.id === state.activeDocId)
    : state.documents;
  if (!docs.length) return;
  const exportOptions: ExportOptions = {
    format: options.format || 'png',
    quality: options.quality ?? 0.92,
    scale: options.scale || 1,
  };
  const images = await exportDocuments(docs, exportOptions);
  postToParent(MSG_EXPORTED, { images });
}

/** App 挂载时调用：仅在被嵌入时启用消息监听与就绪上报。 */
export function useHostBridge(): void {
  useEffect(() => {
    if (!isEmbedded()) return;

    postToParent(MSG_READY);

    const handleLoadImages = async (payload: { images?: { dataUrl: string; fileName?: string }[] }) => {
      const images = Array.isArray(payload?.images) ? payload.images : [];
      const { openImageAsDocument } = useEditorStore.getState();
      for (let i = 0; i < images.length; i++) {
        const item = images[i];
        if (!item?.dataUrl) continue;
        try {
          const meta = await loadImageMeta(item.dataUrl);
          openImageAsDocument(
            item.fileName || `图片 ${i + 1}.png`,
            item.dataUrl,
            meta.width,
            meta.height
          );
        } catch (err) {
          console.error('[litecanvas-hostbridge] load image failed:', err);
        }
      }
    };

    const handleExport = async (payload: {
      all?: boolean;
      format?: ExportFormat;
      scale?: number;
      quality?: number;
    }) => {
      await exportToParent(payload || {});
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
      if (msg.type === MSG_LOAD_IMAGES) {
        handleLoadImages(msg.payload).catch((err) =>
          console.error('[litecanvas-hostbridge] load-images failed:', err)
        );
      } else if (msg.type === MSG_EXPORT) {
        handleExport(msg.payload).catch((err) => {
          postToParent(MSG_EXPORTED, { images: [], error: String(err?.message || err) });
        });
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
}
