import { BUILTIN_PLUGIN, DEFAULT_TEXT_TO_IMAGE_WORKFLOW_ID, DEFAULT_EDIT_IMAGE_WORKFLOW_ID } from './settings.js';
export { DEFAULT_TEXT_TO_IMAGE_WORKFLOW_ID, DEFAULT_EDIT_IMAGE_WORKFLOW_ID };

const isQualified = value => /^[^+]+\+.+$/.test(value);
const isBuiltIn = id => id === DEFAULT_TEXT_TO_IMAGE_WORKFLOW_ID || id === DEFAULT_EDIT_IMAGE_WORKFLOW_ID;

// 只保留模型选项，设置中切换工作流时可以直接使用对应的列表。
export async function loadWorkflowModels(AS) {
  const models = new Map();
  for (let page = 1; ; page++) {
    const result = await AS.callPluginTool(BUILTIN_PLUGIN, 'list_workflows', { page, page_size: 50 });
    if (!Array.isArray(result?.workflows)) throw new Error('无法读取工作流模型');
    for (const workflow of result.workflows) {
      const fields = workflow.nodes?.find(node => node.type === 'start')?.data?.inputFields;
      const options = fields?.find(field => field.key === 'model' && field.type === 'select')?.options;
      if (!Array.isArray(options)) continue;
      const id = workflow.workflow_id;
      const values = options.filter(v => typeof v === 'string' && v.trim() && (!isBuiltIn(id) || isQualified(v)));
      models.set(id, [...new Set(values)]);
    }
    if (page >= (result.total_pages || 1)) return models;
  }
}

export function resolveModel(options, value) {
  if (typeof value !== 'string' || !value) return '';
  if (options.includes(value)) return value;
  if (value.includes('+')) return '';
  // 旧版 GPT/Flux 草稿由 OpenAI 分支处理，保留原渠道。
  if (options.includes('openai+' + value)) return 'openai+' + value;
  const matches = options.filter(id => id.endsWith('+' + value));
  return matches.length === 1 ? matches[0] : '';
}

// 调用工作流的统一入口：根据是否有参考图自动选择文生图 / 图生图工作流
// workflowIds: { textToImage, editImage } 来自设置，缺省用默认 ID
// 返回 { workflowId, kind, images: [{ url }] }
export async function runStickerWorkflow({
  AS,
  prompt,
  model,
  aspect,
  size,
  references = [],
  workflowIds = {},
}) {
  const finalPrompt = prompt;
  if (!finalPrompt) throw new Error('请输入贴图描述');
  if (!model) throw new Error('请选择模型');

  const hasRefs = Array.isArray(references) && references.length > 0;
  const workflowId = hasRefs
    ? (workflowIds.editImage || DEFAULT_EDIT_IMAGE_WORKFLOW_ID)
    : (workflowIds.textToImage || DEFAULT_TEXT_TO_IMAGE_WORKFLOW_ID);
  const kind = hasRefs ? 'edit_image' : 'text_to_image';

  const builtIn = isBuiltIn(workflowId);
  if (builtIn && !isQualified(model)) throw new Error('请从工作流中选择插件名+模型名');

  // 图生图需要把参考图解析成 { name, path, url }
  const images = hasRefs ? await Promise.all(references.map(resolveUploadItem)) : [];

  const input = {
    prompt: finalPrompt,
    model,
    aspect: aspect || '1:1',
    size: size || '1k',
  };
  if (hasRefs) input.images = builtIn ? images.map(image => image.path || image.url) : images;

  const taskId = `sticker-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const result = await AS.callPluginTool(
    BUILTIN_PLUGIN,
    'execute_workflow_sync',
    { workflow_id: workflowId, input, max_wait_ms: 600000 },
    { taskId, meta: { workflowId, kind, prompt: finalPrompt, model, label: '贴图生成' } },
  );

  const payload = unwrapWorkflowPayload(result);
  if (payload?.status && payload.status !== 'completed' && payload.status !== 'success') {
    throw new Error(payload.timedOut ? '工作流仍在运行，请稍后查看历史' : `工作流状态：${payload.status}`);
  }
  const imagesOut = extractImages(payload);
  if (!imagesOut.length) throw new Error('工作流没有返回图片结果');
  return { workflowId, kind, prompt: finalPrompt, images: imagesOut };
}

// 解析 FileUpload 上传项为 { name, path, url }（与 cover-generator 一致）
export async function resolveUploadItem(item) {
  const file = item?.file || item;
  if (!file) throw new Error('参考图无效');
  if (file.uploadError) throw new Error(file.uploadError);
  if (file.uploadPromise) {
    const uploaded = await file.uploadPromise;
    Object.assign(file, {
      uploadedPath: uploaded.path,
      uploadedUrl: uploaded.url,
      uploadedHttpPath: uploaded.httpPath,
      uploading: false,
      uploadError: undefined,
      uploadPromise: Promise.resolve(uploaded),
    });
  }
  const url = file.uploadedHttpPath || file.uploadedUrl || file.httpPath || file.url || '';
  return {
    name: file.name || file.uploadedPath || 'reference.png',
    path: file.uploadedPath || file.path || url,
    url,
  };
}

// 把 FileUpload 值序列化为可持久化的结构（不含 File 对象）
export function persistableReferences(references) {
  return (Array.isArray(references) ? references : [])
    .map((item) => {
      const file = item?.file || item;
      const url = file?.uploadedHttpPath || file?.uploadedUrl || file?.httpPath || file?.url || '';
      if (!url) return null;
      return {
        id: item?.id || `ref-${Math.random().toString(36).slice(2)}`,
        file: {
          name: file.name || 'reference.png',
          size: file.size || 0,
          type: file.type || 'image/png',
          url,
          httpPath: url,
          uploadedUrl: file.uploadedUrl || url,
          uploadedHttpPath: file.uploadedHttpPath || url,
          uploadedPath: file.uploadedPath || file.path || '',
        },
      };
    })
    .filter(Boolean);
}

// unwrap: { success, result } / { data } / 直接 payload 多层穿透
export function unwrapWorkflowPayload(value) {
  let payload = value;
  for (let i = 0; i < 5; i += 1) {
    if (!payload || typeof payload !== 'object') break;
    if (Array.isArray(payload.steps) || payload.status || payload.workflow_id || payload.executionId) break;
    if (payload.result && typeof payload.result === 'object') { payload = payload.result; continue; }
    if (payload.data && typeof payload.data === 'object') { payload = payload.data; continue; }
    break;
  }
  return payload;
}

// 从工作流结果里抽取图片列表
export function extractImages(payload) {
  const steps = Array.isArray(payload?.steps) ? payload.steps : [];
  const endStep = steps.find((step) =>
    step?.status !== 'skipped' && (step?.nodeType === 'end'
    || step?.nodeId === 'node_1782272191524_rvv1lk'
    || step?.nodeId === 'node_1781681576137_end'
    || String(step?.nodeId || '').endsWith('_end')
    || String(step?.nodeLabel || '').includes('结束')),
  );
  const result = endStep?.output?.result
    || payload?.result
    || steps.find((step) => Array.isArray(step?.output?.data?.images))?.output?.data?.images
    || steps.find((step) => Array.isArray(step?.output?.images))?.output?.images
    || [];
  const images = Array.isArray(result) ? result : [result];
  return images
    .map((item) => {
      if (typeof item === 'string') return { url: item };
      if (item?.url) return { url: item.url };
      if (item?.imageUrl) return { url: item.imageUrl };
      return null;
    })
    .filter((item) => item && item.url);
}
