import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@flow-spaces/ui';
import NodeFormDialog from './NodeFormDialog';
import useSettings from '../hooks/useSettings';
import { NODE_TYPES, BUILTIN_PLUGIN, BBOX_AI_USER_PROMPT, UI_TEXT_USER_PROMPT } from '../utils/constants';
import { getImageCompression } from '../utils/image-ops/cdn';

// 从 AI 返回文本中提取 JSON（```json 代码块优先，首{尾}兜底）
function extractJsonFromText(text) {
  const raw = String(text || '').trim();
  if (!raw) throw new Error('AI 未返回内容');
  const fence = raw.match(/```json\s*([\s\S]*?)```/i) || raw.match(/```\s*([\s\S]*?)```/);
  const body = fence ? fence[1].trim() : raw;
  try {
    return JSON.parse(body);
  } catch {
    const first = body.indexOf('{');
    const last = body.lastIndexOf('}');
    if (first >= 0 && last > first) {
      return JSON.parse(body.slice(first, last + 1));
    }
    throw new Error('AI 未返回有效 JSON');
  }
}

// —— 参考图转 dataUrl：体积超阈值压缩策略 ——
// 仅在体积超过阈值时压缩、只降质量不改尺寸（不传 maxWidthOrHeight），
// 保证 AI 看到的坐标与原图 1:1（识别坐标可直接映射回画布）。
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
// 归一 dataUrl 的图片 MIME：旧式/非标准标签（pjpeg、jpg）统一为 image/jpeg，
// 否则视觉端点会报 invalid media type "image/pjpeg" not supported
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
    console.warn('[ui-prototype-parent] 参考图压缩失败，降级用原图:', err?.message || err);
    return normalizeDataUrlMime(await blobToDataUrl(blob));
  }
}

/**
 * UI 原型绘制对话框：iframe 加载本地拆分版 ProtoCraft
 * （vendor/protocraft-ui/index.html）。
 *
 * 通信协议（vendor/protocraft-ui/js/15-host-bridge.js 已实现）：
 *   - iframe→父 `protocraft:ready`：编辑器就绪，父端随之下发已保存工程
 *   - 父→iframe `protocraft:init`：payload = { project, uiImages, pending }
 *   - iframe→父 `protocraft:state`：payload = { project }（编辑器每次入历史后防抖 500ms 上报）
 *   - iframe→父 `protocraft:exports`：payload = { images: [{ fileName, label, dataUrl }] }
 *   - iframe→父 `protocraft:export-failed`：payload = { message }
 *   - iframe→父 `protocraft:request-image-edit`：payload = { image, pageId, pageName, w, h }
 *       底部工具栏「AI 生成 → 图生 UI」：父端上传该页原型图后弹出图片编辑表单（NodeFormDialog/editImage）；
 *       image 也可以是 http URL（编辑/刷新已有 UI 图时），直接作为表单初始图不再重复上传
 *   - 父→iframe `protocraft:ui-images`：payload = { images, pending, justFinished }
 *       AI 生成图列表/任务状态变化（生成在节点侧进行，对话框可随时关闭）
 *   - iframe→父 `protocraft:request-cancel-generate`：用户确认取消生成任务
 *   - iframe→父 `protocraft:dismiss-gen-pending`：用户移除「生成失败」占位卡片
 *   - iframe→父 `protocraft:delete-ui-image`：payload = { id }，删除一张 AI UI 图
 *   - iframe→父 `protocraft:request-regenerate-ui-image`：payload = { id }，
 *       缩略图角标「刷新」：弹出图片编辑表单并预填该图上次参数（prompt/model/
 *       plugin/formImages），用户确认后重新生成
 *   - iframe→父 `protocraft:request-text-to-ui`：payload = { requestId, pageId, text, canvasW, canvasH }，
 *       底部工具栏「AI 生成 → 文生 UI」：需求描述经文生UI agent 生成布局 JSON（schema 同 ui-analyze）
 *   - 父→iframe `protocraft:text-ui-result`：payload = { requestId, pageId, ok, data|error }，
 *       布局 JSON 回传（iframe 侧 applyUiAnalysisToPage 落成当前页组件）
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {object|null} props.protoData 已保存的工程 JSON（data.protoData）
 * @param {Array} props.uiImages AI 生成的 UI 图列表（data.uiImages，[{id,url,label,sourceUrl,prompt}]）
 * @param {object|null} props.uiGenPending 生成任务进行中标记（data.uiGenPending）
 * @param {object|null} props.initialEditParams 图片编辑表单预填参数（lastParams('editImage')，应用节点已有的上次参数）
 * @param {(task: {nodeType,label,input}) => void} props.onGenerateImage 图片编辑表单提交回调
 * @param {() => void} props.onCancelGenerate 取消生成任务回调（中断正在执行的图片编辑）
 * @param {(id: string) => void} props.onDeleteUiImage 删除一张 AI UI 图
 * @param {() => void} props.onDismissGenPending 用户移除失败占位时清空 uiGenPending
 * @param {(urls: string[], resources?: Array) => void} props.onSave 页面图片导出完成回调
 * @param {(project: object) => void} props.onProjectChange 工程数据变化回调（用于持久化）
 * @param {() => void} props.onClose
 */
