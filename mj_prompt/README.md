# MJ 提示词工坊 (mj_prompt)

快速填写 Midjourney 参数表单、一键复制完整提示词的 Mini App。

## 功能

- **参数表单**：核心参数（--ar/--s/--raw/--c/--w/--no/--seed/--tile/--hd/--exp）、版本与模型（--v/--niji）、参考参数（--sref/--sw/--sv/--iw/--edit）、其他参数（--p/--r/--draft/--fast/--stealth）全覆盖，参数自动按官方语法拼到提示词末尾（`--参数 值`），未填写的参数不会输出。
- **一键复制**：拼装结果实时预览，点击复制到剪贴板（走宿主剪贴板 API，HTTP 环境同样可用）。
- **参考图转公网**：本地图片经「批量上传文件」工作流（腾讯云 COS）转存为公网 URL。每张图可选用途：
  - 图片提示（前置）→ URL 拼在提示词最前，可配 `--iw`
  - 风格参考 → `--sref`，可配 `--sw` / `--sv`
  - 编辑 → `--edit`（最多 4 张）
  - 也支持直接粘贴公网 URL 作为参考，或在表单里手填 sref（URL / 数字代码 / random）。
- **复制历史**：每次一键复制自动记录（按完整提示词去重，最新在前），点击条目可重新复制，"应用到表单"一键回填全部参数与参考图。
- **收藏**：历史条目点 ★ 收藏，收藏页单独汇总常用提示词。
- **风格预设库**：内置 414 个风格预设（同种子预览图 + 完整风格描述），来自 [Clio Style Preview](https://lumenastrum.github.io/clio-style-preview/gallery/)。按分类（Anime / Photography / 3D Render / Painting 等 10 类）或名称搜索浏览，点击缩略图多选后「应用到表单」，风格描述自动以逗号接在提示词主体尾部；卡片上的复制按钮可单独复制风格描述。已选风格以 chips 显示在主体下方，可单独移除，随草稿/历史一起保存。
- **模板变量**：每个风格经 AI 语义审核生成模板（默认 `{object}, <风格描述>`；含硬编码主体的模板将其参数化为 `{object}`/`{scene}` 等变量，如 Troll Face、Dutch Angle Photography）。选择含变量的风格（或在主体里手写 `{xxx}`）后，主体下方出现「模板变量」表单，填写后实时替换进最终提示词；未填的变量自动清理不留空段。
- **草稿自动保存**：表单与参考图自动存草稿，重开不丢。
- **AI 提示词管家**：内置聊天 agent「提示词管家」，用自然语言描述需求（如"来一张赛博朋克城市夜景，16:9，水彩风格"），AI 通过工具把结构化参数 JSON 直接应用到左侧表单；会先读取当前表单状态、搜索风格库（414 个预设按名匹配，编造的名字会被忽略并回告），支持一次填多个字段与参考图 URL。

## 使用

1. 左侧表单填写提示词与参数；
2. 需要参考图时在「参考图」区上传本地文件（自动上传到 server 后点「一键转公网」）或粘贴公网 URL，并选择用途；
3. 右侧预览最终提示词，点击「一键复制」粘贴到 Midjourney；
4. 在「历史 / 收藏」标签页管理历史记录。

## 设置

- **转存工作流**：默认使用工作流 `c6730a9e-4ca1-43c7-a46d-121c7b55df7d`（批量上传文件，输入 `{urls: [本机路径或URL]}`，输出 `{urls: [公网URL]}`）。可在设置中更换为同签名的自定义工作流。

## 数据

- 历史与设置存于 mini app configs（`history.json` / `settings.json`），跨端同步；
- 当前表单快照存于 configs（`current-form.json`，随草稿防抖更新），供 agent 读取；
- 草稿存于用户设置（`mjPromptDraft:v1`），仅本机。

## 技术说明

- Agent 接线（`manifest.json` 的 `enableAgents` + `agents[0]`）：
  - `src/api.js`（项目 API，server 沙箱加载）：`apply_form` 白名单 22 字段 + styles（按 `src/presets/styleIndex.js` 校验风格名，未命中忽略并经 `ignoredStyles` 回告 AI）+ references（http/https URL，≤8），经 `ctx.broadcast('mjApp.applyForm')` 通知前端；`get_form_state` 返回当前表单 + 风格分类 + `styleQuery` 模糊搜索（≤30 名）。
  - `src/tools.js`：两个工具的 JSON Schema 描述，注入 agent 的 function tools。
  - `src/index.jsx`：`AS.onTaskEvent` 监听 `mjApp.applyForm`，styles 按名补全完整预设后合并表单、追加 `kind:'url'` 参考图条目，toast 提示。

- 参数拼装：`src/utils/params.js` 的 `buildPrompt(form, references)`，显式填写才输出；`--sw/--sv` 仅在存在 sref 时输出，`--iw` 仅在存在前置图片时输出；
- 转存：`src/utils/upload.js` 调用 `@flow-spaces/builtin` 插件的 `execute_workflow_sync`，同步等待工作流完成并按序回填公网 URL；
- `--oref/--ow` 仅 V7 有效、`--cref/--cw` 已淘汰，表单不再提供；
- 风格预设数据：`src/presets/stylePresets.js` 与 `src/presets/styleIndex.js` 由 `node scripts/build-style-presets.mjs` 生成（增量同步 clio-style-preview 上游；审核档案 `data/style-templates.json` 中已有条目**永不覆盖**，新增条目标 pending 待审），可随时重跑。目录不可命名为 `data/`（商店索引会跳过该目录）——运行时数据档案放在 `data/` 是有意为之且不参与分发。
- 风格审核管线：`node scripts/ai-review-style-templates.mjs split` 把 pending 条目按分类分片到 `data/review-in/`，派 subagent（真 LLM 语义审核，指南见 `data/review-in/README.md`）产出 `data/review-out/`，再 `collect` 合并回档案（写 template/vars/status/note/reviewedAt），最后重跑生成器出库 approved 条目。禁止用正则做主体判定。
