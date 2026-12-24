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
    pluginId: 'workflow.jimeng',
    supportedModes: ['text_to_image', 'image_to_image'],
  },
  {
    id: 'ai-image',
    name: 'AI 图片生成与编辑',
    pluginId: 'workflow.ai-image',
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

export function readVisibleModels() {
  const saved = window.AgentSpaces?.getUserSetting?.('visibleModels', DEFAULT_MODELS);
  const valid = ALL_MODELS.filter(({ value }) => Array.isArray(saved) && saved.includes(value));
  return valid.length ? valid.map(({ value }) => value) : DEFAULT_MODELS;
}

/** 获取指定模式下可用的提供商列表 */
export function getAvailableProviders(modeId) {
  return PROVIDERS.filter((p) => !p.disabled && p.supportedModes.includes(modeId));
}

/** 获取提供商+模式对应的模型选项列表 */
export function getModelOptions(providerId, modeId) {
  return MODEL_OPTIONS[providerId]?.[modeId] || [];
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

/** 根据提供商+模式构建插件工具调用参数（callPluginTool 使用默认配置） */
export function buildToolCall(providerId, modeId, formData) {
  const provider = PROVIDERS.find((p) => p.id === providerId);
  if (!provider || provider.disabled) return null;

  if (!provider.supportedModes.includes(modeId)) return null;
  if (providerId === 'ai-image') {
    const useReference = modeId === 'image_to_image';
    return {
      pluginId: provider.pluginId,
      toolName: useReference ? 'ai_image_edit' : 'ai_image_generate',
      args: {
        prompt: formData.prompt,
        model: formData.model,
        ...(useReference && { image: formData.imageUrls.filter(Boolean) }),
        ...(formData.ratio && { aspectRatio: formData.ratio }),
        ...(formData.n > 0 && { n: formData.n }),
      },
    };
  }

  switch (modeId) {
    // ---------- 文生图 ----------
    case 'text_to_image': {
      if (providerId === 'jimeng') {
        return {
          pluginId: provider.pluginId,
          toolName: 'jimeng_text_to_image',
          args: {
            prompt: formData.prompt,
            ...(formData.model && { model: formData.model }),
            ...(formData.negativePrompt && { negativePrompt: formData.negativePrompt }),
            ...(formData.ratio && { ratio: formData.ratio }),
            ...(formData.resolution && { resolution: formData.resolution }),
          },
        };
      }
      return null;
    }

    // ---------- 图生图 ----------
    case 'image_to_image': {
      const images = formData.imageUrls.filter(Boolean);
      if (providerId === 'jimeng') {
        return {
          pluginId: provider.pluginId,
          toolName: 'jimeng_image_to_image',
          args: {
            prompt: formData.prompt,
            images,
            ...(formData.model && { model: formData.model }),
            ...(formData.negativePrompt && { negativePrompt: formData.negativePrompt }),
            ...(formData.ratio && { ratio: formData.ratio }),
            ...(formData.resolution && { resolution: formData.resolution }),
          },
        };
      }
      return null;
    }

    default:
      return null;
  }
}

/**
 * 检查插件返回是否有错误
 *
 * 所有插件统一返回 { success: boolean, message: string, data: {...} }
 * @param {object} result - callPluginTool 返回值
 * @returns {string|null} 错误信息，无错误返回 null
 */
export function checkResultError(result) {
  if (!result) return '生成返回为空';
  if (result.success === false) {
    return result.message || '生成失败';
  }
  return null;
}

/**
 * 从插件返回结果中提取媒体 URL 列表
 *
 * 基于 get_plugin_tool_detail outputs 定义，所有插件统一返回：
 *   { success: boolean, message: string, data: { ... } }
 *
 * 图片类 tool data 结构：
 *   - ai_image_generate / ai_image_edit → { images: string[], taskId, model }
 *   - jimeng_text_to_image / jimeng_image_to_image → { images: string[], created }
 */
export function extractMediaUrls(result, modeId) {
  if (!result) return [];
  const data = result.data || result;

  // 图片结果: 所有提供商统一 data.images (string[])
  if (Array.isArray(data.images)) {
    return data.images
      .map((img) => ({ type: 'image', url: typeof img === 'string' ? img.trim() : (img.url || '') }))
      .filter((item) => item.url);
  }

  return [];
}
