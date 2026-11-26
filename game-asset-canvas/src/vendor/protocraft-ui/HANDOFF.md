# ProtoCraft-UI 交接文档

> 更新：2026-11-21 · 本文档供后续会话/新成员快速接手，内容基于历次改造轮次的完成状态。

## 1. 项目背景

`protocraft-ui` 是 Flow Spaces 平台「UI 原型节点」内嵌的**无构建、纯原生 JS 的 SVG 原型编辑器**，以 iframe 形式被宿主 React 应用加载：

- **iframe 侧（本目录）**：`index.html` + `js/01..16` 编号模块，无依赖、无打包，改完刷新即生效。
- **宿主侧（React，本 mini-app 的 React 壳）**：
  - `src/components/UiPrototypeDialog.jsx`（相对 mini-app 根 `packages/server/flow-spaces-data/mini-apps/game-asset-canvas/`）—— 对话框壳，负责 postMessage 桥、图片上传、AI 识别调用、生成表单。
  - `src/components/nodes/UiPrototypeNode.jsx` —— 画布节点，管理 `protoData`/`uiImages`/`uiGenPending`。
- 路径约定：`packages/server/flow-spaces-data/mini-apps/game-asset-canvas/src/vendor/protocraft-ui/`。

## 2. 模块速查（js/ 目录）

| 文件 | 职责 |
|---|---|
| 01-constants.js | 组件规格 `UI_COMPONENTS`（含 defaults/icon SVG）、色板、`ITEM_SLOT_EMOJIS`/`ITEM_SLOT_EMOJI_KEYS`、工具提示 |
| 02-state.js | 全局 state 与 dom 表（getElementById 缓存） |
| 05-canvas.js | 画布/视口/缩放 |
| 06-elements.js | 元素工厂 `createComponentElement`/`createShapeElement`（defaults 自动合并） |
| 07a-render.js | SVG 渲染所有 case + `measureTextWidth`/`fitMainFont`/`fitSingleLine`/`wrapTextLine`/`layoutMainLines` 文本防溢出体系 |
| 07b-render.js | `renderAnnotationToSvg`/`renderCanvas`/`renderOverlay`/选择工具栏/缩放与多边形顶点手柄 |
| 08-panels.js | 右侧属性面板（inspector）+ bindLive 绑定 |
| 09-layers.js | 图层面板 |
| 10-events.js | 画布交互（选中/拖拽/resize/polygon 顶点编辑/双击内联编辑白名单） |
| 12-toolbar.js | 底部工具栏（左 undo/redo、中工具组、AI 生成菜单 `#btn-ai-gen`/`#ai-gen-menu`、右缩放组） |
| 13a-pages.js | `PAGE_PRESETS` 页面预设数据（10 个预设各自的 build()） |
| 13b-pages.js | 页面切换/新增（`addPage(presetId,{parentId})` 支持子页，`addChildPage()` 在当前页下建空白子页）/删除（级联删后代，活动页被删退回父页）/重命名 + 参考图上传与 AI 识别 |
| 13c-pages.js | 页面列表（仅顶级页，含「+N子页」后缀）/子页面缩略图条/UI 图操作（下载/导入/编辑/对比/刷新=重开图生图表单预填该图参数）/生成选项对话框/`buildPageJsonPrompt`/文生 UI（`openTextUiDialog`→`runTextToUi`：建占位子页面→AI 结果落子页→自动进入；生成中取消/失败重试/✕ 删除，`removeTextUiChildPage`） |
| 15-host-bridge.js | postMessage 协议 + 工程序列化 `exportProjectData`/`importProjectData` |
| 16-app.js | 启动装配 |

## 3. 已完成的主要能力（按轮次累积）

1. **9 个游戏组件预设**：hpbar/progressbar/slider/radio/select/dialog/itemslot/tabbar/chatbubble，后加 countbadge（数量角标）、polygon（多边形形状）。
2. **新建页面对话框**：空白页 + 从参考图新建 + 10 个页面预设（主菜单/战斗HUD/背包/剧情/设置/结算/登录/商店/抽卡/任务，均 1280×720 深色，各自 build()）。
3. **工具栏重排**：undo/redo 移底部左侧，缩放组移右侧。
4. **参考图转页面**：上传→宿主上传图片→新页面绑定 `refImage:{url,name,w,h}`→右侧栏参考图卡（重新上传/识别/移除）→BBox AI 识别→元素落格。
5. **AI 识别映射**：`BBOX_TYPE_MAP` + polygon 支持 + countbadge 语义优先 + itemslot emoji 图标自动匹配（`ITEM_SLOT_EMOJI_KEYS`，英文词边界）。
6. **子页面模型**：page 增可选 `parentId`（可任意嵌套）；左侧列表只显示顶级页（删除顶级页级联删后代）；顶部缩略图条=「父页返回卡（在子页时）+ 活动页原型卡 + 当前页的子页面卡（进入编辑/✕ 删除/文生占位态）+ 当前页 AI 图 + 生成中占位 + 加号（新增空白子页）」；AI 图带 `pageId` 归属页面。
7. **生成选项对话框**：点「+」先弹 #modal-gen-opts（是否带标注/是否带 JSON 布局提示词，localStorage 记忆布局选择）。
8. **文本体系**：text 组件方向（横/竖）+ 对齐（左/中/右）+ 整体垂直居中；全组件文本防溢出三重防线（缩字号→折行→裁断 `…`）；avatar 全文本缩放填满 + 副文本两行布局。
9. **标注人工化**：徽章标注大小随元素自适应；AI 不再写画布标注（只写 `description` 说明字段）；「编号」输入移除。
10. **itemslot 图标**：默认空格子；右侧面板 24 个 emoji 预设网格 + 「无」清除；emoji 随格子缩放。

