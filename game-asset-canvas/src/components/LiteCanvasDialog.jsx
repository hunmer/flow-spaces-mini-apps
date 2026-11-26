import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';

/**
 * 轻量图片编辑器对话框：iframe 加载本地 LiteCanvas 构建产物
 * （vendor/litecanvas/dist/index.html）。
 *
 * 通信协议（vendor/litecanvas/src/services/hostBridge.ts 已实现，同源 postMessage）：
 *   - iframe→父 `litecanvas:ready`：编辑器挂载完成
 *   - 父→iframe `litecanvas:load-images`：
 *       payload = { images: [{ dataUrl, fileName }] }，逐张作为标签页文档打开
 *   - 父→iframe `litecanvas:export`：payload = { all, format, scale, quality }
 *   - iframe→父 `litecanvas:exported`：
 *       payload = { images: [{ dataUrl, fileName }] }
 *       每张 dataUrl 经宿主 uploadFile 转 http URL，回传后一次性 onSave(urls)
 *
 * iframe 同源（父页面 origin + srcFileUrl 路径段），无跨域阻断。
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {string[]} props.inputImages 输入图 URL（上传 + 上游连线），就绪后逐张注入为标签页
 * @param {(urls: string[]) => void} props.onSave 导出完成回调
 * @param {() => void} props.onClose
 */
