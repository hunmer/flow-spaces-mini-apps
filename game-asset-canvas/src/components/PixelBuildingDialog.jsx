import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';
import { buildTbWorkshopSrcdoc } from '../utils/tb-workshop';

/**
 * 建筑工坊对话框：iframe（srcdoc）加载 vendor parametric-topdown-pixel-architecture
 * 原版网页。页面由桥接脚本注入「导出到画布」按钮。
 *
 * 通信协议（iframe → 父，同源 postMessage；见 utils/tb-workshop.js）：
 *   - tb-workshop:ready                    首帧渲染完成
 *   - tb-workshop:export { images: [{ dataUrl, fileName }], config }
 *       每张 dataUrl 经宿主 uploadFile 转 http URL，全部上传后 onSave(urls)
 *       （不自动关闭对话框，可继续调整参数反复导出）
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(urls: string[]) => void} props.onSave 导出图片上传完成回调
 * @param {() => void} props.onClose
 */
export default function PixelBuildingDialog({ open, onSave, onClose }) {
  const iframeRef = useRef(null);
  const [srcdoc, setSrcdoc] = useState('');
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  // 打开时构建 srcdoc（fetch index.html + 重写资源引用）
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSrcdoc('');
    setReady(false);
    setLoadError('');
    setStatusMsg('正在加载建筑工坊…（首次需解码材质图集，约 1-3 秒）');
    buildTbWorkshopSrcdoc()
      .then((html) => { if (!cancelled) setSrcdoc(html); })
      .catch((err) => {
        console.error('[pixel-building-dialog] build srcdoc failed:', err);
        if (!cancelled) setLoadError(err?.message || String(err));
      });
    return () => { cancelled = true; };
  }, [open]);

  // iframe → 父消息处理
  useEffect(() => {
    if (!open) return;
    const onMsg = async (event) => {
      // srcdoc iframe 的 origin 是 "null"，改用 source 精确匹配自己的 iframe
      if (event.source !== iframeRef.current?.contentWindow) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object' || !msg.type) return;
      if (msg.type === 'tb-workshop:ready') {
        setReady(true);
        setStatusMsg('建筑工坊已就绪：左侧调参数，下方「 导出到画布」把当前画面写入节点');
      } else if (msg.type === 'tb-workshop:export') {
        const images = msg.payload?.images || [];
        if (!images.length) {
          setStatusMsg('工坊没有发送图片');
          return;
        }
        try {
          const AS = window.AgentSpaces;
          if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
          const urls = [];
          for (let i = 0; i < images.length; i++) {
            const blob = await (await fetch(images[i].dataUrl)).blob();
            const file = new File([blob], images[i].fileName || `pixel-building-${i + 1}.png`, { type: blob.type || 'image/png' });
            const uploaded = await AS.uploadFile(file);
            const httpUrl = uploaded?.url || uploaded?.httpPath;
            if (httpUrl) urls.push(httpUrl);
            setStatusMsg(`导出中 ${i + 1}/${images.length}…`);
          }
          if (urls.length) {
            setStatusMsg(`已导出 ${urls.length} 张到节点产出`);
            onSaveRef.current?.(urls);
          } else {
            setStatusMsg('图片上传失败');
          }
        } catch (err) {
          console.error('[pixel-building-dialog] export upload failed:', err);
          setStatusMsg(`导出失败：${err?.message || err}`);
        }
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose?.(); }}>
      <DialogContent
        className="gap-0 p-0 overflow-hidden flex flex-col w-[92vw] max-w-[92vw] sm:max-w-none"
        style={{ width: '92vw', maxWidth: '92vw', maxHeight: '94vh', height: '94vh' }}
      >
        <DialogHeader className="px-4 py-3 border-b border-border !gap-0">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle>🏛️ 建筑工坊</DialogTitle>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">{ready ? '已就绪' : '加载中…'}</span>
            </div>
          </div>
          {statusMsg && <div className="mt-1 text-[11px] text-muted-foreground">{statusMsg}</div>}
        </DialogHeader>

        {loadError && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">
            {loadError}
          </p>
        )}

        {/* 建筑工坊 iframe 主体（srcdoc：资源引用已重写为绝对 srcFileUrl） */}
        <div className="relative flex min-h-0 flex-1 bg-black">
          {srcdoc ? (
            <iframe
              ref={iframeRef}
              srcDoc={srcdoc}
              title="建筑工坊"
              className="h-full w-full border-0"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
              {loadError || '正在准备建筑工坊页面…'}
            </div>
          )}
        </div>

        <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          在工坊里调好建筑后，点页面下方「 导出到画布 / 全部方向到画布」→ 图片自动回传为节点产出 · 可连线下游
        </div>
      </DialogContent>
    </Dialog>
  );
}
