// 扫描 spritesheets 生成变体元数据 assets/variants-map.js
// 用法：node tools/scan-variants.mjs
// 背景：部分 item 的动画不是单 png（walk.png），而是变体目录（walk/bronze.png|gold.png|...）
// 产物 VARIANTS = { [itemKey]: { default, options[] } }——options 为各动画×各体型目录变体集的交集
import { readdirSync, existsSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ITEMS = (await import(pathToFileURL(join(root, 'assets/item-metadata-Dsv7kCpD.js')).href)).t.itemMetadata;
const LAYERS = (await import(pathToFileURL(join(root, 'assets/layers-metadata-BtQjEo6A.js')).href)).t.itemLayers;
const SPR = join(root, 'spritesheets');

const BODY_ANIMS = ITEMS.body.animations;
const VARIANTS = {};

for (const [key, lay] of Object.entries(LAYERS)) {
  const anims = ITEMS[key]?.animations || BODY_ANIMS;
  const sets = []; // 每个 (dir,anim) 的变体集合
  for (const l of Object.values(lay)) {
    for (const [bt, dir] of Object.entries(l)) {
      if (bt === 'zPos' || typeof dir !== 'string') continue;
      const d = join(SPR, dir);
      for (const a of anims) {
        if (existsSync(join(d, a + '.png'))) continue; // 单 png 正常
        const vd = join(d, a);
        if (!existsSync(vd) || !statSync(vd).isDirectory()) continue;
        const pngs = readdirSync(vd).filter((f) => f.endsWith('.png')).map((f) => f.replace(/\.png$/, ''));
        if (pngs.length) sets.push(new Set(pngs));
      }
    }
  }
  if (!sets.length) continue;
  // 交集：保证任一动画/体型下都可用
  let common = null;
  for (const s of sets) {
    if (common === null) common = new Set(s);
    else common = new Set([...common].filter((x) => s.has(x)));
  }
  const options = [...(common || new Set())].sort();
  if (!options.length) continue;
  // 默认变体：与 item 名（去后缀）匹配者，否则首个
  const shortName = key.split('_').pop();
  const def = options.find((o) => o === shortName) || options.find((o) => o.includes(shortName)) || options[0];
  VARIANTS[key] = { default: def, options };
}

const body = '// 自动生成：node tools/scan-variants.mjs（扫描动画变体目录）\n'
  + '// 记录 png 按变体组织的 item：路径 = LAYERS 目录 + 动画 + /变体名.png\n'
  + 'export const VARIANTS = ' + JSON.stringify(VARIANTS, null, 0) + ';\n';
writeFileSync(join(root, 'assets/variants-map.js'), body);
console.log('items with variants:', Object.keys(VARIANTS).length, '->', 'assets/variants-map.js', body.length, 'bytes');
