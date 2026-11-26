import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';

/**
 * 精灵堆叠对话框：iframe 加载本地拆分版 Sprite Stack Studio
 * （vendor/sprite-stack-studio/index.html）。
 *
 * 四视图 → sprite-stacking 切片（本地 Python）→ canvas 转台预览 →
 * 透明旋转 WebM（libvpx-vp9 + yuva420p，服务端 ffmpeg 编码）。
 *
 * 通信协议（vendor/sprite-stack-studio/js/host-bridge.js 已实现，同源 postMessage，前缀 sst:）：
 *   - iframe→父 `sst:ready`：工作台挂载完成
 *   - 父→iframe `sst:load-image`：payload = { dataUrl, fileName }（输入第一张注入为四视图）
 *   - iframe→父 `sst:loaded`：payload = { ok, width, height }
 *   - iframe→父 `sst:carve`：payload = { image, params }，父调本地服务
 *     `sprite_stack_carve` 切片 → 回 `sst:carved`：payload = { ok, error, slices, check, meta }
 *   - iframe→父 `sst:export`：payload = { slices, check, params }，父调 `sprite_stack_render`
 *     渲染透明 WebM 并上传，再上传切片条/检查图 → onSave({ videos, images })
 *     → 回 `sst:exported`：payload = { ok, url, error }
 *   - iframe→父 `sst:error`：payload = { message }
 *
 * iframe 同源（父页面 origin + srcFileUrl 路径段），无跨域阻断。
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {string[]} props.inputImages 输入图 URL（上传 + 上游连线），第一张注入为四视图
 * @param {(payload: { videos: string[], images: string[] }) => void} props.onSave
 * @param {() => void} props.onClose
 */
