import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button, Crop, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, Loader,
} from '@flow-spaces/ui';

// 与 vendor/litecanvas/src/services/cropBridge.ts 的协议常量一致
const MSG_CROP_READY = 'litecanvas:crop-ready';
const MSG_CROP_LOAD = 'litecanvas:crop-load';
const MSG_CROP_APPLY = 'litecanvas:crop-apply';
const MSG_CROP_APPLIED = 'litecanvas:crop-applied';

// 与原实现一致的两位小数（PROCESSORS.crop custom 模式百分比参数）
function round2(v) {
  return Math.round(v * 100) / 100;
}

/**
 * 可视化裁切对话框：iframe 加载本地 LiteCanvas 构建产物的裁切模式
 * （vendor/litecanvas/dist/index.html?mode=crop），替换原内置选区实现。
 *
 * 两条使用路径（onRun 回调统一收口，组件不关心执行细节，与原实现一致）：
 * 1. 图片展示节点菜单「裁切图片」→ Canvas 直接挂载（快速执行，nodeId=null，只写生成记录）
 * 2. 裁切节点 CropNode 内嵌（nodeId=节点 id，产出回填节点）
 *
 * 通信协议（vendor/litecanvas/src/services/cropBridge.ts 已实现，同源 postMessage）：
 *   - iframe→父 `litecanvas:crop-ready`：裁切器挂载完成
 *   - 父→iframe `litecanvas:crop-load`：payload = { images: [{ url, dataUrl, fileName }] }
 *       输入图逐张转 dataUrl 注入；选区在首图上交互，多图应用同一选区
 *   - 父→iframe `litecanvas:crop-apply`：请求确认当前选区
 *   - iframe→父 `litecanvas:crop-applied`：payload = { rect: {x,y,w,h}, imgW, imgH }
 *       rect 为 0-100 百分比（相对原图宽高），宿主转成
 *       { mode:'custom', x, y, w, h } 交 image-ops PROCESSORS.crop 本地执行
 *       ——执行/持久化/生成记录链路与原实现完全一致
 *
 * 拖框 / 移动 / 四角拉伸 / 比例锁定 / 三分线等交互在 iframe 内部渲染
 * （CropApp.tsx）；LiteCanvas 原编辑器工具栏（TopBar/LeftToolbar/RightPanel）隐藏。
 *
 * @param {boolean} props.open
 * @param {string[]} props.images 输入图 URL
 * @param {()=>void} props.onClose
 * @param {(params:object, list:string[])=>Promise<void>} props.onRun
 */
