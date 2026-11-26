# 图片拆分器 (Image Splitter)

极简、快速、纯前端的图片切片工具，支持手动框选、自动检测、网格切分、多文件 Tab 并行处理与批量 ZIP 导出。除矩形切片外支持**钢笔工具（P）**：点画多边形切片，创建后可拖动顶点、双击边插点、右键删点；导出到宿主的每张切片自带原位 `box`（在原图自然像素中的位置），供宿主按切片原位摆放。

本项目 vendored 于 game-asset-canvas `src/vendor/image-splitter`，画布通过同源 iframe 加载 `dist/index.html` 使用。

## 宿主桥（postMessage 协议）

嵌入宿主（game-asset-canvas `ImageSplitterDialog.jsx`）与本项目经同源 postMessage 通信。AI 识别不直连任何模型服务，而是复用宿主已配置的 BBox 检测 Agent（设置 → BBox 检测器，`settings.bboxAgentConfigId`）：

| 方向 | type | payload |
| --- | --- | --- |
| 子 → 父 | `image-splitter:ready` | `{}`（编辑器挂载完成，可接收 load-images） |
| 父 → 子 | `image-splitter:load-images` | `{ images: [{ dataUrl, fileName }], assetMode?: 'ui' \| 'sprite', preferGrid?: boolean }`，逐张开 Tab；`assetMode` 设定新 Tab 的素材类型（精灵图模式预置网格切分与帧动画预览并默认进入网格工具）；`preferGrid=true` 为 `assetMode='sprite'` 的兼容别名（优先级低于 `assetMode`） |
| 父 → 子 | `image-splitter:export` | `{ requestId }`，导出全部 Tab 的全部切片 |
| 子 → 父 | `image-splitter:exported` | `{ requestId, images: [{ dataUrl, fileName, box: {x,y,w,h}, imageWidth, imageHeight }] }` 或 `{ requestId, ok: false, error }`；`box` 为切片在原图自然像素中的位置（十四改起随导出携带，供宿主原位摆放），宿主逐张 uploadFile 后以 items=[{url, box…}] 回传 onSave |
| 子 → 父 | `image-splitter:request-ai-status` | `{ requestId }` |
| 父 → 子 | `image-splitter:ai-status` | `{ requestId, ok }` 或 `{ requestId, ok: false, error }` |
| 子 → 父 | `image-splitter:request-ui-analyze` | `{ requestId, prompt, dataUrl }` |
| 父 → 子 | `image-splitter:ui-analysis` | `{ requestId, ok, rawText }` 或 `{ requestId, ok: false, code, error }` |
| 子 → 父 | `image-splitter:request-cutout` | `{ requestId, dataUrl }`，工作流抠图（单张） |
| 父 → 子 | `image-splitter:cutout-result` | `{ requestId, ok, dataUrl }` 或 `{ requestId, ok: false, error }` |

- `code: 'AGENT_NOT_CONFIGURED'` 表示宿主未配置 BBox 检测 Agent，子侧按「未配置」提示处理。
- 父页面处理方式与 `UiPrototypeDialog.jsx` 的 `protocraft:request-ui-analyze` 同款：`settings.bboxAgentConfigId` + `callPluginTool(BUILTIN_PLUGIN, 'agent_run', { prompt, agentConfigId, images: [dataUrl] })` → 回传模型原始文本，子侧负责 JSON 提取与 0–1000 归一化坐标到像素的换算。
- 子侧超时 180 秒；宿主未响应状态查询按 5 秒超时处理。
- 工作流抠图：宿主 `uploadFile` 转 URL 后走 `runCutout('workflow', [url], {}, { workflowId: settings.imageEnchanterWorkflowId || WORKFLOWS.image_enchanter, runWorkflowFn: runWorkflow })`（image_enchanter 工作流 `process_type=segment`），产出图转 dataUrl 回传；子侧超时 300 秒。

## 本地开发

```bash
bun install
bun run dev   # Vite 开发服务；AI 识别需嵌入画布宿主才有响应
bun run build # 产出 dist/
```
