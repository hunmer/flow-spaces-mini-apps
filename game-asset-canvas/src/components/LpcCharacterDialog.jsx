import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';
import { buildLpcWorkshopUrl } from '../utils/lpc-workshop';

/**
 * 角色工坊对话框：iframe（同源路径段 URL）加载 vendor
 * Universal-LPC-Spritesheet-Character-Generator 构建产物。页面由
 * lpc-bridge.js 注入「 导出到画布」按钮。
 *
 * 通信协议（iframe → 父，postMessage；见 vendor/.../lpc-bridge.js）：
 *   - lpc-workshop:ready { width, height }                  UI 挂载完成
 *   - lpc-workshop:export { dataUrl, width, height }        完整 spritesheet PNG
 *       dataUrl 经宿主 uploadFile 转 http URL 后 onSave([url])
 *       （不自动关闭对话框，可继续换装反复导出）
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(urls: string[]) => void} props.onSave 导出图片上传完成回调
 * @param {() => void} props.onClose
 */
export default function LpcCharacterDialog({ open, onSave, onClose }) {
  const iframeRef = useRef(null);
  const [workshopUrl, setWorkshopUrl] = useState('');
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  // 打开时构建同源 URL（静态产物不需要 fetch 重写，直接给 iframe src）
  useEffect(() => {
    if (!open) return;
    setReady(false);
    setLoadError('');
    setStatusMsg('正在加载角色工坊…（首次需加载部件元数据，约 1-3 秒）');
    try {
      setWorkshopUrl(buildLpcWorkshopUrl());
    } catch (err) {
      console.error('[lpc-character-dialog] build url failed:', err);
      setLoadError(err?.message || String(err));
    }
  }, [open]);

  // iframe → 父消息处理
  useEffect(() => {
    if (!open) return;
    const onMsg = async (event) => {
      // 只信自己 iframe 的消息（source 精确匹配）
      if (event.source !== iframeRef.current?.contentWindow) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object' || !msg.type) return;
      if (msg.type === 'lpc-workshop:ready') {
        setReady(true);
        setStatusMsg(`角色工坊已就绪（spritesheet ${msg.payload?.width || '?'}×${msg.payload?.height || '?'}）：左侧挑选部件，右下「 导出到画布」回传节点`);
      } else if (msg.type === 'lpc-workshop:export') {
        const payload = msg.payload || {};
        // 批量：{ items: [{ dataUrl, width, height }, ...] }；单张兼容旧协议 { dataUrl, width, height }
        const items = Array.isArray(payload.items) && payload.items.length
          ? payload.items
          : (payload.dataUrl ? [payload] : []);
        if (!items.length) {
          setStatusMsg('工坊没有发送图片');
          return;
        }
        try {
          setStatusMsg(`正在上传 ${items.length} 张 spritesheet…`);
          const AS = window.AgentSpaces;
          if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
          const urls = [];
          for (let i = 0; i < items.length; i++) {
            const dataUrl = items[i].dataUrl;
            if (!dataUrl) continue;
            const blob = await (await fetch(dataUrl)).blob();
            const file = new File([blob], `lpc-character-${Date.now()}-${i + 1}.png`, { type: blob.type || 'image/png' });
            const uploaded = await AS.uploadFile(file);
            const httpUrl = uploaded?.url || uploaded?.httpPath;
            if (httpUrl) urls.push(httpUrl);
          }
          if (urls.length) {
            setStatusMsg(`已导出 ${urls.length} 张 spritesheet 到节点产出`);
            onSaveRef.current?.(urls);
          } else {
            setStatusMsg('图片上传失败');
          }
        } catch (err) {
          console.error('[lpc-character-dialog] export upload failed:', err);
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
            <DialogTitle>🧙 角色工坊（LPC Spritesheet Generator）</DialogTitle>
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

        {/* 角色工坊 iframe 主体（同源路径段 URL，相对资源由宿主静态路由解析） */}
        <div className="relative flex min-h-0 flex-1 bg-black">
          {workshopUrl ? (
            <iframe
              ref={iframeRef}
              src={workshopUrl}
              title="角色工坊"
              className="h-full w-full border-0"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
              {loadError || '正在准备角色工坊页面…'}
            </div>
          )}
        </div>

        <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          左侧挑选身体/头发/衣服/武器等部件，右侧实时预览；点下载区的「 导出到画布」→ 完整 spritesheet 回传为节点产出 · 可连线下游
        </div>
      </DialogContent>
    </Dialog>
  );
}
