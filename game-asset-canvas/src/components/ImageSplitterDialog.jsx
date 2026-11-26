import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';
import { BUILTIN_PLUGIN, WORKFLOWS } from '../utils/constants';
import { getImageCompression } from '../utils/image-ops/cdn';
import { runCutout } from '../utils/cutout';
import { runWorkflow } from '../utils/workflow';

const DEFAULT_COMPRESS_THRESHOLD_MB = 2;
const DEFAULT_COMPRESS_TARGET_MB = 1;

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('图片转 base64 失败'));
    reader.readAsDataURL(blob);
  });
}

function normalizeDataUrlMime(dataUrl) {
  if (typeof dataUrl !== 'string') return dataUrl;
  return dataUrl.replace(/^data:image\/(?:pjpeg|jpg);base64,/i, 'data:image/jpeg;base64,');
}

async function compressRefImageToDataUrl(url, opts = {}) {
  const thresholdMB = Number(opts.thresholdMB) || DEFAULT_COMPRESS_THRESHOLD_MB;
  const targetMB = Number(opts.targetMB) || DEFAULT_COMPRESS_TARGET_MB;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`读取图片失败(${resp.status})`);
  const blob = await resp.blob();
  if (blob.size / (1024 * 1024) <= thresholdMB) {
    return normalizeDataUrlMime(await blobToDataUrl(blob));
  }
  const file = new File([blob], 'ref-image', { type: blob.type || 'image/png' });
  try {
    const compress = await getImageCompression();
    const compressed = await compress(file, { maxSizeMB: targetMB, useWebWorker: true });
    return normalizeDataUrlMime(await blobToDataUrl(compressed));
  } catch (err) {
    console.warn('[image-splitter-parent] 识别图压缩失败，降级用原图:', err?.message || err);
    return normalizeDataUrlMime(await blobToDataUrl(blob));
  }
}

/**
 * 图片拆分器对话框：iframe 加载 vendored image-splitter 构建产物
 * （vendor/image-splitter/dist/index.html）。
 *
 * 通信协议（vendor/image-splitter/src/host/hostBridge.ts 已实现）：
 *   - iframe→父 `image-splitter:ready`：编辑器挂载完成
 *   - 父→iframe `image-splitter:load-images`：
 *       payload = { images: [{ dataUrl, fileName }], assetMode, preferGrid }，逐张开标签页；
 *       assetMode（'ui' | 'sprite'）设定新标签页的素材类型；精灵图模式新标签页
 *       默认切到网格拆分工具（旧 Sheet 拆分场景，preferGrid=true 为其兼容别名）
 *   - 父→iframe `image-splitter:export`：payload = { requestId }
 *   - iframe→父 `image-splitter:exported`：
 *       payload = { requestId, images: [{ dataUrl, fileName, box: {x,y,w,h}, imageWidth, imageHeight }] }
 *       每张 dataUrl 经宿主 uploadFile 转 http URL，回传后一次性 onSave(items)，
 *       items = [{ url, fileName, box?, imageWidth?, imageHeight? }]（box 为切片在原图自然像素中的位置）
 *   - iframe→父 `image-splitter:request-ai-status` → 父→子 `image-splitter:ai-status`
 *       （vendor/ai/aiClient.ts 发起，检查宿主 BBox 检测 Agent 是否配置）
 *   - iframe→父 `image-splitter:request-ui-analyze` → 父→子 `image-splitter:ui-analysis`
 *       {requestId, ok, rawText}；AI 识别走 settings.bboxAgentConfigId + agent_run，
 *       父侧只负责压缩图片与转发，JSON 提取由子侧 parseAiWidgets 完成
 *   - iframe→父 `image-splitter:request-cutout` {requestId, dataUrl}
 *       → 父→子 `image-splitter:cutout-result` {requestId, ok, dataUrl} | {ok:false, error}
 *       工作流抠图：宿主 uploadFile 转 URL 后走 runCutout('workflow')（image_enchanter
 *       工作流 process_type=segment），产出图转 dataUrl 回传
 *
 * iframe 同源（父页面 origin + srcFileUrl 路径段），无跨域阻断。
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {string[]} props.inputImages 输入图 URL（上传 + 上游连线，去重保序），就绪后逐张注入为标签页
 * @param {'ui'|'sprite'} props.defaultAssetMode 新标签页的默认素材类型（节点表单「拆分模式」），
 *   精灵图模式显示网格切分/帧动画预览并默认进入网格工具
 * @param {boolean} props.preferGrid 兼容别名：true 等价 defaultAssetMode='sprite'（优先级低于 defaultAssetMode）
 * @param {(items: Array<{url: string; fileName?: string; box?: {x:number;y:number;w:number;h:number}; imageWidth?: number; imageHeight?: number}>) => void} props.onSave 导出完成回调（box = 切片在原图中的位置，供原位摆放）
 * @param {() => void} props.onClose
 * @param {object} props.agentConfig AI 配置（useDecoratedNodes 注入）：
 *   { id, userPrompt, compressThresholdMB, compressTargetMB }
 * @param {string} props.cutoutWorkflowId 工作流抠图使用的 image_enchanter 工作流 ID
 *   （useDecoratedNodes 注入 settings.imageEnchanterWorkflowId，空则回退内置常量）
 */
