import tools from './tools.js';

const slow = new Set(['import_assets', 'import_shot_images', 'export_assets', 'edit_video_segment', 'apply_video_edit', 'regenerate_asset', 'control_generation']);

// requestClient 广播给所有预览窗口，只有返回 editor 的那个窗口执行写操作。
export default Object.fromEntries(tools.map(({ name }) => [name, async (input, ctx) => {
  if (name !== 'get_storyboard' && !input.editor) throw Error('请先调用 get_storyboard 获取 editor');
  try {
    const result = await ctx.requestClient('video_storyboard', { name, input }, slow.has(name) || name.startsWith('generate_') ? 120000 : 15000);
    if (name === 'get_export_status') {
      for (const job of result.jobs) {
        if (job.status === 'completed' && job.file) {
          job.downloadPath = '/api/mini-apps/' + encodeURIComponent(ctx.projectId) + '/data/file?download=true&path=' + encodeURIComponent(job.file);
        }
      }
    }
    return result;
  } catch (e) {
    if (/timed out/.test(e.message)) throw Error('编辑器未响应。请打开视频分镜并重新读取 get_storyboard，核对任务后再操作，勿重复提交。');
    throw e;
  }
}]));
