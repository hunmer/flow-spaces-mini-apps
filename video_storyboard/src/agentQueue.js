import { progressOf } from './queueView.js';

export function requireIds(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== ids.length) {
    throw Error('请提供非空且不重复的 ID 列表');
  }
  return ids;
}

export function jobAt(records, id) {
  const job = records.find(j => j.id === id);
  if (!job) throw Error('找不到任务，请重新读取分镜');
  return job;
}

export function jobInfo(job) {
  const { id, clip, kind, status, name, batchId, dependsOn, promptId, error, video, images, audio, cover, edit } = job;
  return { id, clip, kind, status, name, batchId, dependsOn, promptId, cover, progress: progressOf([job]),
    error: error && String(error).replace(/https?:\/\/\S+/gi, '[地址]').slice(0, 500),
    canQuery: status === 'failed' && kind === 'video' && !job.pendingSave && job.input?.plugin === 'libtv'
      && !!(job.videoTask?.executionId || job.videoTask?.nodeKey) && job.videoTask.status !== 'not_submitted',
    queryOnly: !!job.queryOnly, saving: !!job.pendingSave,
    edit: edit && { start: edit.start, stop: edit.stop, sourceId: job.sourceId },
    resultIds: audio ? [audio.id] : video ? [video.id] : images?.map(a => a.id) };
}

export async function controlJobs(action, { jobId, jobIds }, ui) {
  if (!['retry', 'pause', 'resume', 'cancel', 'query'].includes(action)) throw Error('未知的队列操作');
  if ((jobId === undefined) === (jobIds === undefined)) throw Error('请提供 jobId 或 jobIds 其中一项');
  const ids = requireIds(jobIds ?? [jobId]);
  const jobs = ids.map(id => jobAt(ui.records, id));
  if (action === 'query' && ids.length !== 1) throw Error('一次只能回查一个任务');
  if (['query', 'retry'].includes(action) && jobs.some(j => j.status !== 'failed')) throw Error('只能回查或重试失败任务');
  const statusOf = (state, id) => ({ jobId: id, status: jobAt(state.jobs, id).status });
  if (action !== 'retry') {
    const state = await ui.control(action, ids);
    const results = ids.map(id => statusOf(state, id));
    return jobIds ? { results } : results[0];
  }
  // UI 重试可能重新裁剪并创建新任务，也可能恢复旧参数并复用原 ID。
  const results = [];
  for (const job of jobs) {
    try {
      const result = await ui.retry(job);
      results.push(typeof result === 'string'
        ? { jobId: result, originalJobId: job.id, submitted: true } : statusOf(result, job.id));
    } catch (e) {
      if (!jobIds) throw e;
      results.push({ jobId: job.id, error: e.message });
    }
  }
  return jobIds ? { results } : results[0];
}
