/**
 * 宿主桥接：精灵堆叠工作台（sprite-stack-studio）以 iframe 嵌入
 * game-asset-canvas 时，与父页面（components/SpriteStackDialog.jsx）
 * 通过同源 postMessage 通信。
 *
 * 协议（前缀 sst:，与 pal: 桥同风格）：
 *   - iframe→父 `sst:ready`：工作台挂载完成，payload = { version }
 *   - 父→iframe `sst:load-image`：payload = { dataUrl, fileName }，作为四视图载入
 *   - iframe→父 `sst:loaded`：payload = { ok, width, height }
 *   - iframe→父 `sst:carve`：payload = { image, params }，请求宿主调
 *       本地服务 sprite_stack_carve（Python 切片）
 *   - 父→iframe `sst:carved`：payload = { ok, error, slices, check, meta }，
 *       slices/check 为 dataUrl，meta = { count, width, height, warnings }
 *   - iframe→父 `sst:export`：payload = { slices, check, params }，请求宿主
 *       调 sprite_stack_render 渲染透明 WebM 并上传回节点
 *   - 父→iframe `sst:progress`：payload = { message }（渲染/上传进度）
 *   - 父→iframe `sst:exported`：payload = { ok, url, error }
 *   - 失败统一回 `sst:error`：payload = { message }（子页面内部错误）
 *
 * 独立打开（非 iframe）时桥自动关闭，工作台进入独立模式（无法调用
 * 本地 Python 服务，仅可载入图片与调整参数）。
 */

const MSG_READY = 'sst:ready';
const MSG_LOAD_IMAGE = 'sst:load-image';
const MSG_LOADED = 'sst:loaded';
const MSG_CARVE = 'sst:carve';
const MSG_CARVED = 'sst:carved';
const MSG_EXPORT = 'sst:export';
const MSG_PROGRESS = 'sst:progress';
const MSG_EXPORTED = 'sst:exported';
const MSG_ERROR = 'sst:error';

export function isEmbedded() {
  return typeof window !== 'undefined' && window.parent !== window;
}

function postToParent(type, payload = {}) {
  try {
    window.parent?.postMessage({ type, payload }, window.location.origin);
  } catch (err) {
    console.error('[sst-hostbridge] postMessage failed:', err);
  }
}

/**
 * @param {object} app 工作台对外接口：
 *   loadImage(dataUrl, fileName, opts) / onHostImage(payload) /
 *   onCarved(payload) / onExported(payload) / onProgress(payload)
 * @returns {object} bridge：{ postToParent, embedded }
 */
export function initHostBridge(app) {
  const bridge = { embedded: isEmbedded(), postToParent: () => {} };
  if (!bridge.embedded) return bridge;

  bridge.postToParent = postToParent;
  window.addEventListener('message', async (event) => {
    if (event.source !== window.parent) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    if (!msg.type.startsWith('sst:')) return;
    const { payload = {} } = msg;
    try {
      if (msg.type === MSG_LOAD_IMAGE) {
        const result = await app.loadImage(payload.dataUrl, payload.fileName || '输入四视图.png', { fromHost: true });
        postToParent(MSG_LOADED, {
          ok: !!result,
          width: result?.width || 0,
          height: result?.height || 0,
        });
      } else if (msg.type === MSG_CARVED) {
        app.onCarved(payload);
      } else if (msg.type === MSG_EXPORTED) {
        app.onExported(payload);
      } else if (msg.type === MSG_PROGRESS) {
        app.onProgress(payload);
      }
    } catch (err) {
      console.error('[sst-hostbridge] handle failed:', err);
      postToParent(MSG_ERROR, { message: err?.message || String(err) });
    }
  });
  postToParent(MSG_READY, { version: '1.0.0' });
  return bridge;
}
