# flow-spaces-mini-apps

[Flow Spaces](https://github.com/hunmer/flow_spaces) Mini App 模板仓库（Agent Store 内容源）。

每个子目录是一个 mini-app 项目：`manifest.json` + `src/` + 图标资产。

## 构建

```bash
node pack-mini-apps.mjs && node generate-index.mjs   # 或 pnpm build
```

- `pack-mini-apps.mjs`：把每个项目目录打包为根下 `<id>.zip`（manifest 合并元数据、剔除内部字段与 agents 种子防泄密；`README.md` 自动变成 `intro/<id>.md`；vendor `spritesheets/` 生成物不打包）
- `generate-index.mjs`：扫描 zip 生成 `index.json` + 提取 `icons/<id>.png`

## 新增 mini-app 模板

1. 新建目录：`manifest.json`（name/description/version/type/icon…）+ `src/` 源码 + `README.md`（可选，会作为商店介绍）
2. 跑 `pnpm build` 重新打包并生成索引，提交 zip 与索引产物

注：`*/data/`、`*/configs/` 是本地运行时数据（已 gitignore），不参与打包发布。
