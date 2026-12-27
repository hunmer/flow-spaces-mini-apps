const workflowId = '5130958f-a78e-4c36-8f03-1f2f733b87d7';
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

function read(ctx) {
  return ctx.readConfig(file) || { revision: 0, jobs: [] };
}
function write(ctx, state) {
  state.revision++;
  ctx.writeConfig(file, state);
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
  const job = state.jobs.find(j => j.status === 'queued');
  if (!job) return;
  job.status = 'running';
  write(ctx, state);
  void run(ctx, job).catch(error => console.error('[video_storyboard] 保存任务结果失败', job.id, error));
}

async function run(ctx, job) {
  let outcome;
  try {
    const url = resultUrl(await ctx.runWorkflow(job.id, workflowId, job.input));
    const video = { id: 'video-' + job.id, name: job.name + ' · ' + new Date().toTimeString().slice(0, 8),
      url, generated: true, type: 'video', duration: +job.input.duration, resolution: '' };
    outcome = { status: 'completed', video };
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

export default {
  videoQueue(_, ctx) {
    const state = read(ctx);
    if (ctx.runWorkflow) advance(ctx, state);
    return state;
  },
  enqueueVideo(job, ctx) {
    if (!ctx.runWorkflow) throw Error('请更新并重启 Flow Spaces 服务端以启用后台生成');
    if (!job?.id || !job.clip || !job.boardId || !job.input?.prompt?.trim()) throw Error('缺少视频生成参数');
    const state = read(ctx);
    if (state.jobs.some(j => j.id === job.id)) return state;
    if (state.jobs.some(j => j.boardId === job.boardId && j.clip === job.clip && ['running','queued'].includes(j.status))) {
      throw Error('该片段已在生成队列中');
    }
    state.jobs = state.jobs.filter(j => !(j.status === 'failed' && j.clip === job.clip && j.boardId === job.boardId));
    state.jobs.push({ ...job, status: 'queued' });
    write(ctx, state);
    advance(ctx, state);
    return state;
  },
  dismissVideoError({ id }, ctx) {
    const state = read(ctx);
    state.jobs = state.jobs.filter(j => j.status !== 'failed' || j.id !== id);
    write(ctx, state);
    return state;
  },
};
