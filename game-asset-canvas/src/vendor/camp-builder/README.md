# camp-builder 场景搭建器（game-asset-canvas 画布节点子应用）

「生成场景并拆分出建筑、自由摆放」的 2D 场景搭建工具。从 `C:\Users\Administrator\.gemini\antigravity\scratch\camp-builder`（511 行单文件 HTML 原型，森林营地 demo）迁移为 **Vite + React 独立工程**，构建产物 `dist/` 由宿主 `CampBuilderDialog.jsx` 以 iframe 加载（`/api/mini-apps/game-asset-canvas/src/file/vendor/camp-builder/dist/index.html`）。

原营地内容降级为内置「示例工作区」之一；工具本身面向任意场景。

## 功能

- **多工作区**：顶栏工作区按钮弹出选择器（切换 / 新建 / 重命名 / 删除，最后一个不可删）；每个工作区独立持有 参考图 + 地图 + 素材库 + 摆放 + 区域。存档 v2：`{version:2, activeId, workspaces:[{id,name,sceneImage,map,assets,objects,regions}]}`。
- **底部工具条**：顶栏仅保留 工作区切换 + 关闭；全部工具（选择/绘制、显示开关、适应+缩放、导出场景/存档/导入、清空摆放、帮助）常驻画布底部（ToolDock，protocraft 同款方案）。显示开关三枚 checkbox 为自绘方块样式（区域/锚点/参考图视觉统一）。
- **摆放**：素材面板拖放 / 点击摆放精灵；卡片悬停 ✕ 删除素材（连带删除使用它的摆放）；`x,y` 为底部中心锚点；`z = level*100000 + round(底部y)`。
- **遮挡区域**：多边形绘制（点击加点 / 双击 / Enter 完成，Esc 取消，Backspace 撤点），SVG clipPath 裁背景图按 z 叠层（无地图时退化为半透明填充）；顶点拖动 / 右键删 / 双击边插点 / 橙色基线手柄调 baseY。
- **特效**：投影（brightness(0)+blur+skewX/scaleY，fx.shFlip 可单独翻转投影方向=镜像光照）、接地阴影（径向渐变椭圆）、边缘虚化（per-sprite SVG filter）。
- **快捷键**：V 选择 / P 绘制 / F 翻转 / Del 删除 / Ctrl+D 复制 / 0-3 等级 / 方向键微调（Shift×10）/ 0 适应 / 滚轮缩放（选中精灵上=调宽）。
- **参考图**：不再固定——生成面板顶部可手动上传（落地宿主后成为当前工作区 sceneImage），或用「生成场景整图」产出；抠素材 / 空地图以参考图为输入（缺省退回第一张上游图）。
- **生成（宿主节点表单，直接执行模式）**：右栏「生成」tab 四个按钮——
  - 🖼️ 生成场景整图：打开宿主**文生图**表单（prompt 预填场景模板）
  - ✂️ 拆分全部素材：点击后**先选模式**（浮层三卡片）——
    - 🧩 **部件拆分**：打开宿主**图生图**表单（预填参考图 + sprite-sheet 模板——提取场景中**所有建筑**按顺序排成网格、物体互不接触），生成结果经 iframe 内**连通分量切片**（`spritePost.js splitSpriteSheet`：alpha 4 邻域 BFS → bbox 切片 → 修蓝影 → 逐个上传落地），一次入库多个素材；sheet 只有单连通域时退化为单体素材。想只抠某个物体：表单里把 prompt 改成单体写法（`PROMPTS.extractTemplate(desc)` 模板注释留有示例）
    - 🏠 **建筑拆分**：双参考图（#1 场景整图 + #2 当前工作区背景地图），预填 `PROMPTS.buildingSplit`（对比两图，只保留建筑/大型结构在**原位**、其余全透明）——结果走同一条 sprite 切片管线（建筑天然分散互不接触，原位即可切）；表单记忆键 `camp-builder:buildingSplit`
    - ⚡ **差异提取（算法）**：不耗生图的本地兜底——点击后进入**舞台级预览**（十九改）：差异图以叠加层直接铺在舞台地图上（可调透明度 10–100% 检查对齐/残留），视口顶部悬浮控制条调**容差**（0–120，防抖 250ms 实时重算）+ 透明度 + **闭合**开关（二十改：透明像素被不透明区域包围的内部孔洞填回不透明，边界 flood fill 实现）+ **只显示建筑**开关（二十一改：连通分量过滤小碎片——杂草/阴影/噪点，保留面积 ≥ max(800px², 最大分量 2%) 的大块）+ 差异占比，「✔ 确认添加」后才入库。算法：场景图重采样对齐空地图尺寸后**逐像素 RGB 差分**（欧氏距离阈值=容差），差异处（建筑）保留原图像素、其余透明，再腐蚀 1px 去残边 + 孔洞填充 + 小碎片过滤（`utils/diffExtract.js extractDiff`，`{tol, erode, fill, buildingsOnly}`）；输出与空地图同尺寸 → bbox 原位，走建筑拆分同款「自动摆放」；两图几乎一致（差异占比 <0.05%）时提示不产出
  - 🧹 生成空地图：打开宿主**图生图**表单（预填参考图 + 移除建筑模板）
  - **拆分结果历史（工作区持久化）**：每次拆分生成（部件/建筑/差异提取）返回的图自动追加到当前工作区 `splits`（`[{id,url,mode,at}]`，随 v2 文档持久化）——生成面板统一展示**多张历史**：每张右上 ✕ 删除；部件结果→「切片入库」（连通分量拆分）/ 建筑与差异结果→**「自动摆放」**（切片 → 入库 → 按原图→地图比例换算**原位摆放**，锚点=切片底边中心）；任何一张都可「手动编辑」送宿主图片拆分器（复用 imageSplitter 节点的编辑器与 agentConfig/cutoutWorkflowId 配置，精灵图模式），导出切片经 camp:split-result 回流——十四改起每张带 `box`（切片在拆分器原图自然像素中的位置），iframe 逐个修蓝影后上传并**按原位摆放**（原图→地图比例换算，锚点=切片底边中心；无 box 的旧载荷退化为仅入库素材库）
  - 表单在父端（NodeFormDialog），提交后生成归节点后台执行（状态/队列/历史/取消走画布统一链路，对话框可关闭）；完成后结果推回 iframe 展示候选，点击应用
  - **表单记忆**：NodeFormDialog 以 from 键按粒度记忆上次提交参数（prompt/model/aspect/size/plugin），下次打开自动回填（记忆优先于模板预填）；键由 iframe 指定（`fromKey`）：scene/emptyMap 用 `camp-builder:<kind>`，**sprite 用 `camp-builder:spriteSheet`**（独立成键——批量模板与旧单体抠图记忆区分，模板改版后旧记忆自然失效）；存储走宿主 useLastParams（configs/workspaces/<id>/last-params.json）。表单 header 有**重置按钮**（↺）：跳过记忆恢复调用方预填快照
  - **提示词预设锁定（preset）**：剔除元素 / 拆分模板在 `camp:generate-request` 消息中带 `preset`（{ title, prompt, variables?, varDefaults? }）——宿主 NodeFormDialog 传入即应用并锁定：模板正文只读徽章展示、无提示词库按钮/清除/补充输入框，仅模型/尺寸等参数可调（from 记忆仍生效）；preset 支持 `variables`（变量元数据：name/desc/options——options 非空时变量表单是可搜索下拉）与 `varDefaults`（{ 变量名: 值 } 预填）。**拆分模板带 `{objects}` 变量**（提取目标可换：建筑/树木/UI 元素/道具…），「填写变量」按钮入口按正文占位符出现，提交时已填值兜底替换（未填保留 {xxx} 原样）。**生成首版图片不传 preset**——提示词自由填写（可用提示词库，from 记忆回填上次输入）
  - **生成按钮**（顺序）：**生成首版图片**（文生图，自由提示词）→ **剔除图片元素**（图生图，移除物体得干净底图，模板锁定+`{objects}` 变量可换剔除目标）→ **拆分全部素材**（部件/建筑/差异提取三模式浮层，部件与建筑拆分模板均带 {objects} 变量）
  - 场景整图候选**双操作**：「设为参考图」（只进参考叠加，不改摆放）或「应用为背景」（替换当前工作区背景地图并重置视野）
