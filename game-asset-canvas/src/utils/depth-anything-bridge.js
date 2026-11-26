/**
 * Depth Anything Web vendor iframe 桥（隐藏 iframe 单例 + daw:* postMessage 协议）。
 *
 * vendor/depth-anything-web（原独立 Vite 项目整体迁入）在浏览器本地完成：
 * 深度图（depth-anything-v2）/ 放大（swin2SR）/ 压缩（jsquash）三种推理，
 * 全部在 iframe 内的 Web Worker 跑，不占宿主页面主线程。
 *
 * 协议见 vendor/depth-anything-web/src/host-bridge.js（同源 postMessage）：
 *   父 → iframe: daw:ping / daw:process {taskId, task, images:[{dataUrl,fileName}], params}
 *   iframe → 父: daw:ready / daw:progress {taskId,index,total,stage,progress,message}
 *                   / daw:done {taskId, images:[{dataUrl,fileName}]} / daw:error {taskId,message}
 *
 * 用法（useNodeExecutions.handleDepthEngine）：
 *   runDepthAnythingTask('depth'|'upscale'|'compress', imageUrls, params, { onProgress, signal })
 *     → Promise<string[]>（产出经 AS.uploadFile 转宿主 http URL）
 */

const VENDOR_INDEX_PATH = 'vendor/depth-anything-web/dist/index.html';
const READY_TIMEOUT_MS = 60000; // iframe 首次加载 + 引擎 JS 就绪上限

let bridgeFrame = null;      // 隐藏 iframe 元素（单例，懒创建）
let frameReady = false;
let readyWaiters = [];        // [{ resolve, reject }] 等待 daw:ready
const taskHandlers = new Map(); // taskId → { onProgress, resolve, reject, signal }
let nextTaskId = 1;
let listenerAttached = false;

function resolveProjectId() {
  const AS = window.AgentSpaces;
  let projectId = 'game-asset-canvas';
  if (AS?.srcFileUrl) {
    const m = String(AS.srcFileUrl('x')).match(/\/api\/mini-apps\/([^/]+)\/src\/file/);
    if (m) projectId = m[1];
  }
  return projectId;
}

function frameUrl() {
  return `${window.location.origin}/api/mini-apps/${resolveProjectId()}/src/file/${VENDOR_INDEX_PATH}`;
}

function postToFrame(message) {
  try {
    const w = bridgeFrame?.contentWindow;
    if (!w) return false;
    w.postMessage(message, window.location.origin);
    return true;
  } catch (err) {
    console.error('[daw-bridge] postToFrame failed:', err);
    return false;
  }
}

function settleReady(success, reason) {
  const waiters = readyWaiters;
  readyWaiters = [];
  for (const w of waiters) {
    if (success) w.resolve();
    else w.reject(new Error(reason || 'Depth Anything 引擎加载失败'));
  }
}

function handleFrameMessage(event) {
  if (event.origin !== window.location.origin) return;
  const msg = event.data;
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
  if (!msg.type.startsWith('daw:')) return;

  if (msg.type === 'daw:ready') {
    frameReady = true;
    settleReady(true);
    return;
  }

  const handler = taskHandlers.get(msg.taskId);
  if (!handler) return;
  if (msg.type === 'daw:progress') {
    handler.onProgress?.(msg);
  } else if (msg.type === 'daw:done') {
    taskHandlers.delete(msg.taskId);
    handler.resolve(msg.images || []);
  } else if (msg.type === 'daw:error') {
    taskHandlers.delete(msg.taskId);
    handler.reject(new Error(msg.message || 'Depth Anything 处理失败'));
  }
}

function ensureMessageListener() {
  if (listenerAttached) return;
  window.addEventListener('message', handleFrameMessage);
  listenerAttached = true;
}

/** 销毁 iframe（中止推理/释放 WebGPU 显存；下次执行自动重建） */
export function disposeDepthAnythingBridge() {
  frameReady = false;
  settleReady(false, 'Depth Anything 引擎已销毁');
  const errors = [...taskHandlers.values()];
  taskHandlers.clear();
  for (const h of errors) h.reject(new Error('已取消'));
  if (bridgeFrame) {
    bridgeFrame.remove();
    bridgeFrame = null;
  }
}

