const workflowId = '5130958f-a78e-4c36-8f03-1f2f733b87d7';
// 服务端独立加载此脚本，工作流只从固定列表选取。
const imageWorkflows = {
  text_to_image: 'd88dcb7c-7f5f-47c8-962c-89217a2c0ad6',
  image_to_image: '19f5f8a9-305d-43a6-9b05-584597213a8f',
};
const file = 'generation-queue.json';

function resultUrl(response) {
  const run = response?.data ?? response?.result ?? response;
  const steps = run?.steps || [];
  const last = steps.find(s => s.nodeId === 'node_1782272191524_rvv1lk' && s.status !== 'skipped');
  const result = last?.output?.result ?? steps.find(s => s.nodeId === 'node_1794936170449_a961b1')?.output?.urls;
  let video = result?.video ?? result;
  if (typeof video === 'string' && video.trim().startsWith('[')) {
    try { video = JSON.parse(video); } catch { video = null; }
  }
  const url = Array.isArray(video) ? video[0] : video;
  if (typeof url === 'string' && /^(https?:\/\/|\/static\/uploads\/|data:video\/)/i.test(url)) return url;
  const error = response?.error || run?.error || steps.find(s => s.error)?.error || steps.find(s => s.output?.error)?.output.error;
  throw Error(error?.message || error || (run?.timedOut ? '工作流等待超时' : '工作流未返回视频，请检查 LibTV 配置或执行记录'));
}

function imageResults(run, job) {
  const steps = (run?.steps || []).filter(s => s.status !== 'skipped');
  const failure = steps.find(s => s.error || s.output?.success === false);
  if (run?.timedOut) throw Error('工作流仍在运行，请先核对执行记录');
  if (run?.error || failure || (run?.status && !['completed', 'success'].includes(run.status))) {
    const error = run?.error || failure?.error || failure?.output?.message;
    throw Error(error?.message || error || '图片生成失败');
  }
  // 不采集上传节点中的参考图。
  const end = steps.findLast(s => s.nodeType === 'end' || s.nodeId === 'node_1782272191524_rvv1lk'
    || s.nodeId?.endsWith('_end') || s.nodeLabel?.includes('结束'));
  if (end?.output?.error) throw Error(end.output.error);
  const result = end?.output?.result ?? run?.images;
  const urls = (Array.isArray(result) ? result : [result])
    .map(item => typeof item === 'string' ? item : item?.url || item?.imageUrl)
    .filter(url => typeof url === 'string' && /^(https?:\/\/|\/static\/uploads\/|data:image\/)/i.test(url));
  if (!urls.length) throw Error('工作流未返回图片');
  return urls.map((url, i) => ({
    id: 'image-' + job.id + '-' + i, name: job.name + (urls.length > 1 ? ' · ' + (i + 1) : ''),
    type: 'image', url, generated: true, duration: 0, resolution: '',
  }));
}

function read(ctx) {
  return ctx.readConfig(file) || { revision: 0, jobs: [] };
}
function write(ctx, state) {
  state.revision++;
  ctx.writeConfig(file, state);
}

// 新图排在原参考图之后、参考视频之前，仅后者的 Mixed 序号需要顺延。
function attachImages(job, images) {
  const input = job.input;
  const count = input.images.length;
  input.prompt = input.prompt.replace(/\{\{Mixed (\d+)\}\}/g, (token, n) =>
    Number(n) > count ? '{{Mixed ' + (Number(n) + images.length) + '}}' : token);
  input.images.push(...images.map(a => a.url));
  input.mode = 'mixed2video';
  job.refs.push(...images.map(a => a.id));
}

// 同一应用的所有窗口共用队列。领取和落盘之间没有 await，运行中的任务由宿主登记。
function advance(ctx, state) {
  const active = state.jobs.find(j => j.status === 'running');
  if (active) {
    if (ctx.listRunningTasks().some(t => t.taskId === active.id)) return;
    // 服务器重启后不自动重提已经发出的付费请求。
    active.status = 'failed';
    active.error = '服务已重启，请核对工作流记录后再生成';
    delete active.input;
    write(ctx, state);
  }
  for (const job of state.jobs) {
    if (job.status !== 'queued') continue;
    if (job.dependsOn) {
      const parent = state.jobs.find(j => j.id === job.dependsOn);
      if (parent?.status !== 'completed' || !parent.images?.length) {
        job.status = 'skipped';
        delete job.input;
        if (parent) parent.error = (parent.error || '未生成参考图') + '，已跳过该片段的视频';
        write(ctx, state);
        continue;
      }
      attachImages(job, parent.images);
    }
    job.status = 'running';
    write(ctx, state);
    void run(ctx, job).catch(error => console.error('[video_storyboard] 保存任务结果失败', job.id, error));
    break;
  }
}

