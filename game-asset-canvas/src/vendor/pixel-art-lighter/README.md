# Pixel Art Lighter（vendor 内置工具）

像素画法线贴图 / Light Mask 生成与光照预览工具，为 Moonfell RPG 开发。

- 版本：v3.6.1
- 许可：MIT License, (c) 2026 Red Hat Sprite（全文见下方与本目录各文件头注释）
- 来源：单文件 `Pixel-Art-Lighter-v3.6.1.html`（用户提供的下载副本，已按需求移动并拆分至此）

## 拆分说明

原单文件 HTML（7066 行）按下表拆为多文件，CRLF 行尾统一为 LF：

| 文件 | 内容 | 原始行号 |
|---|---|---|
| `index.html` | 页面骨架（head/meta + body 主体） | 1-39, 1650-2676 |
| `style.css` | 全部样式（`<style>` 块内容） | 41-1646 |
| `js/application-state.js` | `createApplicationState` | 2682-2692 |
| `js/image-processor.js` | `createImageProcessor`（生成/渲染核心） | 2694-3236 |
| `js/file-access.js` | `createFileAccess`（读写 PNG/文件句柄） | 3238-3402 |
| `js/ui-controls.js` | `createUIControls`（DOM/控件工具） | 3404-3523 |
| `js/color-picker-controller.js` | `createColorPickerController` | 3525-3733 |
| `js/tooltip-controller.js` | `createTooltipController` | 3735-3894 |
| `js/texture-document.js` | `createTextureDocument`（纹理载入/重建） | 3896-4238 |
| `js/canvas-presenter.js` | `createCanvasPresenter`（像素渲染） | 4240-4712 |
| `js/generation-sessions.js` | `createGenerationSessions`（生成交互） | 4714-5139 |
| `js/selection-editor.js` | `createSelectionEditor` | 5141-6299 |
| `js/viewport-interaction.js` | `createViewportInteraction`（缩放/平移） | 6301-6772 |
| `js/lighting-controls.js` | `createLightingControls` | 6774-6948 |
| `js/editor-controller.js` | `createEditorController`（组件组装） | 6950-7055 |
| `js/main.js` | 入口装配（原 IIFE 尾部） | 7057-7061 |
| `js/host-bridge.js` | 新增：宿主 postMessage 桥 | 无对应 |

拆分原则：原脚本是无共享顶层变量的 IIFE + 纯工厂函数，各工厂依赖全部参数注入，
天然可按函数拆为 ES modules。除 `editor-controller.js` 外每个文件只做两处机械变换
（加 `export` 前缀、统一行尾）；`editor-controller.js` 额外扩展了返回接口（见下）。
Cloudflare Pages Analytics beacon 脚本（原行 7063-7066）未随迁。

## 画布节点集成（宿主桥）

`js/host-bridge.js` 在以 iframe 嵌入 game-asset-canvas 时启用，与父页面
`components/PixelLighterDialog.jsx` 同源 postMessage 通信，协议前缀 `pal:`：

- iframe→父 `pal:ready` { version }
- 父→iframe `pal:load-image` { dataUrl, fileName } → iframe→父 `pal:loaded` { ok, width, height }
- 父→iframe `pal:generate` { kinds } → iframe→父 `pal:generated` { kinds }
- 父→iframe `pal:export` { views, autoGenerate } → iframe→父 `pal:exported` { images: [{ kind, dataUrl }] }
- 失败回 `pal:error` { message }

`editor-controller.js` 为此扩展返回 `generateMaps({kinds})` / `exportMaps({views, autoGenerate})`：
前者复刻原 UI 流程 openGeneration→closeGeneration(true) 的校验与写回副作用（预设控件复位、
`appState.textures` 写入、fileAccess 句柄清理、`rebuild()`、按钮与 watch 状态刷新）；
后者参考原 export-canvas 按视图整幅渲染并转 PNG dataUrl。

独立用浏览器直接打开 `index.html` 时行为与原版一致（宿主桥自动关闭）。

## MIT License

Copyright (c) 2026 Red Hat Sprite

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
