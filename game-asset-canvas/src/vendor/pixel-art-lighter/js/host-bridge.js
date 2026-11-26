/**
 * 宿主桥接：当 Pixel Art Lighter 以 iframe 形式嵌入 flow-spaces
 * 「游戏资产生成画布」（game-asset-canvas）时，与父页面
 * （components/PixelLighterDialog.jsx）通过同源 postMessage 通信。
 *
 * 协议（与 LiteCanvas hostBridge 同风格，前缀 pal:）：
 *   - iframe→父 `pal:ready`：编辑器挂载完成，payload = { version }
 *   - 父→iframe `pal:load-image`：payload = { dataUrl, fileName }
 *       作为 albedo 载入（先清空三种纹理，避免分辨率不匹配时弹出
 *       确认对话框阻塞无头流程）
 *   - iframe→父 `pal:loaded`：payload = { ok, width, height }
 *   - 父→iframe `pal:generate`：payload = { kinds?: ("normal"|"mask")[] }
 *       按当前控件预设批量生成贴图（默认 normal + mask）
 *   - iframe→父 `pal:generated`：payload = { kinds }
 *   - 父→iframe `pal:export`：
 *       payload = { views?: ("lit"|"albedo"|"normal"|"mask")[], autoGenerate?: boolean }
 *       默认导出 normal + mask；缺失的 normal/mask 先自动生成（autoGenerate !== false 时）
 *   - iframe→父 `pal:exported`：payload = { images: [{ kind, dataUrl }] }
 *   - 失败统一回 `pal:error`：payload = { message }
 *
 * 独立打开（非 iframe）时全部逻辑自动关闭，不影响本地使用。
 */

const MSG_READY = 'pal:ready';
const MSG_LOAD_IMAGE = 'pal:load-image';
const MSG_LOADED = 'pal:loaded';
const MSG_GENERATE = 'pal:generate';
const MSG_GENERATED = 'pal:generated';
const MSG_EXPORT = 'pal:export';
const MSG_EXPORTED = 'pal:exported';
const MSG_ERROR = 'pal:error';

function isEmbedded() {
  return typeof window !== 'undefined' && window.parent !== window;
}

function postToParent(type, payload = {}) {
  try {
    window.parent?.postMessage({ type, payload }, window.location.origin);
  } catch (err) {
    console.error('[pal-hostbridge] postMessage failed:', err);
  }
}

/**
 * 宿主注入前清空三种纹理：texture-document.js 的 load() 在检测到
 * 已有不同分辨率的纹理时会弹 confirmNewResolution() 对话框等待人工
 * 点击；画布节点的自动注入必须无交互，故预先清空绕过该分支。
 */
function resetTextures(editor) {
  const { appState } = editor;
  if (!appState?.textures) return;
  appState.textures.albedo = null;
  appState.textures.normal = null;
  appState.textures.mask = null;
}

export function initHostBridge({ editor }) {
  if (!isEmbedded()) return;
  window.addEventListener('message', async (event) => {
    if (event.source !== window.parent) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    const { type, payload = {} } = msg;
    if (!type.startsWith('pal:')) return;
    try {
      if (type === MSG_LOAD_IMAGE) {
        resetTextures(editor);
        const ok = await editor.loadTexture(
          'albedo',
          payload.dataUrl,
          payload.fileName || 'input.png',
        );
        const { appState } = editor;
        postToParent(MSG_LOADED, {
          ok: !!ok,
          width: appState?.width ?? 0,
          height: appState?.height ?? 0,
        });
        return;
      }
      if (type === MSG_GENERATE) {
        const kinds = Array.isArray(payload.kinds) ? payload.kinds : ['normal', 'mask'];
        const generated = editor.generateMaps({ kinds });
        postToParent(MSG_GENERATED, { kinds: generated });
        return;
      }
      if (type === MSG_EXPORT) {
        const views = Array.isArray(payload.views) ? payload.views : ['normal', 'mask'];
        const autoGenerate = payload.autoGenerate !== false;
        const images = editor.exportMaps({ views, autoGenerate });
        postToParent(MSG_EXPORTED, { images });
        return;
      }
    } catch (err) {
      console.error('[pal-hostbridge] handle', type, 'failed:', err);
      postToParent(MSG_ERROR, { message: err?.message || String(err) });
    }
  });
  postToParent(MSG_READY, { version: '3.6.1' });
}
