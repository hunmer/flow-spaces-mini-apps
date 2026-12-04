const fs = require('fs');
const SRC = 'E:/flow-spaces-mini-apps/mj_prompt/data/review-in/3d-render.json';
const OUT_DIR = 'E:/flow-spaces-mini-apps/mj_prompt/data/review-out';
const OUT = OUT_DIR + '/3d-render.json';

const data = JSON.parse(fs.readFileSync(SRC, 'utf8'));

// 情况2：含硬编码主体，主体片段替换为变量（其余文字一字不改）
const REPL = [
  {
    name: 'Collectible Figure',
    find: 'action subject',
    repl: '{object}',
    note: '硬编码主体已参数化：action subject → {object}（主变量位于句首主语位置，承接用户主体）',
  },
  {
    name: 'Plastic Arts Sculpture',
    find: 'A synthetic figure',
    repl: 'A synthetic {object}',
    note: '硬编码主体已参数化：figure → {object}，保留 synthetic 材质修饰（主变量位于句首主语位置，承接用户主体）',
  },
];

fs.mkdirSync(OUT_DIR, { recursive: true });

const items = data.items.map((it) => {
  const r = REPL.find((x) => x.name === it.name);
  if (r) {
    const count = it.original.split(r.find).length - 1;
    if (count !== 1) throw new Error('pattern count=' + count + ' for ' + it.name);
    const template = it.original.replace(r.find, r.repl);
    if (template === it.original) throw new Error('no replacement for ' + it.name);
    return { name: it.name, template, vars: ['object'], status: 'approved', note: r.note };
  }
  return {
    name: it.name,
    template: '{object}, ' + it.original,
    vars: ['object'],
    status: 'approved',
    note: '纯风格描述，前置 {object}',
  };
});

const out = { category: data.category, items };
fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8');

const stat = {
  total: items.length,
  approved: items.filter((i) => i.status === 'approved').length,
  rejected: items.filter((i) => i.status === 'rejected').length,
  param: REPL.filter((r) => items.some((i) => i.name === r.name && i.note.includes('参数化'))).length,
};
console.log(JSON.stringify(stat));
