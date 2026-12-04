/**
 * Agent 可调用的项目 API（manifest.agents.tools.api）。
 *
 * 设计与 ai_image_video 对齐：agent 不直接改 UI，而是通过 ctx.broadcast
 * 发事件，前端（src/index.jsx 的 AS.onTaskEvent 监听）负责应用到表单。
 * 对应工具描述见 src/tools.js。
 */
import { STYLE_INDEX } from './presets/styleIndex.js';

const FORM_KEYS = [
  'prompt', 'ar', 'stylize', 'raw', 'chaos', 'weird', 'no', 'seed', 'tile',
  'quality', 'exp', 'version', 'srefManual', 'sw', 'sv', 'iw', 'profile',
  'repeat', 'draft', 'speed', 'stealth', 'styles', 'vars',
];
const USE_VALUES = new Set(['image', 'sref', 'edit']);

function coercePatch(input) {
  const patch = {};
  const unknownStyles = [];
  const src = input && typeof input === 'object' ? input : {};
  for (const key of FORM_KEYS) {
    if (!(key in src)) continue;
    let v = src[key];
    if (key === 'styles') {
      const names = (Array.isArray(v) ? v : [])
        .map((s) => (s && typeof s === 'object' ? s.name : s))
        .filter((n) => typeof n === 'string' && n.trim())
        .map((n) => n.trim());
      const valid = new Set(STYLE_INDEX.map((s) => s.name));
      const hits = [];
      for (const n of names) {
        if (valid.has(n)) hits.push({ name: n });
        else unknownStyles.push(n);
      }
      if (!hits.length && names.length) continue; // 全部未命中：不进 patch（避免空数组假报 appliedFields）
      v = hits;
    } else if (key === 'vars') {
      // 模板变量表：{ 变量名: 值 }，键约束为合法变量名字符，值转字符串
      const raw = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
      const clean = {};
      for (const [k, val] of Object.entries(raw)) {
        if (!/^[A-Za-z_][\w-]*$/.test(k)) continue;
        clean[k] = String(val ?? '');
      }
      if (!Object.keys(clean).length) continue;
      v = clean;
    } else if (typeof v === 'number') {
      v = String(v);
    } else if (typeof v !== 'string' && typeof v !== 'boolean') {
      continue; // 非法类型丢弃
    }
    patch[key] = v;
  }
  return { patch, unknownStyles };
}

function coerceReferences(input) {
  const arr = Array.isArray(input?.references) ? input.references : [];
  const out = [];
  for (const r of arr.slice(0, 8)) {
    const url = typeof r === 'string' ? r : r?.url;
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) continue;
    const use = typeof r === 'object' && USE_VALUES.has(r.use) ? r.use : 'sref';
    out.push({ kind: 'url', name: url.split('/').pop() || url, publicUrl: url, use });
  }
  return out;
}

export default {
  /**
   * 把结构化 MJ 参数 JSON 应用到左侧表单（broadcast 给前端）。
   * 只传需要变更的字段；传空字符串表示清除该字段。
   */
  apply_form: (input, ctx) => {
    const { patch, unknownStyles } = coercePatch(input);
    const references = coerceReferences(input);
    if (!Object.keys(patch).length && !references.length) {
      return { ok: false, error: 'no valid fields in patch' };
    }
    ctx.broadcast('miniApp.applyForm', {
      patch,
      references,
      ts: Date.now(),
    });
    return {
      ok: true,
      appliedFields: Object.keys(patch),
      appliedReferences: references.length,
      ignoredStyles: unknownStyles, // 库里不存在的风格名被忽略；提示 AI 改用 get_form_state 搜索
    };
  },

  /**
   * 把提示词加入收藏列表（写 configs/history.json，favorite:true）。
   * prompt 必填（完整提示词文本，含 -- 参数）；可选携带 apply_form 的任意字段
   * 保存当时参数快照，便于以后从历史详情逐字段复用。
   * 已存在相同 prompt 的条目直接标记为收藏，不重复新增。
   */
  add_favorite: (input, ctx) => {
    const prompt = String(input?.prompt || '').trim();
    if (!prompt) return { ok: false, error: 'prompt is required' };
    const { patch } = coercePatch(input);
    const references = coerceReferences(input);
    const prev = ctx.readConfig('history.json');
    const history = Array.isArray(prev) ? prev : [];
    const existed = history.find((h) => h && typeof h === 'object' && h.prompt === prompt);
    let item;
    if (existed) {
      existed.favorite = true;
      item = existed;
    } else {
      item = {
        id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        prompt,
        form: Object.keys(patch).length ? patch : undefined,
        references: references.length ? references : undefined,
        createdAt: new Date().toISOString(),
        favorite: true,
      };
      history.unshift(item);
      if (history.length > 300) history.length = 300;
    }
    ctx.writeConfig('history.json', history);
    // miniAppStore.writeConfig 不广播，手动通知前端刷新历史/收藏列表
    ctx.broadcast('miniApp.configChanged', { path: 'history.json' });
    return { ok: true, id: item.id, updatedExisting: !!existed, favoriteCount: history.filter((h) => h && h.favorite).length };
  },

  /**
   * 读取当前表单状态；styleQuery 非空时附带模糊搜索风格库（name/section），
   * AI 需要给 styles 字段填风格名时必须先在这里搜索。
   */
  get_form_state: (input, ctx) => {
    const state = ctx.readConfig('current-form.json');
    const form = state && typeof state === 'object' && state.form && typeof state.form === 'object'
      ? state.form
      : {};
    const q = String(input?.styleQuery || '').trim().toLowerCase();
    const cats = {};
    for (const s of STYLE_INDEX) cats[s.section] = (cats[s.section] || 0) + 1;
    const result = {
      form,
      styleCategories: Object.keys(cats),
      totalStyles: STYLE_INDEX.length,
    };
    if (q) {
      result.styleQuery = q;
      result.styles = STYLE_INDEX
        .filter((s) => s.name.toLowerCase().includes(q) || s.section.toLowerCase().includes(q))
        .slice(0, 30)
        .map((s) => s.name);
    }
    // 已选风格的模板变量并集（指导 AI 填 apply_form.vars）
    const selected = Array.isArray(form.styles) ? form.styles : [];
    const varSet = new Set();
    for (const v of Object.keys(form.vars || {})) varSet.add(v);
    const idxVars = new Map(STYLE_INDEX.map((s) => [s.name, s.vars]));
    for (const s of selected) {
      const name = s && typeof s === 'object' ? s.name : s;
      for (const m of String(s?.template ?? '').matchAll(/\{([A-Za-z_][\w-]*)\}/g)) varSet.add(m[1]);
      for (const v of idxVars.get(name) || []) varSet.add(v);
    }
    if (varSet.size) result.activeVars = [...varSet];
    return result;
  },
};
