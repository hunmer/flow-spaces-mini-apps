import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';

const VENDOR_INDEX_PATH = 'vendor/depth-anything-web/dist/index.html';

const TASK_TITLE = {
  depth: '🏔️ 提取深度图 · 编辑器',
  upscale: '🔼 图片放大 · 编辑器',
  compress: '🗜️ 图片压缩 · 编辑器',
};

/**
 * Depth Anything Web 引擎编辑器对话框：iframe 加载本地构建产物
 * （vendor/depth-anything-web/dist/index.html，完整三标签应用）。
 *
 * 通信协议（vendor src/host-bridge.js 已实现，同源 postMessage）：
 *   - iframe→父 `daw:ready`：引擎/应用挂载完成（父亦可发 `daw:ping` 促其重发）
 *   - 父→iframe `daw:load-images`：payload = { tab, images: [{ dataUrl, fileName }] }
 *       tab ∈ depth|upscale|compress（切到对应标签），注入第一张图
 *   - 父→iframe `daw:export-request`：payload = {}
 *   - iframe→父 `daw:exported`：payload = { images: [{ dataUrl, fileName }] }
 *       dataUrl 经宿主 uploadFile 转 http URL，回传后 onSave(urls)
 *       （无结果时 images 为空数组——父端提示先在编辑器内处理图片）
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {'depth'|'upscale'|'compress'} props.task 打开时切到的标签（与节点任务一致）
 * @param {string[]} props.inputImages 输入图 URL（上传 + 上游连线），就绪后注入第一张
 * @param {(urls: string[]) => void} props.onSave 导出完成回调（http URL 列表）
 * @param {() => void} props.onClose
 */
export default function DepthEngineDialog({ open, task, inputImages, onSave, onClose }) {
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

  // 构造 dist/index.html 的同源 URL（projectId 从宿主 srcFileUrl 样例中解析）
  const editorUrl = (() => {
    const AS = window.AgentSpaces;
    let projectId = 'game-asset-canvas';
    if (AS?.srcFileUrl) {
      const sample = AS.srcFileUrl('x');
      const m = sample.match(/\/api\/mini-apps\/([^/]+)\/src\/file/);
      if (m) projectId = m[1];
    }
    return `${window.location.origin}/api/mini-apps/${projectId}/src/file/${VENDOR_INDEX_PATH}`;
  })();

  // postMessage 到 iframe（同源；顶层平铺，与 host-bridge 解构风格一致）
  const postToIframe = useCallback((type, payload = {}) => {
    try {
      const w = iframeRef.current?.contentWindow;
      if (!w) return false;
      w.postMessage({ type, ...payload }, window.location.origin);
      return true;
    } catch (err) {
      console.error('[daw-parent] postToIframe failed:', err);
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

  // 就绪后注入输入图（按指纹去重；引擎应用单图工作流，注入第一张）
  const injectImages = useCallback(async () => {
    if (!readyRef.current || !inputs.length) return;
    const key = `${task}|${inputs.join('|')}`;
    if (injectedKeyRef.current === key) return;
    injectedKeyRef.current = key;
    setStatusMsg('正在载入输入图…');
    try {
      const dataUrl = await imageUrlToDataUrl(inputs[0]);
      const ok = postToIframe('daw:load-images', {
        tab: task,
        images: [{ dataUrl, fileName: '输入图.png' }],
      });
      if (!ok) throw new Error('postMessage 到 iframe 失败');
      setStatusMsg('已载入输入图，可在编辑器内调参并处理');
    } catch (err) {
      console.error('[daw-parent] inject images failed:', err);
      setLoadError(`输入图载入失败：${err?.message || String(err)}`);
    }
  }, [inputs, task, imageUrlToDataUrl, postToIframe]);

  // iframe onload 兜底 ping（错过 ready 时促其重发）
  useEffect(() => {
    if (!open) return undefined;
    const iframe = iframeRef.current;
    if (!iframe) return undefined;
    const onLoad = () => {
      // 稍等脚本执行完再 ping；host-bridge 收 ping 会重发 daw:ready
      setTimeout(() => {
        if (!readyRef.current) postToIframe('daw:ping', {});
      }, 400);
    };
    iframe.addEventListener('load', onLoad);
    return () => iframe.removeEventListener('load', onLoad);
  }, [open, postToIframe]);

  // 全局 message 监听
  useEffect(() => {
    if (!open) return undefined;
    const onMsg = async (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data || {};
      if (typeof msg !== 'object' || !msg.type) return;
      if (msg.type === 'daw:ready') {
        readyRef.current = true;
        setReady(true);
        setStatusMsg(inputs.length ? '编辑器已就绪，准备载入输入图…' : '编辑器已就绪（可直接打开本地图片）');
        injectImages();
      } else if (msg.type === 'daw:exported') {
        const images = msg.payload?.images || [];
        if (!images.length) {
          setExporting(false);
          setStatusMsg('编辑器暂无处理结果：请先在编辑器内上传/处理图片，再导出');
          return;
        }
        try {
          const AS = window.AgentSpaces;
          if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
          const urls = [];
          for (let i = 0; i < images.length; i++) {
            const dataUrl = images[i].dataUrl;
            const fileName = images[i].fileName || `daw-export-${i + 1}.png`;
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
          console.error('[daw-parent] exported upload failed:', err);
          setExporting(false);
          setLoadError(err?.message || String(err));
        }
      } else if (msg.type === 'daw:error') {
        setExporting(false);
        setLoadError(`引擎错误：${msg.payload?.message || msg.message || '未知错误'}`);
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
      setStatusMsg('正在加载 Depth Anything 引擎编辑器…');
    }
  }, [open]);

  // 底栏「导出到画布」按钮：请求 iframe 导出当前标签页结果
  const handleExport = useCallback(() => {
    if (!readyRef.current || exporting) return;
    setExporting(true);
    setStatusMsg('正在导出当前结果…');
    const ok = postToIframe('daw:export-request', {});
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
            <DialogTitle>{TASK_TITLE[task] || TASK_TITLE.depth}</DialogTitle>
            <button
              type="button"
              onClick={handleExport}
              disabled={!ready || exporting}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {exporting ? '导出中…' : '导出结果到节点'}
            </button>
          </div>
          {statusMsg && <div className="mt-1 text-[11px] text-muted-foreground">{statusMsg}</div>}
        </DialogHeader>

        {loadError && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">
            {loadError}
          </p>
        )}

        {/* 引擎编辑器 iframe 主体（完整三标签应用） */}
        <div className="relative flex min-h-0 flex-1 bg-white">
          <iframe
            ref={iframeRef}
            src={editorUrl}
            title="Depth Anything 引擎编辑器"
            allow="fullscreen"
            className="h-full w-full border-0"
          />
        </div>

        <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          浏览器本地推理（首次运行需从 HuggingFace CDN 下载模型）· 处理完成后点「导出结果到节点」把当前结果写回节点输出
        </div>
      </DialogContent>
    </Dialog>
  );
}
