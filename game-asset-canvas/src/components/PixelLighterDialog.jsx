import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';

/**
 * 像素打光对话框：iframe 加载本地拆分版 Pixel Art Lighter
 * （vendor/pixel-art-lighter/index.html）。
 *
 * 像素画法线贴图 / Light Mask 生成与实时光照预览（MIT, (c) 2026 Red Hat Sprite）。
 *
 * 通信协议（vendor/pixel-art-lighter/js/host-bridge.js 已实现，同源 postMessage，前缀 pal:）：
 *   - iframe→父 `pal:ready`：编辑器挂载完成
 *   - 父→iframe `pal:load-image`：payload = { dataUrl, fileName }，作为 albedo 载入
 *     （输入多张时取第一张；工具是单图管线）
 *   - iframe→父 `pal:loaded`：payload = { ok, width, height }
 *   - 父→iframe `pal:export`：payload = { views: ['normal', 'mask'], autoGenerate: true }
 *     缺失的法线/遮罩先按当前预设自动生成再导出
 *   - iframe→父 `pal:exported`：payload = { images: [{ kind, dataUrl }] }
 *     每张 dataUrl 经宿主 uploadFile 转 http URL，回传后一次性 onSave(urls)
 *   - iframe→父 `pal:error`：payload = { message }
 *
 * iframe 同源（父页面 origin + srcFileUrl 路径段），无跨域阻断。
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {string[]} props.inputImages 输入图 URL（上传 + 上游连线），第一张注入为 albedo
 * @param {(urls: string[]) => void} props.onSave 导出完成回调
 * @param {() => void} props.onClose
 */
export default function PixelLighterDialog({ open, inputImages, onSave, onClose }) {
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

  // 构造 vendor/pixel-art-lighter/index.html 的同源 URL（与 LiteCanvasDialog 同法解析 projectId）
  const editorUrl = (() => {
    const AS = window.AgentSpaces;
    let projectId = 'game-asset-canvas';
    if (AS?.srcFileUrl) {
      const sample = AS.srcFileUrl('x');
      const m = sample.match(/\/api\/mini-apps\/([^/]+)\/src\/file/);
      if (m) projectId = m[1];
    }
    return `${window.location.origin}/api/mini-apps/${projectId}/src/file/vendor/pixel-art-lighter/index.html`;
  })();

  // postMessage 到 iframe（同源，可直访 contentWindow；try/catch 兜底）
  const postToIframe = useCallback((type, payload = {}) => {
    try {
      const w = iframeRef.current?.contentWindow;
      if (!w) return false;
      w.postMessage({ type, payload }, window.location.origin);
      return true;
    } catch (err) {
      console.error('[pal-parent] postToIframe failed:', err);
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

  // 就绪后注入输入图（单图管线：取第一张作为 albedo，按指纹去重）
  const injectImages = useCallback(async () => {
    if (!readyRef.current || !inputs.length) return;
    const key = inputs[0];
    if (injectedKeyRef.current === key) return;
    injectedKeyRef.current = key;
    setStatusMsg('正在载入输入图为 albedo…');
    try {
      const dataUrl = await imageUrlToDataUrl(inputs[0]);
      const ok = postToIframe('pal:load-image', { dataUrl, fileName: '输入图.png' });
      if (!ok) throw new Error('postMessage 到 iframe 失败');
    } catch (err) {
      console.error('[pal-parent] inject image failed:', err);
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
      if (msg.type === 'pal:ready') {
        readyRef.current = true;
        setReady(true);
        setStatusMsg(inputs.length ? '编辑器已就绪，准备载入输入图…' : '编辑器已就绪（工具内也可直接载入 PNG）');
        injectImages();
      } else if (msg.type === 'pal:loaded') {
        const p = msg.payload || {};
        if (p.ok) {
          setStatusMsg(`已载入输入图（${p.width} × ${p.height}），可调整光照或生成贴图`);
        } else {
          setLoadError('输入图载入失败（格式或分辨率不受支持）');
        }
      } else if (msg.type === 'pal:generated') {
        const kinds = msg.payload?.kinds || [];
        setStatusMsg(`已生成贴图：${kinds.join(' / ')}`);
      } else if (msg.type === 'pal:exported') {
        // 导出列表：每张 dataUrl → uploadFile → 收集 httpUrl → onSave
        const images = msg.payload?.images || [];
        if (!images.length) {
          setExporting(false);
          setLoadError(`导出失败：${msg.payload?.error || '没有可导出的贴图'}`);
          return;
        }
        try {
          const AS = window.AgentSpaces;
          if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
          const urls = [];
          for (let i = 0; i < images.length; i++) {
            const dataUrl = images[i].dataUrl;
            const fileName = images[i].kind === 'mask'
              ? 'light-mask.png'
              : images[i].kind === 'lit'
                ? 'lit-preview.png'
                : images[i].kind === 'albedo'
                  ? 'albedo.png'
                  : 'normal-map.png';
            const blob = await (await fetch(dataUrl)).blob();
            const file = new File([blob], fileName, { type: blob.type || 'image/png' });
            const uploaded = await AS.uploadFile(file);
            const httpUrl = uploaded?.url || uploaded?.httpPath;
            if (httpUrl) urls.push(httpUrl);
            setStatusMsg(`导出中 ${i + 1}/${images.length}…`);
          }
          setExporting(false);
          if (urls.length) {
            setStatusMsg(`已导出 ${urls.length} 张贴图到节点`);
            onSaveRef.current?.(urls);
          } else {
            setStatusMsg('导出贴图上传失败');
          }
        } catch (err) {
          console.error('[pal-parent] exported upload failed:', err);
          setExporting(false);
          setLoadError(err?.message || String(err));
        }
      } else if (msg.type === 'pal:error') {
        setExporting(false);
        setLoadError(msg.payload?.message || '编辑器处理失败');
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
      setStatusMsg('正在加载像素打光编辑器…');
    }
  }, [open]);

  // 底栏「导出贴图」按钮：请求 iframe 导出法线 + 遮罩（缺失先自动生成）
  const handleExport = useCallback(() => {
    if (!readyRef.current || exporting) return;
    setExporting(true);
    setStatusMsg('正在生成并导出贴图…');
    const ok = postToIframe('pal:export', { views: ['normal', 'mask'], autoGenerate: true });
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
            <DialogTitle>💡 像素打光</DialogTitle>
            <button
              type="button"
              onClick={handleExport}
              disabled={!ready || exporting}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {exporting ? '导出中…' : '导出法线+遮罩'}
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
        <div className="relative flex min-h-0 flex-1 bg-[#202024]">
          <iframe
            ref={iframeRef}
            src={editorUrl}
            title="像素打光编辑器"
            allow="fullscreen"
            className="h-full w-full border-0"
          />
        </div>

        <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          输入图（第一张）载入为 albedo · 工具内可实时打光/编辑法线与遮罩 ·
          「导出法线+遮罩」把 Normal Map 与 Light Mask 写回节点输出，供下游连线使用
        </div>
      </DialogContent>
    </Dialog>
  );
}
