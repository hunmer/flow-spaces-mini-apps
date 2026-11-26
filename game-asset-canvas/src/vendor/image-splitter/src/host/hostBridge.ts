import { useEffect, useRef } from 'react';
import type { EditorAction } from '../files/fileModel';
import type { FileTab } from '../types/editor';
import { collectHostExportImages } from '../export/exporter';

export const HOST_BRIDGE_PREFIX = 'image-splitter:';

export function isEmbeddedInHost(): boolean {
  return window.parent !== window;
}

interface LoadImagesPayload {
  images: Array<{ dataUrl: string; fileName?: string }>;
  /** 新标签页默认素材类型；'sprite' 时预置网格切分与帧动画预览 */
  assetMode?: 'ui' | 'sprite';
  /** 兼容别名：true 等价 assetMode='sprite'（旧 Sheet 拆分协议） */
  preferGrid?: boolean;
}

async function dataUrlToFile(dataUrl: string, fileName: string, mimeType: string): Promise<File> {
  const resp = await fetch(dataUrl);
  const blob = await resp.blob();
  return new File([blob], fileName, { type: blob.type || mimeType });
}

/**
 * 宿主桥（同源 postMessage 协议，父页面 game-asset-canvas ImageSplitterDialog）：
 *   子→父 `image-splitter:ready`      挂载完成（仅嵌入时上报一次）
 *   父→子 `image-splitter:load-images` { images: [{dataUrl,fileName}], assetMode?, preferGrid? }
 *                                    dataUrl 逐张转 File 开标签页；assetMode 设定新标签页
 *                                    素材类型（preferGrid=true 为 sprite 的兼容别名），
 *                                    sprite 时新标签页默认进入网格工具
 *   父→子 `image-splitter:export`     { requestId }
 *   子→父 `image-splitter:exported`   { requestId, images: [{dataUrl,fileName,box:{x,y,w,h},imageWidth,imageHeight}] }
 *                                    或 { requestId, ok: false, error }
 * AI 识别协议（request-ai-status / request-ui-analyze）见 ai/aiClient.ts。
 */
export function useHostBridge(params: {
  embedded: boolean;
  stateTabs: FileTab[];
  imageMapRef: React.MutableRefObject<Map<string, HTMLImageElement>>;
  handleFiles: (fileList: File[] | FileList) => Promise<FileTab[] | void>;
  dispatch: React.Dispatch<EditorAction>;
  setStatusMessage: (msg: string) => void;
  setErrorMessage: (msg: string | null) => void;
}) {
  const {
    embedded,
    stateTabs,
    imageMapRef,
    handleFiles,
    dispatch,
    setStatusMessage,
    setErrorMessage,
  } = params;
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const tabsRef = useRef(stateTabs);
  tabsRef.current = stateTabs;
  const readySentRef = useRef(false);

  useEffect(() => {
    if (!embedded) return;
    const post = (type: string, payload: unknown) => {
      try {
        window.parent.postMessage({ type, payload }, window.location.origin);
      } catch (err) {
        console.error('[host-bridge] postMessage failed:', err);
      }
    };
    const onMsg = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
      if (!msg.type.startsWith(HOST_BRIDGE_PREFIX)) return;
      const kind = msg.type.slice(HOST_BRIDGE_PREFIX.length);

      if (kind === 'load-images') {
        const payload = (msg.payload || {}) as LoadImagesPayload;
        const images = Array.isArray(payload.images) ? payload.images : [];
        if (images.length === 0) return;
        try {
          const files: File[] = [];
          for (let i = 0; i < images.length; i++) {
            const name = images[i].fileName || `输入图-${i + 1}.png`;
            files.push(await dataUrlToFile(images[i].dataUrl, name, 'image/png'));
          }
          // handleFiles 返回本次新增的 tabs；不从 tabsRef 差集取——
          // dispatch 后 React 渲染未必已 flush，tabsRef 可能还是旧列表
          const added = (await paramsRef.current.handleFiles(files)) || [];
          const wantSprite =
            payload.assetMode === 'sprite' || (!!payload.preferGrid && payload.assetMode !== 'ui');
          console.info('[host-bridge] load-images:', {
            assetMode: payload.assetMode,
            preferGrid: payload.preferGrid,
            wantSprite,
            addedTabs: added.map((t) => t.id),
          });
          if (added.length > 0 && (wantSprite || payload.assetMode === 'ui')) {
            for (const tab of added) {
              // 先设素材类型再切工具：SET_ASSET_MODE 在切回 ui 时会把 grid 工具重置为 select
              dispatch({ type: 'SET_ASSET_MODE', tabId: tab.id, assetMode: wantSprite ? 'sprite' : 'ui' });
              if (wantSprite) {
                dispatch({ type: 'SET_TOOL', tabId: tab.id, tool: 'grid' });
              }
            }
          }
        } catch (err) {
          console.error('[host-bridge] load-images failed:', err);
          paramsRef.current.setErrorMessage(
            `宿主输入图载入失败：${err instanceof Error ? err.message : String(err)}`
          );
        }
        return;
      }

      if (kind === 'export') {
        const requestId = msg.payload?.requestId;
        try {
          const images = await collectHostExportImages({
            tabs: tabsRef.current,
            imageMap: imageMapRef.current,
            onProgress: (completed, total) =>
              paramsRef.current.setStatusMessage(`正在导出切片 ${completed}/${total}…`),
          });
          if (images.length === 0) {
            post('image-splitter:exported', {
              requestId,
              ok: false,
              error: '当前没有可导出的切片（请先框选或自动检测）',
            });
            return;
          }
          paramsRef.current.setStatusMessage(`已生成 ${images.length} 张切片`);
          post('image-splitter:exported', { requestId, images });
        } catch (err) {
          console.error('[host-bridge] export failed:', err);
          post('image-splitter:exported', {
            requestId,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        return;
      }
    };
    window.addEventListener('message', onMsg);
    if (!readySentRef.current) {
      readySentRef.current = true;
      post('image-splitter:ready', {});
    }
    return () => window.removeEventListener('message', onMsg);
  }, [embedded, dispatch, imageMapRef]);
}