async function run(ctx, job) {
  let outcome;
  try {
    if (job.kind === 'image') {
      const result = await ctx.runWorkflow(job.id, imageWorkflows[job.mode], job.input);
      outcome = { status: 'completed', images: imageResults(result, job) };
    } else {
      const url = resultUrl(await ctx.runWorkflow(job.id, workflowId, job.input));
      const video = { id: 'video-' + job.id, name: job.name + ' · ' + new Date().toTimeString().slice(0, 8),
        url, generated: true, type: 'video', duration: +job.input.duration, resolution: '' };
      outcome = { status: 'completed', video };
    }
  } catch (error) {
    outcome = { status: 'failed', error: error.message || String(error) };
  }
  // 等待期间可能又入队了其他片段，不能写回早先的整个快照。
  const state = read(ctx);
  const current = state.jobs.find(j => j.id === job.id);
  if (!current || current.status !== 'running') return;
  delete current.input;
  Object.assign(current, outcome);
  write(ctx, state);
  advance(ctx, state);
}

// 整批校验后一次落盘。每个视频只能依赖同一片段在本批次内生成的参考图。
function enqueueBatch({ batchId, boardId, items }, ctx) {
  if (!ctx.runWorkflow) throw Error('请更新并重启 Flow Spaces 服务端以启用后台生成');
  if (!batchId || !boardId || !Array.isArray(items) || !items.length) throw Error('请选择片段');
  const state = read(ctx);
  if (state.jobs.some(j => j.batchId === batchId && j.boardId === boardId)) return state;
  const busy = new Set(state.jobs.filter(j => j.boardId === boardId && ['queued', 'running'].includes(j.status)).map(j => j.clip));
  const jobs = [];
  for (const [i, item] of items.entries()) {
    const { clip, name, sourceId, image, video } = item;
    if (!clip || (!image && !video)) throw Error('缺少片段生成参数');
    if (busy.has(clip)) throw Error(name + ' 已在队列中，请取消勾选');
    busy.add(clip);
    const base = { batchId, boardId, clip, status: 'queued' };
    const key = batchId + '-' + i;
    if (image) {
      if (!Object.hasOwn(imageWorkflows, image.mode) || !image.input?.prompt?.trim()) throw Error(name + ' 缺少生图参数');
      jobs.push({ ...base, id: key + '-image', name: name + ' · 参考图', kind: 'image',
        mode: image.mode, input: image.input, refs: image.refs || [] });
    }
    if (video) {
      if (!video.input?.prompt?.trim() || !Array.isArray(video.input.images)) throw Error(name + ' 缺少视频参数');
      jobs.push({ ...base, id: key + '-video', name: name + ' · 视频', kind: 'video', sourceId,
        input: video.input, refs: video.refs || [], dependsOn: image ? key + '-image' : undefined });
    }
  }
  state.jobs.push(...jobs);
  write(ctx, state);
  advance(ctx, state);
  return state;
}

function enqueue(job, ctx) {
  if (!ctx.runWorkflow) throw Error('请更新并重启 Flow Spaces 服务端以启用后台生成');
  if (!job?.id || !job.boardId || !job.input?.prompt?.trim()) throw Error('缺少生成参数');
  const image = job.kind === 'image';
  if (image && !Object.hasOwn(imageWorkflows, job.mode)) throw Error('无效的图片生成模式');
  if (!image && !job.clip) throw Error('请选择片段');
  const state = read(ctx);
  if (state.jobs.some(j => j.id === job.id)) return state;
  if (!image && state.jobs.some(j => j.kind !== 'image' && j.boardId === job.boardId && j.clip === job.clip && ['running','queued'].includes(j.status))) {
    throw Error('该片段已在生成队列中');
  }
  if (!image) state.jobs = state.jobs.filter(j => !(j.kind !== 'image' && j.status === 'failed' && j.clip === job.clip && j.boardId === job.boardId));
  state.jobs.push({ ...job, status: 'queued' });
  write(ctx, state);
  advance(ctx, state);
  return state;
}

export default {
  enqueueBatch,
  videoQueue(_, ctx) {
    const state = read(ctx);
    if (ctx.runWorkflow) advance(ctx, state);
    return state;
  },
  enqueueVideo: (job, ctx) => enqueue({ ...job, kind: 'video' }, ctx),
  enqueueImage: (job, ctx) => enqueue({ ...job, kind: 'image' }, ctx),
  dismissVideoError({ id }, ctx) {
    const state = read(ctx);
    state.jobs = state.jobs.filter(j => j.status !== 'failed' || j.id !== id);
    write(ctx, state);
    return state;
  },
};
