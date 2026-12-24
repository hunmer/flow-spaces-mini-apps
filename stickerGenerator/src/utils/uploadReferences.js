export const UPLOAD_WORKFLOW_ID = 'c6730a9e-4ca1-43c7-a46d-121c7b55df7d';

function isPublicUrl(value) {
  try {
    const { protocol, hostname } = new URL(value);
    const host = hostname.replace(/\.$/, '');
    return ['https:', 'http:'].includes(protocol) && host.includes('.')
      && !/(?:^|\.)(localhost|local|internal)$/.test(host)
      && !/^(?:0|10|127|169\.254|172\.(?:1[6-9]|2\d|3[01])|192\.168)\./.test(host);
  } catch {
    return false;
  }
}

// 只读取批量上传的外层结束节点，避免拿到循环内单张图片的结果。
export async function uploadReferences(AS, urls) {
  if (!urls.length || urls.some(url => typeof url !== 'string' || !url.trim() || /^(blob|data):/i.test(url.trim()))) {
    throw new Error('参考图不可用，请重新选择图片');
  }
  let payload = await AS.callPluginTool(
    '@flow-spaces/builtin', 'execute_workflow_sync',
    { workflow_id: UPLOAD_WORKFLOW_ID, input: { urls }, max_wait_ms: 600000, fault_tolerance: 'stop' },
    { meta: { workflowId: UPLOAD_WORKFLOW_ID, label: '上传参考图' } },
  );
  for (let i = 0; i < 5; i++) {
    if (!payload || payload.error || payload.success === false || payload.timedOut
        || (payload.status && !['completed', 'success'].includes(payload.status))) {
      throw new Error(payload?.error?.message || payload?.error || payload?.message || '参考图上传失败');
    }
    if (payload.steps || payload.urls || Array.isArray(payload)) break;
    payload = payload.result ?? payload.data;
  }
  const steps = payload?.steps?.filter(step => step.status !== 'skipped') || [];
  const failed = steps.find(step => step.error || step.status === 'failed' || step.output?.success === false);
  if (failed) throw new Error(failed.error?.message || failed.error || '参考图上传失败');
  const end = steps.findLast(step => step.nodeId === 'node_1783937424474_end')
    || steps.findLast(step => step.nodeType === 'end' || step.nodeId?.endsWith('_end') || step.nodeLabel === '结束');
  const out = end?.output ?? payload;
  if (out?.error || out?.success === false) throw new Error('参考图上传失败');
  const result = out?.urls ?? out?.result?.urls ?? out?.data?.urls ?? out?.result ?? out;
  const images = Array.isArray(result) ? Array.from(result, url => typeof url === 'string' ? url.trim() : '') : [];
  if (images.length !== urls.length || !images.every(isPublicUrl)) {
    throw new Error('参考图上传未返回完整的公网地址，请重试');
  }
  return images;
}
