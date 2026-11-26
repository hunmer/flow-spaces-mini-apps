# Handoff: 游戏资产生成画布 (game-asset-canvas)

> 本文件是**索引型文档**：快速理解项目骨架 + 修改某功能去哪个文件。
> 逐轮改动历史查 git log；协议/算法细节需要时读对应源码，不在此堆砌。

## 项目一句话

ReactFlow 搭的「游戏资产生成画布」mini-app：节点化调用文生图/编辑图片/图像处理/配音/视频工作流，节点间连线传图，支持多工作区/复制粘贴/分组/执行队列/Agent RPC。

## 素材库文本与 Agent 引用

- `components/AssetLibrary.jsx` / `hooks/useAssetLibrary.js` 支持图片与 `.md` / `.txt` 上传（含空 MIME / 大写扩展名），文本原文随 `type/mimeType/text` 持久化；文本卡支持预览与管理，图片选择、画布图片插入和图片拖拽仅处理图片。
- `utils/asset-library.js` 统一素材类型与文本读取；`services/canvas.js` 的整库导入保存保留文本字段和空文档。
- Agent 默认读取当前激活工作区：`list_asset_categories` → `list_assets` / `find_asset_by_name`（元数据，不含正文）→ `get_asset`（正文、来源 `reference`、`nodeTemplate`）。将模板直接交给 `add_node` / `add_nodes` 创建文字或图片展示节点，再连到下游；图生图也可用素材 URL 设置 `data.uploadedImages`。
- 节点以 `data.assetReferences` 记录工作区、分类和素材 ID，引用内容为创建时快照。缺失正文的旧文本素材返回 URL 和空模板，需读取原文件或重新上传后创建。

## 多选节点连线

- `components/Canvas.jsx` 的 handle 显隐同时考虑 `node.selected`、悬浮和正在连线，选中节点的现有端口持续显示并可交互，取消选中后恢复原有悬浮行为。
- `components/canvas/CanvasWorkspace.jsx` 用 `.game-asset-canvas-flow` 限定多选框样式，将 `.react-flow__nodesselection` 放到节点视口下方（z-index: 1），避免选区遮挡内部节点端口；选区空白处仍承接整体拖动。

## 关键路径

```
mini-app 根: packages/server/flow-spaces-data/mini-apps/game-asset-canvas/
  manifest.json          # mini-app 配置 + agents[] 定义（改 agent 改这里）
  src/
    index.jsx            # <ReactFlowProvider><Canvas/></ReactFlowProvider>
    api.js               # Agent 工具实现（RPC 到浏览器）—— 改 agent 能力改这里
    tools.js             # Agent 工具元数据（description/inputSchema）—— 改 agent 工具描述改这里
    components/
      Canvas.jsx         # 编排层（状态/hook 装配 + ReactFlow 回调）；节点移出后延迟 200ms 清除 hover，移回取消计时，避免外侧连接点立即隐藏
      RightPanel.jsx     # 右侧 tabs（新增节点/预设/节点管理/生成记录/素材库/Chat 插槽）：实现位于 components/right-panel/index.jsx；organic-notch 风格，按钮行按可见 tab 数量分配尺寸，两侧预留卡片圆角和连接 SVG 外扩空间，连接宽度随按钮缩放，保留窄面板首尾连接的完整圆弧；按钮行+卡片共处一个 drop-shadow 容器形成统一剪影
      Toolbar.jsx / SettingsDialog.jsx / ExecutionQueuePopover.jsx
      NodeFormDialog.jsx / NodeExecuteDialog.jsx
      PromptPickerDialog.jsx / FileUpload.jsx
      nodes/             # 各节点组件（含 PARAMS_SCHEMA export）
      canvas/            # Canvas 子组件（CanvasWorkspace 主视图/CanvasOverlayDialogs 弹窗层/菜单/分组 overlay）
    hooks/               # 状态/业务逻辑（见下「数据流」）
    utils/
      constants.js       # 节点类型/工作流 ID/各 OPTIONS 枚举（单一数据源）
      canvas-constants.js# 节点组件聚合 + NODE_PARAMS_SCHEMA 映射
      workflow.js / cutout.js / image-ops/  # 执行逻辑
      storage.js / clipboard.js / layout.js
    services/canvas.js   # 服务端持久化（save_canvas/history/workspaces）
    vendor/              # 本地第三方资源（pixelorama/director-desk/painterro/fabric 等）

宿主层（改这些需重启 web）:
  packages/web/src/components/mini-apps/react-renderer.tsx      # resolveExternalModule allowlist + 顶部 import
  packages/web/src/lib/ui-exports.ts                            # 导出到 window.AgentSpacesUI
  packages/web/src/components/mini-apps/use-mini-app-host-api.tsx # window.AgentSpaces 能力（WS/上传/CDN/插件）
  packages/web/src/components/mini-apps/mini-app-host-slots.ts    # 宿主 UI 插槽注册/激活状态同步
  packages/server/src/services/builtin-tools/mini-app-tools.ts  # agent_run/list_agent_presets 内置工具
  packages/server/src/services/mini-app-client-rpc.ts           # RPC 双向通信（requestClient/respondClientRequest）
  packages/server/src/services/mini-app-agent.ts                # loadApiJs/loadMiniAppToolsJs（每次重读，改即生效）
```

**工作流 ID**（在 settings 可换）：text_to_image / edit_image / image_enchanter / text_to_voice / video_generator（具体 UUID 在 `utils/constants.js` WORKFLOWS）。

## 改动刷新策略

- **mini-app src 改动**（含 manifest/api.js/tools.js/节点/服务）→ **刷新即生效**。
- **宿主层改动**（react-renderer/ui-exports/use-mini-app-host-api/mini-app-tools）→ **必须重启 web**。
- 例外：`src/services/*.js` 由 chokidar watcher 热重载，无需重启。

## 图像处理节点自动执行

- `components/nodes/ImageProcessNode.jsx` 的 autoRun 防抖仅在定时器真正执行时记录已处理 key；不能在调度时记录，否则重渲染清除定时器后会漏跑。保留首次加载不重跑、300ms 防抖及运行/上传期间暂缓。
- 回归测试：`node --test src/components/nodes/ImageProcessNode.test.mjs`，覆盖重渲染、连续调参、忙碌恢复、输入变化和卸载清理。
- 降采样图片对比复用 `components/nodes/ImageComparePreview.jsx`，`allowFullscreen` 可选启用右上角查看图标，弹窗宽度固定 `80vw`，保留滑块对比。`ImageEditorNode.jsx` 的「来自连线」放在上传区之前，仍保持上传优先；交互回归见 `components/nodes/ImageComparePreview.test.mjs`。

## 像素打光节点（Pixel Art Lighter，2026-11-26）

- 节点类型 `pixelLighter`（编辑分类，💡 像素打光）：把用户提供的单文件 `Pixel-Art-Lighter-v3.6.1.html`（MIT, (c) 2026 Red Hat Sprite，法线贴图/Light Mask 生成 + 像素画光照预览）拆分进 `vendor/pixel-art-lighter/` 作为 iframe 画布节点（原文件已从 Downloads 移除）。
- 拆分结构：`index.html`（原 head/body + `<script type="module" src="js/main.js">`，Cloudflare beacon 未迁）+ `style.css` + `js/` 15 个 ES modules（原 IIFE 内 13 个工厂函数各一文件加 `export`，逻辑零改动；`main.js` 装配；`host-bridge.js` 新增）。行号对照表见 `vendor/pixel-art-lighter/README.md`。CRLF→LF。
- iframe↔父协议（前缀 `pal:`，同源 postMessage，桥在 `vendor/pixel-art-lighter/js/host-bridge.js`，父端 `components/PixelLighterDialog.jsx`）：`pal:ready` → 父发 `pal:load-image{dataUrl,fileName}`（第一张输入图作 albedo；桥先清空三种纹理绕过 mismatch confirm 弹窗）→ 回 `pal:loaded{ok,width,height}`；父发 `pal:export{views,autoGenerate}`（默认 `['normal','mask']`，缺失自动生成）→ 回 `pal:exported{images:[{kind,dataUrl}]}`；错误回 `pal:error{message}`。
- `js/editor-controller.js` 是唯一功能性改造文件：返回扩展为 `{ loadTexture, generateMaps, exportMaps, appState }`。`generateMaps` 复刻 `openGeneration` 校验 + `closeGeneration(true)` 写回副作用（hostPrepareControls 复位 gen-* 控件→`generateTexture`→写 `appState.textures[kind]` + 清 fileAccess handles/stamps/errors→`rebuild/updateTextureButtons/watchStatus`）；`exportMaps` 按视图离屏 canvas 渲染（`canvasPresenter.renderPixels(ctx, view)` 返回 ImageData）→ `toDataURL`。
- 节点/注册：`components/nodes/PixelLighterNode.jsx`（输入=上传+上游，第一张作 albedo，`maxFiles=1`）+ `PixelLighterDialog.jsx`；注册 7 处与 liteCanvas 同集（`utils/constants.js` NODE_TYPES/NODE_META/label、`utils/canvas-constants.js` 组件/菜单/尺寸/initialData、`api.js`、`tools.js`、`utils/connection-targets.js`、`utils/input-images.js`、`api/constants.js`）。
- 语法自检 `node scripts/check-syntax.mjs`（15 个 vendor js + 9 个改动文件）全过；全量 `node --test` 中 18 个失败均为基线预存（stash 对照验证），与本改动无关。

## 精灵堆叠节点（Sprite Stack Studio，2026-11-26）

