import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';

/**
 * 网格拼接工作台对话框：iframe 加载本地 GridStitch-Studio 构建产物
 * （vendor/gridstitch-studio/dist/index.html）。
 *
 * 通信协议（vendor/gridstitch-studio/src/services/hostBridge.ts 已实现，同源 postMessage）：
 *   - iframe→父 `gridstitch:ready`：工作台挂载完成
 *   - 父→iframe `gridstitch:load-images`：
 *       payload = { images: [{ dataUrl, fileName }] }，整批导入为拼接帧（替换现有帧）
 *   - 父→iframe `gridstitch:export`：payload = { all, format, quality }
 *   - iframe→父 `gridstitch:exported`：
 *       payload = { images: [{ dataUrl, fileName }] }
 *       dataUrl 经宿主 uploadFile 转 http URL 后回调 onSave(urls)
 *
 * iframe 同源（父页面 origin + srcFileUrl 路径段），无跨域阻断。
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {string[]} props.inputImages 输入图 URL（上传 + 上游连线），就绪后整批注入为拼接帧
 * @param {(urls: string[]) => void} props.onSave 导出完成回调
 * @param {() => void} props.onClose
 */
export default function GridStitchStudioDialog({ open, inputImages, onSave, onClose }) {
  const iframeRef = useRef(null);
  const readyRef = useRef(false);        // 工作台是否已就绪
  const injectedKeyRef = useRef('');     // 本轮注入的输入图指纹（避免重复注入）
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [exporting, setExporting] = useState(false);

  const inputs = Array.isArray(inputImages) ? inputImages : [];

  // 构造 GridStitch-Studio dist/index.html 的同源 URL（projectId 解析同 LiteCanvasDialog）
  const editorUrl = (() => {
    const AS = window.AgentSpaces;
    let projectId = 'game-asset-canvas';
    if (AS?.srcFileUrl) {
      const sample = AS.srcFileUrl('x');
      const m = sample.match(/\/api\/mini-apps\/([^/]+)\/src\/file/);
      if (m) projectId = m[1];
    }
    return `${window.location.origin}/api/mini-apps/${projectId}/src/file/vendor/gridstitch-studio/dist/index.html`;
  })();

  // postMessage 到 iframe（同源，可直访 contentWindow；try/catch 兜底）
  const postToIframe = useCallback((type, payload = {}) => {
    try {
      const w = iframeRef.current?.contentWindow;
      if (!w) return false;
      w.postMessage({ type, payload }, window.location.origin);
      return true;
    } catch (err) {
      console.error('[gridstitch-parent] postToIframe failed:', err);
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

  // 就绪后注入输入图（按指纹去重，同一组图不重复导入）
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
      const ok = postToIframe('gridstitch:load-images', { images });
      if (!ok) throw new Error('postMessage 到 iframe 失败');
      setStatusMsg(`已载入 ${images.length} 张输入图，可开始拼接`);
    } catch (err) {
      console.error('[gridstitch-parent] inject images failed:', err);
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
      if (msg.type === 'gridstitch:ready') {
        readyRef.current = true;
        setReady(true);
        setStatusMsg(inputs.length ? '工作台已就绪，准备载入输入图…' : '工作台已就绪（工作台内也可直接导入图片）');
        injectImages();
      } else if (msg.type === 'gridstitch:exported') {
        // 导出列表：每张 dataUrl → uploadFile → 收集 httpUrl → onSave
        const images = msg.payload?.images || [];
        if (!images.length) {
          setExporting(false);
          setLoadError(`导出失败：${msg.payload?.error || '工作台没有可导出的帧'}`);
          return;
        }
        try {
          const AS = window.AgentSpaces;
          if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
          const urls = [];
          for (let i = 0; i < images.length; i++) {
            const dataUrl = images[i].dataUrl;
            const fileName = images[i].fileName || `gridstitch-${i + 1}.png`;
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
          console.error('[gridstitch-parent] exported upload failed:', err);
          setExporting(false);
          setLoadError(err?.message || String(err));
        }
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [open, injectImages]);

  // 打开时重置状态（iframe 每次重挂，编辑态不跨开次保留）
  useEffect(() => {
    if (open) {
      readyRef.current = false;
      injectedKeyRef.current = '';
      setReady(false);
      setLoadError('');
      setExporting(false);
      setStatusMsg('正在加载网格拼接工作台…');
    }
  }, [open]);

  // 头部「导出到画布」按钮：请求 iframe 导出拼接结果
  const handleExport = useCallback(() => {
    if (!readyRef.current || exporting) return;
    setExporting(true);
    setStatusMsg('正在导出拼接图…');
    const ok = postToIframe('gridstitch:export', { all: true, format: 'png' });
    if (!ok) {
      setExporting(false);
      setLoadError('工作台尚未就绪');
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
            <DialogTitle>▦ 网格拼接工作台</DialogTitle>
            <button
              type="button"
              onClick={handleExport}
              disabled={!ready || exporting}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {exporting ? '导出中…' : '导出拼接图到画布'}
            </button>
          </div>
          {statusMsg && <div className="mt-1 text-[11px] text-muted-foreground">{statusMsg}</div>}
        </DialogHeader>

        {loadError && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">
            {loadError}
          </p>
        )}

        {/* 工作台 iframe 主体 */}
        <div className="relative flex min-h-0 flex-1 bg-white">
          <iframe
            ref={iframeRef}
            src={editorUrl}
            title="网格拼接工作台"
            allow="fullscreen"
            className="h-full w-full border-0"
          />
        </div>

        <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          拖拽排序/裁剪/翻转/抠图/合并单元格/网格布局，导出拼接图集（含图集 JSON）回写节点输出
        </div>
      </DialogContent>
    </Dialog>
  );
}
