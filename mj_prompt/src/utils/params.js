// Midjourney 参数定义、默认表单与提示词拼装。
//
// 参数语法：参数写在提示词最后，前面加空格，格式 `--参数 值`。
// 拼装原则：用户显式填写/开启的才输出；开关参数（--raw/--tile/--draft/--stealth）不带值；
// 参考权重（--sw/--sv）仅在存在 --sref 时输出，--iw 仅在存在前置图片 URL 时输出。

export const AR_PRESETS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9', '2:1', '1:2', '4:5', '14:1'];

export const VERSION_OPTIONS = [
  { value: '', label: '默认（V8.2）' },
  { value: 'v 8.1', label: '--v 8.1' },
  { value: 'v 7', label: '--v 7（支持 --oref）' },
  { value: 'v 6.1', label: '--v 6.1' },
  { value: 'v 6', label: '--v 6' },
  { value: 'niji 8', label: '--niji 8（动漫/插画）' },
  { value: 'niji 7', label: '--niji 7（动漫/插画）' },
  { value: 'niji 6', label: '--niji 6（动漫/插画）' },
];

// 归一化版本值：旧数据可能存纯数字（如 '6'），补成 'v 6' 再拼接
export function normalizeVersion(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  return /^\d/.test(s) ? `v ${s}` : s;
}

export const QUALITY_OPTIONS = [
  { value: '', label: '默认（SD）' },
  { value: 'hd', label: '--hd 高清 2048px' },
  { value: 'sd', label: '--sd 标清 1024px' },
];

// --hd/--sd 仅 V8.2（默认）与 V8.1 可用；V7 及更早（含 V6 系、niji 6/7）互斥
export const QUALITY_INCOMPATIBLE_VERSIONS = ['v 7', 'v 6', 'v 6.1', 'niji 6', 'niji 7'];

// 当前版本是否可用 --hd/--sd（version 空串 = 默认 V8.2，可用）
export function qualityCompatible(version) {
  const s = normalizeVersion(version);
  return !s || !QUALITY_INCOMPATIBLE_VERSIONS.includes(s);
}

// --turbo 仅 V6/V7 系可用；V8.2（默认）与 V8.1 已移除
export const TURBO_INCOMPATIBLE_VERSIONS = ['', 'v 8.1', 'niji 8'];

export function turboCompatible(version) {
  const s = normalizeVersion(version);
  return !TURBO_INCOMPATIBLE_VERSIONS.includes(s);
}

// --exp 与 niji 系全部互斥（niji 6/7/8 均不支持实验性美学）
export function expCompatible(version) {
  return !normalizeVersion(version).startsWith('niji');
}

// --sv 风格参考算法版本受模型限制：niji 6=1-4、niji 7=4-6、niji 8=仅 6；其余版本不限
export function svAllowedIn(version) {
  const v = normalizeVersion(version);
  if (v === 'niji 6') return [1, 2, 3, 4];
  if (v === 'niji 7') return [4, 5, 6];
  if (v === 'niji 8') return [6];
  return [1, 2, 3, 4, 5, 6];
}

// ---- 提示词预览着色：按参数类别分色 ----
// 模型/生成模式=蓝 构图画幅=青绿 风格强度=琥珀 参考图=紫 技术=玫瑰
const ARG_CLASS_MAP = {
  model: ['v', 'version', 'niji', 'draft', 'fast', 'relax', 'turbo', 'stealth'],
  frame: ['ar', 'aspect', 'tile', 'hd', 'sd'],
  style: ['s', 'stylize', 'raw', 'c', 'chaos', 'w', 'weird', 'exp', 'p', 'profile'],
  ref: ['sref', 'sw', 'sv', 'iw', 'edit'],
};

export function argColorClass(name) {
  const n = String(name || '').replace(/^--/, '');
  for (const [cls, names] of Object.entries(ARG_CLASS_MAP)) {
    if (names.includes(n)) return cls;
  }
  return 'misc';
}

// 把完整提示词拆成 [{text, cls}]：主体 text 为 cls:''；每个参数片（含前导空格）带类别 cls
export function splitArgSegments(prompt) {
  const s = String(prompt || '');
  const i = s.indexOf(' --');
  if (i < 0) return [{ text: s, cls: '' }];
  const segs = [{ text: s.slice(0, i), cls: '' }];
  for (const t of s.slice(i).split(/(?= --)/)) {
    if (!t) continue;
    const name = (t.trim().match(/^--([\w-]+)/) || [])[1] || '';
    segs.push({ text: t, cls: `arg-${argColorClass(name)}` });
  }
  return segs;
}