- 节点类型 `spriteStack`（编辑分类，📦 精灵堆叠）：四视图（俯/侧/正/背）→ 本地 Python 切片 → iframe 工作台转台预览 → 导出带 Alpha 的透明旋转 WebM 写回 `output.videos`（可连线视频展示节点；节点上「导出视频到画布」按钮经 `data.onExportVideos` 生成 videoDisplay 节点）。
- 上游 `vendor/sprite-stacking/`（GitHub danielwh2/sprite-stacking，MIT，`--depth 1` clone 后已删 .git）：`skills/sprite-stacking/scripts/views_to_slices.py` 提供 `views_to_slices()`（四视图→RGBA 体数据 (n,h,w,4)）与 `render_stack_image()`（单帧渲染：最近邻采样 + squash 压暗 + 1px 轮廓 + 投影）。自建 `server/sprite_stack_server.py` wrapper：子命令 install/validate（`--directory`，ffmpeg 冒烟渲染）/carve/render（stdin JSON；stdout 按行 JSON 进度+result，与 local-python-program 协议一致）；**大二进制不走 stdout（4MB 限制），写 installDir/output/ 后由服务读文件转 dataUrl 返回**；render 逐帧 PNG 序列 → imageio-ffmpeg 捆绑 ffmpeg 编 libvpx-vp9 yuva420p（`-crf 20 -b:v 0 -auto-alt-ref 0`）→ turntable.webm。requirements：numpy/Pillow/imageio-ffmpeg。
- 独立网页应用 `vendor/sprite-stack-studio/`（新文件夹，无构建，原生 ESM）：`index.html`（深色 UI：左参数栏 + 棋盘底转台 + 底部控制条）+ `js/app.js`（状态/canvas 渲染/播放/宿主桥）+ `js/host-bridge.js`。canvas 渲染数学与 Python `render_stack_image` 正映射对齐：`translate(cx, baseY-lift*scale) → scale(scale, scale*squash) → rotate(rad) → drawImage(strip, z*planeW,0,planeW,planeH, -planeW/2,-planeH/2)`；画布 art 尺寸 `diag=ceil(hypot(w,h))+8, cw=diag+12, ch=ceil(diag*squash)+liftMax+16, baseY=ch-ceil(diag*squash/2)-6`；预览固定 4× 内部分辨率 + CSS pixelated；outline 用合成后 alpha 环描（(24,28,36,255)，与 Python 同色）；播放速度 = turnSpan*fps/frames °/s 与导出节奏一致；squash/spacing/outline 导出取预览当前值（所见即所得，导出面无重复轮廓开关）。独立浏览器打开时宿主桥自动关闭（仅预览，无法切片/渲染）。
- iframe↔父协议（前缀 `sst:`，同源 postMessage，桥在 `vendor/sprite-stack-studio/js/host-bridge.js`，父端 `components/SpriteStackDialog.jsx`）：`sst:ready` → 父发 `sst:load-image{dataUrl,fileName}`（第一张输入图）→ 回 `sst:loaded{ok,width,height}`（载入新图自动触发一次 carve）→ iframe 发 `sst:carve{image,params}` → 父调 `sprite_stack_carve` → 回 `sst:carved{ok,slices,check,meta}`；iframe 发 `sst:export{slices,check,params}` → 父调 `sprite_stack_render` → video/slices/check 三件逐个 uploadFile → `onSave({videos,images})` → 回 `sst:exported{ok,url}`；进度/错误 `sst:progress`/`sst:error`。
- 服务 `services/sprite-stack.js`（chokidar 热重载）：`sprite_stack_status/install`（本地 Python 程序，同 pixel-atlas 模式：复制 3 文件 → venv → pip → install/validate 冒烟；安装目录配置 `sprite-stack.json`，跨工作区共享）；`sprite_stack_carve({image,params})`（dataUrl ≤40MB，超时 300s）返回 `{slices,check,meta}`；`sprite_stack_render({slices,params})`（超时 900s，视频 >60MB 拒绝）返回 `{video,width,height,frames,fps,bytes}`。参数归一化：carve slices null=自动/0=原生/2-200、枚举 topNose/sideNose/order；render frames 1-240 / fps 1-60 / scale 1-8（UI「自动」≈480px 宽）/ squash 0.2-1 / spacing 0.25-4 / turnSpan 15-360 / crf 10-40。
- 节点/注册：`components/nodes/SpriteStackNode.jsx`（LocalProgramSetup 安装引导 + FileUpload maxFiles=1 + UpstreamImageList 上游四视图 + 工作台按钮 + 输出视频棋盘底 `<video loop muted autoPlay>` + output.images 缩略图）+ `SpriteStackDialog.jsx`（对齐 PixelLighterDialog 结构）。注册 `utils/constants.js`（NODE_TYPES/NODE_META/IMAGE_TAGS/IMAGE_RECEIVER_NODE_TYPES）、`utils/canvas-constants.js`（组件/菜单 edit 分类/尺寸 320×560/initialData `{status:'idle',output:{videos:[],images:[]}}`）、`api.js`、`api/constants.js`、`tools.js`；connection-targets/input-images 走 `IMAGE_RECEIVER_NODE_TYPE_SET` 单一来源，无需另改。
- E2E 验证（`tmp/sprite_stack_e2e.py`，真实 subprocess 链路，复刻 tests/check.py 的 car 四视图合成）：carve 16 层（22×42）strip 352×42 无警告；render 16 帧 12fps 2× 136×146 共 16KB；alpha 校验 80.9% 透明像素 ✓。
- **坑（VP9 alpha 验证）**：ffmpeg 原生 VP8/VP9 解码器不读 Matroska BlockAdditional 的 alpha（`ffmpeg -i x.webm -pix_fmt rgba` 解出全 255，会误判"编码丢 alpha"）；验证必须 `-c:v libvpx-vp9` 前置于 `-i` 软解。编码侧 imageio-ffmpeg 捆绑 ffmpeg 4.2 与系统 ffmpeg 9 均正确写 alpha（alpha_mode:1 元数据 + BlockAdditional），Chrome 原生支持 VP9 alpha 播放——产品链路自始至终正确，勿因原生解不出 alpha 误改编码参数。
- **坑（ESM await 漏 async）**：`host-bridge.js` 曾在同步 `addEventListener('message', (event) => {...})` 回调里写 `await`（后补的 loadImage 异步化只改了调用处没加 async），浏览器解析期 `SyntaxError: Unexpected reserved word`，整个工作台模块加载失败。宿主 `scripts/check-syntax.mjs` 是 TypeScript transpile 模式**只查纯语法、抓不到这类语义错误**；vendor 前端 ESM 脚本可靠自检法：复制为 `.mjs` 后 `node --check x.mjs`（完整 parse 含 async/await 语义校验）。已修复：监听器改 `async (event) =>`。

### 2026-11-26 二轮：后续优化 4 项

- **序列图导出（sheet 模式）**：render params 加 `output:'video'|'sheet'`；sheet 模式逐帧渲染+放大后横拼一张透明底 sprite sheet PNG（`installDir/output/sheet.png`，宽=frameW*frames），result 返回 `{sheetPath,frameW,frameH,width,height,frames,bytes}`；服务 render 按 output 分支返回 `{sheet,...}`；Dialog sheet 分支上传 `sprite-stack-sheet.png` → `onSave({videos:[],images})`（下游 spriteSheet 节点可用）。工作台导出面板加「导出形式」select，按钮文案随模式切换。
- **法线/自发光图**：carve params 加 `normals`/`emissive`（bool）。复用上游 `views_to_slices.py` 的 `compute_normals(vol)`/`detect_emissive(vol)` 纯函数（import 可用），产物 `output/normals.png`/`output/emissive.png`（与切片条同尺寸的横条），result 带 `normalsPath`/`emissivePath`（未勾选为 null）；服务返回 dataUrl，工作台检查图区展示，导出时随切片条一起上传进 images（`sprite-stack-normals.png`/`sprite-stack-emissive.png`）。
- **carve LRU 缓存**：`services/sprite-stack.js` 模块级 `carveCache` Map，上限 6 条，key=`sha1(image+'\n'+JSON.stringify(归一化params))`（`node:crypto` 动态 import）；命中 touch 后直接返回，miss 走 Python 后 set+淘汰最旧。同图同参重复打开工作台/重复点「生成切片」秒回（省 Python 冷启动 1-2s + 全量切片计算）。
- **渲染进度细化**：invokeService 无流式 → 进度镜像文件轮询。Python `emit()` 除打印 JSON 行外同步把事件（含 `frame/frames/done` 扩展字段）写 `installDir/output/progress.json`；新服务 `sprite_stack_progress`（`ctx.readConfig('sprite-stack.json')` 拿 installDir 后纯文件读，**不进 runReady 队列**，渲染占队列时轮询仍实时）返回 `{active,...事件}`；Dialog 导出期间 800ms 轮询 → statusMsg + 转发 `sst:progress` 给工作台（底部状态栏实时显示"渲染帧 N/M"），渲染返回/失败/卸载即 `clearInterval`（seq 计数防晚到覆盖）。
- E2E 扩展（同 `tmp/sprite_stack_e2e.py`）：carve normals+emissive（352×42 与切片条同尺寸 ✓）；video alpha 80.9% ✓；sheet 16 帧 136×146 → 2176×146 RGBA 透明 78.1% ✓；progress.json `{'stage':'render','done':True,'progress':99}` ✓。服务 handler 复查：`sprite_stack_status/install/carve/render/progress` 5 个注册 ✓（chokidar 热重载后生效）。

## 像素图标搜索

- 节点类型 `pixelAtlasSearch`，入口在新增节点菜单的工具分类；UI 位于 `components/nodes/PixelAtlasSearchNode.jsx`，注册在 `utils/constants.js`、`utils/canvas-constants.js`、`api/constants.js`、`tools.js`。
- 已移除节点（2026-11-23）：`imageEditor`、`cutout`、`ipResizeNearest`、`ipInnerStroke`、`ipComposeOverlay` 五种类型不再出现在菜单/Agent RPC/组件映射。`NODE_TYPES.cutout` 键与 `handleCutout`/`CutoutDialog`/CUTOUT_* 常量保留——BBoxViewerDialog 抠图复用；算法文件（`utils/cutout.js`、`image-ops/stroke.js`、`image-ops/compose.js`）保留——reskin/grid-stitch/spriteSheet 复用。NodeExecuteDialog 内 kind==='cutout' 分支为不可达死代码（EXECUTABLE_TYPES/EXEC_KIND 已摘），组件文件 ImageEditorNode.jsx/CutoutNode.jsx 已删，旧画布存留节点将 fallback 为 ReactFlow 默认渲染。
- 内描边移入轻量编辑器（2026-11-23）：litecanvas 新增 `innerStroke` 工具（左工具栏 PenTool 图标，抽屉可调宽度 1-10px 与颜色，默认 2px/黑色）。算法在 `vendor/litecanvas/src/services/innerStroke.ts`（BFS 距离场，移植自 `image-ops/stroke.js`）；store action `applyStrokeToLayer`（入历史可撤销）。改 litecanvas 源码后需 `cd vendor/litecanvas && bun install && bun run build && rm -rf node_modules` 重建 dist。
- 首次填写服务器本机安装绝对路径（可选 Python 命令），通过 `pixel_atlas_install` 部署 Python 程序、独立虚拟环境与 Pixel Art Atlas 数据；`pixel_atlas_status` 查询阶段/进度/错误，仅 ready 状态允许搜索。安装配置在 mini-app 内共享，跨工作区/节点复用。
- `pixel_atlas_search({ keyword, searchIn, maxResults })` 本地按 caption/subject/both 不区分大小写匹配，返回 16×16 PNG；界面临时保存预览，多选后经宿主 `uploadFile` 持久化为 `output.images`，可继续连线或导入画布。搜索不会自动覆盖既有输出。
- 服务实现 `services/pixel-atlas.js`，部署源文件在 `python/`。失败可在节点中重试；刷新页面后通过服务恢复安装状态。
- 宿主 `MiniAppServiceContext.projectDir` 提供应用根目录，首次部署此版本需重新加载服务端；程序复制到安装目录后创建 `venv/`，安装 NumPy/Pillow。下载完成经大小/SHA-256、安全解压与真实数据加载验证，之后才进入 ready。
- 验证入口：`node --test src/services/tests/pixel-atlas.test.mjs`（6 项），`python -B -m unittest discover -s src/python -p test_pixel_atlas.py -v`（6 项）。测试使用小数据与本机 HTTP，不下载完整数据集。

## 可复用本地 Python 程序安装

- 公共后端 `services/lib/local-python-program.cjs` 提供 `createLocalPythonProgram(definition)`：统一复制程序文件、创建独立 venv、安装依赖、后台进度、失败重试、目录占用保护、重启校验与串行业务调用。每套程序使用独立 id/configPath；同一程序的所有节点共用环境，不同程序不能覆盖同一安装目录。
- 各节点只需添加薄 service，声明源码文件、安装参数、校验参数与结果转换；下载/解压等程序专属逻辑仍在各自 Python 脚本内。接入示例见 `services/lib/README.md`。
- 公共前端 `components/LocalProgramSetup.jsx` 接收 `statusService`、`installService`、标题和说明，统一目录/Python 输入、进度、错误、重试与轮询。`onStatusChange` 回传状态，节点按 `status === 'ready'` 放行业务；安装请求发出时立即关闭业务入口。
- `PixelAtlasSearchNode` 已迁移到公共组件和公共工厂，保留 `pixel_atlas_status/install/search`、`pixel-atlas.json` 与原有安装路径，旧安装可通过真实校验继续使用。
- 顶层 service 仍可热重载；公共 `.cjs` 模块使用 Node 模块缓存，修改公共库后需重启服务端；前端刷新生效。
- 验证：`node --test src/services/tests/*.test.mjs src/components/LocalProgramSetup.test.mjs`（12 项后端 + 3 项 UI），覆盖第二套程序隔离、同目录冲突、校验/重试、业务串行与前端状态门禁；不下载真实数据集。

