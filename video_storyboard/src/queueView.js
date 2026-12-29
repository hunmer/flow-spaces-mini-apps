export const queueLabels = {
  preparing: '提交中，请勿关闭', queued: '后台排队中', running: '后台生成中',
  pausing: '暂停中', paused: '已暂停', failed: '生成失败', completed: '已完成', skipped: '已跳过', cancelled: '已取消',
};

export function progressOf(steps) {
  const sum = steps.reduce((value, step) => {
    if (step.status === 'completed') return value + 1;
    const p = step.progress;
    return value + (p?.total ? p.done / p.total : 0);
  }, 0);
  const complete = steps.every(s => s.status === 'completed');
  return complete ? 100 : Math.min(99, Math.floor(100 * sum / steps.length));
}

// 成片上传前的片段失败记录保留在后台，不再参与时间线提示和批量重试。
// 旧版任务没有失败时间，按早于上传处理。重试后再次失败会写入新的时间。
export function projectJobs(jobs, { boardId, assets }) {
  const records = jobs.filter(job => job.boardId === boardId && !job.editDeleted);
  const uploaded = new Map();
  for (const { uploadedClipId, generatedAt } of assets) {
    if (uploadedClipId) uploaded.set(uploadedClipId, Math.max(uploaded.get(uploadedClipId) || 0, generatedAt || 0));
  }
  if (!uploaded.size) return records;
  const resolved = new Set(records.filter(job => !job.edit && job.status === 'failed' && uploaded.has(job.clip)
    && uploaded.get(job.clip) >= (job.failedAt || 0))
    .map(job => job.id));
  return records.filter(job => !resolved.has(job.id) && !(job.status === 'skipped' && resolved.has(job.dependsOn)));
}

export function regeneratingAssetIds(jobs) {
  const ids = new Set();
  for (const job of jobs) {
    if (job.status !== 'queued' && job.status !== 'running') continue;
    const id = job.referenceTarget?.assetId || job.regenerateId;
    if (id) ids.add(id);
  }
  return ids;
}

export function queueRows(records) {
  const groups = new Map();
  for (const job of records) {
    const id = job.dependsOn || job.id;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(job);
  }
  const rows = [];
  for (const [id, steps] of groups) {
    const job = steps.find(j => !['completed', 'skipped'].includes(j.status)) || steps.at(-1);
    const name = job.batchId ? job.name.replace(/ · (参考图|视频)$/, '') : job.name;
    const status = job.status === 'pausing' ? 'paused' : job.status;
    rows.push({ id, name, job, steps, status, progress: progressOf(steps) });
  }
  const order = ['running', 'queued', 'paused', 'failed', 'completed', 'cancelled'];
  return rows.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
}

// 徽标和筛选器都按队列行计数，连续出图和生成视频只算一项。
export function queueSummary(records) {
  const rows = queueRows(records);
  const counts = { all: rows.length, running: 0, queued: 0 };
  for (const { status } of rows) counts[status] = (counts[status] || 0) + 1;
  return { rows, counts, active: counts.running + counts.queued };
}

// 提交中的任务尚未写入队列，导入的已生成视频则可能没有本地任务记录。
export function protectedClipIds(project, activeJobs, records) {
  const locked = new Set(activeJobs.map(job => job.clip).filter(Boolean));
  const deleted = new Set(project.deletedAssetIds);
  for (const job of records) {
    if (!job.edit && job.clip && job.status === 'completed' && job.video && !deleted.has(job.video.id)) locked.add(job.clip);
  }
  const generated = new Set(project.assets.filter(a => a.generated && a.type === 'video').map(a => a.id));
  for (const clip of project.clips) {
    if (generated.has(clip.sourceId)) locked.add(clip.id);
  }
  return locked;
}

// 同一片段可以同时有出图、等待中的视频和历史结果。优先显示正在执行的步骤。
export function timelineJobs(records, preparing = []) {
  const byClip = new Map();
  const priority = { running: 4, pausing: 4, preparing: 3, queued: 2, paused: 1 };
  function consider(job) {
    if (!job.clip || job.status === 'skipped') return;
    const prev = byClip.get(job.clip);
    if ((priority[prev?.status] || 0) <= (priority[job.status] || 0)) byClip.set(job.clip, job);
  }
  records.forEach(consider);
  for (const job of preparing) {
    if (!records.some(row => row.id === job.id)) consider(job);
  }
  return byClip;
}
