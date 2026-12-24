/**
 * AI 绘图提供商配置
 * 定义各提供商支持的模式、工具映射、表单字段
 */

// ====== 模式定义 ======
export const MODES = [
  { id: 'text_to_image', label: '文生图', icon: '🖼' },
  { id: 'image_to_image', label: '图生图', icon: '🎨' },
];

// ====== 比例选项 ======
const choices = (...values) => values.map((value) => ({ value, label: value }));
const referenceRatios = choices('1:1', '4:3', '3:4', '16:9', '9:16');
const textRatios = [...referenceRatios, ...choices('3:2', '2:3')];
export const RATIO_OPTIONS = {
  jimeng: {
    text_to_image: [...textRatios, ...choices('21:9')],
    image_to_image: referenceRatios,
  },
  'ai-image': {
    text_to_image: textRatios,
    image_to_image: referenceRatios,
  },
};

const resolutions = choices('1k', '1.5k', '2k', '4k');
export function resolutionsFor(model) {
  if (model === 'imgapi+gpt-image-2.6') return resolutions.slice(0, 1);
  if (model === 'imgapi+seedream-5.5') return resolutions.slice(0, 3);
  return resolutions.filter(o => o.value !== '1.5k' && !(model === 'imgapi+seedream-5.0-pro' && o.value === '4k'));
}

export function normalizeResolution(value) {
  const key = String(value || '').trim().toLowerCase().replace('×', 'x');
  const pixels = { '1024x1024': '1k', '2048x2048': '2k', '4096x4096': '4k' };
  return resolutions.find(({ value }) => value === key || value === pixels[key])?.value || '2k';
}

const WORKFLOWS = {
  text_to_image: 'd88dcb7c-7f5f-47c8-962c-89217a2c0ad6',
  image_to_image: '19f5f8a9-305d-43a6-9b05-584597213a8f',
};

export async function loadWorkflowModels() {
  const modes = {};
  for (let page = 1; ; page++) {
    const response = await window.AgentSpaces.callPluginTool(
      '@flow-spaces/builtin', 'list_workflows', { page, page_size: 50 },
    );
    if (!Array.isArray(response?.workflows)) throw new Error('无法读取工作流模型');
    for (const [mode, id] of Object.entries(WORKFLOWS)) {
      const workflow = response.workflows.find(w => w.workflow_id === id);
      if (!workflow) continue;
      const fields = workflow.nodes?.find(n => n.type === 'start')?.data?.inputFields;
      const options = fields?.find(f => f.key === 'model' && f.type === 'select')?.options;
      if (!Array.isArray(options)) continue;
      modes[mode] = [...new Set(options.filter(id => typeof id === 'string' && /^[^+]+\+.+$/.test(id)))];
    }
    if (MODES.every(({ id }) => modes[id]?.length)) return modes;
    if (page >= (response.total_pages || 1)) break;
  }
  throw new Error('请检查文生图和图生图工作流的 model 选项');
}

export function resolveModel(options, value) {
  if (!value) return '';
  if (options.includes(value)) return value;
  // 旧记录只保存模型名。同名时保留原有 OpenAI 选择，不自动切到其他计费渠道。
  if (options.includes('openai+' + value)) return 'openai+' + value;
  const matches = options.filter(id => id.endsWith('+' + value));
  return matches.length === 1 ? matches[0] : '';
}

export function readVisibleModels(modes) {
  const options = [...new Set(Object.values(modes).flat())];
  const saved = window.AgentSpaces.getUserSetting('visibleModels', []);
  const selected = Array.isArray(saved) ? saved.map(id => resolveModel(options, id)).filter(Boolean) : [];
  return [...new Set(selected.length ? selected : Object.values(modes).map(ids => ids[0]))];
}

export function getModelOptions(ids) {
  return ids.map(value => ({ value, label: value, provider: value.split('+')[0] }));
}

export function ratiosFor(provider, mode) {
  return (RATIO_OPTIONS[provider] || RATIO_OPTIONS['ai-image'])[mode];
}

export function buildWorkflowArgs(mode, form, modes) {
  const workflow_id = WORKFLOWS[mode];
  if (!workflow_id || !modes[mode]?.includes(form.model)) {
    throw new Error('不支持的模式或模型');
  }
  const options = resolutionsFor(form.model);
  const size = normalizeResolution(form.resolution);
  const input = {
    model: form.model,
    prompt: form.negativePrompt ? form.prompt + '\n\n请避免：' + form.negativePrompt : form.prompt,
    aspect: form.ratio || '1:1',
    size: options.some(o => o.value === size) ? size : options[0].value,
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
