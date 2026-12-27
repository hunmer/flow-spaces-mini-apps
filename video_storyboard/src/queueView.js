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
