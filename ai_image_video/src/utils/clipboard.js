import { MODES, getModelOptions, resolveModel, ratiosFor, resolutionsFor, normalizeResolution } from './providers.js';

export async function readClipboardText() {
  const desktop = window.electronAPI;
  if (desktop?.isElectron) {
    if (!desktop.clipboard?.readText) throw new Error('请重启桌面应用以启用原生剪贴板');
    return desktop.clipboard.readText();
  }

  const clipboard = navigator.clipboard;
  try {
    const text = await clipboard?.readText?.();
    if (text?.trim()) return text;
  } catch (error) {
    if (error.name === 'NotAllowedError') return '';
  }
  if (clipboard?.read) {
    for (const item of await clipboard.read()) {
      const type = item.types.find(type => type === 'text/plain' || type === 'application/json');
      if (type) return (await item.getType(type)).text();
    }
  }
  return '';
}

export function looksLikeJson(text) {
  return /^\s*(?:\{|\[\s*(?:[{"\]]|$)|```json\s)/i.test(text);
}

export function referenceNames(prompt) {
  return [...new Set(Array.from(prompt.matchAll(/\{([^{}\r\n]*)\}/g), m => m[1].trim()))];
}

export function configureEntry(entry, mode, available) {
  const model = available.includes(entry.model) ? entry.model : available[0] || '';
  const provider = model.split('+')[0];
  const pick = (options, value) => options.find(o => o.value === value)?.value || options[0].value;
  return {
    ...entry, mode, model, provider,
    ratio: pick(ratiosFor(provider, mode), entry.ratio),
    resolution: pick(resolutionsFor(model), entry.resolution),
  };
}

function assetModel(prompt) {
  if (/(人物|角色)(三视图|设定图)/.test(prompt)) return 'imgapi+nano-banana-3';
  if (/空镜场景|场景设定图/.test(prompt)) return 'imgapi+gpt-image-2.6';
}

export function parseImport(text, defaults) {
  const { mode: currentMode, model, ratio, modelsByMode } = defaults;
  const raw = text.trim();
  if (!raw) throw new Error('请先粘贴提示词或 JSON');
  const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const input = fenced ? fenced[1] : raw;
  if (!input.trim()) throw new Error('请先粘贴提示词或 JSON');
  if (!looksLikeJson(input)) {
    return {
      structured: false,
      entries: input.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(prompt => ({ prompt })),
    };
  }

  let data;
  try {
    data = JSON.parse(input);
  } catch (error) {
    throw new Error('JSON 格式错误，请检查引号和逗号。' + error.message);
  }
  const rows = Array.isArray(data) ? data : data.items ?? data.prompts ?? [data];
  if (!Array.isArray(rows) || !rows.length) throw new Error('JSON 中没有可导入的提示词');
  const entries = rows.map((row, index) => {
    const fail = message => { throw new Error('第 ' + (index + 1) + ' 条：' + message); };
    if (typeof row === 'string') row = { prompt: row };
    if (typeof row?.prompt !== 'string' || !row.prompt.trim()) fail('缺少非空的 prompt');
    const entry = { prompt: row.prompt.trim(), title: row.title ?? '' };
    if (typeof entry.title !== 'string') fail('title 必须是文本');
    if (row.group != null && typeof row.group !== 'string') fail('group 必须是文本');
    entry.group = row.group?.trim() || '';
    const names = referenceNames(entry.prompt);
    if (names.includes('')) fail('请在 {} 中填写参考图名称');
    if (names.length > 4) fail('每条最多支持 4 张参考图');
    const requestedMode = row.mode ?? currentMode;
    const matched = MODES.find(m => m.id === requestedMode || m.label === requestedMode);
    if (!matched) fail('mode 应为 text_to_image 或 image_to_image');
    const mode = entry.mode = names.length ? 'image_to_image' : matched.id;
    const visibleModels = modelsByMode?.[mode] ?? defaults.visibleModels;
    const models = getModelOptions(visibleModels);
    const fallback = [assetModel(entry.prompt), model].find(id => visibleModels.includes(id)) ?? visibleModels[0];
    const selected = row.provider && !row.model
      ? models.find(m => m.provider === row.provider && visibleModels.includes(m.value))
      : models.find(m => m.value === resolveModel(visibleModels, row.model ?? fallback));
    if (!selected || !visibleModels.includes(selected.value)) fail('模型不可用，请检查模型名称或在设置中开启');
    entry.model = selected.value;
    entry.provider = selected.provider;
    if (row.provider != null && row.provider !== selected.provider) fail('提供商与模型不匹配');
    const options = ratiosFor(selected.provider, mode);
    const requestedRatio = row.ratio ?? row.aspectRatio ?? row.aspect_ratio;
    entry.ratio = requestedRatio ?? (options.some(o => o.value === ratio) ? ratio : options[0].value);
    if (!options.some(o => o.value === entry.ratio)) fail('不支持该图片比例');
    const negative = row.negativePrompt ?? row.negative_prompt;
    if (negative != null) {
      if (typeof negative !== 'string') fail('反向提示词必须是文本');
      entry.negativePrompt = negative.trim();
    }
    const n = row.n ?? row.count;
    if (n != null) {
      if (!/^([0-9]|10)$/.test(String(n)) || !['string', 'number'].includes(typeof n)) fail('数量必须是 0–10 的整数');
      entry.n = Number(n);
    }
    if (row.resolution != null) {
      if (!/^(?:1\.5k|[124]k|1024[x×]1024|2048[x×]2048|4096[x×]4096)$/i.test(row.resolution)) fail('分辨率应为 1k、1.5k、2k 或 4k');
      entry.resolution = normalizeResolution(row.resolution);
      if (!resolutionsFor(entry.model).some(o => o.value === entry.resolution)) fail('该模型不支持此分辨率');
    }
    return configureEntry({
      ...entry, n: entry.n ?? defaults.n ?? 1, resolution: entry.resolution ?? defaults.resolution,
    }, mode, visibleModels);
  });
  return { structured: true, entries };
}
