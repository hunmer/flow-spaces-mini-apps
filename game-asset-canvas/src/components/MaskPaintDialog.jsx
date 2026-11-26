import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  Button, Loader, Download,
} from '@flow-spaces/ui';

// 输入签名：用于判断持久化快照是否可恢复（输入图列表变化则丢弃）
const inputSignature = (urls) => (urls || []).filter(Boolean).join('|');

// 与 vendor/litecanvas/src/services/maskBridge.ts 的协议常量一致
const MSG_MASK_READY = 'litecanvas:mask-ready';
const MSG_MASK_LOAD = 'litecanvas:mask-load';
const MSG_MASK_CHANGE = 'litecanvas:mask-change';
const MSG_MASK_EXPORT = 'litecanvas:mask-export';
const MSG_MASK_EXPORTED = 'litecanvas:mask-exported';

/**
 * 蒙版绘制对话框：iframe 加载本地 LiteCanvas 构建产物的蒙版模式
 * （vendor/litecanvas/dist/index.html?mode=mask），替换原内置 fabric.js 实现。
 *
 * 通信协议（vendor/litecanvas/src/services/maskBridge.ts 已实现，同源 postMessage）：
 *   - iframe→父 `litecanvas:mask-ready`：蒙版绘制器挂载完成
 *   - 父→iframe `litecanvas:mask-load`：
 *       payload = { mode, exportMode, images: [{ url, dataUrl, fileName, initialOps }] }
 *       输入图逐张转 dataUrl 注入；initialOps 取 initialData.perImage[url].ops 恢复历史笔触
 *   - iframe→父 `litecanvas:mask-change`：payload = { perImage, canExport }
 *       笔触变化防抖回传，经 onDataChange 写回 data.paintData（持久化格式与原实现一致）
 *   - 父→iframe `litecanvas:mask-export`：请求导出全部蒙版
 *   - iframe→父 `litecanvas:mask-exported`：
 *       payload = { images: [{ dataUrl, fileName }] }，每张经宿主 uploadFile
 *       转 http URL 后一次性 onSave(urls)，成功后关闭对话框
 *
 * 蒙版模式下的画布工具（画笔/套索/矩形/橡皮/撤销/重做/清空/多图切换）全部在
 * iframe 内部渲染；LiteCanvas 原编辑器工具栏（TopBar/LeftToolbar/RightPanel）隐藏。
 *
 * @param {boolean} props.open
 * @param {string[]} props.inputImages 输入图 URL
 * @param {object} [props.initialData] 节点持久化快照 { inputSignature, perImage: { [url]: {imgW,imgH,ops} } }
 * @param {'default'|'binary-mask'} [props.mode] 二值蒙版模式会把输入图作为初始蒙版并锁定白色绘制
 * @param {'black-white'|'alpha-mask'} [props.exportMode] alpha 蒙版导出（GPT-Image 等）
 * @param {(data:object)=>void} [props.onDataChange]
 * @param {(urls:string[])=>void} props.onSave 蒙版上传完成回调
 * @param {()=>void} props.onClose
 */
