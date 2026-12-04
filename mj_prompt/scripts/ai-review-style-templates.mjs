#!/usr/bin/env node
/**
 * AI 审核驱动器：把 style-templates.json 的 pending 条目按分类分片，供 subagent（真 LLM）语义审核。
 *
 * 用法：
 *   node scripts/ai-review-style-templates.mjs split    # 分片：写 data/review-in/<slug>.json（每分类一文件）
 *   node scripts/ai-review-style-templates.mjs collect  # 汇总：合并 data/review-out/*.json 写回档案（status/template/vars/note/reviewedAt），
 *                                                        # 未产出的分类保持 pending，不覆盖已有 reviewedAt 条目
 *
 * 审核标准见 data/review-in/README.md（由 split 生成）。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const REVIEW_PATH = join(root, 'data', 'style-templates.json');
const IN_DIR = join(root, 'data', 'review-in');
const OUT_DIR = join(root, 'data', 'review-out');
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

const GUIDE = `# 风格模板审核指南（subagent）

输入文件：与本文件同目录的 <slug>.json —— { category, items: [{ name, original }] }，original 是风格的纯文字描述（prose）。

任务：逐条语义审核，判断 original 里是否硬编码了「主体」内容（会强加给用户生成图的主体）：
- 人物指代：a woman / her tiny body / the man himself 等
- 特定主体/场景叙事：a cozy bedroom / the city of Paris / a red sports car 等

判定与产出（每条输入必须对应一条输出，name 原样）：
1. **纯风格描述**（绝大多数）：template = "{object}, " + original，vars = ["object"]，status = "approved"，note = "纯风格描述，前置 {object}"。
2. **含硬编码主体**：把主体片段替换为语义化变量占位符（小写英文单词，如 {object} / {scene}），模板仍需以 {object}（或等价主变量）开头承接用户主体；其余文字保持原样。vars 列出全部变量。status = "approved"，note = "硬编码主体已参数化：<被替换的原片段> → <变量>"。
3. **完全不是风格描述**（原文只是某张图的完整 prompt，无风格信息）：status = "rejected"，note 说明原因，template 留原样。

输出文件：data/review-out/<同slug>.json —— { category, items: [{ name, template, vars, status, note }] }，合法 JSON（UTF-8，注意引号转义）。

纪律：不改写未涉及主体的文字（保留原文拼写/大小写/标点）；不新增/删除条目；不确定时按 1 处理并在 note 标注 "存疑"。
`;

const mode = process.argv[2];
const data = JSON.parse(readFileSync(REVIEW_PATH, 'utf8'));

if (mode === 'split') {
  mkdirSync(IN_DIR, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(IN_DIR, 'README.md'), GUIDE);
  const pending = data.items.filter((it) => it.status === 'pending');
  const byCat = new Map();
  for (const it of pending) {
    if (!byCat.has(it.section)) byCat.set(it.section, []);
    byCat.get(it.section).push({ name: it.name, original: it.original });
  }
  for (const [cat, items] of byCat) {
    const f = join(IN_DIR, `${slug(cat)}.json`);
    writeFileSync(f, JSON.stringify({ category: cat, items }, null, 2));
    console.log(`${cat} -> ${items.length} 条 -> ${f}`);
  }
  console.log(`共 ${pending.length} 条 pending，${byCat.size} 个分类待审`);
} else if (mode === 'collect') {
  const now = new Date().toISOString();
  const reviewed = new Map();
  const files = existsSync(OUT_DIR) ? readdirSync(OUT_DIR).filter((f) => f.endsWith('.json')) : [];
  for (const f of files) {
    try {
      const out = JSON.parse(readFileSync(join(OUT_DIR, f), 'utf8'));
      for (const it of out.items || []) {
        if (it && it.name && it.template) reviewed.set(it.name, it);
      }
    } catch (e) { console.warn(`skip bad output ${f}: ${e.message}`); }
  }
  let merged = 0;
  for (const it of data.items) {
    if (it.status !== 'pending') continue;
    const r = reviewed.get(it.name);
    if (!r) continue;
    it.template = String(r.template);
    it.vars = Array.isArray(r.vars) && r.vars.length ? r.vars.map(String) : ['object'];
    if (r.status === 'approved' || r.status === 'rejected') it.status = r.status;
    it.note = String(r.note || 'AI 审核');
    it.reviewedAt = now;
    merged++;
  }
  writeFileSync(REVIEW_PATH, JSON.stringify({ ...data, reviewedAt: now }, null, 2));
  const still = data.items.filter((i) => i.status === 'pending').length;
  console.log(`merged ${merged} 条（来自 ${files.length} 个输出文件），剩余 pending ${still}`);
} else {
  console.log('用法: node scripts/ai-review-style-templates.mjs split|collect');
}
