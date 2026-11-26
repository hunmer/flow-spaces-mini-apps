import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';
import { buildPixellabAnimUrl } from '../utils/pixellab-anim';

/**
 * Pixellab 动作模板预览对话框：iframe（同源路径段 URL）加载
 * vendor/pixellab-anim/pixellab-anim-preview.html（单文件构建产物，
 * 由 template.html + build.js 注入 data/fbx/three 等资源生成）。
 *
 * 页面复刻 pixellab.ai "Template Motion"：49 个 mannequin 骨骼动作 × 8 朝向，
 * 分类筛选（All/Movement/Combat/Interactions）、8fps 循环播放、帧滑块、
 * three.js 渲染紫色 stand-in 身体。
 *
 * 导出协议（iframe → parent postMessage，source 精确匹配 iframe）：
 *   { type: 'pixellab-anim:export', payload: {
 *       kind: 'video' | 'frames' | 'sheet',
 *       animId, dir, label,
 *       files: [{ name, dataUrl, mime }],
 *       frameCount?, grid? (sheet: {columns,rows,frameWidth,frameHeight,frames,fps})
 *   } }
 * video → 上传 webm → onSave({ videos: [url] })
 * frames → 逐张上传 png → onSave({ images: urls })
 * sheet → 上传 png → onSave({ images: [url] })（meta JSON 不上传，网格信息显示在状态条）
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {(output: { images?: string[], videos?: string[] }) => void} [props.onSave]
 *   导入完成回调，节点侧与 data.output 既有值合并
 */
export default function PixellabAnimDialog({ open, onClose, onSave }) {
  const [animUrl, setAnimUrl] = useState('');
  const [loadError, setLoadError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [importing, setImporting] = useState(false);
  const iframeRef = useRef(null);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  // 打开时构建同源 URL（静态单文件，直接给 iframe src）
  useEffect(() => {
    if (!open) return;
    setLoadError('');
    setStatusMsg('');
    try {
      setAnimUrl(buildPixellabAnimUrl());
    } catch (err) {
      console.error('[pixellab-anim-dialog] build url failed:', err);
      setLoadError(err?.message || String(err));
    }
  }, [open]);

  // dataUrl → 上传 → http URL
  const uploadDataUrl = async (dataUrl, name, mime) => {
    const AS = window.AgentSpaces;
    if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], name, { type: blob.type || mime || 'application/octet-stream' });
    const uploaded = await AS.uploadFile(file);
    const httpUrl = uploaded?.url || uploaded?.httpPath;
    if (!httpUrl) throw new Error('上传返回为空');
    return httpUrl;
  };

  // iframe → 父消息处理
  useEffect(() => {
    if (!open) return;
    const onMsg = async (event) => {
      // 只信自己 iframe 的消息（source 精确匹配）
      if (event.source !== iframeRef.current?.contentWindow) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object' || msg.type !== 'pixellab-anim:export') return;
      const p = msg.payload || {};
      const files = Array.isArray(p.files) ? p.files.filter((f) => f && f.dataUrl) : [];
      if (!files.length) {
        setStatusMsg('页面没有发送导出内容');
        return;
      }
      setImporting(true);
      try {
        if (p.kind === 'video') {
          const f = files[0];
          setStatusMsg(`正在上传视频 ${f.name}…`);
          const url = await uploadDataUrl(f.dataUrl, f.name, f.mime);
          onSaveRef.current?.({ videos: [url] });
          setStatusMsg(`已导入视频：${p.label || f.name}`);
        } else if (p.kind === 'frames') {
          const urls = [];
          for (let i = 0; i < files.length; i++) {
            setStatusMsg(`正在上传序列帧 ${i + 1} / ${files.length}…`);
            urls.push(await uploadDataUrl(files[i].dataUrl, files[i].name, files[i].mime));
          }
          onSaveRef.current?.({ images: urls });
          setStatusMsg(`已导入 ${urls.length} 张序列帧：${p.label || ''}`);
        } else if (p.kind === 'sheet') {
          const png = files.find((f) => (f.mime || '').startsWith('image/')) || files[0];
          setStatusMsg(`正在上传精灵图 ${png.name}…`);
          const url = await uploadDataUrl(png.dataUrl, png.name, png.mime);
          onSaveRef.current?.({ images: [url] });
          const g = p.grid;
          const gridTxt = g ? `（${g.columns}×${g.rows} 网格 · ${g.frames} 帧 · ${g.frameWidth}×${g.frameHeight}）` : '';
          setStatusMsg(`已导入精灵图：${p.label || ''} ${gridTxt}`);
        }
      } catch (err) {
        console.error('[pixellab-anim-dialog] import failed:', err);
        setStatusMsg(`导入失败：${err?.message || err}`);
      } finally {
        setImporting(false);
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
            <DialogTitle>🏃 动作模板预览</DialogTitle>
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            49 个 mannequin 骨骼动作 × 8 朝向 · 左侧选动作，右侧预览播放（8fps），右上导出可下载或导入到画布
          </div>
        </DialogHeader>

        {loadError && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">
            {loadError}
          </p>
        )}
        {(statusMsg || importing) && (
          <p
            className={`px-4 py-1.5 text-[11px] whitespace-pre-wrap border-b border-border ${
              statusMsg.startsWith('导入失败') ? 'text-red-500' : 'text-muted-foreground'
            }`}
            data-testid="pixellab-anim-status"
          >
            {importing ? '⏳ ' : ''}{statusMsg}
          </p>
        )}

        {/* 预览页 iframe 主体（同源路径段 URL，单文件产物无外部资源） */}
        <div className="relative flex min-h-0 flex-1 bg-black">
          {animUrl ? (
            <iframe
              ref={iframeRef}
              src={animUrl}
              title="动作模板预览"
              className="h-full w-full border-0"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
              {loadError || '正在准备预览页面…'}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
