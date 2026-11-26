import { BUILTIN_PLUGIN, NODE_TYPES, WORKFLOWS } from './constants';

// 工作流输入字段读取：下拉选项的单一数据源。
// 通过宿主内置工具 list_workflows 拉取工作流完整 nodes，提取 start 节点
// data.inputFields 里所有 select 字段的 options/default —— 工作流改参数
// （如新增 plugin 字段、增删 model）后，mini-app 的选项与默认值自动跟随，
// 无需逐处同步修改代码。

const LIST_TOOL = 'list_workflows';
const CACHE_TTL_MS = 60_000;
const PAGE_SIZE = 50; // 服务端上限 50；当前工作流总数约 35，一页足够
const MAX_PAGES = 5;

// workflowId → { at, fields, optionsMap, defaults, promise }
const cache = new Map();

function toOptions(field) {
  const raw = Array.isArray(field?.options) ? field.options : [];
  return raw
    .filter((v) => v != null && v !== '')
    .map((v) => (typeof v === 'string' ? { value: v, label: v } : v));
}

function buildFieldIndex(fields) {
  const optionsMap = {};
  const defaults = {};
  for (const f of fields) {
    if (f?.type !== 'select') continue;
    const opts = toOptions(f);
    if (!opts.length) continue;
    optionsMap[f.key] = opts;
    defaults[f.key] = f.value || opts[0].value;
  }
  return { optionsMap, defaults };
}

export function extractInputFields(workflow) {
  const nodes = Array.isArray(workflow?.nodes) ? workflow.nodes : [];
  const start = nodes.find((n) => (n.type === 'start' || n.type === 'startNode') && n?.data);
  const fields = Array.isArray(start?.data?.inputFields) ? start.data.inputFields : [];
  return fields.filter((f) => f && f.key);
}

async function listWorkflowsPage(page) {
  const res = await window.AgentSpaces.callPluginTool(BUILTIN_PLUGIN, LIST_TOOL, {
    page,
    page_size: PAGE_SIZE,
  });
  // 兼容 { success, result } 包装与裸对象两种返回形态
  const data = res && typeof res === 'object' && res.result && typeof res.success === 'boolean'
    ? res.result
    : res;
  return data || {};
}

async function fetchFieldsUncached(workflowId) {
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const data = await listWorkflowsPage(page);
    const list = Array.isArray(data?.workflows) ? data.workflows : [];
    const hit = list.find((w) => w?.workflow_id === workflowId);
    if (hit) return extractInputFields(hit);
    const totalPages = Math.max(1, Number(data?.total_pages) || 1);
    if (page >= totalPages || !list.length) break;
  }
  return [];
}

/**
 * 拉取（带缓存）指定工作流的 inputFields。
 * 返回 { fields, optionsMap, defaults }；optionsMap/defaults 只含 select 字段。
 */
export async function fetchWorkflowInputFields(workflowId, { force = false } = {}) {
  if (!workflowId || !window.AgentSpaces?.callPluginTool) return null;
  const entry = cache.get(workflowId);
  if (!force && entry?.fields && Date.now() - entry.at < CACHE_TTL_MS) {
    return { fields: entry.fields, optionsMap: entry.optionsMap, defaults: entry.defaults };
  }
  if (entry?.promise) return entry.promise;
  const promise = fetchFieldsUncached(workflowId)
    .then((fields) => {
      const { optionsMap, defaults } = buildFieldIndex(fields);
      cache.set(workflowId, { at: Date.now(), fields, optionsMap, defaults, promise: null });
      return { fields, optionsMap, defaults };
    })
    .catch((err) => {
      console.warn('list_workflows 读取工作流字段失败（回退内置选项）:', err?.message || err);
      // 失败也短暂缓存空结果，避免连续重试放大问题
      cache.set(workflowId, { at: Date.now(), fields: [], optionsMap: {}, defaults: {}, promise: null });
      return { fields: [], optionsMap: {}, defaults: {} };
    });
  cache.set(workflowId, { at: Date.now(), fields: null, optionsMap: {}, defaults: {}, promise });
  return promise;
}