export default function LiteCanvasDialog({ open, inputImages, onSave, onClose }) {
  const iframeRef = useRef(null);
  const readyRef = useRef(false);        // 编辑器是否已就绪
  const injectedKeyRef = useRef('');     // 本轮注入的输入图指纹（避免重复注入）
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [exporting, setExporting] = useState(false);

  const inputs = Array.isArray(inputImages) ? inputImages : [];

  // 构造 LiteCanvas dist/index.html 的同源 URL（参考 DirectorDeskDialog 的 projectId 解析）
  const editorUrl = (() => {
    const AS = window.AgentSpaces;
    let projectId = 'game-asset-canvas';
    if (AS?.srcFileUrl) {
      const sample = AS.srcFileUrl('x');
      const m = sample.match(/\/api\/mini-apps\/([^/]+)\/src\/file/);
      if (m) projectId = m[1];
    }
    return `${window.location.origin}/api/mini-apps/${projectId}/src/file/vendor/litecanvas/dist/index.html`;
  })();

  // postMessage 到 iframe（同源，可直访 contentWindow；try/catch 兜底）
  const postToIframe = useCallback((type, payload = {}) => {
    try {
      const w = iframeRef.current?.contentWindow;
      if (!w) return false;
      w.postMessage({ type, payload }, window.location.origin);
      return true;
    } catch (err) {
      console.error('[litecanvas-parent] postToIframe failed:', err);
      return false;
    }
  }, []);

  // 把一张图 URL 转成 dataUrl（fetch 同源 / proxyImageUrl）
  const imageUrlToDataUrl = useCallback(async (url) => {
    const AS = window.AgentSpaces;
    const proxied = AS?.proxyImageUrl ? AS.proxyImageUrl(url) : url;
    const resp = await fetch(proxied);
    const blob = await resp.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('图片转 base64 失败'));
      reader.readAsDataURL(blob);
    });
  }, []);

  // 就绪后注入输入图（按指纹去重，同一组图不重复开标签页）
  const injectImages = useCallback(async () => {
    if (!readyRef.current || !inputs.length) return;
    const key = inputs.join('|');
    if (injectedKeyRef.current === key) return;
    injectedKeyRef.current = key;
    setStatusMsg(`正在载入 ${inputs.length} 张输入图…`);
    try {
      const images = [];
      for (let i = 0; i < inputs.length; i++) {
        images.push({
          dataUrl: await imageUrlToDataUrl(inputs[i]),
          fileName: `输入图-${i + 1}.png`,
        });
      }
      const ok = postToIframe('litecanvas:load-images', { images });
      if (!ok) throw new Error('postMessage 到 iframe 失败');
      setStatusMsg(`已载入 ${images.length} 张输入图，可开始编辑`);
    } catch (err) {
      console.error('[litecanvas-parent] inject images failed:', err);
      setLoadError(`输入图载入失败：${err?.message || String(err)}`);
    }
  }, [inputs, imageUrlToDataUrl, postToIframe]);

  // 全局 message 监听
  useEffect(() => {
    if (!open) return;
    const onMsg = async (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data || {};
      if (typeof msg !== 'object' || !msg.type) return;
      if (msg.type === 'litecanvas:ready') {
        readyRef.current = true;
        setReady(true);
        setStatusMsg(inputs.length ? '编辑器已就绪，准备载入输入图…' : '编辑器已就绪（编辑器内也可直接打开/新建图片）');
        injectImages();
      } else if (msg.type === 'litecanvas:exported') {
        // 导出列表：每张 dataUrl → uploadFile → 收集 httpUrl → onSave
        const images = msg.payload?.images || [];
        if (!images.length) {
          setExporting(false);
          setLoadError(`导出失败：${msg.payload?.error || '编辑器没有可导出的标签页'}`);
          return;
        }
        try {
          const AS = window.AgentSpaces;
          if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
          const urls = [];
          for (let i = 0; i < images.length; i++) {
            const dataUrl = images[i].dataUrl;
            const fileName = images[i].fileName || `litecanvas-${i + 1}.png`;
            const blob = await (await fetch(dataUrl)).blob();
            const file = new File([blob], fileName, { type: blob.type || 'image/png' });
            const uploaded = await AS.uploadFile(file);
            const httpUrl = uploaded?.url || uploaded?.httpPath;
            if (httpUrl) urls.push(httpUrl);
            setStatusMsg(`导出中 ${i + 1}/${images.length}…`);
          }
          setExporting(false);
          if (urls.length) {
            setStatusMsg(`已导出 ${urls.length} 张图到节点`);
            onSaveRef.current?.(urls);
          } else {
            setStatusMsg('导出图片上传失败');
          }
        } catch (err) {
          console.error('[litecanvas-parent] exported upload failed:', err);
          setExporting(false);
          setLoadError(err?.message || String(err));
        }
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [open, injectImages]);

  // 打开时重置状态
  useEffect(() => {
    if (open) {
      readyRef.current = false;
      injectedKeyRef.current = '';
      setReady(false);
      setLoadError('');
      setExporting(false);
      setStatusMsg('正在加载图片编辑器…');
    }
  }, [open]);

  // 底栏「导出到画布」按钮：请求 iframe 导出全部标签页
  const handleExport = useCallback(() => {
    if (!readyRef.current || exporting) return;
    setExporting(true);
    setStatusMsg('正在导出标签页…');
    const ok = postToIframe('litecanvas:export', { all: true, format: 'png' });
    if (!ok) {
      setExporting(false);
      setLoadError('编辑器尚未就绪');
    }
  }, [exporting, postToIframe]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose?.(); }}>
      <DialogContent
        className="gap-0 p-0 overflow-hidden flex flex-col w-[92vw] max-w-[92vw] sm:max-w-none"
        style={{ width: '92vw', maxWidth: '92vw', maxHeight: '94vh', height: '94vh' }}
      >
        <DialogHeader className="px-4 py-3 border-b border-border !gap-0">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle>🧽 图片编辑器</DialogTitle>
            <button
              type="button"
              onClick={handleExport}
              disabled={!ready || exporting}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {exporting ? '导出中…' : '导出全部到画布'}
            </button>
          </div>
          {statusMsg && <div className="mt-1 text-[11px] text-muted-foreground">{statusMsg}</div>}
        </DialogHeader>

        {loadError && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">
            {loadError}
          </p>
        )}

        {/* 编辑器 iframe 主体 */}
        <div className="relative flex min-h-0 flex-1 bg-white">
          <iframe
            ref={iframeRef}
            src={editorUrl}
            title="轻量图片编辑器"
            allow="fullscreen"
            className="h-full w-full border-0"
          />
        </div>

        <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          每张图片一个标签页，支持图层/画笔/形状/文字/抠图 · 编辑器内「保存到画布」或此处「导出全部到画布」把结果写回节点输出
        </div>
      </DialogContent>
    </Dialog>
  );
}
