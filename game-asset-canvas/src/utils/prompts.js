/**
 * 提示词库：默认值（只读基准）从 src/data/prompt-defaults.json 加载，
 * 用户库持久化到 configs/prompt-library.json（增删改 + 重置回默认）。
 *
 * 数据结构：{ id, category, title, desc, prompt, scene, aspect?, preview?, references? }
 * - category: 分组（见 PROMPT_CATEGORIES）
 * - scene:    适用场景 'text'(文生图) | 'edit'(编辑图片) | 'video'(生成视频) | 'both'(文生图/编辑图片皆可)
 * - aspect?:  建议比例（选填）。选中该条目时联动设置表单的比例下拉；也用作效果图展示比例。
 * - preview?: 效果图（选填，单张）。提示词库卡片列表的展示图；上传落 data/references/，
 *             存 '@data/references/...' 相对路径（展示经 dataFileUrl 解析），兼容 src 相对路径 / 绝对 URL。
 * - references?: 参考图相对 src 目录的路径数组（如 ['assets/references/<id>/ref1.png']）；
 *             选中提示词时填充到节点表单作为生成输入（卡片列表不展示）。
 *
 * 提示词正文多为英文（图生模型对英文提示词响应更好），title/desc 为中文便于检索。
 */

// 分类常量同步导出：UI 下拉框（PromptEditor/PromptPickerDialog）需要同步可用，
// 不依赖异步加载。默认值 json 里的 categories 与此处保持一致（构建时同步生成）。
export const PROMPT_CATEGORIES = [
  { id: 'character', label: '角色生成', icon: '🧙' },
  { id: 'icon', label: '画风 Icon', icon: '🎨' },
  { id: 'portrait', label: '画风人物立绘', icon: '🖼️' },
  { id: 'sprite', label: '精灵图动画', icon: '🎞️' },
  { id: 'background', label: '背景场景', icon: '🏞️' },
  { id: 'convert', label: '图像转换', icon: '🔄' },
];

// 默认值 json 的 src 相对路径（走 window.AgentSpaces.srcFileUrl 解析为 http URL）
const DEFAULTS_PATH = 'data/prompt-defaults.json';

// 内存缓存：同会话内默认值只 fetch 一次（json 随仓库分发，内容稳定）
let defaultsCache = null;

/**
 * 异步加载默认提示词库（含 categories + prompts）。
 * 走 window.AgentSpaces.srcFileUrl + fetch，fetch 失败/无数据时回落空结构。
 * 结果在内存缓存，避免重复网络请求。
 *
 * @returns {Promise<{ categories: array, prompts: array }>}
 */
export async function loadDefaultPrompts() {
  if (defaultsCache) return defaultsCache;
  const srcFileUrl = window?.AgentSpaces?.srcFileUrl;
  const fallback = { categories: PROMPT_CATEGORIES, prompts: [] };
  if (typeof srcFileUrl !== 'function') {
    defaultsCache = fallback;
    return defaultsCache;
  }
  try {
    const url = srcFileUrl(DEFAULTS_PATH);
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`load default prompts failed: ${resp.status}`);
    const data = await resp.json();
    defaultsCache = {
      categories: Array.isArray(data?.categories) && data.categories.length ? data.categories : PROMPT_CATEGORIES,
      prompts: Array.isArray(data?.prompts) ? data.prompts : [],
    };
  } catch (err) {
    console.error('loadDefaultPrompts failed:', err);
    defaultsCache = fallback;
  }
  return defaultsCache;
}

/** scene 可选值（PromptEditor 场景下拉用；'both' 仅指图片两类通用，不含视频） */
export const PROMPT_SCENES = [
  { id: 'text', label: '文生图' },
  { id: 'edit', label: '图生图' },
  { id: 'video', label: '生成视频' },
  { id: 'both', label: '图片通用' },
];

/** 按适用场景过滤提示词（'text' 文生图 / 'edit' 编辑图片 / 'video' 生成视频）。'both' 在 text/edit 两边都返回；video 为专属库只匹配 'video'。 */
export function getPromptsByScene(prompts, scene) {
  if (!Array.isArray(prompts)) return [];
  if (scene === 'video') return prompts.filter((p) => p.scene === 'video');
  return prompts.filter((p) => p.scene === scene || p.scene === 'both');
}

/**
 * 判断表单是否有有效提示词：pickedPrompt（提示词库选中）或 prompt（输入框）任一非空即可。
 * 节点提交按钮的 disabled 条件统一用此 helper，避免两处（文生图/编辑图片）逻辑漂移。
 * @param {{ pickedPrompt?: string, prompt?: string }} params
 * @returns {boolean}
 */
export function hasPrompt(params) {
  const { pickedPrompt, prompt } = params || {};
  return Boolean((pickedPrompt || '').trim()) || Boolean((prompt || '').trim());
}

/* ------------------- 变量占位符（{xxx}）工具 ------------------- */
// 提示词正文可含 {style}、{ratio} 等占位符；条目 variables 字段声明各变量的注释与可选项，
// 选中该提示词时由表单填写变量值替换占位符后提交。
// 变量名允许字母/数字/下划线/连字符/点，不允许空白与花括号。

/** 提取提示词正文中的变量名（按出现顺序去重）。@returns {string[]} */
export function extractPromptVars(prompt) {
  const names = [];
  const re = /\{([^{}\s]+)\}/g;
  let m;
  while ((m = re.exec(String(prompt || ''))) !== null) {
    if (!names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

/**
 * 用 values 替换 prompt 中的 {xxx} 占位符（未填写/空值的变量保留原样，
 * 便于用户看出还有哪些变量没填）。
 * @param {string} prompt 含占位符的提示词正文
 * @param {{ [name:string]: string }} values 变量名 → 填写值
 * @returns {string}
 */
export function fillPromptVars(prompt, values) {
  return String(prompt || '').replace(/\{([^{}\s]+)\}/g, (raw, name) => {
    const v = String(values?.[name] ?? '').trim();
    return v || raw;
  });
}