export default function SpriteStackDialog({ open, inputImages, onSave, onClose }) {
  const iframeRef = useRef(null);
  const readyRef = useRef(false);        // 工作台是否已就绪
  const injectedKeyRef = useRef('');     // 本轮注入的输入图指纹（避免重复注入）
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const progressTimerRef = useRef(null);   // 导出期间的进度轮询定时器
  const progressSeqRef = useRef(0);        // 防晚到轮询结果覆盖新状态
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [exporting, setExporting] = useState(false);

  const inputs = Array.isArray(inputImages) ? inputImages : [];

  // 构造 vendor/sprite-stack-studio/index.html 的同源 URL（与 PixelLighterDialog 同法解析 projectId）
  const editorUrl = (() => {
    const AS = window.AgentSpaces;
    let projectId = 'game-asset-canvas';
    if (AS?.srcFileUrl) {
      const sample = AS.srcFileUrl('x');
      const m = sample.match(/\/api\/mini-apps\/([^/]+)\/src\/file/);
      if (m) projectId = m[1];
    }
    return `${window.location.origin}/api/mini-apps/${projectId}/src/file/vendor/sprite-stack-studio/index.html`;
  })();

  // postMessage 到 iframe（同源，可直访 contentWindow；try/catch 兜底）
  const postToIframe = useCallback((type, payload = {}) => {
    try {
      const w = iframeRef.current?.contentWindow;
      if (!w) return false;
      w.postMessage({ type, payload }, window.location.origin);
      return true;
    } catch (err) {
      console.error('[sst-parent] postToIframe failed:', err);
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

  // 就绪后注入输入图（单图管线：取第一张作为四视图，按指纹去重）
  const injectImages = useCallback(async () => {
    if (!readyRef.current || !inputs.length) return;
    const key = inputs[0];
    if (injectedKeyRef.current === key) return;
    injectedKeyRef.current = key;
    setStatusMsg('正在载入输入图为四视图…');
    try {
      const dataUrl = await imageUrlToDataUrl(inputs[0]);
      const ok = postToIframe('sst:load-image', { dataUrl, fileName: '输入四视图.png' });
      if (!ok) throw new Error('postMessage 到 iframe 失败');
    } catch (err) {
      console.error('[sst-parent] inject image failed:', err);
      setLoadError(`输入图载入失败：${err?.message || String(err)}`);
    }
  }, [inputs, imageUrlToDataUrl, postToIframe]);

  // 切片请求：iframe → 本地 Python 服务 → 回传切片条（含可选法线/自发光）
  const handleCarve = useCallback(async (payload) => {
    try {
      const AS = window.AgentSpaces;
      if (!AS?.invokeService) throw new Error('服务调用能力不可用');
      setStatusMsg('正在本地切片…');
      const response = await AS.invokeService('sprite_stack_carve', {
        image: payload.image,
        params: payload.params,
      });
      postToIframe('sst:carved', {
        ok: true,
        slices: response.slices,
        check: response.check,
        normals: response.normals || null,
        emissive: response.emissive || null,
        meta: response.meta,
      });
      setStatusMsg(`切片完成：${response.meta?.count ?? '?'} 层，可调整预览与导出参数`);
    } catch (err) {
      console.error('[sst-parent] carve failed:', err);
      setLoadError(err?.message || String(err));
      postToIframe('sst:carved', { ok: false, error: err?.message || String(err) });
    }
  }, [postToIframe]);

  // 导出期间轮询 Python 侧进度镜像文件（不进渲染队列，实时）
  const stopProgressPolling = useCallback(() => {
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    progressSeqRef.current += 1; // 使在飞轮询失效
  }, []);

  const startProgressPolling = useCallback(() => {
    stopProgressPolling();
    const seq = (progressSeqRef.current += 1);
    progressTimerRef.current = setInterval(async () => {
      if (progressSeqRef.current !== seq) return;
      try {
        const AS = window.AgentSpaces;
        if (!AS?.invokeService) return;
        const p = await AS.invokeService('sprite_stack_progress', {});
        if (progressSeqRef.current !== seq || !p?.active) return;
        if (typeof p.message === 'string' && p.message) {
          setStatusMsg(p.message);
          postToIframe('sst:progress', { message: p.message });
        }
      } catch { /* 轮询失败静默忽略 */ }
    }, 800);
  }, [postToIframe, stopProgressPolling]);

  // 导出请求：iframe → 渲染（透明 WebM 或 sprite sheet）→ 上传产物 → onSave
  const handleExport = useCallback(async (payload) => {
    const isSheet = payload.params?.output === 'sheet';
    setExporting(true);
    startProgressPolling();
    try {
      const AS = window.AgentSpaces;
      if (!AS?.invokeService) throw new Error('服务调用能力不可用');
      if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
      setStatusMsg(isSheet ? '正在本地渲染旋转序列图…' : '正在本地渲染透明旋转视频（帧数多时需数十秒）…');
      const response = await AS.invokeService('sprite_stack_render', {
        slices: payload.slices,
        params: payload.params,
      });
      stopProgressPolling();

      const images = [];
      const pairs = [
        [payload.slices, 'sprite-stack-slices.png'],
        [payload.check, 'sprite-stack-check.png'],
        [payload.normals, 'sprite-stack-normals.png'],
        [payload.emissive, 'sprite-stack-emissive.png'],
      ].filter(([dataUrl]) => typeof dataUrl === 'string' && dataUrl);

      if (isSheet) {
        if (!response?.sheet) throw new Error('序列图渲染失败：未返回 sprite sheet');
        setStatusMsg('正在上传序列图…');
        const sheetBlob = await (await fetch(response.sheet)).blob();
        const sheetUploaded = await AS.uploadFile(new File([sheetBlob], 'sprite-stack-sheet.png', { type: 'image/png' }));
        const sheetUrl = sheetUploaded?.url || sheetUploaded?.httpPath;
        if (!sheetUrl) throw new Error('序列图上传未返回地址，请重试');
        images.push(sheetUrl);
      } else {
        if (!response?.video) throw new Error('视频渲染失败：未返回视频');
        setStatusMsg('正在上传视频…');
        const videoBlob = await (await fetch(response.video)).blob();
        const videoFile = new File([videoBlob], 'sprite-stack-turntable.webm', { type: 'video/webm' });
        const videoUploaded = await AS.uploadFile(videoFile);
        const videoUrl = videoUploaded?.url || videoUploaded?.httpPath;
        if (!videoUrl) throw new Error('视频上传未返回地址，请重试');
        let uploadedCount = 0;
        for (const [dataUrl, fileName] of pairs) {
          uploadedCount += 1;
          setStatusMsg(`正在上传切片产物 ${uploadedCount}/${pairs.length}…`);
          const imageBlob = await (await fetch(dataUrl)).blob();
          const imageUploaded = await AS.uploadFile(new File([imageBlob], fileName, { type: 'image/png' }));
          const imageUrl = imageUploaded?.url || imageUploaded?.httpPath;
          if (imageUrl) images.push(imageUrl);
        }
        setExporting(false);
        setStatusMsg('已导出透明旋转视频到节点');
        onSaveRef.current?.({ videos: [videoUrl], images });
        postToIframe('sst:exported', { ok: true, url: videoUrl });
        return;
      }

      // sheet 分支：继续上传切片条/检查图/法线/自发光
      let uploadedCount = 0;
      for (const [dataUrl, fileName] of pairs) {
        uploadedCount += 1;
        setStatusMsg(`正在上传附属图 ${uploadedCount}/${pairs.length}…`);
        const imageBlob = await (await fetch(dataUrl)).blob();
        const imageUploaded = await AS.uploadFile(new File([imageBlob], fileName, { type: 'image/png' }));
        const imageUrl = imageUploaded?.url || imageUploaded?.httpPath;
        if (imageUrl) images.push(imageUrl);
      }
      setExporting(false);
      setStatusMsg('已导出旋转序列图（sprite sheet）到节点');
      onSaveRef.current?.({ videos: [], images });
      postToIframe('sst:exported', { ok: true, url: images[0] });
    } catch (err) {
      console.error('[sst-parent] export failed:', err);
      stopProgressPolling();
      setExporting(false);
      setLoadError(err?.message || String(err));
      postToIframe('sst:exported', { ok: false, error: err?.message || String(err) });
    }
  }, [postToIframe, startProgressPolling, stopProgressPolling]);

  // 卸载/关闭时停止轮询
  useEffect(() => () => stopProgressPolling(), [stopProgressPolling]);

  // 全局 message 监听
  useEffect(() => {
    if (!open) return;
    const onMsg = async (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data || {};
      if (typeof msg !== 'object' || !msg.type) return;
      if (!msg.type.startsWith('sst:')) return;
      const payload = msg.payload || {};
      if (msg.type === 'sst:ready') {
        readyRef.current = true;
        setReady(true);
        setStatusMsg(inputs.length ? '工作台已就绪，准备载入四视图…' : '工作台已就绪（工具内也可直接载入 PNG）');
        injectImages();
      } else if (msg.type === 'sst:loaded') {
        if (payload.ok) {
          setStatusMsg(`已载入四视图（${payload.width} × ${payload.height}），正在自动切片…`);
        } else {
          setLoadError('四视图载入失败（格式不受支持）');
        }
      } else if (msg.type === 'sst:carve') {
        await handleCarve(payload);
      } else if (msg.type === 'sst:export') {
        await handleExport(payload);
      } else if (msg.type === 'sst:error') {
        setLoadError(payload.message || '工作台处理失败');
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [open, injectImages, handleCarve, handleExport]);

  // 打开时重置状态
  useEffect(() => {
    if (open) {
      readyRef.current = false;
      injectedKeyRef.current = '';
      setReady(false);
      setLoadError('');
      setExporting(false);
      setStatusMsg('正在加载精灵堆叠工作台…');
    }
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose?.(); }}>
      <DialogContent
        className="gap-0 p-0 overflow-hidden flex flex-col w-[92vw] max-w-[92vw] sm:max-w-none"
        style={{ width: '92vw', maxWidth: '92vw', maxHeight: '94vh', height: '94vh' }}
      >
        <DialogHeader className="px-4 py-3 border-b border-border !gap-0">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle>📦 精灵堆叠</DialogTitle>
            {exporting && <span className="text-[11px] text-muted-foreground">导出中，请勿关闭…</span>}
          </div>
          {statusMsg && <div className="mt-1 text-[11px] text-muted-foreground">{statusMsg}</div>}
        </DialogHeader>

        {loadError && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">
            {loadError}
          </p>
        )}

        {/* 工作台 iframe 主体 */}
        <div className="relative flex min-h-0 flex-1 bg-[#17171b]">
          <iframe
            ref={iframeRef}
            src={editorUrl}
            title="精灵堆叠工作台"
            allow="fullscreen"
            className="h-full w-full border-0"
          />
        </div>

        <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          输入图（第一张）作为四视图 · 工具内自动切片并实时转台预览 ·
          「导出旋转视频到节点」渲染带 Alpha 的 WebM 写回节点输出（output.videos），可直接连线视频展示节点
        </div>
      </DialogContent>
    </Dialog>
  );
}