export default function MaskPaintDialog({
  open, inputImages, initialData, mode = 'default', exportMode = 'black-white',
  onDataChange, onSave, onClose,
}) {
  const binaryMaskMode = mode === 'binary-mask';
  const iframeRef = useRef(null);
  const readyRef = useRef(false);        // 蒙版绘制器是否已就绪
  const injectedKeyRef = useRef('');     // 本轮注入的输入图指纹（避免重复注入）
  const inputsRef = useRef([]);          // 输入图镜像（message 回调读最新值）
  inputsRef.current = Array.isArray(inputImages) ? inputImages.filter(Boolean) : [];
  const initialDataRef = useRef(initialData);
  initialDataRef.current = initialData;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const exportModeRef = useRef(exportMode);
  exportModeRef.current = exportMode;
  const onDataChangeRef = useRef(onDataChange);
  onDataChangeRef.current = onDataChange;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  const [ready, setReady] = useState(false);
  const [canExport, setCanExport] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [exporting, setExporting] = useState(false);

  // 构造 LiteCanvas dist/index.html?mode=mask 的同源 URL（参考 LiteCanvasDialog 的 projectId 解析）
  const editorUrl = (() => {
    const AS = window.AgentSpaces;
    let projectId = 'game-asset-canvas';
    if (AS?.srcFileUrl) {
      const sample = AS.srcFileUrl('x');
      const m = sample.match(/\/api\/mini-apps\/([^/]+)\/src\/file/);
      if (m) projectId = m[1];
    }
    return `${window.location.origin}/api/mini-apps/${projectId}/src/file/vendor/litecanvas/dist/index.html?mode=mask`;
  })();

  // postMessage 到 iframe（同源）
  const postToIframe = useCallback((type, payload = {}) => {
    try {
      const w = iframeRef.current?.contentWindow;
      if (!w) return false;
      w.postMessage({ type, payload }, window.location.origin);
      return true;
    } catch (err) {
      console.error('[maskpaint-parent] postToIframe failed:', err);
      return false;
    }
  }, []);

  // 把一张图 URL 转成 dataUrl（fetch 同源 / proxyImageUrl）
  const imageUrlToDataUrl = useCallback(async (url) => {
    const AS = window.AgentSpaces;
    const proxied = AS?.proxyImageUrl ? AS.proxyImageUrl(url) : url;
    const resp = await fetch(proxied);
    if (!resp.ok) throw new Error(`图片下载失败: ${resp.status}`);
    const blob = await resp.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('图片转 base64 失败'));
      reader.readAsDataURL(blob);
    });
  }, []);

  // 就绪后注入输入图 + 恢复快照（按指纹去重）
  const injectImages = useCallback(async () => {
    if (!readyRef.current) return;
    const inputs = inputsRef.current;
    if (!inputs.length) { setLoadError('没有输入图片'); return; }
    const key = inputs.join('|');
    if (injectedKeyRef.current === key) return;
    injectedKeyRef.current = key;
    setStatusMsg(`正在载入 ${inputs.length} 张输入图…`);
    try {
      // 快照可恢复性判定（与原实现一致：输入签名匹配才恢复）
      const saved = initialDataRef.current;
      const canRestore = !!saved && saved.inputSignature === inputSignature(inputs)
        && saved.perImage && typeof saved.perImage === 'object';
      const savedPerImage = canRestore ? saved.perImage : null;

      const images = [];
      for (let i = 0; i < inputs.length; i++) {
        const url = inputs[i];
        images.push({
          url,
          dataUrl: await imageUrlToDataUrl(url),
          fileName: `输入图-${i + 1}.png`,
          initialOps: Array.isArray(savedPerImage?.[url]?.ops) ? savedPerImage[url].ops : [],
        });
      }
      const ok = postToIframe(MSG_MASK_LOAD, {
        mode: modeRef.current,
        exportMode: exportModeRef.current,
        images,
      });
      if (!ok) throw new Error('postMessage 到 iframe 失败');
      setStatusMsg(`已载入 ${images.length} 张输入图，可开始绘制`);
    } catch (err) {
      console.error('[maskpaint-parent] inject images failed:', err);
      setLoadError(`输入图载入失败：${err?.message || String(err)}`);
    }
  }, [imageUrlToDataUrl, postToIframe]);

  // 全局 message 监听
  useEffect(() => {
    if (!open) return;
    const onMsg = async (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data || {};
      if (typeof msg !== 'object' || !msg.type) return;

      if (msg.type === MSG_MASK_READY) {
        readyRef.current = true;
        setReady(true);
        setStatusMsg('蒙版绘制器已就绪');
        injectImages();
      } else if (msg.type === MSG_MASK_CHANGE) {
        // 笔触快照回传 → 写回节点持久化（key 仍为宿主图片 URL，格式与原实现一致）
        setCanExport(!!msg.payload?.canExport);
        const fn = onDataChangeRef.current;
        if (typeof fn !== 'function') return;
        const inputs = inputsRef.current;
        const perImage = msg.payload?.perImage || {};
        const filtered = {};
        for (const [url, entry] of Object.entries(perImage)) {
          if (inputs.includes(url) && entry && typeof entry === 'object') {
            filtered[url] = { imgW: entry.imgW, imgH: entry.imgH, ops: entry.ops || [] };
          }
        }
        fn({ inputSignature: inputSignature(inputs), perImage: filtered });
      } else if (msg.type === MSG_MASK_EXPORTED) {
        // 导出列表：每张 dataUrl → uploadFile → 收集 httpUrl → onSave → onClose
        const images = msg.payload?.images || [];
        if (!images.length) {
          setExporting(false);
          setLoadError(`导出失败：${msg.payload?.error || '没有可导出的蒙版'}`);
          return;
        }
        try {
          const AS = window.AgentSpaces;
          if (!AS?.uploadFile) throw new Error('宿主未提供 uploadFile 能力');
          const urls = [];
          for (let i = 0; i < images.length; i++) {
            const dataUrl = images[i].dataUrl;
            const fileName = images[i].fileName || `mask-${i + 1}.png`;
            const blob = await (await fetch(dataUrl)).blob();
            const file = new File([blob], fileName, { type: blob.type || 'image/png' });
            const uploaded = await AS.uploadFile(file);
            const httpUrl = uploaded?.url || uploaded?.httpPath;
            if (httpUrl) urls.push(httpUrl);
            setStatusMsg(`导出中 ${i + 1}/${images.length}…`);
          }
          setExporting(false);
          if (urls.length) {
            setStatusMsg(`已导出 ${urls.length} 张蒙版`);
            await onSaveRef.current?.(urls);
            onClose?.(); // 导出成功后关闭对话框
          } else {
            setLoadError('蒙版图片上传失败');
          }
        } catch (err) {
          console.error('[maskpaint-parent] exported upload failed:', err);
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
      setCanExport(false);
      setLoadError('');
      setExporting(false);
      setStatusMsg('正在加载蒙版绘制器…');
    }
  }, [open]);

  // 底部「导出蒙版」按钮：请求 iframe 导出全部蒙版
  const handleExport = useCallback(() => {
    if (!readyRef.current || exporting) return;
    setExporting(true);
    setStatusMsg('正在导出蒙版…');
    const ok = postToIframe(MSG_MASK_EXPORT, {});
    if (!ok) {
      setExporting(false);
      setLoadError('蒙版绘制器尚未就绪');
    }
  }, [exporting, postToIframe]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose?.(); }}>
      <DialogContent
        className="!w-[80vw] !max-w-[80vw] gap-0 overflow-hidden p-0 flex flex-col"
        style={{ height: '92vh', maxHeight: '92vh' }}
      >
        <DialogHeader className="flex-row items-center justify-between space-y-0 border-b border-border px-4 py-3 !gap-0">
          <div>
            <DialogTitle>{binaryMaskMode ? '重绘部件蒙版' : '蒙版绘制'}</DialogTitle>
            <DialogDescription className="text-[11px]">
              {binaryMaskMode
                ? '白色为保留区域。使用白色画笔、套索或矩形补画，使用橡皮删除区域。'
                : '支持画笔（可调大小）/ 自由套索 / 矩形选区，可选颜色填充/绘制。橡皮擦挖洞。导出蒙版图供下游使用。'}
            </DialogDescription>
          </div>
          {statusMsg && <div className="text-[11px] text-muted-foreground whitespace-nowrap">{statusMsg}</div>}
        </DialogHeader>

        {loadError && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">{loadError}</p>
        )}

        {/* 画布区：iframe 蒙版绘制器（工具栏在 iframe 内，LiteCanvas 编辑器工具栏已隐藏） */}
        <div className="relative min-h-0 flex-1 bg-[#0f172a]">
          {!ready && (
            <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-background/60 text-sm text-muted-foreground">
              <Loader className="h-4 w-4 animate-spin" /> 加载蒙版绘制器…
            </div>
          )}
          <iframe
            ref={iframeRef}
            src={open ? editorUrl : 'about:blank'}
            title="蒙版绘制器"
            className="absolute inset-0 h-full w-full border-0"
            onError={() => setLoadError('蒙版绘制器加载失败（vendor/litecanvas/dist 未构建？）')}
          />
        </div>

        {/* 底部操作 */}
        <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5">
          <div className="text-[11px] text-muted-foreground">
            {binaryMaskMode ? '输入图作为初始蒙版，可编辑原蒙版' : '白色为选中区域；关闭后重新打开可恢复笔触'}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => onClose?.()} disabled={exporting}>
              取消
            </Button>
            <Button size="sm" onClick={handleExport} disabled={exporting || !canExport}>
              {exporting ? <><Loader className="mr-1 h-3.5 w-3.5 animate-spin" /> 导出中…</> : <><Download className="mr-1 h-3.5 w-3.5" /> 导出蒙版</>}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
