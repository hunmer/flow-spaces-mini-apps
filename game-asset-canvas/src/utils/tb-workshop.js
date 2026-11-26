/**
 * 建筑工坊（parametric-topdown-pixel-architecture 原版网页）嵌入工具。
 *
 * vendor 页面的 css/js 全部是相对路径引用，iframe 直载 srcFileUrl 会 404，
 * 因此这里 fetch index.html 文本 → 把资源引用重写为绝对 srcFileUrl →
 * 注入桥接脚本（patch TB.renderFrame 捕获渲染上下文 + 注入「导出到画布」按钮）→
 * 组装成 srcdoc 交给 iframe。
 *
 * 桥接脚本协议（iframe → 父窗口 postMessage，同源）：
 *   - { type: 'tb-workshop:ready' }                        首帧渲染完成
 *   - { type: 'tb-workshop:export', payload: { images: [{ dataUrl, fileName }], config } }
 *       用户点「导出到画布」按钮；父侧上传后写节点产出
 */

const VENDOR_BASE = 'vendor/parametric-topdown-pixel-architecture';

/** vendor 页面相对引用的脚本（与 index.html:507-516 一致，10 个） */
const VENDOR_SCRIPTS = [
  'js/util.js',
  'js/pngmeta.js',
  'js/catalog.js',
  'js/atlases.js',
  'js/materials.js',
  'js/geometry.js',
  'js/view.js',
  'js/renderer.js',
  'js/godot.js',
  'js/app.js',
];

/**
 * 桥接脚本：插在 renderer.js 之后、godot.js/app.js 之前。
 *
 * 1. patch TB.renderFrame：app.js 每次渲染预览都会经过这里，
 *    记录最近一次的 { mesh, tiles, view, options }，之后可用相同上下文
 *    重新渲染任意 yaw（含部件覆盖 / 染色后的 tiles，与页面所见完全一致）。
 * 2. 页面加载并完成首帧后向父窗口发 ready。
 * 3. 在导出行注入「导出到画布（当前 / 全部方向）」按钮：
 *    重新渲染帧 → canvas → PNG dataUrl → postMessage 给父窗口。
 */