async function ensureFrame() {
  if (bridgeFrame && frameReady) return bridgeFrame;
  ensureMessageListener();

  if (!bridgeFrame) {
    frameReady = false;
    const frame = document.createElement('iframe');
    frame.src = frameUrl();
    frame.title = 'Depth Anything engine';
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none;left:-9999px;top:0;';
    frame.setAttribute('aria-hidden', 'true');
    document.body.appendChild(frame);
    bridgeFrame = frame;
  }

  if (!frameReady) {
    // 等待 daw:ready；iframe onload 后周期性 daw:ping 兜底（bundle 加载与 ping 竞态时幂等重发）
    const readyPromise = new Promise((resolve, reject) => {
      readyWaiters.push({ resolve, reject });
      const timer = setTimeout(() => {
        const idx = readyWaiters.findIndex((w) => w.resolve === resolve);
        if (idx >= 0) readyWaiters.splice(idx, 1);
        reject(new Error(`Depth Anything 引擎加载超时（${READY_TIMEOUT_MS / 1000}s）`));
      }, READY_TIMEOUT_MS);
      const wrap = { resolve, reject };
      // 超时也要清 timer：把 resolve/reject 包一层
      readyWaiters[readyWaiters.length - 1] = {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      };
      void wrap;
    });
    // onload 后开始 ping（host-bridge 收到 ping 会重发 ready）
    bridgeFrame.addEventListener('load', () => {
      const pingTimer = setInterval(() => {
        if (frameReady) { clearInterval(pingTimer); return; }
        postToFrame({ type: 'daw:ping' });
      }, 1200);
      setTimeout(() => clearInterval(pingTimer), READY_TIMEOUT_MS);
    });
    await readyPromise;
  }
  return bridgeFrame;
}

/** 输入图 URL → dataUrl（同源 fetch，走 AS.proxyImageUrl 代理） */
async function imageUrlToDataUrl(url) {
  const AS = window.AgentSpaces;
  const proxied = AS?.proxyImageUrl ? AS.proxyImageUrl(url) : url;
  const resp = await fetch(proxied);
  if (!resp.ok) throw new Error(`输入图加载失败（${resp.status}）：${url}`);
  const blob = await resp.blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('输入图转 base64 失败'));
    reader.readAsDataURL(blob);
  });
}

/** 产出 dataUrl → 上传宿主 → http URL */
async function dataUrlToHttpUrl(dataUrl, fileName) {
  const AS = window.AgentSpaces;
  if (!AS?.uploadFile) throw new Error('宿主 uploadFile 不可用');
  const blob = await (await fetch(dataUrl)).blob();
  const file = new File([blob], fileName || 'daw-output.png', { type: blob.type || 'image/png' });
  const uploaded = await AS.uploadFile(file);
  const httpUrl = uploaded?.url || uploaded?.httpPath;
  if (!httpUrl) throw new Error(`产出上传失败：${fileName}`);
  return httpUrl;
}

/**
 * 执行一个 Depth Anything Web 任务。
 * @param {'depth'|'upscale'|'compress'} task
 * @param {string[]} imageUrls 输入图（宿主 http URL）
 * @param {object} params 任务参数（depth: modelId/maxSize/colormap/invert；upscale: modelId/scale/sharpen；compress: format/quality/scale/maxDimension/effort）
 * @param {{onProgress?:Function, signal?:AbortSignal, onUploadProgress?:Function}} options
 * @returns {Promise<string[]>} 产出 http URL 列表
 */
export async function runDepthAnythingTask(task, imageUrls, params = {}, options = {}) {
  const { onProgress, signal, onUploadProgress } = options;
  const urls = (imageUrls || []).filter(Boolean);
  if (!urls.length) throw new Error('没有输入图片');
  if (task !== 'depth' && task !== 'upscale' && task !== 'compress') {
    throw new Error(`未知任务类型：${task}`);
  }

  // 1. 输入 URL → dataUrl（在等待 iframe 就绪的同时预转换）
  const dataUrls = await Promise.all(urls.map((u) => imageUrlToDataUrl(u)));
  if (signal?.aborted) throw new Error('已取消');

  // 2. 引擎 iframe 就绪
  await ensureFrame();
  if (signal?.aborted) throw new Error('已取消');

  // 3. 发任务，等 daw:done / daw:error / abort
  const taskId = nextTaskId++;
  return await new Promise((resolve, reject) => {
    const cleanup = () => {
      taskHandlers.delete(taskId);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (!taskHandlers.has(taskId)) return;
      // 无法远程中断 iframe 推理 → 直接销毁 iframe（终止 worker），下次执行重建
      disposeDepthAnythingBridge();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    taskHandlers.set(taskId, {
      onProgress,
      resolve: (images) => {
        cleanup();
        // 4. 产出 dataUrl → 上传
        (async () => {
          try {
            const outUrls = [];
            for (let i = 0; i < images.length; i++) {
              onUploadProgress?.(i, images.length);
              outUrls.push(await dataUrlToHttpUrl(images[i].dataUrl, images[i].fileName));
            }
            resolve(outUrls);
          } catch (err) {
            reject(err);
          }
        })();
      },
      reject: (err) => {
        cleanup();
        reject(err);
      },
    });
    postToFrame({
      type: 'daw:process',
      taskId,
      task,
      images: dataUrls.map((dataUrl, i) => ({
        dataUrl,
        fileName: `输入图-${i + 1}.png`,
      })),
      params,
    });
  });
}
