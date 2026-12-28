import tools from './tools.js';

// requestClient 广播给所有预览窗口，只有返回 editor 的那个窗口执行写操作。
export default Object.fromEntries(tools.map(({ name }) => [name, async (input, ctx) => {
  if (name !== 'get_storyboard' && !input.editor) throw Error('请先调用 get_storyboard 获取 editor');
  try {
    return await ctx.requestClient('video_storyboard', { name, input }, name.startsWith('generate_') ? 120000 : 15000);
  } catch (e) {
    if (/timed out/.test(e.message)) throw Error('编辑器未响应。请打开视频分镜并重新读取 get_storyboard，核对任务后再操作，勿重复提交。');
    throw e;
  }
}]));