## 分组执行实例与表单保存

- `useNodeExecutions.makeOnUpdate` 将分组节点表单写入当前执行实例，并更新画布；`useGroupExecution.switchRun` 切换前保存当前快照。执行 patch 基于当前画布数据合并，后台实例只修改自己的快照。
- `applyNodePropertiesToAssetRuns` 只向已有其他素材实例复制一次所选字段，不修改实例模板；后续编辑独立。上游输出刷新时保留相同素材的表单及产出，素材 URL 变化时沿用该实例表单并更新输入。
- 节点取消通过 `handleScopedCancelProcess` 匹配当前执行实例的队列任务，调用队列 cancel，立即结束 queueStatus；工作流/本地取消同时清理 loading。切换素材时重新计算队列状态，避免其他实例的执行特效残留。
- 回归入口（仓库根）：`node --test apps/web/src/components/workflow/group-execution-state.test.mjs`；无须真实工作区数据或模型请求。

## 分组输入与输出连接点

- `components/canvas/GroupOverlays.jsx` 启用宿主 `WorkflowGroupOverlay.handlesEnabled`；左上角输入通过 `onReceiveConnect(targetGroupId, sourceGroupId)` 打开现有输出绑定对话框，将上游输出接入 GroupExecution，右上角输出通过 `onConnect(groupId, targetNodeId)` 复用叶子节点连线。
- 分组拖线使用 `connectionRadius={160}`（屏幕像素），与画布节点吸附范围一致；预览线吸附到同一画布最近的有效分组/节点输入点，松手完成连接。
- 普通节点拖入分组输入由 `Canvas.jsx.onConnectEnd` 接管，`findGroupInputAtPoint` 在 160 屏幕像素内选取最近的可用分组输入；`assets.binding.sourceNodeId` 记录来源节点，GroupExecution 跟随该节点当前图片输出更新执行实例。`[GroupConnectDebug]` 使用 info 级别记录原生节点拖线起止事件。
- 分组输出拖向节点建立的边带 `data.sourceGroupId`，数据派生仍用叶子节点 source；`decorateGroupOutputEdges` 动态注入右上角坐标，`FloatingEdge` 从分组输出点绘制，保留边选择/删除。旧连线可重新从分组输出拖到同一目标，无重复建边并补上分组标记。
- 分组输入绑定边在 `GroupBindingEdges` 中复用 `FloatingEdge`，通过 `onSelect/onDelete` 回调选中及解除 `assets.binding`；无需真实 ReactFlow 分组节点，空分组也可显示。点击线后显示删除按钮，点击其他区域取消选中；绑定边不显示普通节点边的产出切换及插入节点按钮，执行中/锁定时不可删除。
- 锁定或执行中的分组禁用连接点；旧分组标题连线图标和 `GroupExecutionToolbar.jsx` 中的独立连线按钮已移除。宿主默认不显示连接点，使用方需显式启用。

## 工作区内画布页面

- `components/canvas/CanvasPagesSidebar.jsx`：左上角 48px 垂直图标栏，首个「页面列表」图标展开/收起 300px 占位面板；支持创建、编辑名称/说明、确认删除，至少保留一页。
- `useCanvasState` + `utils/canvas-pages.js`：工作区 `canvas.json` 保存 `pages[]`、`activePageId`；每页独立保存 nodes/edges/groups/viewport，顶层镜像当前页以兼容 Agent 与旧入口。旧单页数据迁移为 `page-default`。切页前立即保存最新快照并重置选中和撤销栈；节点管理跟随页面，生成记录/素材库继续只按工作区隔离。
- `services/canvas.js` 完整 pages 保存以活动页为准；旧格式写入/清空只作用当前页。`background.js` 下载回写遍历页面，不切换活动页。`clientMutationId` 配合内容签名只忽略本端保存回显，保留其他客户端与后台变更同步。
- 执行/上传/图片尺寸预读/缩略图回填期间禁止切页、新建和删除，避免异步结果写错页面；后台下载仍可跨页完成。
- 回归：`node --test src/hooks/useCanvasState.test.mjs src/services/canvas.test.js src/background.test.js src/utils/canvas-history.test.js`。

## 连接线启用状态

- 普通节点连线选中后，`components/canvas/FloatingEdge.jsx` 工具栏提供电源图标切换；`components/Canvas.jsx` 处理 `workflow:edge-toggle-enabled`，将 `data.enabled` 随画布保存，缺省为启用。禁用线降低透明度并显示虚线，保留连线供随时恢复。
- `utils/input-images.js` 在消费连线时跳过禁用边，覆盖图片/视频/音频/文本/Spine 输入；保留连入拓扑产生空派生，避免回退到旧展示数据。文本变量绑定和输出候选同步忽略禁用边。分组素材绑定线仍沿用单独的绑定/解除机制。

## 数据流（单一数据源）

```
useCanvasState(workspaceId)  ← nodes/edges/groups 的唯一 state
  ├─ 持久化到 configs/workspaces/<id>/{canvas,generation-history}.json
  ├─ settings/prompt-library/panel-layout 存顶层（用户级，不隔离）
  └─ 多端同步经 onAnyConfigChanged 广播
        ↓
computeInputImages(nodes, edges)  ← 上游产出图派生到下游 data.images（多跳转发）
                                  ← 同步派生 data.imageResources（仅缩略展示）
computeInputVideos(nodes, edges)  ← 上游产出视频派生到下游 data.videos
computeInputTexts(nodes, edges)   ← 上游 output.text 按 edge.inputTarget 派生到 data.textInputValues
        ↓
useDecoratedNodes({nodes, callbacks})  ← 注入 onUpdate/onGenerate/onProcessLocal 等回调
  （videoEditor 的上游视频与用户上传去重合并，非覆盖）
        ↓
ReactFlow nodes={decoratedNodes}
```

**关键 hook 职责**（改某功能先定位这里）：
- `useNodeCrud` — 节点 CRUD + 定位/布局/导出 + 尺寸自适应 + 表单提交
- `useNodeExecutions` — 工作流生成/媒体/本地算法/抠图/反推提示词执行回调
- `useGroupOperations` — 分组数据 ops + overlay 移动/连线
- `useSelectionClipboard` — 选中 + 对齐分布 + 批量删除 + 复制粘贴
- `useImageOutputs` — 批量产出（addImageNodesFromUrls）
- `useExecutionQueue` — 执行队列（submit/cancel/完成回调）
- `useCanvasAgentRpc` — Agent WS RPC 入口（详见下「Agent RPC」）

## Agent RPC 通路

```
Agent → api.js handler → ctx.requestClient(type, payload, timeoutMs)
  → mini-app-client-rpc.ts 广播 miniApp.clientRequest
  → useCanvasAgentRpc 监听 → 按 type 分流 → setNodes/setEdges/setGroups 或调执行回调
  → respondClientRequest(requestId, result) → Promise resolve 回 api.js
```

**RPC case 清单**（在 useCanvasAgentRpc.js）：addNode / addNodes / updateNodeData / deleteNode / connectNodes / connectBatch / getSelection / deleteEdge / getCanvas / arrangeGroup / executeNode / waitNodeResult / getNodeParams。

**关键实现**：
- `ctxRef` 持有最新 nodes/edges/callbacks，effect deps `[]` 只订阅一次 WS（避免重订阅抖动）。
- onTaskEvent 回调是 **async**（waitNodeResult 用 `await new Promise` + setTimeout 轮询）。
- useCanvasAgentRpc 调用必须放在 Canvas.jsx 里 **nodeCallbacks useMemo 之后**（TDZ：依赖 handleGenerate/handleGenerateMedia）。

## 功能快速路径（要改 X → 去 Y）

| 要改的功能 | 去哪个文件 | 改什么 |
|---|---|---|
| 加/改 agent（systemPrompt/suggestions） | `manifest.json` | `agents[]` 数组，零宿主改动 |
| 加 agent 工具 | `api.js` + `tools.js` | api.js 加 handler（用 rpc→canvas.xxx），tools.js 加元数据 |
| 加节点类型 | `utils/constants.js` + `utils/canvas-constants.js` + `api.js` + `tools.js` + 节点组件 | 见下「新增节点 Checklist」 |
| 改节点 UI | `components/nodes/XxxNode.jsx` | 节点组件 + PARAMS_SCHEMA（若有枚举参数） |
| 改节点执行逻辑 | `hooks/useNodeExecutions.js` | handleGenerate/handleProcessLocal 等 |
| 改默认工作流 ID | `utils/constants.js` WORKFLOWS 或 settings | WORKFLOWS 是 fallback，settings 是用户配置 |
| 改提示词库 | `utils/prompts.js`（内置）+ configs/prompt-library.json（自定义） | 内置不写盘 |
| 改设置项 | `utils/settings.js` DEFAULT_SETTINGS + `SettingsDialog.jsx` | 加字段 + 加 UI |
| 改画布样式菜单 | `Toolbar.jsx` + `Canvas.jsx` + `components/canvas/floating-edge-utils.js` | 背景/Handle 方向/吸附，配置存 settings |
| 改图像处理算法 | `utils/image-ops/` | 统一 (ImageData, params) => ImageData |
| 改抠图 | `utils/cutout.js` + `CutoutNode.jsx` | runCutout 分流（本地/工作流/rembg） |
| 工作区数据目录（产图落本地） | `utils/workflow.js`（persistImagesToBackend/generateImages）+ `useWorkflow.js` + `useExecutionQueue.js` + Canvas `activeWorkspace?.directory` | 见下「工作区数据目录」 |
| 暴露新第三方库到 mini-app | `react-renderer.tsx` + `ui-exports.ts` | allowlist + 顶部 import（两处都改，需重启 web） |
| 加 host 能力 | `use-mini-app-host-api.tsx` | window.AgentSpaces 上挂方法（需重启 web） |
| 把宿主 Chat 嵌入右侧面板 | `manifest.json` + `mini-app-preview/index.tsx` + `mini-app-host-slots.ts` + `components/right-panel/index.jsx` | `agentChatPlacement: "mini-app-slot"`，宿主 Portal 到 `agent-chat` 插槽 |
| 改 vendor 资源 | `vendor/` + 对应 Dialog/Node | 见下「Vendor 资源」 |
| 视频编辑器节点 | `components/nodes/VideoEditorNode.jsx` + `components/VideoEditorDialog.jsx` + `components/FrameSequencePlayer.jsx` | 节点外壳 + 大对话框（双播放器/帧选区/动画组）+ React 内置帧播放器 |
| 深度节点图片/视频分流 | `components/nodes/DepthExtractNode.jsx` + `utils/depth.js` + `hooks/useNodeExecutions.js(handleDepth)` + 插件 `depth-anything` 的 `depth_video_predict` | 图片走批量接口；视频逐帧转深度视频（服务端单任务，多视频串行）；连线按 edge.data.inputType 分流 |
| 视频帧截取/区域截取/尺寸调整 | ffmpeg 插件（`ffmpeg_extract_frames` / `ffmpeg_custom` / `ffmpeg_probe`） | 经 `callPluginTool('workflow.ffmpeg', action, args)` 调用；帧为原分辨率无损 PNG，归一化 cropRegion 在插件内转 ffmpeg crop |
| 音频人声分离 | `components/nodes/AudioDisplayNode.jsx` + 插件 `audio-separator` 的 `audio_separate` | hover 菜单「人声分离」（快速/高质量模型）；产物 stem 的本地 filePath 经 `localFileUrl` 转 http URL，`onExportAudios(urls, {titles})` 在右侧插入带「人声/伴奏」标题（`data.title`）的音频节点；需本地启动 audio-separator HTTP 服务（127.0.0.1:8365，见插件 README） |
| 插件访问 mini-app data 目录 | `plugin-runtime-api.ts`（getMiniAppDataDir/saveMiniAppDataFile）+ `routes/plugin.ts:187`（透传 workspaceId） | 打通了 workspaceId → 插件 api 断点，使 ffmpeg 产物能写到当前 mini-app 的 data 沙箱 |
| 角色舞台节点（预设角色移动/动作预览） | `components/nodes/CharacterStageNode.jsx` + `components/CharacterStageDialog.jsx` + 预设包 `src/assets/character-presets/free-character-pack/`（20 张 64×64×6列×13行精灵表，Godot 剑与魔法免费合集） | Dialog 内 canvas rAF 游戏：光标点击/拖动或 WASD 移动（行7/8/9=下/左/上跑，向右镜像行8），右侧 13 行动作列表点击循环播放；预设经 `window.AgentSpaces.srcFileUrl` 加载（.png 在 mini-apps.ts SRC_FILE_MIME 白名单）；上游输入图片按同网格切帧作自定义预设；选择持久化 `data.stagePrefs.sheetId`（pack:N / input:N，失效自动回落） |