- **导出**：canvas 合成场景图（含特效近似）→ 宿主 uploadFile → 节点 `data.output.images`。

## 目录

```
public/assets/     素材（empty_map/scene_full/sprites/，构建时拷入 dist）
src/
  main.jsx         入口
  App.jsx          工作区文档状态编排 + 快捷键 + autosave
  host.js          postMessage 桥（camp:* 协议，信封带 requestId）
  defaultAssets.js 基础素材/示例工作区/空白工作区/文档归一化 + prompt 模板
  stage/           舞台（Stage/SpriteItem/RegionLayer/Overlay）
  components/      Toolbar/ToolDock/WorkspacePicker/Palette/Inspector/GeneratePanel/StatusBar
  utils/           spritePost（抠图后处理）/ exportScene（场景合成）
dist/              构建产物（随仓库提交；.gitignore 反包含）
```

## 开发与构建

```bash
npm install
npm run dev      # 本机调试 http://localhost:5180（无宿主桥，独立可用）
npm run build    # 重建 dist/（提交前必跑；素材在 public/ 与 dist/ 各一份）
```

改完源码**必须重建 dist**——iframe 加载的是构建产物，不是源码。

## 宿主协议（camp:*）

| 方向 | 消息 | 载荷 |
|---|---|---|
| iframe→父 | `camp:ready` | — |
| 父→iframe | `camp:init` | `{layout, upstreamImages, pendingResult?}`（节点 data.campLayout 的 v2 工作区文档 + 上游/上传图 + 关闭期间完成的结果） |
| iframe→父 | `camp:generate-request` | `{kind, prompt, images}`（通知式：父端弹出节点表单，无同步响应） |
| 父→iframe | `camp:gen-state` | `{kind, running, error?}`（表单提交后执行中 / 失败） |
| 父→iframe | `camp:gen-result` | `{kind, urls, prompt, stamp}`（生成完成） |
| iframe→父 | `camp:ack-result` | `{stamp}`（结果已应用，父清 data.campGenResult 暂存） |
| iframe→父 | `camp:split-request` | `{images}`（通知式：父端打开图片拆分器对话框，精灵图模式；agentConfig/cutoutWorkflowId 由 useDecoratedNodes 注入，与 imageSplitter 节点同源） |
| 父→iframe | `camp:split-result` | `{items:[{url, box:{x,y,w,h}, imageWidth, imageHeight}]}`（拆分器导出的切片，已上传落地；box = 切片在拆分器原图自然像素中的位置，带 box 时 iframe 原位摆放，旧载荷 `{urls}` 退化为仅入库） |
| iframe→父 | `camp:upload-request` / `camp:export-request` | `{requestId, dataUrl, fileName}`（参考图上传 / 素材落地 / 场景导出；export 完成后另触发节点输出） |
| 父→iframe | `camp:upload-response` / `camp:export-response` | `{requestId, ok, url?, error?}` |
| iframe→父 | `camp:save-layout` | `{layout}`（debounce 600ms，写 data.campLayout；payload 为整个 v2 工作区文档） |
| iframe→父 | `camp:close` | — |