// --hd 下最大宽高比 4:1（--sd 为 14:1）；超限时不输出 --hd、保留 --ar
export function arAllowedWithQuality(ar, quality) {
  if (!ar || String(quality) !== 'hd') return true;
  const m = String(ar).trim().match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
  if (!m) return true;
  const r = Math.max(Number(m[1]) / Number(m[2]), Number(m[2]) / Number(m[1]));
  return r <= 4.0001;
}

export const SPEED_OPTIONS = [
  { value: '', label: '默认' },
  { value: 'fast', label: '--fast 快速' },
  { value: 'relax', label: '--relax 放松' },
  { value: 'turbo', label: '--turbo 极速' },
];

// 参考图用途：image = 普通图片提示（URL 前置，配 --iw）
// sref = 风格参考 --sref（配 --sw/--sv）；edit = Edit Model --edit（最多 4 张）
export const USE_OPTIONS = [
  { value: 'image', label: '图片提示（前置）' },
  { value: 'sref', label: '风格参考 sref' },
  { value: 'edit', label: '编辑 edit' },
];

export const DEFAULT_SETTINGS = {
  uploadWorkflowId: '',
  uploadWorkflowName: '',
};

export const DEFAULT_FORM = {
  prompt: '',
  styles: [],
  vars: {},
  ar: '',
  stylize: '',
  raw: false,
  chaos: '',
  weird: '',
  no: '',
  seed: '',
  tile: false,
  quality: '',
  exp: '',
  version: '',
  srefManual: '',
  sw: '',
  sv: '',
  iw: '',
  profile: '',
  repeat: '',
  draft: false,
  speed: '',
  stealth: false,
};

export function str(v) {
  return String(v ?? '').trim();
}

// 手动 sref 支持空格或逗号分隔多个（URL / 数字代码 / random）
export function splitTokens(text) {
  return str(text).split(/[\s,]+/).filter(Boolean);
}

// 从参考图列表按用途收集已具备公网 URL 的条目
export function collectReferenceUrls(references) {
  const list = Array.isArray(references) ? references : [];
  const pub = (r) => str(r?.publicUrl);
  return {
    image: list.filter((r) => r?.use === 'image' && pub(r)).map(pub),
    sref: list.filter((r) => r?.use === 'sref' && pub(r)).map(pub),
    edit: list.filter((r) => r?.use === 'edit' && pub(r)).map(pub).slice(0, 4),
  };
}

