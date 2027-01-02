// 只开放分镜编辑所需操作，不转发任意服务、SQL、工作流或文件路径。
const actions = new Set([
  'generationOptions', 'getSharedStats', 'videoQueue', 'enqueueImage', 'enqueueVideo', 'enqueueAudio',
  'enqueueBatch', 'controlQueue', 'reorderQueue', 'dismissVideoError', 'saveSettings',
  'uploadCover', 'selectCover', 'saveClipVideoChunk',
]);
const asset = /^storyboards\/[\w-]+\/assets\/(?:image|video|audio)-[\w-]+\.(?:png|jpe?g|webp|gif|bmp|avif|mp4|webm|mov|m4v|mp3|wav|ogg|aac|flac|m4a|opus)$/i;
const preview = /^storyboards\/[\w-]+\/previews\/v1-[\w-]+-\d+\.jpg$/;
const cover = /^storyboards\/[\w-]+\/(?:cover|thumbnails\/[\w-]+)\.webp$/;

function sharedMedia(path, ctx) {
  if (typeof path !== 'string') throw Error('缺少文件路径');
  const root = ctx.projectDir.replaceAll('\\', '/') + '/data/';
  const normalized = path.replaceAll('\\', '/');
  const file = normalized.startsWith(root) ? normalized.slice(root.length) : normalized;
  if (!asset.test(file) && !preview.test(file) && !cover.test(file)) throw Error('仅可读取分镜素材');
  return file;
}

function checkRefs(urls, ctx, publicOnly = false) {
  if (!Array.isArray(urls)) throw Error('无效素材列表');
  for (const url of urls) {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      const { hostname, username, password } = new URL(url);
      if (!username && !password && hostname.includes('.') &&
        !/(^|\.)(localhost|local|internal)\.?$|^\d+\.\d+\.\d+\.\d+$/.test(hostname)) continue;
    }
    if (publicOnly || !asset.test(sharedMedia(url, ctx)) || !url.replaceAll('\\', '/').startsWith(ctx.projectDir.replaceAll('\\', '/') + '/data/')) throw Error('请先上传参考素材');
  }
}

function checkInput(input, ctx) {
  if (!input) return;
  const fields = ['model', 'plugin', 'mode', 'prompt', 'aspect', 'size', 'quality', 'duration', 'enableSound',
    'imageSource', 'images', 'videos', 'audios'];
  if (Object.keys(input).some(k => !fields.includes(k))) throw Error('无效生成参数');
  for (const field of ['images', 'videos', 'audios']) {
    if (input[field] !== undefined) checkRefs(input[field], ctx, input.imageSource === 'public');
  }
}

async function sharedWorkspace({ action, params }, ctx) {
  if (!ctx.user?.id || ctx.user.role === 'guest') throw Error('请先登录');
  if (action === 'readConfig' || action === 'writeConfig') {
    if (!['layout.json', 'project-tabs.json', 'active-board.json'].includes(params.path)) throw Error('无权访问配置');
    const file = 'accounts/' + Buffer.from(ctx.user.id).toString('hex') + '/' + params.path;
    if (action === 'readConfig') return ctx.readConfig(file);
    return ctx.writeConfig(file, params.value);
  }
  if (action === 'boardQuery') {
    if (params.op === 'save') {
      const project = JSON.parse(params.args.body);
      if (!project.boardId || project.boardId !== params.args.boardId || !Array.isArray(project.assets) ||
          !Array.isArray(project.clips)) throw Error('无效的分镜项目');
      params.args.now = Math.max(Date.now(), (Number(params.args.expected) || 0) + 1);
      params.args.legacy = false;
    }
    if (params.op === 'open') return; // 最近打开的项目按账号保存
    return ctx.invokeService('boardQuery', params);
  }
  if (action === 'options' && params.key === 'model' &&
      ['d88dcb7c-7f5f-47c8-962c-89217a2c0ad6', '19f5f8a9-305d-43a6-9b05-584597213a8f'].includes(params.workflowId)) {
    return ctx.getWorkflowParameterOptions(params.workflowId, 'model');
  }
  if (action === 'publish') {
    checkRefs(params.urls, ctx);
    const result = await ctx.runWorkflow(crypto.randomUUID(), 'c6730a9e-4ca1-43c7-a46d-121c7b55df7d', { urls: params.urls });
    const end = result?.steps?.findLast(step => step.nodeType === 'end' || step.nodeId?.endsWith('_end'))?.output ?? result;
    const urls = end?.urls ?? end?.result?.urls ?? end?.data?.urls ?? end?.result ?? end;
    if (!Array.isArray(urls) || urls.length !== params.urls.length) throw Error('上传参考素材失败');
    checkRefs(urls, ctx, true);
    return { urls };
  }
  if (action === 'upload') return ctx.invokeService('uploadAssetChunk', params);
  if (action === 'savePreview' || action === 'discardUpload') {
    const { join, dirname } = await import('node:path');
    const { mkdir, writeFile, rm } = await import('node:fs/promises');
    const { path, data } = params;
    if (typeof path !== 'string') throw Error('路径无效');
    const file = join(ctx.projectDir, 'data', path);
    if (action === 'discardUpload' && /^storyboards\/[\w-]+\/assets\/[\w-]+\.part$/.test(path)) return rm(file, { force: true });
    if (action !== 'savePreview' || !preview.test(path)) throw Error('路径无效');
    await mkdir(dirname(file), { recursive: true });
    return writeFile(file, Buffer.from(data, 'base64'));
  }
  if (!actions.has(action)) throw Error('分享页不支持该操作');
  if (action === 'enqueueVideo' || action === 'enqueueImage') checkInput(params.input, ctx);
  if (action === 'controlQueue') checkInput(params.replacement?.input, ctx);
  if (action === 'enqueueBatch') for (const item of params.items) {
    checkInput(item.image?.input, ctx);
    checkInput(item.video?.input, ctx);
  }
  const result = await ctx.invokeService(action, params);
  if (action === 'videoQueue' && params?.revision === result.revision) return null;
  return result;
}

export default { sharedWorkspace, sharedMedia };
