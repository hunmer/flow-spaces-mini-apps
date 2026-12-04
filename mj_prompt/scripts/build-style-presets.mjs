#!/usr/bin/env node
/**
 * 风格预设库数据同步器（增量、不覆盖已审核结果）。
 *
 * 数据流：
 *  1. 拉取最新 https://lumenastrum.github.io/clio-style-preview/styles.json + gallery/manifest.json；
 *  2. 与 data/style-templates.json（审核档案，唯一事实源）按 name 增量合并：
 *     - 档案已有条目：**完全保留**（template/vars/status/note/reviewedAt 均不动，即使上游 prompt 更新也不覆盖）；
 *     - 上游新增条目：status 'pending'、template 占位 '{object}, ' + prompt，等待 AI 审核（subagent 语义审核，不用正则）；
 *     - 上游消失条目：保留在档案不删除。
 *  3. 从档案生成运行时数据：src/presets/stylePresets.js（approved 条目，含 template）+ styleIndex.js。
 *
 * AI 审核管线见 scripts/ai-review-style-templates.mjs（派 subagent 审核 pending 条目后写回档案）。
 * 用法：node scripts/build-style-presets.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://lumenastrum.github.io/clio-style-preview';
const REVIEW_PATH = join(root, 'data', 'style-templates.json');

const [styles, manifest] = await Promise.all([
  (await fetch(`${BASE}/styles.json`)).json(),
  (await fetch(`${BASE}/gallery/manifest.json`)).json(),
]);

const thumbOf = {};
for (const img of manifest.sections.krea2.images) thumbOf[img.style] = img.thumb;

// 读取已有审核档案（唯一事实源）
let prev = { items: [] };
if (existsSync(REVIEW_PATH)) {
  try { prev = JSON.parse(readFileSync(REVIEW_PATH, 'utf8')); } catch { prev = { items: [] }; }
}
const known = new Map((prev.items || []).map((it) => [it.name, it]));

const items = [];
let added = 0;
for (const s of styles) {
  const thumb = thumbOf[s.name];
  if (!s.name || !s.section || !s.prompt || !thumb) throw new Error(`incomplete style entry: ${s.name}`);
  const old = known.get(s.name);
  if (old && old.original) {
    // 已有条目：完全保留，不因上游更新而覆盖
    items.push(old);
    known.delete(s.name);
    continue;
  }
  added++;
  items.push({
    name: s.name,
    section: s.section,
    original: s.prompt,
    template: `{object}, ${s.prompt}`,
    vars: ['object'],
    status: 'pending',
    note: '新增：待 AI 审核（scripts/ai-review-style-templates.mjs）',
    reviewedAt: null,
  });
}
// 上游消失但档案存在的条目：保留
for (const rest of known.values()) items.push(rest);

const cats = {};
for (const it of items) cats[it.section] = (cats[it.section] || 0) + 1;
const esc = (t) => JSON.stringify(t);

// 写审核档案（同步本次拉取后的全量状态）
const shipped = items.filter((it) => it.status === 'approved');
mkdirSync(join(root, 'data'), { recursive: true });
writeFileSync(REVIEW_PATH, JSON.stringify({
  generatedAt: new Date().toISOString(),
  source: `${BASE}/styles.json`,
  rule: '增量同步：已有条目永不覆盖；新增条目 pending 待 AI（subagent 语义）审核；rejected 不进 STYLE_PRESETS',
  counts: {
    total: items.length,
    approved: items.filter((i) => i.status === 'approved').length,
    pending: items.filter((i) => i.status === 'pending').length,
    rejected: items.filter((i) => i.status === 'rejected').length,
    shipped: shipped.length,
  },
  items,
}, null, 2));

// 运行时数据：STYLE_PRESETS（含 template）+ 轻量 STYLE_INDEX
const order = Object.keys(cats);
const lines = [
  '// 由 scripts/build-style-presets.mjs 生成：数据源 https://lumenastrum.github.io/clio-style-preview/',
  `// ${shipped.length} styles / ${order.length} categories, seed ${manifest.seed}, section krea2`,
  `export const GALLERY_BASE = ${esc(`${BASE}/gallery/`)};`,
  `export const STYLE_CATEGORIES = [${order.map(esc).join(', ')}];`,
  'export const STYLE_PRESETS = [',
];
for (const it of shipped) {
  lines.push(
    `  { name: ${esc(it.name)}, section: ${esc(it.section)}, prompt: ${esc(it.original)}, template: ${esc(it.template)}, thumb: ${esc(thumbOf[it.name] || '')} },`,
  );
}
lines.push('];');
const out = `${lines.join('\n')}\n`;
mkdirSync(join(root, 'src', 'presets'), { recursive: true });
writeFileSync(join(root, 'src', 'presets', 'stylePresets.js'), out);

const idxLines = [
  '// 由 scripts/build-style-presets.mjs 生成：轻量风格索引（name + section + vars），供 agent get_form_state 搜索',
  'export const STYLE_INDEX = [',
];
for (const it of shipped) idxLines.push(`  { name: ${esc(it.name)}, section: ${esc(it.section)}, vars: ${JSON.stringify(Array.isArray(it.vars) ? it.vars : ['object'])} },`);
idxLines.push('];');
const idxOut = `${idxLines.join('\n')}\n`;
writeFileSync(join(root, 'src', 'presets', 'styleIndex.js'), idxOut);

console.log(`synced: total ${items.length}, new pending ${added}, shipped ${shipped.length}, cats: ${JSON.stringify(cats)}`);
console.log(`stylePresets.js ${out.length} chars, styleIndex.js ${idxOut.length} chars, review: ${REVIEW_PATH}`);