// ====== 模板变量：主体/风格模板里的 {var} 占位符 ======
// 提取文本中全部 {变量名}（字母/下划线/数字/连字符），按出现顺序去重
export function extractTemplateVars(text) {
  const out = [];
  for (const m of String(text ?? '').matchAll(/\{([A-Za-z_][\w-]*)\}/g)) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

// 渲染模板：已填变量替换为值；未填替换为空串，并清理残留的空段（", ," / 首尾逗号）
export function renderTemplate(text, vars) {
  const v = vars && typeof vars === 'object' ? vars : {};
  return String(text ?? '')
    .replace(/\{([A-Za-z_][\w-]*)\}/g, (_, name) => String(v[name] ?? '').trim())
    .replace(/\s*,\s*(?:,\s*)+/g, ', ')
    .replace(/^\s*,\s*/, '')
    .replace(/\s*,\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// 拼装最终提示词：[前置图片URL...] 提示词主体 --参数 值 --参数 值 ...
// 互斥兜底：纯图片提示不带 --s/--w；--edit 参考图时不带 --tile；
// --hd 受宽高比 4:1 限制；--sw/--sv 与 --p 互斥；--turbo 仅 V6/V7 系
export function buildPrompt(form, references) {
  const f = { ...DEFAULT_FORM, ...(form || {}) };
  const refs = collectReferenceUrls(references);
  const srefAll = [...refs.sref, ...splitTokens(f.srefManual)];

  // 主体 = 提示词 + 风格预设模板（逗号连接，风格在尾部），统一渲染 {变量} 后拼装
  const styles = Array.isArray(f.styles) ? f.styles : [];
  const body = [str(f.prompt), ...styles.map((s) => str(s?.template ?? s?.prompt))]
    .filter(Boolean)
    .map((t) => renderTemplate(t, f.vars))
    .filter(Boolean)
    .join(', ');
  const imageOnly = !body && refs.image.length > 0; // 纯图片提示（无文字主体）

  const args = [];
  const push = (a) => { if (str(a)) args.push(a); };

  // 核心常用
  if (str(f.ar)) push(`--ar ${str(f.ar)}`);
  if (str(f.stylize) && !imageOnly) push(`--s ${str(f.stylize)}`);
  if (f.raw) push('--raw');
  if (str(f.chaos)) push(`--c ${str(f.chaos)}`);
  if (str(f.weird) && !imageOnly) push(`--w ${str(f.weird)}`);
  if (str(f.no)) push(`--no ${str(f.no)}`);
  if (str(f.seed)) push(`--seed ${str(f.seed)}`);
  if (f.tile && !refs.edit.length) push('--tile');
  if (str(f.quality) && qualityCompatible(f.version) && arAllowedWithQuality(f.ar, str(f.quality))) {
    push(`--${str(f.quality)}`);
  }
  if (str(f.exp) && expCompatible(f.version)) push(`--exp ${str(f.exp)}`);

  // 版本与模型
  if (str(f.version)) push(`--${normalizeVersion(f.version)}`);

  // 参考图相关（--sw/--sv 与 --p Moodboard 互斥，保 profile 丢权重）
  if (srefAll.length) push(`--sref ${srefAll.join(' ')}`);
  if (srefAll.length && str(f.sw) && !str(f.profile)) push(`--sw ${str(f.sw)}`);
  if (srefAll.length && str(f.sv) && !str(f.profile) && svAllowedIn(f.version).includes(Number(str(f.sv)))) push(`--sv ${str(f.sv)}`);
  if (refs.image.length && str(f.iw)) push(`--iw ${str(f.iw)}`);
  if (refs.edit.length) push(`--edit ${refs.edit.join(' ')}`);

  // 其他
  if (str(f.profile)) push(`--p ${str(f.profile)}`);
  if (str(f.repeat) && Number(f.repeat) > 0) push(`--r ${str(f.repeat)}`);
  if (f.draft) push('--draft');
  if (str(f.speed) && (str(f.speed) !== 'turbo' || turboCompatible(f.version))) push(`--${str(f.speed)}`);
  if (f.stealth) push('--stealth');

  const head = [...refs.image, body].filter(Boolean);
  return [head.join(' '), args.join(' ')].filter(Boolean).join(' ');
}

// 生成随机 seed（0-4294967295）
export function randomSeed() {
  return String(Math.floor(Math.random() * 4294967296));
}

// 表单是否与默认一致（用于"清空"确认提示）
export function isFormPristine(form) {
  return Object.keys(DEFAULT_FORM).every((key) => {
    const a = form?.[key];
    const b = DEFAULT_FORM[key];
    if (Array.isArray(b)) return (Array.isArray(a) ? a : []).length === 0;
    if (b && typeof b === 'object') return Object.keys(a ?? {}).length === 0;
    return (a ?? '') === (b ?? '');
  });
}

// 历史条目的参数摘要 chips（不含提示词主体；与 buildPrompt 互斥规则同步）
export function summarizeForm(form) {
  const f = { ...DEFAULT_FORM, ...(form || {}) };
  const chips = [];
  const styles = Array.isArray(f.styles) ? f.styles : [];
  for (const s of styles.slice(0, 3)) chips.push(`🎨 ${str(s?.name)}`);
  if (styles.length > 3) chips.push(`🎨 +${styles.length - 3}`);
  if (str(f.ar)) chips.push(`--ar ${f.ar}`);
  if (str(f.stylize)) chips.push(`--s ${f.stylize}`);
  if (f.raw) chips.push('--raw');
  if (str(f.chaos)) chips.push(`--c ${f.chaos}`);
  if (str(f.weird)) chips.push(`--w ${f.weird}`);
  if (str(f.no)) chips.push(`--no ${f.no}`);
  if (str(f.seed)) chips.push(`--seed ${f.seed}`);
  if (f.tile) chips.push('--tile');
  if (str(f.quality) && qualityCompatible(f.version) && arAllowedWithQuality(f.ar, str(f.quality))) {
    chips.push(`--${f.quality}`);
  }
  if (str(f.exp) && expCompatible(f.version)) chips.push(`--exp ${f.exp}`);
  if (str(f.version)) chips.push(`--${normalizeVersion(f.version)}`);
  if (str(f.sw) && !str(f.profile)) chips.push(`--sw ${f.sw}`);
  if (str(f.iw)) chips.push(`--iw ${f.iw}`);
  if (f.draft) chips.push('--draft');
  if (str(f.speed) && (str(f.speed) !== 'turbo' || turboCompatible(f.version))) chips.push(`--${f.speed}`);
  if (f.stealth) chips.push('--stealth');
  return chips;
}