## 核心约束 / 坑点（去重精选）

- **多层右键菜单的外部点击判定**：`CanvasContextMenu.jsx` 使用宿主 `apps/web/src/components/ui/context-menu.tsx`。子菜单经 Portal 挂到 body，根菜单和所有子菜单浮层必须共享 `data-context-menu-owner`；不能仅用根容器 `contains(target)`，否则按下第三层菜单项时会先关闭菜单，导致选择动作不执行。

1. **节点选中状态**：不要在 decoratedNodes 里覆盖 `selected`（破坏 ReactFlow 内置机制）。selected 自管，selectedId 只用于面板高亮。
2. **NodeResizer**：节点创建必须带顶层 `width`/`height` + `style:{width,height}`，否则 resize 无效。
3. **交互抑制**：NodeShell 内容区 + NoteNode textarea 必须加 `nodrag nopan nowheel` class。
4. **上传图片持久化**：用 `window.AgentSpaces.uploadFile(file)` 拿 http URL（返回 `.url`），不能用 `URL.createObjectURL`（刷新失效）。提交工作流前 `normalizeImageUrls` 补全 origin。
5. **工作流同步超时**：`execute_workflow_sync` 默认 120s，必须传 `max_wait_ms:600000`。解析兜底：end 节点 → data.images → 任意 completed 节点。
6. **中断**：`callPluginTool` 不可中断；中断靠 `stopWorkflow(executionId)`，executionId 通过并行订阅 `workflow:started` 拿到。
7. **媒体节点走独立回调 onGenerateMedia**：产出结构不同（audio/video），不能复用 onGenerate。`runWorkflow` 加 `returnRawEndOutput:true` 跳过图片专用提取。
8. **提示词交互 = 展示+合并（非填充）**：选中提示词库存到 `params.pickedPrompt`，用 PickedPromptBadge 展示；提交时 `[pickedPrompt, prompt]` 去空去重合并。三处表单一致。
9. **多工作区隔离用 configs 子目录**：`configs/workspaces/<id>/{canvas,history}.json`；settings/prompt-library 顶层共享。切换由 activeId 驱动，子 hook 接收 workspaceId 重载。
10. **剪贴板是模块级内存**：`utils/clipboard.js` 用模块级 ref（非 localStorage），刷新失效。焦点在 input/textarea/contenteditable 时放行浏览器原生 Ctrl+C/V。
11. **多选隐藏节点菜单**：`NodeHoverMenu` 仅在节点 hover 或菜单打开时于右上角纵向显示，并要求 `selectionCount <= 1`。
12. **节点快捷操作与底部 Handle**：hover 工具栏固定在节点内部右下角，运行直接复用各节点现有 `handleRun`，删除走 `handleDeleteNodeWithHistoryCheck`。`NodeShell` 底部 source handle 必须渲染在外置 `NodeOutput` 之后，并在产出折叠高度变化时调用 `updateNodeInternals`；右侧 source handle 仍跟随主体。
13. **连线路径自动选择**：`FloatingEdge.getAutoEdgePath` 复刻 codeauto，横纵跨度同时超过 100/80 时用 SmoothStep（圆角 18），否则用 Bezier；`ConnectionLine` 必须复用该函数。画布不再维护或写入 `edgePathStyle/pathStyle`，旧边残留字段直接忽略。
12. **图标从 `@flow-spaces/ui` 命名导入**，不要直接 `import from 'lucide-react'`（不在 allowlist）。
13. **config 初始读取要三重读取**：`getConfig + onConfigReady + onAnyConfigChanged`（挂载时快照可能未 ready）。
14. **生成记录必须双路径都写 history**：节点内「生成」走 handleGenerate，表单「⚡生成」走 useExecutionQueue.submit → onComplete。onComplete 必须也调 addHistory。
15. **节点对话框数据持久化**：业务数据存节点 `data.<featureData>`（经 onUpdate 写回），不要只放 Dialog useState。换输入资源时清旧数据。详见原 handoff 同名章节（git 历史可查）。
16. **输出预览模式是节点级状态**：开关持久化在 `node.data.outputPreviewMode`；画布 Controls 入口只批量把所有节点设为开启。是否有产出只看 `data.output.images`，不能把 `data.images`（上游输入）误判为输出。
17. **vendor 库加载**：fabric/browser-image-compression 走 `(0,eval)` 全局求值；painterro 走 loadVendor + esmSuffix 转 ESM；pixelorama/director-desk 走 iframe + postMessage。
18. **API 参数 schema = 节点即文档**：不要在 tools.js 内联枚举值/写 NODE_PARAMS_SPEC 注入提示词。枚举参数的 options 在节点组件 PARAMS_SCHEMA 里**直接引用 constants 的 OPTIONS**（单一数据源）。
18b. **生成类下拉选项以工作流 inputFields 为准（动态优先、常量回退）**：`utils/workflow-inputs.js` 经宿主内置工具 `list_workflows` 拉取工作流完整 nodes，提取 start 节点 `data.inputFields` 里 select 字段的 options/默认值（模块级缓存 60s + in-flight 去重）。文生图/编辑图片/生成视频节点与两对话框的插件/模型/比例/尺寸/质量/时长下拉**优先用工作流定义**，无数据时回退 constants 常量；工作流新增的未知 select 字段由 `getExtraSelectFields` 自动渲染下拉并随 input 提交（`pickSelectValue` 解析默认值）。执行兜底在 `runWorkflow` 内统一调 `fillWorkflowSelectDefaults`：input 缺失/为空的 select 字段（如新增 `plugin`）自动补工作流默认值，覆盖全部调用方（节点/对话框/分镜/角色卡/agent RPC），**工作流改参数后 mini-app 无需改代码**。agent `canvas.getNodeParams` 的 schema 由 `decorateSchemaWithWorkflowFields` 动态覆盖/追加；`useDecoratedNodes` 给三个生成节点注入 `data.workflowId`（`effectiveWorkflowId`，设置页可覆盖）。给 PARAMS_SCHEMA 加 plugin 之类的静态项时注意：静态 options 为空会被动态装饰覆盖，无需手工同步枚举。
19. **工作区数据目录落地是「单写非双写」**：产图只产生**一份**文件。directory 设了 → 落工作区目录 `{historyId}/{index}.ext` + 返回指向该文件的 `localFileUrl`（走 `/local-file` 路由，被 `isBackendUrl` 识别为后端地址，下游/编辑不二次下载、不怕外链过期）；directory 没设 → 回退落 data 目录。**historyId 必须在调用 generateImages 前生成**（作落地子目录名，与 addHistory 共用同一 id）。改这套逻辑同时改两处调用点：`useWorkflow`（节点内生成）+ `useExecutionQueue.submit`（表单生成）。宿主能力 `saveImageToDir`/`localFileUrl`/`revealAbsolutePath` + 服务端 `write-absolute` 路由已具备，纯 mini-app 改动刷新即生效。
20. **Spine gizmo 坐标只用本地变换**：角色和骨骼 Graphics 同挂 `spineContainer`，`_boneToContainer` 只能应用 `spine.transform.localTransform`；使用 `worldTransform` 会把父容器的 fit/zoom/pan 重复应用，导致首次加载骨骼偏到右下方。
21. **videoEditor 上游视频是合并非覆盖**：videoEditor 是编辑器，用户会上传+编辑视频。`useDecoratedNodes` 对 videoEditor 的上游视频派生用**去重合并**（`[...own, ...upstream]`），不像 videoDisplay 那样覆盖。改这套逻辑见 `useDecoratedNodes.js` 的 upVids 分支。
22. **ffmpeg 插件产物落 mini-app data 目录**：`routes/plugin.ts:187` 已把 workspaceId 透传给 `createBuiltinPluginApi`，插件 ctx.api 有 `getMiniAppDataDir()` / `saveMiniAppDataFile(relPath, buffer)`（返回 httpPath，走 `/api/mini-apps/:id/data/file`）。ffmpeg 的 extract_frames/custom/probe 都用这套，产物不落全局 public/uploads。
23. **videoEditor 播放器常驻且截帧无损**：视频播放器与 `FrameSequencePlayer` 切 tab 时只切显隐，不得条件卸载；隐藏播放器用 `active`/`pause()` 停止播放并保留当前位置。截帧输出原分辨率无损 PNG；`cropRegion` 使用 `0..1` 归一化坐标，框选宽或高小于 1% 无效，框选模式开启时暂停视频并隐藏原生 controls。动画组的派生 frames 必须用 `useMemo`/`useCallback` 保持稳定，精灵图仅随源帧、起止帧、FPS 或列数变化重算。
24. **透传节点优先使用当前派生输入**：`imageDisplay` / `videoDisplay` 有连入边时，继续向下游转发必须优先取 `computeInputImages/computeInputVideos` 本轮派生值（包括空数组），不能回退到节点持久化的旧 `data.images/videos`，否则上游切换历史版本后会向更下游残留旧产出。`videoEditor` 仍按“自身上传 + 当前上游”去重合并。
24. **媒体 URL 不能直接作为 React 列表 key**：工作流可能返回重复 URL（同一图片出现多次），`key={url}` 在历史版本 `1↔2` 张切换时会触发 React 错误复用并残留 DOM。上游输入列表统一用 `occurrenceKeys` 生成“同 URL 出现序号 + URL”的唯一 key。
25. **文本连线是引用，不复制 params**：文字/反推节点的 `data.output.text` 经 `computeInputTexts` 派生到目标的 `data.textInputValues`；目标组件编辑时保留持久化 `data.params` 模板，执行时使用派生值。edge 用 `data.inputType='text'` + `data.inputTarget=<字段 key>`；可选 `data.inputVariable=<变量名>` 只替换同名 `{变量}`。变量值优先级为整字段边 > 变量边 > `data.textVariableValues[field][variable]` 手动 fallback > 原占位符。Tiptap 通过 Decoration 高亮变量，HoverCard 有连线时列出并删除 edge、隐藏输入框，全部断线后显示 fallback 输入。
25. **编辑图片缩略图可直接绘制蒙版**：`EditImageNode` 的输入缩略图悬浮时在底部居中显示并排的编辑/删除图标，编辑动作通过本地 `FileUpload.onEditItem` 打开 `MaskPaintDialog`；蒙版缩略图传 `bottomActions` 复用该底部栏但只显示删除。显隐、绝对定位和按钮尺寸全部使用 `FileUpload` 内的 `.game-asset-upload-thumb*` 作用域 CSS，不依赖 mini-app 源码无法生成的 Tailwind `group-hover` / `bottom-*` 等工具类；绘制快照存 `data.editMaskPaintData`，导出的首张 URL 写入既有 `params.mask`。
26. **本地 FileUpload 上传入口属于缩略图网格**：未达到 `max` 时，紧凑上传入口始终渲染为三列缩略图网格的第一个单元格，后接已有图片；不要恢复为缩略图整行 + 下方独立上传行。
27. **节点产出缩略图操作栏底部居中**：`ImageResult` 的“添加到素材库/删除”按钮统一放在 `.game-asset-output-actions`，悬浮时在图片内部底部居中并排显示；定位、尺寸、显隐必须用组件内作用域 CSS，不要恢复右上/右下负偏移或 Tailwind `group-hover`。
28. **共享 FileUpload 图片预览走 Gallery**：宿主 `packages/web/src/components/ui/file-upload.tsx` 点击图片缩略图调用 `openMediaGallery`，Gallery 只包含有预览 URL 的图片文件并按图片子集定位；缩略图自身悬浮时用 `group/preview` 显示半透明遮罩和眼睛图标，最右侧删除按钮仅在文件行 hover/focus 时显示。该文件是宿主层，修改后必须重启 Web。
29. **画布样式与 Handle**：`bgVariant`（dots/lines/cross）、`snapGrid` 存全局 settings；通用节点用 `NodeHandles` 固定为左/上蓝色输入、右/下绿色输出。旧 `attributionPosition` 仅作为历史冗余字段忽略；分镜动态场景输出 handle 保持专用实现。
29. **自动吸附包含网格与辅助线对齐**：`settings.snapGrid` 开启时，ReactFlow 先按固定网格吸附，`useAlignmentGuides` 再将单个拖动节点与其他可见节点的左/中/右、上/中/下基准线对齐并显示辅助线；匹配阈值固定为屏幕 6px（按 zoom 换算）。多选拖拽不介入，松手、关闭自动吸附或离开阈值后必须清除辅助线。
30. **文件拖拽靠近画布边缘时自动平移**：画布外层统一通过 `useCanvasDragAutoPan` 接管系统文件和 `CANVAS_DROP_MIME` 图片拖拽；72px 热区内按距离加速，四角同时沿双轴平移。位移必须通过受控 `setViewport` 更新，mini-app renderer 的 `useReactFlow()` 实例不保证暴露 `panBy`。`drop`、`dragend`、离开画布和组件卸载都必须停止动画帧，不能影响节点类型拖拽。
29. **复制并应用节点属性有剪贴板与素材实例两个入口**：粘贴单个节点时，若当前至少选中一个节点且全部与来源同类型，先由 `PastePropertiesDialog` 选择字段；当节点所属分组处于“按上传素材执行”且至少有两个素材 run 时，节点顶部工具栏另有“应用到其他节点”入口，目标是其他素材 run 中同一 nodeId 的节点快照，不是画布分组内其他节点。字段默认全不选，列表顶部提供“全选/反选”；`params` 按子字段展开，`output/images/videos/status/loading/error` 等产出、派生输入和运行态字段不参与属性应用。素材实例模式复制 `uploadedImages` 时必须排除来源的 `groupAssetInputUrls`、保留每个目标 run 的 `groupAssetInputUrls`，只替换人工上传图；双槽 `first/second.uploadedImages` 同样处理，并同步更新 `assets.templateNodeStates` 供后续新 run 继承。多节点剪贴板直接沿用原粘贴行为。
30. **分组“运行所有”必须先选 execution runs，再串行执行**：点击 `GroupExecutionToolbar` 的“运行所有”先弹出缩略图选择框，默认全选，支持全选/反选；仅选中的 runs 进入串行队列，单个 run 内沿用组内可执行节点的并行批量运行。每次切换后等待画布提交再构建执行参数，完成后把当前 nodes 保存回该 run，最后恢复启动前的 activeId。素材缩略图下显示 queued/running/done/error/stopped 标签；分组运行期间按钮改为“停止所有”，点击后停止后续队列并取消当前分组内正在执行的节点。运行期间允许切换实例，但禁止切模式、上传、删除和拖连线。
29. **边颜色是展示态且每边不同**：`decorateEdgesForSelection` 按 edges 顺序用 `getEdgeColor(edge,index)` 为路径、箭头和标签分配独立颜色；变量 Decoration 必须复用同一函数和同一 edges 顺序，确保 `{变量}` 与对应 edge 同色。颜色不写入持久化 edges；label 仅在边关联选中节点时显示，使用原生 SVG `rect + text`。
30. **宿主 Chat 内嵌使用 Host Slot，不复制 Chat 实现**：manifest 配置 `agentChatPlacement: "mini-app-slot"` 后，`MiniAppPreview` 将现有 `MiniAppAgentDock` 通过 React Portal 挂到 RightPanel 注册的 `agent-chat` DOM 插槽。mini-app 经 `window.AgentSpaces.registerHostSlot/updateHostSlotState` 注册插槽和同步 tab 状态；Chat 会话、流式响应、权限和对话框仍归宿主管理。插槽激活状态独立于 DOM 保存，mini-app 重载后可恢复 Chat tab。
30. **节点自定义标题存 `data.title`**：`NodeShell` 与 `NoteNode` 的 Header 通过 `EditableNodeTitle` 点击原位编辑，空标题回退节点类型中文名；Agent 使用 `add_node.title` / `add_nodes[].title` / `update_node.title`，旧 `label` 参数仅作兼容。
30. **图片原图与缩略图分离**：工作流图片仍以 `images: string[]` 保存和传给 Gallery/拖拽/下载/下游执行；并行保存 `resources: [{url,thumb}]`，其中 `thumb` 只用于 `<img>` 缩略展示。`computeInputImages` 会把资源派生到 `data.imageResources`，imageDisplay 使用 `data.resources`。旧数据或缩略图失败时必须回退 `thumb || url`，不要把 `images` 改成对象数组。
31. **旧数据补缩略图走调试菜单**：Toolbar「调试 → 一键补缩略图」扫描当前工作区节点、生成记录和素材库，按原图 URL 去重并复用已有 thumb，最多 4 并发调用 `generateImageResources`。回写使用 `save_canvas` / `save_generation_history` / `save_asset_library`；后两者必须保留 resources/thumb，不能用逐条 add_history（会产生重复记录）。
30. **队列中断必须同步清节点状态**：`useExecutionQueue.cancel` 通过 `onCancel(job)` 立即让 Canvas 把 `placeholderNodeId` 写为 `loading:false,status:'cancelled'`；异步任务的晚到结果用 `cancelledJobIdsRef` 丢弃，中断异常不能再走 `onError` 覆盖节点状态。
30. **宿主 taskEvents 必须增量全量分发**：`mini-app-renderer.tsx` 不能只取 `taskEvents.at(-1)`；React 会批处理多个并发 WS 事件，只发最后一条会让其余 `ctx.requestClient` 请求超时。使用事件对象游标把本轮新增项逐条送给 `onTaskEvent` 监听器。
31. **输出分组/标签只扩展 resources**：图片协议保持 `output.images: string[]`；对应的 `output.resources[]` 可选增加 `groupName`、`label`。`ImageResult` 用 `groupName` 渲染可折叠分组、用 `label` 在缩略图右上角显示 badge；缺字段的旧数据保持原布局。视频编辑器导出的每张精灵图把动画组名称写入对应 resource 的 `groupName`，不得把 images 改为对象数组。
32. **视频切换清理不能在首次挂载执行**：`VideoEditorDialog` 的 `currentVideo` effect 仅在前后视频 URL 确实变化时清空 `frames/animGroups/videoInfo`；必须用 ref 记录前值并跳过首次挂载，否则刷新页面会把已持久化动画组立即写成空数组。
33. **网格拼接编辑态独立持久化**：原 `ipSpriteMerge` 节点对外名称为“网格拼接”，仍走 `sprite-merge` 与 `onProcessLocal` 的历史/状态链路。编辑器顺序及列数、间隔、抠图、统一背景存 `data.gridStitchData`，混合上传/上游输入通过 URL 顺序表恢复；输入删除时丢弃旧 URL，新输入追加。`CutoutSettings` 与 Sheet 拆分编辑器共享，修改时必须保留拆分器普通模式常驻吸色入口；网格编辑器的吸管从左侧原图取色，坐标必须按 `object-contain` 显示范围映射。左侧网格固定铺满可用高度、图片保持 contain，禁止恢复滚动容器或正方形单元格约束。
34. **边标签跟随节点 hover**：`decorateEdgesForSelection` 的选中态只负责边强调样式；关联边 label 由 `Canvas` 传入的 `hoveredNodeId` 控制，鼠标离开节点后立即隐藏，不把 hover 状态写入持久化 edges。
35. **图片排序时隐藏 HoverCard**：`FileUpload`、`UpstreamImageList`、`ImageResult` 在排序拖拽期间统一向 `ImageHoverCard` 传 `disabled`；拖拽开始立即关闭预览，结束后恢复普通悬浮预览。
36. **编辑图片引用编号从 1 开始**：`EditImageNode` 的参考图 mention key 使用 `#1/#2/…`，`promptToText` 转纯文本时原样输出该 key；编号顺序必须与提交的 `input.images` 一致。
37. **手动连线依赖 MarkerType 导入**：`Canvas.jsx` 的 `addConnections` 使用 `MarkerType.ArrowClosed`，必须从 `@xyflow/react` 显式导入 `MarkerType`；renderer 已暴露该符号。
38. **分组素材实例执行必须冻结唯一节点身份**：每个 run 用 `nodeIds[templateNodeId]` 保存由 `groupId + runId + templateNodeId` 稳定生成的执行节点 ID。单节点、队列批量、运行所有和 Agent RPC 发请求时都携带固定 `executionTarget`；运行状态、取消、历史和最终产出只能按该 target 写回对应 run，禁止在请求完成时读取当前 `activeId` 认领结果。队列活动集合使用 `executionNodeId`，不能再用实例间重复的 `placeholderNodeId` 去重。
38. **分组激活优先约束键盘全选**：按 `Ctrl/Cmd+A` 时若 `useGroupOperations.selectedGroupId` 有效，只选中该分组（含嵌套子分组）的节点；未激活分组时才沿用“从当前已选节点推断最小包含分组，否则全画布”的逻辑。节点右键菜单可复制 `{id,type,typeLabel,title,position,data}` JSON，并可在源节点右侧创建、连线一个图片展示节点；新节点继承源节点的直接分组归属。
39. **图片工作流节点保留执行日志入口**：`generateImages` 通过 `runWorkflow.onExecution` 保留 `execute_workflow_sync` 返回的 `executionId`，节点完成后把 `{workflowId,logId}` 写到 `data.workflowExecution`；文生图/编辑图片底栏按钮新窗口打开 `/workflows/<workflowId>?logId=<logId>`。新一轮执行开始时先清空旧入口。
39. **粘贴节点保留可用的上游入边**：`copyNodes` 保存选中节点之间的内部边，以及外部节点指向选中节点的入边；`pasteNodes` 将目标改为新节点 ID，上游源节点仅在目标画布仍存在时沿用原 ID。跨工作区粘贴不得创建悬空边，选中节点指向外部下游的出边不复制。
40. **外网图片进入持久后台下载队列**：图片节点先写回工作流外链，再提交 `persist-images` 到 mini-app background service。`src/background.js` 在服务端保存到工作区 directory（未配置则 data/downloads），把目标节点及生成历史中的精确 URL 替换成本地 HTTP 地址；任务状态存 `configs/download-queue.json`。任务必须携带 `workspaceId/nodeId/historyId`，分组实例还必须携带冻结的 `executionTarget`，页面刷新不影响下载。
41. **派生按边类型过滤**：`computeInputImages` / `computeInputVideos` 会跳过 `edge.data.inputType` 与自身媒体类型不符的边（旧边无 inputType 保持原行为）。双产出节点（videoEditor 同时有 output.images 精灵图与 output.videos）连出的视频边不得把精灵图混入目标 `data.images`。depthExtract 是双产出节点：仅产出视频时按 video 连线（`getNodeEffectiveOutputType`），图+视频混合按 image。
42. **深度节点视频转换超时与串行**：Depth Anything 服务端同时只允许一个视频任务（409），多视频必须串行；视频动作用独立 `video_timeout`（默认 10 分钟）做总预算，不能复用单图 `timeout` config（120s 会掐死长视频）。
43. **节点底部操作块固定 footer**：NodeShell 会把带 `data-fixed-footer` 的直接子元素整体抽到节点底部固定 footer（不随表单滚动，位于 `overflow-auto` 内容区之外）；生成类节点（文生图/编辑图片/图像处理/抠图/深度提取/配音/视频/工作流/反推提示词）的「执行/取消按钮 + 已取消/错误提示」统一用该标记包裹。旧的「单个 w-full button」自动识别仍兼容。
44. **SVG presentation attribute 不支持 var()**：`fill="var(--card)"` 解析失败回退 `none`（图形静默不可见）；引用主题变量必须走 `style={{ fill: 'var(--card)' }}`。RightPanel 的 organic-notch 缺口即因此踩坑两轮。
45. **网格拼接新旧双轨**：新节点 `gridStitchStudio`（iframe 工作台，协议/重建见 Vendor 资源条目）已取代菜单里的 `ipSpriteMerge`（label 改「网格拼接（旧版）」）；旧节点的 NODE_TYPES/processor 映射/ImageProcessNode 分支/image-ops sprite-merge/存量 canvas.json 全保留——删旧链路会破坏存量画布。注册共 8 处：`utils/constants.js`（NODE_TYPES/NODE_META/IMAGE_TAGS + **IMAGE_RECEIVER_NODE_TYPES 图片接收注册表**——连线目标白名单（connection-targets.js）与输入派生白名单（input-images.js isReceiverType）均由它派生，新增图片接收节点只改这一处；2026-11-26 gridStitchStudio 首日两处白名单各漏一次，用户报「不支持连接图片展示节点」「连了线但表单不显示已连接」，随后重构合并）、`utils/canvas-constants.js`（组件/菜单/尺寸/initialData）、`src/api/constants.js`、`src/api.js`（legacy 声明区）、`src/tools.js`、`manifest.json` agents[0] systemPrompt。

