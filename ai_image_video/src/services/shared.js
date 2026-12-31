const textWorkflow = 'd88dcb7c-7f5f-47c8-962c-89217a2c0ad6';
const imageWorkflow = '19f5f8a9-305d-43a6-9b05-584597213a8f';
const uploadWorkflow = 'c6730a9e-4ca1-43c7-a46d-121c7b55df7d';

function publicImage(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return false;
  const { hostname, username, password } = new URL(value);
  const host = hostname.replace(/\.$/, '');
  return !username && !password && host.includes('.') &&
    !/(^|\.)(localhost|local|internal)$|^\d+\.\d+\.\d+\.\d+$/.test(host);
}

async function run(ctx, workflow, input) {
  const result = await ctx.runWorkflow(crypto.randomUUID(), workflow, input);
  const steps = result?.steps?.filter(step => step.status !== 'skipped') || [];
  const failed = steps.find(step => step.error || step.status === 'failed' || step.output?.success === false);
  if (result?.timedOut) throw Error('工作流仍在运行，请勿重复提交');
  if (failed || result?.error || result?.success === false || (result?.status && !['success', 'completed'].includes(result.status))) {
    throw Error(failed?.error?.message || failed?.error || result?.message || '工作流执行失败');
  }
  const end = steps.findLast(step => workflow === uploadWorkflow && step.nodeId === 'node_1783937424474_end')
    ?? steps.findLast(step => step.nodeType === 'end' || step.nodeId?.endsWith('_end')
      || step.nodeId === 'node_1782272191524_rvv1lk' || step.nodeLabel?.includes('结束'));
  if (end?.output?.error) throw Error('工作流执行失败');
  return end?.output ?? result;
}

// 只将服务端分配的临时文件交给上传工作流，不接受客户端传入的本地路径。
async function upload({ uploadId, ext, offset, size, data }, ctx) {
  if (typeof uploadId !== 'string' || !/^[\da-f-]{36}$/i.test(uploadId) ||
      !['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'].includes(ext) ||
      !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(size) ||
      size > 20 * 1024 * 1024 || typeof data !== 'string') throw Error('无效参考图');
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length || offset + bytes.length > size) throw Error('参考图大小不符');
  const { join } = await import('node:path');
  const { constants, mkdir, open, rename, rm } = await import('node:fs/promises');
  const dir = join(ctx.projectDir, 'data', 'uploads', Buffer.from(ctx.user.id).toString('hex'));
  await mkdir(dir, { recursive: true });
  const file = join(dir, uploadId + '.' + ext + '.part');
  const handle = await open(file, offset ? constants.O_APPEND | constants.O_WRONLY : 'wx');
  try {
    if ((await handle.stat()).size !== offset) throw Error('请重新上传参考图');
    await handle.writeFile(bytes);
  } finally {
    await handle.close();
  }
  if (offset + bytes.length < size) return null;
  const ready = join(dir, crypto.randomUUID() + '.' + ext);
  await rename(file, ready);
  try {
    const out = await run(ctx, uploadWorkflow, { urls: [ready] });
    const urls = out.urls ?? out.result?.urls ?? out.data?.urls ?? out.result ?? out;
    if (!Array.isArray(urls) || !publicImage(urls[0])) throw Error('参考图上传失败');
    return { url: urls[0] };
  } finally {
    await rm(ready, { force: true });
  }
}

async function generate({ input, meta }, ctx) {
  const { mode, title, group, creatorName, imageIndex, imageCount, submittedAt } = meta;
  if (creatorName !== ctx.user.id) throw Error('登录账号已切换，请刷新页面');
  const workflow = mode === 'text_to_image' ? textWorkflow : mode === 'image_to_image' ? imageWorkflow : null;
  const { model, prompt, aspect, size, images } = input;
  if (!workflow || !ctx.getWorkflowParameterOptions(workflow, 'model').includes(model) ||
      typeof prompt !== 'string' || !prompt.trim() || typeof aspect !== 'string' || !/^\d{1,2}:\d{1,2}$/.test(aspect) ||
      !['1k', '1.5k', '2k', '4k'].includes(size)) throw Error('无效生成参数');
  const args = { model, prompt, aspect, size };
  if (workflow === imageWorkflow) {
    if (!Array.isArray(images) || !images.length || images.length > 4 || !images.every(publicImage)) throw Error('请先上传参考图');
    Object.assign(args, { images, imageSource: 'public' });
  }
  const out = await run(ctx, workflow, args);
  const result = out.result ?? out.images ?? out;
  const items = (Array.isArray(result) ? result : [result])
    .map(image => typeof image === 'string' ? image : image?.url || image?.imageUrl)
    .filter(publicImage).map(url => ({ type: 'image', url }));
  if (!items.length) throw Error('工作流未返回图片');
  await ctx.invokeService('add_results', {
    items, mode, creatorName: ctx.user.id, provider: model.split('+')[0], model, ratio: aspect, resolution: size,
    prompt: typeof meta.prompt === 'string' ? meta.prompt : prompt, title: typeof title === 'string' ? title : '', group,
    batchId: crypto.randomUUID(), submittedAt: Number.isSafeInteger(submittedAt) ? submittedAt : Date.now(),
    imageIndex: Number.isInteger(imageIndex) ? imageIndex : 0, imageCount: Number.isInteger(imageCount) ? imageCount : 1,
  });
  return { items };
}

export default {
  sharedWorkspace({ action, params }, ctx) {
    if (!ctx.user?.id || ctx.user.role === 'guest') throw Error('请先登录');
    if (action === 'options' && params.key === 'model' && [textWorkflow, imageWorkflow].includes(params.workflowId)) {
      return ctx.getWorkflowParameterOptions(params.workflowId, 'model');
    }
    if (action === 'upload') return upload(params, ctx);
    if (action === 'generate') return generate(params, ctx);
    return ctx.invokeService('sharedHistory', { action, params });
  },
};
