// Pixel Art Lighter v3.6.1 — 入口装配
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 7057-7061（MIT License, (c) 2026 Red Hat Sprite）。
// 原 IIFE 装配改为 ES module 导入；初始化后挂宿主桥（仅 iframe 嵌入时生效）。
import { createApplicationState } from './application-state.js';
import { createImageProcessor } from './image-processor.js';
import { createFileAccess } from './file-access.js';
import { createUIControls } from './ui-controls.js';
import { createEditorController } from './editor-controller.js';
import { initHostBridge } from './host-bridge.js';

const appState = createApplicationState();
const processor = createImageProcessor();
const fileAccess = createFileAccess();
const uiControls = createUIControls();
const editor = createEditorController({ appState, processor, fileAccess, uiControls });
// Download starts empty; the online release loads its demonstration textures.
initHostBridge({ editor });
