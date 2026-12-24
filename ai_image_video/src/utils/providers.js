/**
 * AI 绘图提供商配置
 * 定义各提供商支持的模式、工具映射、表单字段
 */

// ====== 模式定义 ======
export const MODES = [
  { id: 'text_to_image', label: '文生图', icon: '🖼' },
  { id: 'image_to_image', label: '图生图', icon: '🎨' },
];

// ====== 提供商定义 ======
export const PROVIDERS = [
  {
    id: 'jimeng',
    name: '即梦',
    supportedModes: ['text_to_image', 'image_to_image'],
  },
  {
    id: 'ai-image',
    name: 'AI 图片生成与编辑',
    supportedModes: ['text_to_image', 'image_to_image'],
  },
];

// ====== 比例选项 ======
const ratios = (...values) => values.map((value) => ({ value, label: value }));
const referenceRatios = ratios('1:1', '4:3', '3:4', '16:9', '9:16');
const textRatios = [...referenceRatios, ...ratios('3:2', '2:3')];
export const RATIO_OPTIONS = {
  jimeng: {
    text_to_image: [...textRatios, ...ratios('21:9')],
    image_to_image: referenceRatios,
  },
  'ai-image': {
    text_to_image: textRatios,
    image_to_image: referenceRatios,
  },
};

// 即梦的文生图和图生图使用相同的分辨率档位。
const resolutions = ['1k', '2k', '4k'].map(value => ({ value, label: value }));
export const RESOLUTION_OPTIONS = {
  jimeng: { text_to_image: resolutions, image_to_image: resolutions },
};

export function normalizeResolution(value) {
  const key = String(value || '').trim().toLowerCase().replace('×', 'x');
  const pixels = { '1024x1024': '1k', '2048x2048': '2k', '4096x4096': '4k' };
  return resolutions.find(({ value }) => value === key || value === pixels[key])?.value || '2k';
}

// ====== 模型选项（按提供商 × 模式映射） ======
export const MODEL_OPTIONS = {
  'ai-image': {
    text_to_image: [
      { value: 'gpt-image-2.6', label: 'gpt-image-2.6' },
      { value: 'gemini-nano-banana-3', label: 'gemini-nano-banana-3' },
      { value: 'gpt-image-2.5', label: 'gpt-image-2.5' },
    ],
    image_to_image: [
      { value: 'gpt-image-2.6', label: 'gpt-image-2.6' },
      { value: 'gemini-nano-banana-3', label: 'gemini-nano-banana-3' },
      { value: 'gpt-image-2.5', label: 'gpt-image-2.5' },
    ],
  },
  jimeng: {
    text_to_image: [
      { value: 'jimeng-5.5', label: 'Seedream 5.5' },
      { value: 'jimeng-5.0', label: 'Seedream 5.0' },
      { value: 'jimeng-4.6', label: 'Seedream 4.6' },
    ],
    image_to_image: [
      { value: 'jimeng-5.5', label: 'Seedream 5.5' },
      { value: 'jimeng-5.0', label: 'Seedream 5.0' },
      { value: 'jimeng-4.6', label: 'Seedream 4.6' },
    ],
  },
};

export const DEFAULT_MODEL = 'gemini-nano-banana-3';
export const DEFAULT_MODELS = ['gpt-image-2.6', DEFAULT_MODEL, 'jimeng-5.5'];
export const ALL_MODELS = Array.from(new Map(
  Object.values(MODEL_OPTIONS).flatMap((modes) => Object.values(modes).flat())
    .map((option) => [option.value, option]),
).values());

export function isBuiltinModel(id) {
  return ALL_MODELS.some(({ value }) => value === id);
}

export function readVisibleModels() {
  const saved = window.AgentSpaces?.getUserSetting?.('visibleModels', DEFAULT_MODELS);
  if (!Array.isArray(saved)) return DEFAULT_MODELS;
  const valid = saved.filter(id => typeof id === 'string' && id.trim()).map(id => id.trim());
  return valid.length ? [...new Set(valid)] : DEFAULT_MODELS;
}

