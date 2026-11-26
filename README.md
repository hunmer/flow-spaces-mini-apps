# flow-spaces-mini-apps

[Flow Spaces](https://github.com/hunmer/flow_spaces) Mini App 模板仓库（Agent Store 内容源）。

每个子目录是一个 mini-app 项目：`manifest.json` + `src/` + `README.md`。**源目录即商店内容**——客户端按 `index.json` 里的文件级 md5 清单增量安装（server 对比本地文件按需下载），无 zip 打包环节。

## 构建

```bash
node generate-index.mjs   # 或 pnpm build
```

`generate-index.mjs` 扫描所有 app 目录生成 `index.json`：

- 每个条目含 `files: [{ path, md5 }]`（相对 app 根的文件清单）与整体 `md5`（聚合校验值）
- `icon.png` / `avatar.png`（若存在）直指为 `iconUrl`；emoji 图标走 `manifest.icon`
- `README.md` 存在时 `hasIntro: true`，商店详情页直接读 `mini-app/{id}/README.md`

## 新增 mini-app 模板

1. 新建目录：`manifest.json`（name/description/version/type/icon…）+ `src/` 源码 + `README.md`（可选，会作为商店介绍）
2. 跑 `pnpm build` 重新生成索引，提交目录与 `index.json`

注：`*/data/`、`*/configs/` 是本地运行时数据（已 gitignore），不入清单发布。