## 4. 关键数据模型

- 页面：`{id,name,canvasW,canvasH,canvasBg,ratioPreset,refImage?,elements[]}`（v2 工程，15-host-bridge 序列化）。
- 元素通用：`{id,type,x,y,w,h,text?,description?,annotation?{text,color},aiDetected?,icon?(itemslot),direction?(text),textAlign?,points?(polygon),subtext?(avatar)}`。
- UI 图：`{id,url,pageId}`；生成 pending：`{...,pageId}`。

## 5. 宿主桥协议（15-host-bridge.js）

- iframe→父：`ready`/`state`/`exports`/`export-failed`/`request-image-edit{image,pageId,pageName,w,h,prompt}`/`request-cancel-generate`/`delete-ui-image`/`request-regenerate-ui-image`/`request-ref-image-upload`/`request-ui-analyze`/`request-text-to-ui{requestId,pageId,text,canvasW,canvasH}`。
- 父→iframe：`init`/`ui-images`/`request-export`/`ref-image-uploaded`/`ui-analysis`/`text-ui-result`。
- 识别链路：iframe 发 `request-ui-analyze` → 宿主 Dialog 用 `settings.bboxAgentConfigId` 调 `AS.callPluginTool(BUILTIN_PLUGIN,'agent_run',{prompt,agentConfigId,permissionMode:'bypassPermissions',images:[dataUrl],maxTokens:16384})` → `extractJsonFromText` → 回 `ui-analysis`。
- 文生 UI 链路：底部工具栏「AI 生成 → 文生 UI」→ iframe `request-text-to-ui`（300s 超时）→ 宿主 Dialog 用 `settings.uiTextAgentConfigId` 纯文本 `agent_run`（prompt = uiTextUserPrompt 模板+画布尺寸+需求描述，maxTokens:16384）→ `extractJsonFromText` → 回 `text-ui-result` → iframe `applyUiAnalysisToPage` 落成当前页组件（schema 同识别链路，坐标=画布像素 1:1）。
- 生成链路：`request-image-edit` 携带 `prompt`（`buildPageJsonPrompt` 的 JSON 骨架或空）→ 宿主 NodeFormDialog（`formPageIdRef` 记 pageId）→ onGenerateImage。

## 6. 验证方式

- iframe JS：`node --check js/*.js`。
- 宿主 JSX：`node -e` 调 esbuild `transformSync(loader:'jsx')`（esbuild 在 `E:/flow_spaces/node_modules/.pnpm/esbuild@0.28.2/node_modules/esbuild`；apps/web 无 .bin/esbuild）。
- 宿主改动需重编/刷新 mini-app 壳；vendor 改动刷新 iframe 即可。

## 7. 已知坑（必读）

- edit/ops 工具字符串字面传递：显示层会把 `\w` 显示成 `\\w`——`old_string` 必须按 `sed -n | cat -A` 看到的真实字节写。
- python 批量替换前先 `sed -n` 校准行号与 case 归属，`assert count==1` 防错配；数组体内不能插 `const`（曾在 01-constants.js 踩过两次）。
- `renderInspector()` 重建 DOM 会丢输入焦点，输入类用 `bindLive`，按钮类才用重建。

## 8. 待办与后续优化（未做）

- itemslot：emoji 关键词表再扩（技能/符文类），或让 BBox AI 返回 JSON 直接带 emoji 字段。
- badge（标签徽章）如需数字限制，加同款清洗。
- avatar 副文本颜色固定 `#64748B`，可放开为面板字段。
- 格子型组件（tabs/tabbar/navbar 菜单）文本仍单行裁断，换行需改网格布局。
- 宿主 `UiPrototypeDialog.jsx` 曾被外部演进（agent_run 直调替代 runAgentVisionText），改前先读当前文件。

## 9. 建议技能（下一会话）

- `dsh-agent-team`：若要用 sub-agent 团队并行改宿主/iframe 两侧。
- `ego-browser`：需要浏览器实测 UI 效果时。
- 无需其他特殊技能；常规 edit + node --check 即可覆盖绝大部分迭代。

## 10. 相关文件索引

- 宿主对话框：`src/components/UiPrototypeDialog.jsx`（mini-app 根相对路径）
- 宿主节点：`src/components/nodes/UiPrototypeNode.jsx`
- 设置项：`settings.bboxAgentConfigId` 等（settings 注入，见 Dialog 内 `useSettings`）

> 注意：BBox 提示词 `BBOX_AI_SYSTEM_PROMPT` 曾在 `apps/web/src/utils/constants.js`（Flow Spaces 主应用），本 mini-app 壳通过 import/注入使用——改提示词前先 grep 确认实际引用位置。