/** 获取指定模式下可用的提供商列表 */
export function getAvailableProviders(modeId) {
  return PROVIDERS.filter((p) => !p.disabled && p.supportedModes.includes(modeId));
}

/** 获取提供商+模式对应的模型选项列表 */
export function getModelOptions(providerId, modeId, visibleModels = []) {
  const options = MODEL_OPTIONS[providerId]?.[modeId];
  if (!options || providerId !== 'ai-image') return options || [];
  const custom = visibleModels.filter(id => !isBuiltinModel(id));
  return [...options, ...custom.map(value => ({ value, label: value }))];
}

export function pickModel(options, requested) {
  return options.find(o => o.value === requested)?.value
    || options.find(o => o.value === DEFAULT_MODEL)?.value
    || options[0]?.value || '';
}

/** 获取提供商+模式的默认模型值 */
export function getDefaultModel(providerId, modeId) {
  return pickModel(getModelOptions(providerId, modeId));
}

// 工作流按 plugin 路由。openai 是 GPT 分支的名称，实际节点为 workflow.ai-image。
const WORKFLOWS = {
  text_to_image: 'd88dcb7c-7f5f-47c8-962c-89217a2c0ad6',
  image_to_image: '19f5f8a9-305d-43a6-9b05-584597213a8f',
};

export function buildWorkflowArgs(provider, mode, form) {
  const workflow_id = WORKFLOWS[mode];
  if (!workflow_id || !getModelOptions(provider, mode, readVisibleModels()).some(o => o.value === form.model)) {
    throw new Error('不支持的模式或模型');
  }
  const input = {
    plugin: provider === 'jimeng' ? 'jimeng' : form.model.startsWith('gemini-') ? 'gemini' : 'openai',
    model: form.model,
    prompt: form.negativePrompt ? form.prompt + '\n\n请避免：' + form.negativePrompt : form.prompt,
    aspect: form.ratio || '1:1',
    size: normalizeResolution(form.resolution),
  };
  if (mode === 'image_to_image') {
    // edit_image 的上传子工作流接收服务器路径或远程 URL 字符串。
    input.images = (form.imageUrls || []).map((url, i) => form.imagePaths?.[i] || url);
    if (!input.images.length || input.images.some(path => !path || /^(blob|data):/i.test(path))) {
      throw new Error('参考图不可用，请重新选择图片');
    }
  }
  return { workflow_id, input, max_wait_ms: 600000, fault_tolerance: 'stop' };
}

export function parseWorkflowResult(result) {
  let payload = result;
  for (let i = 0; i < 5 && payload; i++) {
    if (payload.error || payload.success === false) {
      return { error: payload.error?.message || payload.error || payload.message || '工作流调用失败' };
    }
    if (payload.steps || payload.status || !payload.data && !payload.result) break;
    payload = payload.data || payload.result;
  }
  if (!payload) return { error: '工作流未返回结果' };
  // 执行器也会给未选中的分支写入 error: 'Inactive branch'。
  const steps = Array.isArray(payload.steps) ? payload.steps.filter(step => step.status !== 'skipped') : [];
  const failed = steps.find(step => step.error || step.output?.success === false);
  if (payload.timedOut) return { error: '工作流仍在运行，请先查看执行记录，避免重复提交' };
  if (failed || (payload.status && !['completed', 'success'].includes(payload.status))) {
    return { error: failed?.error?.message || failed?.error || failed?.output?.message || '工作流执行失败' };
  }
  // 只采集结束节点，避免把上传子工作流返回的参考图存入历史。
  const end = steps.findLast(step => step.nodeType === 'end' || step.nodeId === 'node_1782272191524_rvv1lk'
    || step.nodeId?.endsWith('_end') || step.nodeLabel?.includes('结束'));
  if (end?.output?.error) return { error: end.output.error };
  const images = end?.output?.result ?? (Array.isArray(payload) ? payload : payload.images);
  const items = (Array.isArray(images) ? images : [images])
    .map(image => typeof image === 'string' ? image : image?.url || image?.imageUrl)
    .filter(url => typeof url === 'string' && url.trim())
    .map(url => ({ type: 'image', url: url.trim() }));
  return items.length ? { items } : { error: '工作流未返回图片' };
}