export default function ImageSplitterDialog({ open, inputImages, defaultAssetMode, preferGrid = false, onSave, onClose, agentConfig, cutoutWorkflowId }) {
  const iframeRef = useRef(null);
  const readyRef = useRef(false);
  const injectedKeyRef = useRef('');
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const agentConfigRef = useRef(agentConfig);
  agentConfigRef.current = agentConfig;
  const cutoutWorkflowIdRef = useRef(cutoutWorkflowId);
  cutoutWorkflowIdRef.current = cutoutWorkflowId;
  const assetMode = defaultAssetMode === 'sprite' || (!defaultAssetMode && preferGrid) ? 'sprite' : 'ui';
  const assetModeRef = useRef(assetMode);
  assetModeRef.current = assetMode;
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [exporting, setExporting] = useState(false);

  const inputs = Array.isArray(inputImages) ? inputImages : [];

  // cache-bust：dist/index.html 无内容 hash，浏览器可能缓存旧构建（旧 JS 不认 assetMode
  // 协议、底部工具栏仍带网格按钮）。每次打开 dialog 用新时间戳强制拉最新产物。
  // 必须 useMemo 依赖 [open]：若每次渲染都重算时间戳，statusMsg 等状态更新会让
  // iframe src 变化 → 整页反复 reload → ready 后注入的图片被丢弃（injectedKey 已记录）。
  const editorUrl = useMemo(() => {
    const AS = window.AgentSpaces;
    let projectId = 'game-asset-canvas';
    if (AS?.srcFileUrl) {
      const sample = AS.srcFileUrl('x');
      const m = sample.match(/\/api\/mini-apps\/([^/]+)\/src\/file/);
      if (m) projectId = m[1];
    }
    const bust = open ? `?_v=${Date.now()}` : '';
    return `${window.location.origin}/api/mini-apps/${projectId}/src/file/vendor/image-splitter/dist/index.html${bust}`;
  }, [open]);

  const postToIframe = useCallback((type, payload = {}) => {
    try {
      const w = iframeRef.current?.contentWindow;
      if (!w) return false;
      w.postMessage({ type, payload }, window.location.origin);
      return true;
    } catch (err) {
      console.error('[image-splitter-parent] postToIframe failed:', err);
      return false;
    }
  }, []);

  const imageUrlToDataUrl = useCallback(async (url) => {
    const AS = window.AgentSpaces;
    const proxied = AS?.proxyImageUrl ? AS.proxyImageUrl(url) : url;
    const resp = await fetch(proxied);
    const blob = await resp.blob();
    return await blobToDataUrl(blob);
  }, []);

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
      const ok = postToIframe('image-splitter:load-images', {
        images,
        assetMode: assetModeRef.current,
        preferGrid: assetModeRef.current === 'sprite',
      });
      if (!ok) throw new Error('postMessage 到 iframe 失败');
      setStatusMsg(`已载入 ${images.length} 张输入图，可开始拆分`);
    } catch (err) {
      console.error('[image-splitter-parent] inject images failed:', err);
      setLoadError(`输入图载入失败：${err?.message || String(err)}`);
    }
  }, [inputs, imageUrlToDataUrl, postToIframe]);

  useEffect(() => {
    if (!open) return;
    const onMsg = async (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data || {};
      if (typeof msg !== 'object' || !msg.type) return;

      if (msg.type === 'image-splitter:ready') {
        readyRef.current = true;
        setReady(true);
        setStatusMsg(inputs.length ? '拆分器已就绪，准备载入输入图…' : '拆分器已就绪（也可直接拖入图片）');
        injectImages();
        return;
      }

      if (msg.type === 'image-splitter:request-ai-status') {
        const { requestId } = msg.payload || {};
        const cfg = agentConfigRef.current || {};
        if (cfg.id) {
          postToIframe('image-splitter:ai-status', { requestId, ok: true });
        } else {
          postToIframe('image-splitter:ai-status', {
            requestId,
            ok: false,
            error: '尚未配置 BBox 检测 Agent，请到 设置 → BBox 检测器 配置',
          });
        }
        return;
      }

      if (msg.type === 'image-splitter:request-ui-analyze') {
        const { requestId, prompt, dataUrl } = msg.payload || {};
        if (!requestId) return;
        try {
          const cfg = agentConfigRef.current || {};
          if (!cfg.id) {
            throw new Error('尚未配置 BBox 检测 Agent，请到 设置 → BBox 检测器 配置');
          }
          setStatusMsg('AI 正在识别 UI 组件…');
          const AS = window.AgentSpaces;
          if (!AS?.callPluginTool) throw new Error('宿主 callPluginTool 不可用');
          const compressed = await compressRefImageToDataUrl(dataUrl, {
            thresholdMB: Number(cfg.compressThresholdMB) || 0,
            targetMB: Number(cfg.compressTargetMB) || 0,
          });
          // 子侧 Prompt（AiPromptPopover，含默认模板与用户编辑）优先，空则回退设置页模板
          const userPrompt = String(prompt || cfg.userPrompt || '').trim();
          if (!userPrompt) throw new Error('识别提示词为空');
          const taskId = `image-splitter-analyze-${requestId}`;
          const ret = await AS.callPluginTool(
            BUILTIN_PLUGIN,
            'agent_run',
            {
              prompt: userPrompt,
              agentConfigId: cfg.id,
              permissionMode: 'bypassPermissions',
              images: [compressed],
              maxTokens: 16384,
            },
            { taskId },
          );
          if (ret && typeof ret === 'object' && (ret.error || ret.success === false)) {
            const errMsg = ret.error?.message || ret.error || ret.message || '调用失败';
            throw new Error(typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg));
          }
          const raw = ret?.result || ret?.output || (typeof ret === 'string' ? ret : '');
          const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
          if (!text.trim() || /^Completed agent execution/i.test(text.trim())) {
            const used = ret?.usage?.outputTokens;
            throw new Error(
              `AI 未返回识别内容${used ? `（输出 token 已用 ${used}）` : ''}：` +
              '多为思考过程耗尽 maxTokens 所致，请在 设置 → BBox 检测器 调大该 Agent 的 maxTokens（或关闭 thinking / 更换模型）后重试',
            );
          }
          setStatusMsg('AI 识别完成');
          postToIframe('image-splitter:ui-analysis', { requestId, ok: true, rawText: text });
        } catch (err) {
          console.error('[image-splitter-parent] ui-analyze failed:', err);
          setStatusMsg('AI 识别失败');
          postToIframe('image-splitter:ui-analysis', {
            requestId,
            ok: false,
            error: err?.message || String(err),
          });
        }
        return;
      }

      if (msg.type === 'image-splitter:request-cutout') {
        const { requestId, dataUrl } = msg.payload || {};
        if (!requestId) return;
        try {
          setStatusMsg('工作流抠图执行中…');
          const AS = window.AgentSpaces;
          if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
          const blob = await (await fetch(dataUrl)).blob();
          const file = new File([blob], 'cutout-input.png', { type: 'image/png' });
          const uploaded = await AS.uploadFile(file);
          const inputUrl = uploaded?.url || uploaded?.httpPath;
          if (!inputUrl) throw new Error('抠图输入图上传失败');
          const urls = await runCutout('workflow', [inputUrl], {}, {
            workflowId: cutoutWorkflowIdRef.current || WORKFLOWS.image_enchanter,
            runWorkflowFn: (wid, input) => runWorkflow(wid, input),
          });
          if (!urls?.length) throw new Error('工作流抠图未返回图片');
          const outDataUrl = await imageUrlToDataUrl(urls[0]);
          postToIframe('image-splitter:cutout-result', { requestId, ok: true, dataUrl: outDataUrl });
          setStatusMsg('工作流抠图完成');
        } catch (err) {
          console.error('[image-splitter-parent] cutout failed:', err);
          setStatusMsg('工作流抠图失败');
          postToIframe('image-splitter:cutout-result', {
            requestId,
            ok: false,
            error: err?.message || String(err),
          });
        }
        return;
      }

      if (msg.type === 'image-splitter:exported') {
        if (msg.payload?.ok === false) {
          setExporting(false);
          setLoadError(`导出失败：${msg.payload?.error || '没有可导出的切片'}`);
          return;
        }
        const images = msg.payload?.images || [];
        if (!images.length) {
          setExporting(false);
          setLoadError('导出失败：编辑器没有可导出的切片');
          return;
        }
        try {
          const AS = window.AgentSpaces;
          if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
          const items = [];
          for (let i = 0; i < images.length; i++) {
            const dataUrl = images[i].dataUrl;
            const fileName = images[i].fileName || `slice-${i + 1}.png`;
            const blob = await (await fetch(dataUrl)).blob();
            const file = new File([blob], fileName, { type: blob.type || 'image/png' });
            const uploaded = await AS.uploadFile(file);
            const httpUrl = uploaded?.url || uploaded?.httpPath;
            if (httpUrl) {
              items.push({
                url: httpUrl,
                fileName,
                // 切片在原图中的位置（自然像素）：宿主可据此做原位摆放
                ...(images[i].box ? { box: images[i].box } : {}),
                ...(images[i].imageWidth ? { imageWidth: images[i].imageWidth } : {}),
                ...(images[i].imageHeight ? { imageHeight: images[i].imageHeight } : {}),
              });
            }
            setStatusMsg(`导出中 ${i + 1}/${images.length}…`);
          }
          setExporting(false);
          if (items.length) {
            setStatusMsg(`已导出 ${items.length} 张切片到节点`);
            onSaveRef.current?.(items);
          } else {
            setStatusMsg('切片上传失败');
          }
        } catch (err) {
          console.error('[image-splitter-parent] exported upload failed:', err);
          setExporting(false);
          setLoadError(err?.message || String(err));
        }
        return;
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [open, injectImages, postToIframe]);

  useEffect(() => {
    if (open) {
      readyRef.current = false;
      injectedKeyRef.current = '';
      setReady(false);
      setLoadError('');
      setExporting(false);
      setStatusMsg('正在加载图片拆分器…');
    }
  }, [open]);

  const handleExport = useCallback(() => {
    if (!readyRef.current || exporting) return;
    setExporting(true);
    setStatusMsg('正在导出切片…');
    const requestId = `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const ok = postToIframe('image-splitter:export', { requestId });
    if (!ok) {
      setExporting(false);
      setLoadError('拆分器尚未就绪');
    }
  }, [exporting, postToIframe]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose?.(); }}>
      <DialogContent
        className="gap-0 p-0 overflow-hidden flex flex-col w-[92vw] max-w-[92vw] sm:max-w-none"
        style={{ width: '92vw', maxWidth: '92vw', maxHeight: '94vh', height: '94vh' }}
      >
        <DialogHeader className="px-4 py-3 border-b border-border !gap-0">
          {/* pr-10：给 DialogContent 右上角绝对定位的关闭按钮（end-2 top-2 + ~32px 宽）让位，避免与导出按钮重叠 */}
          <div className="flex items-center justify-between gap-3 pr-10">
            <DialogTitle>图片拆分器</DialogTitle>
            <button
              type="button"
              onClick={handleExport}
              disabled={!ready || exporting}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {exporting ? '导出中…' : '导出全部切片到画布'}
            </button>
          </div>
          {statusMsg && <div className="mt-1 text-[11px] text-muted-foreground">{statusMsg}</div>}
        </DialogHeader>

        {loadError && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">
            {loadError}
          </p>
        )}

        <div className="relative flex min-h-0 flex-1 bg-white">
          <iframe
            ref={iframeRef}
            src={editorUrl}
            title="图片拆分器"
            allow="fullscreen"
            className="h-full w-full border-0"
          />
        </div>

        <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          每张图片一个标签页 · 框选/自动检测/网格/裁切切片 · 编辑器内可导出 ZIP，或此处「导出全部切片到画布」把结果写回节点输出
        </div>
      </DialogContent>
    </Dialog>
  );
}
