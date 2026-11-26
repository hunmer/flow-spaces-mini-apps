# Universal LPC Spritesheet Character Generator（vendored 精简版）

上游：https://github.com/liberatedpixelcup/Universal-LPC-Spritesheet-Character-Generator
来源 commit：04140673ec02906f8233523639733c83690df750（浅克隆）

## 本目录内容

自研精简版角色工坊（不复用上游 Mithril UI），仅取上游的**素材库与数据**：

- `index.html` — 自研单文件工坊（面包屑选件 / 体型 / 肤色调色 / 动画预览 / zPos 图层叠加合成 / 导出 PNG / postMessage 回传画布）
- `assets/item-metadata-Dsv7kCpD.js` — 657 个部件条目（名称/路径/动画/调色板声明），上游 Vite 构建产物
- `assets/layers-metadata-BtQjEo6A.js` — 每部件各 layer 的 zPos 与体型目录映射，上游构建产物
- `assets/palette-metadata-BXTIzKrQ.js` — LPC 调色板（6 档色阶 hex），上游构建产物
- `assets/variants-map.js` — 125 个 png 变体 item 元数据（`node tools/scan-variants.mjs` 扫描 spritesheets 生成：这些 item 的动画 png 在变体子目录下，如 buckles/walk/{bronze,gold,iron,silver}.png）
- `assets/rolldown-runtime-COiEfhsA.js` — 上述 metadata 的运行时依赖
- `spritesheets/` — 部件 PNG 库（368M，按 `<分类>/<部件>/<体型>/<动画>.png` 组织，运行时按需 fetch）
- `LICENSE` — LPC 素材协议（CC/GPL，使用产出需署名）

## 构建/再生成方式

metadata 三个 js 由上游 `npx vite build` 产出（commit 见上）；如上游更新需重新构建后替换同名文件，并同步 index.html 里的哈希文件名。
variants-map.js 重生成：spritesheets 有变动时跑 `node tools/scan-variants.mjs`（扫 LAYERS×动画×体型目录的变体子目录，取交集为 options）。

## 集成协议（iframe → 父 postMessage，targetOrigin '*'）

- `lpc-workshop:ready { width, height }`
- `lpc-workshop:export { dataUrl, width, height }` — 完整精灵表 PNG（全部动画纵拼，宽=最大动画宽）