const BRIDGE_SCRIPT = String.raw`
(function () {
  'use strict';
  var POST_TYPE_READY = 'tb-workshop:ready';
  var POST_TYPE_EXPORT = 'tb-workshop:export';
  var STORAGE_CONFIG = 'tb_topdown_config_v1';

  // ---- 1. patch TB.renderFrame，捕获最近一次渲染上下文 ----
  var bridgeCtx = (window.__tbBridgeCtx = { mesh: null, tiles: null, view: null, options: null, frames: 0, sentReady: false });
  function patchRenderFrame() {
    if (!window.TB || typeof TB.renderFrame !== 'function') return false;
    var orig = TB.renderFrame;
    TB.renderFrame = function (mesh, tiles, view, yaw, options) {
      bridgeCtx.mesh = mesh;
      bridgeCtx.tiles = tiles;
      bridgeCtx.view = view;
      bridgeCtx.options = options;
      bridgeCtx.frames++;
      return orig.apply(this, arguments);
    };
    return true;
  }
  if (!patchRenderFrame()) {
    // renderer.js 尚未就绪（理论上不会发生：桥接脚本排在它之后）——兜底轮询
    var patchTimer = setInterval(function () {
      if (patchRenderFrame()) clearInterval(patchTimer);
    }, 50);
  }

  function post(type, payload) {
    try {
      // srcdoc 文档的 location.origin 是 "null"，postMessage 不接受，
      // 因此 targetOrigin 用 '*'；父侧用 event.source === iframe.contentWindow 校验来源。
      window.parent.postMessage({ type: type, payload: payload || {} }, '*');
    } catch (err) {
      console.error('[tb-bridge] postMessage failed:', err);
    }
  }

  function readConfig() {
    try { return JSON.parse(localStorage.getItem(STORAGE_CONFIG) || 'null'); }
    catch (err) { return null; }
  }

  function frameToDataUrl(frame) {
    var canvas = document.createElement('canvas');
    canvas.width = frame.width;
    canvas.height = frame.height;
    var data = frame.data instanceof Uint8ClampedArray ? frame.data : new Uint8ClampedArray(frame.data);
    canvas.getContext('2d').putImageData(new ImageData(data, frame.width, frame.height), 0, 0);
    return canvas.toDataURL('image/png');
  }

  function renderFrames(yawList, onFrame, onDone) {
    var ctx = window.__tbBridgeCtx;
    var view = ctx.view;
    var options = ctx.options;
    var out = [];
    var i = 0;
    function step() {
      if (i >= yawList.length) { onDone(out); return; }
      var frame = TB.renderFrame(ctx.mesh, ctx.tiles, view, yawList[i], options);
      out.push(frame);
      i++;
      onFrame(i, yawList.length);
      setTimeout(step, 0);
    }
    step();
  }

  // ---- 2. 注入「导出到画布」按钮 ----
  function injectButtons() {
    var anchor = document.getElementById('btnExportCurrent');
    if (!anchor || document.getElementById('btnExportToCanvasAll')) return;

    function makeBtn(id, text, title, onClick) {
      var b = document.createElement('button');
      b.id = id;
      b.className = 'btn small primary';
      b.type = 'button';
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', onClick);
      return b;
    }

    var busy = false;
    function runExport(allDirs, btn, originalText) {
      if (busy) return;
      var ctx = window.__tbBridgeCtx;
      if (!ctx.mesh || !ctx.view || !ctx.options) {
        window.alert('预览尚未就绪，请稍候再试');
        return;
      }
      busy = true;
      btn.textContent = '正在渲染…';
      var yaws = allDirs ? ctx.view.yaws : [ctx.view.yaws[0]];
      renderFrames(
        yaws,
        function (done, total) { btn.textContent = '正在渲染 ' + done + '/' + total + '…'; },
        function (frames) {
          var config = readConfig() || {};
          var baseName = (config.typeId || 'building') + (allDirs ? '' : '_front');
          var images = [];
          for (var k = 0; k < frames.length; k++) {
            images.push({
              dataUrl: frameToDataUrl(frames[k]),
              fileName: baseName + (allDirs ? '_dir_' + k : '') + '.png'
            });
          }
          btn.textContent = '回传中…';
          post(POST_TYPE_EXPORT, { images: images, config: config });
          btn.textContent = originalText;
          busy = false;
        }
      );
    }

    var btnOne = makeBtn('btnExportToCanvasOne', ' 导出到画布', '把当前预览方向渲染为 PNG 并写入画布节点产出', function () {
      runExport(false, btnOne, ' 导出到画布');
    });
    var btnAll = makeBtn('btnExportToCanvasAll', ' 全部方向到画布', '渲染全部方向帧并写入画布节点产出', function () {
      runExport(true, btnAll, ' 全部方向到画布');
    });
    var parent = anchor.parentNode;
    parent.insertBefore(btnAll, anchor);
    parent.insertBefore(btnOne, anchor);
  }

  // ---- 3. ready 检测：首帧渲染完成后通知父窗口 ----
  function notifyReady() {
    var timer = setInterval(function () {
      if (window.__tbBridgeCtx && window.__tbBridgeCtx.frames > 0) {
        clearInterval(timer);
        if (!window.__tbBridgeCtx.sentReady) {
          window.__tbBridgeCtx.sentReady = true;
          post(POST_TYPE_READY, {});
        }
      }
    }, 200);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { injectButtons(); });
  } else {
    injectButtons();
  }
  window.addEventListener('load', function () { injectButtons(); notifyReady(); });
})();
`;

/** srcdoc 缓存（同一会话多次打开不必重复 fetch/重写） */
let cachedSrcdoc = null;

/**
 * 构建建筑工坊页面的 srcdoc。
 * @returns {Promise<string>} 重写资源引用并注入桥接脚本后的完整 HTML
 */
export async function buildTbWorkshopSrcdoc() {
  if (cachedSrcdoc) return cachedSrcdoc;
  const AS = window.AgentSpaces;
  if (!AS?.srcFileUrl) throw new Error('宿主 srcFileUrl 不可用，无法加载建筑工坊页面');
  const htmlUrl = AS.srcFileUrl(`${VENDOR_BASE}/index.html`);
  const resp = await fetch(htmlUrl);
  if (!resp.ok) throw new Error(`加载建筑工坊 index.html 失败：HTTP ${resp.status}`);
  let html = await resp.text();

  // 样式表：css/app.css
  const cssUrl = AS.srcFileUrl(`${VENDOR_BASE}/css/app.css`);
  html = html.replace('href="css/app.css"', `href="${cssUrl}"`);

  // 脚本：js/xxx.js → 绝对 URL；桥接脚本插在 renderer.js 之后（app.js 首次渲染前完成 patch）
  for (const rel of VENDOR_SCRIPTS) {
    html = html.replace(`src="${rel}"`, `src="${AS.srcFileUrl(`${VENDOR_BASE}/${rel}`)}"`);
  }
  const bridgeTag = '<script>' + BRIDGE_SCRIPT + '</' + 'script>';
  const rendererFullTag = `<script src="${AS.srcFileUrl(`${VENDOR_BASE}/js/renderer.js`)}"></script>`;
  if (!html.includes(rendererFullTag)) throw new Error('建筑工坊 index.html 结构不符：未找到 renderer.js 引用');
  html = html.replace(rendererFullTag, rendererFullTag + bridgeTag);

  cachedSrcdoc = html;
  return cachedSrcdoc;
}
