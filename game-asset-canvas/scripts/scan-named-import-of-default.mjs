// 扫描 src（不含 vendor）中的相对路径具名导入 { X } from './path'，
// 若目标文件只以 `export default X`（或 export { X as default }）导出 X、且没有任何 `export const/let/function/class X` 或 `export { X }` 具名导出，
// 则报告为疑似 bug（运行时会取到 undefined，报 "is not a function / is not defined"）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const exts = ['', '.js', '.jsx', '.ts', '.tsx', '/index.js', '/index.jsx'];
const files = [];
const walk = (dir) => {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'vendor' || ent.name === 'node_modules' || ent.name.startsWith('.')) continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p);
    else if (/\.(js|jsx|mjs)$/.test(ent.name) && !/\.test\./.test(ent.name)) files.push(p);
  }
};
walk(root);

const resolveRel = (fromFile, spec) => {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const ext of exts) {
    const cand = base + ext;
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  }
  return null;
};

const namedExportRe = (name) => new RegExp(
  `export\\s+(?:const|let|var|function|class|async\\s+function)\\s+${name}\\b|export\\s*\\{[^}]*\\b${name}\\b[^}]*\\}`,
);
const hits = [];
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const re = /import\s*\{([^}]+)\}\s*from\s*['"](\.[^'"]+)['"]/g;
  let m;
  while ((m = re.exec(src))) {
    const names = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
    const target = resolveRel(file, m[2]);
    if (!target) continue;
    const tsrc = fs.readFileSync(target, 'utf8');
    for (const name of names) {
      const isDefault = new RegExp(`export\\s+default\\s+(?:async\\s+)?(?:function|class|const|let|var)?\\s*${name}\\b|export\\s*\\{[^}]*\\b${name}\\s+as\\s+default\\b`).test(tsrc);
      const hasNamed = namedExportRe(name).test(tsrc);
      if (isDefault && !hasNamed) {
        const line = src.slice(0, m.index).split('\n').length;
        hits.push(`${path.relative(root, file)}:${line}  import { ${name} } from '${m[2]}'  → 目标仅 export default ${name}`);
      }
    }
  }
}
if (hits.length) {
  console.log(`疑似「具名导入默认导出」${hits.length} 处：`);
  for (const h of hits) console.log('  ' + h);
  process.exitCode = 2;
} else {
  console.log(`OK：扫描 ${files.length} 个文件，未发现具名导入默认导出的情况`);
}
