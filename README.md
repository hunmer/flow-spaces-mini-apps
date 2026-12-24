# flow-spaces-mini-apps

[Flow Spaces](https://github.com/hunmer/flow_spaces) Mini App 模板仓库（Agent Store 内容源）。

每个子目录是一个 mini-app 项目：`manifest.json` + `src/` + `README.md`。**源目录即商店内容**——客户端按各应用 `files.json` 里的文件级 md5 清单（安装时按需读取）增量安装（server 对比本地文件按需下载），无 zip 打包环节。

## 构建

```bash
node generate-index.mjs   # 或 pnpm build
```

`generate-index.mjs` 扫描所有 app 目录生成 `index.json`：

- 索引条目仅含展示信息、整体 `md5` 与 `hasDevelopment`，不携带文件清单
- 各应用的 `files.json` 含元数据、`files: [{ path, md5 }]` 与可选 `development`，路径相对 app 根；生成文件自身不入清单
- `icon.png` / `avatar.png`（若存在）直指为 `iconUrl`；emoji 图标走 `manifest.icon`
- `README.md` 存在时 `hasIntro: true`，商店详情页直接读 `mini-app/{id}/README.md`

## 导出离线 ZIP

在仓库根目录运行，依赖 Git 和 Python 3.8+。

```bash
pnpm zip                       # 默认 ai_image_video
python pack-miniapp.py ai_music # 指定应用 ID
```

脚本读取当前分支最新提交，输出到 `exports/<应用 ID>-<版本>.zip`，同版本会覆盖。未提交的修改不会进入 ZIP。

导入包只包含精简的 `manifest.json`、`src/` 下允许的源码和静态资源、应用图标及封面等图片。保留工作流依赖和内置助手指令，移除个人助手绑定。不打包运行数据、用户配置、聊天记录、构建缓存或开发文档。分享前请确认已提交的源码、图片及助手指令中没有手写密钥或私人内容。

## 新增 mini-app 模板

1. 新建目录：`manifest.json`（name/description/version/type/icon…）+ `src/` 源码 + `README.md`（可选，会作为商店介绍）
2. 跑 `pnpm build` 重新生成索引，提交目录、各应用 `files.json` 与 `index.json`、`checksums.json`

注：`*/data/`、`*/configs/` 是本地运行时数据（已 gitignore），不入清单发布。

## 外部 GitHub Mini App

独立仓库的应用单独登记在 `external-apps.json`，无需复制到本仓库：

```json
[
  {
    "id": "game-asset-canvas",
    "repository": "https://github.com/hunmer/game-asset-canvas",
    "branch": "main"
  }
]
```

`branch` 可省略，默认为 `main`。`id` 与独立仓库 `manifest.json` 的 ID 一致。商店会合并 `index.json` 与此列表，从外部仓库的 `manifest.json` 读取展示信息，安装时再读取 `files.json` 清单，README、图标、源码及 dist 均从外部仓库读取。更新检查使用该仓库的 `checksums.json`。

新增或调整外部应用只需修改并发布 `external-apps.json`，无需重新生成内部应用索引。外部仓库仍需发布 `manifest.json`、`files.json`、`checksums.json` 及清单引用的文件。同 ID 时外部配置优先。

外部注册项可选 `iconUrl`、`coverUrl`、`hasIntro`、`hasDevelopment`，用于声明图标、封面、README 及开发版入口；整体 MD5 读取外部仓库的 `checksums.json`，展示时不拉取 `files.json`。

服务端直接使用商店目录时，将本地注册信息写入 `runtime-index.json`（自动忽略），商店 `index.json` 始终由构建脚本维护，避免启动时丢失 `iconUrl`、`coverUrl` 等展示字段。
