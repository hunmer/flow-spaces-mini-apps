/**
 * 与宿主（game-asset-canvas CampBuilderDialog）之间的 postMessage 桥。
 * 同源 iframe，协议参照 director-desk（storyai:director-desk-*）。
 *
 * iframe → 父：
 *   camp:ready                    就绪（父随后发 camp:init）
 *   camp:generate-request         { kind:'scene'|'sprite'|'emptyMap', prompt, images, fromKey?, preset? }
 *                                （通知式：父端弹出节点表单对话框，无同步响应；
 *                                  结果经 camp:gen-state / camp:gen-result 异步送达；
 *                                  preset={title,prompt[,varDefaults,variables,aspect]} 传入即锁定表单提示词）
 *   camp:ack-result               { stamp }（应用过一次性结果后回执，父端清除暂存）
 *   camp:split-request            { images }（通知式：父端打开宿主图片拆分器对话框手动切分；
 *                                  导出结果经 camp:split-result 异步送达）
 *   camp:upload-request           { requestId, dataUrl, fileName }
 *   camp:save-layout              { layout }        （父写节点 data.campLayout 持久化）
 *   camp:export-request           { requestId, dataUrl, fileName }（父 uploadFile → output.images）
 *   camp:close                    用户点关闭
 * 父 → iframe：
 *   camp:init                     { layout?, upstreamImages?, pendingResult? }（上游连线/上传注入的图 + 关闭期间完成的结果）
 *   camp:gen-state                { kind, running, error? }（表单已提交，执行中/失败）
 *   camp:gen-result               { kind, urls, prompt, stamp }（生成完成）
 *   camp:split-result             { items:[{url, box:{x,y,w,h}, imageWidth, imageHeight}] }（图片拆分器导出的切片；
 *                                  box = 切片在原图自然像素中的位置，带 box 时可原位摆放，否则仅入库素材库）
 *   camp:generate-response        { requestId, ok, urls?, error? }（旧协议保留，不再使用）
 *   camp:upload-response          { requestId, ok, url?, error? }
 */

const pending = new Map();
let reqSeq = 0;
let initPayload = null;
const initWaiters = [];
const genListeners = new Set();
const splitListeners = new Set();

function post(type, payload = {}) {
  try {
    window.parent.postMessage({ type, payload }, window.location.origin);
  } catch (err) {
    console.error('[camp-builder] postMessage failed:', type, err);
  }
}

function emitGen(msg) {
  genListeners.forEach((fn) => {
    try { fn(msg); } catch (err) { console.error('[camp-builder] gen listener failed:', err); }
  });
}

function emitSplit(msg) {
  splitListeners.forEach((fn) => {
    try { fn(msg); } catch (err) { console.error('[camp-builder] split listener failed:', err); }
  });
}

window.addEventListener('message', (event) => {
  if (event.origin !== window.location.origin) return;
  const msg = event.data;
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
  if (msg.type === 'camp:init') {
    initPayload = msg.payload || {};
    initWaiters.splice(0).forEach((fn) => fn(initPayload));
    return;
  }
  if (msg.type === 'camp:gen-state' || msg.type === 'camp:gen-result') {
    emitGen({ ...msg.payload, done: msg.type === 'camp:gen-result' });
    return;
  }
  if (msg.type === 'camp:split-result') {
    emitSplit(msg.payload || {});
    return;
  }
  const m = /^camp:(generate-response|upload-response|export-response)$/.exec(msg.type);
  if (m) {
    const { requestId, ok, urls, url, error } = msg.payload || {};
    const entry = pending.get(requestId);
    if (!entry) return;
    pending.delete(requestId);
    if (ok) entry.resolve({ urls, url });
    else entry.reject(new Error(error || '请求失败'));
  }
});

function request(type, payload, timeoutMs = 600_000) {
  const requestId = `r${++reqSeq}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error('宿主响应超时'));
    }, timeoutMs);
    pending.set(requestId, {
      resolve: (v) => { clearTimeout(timer); resolve(v); },
      reject: (e) => { clearTimeout(timer); reject(e); },
    });
    post(type, { requestId, ...payload });
  });
}

export const host = {
  ready: () => post('camp:ready'),
  /** 等父端 camp:init（含上游图片与历史布局） */
  init: () =>
    initPayload
      ? Promise.resolve(initPayload)
      : new Promise((resolve) => initWaiters.push(resolve)),
  /**
   * 请求打开宿主节点表单（文生图/图生图）生图。通知式，无返回值；
   * 进度与结果通过 onGenMessage 订阅 camp:gen-state / camp:gen-result。
   */
  requestGenerate: (payload) => {
    // 内置素材是 './assets/...' 相对路径，发给宿主前转绝对 URL
    const images = Array.isArray(payload.images)
      ? payload.images.map((u) => new URL(u, document.baseURI).href)
      : payload.images;
    post('camp:generate-request', { ...payload, images });
  },
  /** 订阅生成进度/结果（camp:gen-state / camp:gen-result），返回取消函数 */
  onGenMessage: (fn) => {
    genListeners.add(fn);
    return () => genListeners.delete(fn);
  },
  /**
   * 请求打开宿主「图片拆分器」对话框手动切分（精灵图模式：网格/框选/自动检测）。
   * 通知式；导出的切片经 onSplitMessage 订阅 camp:split-result 送达。
   */
  requestSplit: (images) => {
    const abs = Array.isArray(images)
      ? images.map((u) => new URL(u, document.baseURI).href)
      : images;
    post('camp:split-request', { images: abs });
  },
  /** 订阅图片拆分器导出结果（camp:split-result），返回取消函数 */
  onSplitMessage: (fn) => {
    splitListeners.add(fn);
    return () => splitListeners.delete(fn);
  },
  ackResult: (stamp) => post('camp:ack-result', { stamp }),
  upload: (dataUrl, fileName) => request('camp:upload-request', { dataUrl, fileName }),
  saveLayout: (layout) => post('camp:save-layout', { layout }),
  exportImage: (dataUrl, fileName) => request('camp:export-request', { dataUrl, fileName }),
  close: () => post('camp:close'),
};
