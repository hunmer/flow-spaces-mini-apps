// 语法自检：用宿主 typescript 解析 JSX/JS 文件，报告语法错误（不含类型检查）。
// 用法：node scripts/check-syntax.mjs <file...>
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
let ts;
try {
  // macOS/Linux：脚本在 packages/server/flow-spaces-data/mini-apps/<app>/scripts/，
  // 上溯 4 级到 packages/server/，再上 1 级到 monorepo 根
  ts = require('../../../../node_modules/typescript');
} catch {
  try {
    ts = require('../../../../../apps/web/node_modules/typescript');
  } catch {
    // Windows 旧路径回退
    ts = require('E:/flow_spaces/apps/web/node_modules/typescript');
  }
}

let bad = 0;
for (const file of process.argv.slice(2)) {
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JSX);
  const diags = sf.parseDiagnostics || [];
  if (diags.length) {
    bad++;
    for (const d of diags.slice(0, 5)) {
      const { line, character } = sf.getLineAndCharacterOfPosition(d.start);
      const msg = ts.flattenDiagnosticMessageText(d.messageText, ' ');
      console.error(`${file}:${line + 1}:${character + 1} ${msg}`);
    }
  } else {
    console.log(`OK ${file}`);
  }
}
process.exitCode = bad ? 1 : 0;
