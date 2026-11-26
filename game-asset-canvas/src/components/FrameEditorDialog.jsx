import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';

/**
 * 帧编辑器（FrameStudio）对话框：iframe 加载本地 framepacker 构建产物
 * （vendor/framepacker/dist/index.html）。
 *
 * 通信协议（双向，同源 postMessage）：
 *   - iframe→父 `framestudio:ready`：
 *       FrameStudio 挂载完成后通知宿主；父收到后（若有上游输入）立即回发注入消息。
 *   - 父→iframe `framestudio:import-from-node`：
 *       payload = { files: [{ name, url }] }（http URL，iframe 同源 fetch 成 File），
 *       把上游连线输入导入为编辑素材。
 *   - iframe→父 `framestudio:export-to-node`：
 *       payload = { files: [{ name, mimeType, dataUrl }] }
 *       导出对话框点【导出到节点】触发；Dialog 把每个 dataUrl 经宿主
 *       uploadFile 转 http URL，按 mimeType 分流后一次性 onExport(result)。
 *       result = { images: string[], videos: string[], files: [{name,size,url}] }
 *       （图片类进 images、视频类进 videos、ZIP 等归档进 files）
 *
 * iframe 同源（父页面 origin + srcFileUrl 路径段），无跨域阻断。
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {string[]} [props.inputImages] 上游连线的图片 URL（打开时注入 iframe）
 * @param {string[]} [props.inputVideos] 上游连线的视频 URL（打开时注入 iframe）
 * @param {(result: {images: string[], videos: string[], files: Array<{name: string, size: number, url: string}>}) => void} props.onExport
 * @param {() => void} props.onClose
 */
export default function FrameEditorDialog({ open, inputImages = [], inputVideos = [], onExport, onClose }) {
  const [loaded, setLoaded] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [loadError, setLoadError] = useState('');
  const iframeRef = useRef(null);
  const pendingInputRef = useRef(null);
  const sentInputRef = useRef(false);
  const onExportRef = useRef(onExport);
  onExportRef.current = onExport;

  // 上游输入文件清单（url → iframe fetch 成 File），name 从 URL 尾段提取
  const inputFiles = useMemo(
    () => [...inputImages, ...inputVideos].filter(Boolean).map((url) => ({
      url,
      name: decodeURIComponent(String(url).split('?')[0].split('/').pop() || 'upstream-input'),
    })),
    [inputImages, inputVideos]
  );
  // 发送用快照存在 ref：iframe ready 时用的是「打开对话框那一刻」的输入，
  // 避免 Dialog 存续期间上游变化导致重复/错序注入
  pendingInputRef.current = inputFiles;

  const sendInputsToIframe = useCallback(() => {
    if (sentInputRef.current) return; // ready 可能重复，单次注入
    const win = iframeRef.current?.contentWindow;
    const files = pendingInputRef.current || [];
    if (!win || !files.length) return;
    sentInputRef.current = true;
    win.postMessage({ type: 'framestudio:import-from-node', payload: { files } }, window.location.origin);
    setStatusMsg(`已注入 ${files.length} 个上游输入`);
  }, []);

  // 构造 FrameStudio index.html 的同源 URL（projectId 解析同 DirectorDeskDialog）
  const editorUrl = useMemo(() => {
    const AS = window.AgentSpaces;
    let projectId = 'game-asset-canvas';
    if (AS?.srcFileUrl) {
      const sample = AS.srcFileUrl('x');
      const m = sample.match(/\/api\/mini-apps\/([^/]+)\/src\/file/);
      if (m) projectId = m[1];
    }
    return `${window.location.origin}/api/mini-apps/${projectId}/src/file/vendor/framepacker/dist/index.html`;
  }, []);

  // 「导出到节点」：接收 iframe 产物 → uploadFile → 按 mimeType 分流 → onExport
  const handleExportMessage = useCallback(async (payload) => {
    const files = payload?.files || [];
    if (!files.length) {
      setStatusMsg('没有收到导出内容');
      return;
    }
    try {
      const AS = window.AgentSpaces;
      if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
      const images = [];
      const videos = [];
      const exported = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setStatusMsg(`上传中 ${i + 1}/${files.length}…`);
        const blob = await (await fetch(f.dataUrl)).blob();
        const file = new File([blob], f.name || `framestudio-export-${i + 1}`, {
          type: blob.type || f.mimeType || 'application/octet-stream',
        });
        const uploaded = await AS.uploadFile(file);
        const httpUrl = uploaded?.url || uploaded?.httpPath;
        if (!httpUrl) continue;
        const mime = file.type || '';
        if (mime.startsWith('image/')) images.push(httpUrl);
        else if (mime.startsWith('video/')) videos.push(httpUrl);
        exported.push({ name: file.name, size: blob.size, url: httpUrl });
      }
      const total = images.length + videos.length;
      setStatusMsg(
        total || exported.length
          ? `已导出到节点：${exported.length} 个文件（图片 ${images.length} · 视频 ${videos.length}）`
          : '上传失败',
      );
      if (exported.length) {
        onExportRef.current?.({ images, videos, files: exported });
      }
    } catch (err) {
      console.error('[frame-editor-parent] export upload failed:', err);
      setLoadError(`导出上传失败：${err?.message || String(err)}`);
    }
  }, []);

  // Dialog 每次打开：iframe 重新挂载，重置「已注入」标记，允许本次会话注入
  useEffect(() => {
    if (open) sentInputRef.current = false;
  }, [open, inputImages, inputVideos]);

  // message 监听（open 时挂载，origin 校验同源）
  useEffect(() => {
    if (!open) return;
    const onMsg = async (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data || {};
      if (typeof msg !== 'object' || !msg.type) return;
      if (msg.type === 'framestudio:export-to-node') {
        await handleExportMessage(msg.payload);
      } else if (msg.type === 'framestudio:ready') {
        // FrameStudio 挂载完成：注入上游连线输入（如有）
        sendInputsToIframe();
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [open, handleExportMessage, sendInputsToIframe]);

  // 打开时重置状态（同 DirectorDeskDialog 的 open useEffect 模式）
  useEffect(() => {
    if (open) {
      setLoaded(false);
      setLoadError('');
      setStatusMsg('');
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
            <DialogTitle>🎬 帧编辑器</DialogTitle>
          </div>
          {(statusMsg || !loaded) && (
            <div className="mt-1 text-[11px] text-muted-foreground">
              {statusMsg || '正在加载 FrameStudio…'}
            </div>
          )}
        </DialogHeader>

        {loadError && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">
            {loadError}
          </p>
        )}

        {/* FrameStudio iframe 主体 */}
        <div className="relative flex min-h-0 flex-1 bg-[#F5F9FF]">
          {!loaded && (
            <div className="absolute inset-0 z-10 flex items-center justify-center text-xs text-muted-foreground">
              正在加载帧编辑器…
            </div>
          )}
          <iframe
            ref={iframeRef}
            src={editorUrl}
            title="帧编辑器"
            onLoad={() => setLoaded(true)}
            className="h-full w-full border-0"
          />
        </div>

        <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          浏览器本地处理 · 导出对话框可「导出文件」下载到本机，或「导出到节点」作为画布节点产出供下游连线
        </div>
      </DialogContent>
    </Dialog>
  );
}
