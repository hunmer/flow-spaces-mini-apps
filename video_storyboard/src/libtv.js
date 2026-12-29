export async function unbindLibTVCanvas(api = window.AgentSpaces) {
  const result = await api.executePluginTool('workflow.libtv', 'libtv_project_unuse', {});
  if (result?.success) return;
  const message = result?.error || result?.message;
  if (!message || /unknown tool|plugin not found|not enabled|no registered tools/i.test(message)) {
    throw Error('请启用 LibTV 插件并更新至 1.3.0 或更高版本，然后重新打开视频分镜。');
  }
  throw Error('解绑失败 · ' + message);
}
