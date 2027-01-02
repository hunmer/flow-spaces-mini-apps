export async function unbindLibTVCanvas(api = window.AgentSpaces) {
  let result;
  try { result = await api.executePluginTool('workflow.libtv', 'libtv_project_unuse', {}); }
  catch (e) { result = { error: e.message || String(e) }; }
  if (result?.success) return;
  const message = result?.error || result?.message;
  if (/plugin not found|not enabled/i.test(message)) throw Error('请启用 LibTV 插件，然后重新打开视频分镜。');
  if (/unknown tool|no registered tools/i.test(message)) {
    throw Error('当前 LibTV 插件未注册画布解绑动作，请更新至 1.7.3 或更高版本并重新加载插件。');
  }
  if (!message) throw Error('解绑失败，LibTV 插件未返回执行结果。');
  throw Error('解绑失败 · ' + message);
}

// 仅使用所选版本的原始标识，缺失时不能跳到当前绑定的画布或最近一次执行。
export function videoHistoryLinks(asset) {
  if (!asset.generated || asset.uploadedClipId || !asset.videoTask) return {};
  const { plugin, projectUuid, workflowId, executionId } = asset.videoTask;
  const valid = id => typeof id === 'string' && /^[a-z0-9][a-z0-9_-]*$/i.test(id);
  const links = {};
  if ((!plugin || plugin === 'libtv') && valid(projectUuid)) {
    links.canvas = 'https://www.liblib.tv/canvas?projectId=' + projectUuid;
  }
  if (valid(workflowId) && valid(executionId)) {
    links.execution = '/workflows/' + workflowId + '?executionLogId=' + executionId + '&preview=1';
  }
  return links;
}
