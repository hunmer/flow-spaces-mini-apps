// host-bridge.js — 宿主(父窗口)与 Depth Anything Web 引擎之间的 postMessage 桥。
// 协议（同源）:
//   iframe → 父: daw:ready {}
//   父 → iframe: daw:ping {}                          （让 iframe 重发 ready）
//   父 → iframe: daw:process {taskId, task, images, params}
//                  task: 'depth' | 'upscale' | 'compress'
//                  images: [{dataUrl, fileName}]
//   iframe → 父: daw:progress {taskId, index, total, stage, progress, message}
//   iframe → 父: daw:done {taskId, images: [{dataUrl, fileName}]}
//   iframe → 父: daw:error {taskId, message}
// UI 编辑器协议（编辑器弹窗用，见 ui/app.js mountApp 返回值 + window.__DAW_APP__）:
//   父 → iframe: daw:load-images {tab, images: [{dataUrl, fileName}]}  （注入第一张到指定 tab）
//   父 → iframe: daw:export-request {}                                （导出当前 tab 的结果）
//   iframe → 父: daw:exported {images: [{dataUrl, fileName}]}          （无结果时 images: []）

import {
  createDepthClient,
  renderDepthMap,
  canvasToPngBlob,
} from './engine/depthClient.js';
import { createUpscaleClient, renderUpscaleResult } from './engine/upscaleClient.js';
import { createCompressClient } from './engine/compressClient.js';

const depthClient = createDepthClient();
const upscaleClient = createUpscaleClient();
const compressClient = createCompressClient();

function post(message) {
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(message, '*');
    }
  } catch {
    /* ignore */
  }
}

async function dataUrlToBlob(dataUrl) {
  const response = await fetch(dataUrl);
  if (!response.ok) {
    throw new Error(`Failed to load input image (${response.status})`);
  }
  return response.blob();
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

function deriveOutputName(fileName, task, params = {}) {
  const base = String(fileName || 'image').replace(/\.[^./\\]+$/, '') || 'image';
  if (task === 'depth') {
    return `${base}-depth.png`;
  }
  if (task === 'upscale') {
    return `${base}-x${params.scale || 2}.png`;
  }
  const ext = params.format === 'webp' ? 'webp' : params.format === 'png' ? 'png' : 'jpg';
  return `${base}-compressed.${ext}`;
}

async function runDepth(item, params, onProgress) {
  const blob = await dataUrlToBlob(item.dataUrl);
  const result = await depthClient.estimate(blob, {
    maxSize: params.maxSize ?? 1024,
    modelId: params.modelId,
    onProgress,
  });
  const canvas = document.createElement('canvas');
  renderDepthMap(result, canvas, {
    invert: Boolean(params.invert),
    colormap: params.colormap === 'heat' ? 'heat' : 'gray',
    minClip: params.minClip ?? 0,
    maxClip: params.maxClip ?? 100,
    contrast: params.contrast ?? 1,
    gamma: params.gamma ?? 1,
    blur: params.blur ?? 0,
  });
  const pngBlob = await canvasToPngBlob(canvas);
  return blobToDataUrl(pngBlob);
}

async function runUpscale(item, params, onProgress) {
  const blob = await dataUrlToBlob(item.dataUrl);
  const result = await upscaleClient.upscale(blob, {
    modelId: params.modelId,
    scale: params.scale ?? 2,
    tileSize: params.tileSize ?? 128,
    onProgress,
  });
  const canvas = document.createElement('canvas');
  renderUpscaleResult(result, canvas, {
    sharpen: params.sharpen ?? 0,
  });
  const pngBlob = await canvasToPngBlob(canvas);
  return blobToDataUrl(pngBlob);
}

async function runCompress(item, params) {
  const blob = await dataUrlToBlob(item.dataUrl);
  const result = await compressClient.compress(blob, {
    format: params.format === 'webp' ? 'webp' : params.format === 'png' ? 'png' : 'jpeg',
    quality: params.quality ?? 80,
    scale: params.scale ?? 100,
    maxDimension: params.maxDimension ?? 0,
    effort: params.effort ?? 3,
  });
  if (!result?.blob) throw new Error('压缩未返回结果');
  return blobToDataUrl(result.blob);
}

const RUNNERS = {
  depth: runDepth,
  upscale: runUpscale,
  compress: runCompress,
};

async function handleProcess(message) {
  const { taskId, task, images = [], params = {} } = message;
  const runner = RUNNERS[task];
  if (!runner) {
    post({ type: 'daw:error', taskId, message: `Unknown task: ${task}` });
    return;
  }
  const total = images.length;
  try {
    const outputs = [];
    for (let index = 0; index < total; index++) {
      const item = images[index];
      post({
        type: 'daw:progress',
        taskId,
        index,
        total,
        stage: 'start',
        progress: 0,
        message: `处理 ${index + 1}/${total}: ${item.fileName || 'image'}`,
      });
      const onProgress = (payload) => {
        post({
          type: 'daw:progress',
          taskId,
          index,
          total,
          stage: payload?.status || 'running',
          progress: typeof payload?.progress === 'number' ? payload.progress : null,
          device: payload?.device ?? null,
          message: payload?.status || '',
        });
      };
      const dataUrl = await runner(item, params, onProgress);
      outputs.push({
        dataUrl,
        fileName: deriveOutputName(item.fileName, task, params),
      });
    }
    post({ type: 'daw:done', taskId, images: outputs });
  } catch (error) {
    post({
      type: 'daw:error',
      taskId,
      message: error?.message || String(error),
    });
  }
}

async function handleLoadImages(message) {
  const app = window.__DAW_APP__;
  if (!app) return;
  const { images = [], tab } = message || {};
  // 先激活对应 tab（无图也切，便于手动上传）
  if (tab === 'depth' || tab === 'upscale' || tab === 'compress') {
    app.setActiveTab(tab);
  }
  const first = Array.isArray(images) ? images.find((item) => item?.dataUrl) : null;
  if (!first) return;
  try {
    const blob = await dataUrlToBlob(first.dataUrl);
    const file = new File([blob], first.fileName || 'image.png', {
      type: blob.type || 'image/png',
    });
    app.loadFile(file);
  } catch (error) {
    post({ type: 'daw:error', message: error?.message || String(error) });
  }
}

async function handleExportRequest() {
  const app = window.__DAW_APP__;
  if (!app) {
    post({ type: 'daw:exported', images: [] });
    return;
  }
  try {
    const blob = await app.exportBlob();
    if (!blob) {
      post({ type: 'daw:exported', images: [] });
      return;
    }
    const dataUrl = await blobToDataUrl(blob);
    post({
      type: 'daw:exported',
      images: [{ dataUrl, fileName: 'daw-export.png' }],
    });
  } catch (error) {
    post({ type: 'daw:error', message: error?.message || String(error) });
  }
}

window.addEventListener('message', (event) => {
  if (event.source !== window.parent) return;
  const message = event.data;
  if (!message || typeof message !== 'object') return;
  switch (message.type) {
    case 'daw:ping':
      post({ type: 'daw:ready' });
      break;
    case 'daw:process':
      handleProcess(message);
      break;
    case 'daw:load-images':
      handleLoadImages(message);
      break;
    case 'daw:export-request':
      handleExportRequest();
      break;
    default:
      break;
  }
});

post({ type: 'daw:ready' });
