// 本地参考图 → 公网 URL：走「批量上传文件」工作流（腾讯云 COS 转存）。
//
// 工作流输入：{ urls: string[] }，每项为 server 本机文件路径或 http URL；
// 工作流输出：{ urls: string[] }（与输入顺序一一对应的公网 URL）。
// 凭据由平台 __config__（workflow.tencent-cos）自动注入，无需前端传递。

export const DEFAULT_UPLOAD_WORKFLOW_ID = 'c6730a9e-4ca1-43c7-a46d-121c7b55df7d';

// URL → 稳定短哈希（服务端缩略图文件名防碰撞；覆盖式写入，重复生成不累积垃圾文件）
export function hashUrl(url) {
  let h = 5381;
  for (let i = 0; i < url.length; i += 1) h = ((h << 5) + h + url.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

// unwrap: { success, result } / { data } 多层穿透，找到含 steps/status 的执行载荷
export function unwrapWorkflowPayload(value) {
  let payload = value;
  for (let i = 0; i < 5; i += 1) {
    if (!payload || typeof payload !== 'object') break;
    if (Array.isArray(payload.steps) || payload.status || payload.workflow_id || payload.executionId) break;
    if (payload.result && typeof payload.result === 'object') { payload = payload.result; continue; }
    if (payload.data && typeof payload.data === 'object') { payload = payload.data; continue; }
    break;
  }
  return payload;
}

// 从执行载荷中提取最外层 end 节点输出的 urls: string[]
export function extractPublicUrls(payload) {
  const status = payload?.status;
  if (status && status !== 'completed' && status !== 'success') {
    throw new Error(payload?.timedOut
      ? '转存工作流仍在运行，请稍后查看任务中心'
      : `转存工作流状态异常：${status}`);
  }
  const steps = Array.isArray(payload?.steps) ? payload.steps : [];
  const ends = steps.filter((st) => String(st?.nodeId || '').endsWith('_end'));
  const endStep = ends[ends.length - 1]
    || [...steps].reverse().find((st) => String(st?.nodeLabel || '').includes('结束'));
  const out = endStep?.output || {};
  const urls = out.urls
    ?? out.result?.urls
    ?? (Array.isArray(out.result) ? out.result : undefined)
    ?? out.data?.urls;
  if (!Array.isArray(urls) || !urls.length) throw new Error('转存工作流未返回公网 URL');
  return urls
    .map((v) => (typeof v === 'string' ? v : v?.url || v?.Location || ''))
    .map((v) => String(v || '').trim())
    .filter(Boolean);
}

// 批量转公网。urls: string[]（优先本机 path，http URL 亦可）。
export async function uploadToPublic(AS, { urls, workflowId }) {
  const list = (Array.isArray(urls) ? urls : []).map((v) => String(v || '').trim()).filter(Boolean);
  if (!list.length) return [];
  const wfId = workflowId || DEFAULT_UPLOAD_WORKFLOW_ID;
  const result = await AS.callPluginTool(
    '@flow-spaces/builtin',
    'execute_workflow_sync',
    { workflow_id: wfId, input: { urls: list }, max_wait_ms: 600000 },
    {
      taskId: `mj-upload-${Date.now()}`,
      meta: { label: '参考图转公网', workflowId: wfId, count: list.length },
    },
  );
  return extractPublicUrls(unwrapWorkflowPayload(result));
}

export function usableRefPath(s) {
  const v = String(s || '').trim();
  return /^(https?:\/\/|[A-Za-z]:[\\/]|\\\\|\/)/.test(v) ? v : '';
}

// FileUpload 上传完成后的文件条目 → 可供工作流使用的路径/URL
// 只接受工作流可消费的形式：http(s) URL、Windows 盘符/UNC、Unix 绝对路径。
// File 对象自带的相对 path（如 './0_1.png'）会被过滤，避免把无效输入送进转存工作流。
export function localRefPath(file) {
  const f = file || {};
  const candidates = [f.uploadedPath, f.path, f.uploadedHttpPath, f.httpPath];
  for (const c of candidates) {
    const v = usableRefPath(c);
    if (v) return v;
  }
  return '';
}