export default function CropDialog({ open, images, onClose, onRun }) {
  const list = Array.isArray(images) ? images.filter(Boolean) : [];

  const iframeRef = useRef(null);
  const readyRef = useRef(false);      // 裁切器是否已就绪
  const injectedKeyRef = useRef('');   // 本轮注入的输入图指纹（避免重复注入）
  const listRef = useRef([]);
  listRef.current = list;
  const onRunRef = useRef(onRun);
  onRunRef.current = onRun;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [ready, setReady] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // 构造 LiteCanvas dist/index.html?mode=crop 的同源 URL（参考 LiteCanvasDialog 的 projectId 解析）
  const editorUrl = (() => {
    const AS = window.AgentSpaces;
    let projectId = 'game-asset-canvas';
    if (AS?.srcFileUrl) {
      const sample = AS.srcFileUrl('x');
      const m = sample.match(/\/api\/mini-apps\/([^/]+)\/src\/file/);
      if (m) projectId = m[1];
    }
    return `${window.location.origin}/api/mini-apps/${projectId}/src/file/vendor/litecanvas/dist/index.html?mode=crop`;
  })();

  // postMessage 到 iframe（同源）
  const postToIframe = useCallback((type, payload = {}) => {
    try {
      const w = iframeRef.current?.contentWindow;
      if (!w) return false;
      w.postMessage({ type, payload }, window.location.origin);
      return true;
    } catch (err) {
      console.error('[croppaint-parent] postToIframe failed:', err);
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

  // 就绪后注入输入图（按指纹去重；选区在首图上交互，多图同选区）
  const injectImages = useCallback(async () => {
    if (!readyRef.current) return;
    const inputs = listRef.current;
    if (!inputs.length) { setError('没有输入图片'); return; }
    const key = inputs.join('|');
    if (injectedKeyRef.current === key) return;
    injectedKeyRef.current = key;
    setStatusMsg(`正在载入 ${inputs.length} 张输入图…`);
    try {
      const imgs = [];
      for (let i = 0; i < inputs.length; i++) {
        const url = inputs[i];
        imgs.push({
          url,
          dataUrl: await imageUrlToDataUrl(url),
          fileName: `输入图-${i + 1}.png`,
        });
      }
      const ok = postToIframe(MSG_CROP_LOAD, { images: imgs });
      if (!ok) throw new Error('postMessage 到 iframe 失败');
      setStatusMsg(imgs.length > 1 ? `已载入 ${imgs.length} 张图，将对全部图应用同一选区` : '已载入图片，可拖框选择裁切区域');
    } catch (err) {
      console.error('[croppaint-parent] inject images failed:', err);
      setError(`输入图载入失败：${err?.message || String(err)}`);
    }
  }, [imageUrlToDataUrl, postToIframe]);

  // 全局 message 监听
  useEffect(() => {
    if (!open) return;
    const onMsg = async (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data || {};
      if (typeof msg !== 'object' || !msg.type) return;

      if (msg.type === MSG_CROP_READY) {
        readyRef.current = true;
        setReady(true);
        setStatusMsg('裁切器已就绪');
        injectImages();
      } else if (msg.type === MSG_CROP_APPLIED) {
        // iframe 回传百分比选区 → 转换后走与原实现完全一致的 onRun 执行链路
        const rect = msg.payload?.rect;
        if (!rect || typeof rect.x !== 'number') {
          setRunning(false);
          setError(`裁切失败：${msg.payload?.error || '未获得有效选区'}`);
          return;
        }
        try {
          setStatusMsg('正在裁切…');
          await onRunRef.current?.(
            {
              mode: 'custom',
              x: round2(rect.x),
              y: round2(rect.y),
              w: round2(rect.w),
              h: round2(rect.h),
            },
            listRef.current,
          );
          setStatusMsg('裁切完成');
          onCloseRef.current?.(); // 裁切成功后关闭对话框（与原 handleSubmit 一致）
        } catch (err) {
          setError(err?.message || String(err));
        } finally {
          setRunning(false);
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
      setRunning(false);
      setError('');
      setStatusMsg('正在加载裁切器…');
    }
  }, [open]);

  // 底部「裁切」按钮：请求 iframe 确认当前选区（结果经 crop-applied 回传）
  const handleSubmit = useCallback(() => {
    if (!readyRef.current || running) return;
    setError('');
    setRunning(true);
    const ok = postToIframe(MSG_CROP_APPLY, {});
    if (!ok) {
      setRunning(false);
      setError('裁切器尚未就绪');
    }
  }, [running, postToIframe]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !running) onClose?.(); }}>
      <DialogContent
        className="!w-[80vw] !max-w-[80vw] gap-0 overflow-hidden p-0 flex flex-col"
        style={{ height: '92vh', maxHeight: '92vh' }}
      >
        <DialogHeader className="flex-row items-center justify-between space-y-0 border-b border-border px-4 py-3 !gap-0">
          <div>
            <DialogTitle className="flex items-center gap-1.5">
              <Crop className="h-4 w-4" />
              裁切图片
            </DialogTitle>
            <DialogDescription className="text-[11px]">
              在图上拖框 / 移动 / 四角拉伸选区，支持比例锁定与三分构图线；多图应用同一选区。
            </DialogDescription>
          </div>
          {statusMsg && <div className="text-[11px] text-muted-foreground whitespace-nowrap">{statusMsg}</div>}
        </DialogHeader>

        {error && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">{error}</p>
        )}

        {/* 画布区：iframe 裁切器（工具栏在 iframe 内，LiteCanvas 编辑器工具栏已隐藏） */}
        <div className="relative min-h-0 flex-1 bg-[#0f172a]">
          {!ready && (
            <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-background/60 text-sm text-muted-foreground">
              <Loader className="h-4 w-4 animate-spin" /> 加载裁切器…
            </div>
          )}
          <iframe
            ref={iframeRef}
            src={open ? editorUrl : 'about:blank'}
            title="裁切器"
            className="absolute inset-0 h-full w-full border-0"
            onError={() => setError('裁切器加载失败（vendor/litecanvas/dist 未构建？）')}
          />
        </div>

        {/* 底部操作 */}
        <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5">
          <div className="text-[11px] text-muted-foreground">
            选区按百分比作用于原图，适配任意分辨率
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => onClose?.()} disabled={running}>
              取消
            </Button>
            <Button size="sm" onClick={handleSubmit} disabled={!list.length || running || !ready}>
              {running ? <><Loader className="mr-1 h-3.5 w-3.5 animate-spin" /> 处理中…</> : <><Crop className="mr-1 h-3.5 w-3.5" /> 裁切</>}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