## 工作区数据目录（产图落本地）

用户可在新建/重命名工作区时用 FolderPicker 选一个宿主机绝对路径作为「数据保存目录」。设了之后，该工作区产出的图片**只产生一份文件**，落在 `<目录>/<historyId>/<index>.<ext>`，画布/历史/编辑节点共享指向该文件的 http URL。

**数据流（directory 驱动落地）**：
```
generateImages(..., {deferPersistence:true})  ← 节点先拿外链并写回 output/history
  └─ useDownloadQueue.enqueue({workspaceId,nodeId,executionTarget,historyId,urls})
       └─ src/background.js（Node 服务端）下载并原子替换 canvas/history URL

generateImages(..., {deferPersistence:false}) ← 分镜/角色库等非节点流程
  └─ persistImagesToBackend 维持同步落地
```

**historyId 前置**（关键时序）：两个调用点都在调用前 `genId('hist')`，落地子目录与 addHistory 复用同一 id：
- `useNodeExecutions.handleGenerate`：histId 在 runWithConcurrency 前生成，作 runWorkflow 第三参（多次调用同批落到同一子目录）。
- `useExecutionQueue.submit`：histId 在入队时生成，传给 generateImages，onComplete 第三参传出给 Canvas addHistory。

**directory 来源链**：`Canvas.activeWorkspace?.directory`（来自 workspaces.json，create/rename_workspace 写入）→ `useWorkflow(directory)` / `useExecutionQueue({directory})`。