## 与原版的差异

- 定位从「营地摆放器 demo」→「场景搭建器」：多工作区工程，营地内容只是内置示例工作区（`makeDemoWorkspace()`）。
- 参考图从固定 `scene_full.png` → 每工作区可上传 / 生成的 `sceneImage`。
- 生图从 libtv 画布手动流程 → 宿主节点表单（NodeFormDialog 直接执行模式：scene 文生图，sprite/emptyMap 图生图），生成归节点执行链路（历史/取消/参数记忆/落地全走画布统一机制）。
- 抠图后处理从 Python 脚本 → iframe 内 canvas（同算法）。
- 单侧栏 UI → 顶栏（仅工作区+关闭）+ 左素材 + 中舞台 + 右检查器（属性/生成）+ **底部工具条** + 底状态栏；生成面板无表单，仅参考图块 + 四按钮（含调宿主图片拆分器的「手动编辑」）+ 拆分结果历史网格 + 场景/空地图结果候选。
- localStorage → 节点 `data.campLayout` 持久化整个工作区文档（localStorage `camp-state` 仍作兜底，旧 `camp-layout` 键兼容读取）。
- 2026-11-25 十二改：底部工具条删「恢复示例」（示例内容只剩内置初始工作区）；三枚显示开关统一为自绘方块勾选框；素材库缩略图按原图比例自适应高度（不再固定 64px）；界面提示文案精简（palette/工作区浮层/参考图提示、拆分结果标题副句全删）；splits id 改唯一随机串（修复重载后 id 从 1 重数撞号导致「删第一个删掉最后一个」）；加载时 normalizeDoc 给 objects/regions 统一分配 uid + uidRef 对齐（防新元素撞号）；拆分结果删除按钮 flex 居中修偏移；投影特效新增 `fx.shFlip` 翻转（镜像光照方向，SpriteItem/exportScene 同步 skew 取反）。
- 2026-11-25 十三改：素材库标题行新增「清空」按钮（window.confirm 确认后函数式 setDoc：assets 清空 + kind==='sprite' 摆放全删，区域保留；空库不显示）。
- 2026-11-25 十七改：拆分模式浮层加第三卡片「差异提取（算法）」——`utils/diffExtract.js` 纯本地逐像素差分（场景图对齐空地图尺寸、欧氏阈值 46、腐蚀 1px），差异图以 mode `'diff'` 入 splits 历史，走「自动摆放/手动编辑」同款操作；不耗生图、秒出，是 workflow 建筑拆分的算法兜底（依赖两图视角构图一致）。
- 2026-11-25 十八改：差异提取改**先预览后确认**（右侧生成面板内小图预览：容差/透明度滑条+确认按钮）。
- 2026-11-25 十九改：差异提取预览**提升到舞台**——叠加层 `.diff-overlay` 直接铺在舞台地图上（背景之上、摆放物之下，随缩放平移）；视口顶部悬浮控制条 `.diff-bar`（容差 0–120 防抖重算 / 透明度 10–100% / 差异占比 / 确认/取消，不随平移缩放）；diff 状态与逻辑全部上移 App（state.diffPrev/diffAlpha/diffBusy + runDiffExtract/onDiffTol/confirmDiff/cancelDiff 经 state/actions 注入 Stage）；GeneratePanel 只留触发按钮（onRunDiffExtract）。dist 重建 index-HTUTrOSn.js + index-DtBAJFHP.css。
- 2026-11-25 滑条拖动画布修复：diff-bar 加 pointerdown/wheel 双层 stopPropagation（viewport 滚轮缩放是原生监听，React 合成拦不住，需原生 bubble 监听提前截断）。dist index-CD5l5Sgj.js。
- 2026-11-25 二十改：差异提取加**闭合**参数（fill）——`diffExtract.js fillHoles`（透明区从边界 4 邻域 flood fill，可达=外部背景，不可达=内部孔洞填回不透明；顺序腐蚀→填孔）；控制条加「闭合」checkbox（默认开，防抖重算与容差同路径 `scheduleDiffRecalc`+`diffParamsRef`）。dist index-BIID0N1x.js + index-DXXBx63U.css。

源目录 `C:\Users\Administrator\.gemini\antigravity\scratch\camp-builder` **保留不删**：libtv 画布绑定（uuid `a2e1eb7ab48d49f79a3552cf67cbf741`）与生成历史在那边。