/** 同步读缓存（未过期才命中），供 hook 初始值使用。 */
export function peekWorkflowInputFields(workflowId) {
  const entry = workflowId ? cache.get(workflowId) : null;
  if (!entry?.fields || Date.now() - entry.at >= CACHE_TTL_MS) return null;
  return { fields: entry.fields, optionsMap: entry.optionsMap, defaults: entry.defaults };
}

/**
 * 解析 select 当前值：已存值仍在选项内→沿用；否则 fallback 默认（在选项内）；
 * 否则首项。options 为空时返回 stored || fallback（不干预）。
 */
export function pickSelectValue(stored, options, fallbackDefault = '') {
  if (!options?.length) return stored || fallbackDefault;
  if (stored && options.some((o) => o.value === stored)) return stored;
  if (fallbackDefault && options.some((o) => o.value === fallbackDefault)) return fallbackDefault;
  return options[0].value;
}

/**
 * 从 inputFields 里挑选「节点 UI 未固定渲染」的 select 字段；
 * 工作流新增的未知字段会自动出现在下拉区，无需改节点代码。
 */
export function getExtraSelectFields(fields, knownKeys) {
  const known = new Set(knownKeys || []);
  return (fields || []).filter(
    (f) => f?.type === 'select' && f.key && !known.has(f.key) && Array.isArray(f.options) && f.options.length,
  );
}

/**
 * 执行前兜底：input 里缺失/为空的 select 字段用工作流默认值（field.value || 首项）补齐。
 * runWorkflow 内统一调用，覆盖全部调用方（节点/对话框/分镜/角色卡…）。
 */
export async function fillWorkflowSelectDefaults(workflowId, input) {
  if (!input || typeof input !== 'object') return input;
  const { fields } = await fetchWorkflowInputFields(workflowId);
  if (!fields?.length) return input;
  const out = { ...input };
  for (const f of fields) {
    if (f?.type !== 'select') continue;
    const opts = toOptions(f);
    if (!opts.length) continue;
    if (out[f.key] == null || out[f.key] === '') out[f.key] = f.value || opts[0].value;
  }
  return out;
}

/** 字段短标签：description 首段截 8 字，缺省用 key。 */
export function shortLabel(field) {
  const desc = typeof field?.description === 'string' ? field.description : '';
  const head = desc.split(/[。；;，,.\s]/)[0] || '';
  return head.slice(0, 8) || field?.key || '';
}

/**
 * agent get_node_params 的 schema 动态装饰：同名 select 的 options/默认值
 * 用工作流定义覆盖；schema 缺失的 select 字段（如 plugin）追加到末尾。
 */
export function decorateSchemaWithWorkflowFields(schema, fields) {
  if (!Array.isArray(schema) || !fields?.length) return schema;
  const selectFields = (fields || []).filter(
    (f) => f?.type === 'select' && Array.isArray(f.options) && f.options.length,
  );
  if (!selectFields.length) return schema;
  const byKey = new Map(selectFields.map((f) => [f.key, f]));
  const out = schema.map((p) => {
    const f = byKey.get(p.key);
    if (!f) return p;
    return {
      ...p,
      type: 'select',
      options: toOptions(f),
      ...(f.value ? { default: f.value } : {}),
    };
  });
  const known = new Set(schema.map((p) => p.key));
  for (const f of selectFields) {
    if (known.has(f.key)) continue;
    const label = shortLabel(f) || f.key;
    out.push({
      key: f.key,
      label,
      type: 'select',
      options: toOptions(f),
      ...(f.required ? { required: true } : {}),
      ...(f.value ? { default: f.value } : {}),
      description: f.description || `${label}（选项来自工作流定义）`,
    });
  }
  return out;
}

/** 各生成节点实际执行的工作流（设置页可覆盖）——动态选项与执行保持同一来源。 */
export function effectiveWorkflowId(nodeType, settings) {
  switch (nodeType) {
    case NODE_TYPES.textToImage:
      return settings?.textToImageWorkflowId || WORKFLOWS.text_to_image;
    case NODE_TYPES.editImage:
      return settings?.editImageWorkflowId || WORKFLOWS.edit_image;
    case NODE_TYPES.videoGenerator:
      return settings?.videoGeneratorWorkflowId || WORKFLOWS.video_generator;
    case NODE_TYPES.textToVoice:
      return settings?.textToVoiceWorkflowId || WORKFLOWS.text_to_voice;
    default:
      return undefined;
  }
}