**依赖的宿主/服务端能力**：
- `window.AgentSpaces.saveImageToDir(url, dir, filename)` — fetch 图→base64→写绝对路径，filename 无扩展名时按 content-type 自动补全。
- `window.AgentSpaces.localFileUrl(absPath)` — 绝对路径→`/api/mini-apps/:id/local-file?path=...` http URL。
- `window.AgentSpaces.revealAbsolutePath(absPath)` — 在文件管理器定位（重命名对话框「打开文件夹」按钮用）。
- 服务端 `POST /api/mini-apps/:id/data/write-absolute` — 写任意绝对路径，filename 支持子路径（拒绝 `..`/逃逸）。
- `mini-app-background.ts` 为自定义后台 handler 提供 `readConfig/updateConfig/saveImage`；修改该宿主服务后需重启 server。

**workspace 字段**：`workspaces.json` 的 `workspaces[]` 增加 `directory?`（可选，留空不存键）。`CreateWorkspaceDialog` 复用为创建/重命名双模式（mode 区分，重命名模式可改 directory + 打开文件夹）。

**未覆盖**：媒体节点（音频/视频）仍走 data 落地，未接工作区目录。

## 分镜创作节点

- `storyboard` 节点在节点表单内直接维护 `sourceText + scenes[] + params`，不使用独立分镜编辑对话框，也没有源“文案转分镜”应用的项目管理。
- “AI 拆镜”是节点顶部按钮入口，默认不渲染文案输入区；展开后调用设置中配置的 `storyboardAgentConfigId` + `agent_run`，解析后把角色按名称合并到当前工作区角色库。
- 分镜 Agent 在全局 `SettingsDialog` 里通过 `openAgentEditor` 配置，与 BBox/反推/提示词优化 Agent 同款；节点内不保存 Agent ID。
- storyboard 节点顶部“角色库”按钮打开宿主 `Dialog`，对话框内复用角色管理面板；数据仍持久化到 `configs/workspaces/<id>/storyboard-characters.json`，写入统一走 `services/canvas.js`。
- 角色库“生图”打开 `CharacterImageGenerationDialog`，使用文生图/图生图两个 Tabs；提交时立即把模式、两个图片预设和图生图参考图写入角色 `generationParams`。
- 分镜卡片的旁白、画面提示词、动画提示词均有可见 label。节点顶部设置图标打开统一四 Tab Dialog，并保存 `params.textToImage/editImage/video/voice`；`utils/storyboard-generation.js` 负责兼容旧扁平字段。
- 每张分镜只通过 Avatar Group 展示当前 `characterIds` 对应角色；加号打开 checkbox 多选角色选择器，不再平铺整个角色库 badge。
- scene 图片使用宿主 `Masonry` 三列瀑布流并在加载后记录自然宽高比；scene 列表左侧的 sticky 垂直导航使用首图或序号，点击对应 DOM ref 执行平滑滚动。
- scene 列表右侧有一一对应的输出 handle 列表；该列表绝对定位在 `NodeShell` 外部，避开节点卡片的 overflow 裁剪。handle ID 为 `storyboard-scene:<sceneId>`，缩略项展示首图/媒体类型和素材数，无素材时保留禁用项。
- 分镜卡片仅通过 `GripVertical` 手柄触发 HTML5 拖拽；落点排序后统一重写 `scenes[].index = 1..N` 并经节点 `data` 持久化。
- 单镜/批量图片、视频、语音生成复用 `generateImages/generateVideo/generateAudio`，结果追加到对应 `scene.images/videos/audios` 并在分镜卡片底部原位预览，不自动创建画布展示节点。
- 图片生成有角色主参考图时使用 `editImageWorkflowId + params.editImage`，否则使用 `textToImageWorkflowId + params.textToImage`；视频、配音分别透传 `params.video`、`params.voice`。
- 分镜 handle 的素材由 `utils/storyboard-assets.js` 从 `scene.images/videos/audios` 派生。多素材连接先在 `ConnectionTargetDialog` 选素材，再按素材类型过滤目标输入；选中项写入 `edge.data.sourceAsset`，输入派生只转发该 URL。
- 动态 handle 依赖 React Flow `useUpdateNodeInternals`；宿主 mini-app renderer 已暴露该既有导出，修改宿主后需重启 web。

**关键文件**：`components/nodes/StoryboardNode.jsx`、`components/StoryboardGenerationDialog.jsx`、`components/ConnectionTargetDialog.jsx`、`components/nodes/AudioDisplayNode.jsx`、`components/right-panel/CharactersTab.jsx`（仅作为角色对话框内容复用）、`hooks/useStoryboardOperations.js`、`hooks/useCharacterLibrary.js`、`utils/storyboard.js`、`utils/storyboard-assets.js`、`utils/storyboard-generation.js`、`utils/connection-targets.js`。

## 新增节点 Checklist

1. `utils/constants.js`：`NODE_TYPES` 加 key，`NODE_META` 加 {label, color}，`IMAGE_TAGS`（如产出图）。
2. `utils/canvas-constants.js`：`NODE_COMPONENTS` 注册组件，`ADD_NODE_ITEMS` 加 `{type, category}`（category 取值 generate/image-process/edit/media/util，见 `right-panel/constants.js` 的 `NODE_CATEGORIES`），`DEFAULT_SIZE`/`initialData` 加默认，`computeInputImages.isReceiverType`（如接收上游图）。
3. `components/nodes/XxxNode.jsx`：写组件（用 NodeShell 外壳，内容加 nodrag nopan nowheel）。
4. `src/api/constants.js`：`VALID_NODE_TYPES` + `NODE_LABELS` 加新类型（agent add_node 校验）。
5. `src/tools.js`：`NODE_TYPE_ENUM` + `NODE_TYPE_DESC` 加新类型（agent 工具 schema）。
6. ~~`components/RightPanel.jsx`：`ADD_ITEMS` 加卡片~~ → 已单一化（2026-11-19）：右侧面板/历史 tab 的 `ADD_ITEMS` 从 `ADD_NODE_ITEMS` 派生（`right-panel/constants.js`，label 取 NODE_META + 3 个短名覆盖），只需第 2 步即可。
7. **有枚举参数**：节点组件 `export const PARAMS_SCHEMA`（options 引用 constants OPTIONS），`canvas-constants.js` 的 `NODE_PARAMS_SCHEMA` 加映射。
8. **生成类节点**（agent 可执行）：`useCanvasAgentRpc.js` 的 `buildNodeExecution` 加分支 + `canvas.executeNode` case 的 `GENERATABLE` Set 加 type；本地渲染类分支返回 `{kind:'<type>', params}` 并在 execute_node 分发处调 `ctxRef.current.on<Type>`，Canvas.jsx 的 `useCanvasAgentRpc({...})` 注入对应 scoped 回调（参照 pixelBuilding/onPixelBuilding）。
9. **本地产图节点**（浏览器端渲染，非云端工作流）：参照 `utils/pixel-building.js` + `useNodeExecutions.js` 的 `handlePixelBuilding`（runProcessor 范式外的独立 handler，产出 ImageData[] → `imageDataToUrl` 上传）。
10. **对话框编辑态**：遵守约束 #15（data.<featureData> 持久化）。

## 新增 Agent Checklist

1. `manifest.json` 的 `agents[]` 加一项：`{id, name, avatar, systemPrompt, suggestions}`。
2. 零宿主改动、零源码改动，刷新即生效。
3. systemPrompt 里引用工具能力即可，工具描述自解释（不要重复列枚举值）。

## Agent 工具清单（api.js）

- `add_node` / `add_nodes` — 建节点（可选 groupName 归组，可选 data 预填参数）
- `list_nodes` / `get_canvas` — 查节点（可按 type 过滤）
- `connect_nodes` / `connect_batch` — 连线
- `delete_node` / `delete_edge` — 删除
- `update_node` — patch 节点 data
- `get_selection` — 查选中节点
- `get_node_params` — 查节点参数 schema（改枚举参数前必查）
- `arrange_group` — 按分组 id/名称对组内节点做横向、纵向或网格编排
- `execute_node` / `execute_nodes` — 执行生成类节点（可选 waitForResult 等待产出）