export default function UiPrototypeDialog({
  open, protoData, uiImages, uiGenPending, initialEditParams, onGenerateImage, onCancelGenerate,
  onDeleteUiImage, onDismissGenPending, onSave, onProjectChange, onClose,
}) {
  const iframeRef = useRef(null);
  const readyRef = useRef(false);        // 编辑器是否已就绪
  const initedRef = useRef(false);       // 本轮工程是否已下发
  const prevPendingRef = useRef(null);   // 上一轮 pending（判定 justFinished）
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const onProjectChangeRef = useRef(onProjectChange);
  onProjectChangeRef.current = onProjectChange;
  const onGenerateImageRef = useRef(onGenerateImage);
  onGenerateImageRef.current = onGenerateImage;
  const onCancelGenerateRef = useRef(onCancelGenerate);
  onCancelGenerateRef.current = onCancelGenerate;
  const onDeleteUiImageRef = useRef(onDeleteUiImage);
  onDeleteUiImageRef.current = onDeleteUiImage;
  const onDismissGenPendingRef = useRef(onDismissGenPending);
  onDismissGenPendingRef.current = onDismissGenPending;
  const uiGenPendingRef = useRef(uiGenPending);
  uiGenPendingRef.current = uiGenPending;
  const protoDataRef = useRef(protoData);
  protoDataRef.current = protoData;
  const uiImagesRef = useRef([]);
  const pendingRef = useRef(null);
  const { settings } = useSettings();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [exporting, setExporting] = useState(false);
  // 图片编辑表单（NodeFormDialog / editImage）
  const [formOpen, setFormOpen] = useState(false);
  // 生成表单归属页面：提交时把 pageId 附加到 task，让生成结果挂为该页的子页面
  const formPageIdRef = useRef(null);
  const [formInitialImages, setFormInitialImages] = useState([]);
  const [formInitialParams, setFormInitialParams] = useState(null);

  const uiImagesList = Array.isArray(uiImages) ? uiImages : [];
  uiImagesRef.current = uiImagesList;
  pendingRef.current = uiGenPending || null;

  // 构造 ProtoCraft index.html 的同源 URL（projectId 从 srcFileUrl 解析，参考 DirectorDeskDialog）
  const appUrl = (() => {
    const AS = window.AgentSpaces;
    let projectId = 'game-asset-canvas';
    if (AS?.srcFileUrl) {
      const sample = AS.srcFileUrl('x');
      const m = sample.match(/\/api\/mini-apps\/([^/]+)\/src\/file/);
      if (m) projectId = m[1];
    }
    return `${window.location.origin}/api/mini-apps/${projectId}/src/file/vendor/protocraft-ui/index.html`;
  })();

  // postMessage 到 iframe（同源，可直访 contentWindow；try/catch 兜底）
  const postToIframe = useCallback((type, payload = {}) => {
    try {
      const w = iframeRef.current?.contentWindow;
      if (!w) return false;
      w.postMessage({ type, payload }, window.location.origin);
      return true;
    } catch (err) {
      console.error('[ui-prototype-parent] postToIframe failed:', err);
      return false;
    }
  }, []);

  // 全局 message 监听（依 open 门控）
  useEffect(() => {
    if (!open) return;
    const onMsg = async (event) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data || {};
      if (typeof msg !== 'object' || !msg.type) return;

      if (msg.type === 'protocraft:ready') {
        readyRef.current = true;
        setReady(true);
        // 就绪后把已保存工程下发（仅一次；无数据则让编辑器走种子原型）
        if (!initedRef.current) {
          initedRef.current = true;
          const project = protoDataRef.current || null;
          const uiImagesToSend = Array.isArray(uiImagesRef.current) ? uiImagesRef.current : [];
          postToIframe('protocraft:init', {
            project,
            uiImages: uiImagesToSend,
            pending: pendingRef.current || null,
          });
        }
        setStatusMsg('原型编辑器已就绪');
      } else if (msg.type === 'protocraft:state') {
        // 编辑器上报最新工程数据 → 持久化到节点 data.protoData
        const project = msg.payload?.project;
        if (project && typeof project === 'object') {
          onProjectChangeRef.current?.(project);
        }
      } else if (msg.type === 'protocraft:exports') {
        // 页面图片导出：每张 dataUrl → uploadFile → 收集 httpUrl → onSave
        const images = msg.payload?.images || [];
        if (!images.length) {
          setStatusMsg('编辑器没有发送图片');
          return;
        }
        setExporting(true);
        try {
          const AS = window.AgentSpaces;
          if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
          const urls = [];
          const resources = [];
          for (let i = 0; i < images.length; i++) {
            const fileName = images[i].fileName || `ui-prototype-${i + 1}.png`;
            const blob = await (await fetch(images[i].dataUrl)).blob();
            const file = new File([blob], fileName, { type: blob.type || 'image/png' });
            const uploaded = await AS.uploadFile(file);
            const httpUrl = uploaded?.url || uploaded?.httpPath;
            if (httpUrl) {
              urls.push(httpUrl);
              resources.push({ thumb: httpUrl, groupName: 'UI 原型', label: images[i].label || fileName });
            }
            setStatusMsg(`导出中 ${i + 1}/${images.length}…`);
          }
          if (urls.length) {
            setStatusMsg(`已导出 ${urls.length} 张页面图片`);
            onSaveRef.current?.(urls, resources);
          } else {
            setStatusMsg('图片上传失败');
          }
        } catch (err) {
          console.error('[ui-prototype-parent] exports upload failed:', err);
          setLoadError(`导出失败：${err?.message || String(err)}`);
        } finally {
          setExporting(false);
        }
      } else if (msg.type === 'protocraft:export-failed') {
        setLoadError(`导出失败：${msg.payload?.message || '未知错误'}`);
      } else if (msg.type === 'protocraft:request-image-edit') {
        // 用户点缩略图条「+」：上传当前页原型图 → 打开图片编辑表单
        // image 为 http URL（编辑/刷新已有 UI 图）时直接用，不再重复上传
        const { image, pageId, pageName, w, h, prompt: pageJsonPrompt } = msg.payload || {};
        if (!image) return;
        // 失败重试：同页存在失败任务时恢复上次的完整表单图组与提示词，
        // 用户在表单里上传过的参考图不因重开表单被清空
        const pending = uiGenPendingRef.current;
        if (pending && pending.error && pending.pageId === (pageId || null)
            && Array.isArray(pending.images) && pending.images.length) {
          const base = initialEditParams && typeof initialEditParams === 'object' ? { ...initialEditParams } : {};
          if (pending.model) base.model = pending.model;
          if (pending.plugin) base.plugin = pending.plugin;
          base.prompt = pending.prompt || '';
          setFormInitialImages(pending.images.filter(Boolean));
          formPageIdRef.current = pageId || null;
          setFormInitialParams(base);
          setFormOpen(true);
          setStatusMsg('已恢复上次生成的参考图，可直接重试');
          return;
        }
        try {
          let httpUrl = image;
          if (image.startsWith('data:image')) {
            setStatusMsg('正在上传页面原型图…');
            const AS = window.AgentSpaces;
            if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
            const safeName = String(pageName || 'page').replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 30);
            const fileName = `ui-prototype-${safeName}-${w || 0}x${h || 0}.png`;
            const blob = await (await fetch(image)).blob();
            const file = new File([blob], fileName, { type: blob.type || 'image/png' });
            const uploaded = await AS.uploadFile(file);
            httpUrl = uploaded?.url || uploaded?.httpPath;
            if (!httpUrl) throw new Error('原型图上传失败');
          }
          setFormInitialImages([httpUrl]);
          formPageIdRef.current = pageId || null; // 生成结果归属页面（子页面挂载）
          // 提示词默认值 = 当前页面简化 JSON（iframe 随消息传来）：
          // 不恢复上次应用的提示词（每次页面语义不同），但预填页面结构骨架供用户修改
          setFormInitialParams({ ...(initialEditParams && typeof initialEditParams === 'object' ? initialEditParams : {}), prompt: typeof pageJsonPrompt === 'string' ? pageJsonPrompt : '' });
          setFormOpen(true);
          setStatusMsg(`已就绪${image.startsWith('data:image') ? '当前页原型图' : '所选图片'}（${pageName || ''}），填写提示词后生成 UI 图`);
        } catch (err) {
          console.error('[ui-prototype-parent] request-image-edit failed:', err);
          setLoadError(`原型图上传失败：${err?.message || String(err)}`);
        }
      } else if (msg.type === 'protocraft:request-cancel-generate') {
        // 用户在缩略图条生成中占位上确认取消生成
        onCancelGenerateRef.current?.();
      } else if (msg.type === 'protocraft:dismiss-gen-pending') {
        // 用户在失败占位上点 ✕ 移除卡片：清空 uiGenPending（仅清失败态占位）
        const p = uiGenPendingRef?.current;
        if (!p || p.error) onDismissGenPendingRef.current?.();
      } else if (msg.type === 'protocraft:delete-ui-image') {
        // 删除一张 AI UI 图（iframe 侧已乐观移除，这里走正式数据更新）
        const { id } = msg.payload || {};
        if (id) onDeleteUiImageRef.current?.(id);
      } else if (msg.type === 'protocraft:retry-gen-pending') {
        // 失败占位重试：跳过 iframe 生成选项，直接弹出图生图表单并预填上次提交内容
        const pending = uiGenPendingRef.current;
        if (pending && pending.error && Array.isArray(pending.images) && pending.images.length) {
          const base = initialEditParams && typeof initialEditParams === 'object' ? { ...initialEditParams } : {};
          if (pending.model) base.model = pending.model;
          if (pending.plugin) base.plugin = pending.plugin;
          base.prompt = pending.prompt || '';
          setFormInitialImages(pending.images.filter(Boolean));
          formPageIdRef.current = pending.pageId || null;
          setFormInitialParams(base);
          setFormOpen(true);
          setStatusMsg('已恢复上次生成的参考图，确认后重试');
        }
      } else if (msg.type === 'protocraft:request-regenerate-ui-image') {
        // 缩略图角标「刷新」：弹出图片编辑表单并预填该图上次提交的完整参数
        // （prompt/model/plugin/formImages 均已随图持久化），用户确认后才重新生成
        const { id } = msg.payload || {};
        const img = uiImagesRef.current.find((m) => m.id === id);
        if (!img) return;
        const base = initialEditParams && typeof initialEditParams === 'object' ? { ...initialEditParams } : {};
        if (img.model) base.model = img.model;
        if (img.plugin) base.plugin = img.plugin;
        base.prompt = img.prompt || '';
        const images = Array.isArray(img.formImages) && img.formImages.length
          ? img.formImages : [img.sourceUrl || img.url];
        setFormInitialImages(images.filter(Boolean));
        formPageIdRef.current = img.pageId || null; // 结果仍挂原图归属页面
        setFormInitialParams(base);
        setFormOpen(true);
        setStatusMsg('已载入该图的上次参数，可修改后重新生成');
      } else if (msg.type === 'protocraft:request-ref-image-upload') {
        // 参考图上传：iframe 收到 dataUrl → 宿主存入资产 → 返回 httpUrl 绑定到页面
        const { requestId, dataUrl, fileName } = msg.payload || {};
        if (!requestId || !dataUrl) return;
        try {
          setStatusMsg('正在上传参考图…');
          const AS = window.AgentSpaces;
          if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
          const safeName = String(fileName || 'ref-image').replace(/[^\w\u4e00-\u9fa5.-]+/g, '_').slice(0, 60) || 'ref-image';
          const blob = await (await fetch(dataUrl)).blob();
          const file = new File([blob], safeName, { type: blob.type || 'image/png' });
          const uploaded = await AS.uploadFile(file);
          const httpUrl = uploaded?.url || uploaded?.httpPath;
          if (!httpUrl) throw new Error('参考图上传失败');
          setStatusMsg('参考图已上传');
          postToIframe('protocraft:ref-image-uploaded', { requestId, ok: true, url: httpUrl });
        } catch (err) {
          console.error('[ui-prototype-parent] ref-image-upload failed:', err);
          setStatusMsg('参考图上传失败');
          postToIframe('protocraft:ref-image-uploaded', { requestId, ok: false, error: err?.message || String(err) });
        }
      } else if (msg.type === 'protocraft:request-ui-analyze') {
        // 参考图 AI 识别：
        // 原尺寸压缩（不改尺寸）→ agent_run（images 附件通道）→ ret.result 解包 → JSON 提取。
        // 不走 runAgentVisionText：其压缩会缩到 1920 且不带 taskId，与本场景坐标映射不一致。
        const { requestId, pageId, imageUrl } = msg.payload || {};
        if (!requestId || !imageUrl) return;
        try {
          const cfg = settingsRef.current || {};
          if (!cfg.bboxAgentConfigId) {
            throw new Error('尚未配置 BBox 检测 Agent，请到 设置 → BBox 检测器 配置');
          }
          setStatusMsg('AI 正在识别参考图 UI 组件…');
          const AS = window.AgentSpaces;
          if (!AS?.callPluginTool) throw new Error('宿主 callPluginTool 不可用');
          // 1. 参考图 → dataUrl（与 BBox 同款：≤阈值不压；大图只降体积不改尺寸）
          const dataUrl = await compressRefImageToDataUrl(imageUrl, {
            thresholdMB: Number(cfg.bboxCompressThresholdMB) || 0,
            targetMB: Number(cfg.bboxCompressTargetMB) || 0,
          });
          // 2. agent_run（taskId 便于宿主任务跟踪/中断）
          //    在设置页提示词基础上追加 value 字段要求：value = 元素在 UI 上的实际内容，
          //    用于画布标注（label 只进组件说明字段 description，不画到画布）
          const basePrompt = String(cfg.bboxAiUserPrompt || BBOX_AI_USER_PROMPT || '').replace(/\{imageUrl\}/g, '');
          const userPrompt = [
            basePrompt.trim(),
            '附加要求：每个元素必须额外输出 `value` 字符串字段，表示该元素在 UI 上的实际内容——按钮/菜单文字、数值文本（如 "1280/3200"）、图标含义（如 "金币图标"）；纯装饰性容器可为空字符串 ""。`value` 与 `ocrText` 相同时也必须输出 `value`。',
            '附加要求：当元素形状不是矩形时（圆形/椭圆/菱形/六边形/星形/异形图标/不规则面板），必须在 `polygon` 字段输出多边形顶点点集 [[x,y],...]（原图像素，≥3 个顶点，圆用 8-12 点近似），同时 `coords` 填该多边形的包围盒。',
          ].filter(Boolean).join('\n\n');
          const taskId = `ui-analyze-${requestId}`;
          const ret = await AS.callPluginTool(
            BUILTIN_PLUGIN,
            'agent_run',
            {
              prompt: userPrompt.trim(),
              agentConfigId: cfg.bboxAgentConfigId,
              permissionMode: 'bypassPermissions',
              images: [dataUrl],
              // 识别要输出大 JSON：显式加大 maxTokens，避免 thinking 过程耗尽上限导致正文为空
              maxTokens: 16384,
            },
            { taskId },
          );
          // host 层 HTTP 错误不抛异常而是返回错误 payload，显式判定
          if (ret && typeof ret === 'object' && (ret.error || ret.success === false)) {
            const errMsg = ret.error?.message || ret.error || ret.message || '调用失败';
            throw new Error(typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg));
          }
          // 3. 解包（agent_run 返回 {result: 文本, usage}；文本为空时 result=执行摘要）
          const raw = ret?.result || ret?.output || (typeof ret === 'string' ? ret : '');
          const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
          // 空输出诊断：LLM 正文为空（thinking 耗尽 maxTokens 等）时 agent_run 回退摘要文案
          if (!text.trim() || /^Completed agent execution/i.test(text.trim())) {
            const used = ret?.usage?.outputTokens;
            throw new Error(
              `AI 未返回识别内容${used ? `（输出 token 已用 ${used}）` : ''}：` +
              '多为思考过程耗尽 maxTokens 所致，请在 设置 → BBox 检测器 调大该 Agent 的 maxTokens（或关闭 thinking / 更换模型）后重试',
            );
          }
          // 4. 提取 JSON
          const data = extractJsonFromText(text);
          if (!data || !Array.isArray(data.elements)) throw new Error('AI 返回数据缺少 elements 数组');
          setStatusMsg(`AI 识别完成（${data.elements.length} 个元素）`);
          postToIframe('protocraft:ui-analysis', { requestId, pageId, ok: true, data });
        } catch (err) {
          console.error('[ui-prototype-parent] ui-analyze failed:', err);
          setStatusMsg('AI 识别失败');
          postToIframe('protocraft:ui-analysis', { requestId, pageId, ok: false, error: err?.message || String(err) });
        }
      } else if (msg.type === 'protocraft:request-text-to-ui') {
        // 文生 UI：需求描述 → 文生UI agent → 布局 JSON（schema 与 ui-analyze 同款）。
        // 纯文本调用（无 images 附件），maxTokens 加大防 thinking 耗尽正文为空。
        const { requestId, pageId, text, canvasW, canvasH } = msg.payload || {};
        if (!requestId || !text) return;
        try {
          const cfg = settingsRef.current || {};
          if (!cfg.uiTextAgentConfigId) {
            throw new Error('尚未配置文生 UI Agent，请到 设置 → 文生 UI AI 配置');
          }
          setStatusMsg('AI 正在根据描述生成界面布局…');
          const AS = window.AgentSpaces;
          if (!AS?.callPluginTool) throw new Error('宿主 callPluginTool 不可用');
          // 设置页用户提示词模板 + 画布尺寸 + 需求描述（坐标基于画布像素 1:1 直用）
          const basePrompt = String(cfg.uiTextUserPrompt || UI_TEXT_USER_PROMPT || '').trim();
          const userPrompt = [
            basePrompt,
            `画布尺寸：${Number(canvasW) || 1280}×${Number(canvasH) || 720} 像素，所有坐标必须基于该尺寸输出。`,
            `UI 需求描述：\n${String(text).slice(0, 4000)}`,
          ].filter(Boolean).join('\n\n');
          const taskId = `ui-text-${requestId}`;
          const ret = await AS.callPluginTool(
            BUILTIN_PLUGIN,
            'agent_run',
            {
              prompt: userPrompt.trim(),
              agentConfigId: cfg.uiTextAgentConfigId,
              permissionMode: 'bypassPermissions',
              // 布局要输出大 JSON：显式加大 maxTokens，避免 thinking 过程耗尽上限导致正文为空
              maxTokens: 16384,
            },
            { taskId },
          );
          // host 层 HTTP 错误不抛异常而是返回错误 payload，显式判定
          if (ret && typeof ret === 'object' && (ret.error || ret.success === false)) {
            const errMsg = ret.error?.message || ret.error || ret.message || '调用失败';
            throw new Error(typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg));
          }
          const raw = ret?.result || ret?.output || (typeof ret === 'string' ? ret : '');
          const retText = typeof raw === 'string' ? raw : JSON.stringify(raw);
          // 空输出诊断：LLM 正文为空（thinking 耗尽 maxTokens 等）时 agent_run 回退摘要文案
          if (!retText.trim() || /^Completed agent execution/i.test(retText.trim())) {
            const used = ret?.usage?.outputTokens;
            throw new Error(
              `AI 未返回布局内容${used ? `（输出 token 已用 ${used}）` : ''}：` +
              '多为思考过程耗尽 maxTokens 所致，请在 设置 → 文生 UI AI 调大该 Agent 的 maxTokens（或关闭 thinking / 更换模型）后重试',
            );
          }
          const data = extractJsonFromText(retText);
          if (!data || !Array.isArray(data.elements)) throw new Error('AI 返回数据缺少 elements 数组');
          setStatusMsg(`文生 UI 完成（${data.elements.length} 个元素）`);
          postToIframe('protocraft:text-ui-result', { requestId, pageId, ok: true, data });
        } catch (err) {
          console.error('[ui-prototype-parent] text-to-ui failed:', err);
          setStatusMsg('文生 UI 失败');
          postToIframe('protocraft:text-ui-result', { requestId, pageId, ok: false, error: err?.message || String(err) });
        }
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [open, postToIframe]);

  // 打开时重置状态（Radix Dialog 关闭即卸载 iframe，重开会重新加载 + ready + init）
  useEffect(() => {
    if (open) {
      readyRef.current = false;
      initedRef.current = false;
      prevPendingRef.current = pendingRef.current;
      setReady(false);
      setLoadError('');
      setStatusMsg('正在加载 UI 原型编辑器…');
      setExporting(false);
    }
  }, [open]);

  // AI UI 图列表 / 生成任务状态变化 → 同步进 iframe（缩略图条展示；生成完成时提示）
  useEffect(() => {
    if (!open || !ready) return;
    const justFinished = Boolean(prevPendingRef.current) && !uiGenPending;
    console.log('[ui-proto] 推送 pending 到 iframe', uiGenPending ? { startedAt: uiGenPending.startedAt, error: uiGenPending.error || null, pageId: uiGenPending.pageId } : null);
    postToIframe('protocraft:ui-images', {
      images: uiImagesList,
      pending: uiGenPending || null,
      justFinished,
    });
    prevPendingRef.current = uiGenPending || null;
  }, [open, ready, postToIframe, uiImagesList, uiGenPending]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose?.(); }}>
      <DialogContent
        className="gap-0 p-0 overflow-hidden flex flex-col w-[92vw] max-w-[92vw] sm:max-w-none"
        style={{ width: '92vw', maxWidth: '92vw', maxHeight: '94vh', height: '94vh' }}
      >
        <DialogHeader className="px-4 py-3 border-b border-border !gap-0">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle>🎨 UI 原型绘制</DialogTitle>
          </div>
          {statusMsg && <div className="mt-1 text-[11px] text-muted-foreground">{statusMsg}</div>}
        </DialogHeader>

        {loadError && (
          <p className="px-4 py-2 text-xs text-red-500 bg-red-500/10 whitespace-pre-wrap">
            {loadError}
          </p>
        )}

        {/* 原型编辑器 iframe 主体 */}
        <div className="relative flex min-h-0 flex-1 bg-gray-100">
          <iframe
            ref={iframeRef}
            src={appUrl}
            title="UI 原型绘制"
            allow="fullscreen"
            className="h-full w-full border-0"
          />
        </div>

        <div className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          {exporting && ' · 正在导出…'}
        </div>
      </DialogContent>

      {/* 图片编辑表单（复用画布「图片编辑」节点表单）：原型图 → AI UI 图 */}
      <NodeFormDialog
        open={formOpen}
        nodeType={NODE_TYPES.editImage}
        initialImages={formInitialImages}
        initialParams={formInitialParams}
        settings={settings}
        onClose={() => setFormOpen(false)}
        onSubmit={(task) => {
          onGenerateImageRef.current?.({ ...task, pageId: formPageIdRef.current });
          setFormOpen(false);
        }}
      />
    </Dialog>
  );
}