## Vendor 资源（需要时读对应源码）

- `vendor/pixel-art-lighter/` — 像素打光 Pixel Art Lighter v3.6.1（由单文件 HTML 拆分，无构建步骤）：`index.html` + `style.css` + `js/` 15 个 ES modules（13 个原工厂函数 + `main.js` + `host-bridge.js`），iframe + 同源 postMessage（前缀 `pal:`，协议见上「像素打光节点」节；父端 `components/PixelLighterDialog.jsx`）。独立浏览器打开 `index.html` 行为同原版（宿主桥自动关闭）；Cloudflare beacon（原文件行 7063-7066）未随迁。
- `vendor/sprite-stacking/` — danielwh2/sprite-stacking 四视图→假 3D 精灵（MIT，`skills/sprite-stacking/scripts/views_to_slices.py` 切片/渲染核心 + `viewer.html` 单文件查看器）；`server/` 子目录为自建 wrapper（`sprite_stack_server.py` + `requirements.txt`：numpy/Pillow/imageio-ffmpeg），服务 `services/sprite-stack.js` 经 local-python-program 复制 3 文件安装。无构建；clone 后已删 `.git`。
- `vendor/sprite-stack-studio/` — 精灵堆叠工作台（自建独立网页应用，无构建，原生 ESM：`index.html` + `js/app.js` + `js/host-bridge.js`）；iframe + 同源 postMessage（前缀 `sst:`，协议见上「精灵堆叠节点」节；父端 `components/SpriteStackDialog.jsx`）。载入四视图自动 carve 一次；独立打开时宿主桥自动关闭（仅预览）。`samples/sample-views-car.png`（1224×480，`tmp/gen_sample_views.py` 生成）为示例四视图样张，可直接上传节点测试。
- `vendor/pixelorama-web/` — Godot 4.7 导出像素编辑器，iframe + postMessage（pxr-load/pxr-export），COOP/COEP 由自带 SW 注入。改 GDScript 后需 Godot 重新导出 pck。
- `vendor/litecanvas/` — LiteCanvas 轻量图片编辑器（React+Konva+TS 源码 + vite 构建产物 `dist/`），iframe + 同源 postMessage（`litecanvas:ready/load-images/export/exported`，桥接在 `vendor/litecanvas/src/services/hostBridge.ts`；父端 `components/LiteCanvasDialog.jsx`）。每张输入图一个标签页，多图导出；改 TS 源码后需在目录内 `bun install && bun run build` 并删除 node_modules。示例图层（App 初始化/TopBar 菜单/空态按钮/sampleGenerator.ts）已删除。
  - **蒙版绘制模式（2026-11-26）**：URL 带 `?mode=mask` 打开 dist 时 `main.tsx` 改挂 `MaskPaintApp`（不渲染 TopBar/LeftToolbar/RightPanel，隐藏编辑器工具栏）。协议常量 `litecanvas:mask-ready/-load/-change/-export/-exported`（桥接 `vendor/litecanvas/src/services/maskBridge.ts`）；`components/MaskPaintApp.tsx` 原生 canvas 绘制（无 fabric）：画笔/套索/矩形/橡皮 + 大小滑条 + 颜色预设 + undo/redo/clear + 多图缩略图条，离屏 maskCache（imgW×imgH 透明底+includeSource+ops 增量画）。`mode:'binary-mask'`（Spine 部件重绘）输入图作初始蒙版+锁白色 `setColor('#ffffff')`；`exportMode:'alpha-mask'` 导出 RGB 全黑+涂出区透明（destination-out），默认 black-white 黑底白笔。重建：目录内 `npm install && npm run build`（vite，tsc --noEmit 过）。
  - 宿主端 `components/MaskPaintDialog.jsx` 已从内置 fabric.js 版（863 行）重写为 iframe 壳（~290 行）：props 契约不变（open/inputImages/initialData/mode/exportMode/onDataChange/onSave/onClose，调用方 SpineEditorDialog/EditImageNode/MaskPaintNode 无感）。就绪后 dataUrl 注入（按 inputSignature 指纹去重、快照 inputSignature 匹配才恢复 initialOps）；`litecanvas:mask-change`（防抖 250ms）经 onDataChange 写回 `{inputSignature, perImage:{[url]:{imgW,imgH,ops}}}`（与旧格式一致，旧快照可直接恢复）；导出→父端逐张 uploadFile→`onSave(httpUrls)`→`onClose()`（导出成功后关闭）。
  - **裁切选区模式（2026-11-26）**：URL 带 `?mode=crop` 打开 dist 时 `main.tsx` 改挂 `CropApp`（同样不渲染 TopBar/LeftToolbar/RightPanel）。协议常量 `litecanvas:crop-ready/-load/-apply/-applied`（桥接 `vendor/litecanvas/src/services/cropBridge.ts`）；`components/CropApp.tsx` 移植原 CropDialog 选区交互（百分比 rect 0-100 + 比例锁定 RATIO_OPTIONS + MIN_PCT=2 + fitLockedRect + 四角手柄 + 三分线 + box-shadow 遮罩），仅做**选区交互**：宿主点「裁切」发 `crop-apply`，iframe 回 `crop-applied {rect,imgW,imgH,ratio}`，**像素裁切仍由宿主 PROCESSORS.crop（mode:'custom'）本地执行**——onRun 契约/生成记录/参数持久化/历史重放全部保留。**本机坑（2026-11-26 修复）**：`useCropBridge`/`useMaskBridge` 监听 effect deps `[]` 捕获首帧闭包，message 回调里**读** state（非 setter）必须经 ref 镜像（CropApp 的 imgRef/rectRef/naturalRef/ratioRef、MaskPaintApp 的 entriesRef 同理）——曾因 onApplyRequest 直读 useState 的 img/natural 拿到初始 null，报「裁切失败：裁切图片未加载」（图能显示是因为 onLoad 只调 setter，setter 引用稳定）。
  - 宿主端 `components/CropDialog.jsx` 已从内置选区实现（322 行）重写为 iframe 壳（~250 行）：props 契约不变（open/images/onClose/onRun，调用方 CropNode + Canvas 快速路径零改动）。就绪后 dataUrl 注入全部图（选区在首图交互、多图同选区，按 `inputs.join('|')` 指纹去重）；底部「裁切」按钮 post `crop-apply`，收 `crop-applied` 后 `await onRun({mode:'custom', x:round2(rect.x), y, w, h}, list)` 成功→`onClose()`，异常→setError 保持 running（与旧 handleSubmit 一致）。
- `vendor/gridstitch-studio/` — GridStitch-Studio 网格拼接工作台（React19+TS+Vite 源码工程 + `dist/` 构建产物，2026-11-26 自 E:\GridStitch-Studio 整体迁入），iframe + 同源 postMessage（`gridstitch:ready/load-images/export/exported`，桥接在 `vendor/gridstitch-studio/src/services/hostBridge.ts`（useHostBridge(store) 挂在 App.tsx，自定义 useAppStore 非 zustand 故传 store 对象）；父端 `components/GridStitchStudioDialog.jsx`）。多图输入整批导入为拼接帧（loadImageFiles+addFrames replaceAll），导出 exportCompositeImage 单图集回传。节点 `gridStitchStudio`（菜单 image-process 分类，取代旧 `ipSpriteMerge`；旧节点全链路保留兼容存量画布，仅菜单不再列出）。重建：目录内 `npm install && npm run build`（vite.config.ts 已设 `base:'./'`）；**本机坑**：esbuild>1MB transform 走 inputFS 临时文件、Go 侧 os.Remove 被 Access denied（杀软/POSIX-delete 竞态），构建前需 patch `node_modules/esbuild/lib/main.js` 的 `input.length > 1024*1024` 阈值为 1GB 强制走 stdin，构建后删 node_modules。
- `vendor/director-desk-web/` — storyai-3d-director-desk 构建产物，iframe + postMessage（director-desk-ready/captures-sent/panorama）。
- `vendor/camp-builder/` — 场景搭建器（Vite+React 独立源码工程，`src/` + `public/assets/` 素材 + `dist/` 构建产物随仓库提交），iframe + postMessage（`camp:*`，桥接 `vendor/camp-builder/src/host.js`；父端 `components/CampBuilderDialog.jsx`）。改源码后需在目录内 `npm install && npm run build` 重建 dist（node_modules 不提交，本地 `dist/` 用子目录 `.gitignore` 反包含）。
- `vendor/protocraft-ui/` — UI 原型绘制（ProtoCraft，由单文件 HTML 拆分）：经典 script 01~16 按序加载，`15-host-bridge.js` 与 `components/UiPrototypeDialog.jsx` 用信封式 postMessage 通信（`protocraft:ready/init/state/exports/export-failed`，payload:{project|images|message}）；多页面数据 `state.pages`（state.elements 恒为活动页引用，重赋值后必须 `syncActivePage()`）；合并组用 `el.groupId`（`14-groups.js`，选区自动扩展 `expandSelectionToGroups()`）；每页 PNG 经离屏 SVG 导出。节点数据 `data.protoData` 持久化工程草稿（防抖 500ms 上报）。
- `vendor/protocraft-ui/` 布局与 AI UI 图（第 4 轮）：工具栏移到画布下方常驻条 `#canvas-toolbar`；画布上方 `#pages-strip/#strip-items` 缩略图条（页面 SVG 快照 + AI 图 + 生成中占位 + 「+」加号）；`#ui-image-viewer` 全画布查看 AI 图（点击页面缩略图返回编辑）。新消息：iframe→父 `protocraft:request-image-edit`（当前页 dataUrl），父→iframe `protocraft:ui-images`（{images,pending,justFinished}）/`init` 附带 `{uiImages,pending}`。AI 生成走节点 `onGenerate(id,'editImage',{workflowId:WORKFLOWS.edit_image,input})`，完成由 UiPrototypeNode effect 把 `data.output.images` 追加进 `data.uiImages=[{id,url,label}]`（lastAppendRef 防重），生成期间 `data.uiGenPending={prompt,startedAt}`；对话框内嵌 NodeFormDialog（editImage 表单）提交即触发，对话框可关闭、生成归属节点。
- `vendor/protocraft-ui/` 渲染前后对比（第 5 轮）：`uiImages` 条目新增 `sourceUrl`（生成时 `task.input.images[0]`，经 `uiGenPending.sourceUrl` 带入），AI 图缩略图右上角对比图标仅在有 `sourceUrl` 时渲染（嵌套 button，strip click 委托先拦 `button[data-compare]` 再走查看模式，两模式互斥）。`#ui-compare-viewer` 对比视图：`#compare-stage`（pointerdown/move + setPointerCapture）拖动分界，`#compare-after-img` 用 `clip-path: inset(0 X% 0 0)` 裁剪，`#compare-divider` 白色竖线+⇄手柄跟随；frame 尺寸按 before 图 naturalWidth/Height 等比 fit（load once 后 `fitCompareFrame`+`setCompareRatio(0.5)`），函数在 13c-pages.js（`showUiCompare/hideUiCompare/setCompareRatio/fitCompareFrame/bindCompareEvents`），`clamp` 来自 03-utils.js。
- UI 原型生成表单参数记忆（第 5 轮修复）：「+」表单每次空白 → 现在预填 `lastParams('editImage')`。链路：`useLastParams`（configs/workspaces/<id>/last-params.json，按工作区×nodeType）→ Canvas `getLastParams` → `useDecoratedNodes` 注入 `data.getLastParams`（**注意：onGenerate/onUpdate 等回调都注入在 node.data，不在顶层 props**，UiPrototypeNode 曾误从 props 解构 onGenerate 导致生成从未发起）→ UiPrototypeNode 传 `initialEditParams` → Dialog 快照 `formInitialParams` → `NodeFormDialog` 新 prop `initialParams`（open effect 应用 prompt/model/aspect/size/plugin；提交仍走 handleGenerate 内 saveLastParams 回写，形成闭环）。Canvas 层 formState 也支持 `initialParams` 透传。
- UI 原型取消生成（第 6 轮）：缩略图条「生成中…」占位改为可点 button（`dataset.action='cancel'`，hover 变红+✕ 图标）→ 弹 `#modal-cancel-gen` 确认框（13c-pages.js bindStripEvents 内绑定：dismiss 关闭 / confirm → `postToHost('protocraft:request-cancel-generate')`）→ Dialog 监听后 `onCancelGenerateRef` → UiPrototypeNode `handleCancelGenerate` → `data.onCancelProcess(id)`（useNodeExecutions.handleCancelProcess：标记 aborted + stopWorkflow / abortController，立即置 status='cancelled'）→ 既有 effect 清 `uiGenPending` → Dialog 推 `protocraft:ui-images {pending:null}` → iframe 占位消失，晚到结果被画布中断机制丢弃。
- NodeFormDialog 提示词升级 tiptap（第 6 轮）：用户反馈「+」表单是 textarea 而节点本体是富文本。根因：EditImageNode 用 `TextVariableEditor`（包宿主 `@flow-spaces/ui` 的 `PromptTextEditor`，valueFormat html，@ 引用 #1/#2… 输入图），而 NodeFormDialog/NodeExecuteDialog 均用 AutoResizeTextarea。修复：①`editPromptToText`（R0/R1 旧关键字→#N 归一+HTML→纯文本）从 EditImageNode.jsx 上移到 utils/workflow.js 导出，两处共用 ②NodeFormDialog 提示词区换 TextVariableEditor（data={{}} 全可选链安全；references=表单输入图按提交顺序 [...referenceImages,...images] 映射 #1..#N；提交 merged 用 editPromptToText 转换）③lastParams 恢复纯文本时无 '<' 则 \n→<br>（tiptap 按 HTML 解析否则丢换行）。EditImageNode 的 promptToText import 已清（改用 editPromptToText）。workflow.test.js 因缺 @babel/standalone 在本机跑不了（环境问题）。
- UI 原型查看器操作条 + 对比穿透 + UI 徽标（第 7 轮）：①`#ui-image-viewer` 按钮区改 5 图标按钮（download 导出下载/import 导入画布/edit 编辑/compare 对比/delete 删除，02-state dom 对应 5 个新 id，原 `ui-image-viewer-open` 移除）；13c-pages.js 新函数 `downloadActiveUiImage`（a[download] 同源直下）/`importActiveUiImage`（createComponentElement('image')+el.src=图 URL+320 宽画布居中插入当前页）/`editActiveUiImage`（postToHost request-image-edit {image:http URL}）/`deleteActiveUiImage`（乐观删+postToHost protocraft:delete-ui-image {id}）。②AI 图缩略角标由对比按钮改「刷新」`button[data-refresh]`→`regenerateUiImage(id)`：条目有 prompt → postToHost protocraft:request-regenerate-ui-image {id}（Dialog 找条目→onRegenerateUiImage({id,url,sourceUrl,prompt,model})→Node `handleRegenerateUiImage`：pending 带 prompt/model/sourceUrl + onGenerate input {images:normalizeImageUrls([sourceUrl||url]),prompt,model:img.model||DEFAULT_MODEL}）；无 prompt（旧数据）→退化 request-image-edit {image:sourceUrl||url} 弹编辑表单。`uiImages` 条目现带 `prompt`/`model`（additions 从 uiGenPending 带入），Dialog request-image-edit 支持 http URL 直用（仅 data:image 才 uploadFile）。③对比/大图查看模式不再穿透选组件：两 viewer 上 pointerdown/move/up/click/dblclick/wheel/contextmenu 全 stopPropagation（bindStripEvents 内数组循环绑定）+ bindKeyboardEvents 开头 viewerActive 时仅放行 Escape。④生成传图默认盖 UI 徽标：`buildPageSvgString(page,includeAnnotations,opts)` opts.uiBadge 时右上角紫色 #7C3AED 圆角 rect+『UI PROTOTYPE』text（badgeW=max(96,canvasW*0.09)），`renderPageToDataUrl` 透传 opts；仅 requestImageEdit 传 {uiBadge:true}（导出到节点/缩略图不带）。⑤07a-render.js image 组件支持 el.src 真图渲染（clipPath rx 圆角+image href preserveAspectRatio slice），导入画布的 AI 图可见。
- UI 原型生成入口重构 + 文生 UI + 真·子页面模型（第 8 轮，含 11-22 二次返工）：**数据模型：page 增可选 `parentId`（string|null）**——顶级页显示在左侧「页面」列表（renderPagesList 只列 `!parentId`，名称后缀「+N子页」），子页面在**顶部缩略图条**内管理；层级可任意嵌套（子页下可再建孙页）。①缩略图条结构（renderPagesStrip）：段0 父页返回卡（活动页是子页时，data-action=`back-parent`→switchPage(父)）→ 活动页原型卡 → 段1.5 子页卡（`parentId===activePageId`：文生占位态/失败态/常规态）→ AI 图子页签 → 图生占位 → 段4「+」按钮（data-action=`add`→`addChildPage()` 在当前页下建空白子页，13b `addPage(null,{parentId})`：名 `${parent.name} · 子页 N`、沿用当前画布尺寸、不进左侧列表/重命名）→ 子页常规卡（data-action=`enter-child`→switchPage 进编辑，emerald 边+「子页」角标+stripBuildSvgThumb 缩略图+✕ 删除按钮 data-action=`delete-child`→deletePage 级联删）。②生成入口在底部工具栏主工具组内部：`#ai-gen-wrap`（eraser 后带分隔线）内 `#btn-ai-gen` 渐变按钮点开 `#ai-gen-menu` 两菜单项 data-ai-gen="image"（→ `openGenOptsDialog()` 原图生 UI 流程不变）/"text"（→ `openTextUiDialog()`）。③文生 UI 链路（结果落**新子页面**，不动当前页）：`#modal-text-ui` 弹窗 textarea 输入需求（keydown stopPropagation 防穿透画布快捷键，Ctrl/Cmd+Enter 提交，Esc/遮罩/✕ 关闭）→ 13c `runTextToUi(text)`：先建占位子页 `{id,name:'文生 UI 中…',parentId:当前页,沿用画布尺寸,elements:[]}` 入 state.pages → `state.textUiPending={parentId,childId,text,startedAt,error?}`（02-state.js 声明，运行态不入历史）→ strip 出现 fuchsia 虚线占位卡（data-action=`cancel-text-ui`→removeTextUiChildPage() 删子页+清 pending，晚到结果因 `textUiPending!==pending` 丢弃）→ 15-host-bridge `requestTextToUi(pageId,text,canvasW,canvasH)`（`protocraft:request-text-to-ui`，300s）→ UiPrototypeDialog.jsx 分支：uiTextAgentConfigId 校验 + prompt=uiTextUserPrompt 模板+画布尺寸行+需求描述 → agent_run（maxTokens 16384）→ extractJsonFromText → `protocraft:text-ui-result` → 成功：`child.name=data.title.slice(0,24)||'文生页面'`、`applyUiAnalysisToPage(child.id,data)`（写非活动页安全）、switchPage(child) 自动进入新子页；失败：child.name='文生失败'、pending.error 置上、占位卡转红色（data-action=`retry-text-ui` 用原描述重跑复用同一子页 + `dismiss-text-ui` ✕ 删子页）。④deletePage 级联删除（13b）：doomed Set 逐层收集后代；顶级页至少一页按 `!parentId` 计数；活动页被删优先退回父页否则首个顶级页；textUiPending.childId 被连带删时清 pending；toast 含子页数。⑤15-host-bridge exportProjectData/importProjectData pages 白名单加 `parentId:p.parentId||null`（v2 序列化兼容，undo/redo 因 pushHistory 快照 JSON 全字段天然支持）。⑥agent 预设三件套：constants.js `UI_TEXT_AGENT_INIT_NAME='文生 UI 设计师'`/`UI_TEXT_SYSTEM_PROMPT`（BBox 同款 {title,elements[]} schema）/`UI_TEXT_USER_PROMPT`；settings.js 增 `uiTextAgentConfigId/uiTextAgentName/uiTextUserPrompt`；SettingsDialog.jsx configureUiTextAgent/resetUiTextAgent + 「文生 UI AI」区块（BBox 后）⑦刷新改表单（11-22 三改）：缩略图角标「刷新」不再直跑——Dialog `request-regenerate-ui-image` 分支改用 NodeFormDialog（editImage）重开图生图表单，预填该图上次参数（`setFormInitialImages(formImages||[sourceUrl||url])`+prompt/model/plugin，formPageIdRef=img.pageId 归属不变），确认走 `onGenerateImage`；已删除 `onRegenerateUiImage` prop/ref 与 Node `handleRegenerateUiImage` 直跑链路（第 7 轮②所述直跑机制废弃；无 prompt 旧图仍退化 request-image-edit）⑧移除 UI 徽标（11-22 三改）：`buildPageSvgString(page,includeAnnotations)` 与 `renderPageToDataUrl(page,scale,includeAnnotations)` 删除 uiBadge/opts 参数与整个徽标绘制块（第 7 轮④机制废弃，requestImageEdit 不再传 {uiBadge:true}），发给图生图的页面原型图为干净画面。
- `spine/` + `vendor/spine/` — Spine 编辑核心、宿主 React UI 与本地 PixiJS/pixi-spine/JSZip 固定版本 dist，无独立构建步骤。
- `vendor/painterro.min.js` — 图片编辑器，loadVendor + esmSuffix 转 ESM。
- `vendor/fabric.min.js` / `browser-image-compression.js` — `(0,eval)` 全局求值。
- `vendor/{gifenc,gifuct-js,image-q,jszip}.js` — 图像处理，Blob URL dynamic import。
- `vendor/fast-image-sequence/` — 历史遗留 dist，当前帧播放器不再引用；播放由 `FrameSequencePlayer.jsx` 直接完成。

## 调试速查

- **语法自检**：`node -e "require('@babel/standalone').transform(require('fs').readFileSync('文件','utf8'),{filename:'x.jsx',presets:['react']})"`
- **host tsx 语法**：babel 需带 `{filename:'x.tsx',presets:[['typescript'],['react']]}`
- **清污染数据**：`configs/canvas.json` 曾被写入 `selected:true`；`panel-layout.json` 旧格式数组需重置为 `{canvas-main:72,canvas-right:28}`
- **多工作区数据**：`configs/workspaces/<id>/`；清单 `configs/workspaces.json`
- **新 mini-app 发现**：手动建目录+manifest.json（id=目录名），或插入 `mini-apps/index.json`

## 后续可做

- 队列任务失败重试 / 实时进度（node:progress 事件）
- 异步轮询工作流替代一味提高 sync 超时
- 提示词库多选 / 导入导出 JSON
- 剪贴板持久化到 localStorage / 粘贴按鼠标位置定位
- 工作区缩略图预览 / 排序 / 收藏
- 图像处理上传多图改并发 uploadFile
- 像素编辑器 vendor pck 裁剪中文字体子集（当前 12MB）
- BBox 查看：多图批量 AI 分析 / ZIP 加 manifest
- agent_run：返回值标注是否消费了图片（非视觉 runtime 静默丢图）
- agent_run：给 codex/grok/hermes/pi/open-agent-sdk runtime 补 userAttachments 图片支持

## Suggested Skills

- **write-mini-app-code** (`docs/skills/write-mini-app-code/SKILL.md`) — 改本 mini-app 前必读
- **handoff** — 继续交接时用

