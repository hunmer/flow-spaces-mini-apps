import { end, round, uid } from './model.js';
import { exportMovie, exportClips } from './media.js';

// 入队前就分配 ID，长视频暂存与浏览器实时录制都不占用 Agent RPC。
export function startExport(project, range, input, ffmpeg, report, receive, render = exportMovie) {
  const { boardId, title, tracks } = project;
  const [width, height] = project.resolution.split('x').map(Number);
  if (!['auto', 'all', undefined].includes(input.scope)) throw Error('导出范围仅支持 auto 或 all');
  const selected = input.scope === 'all' ? null : range;
  const start = selected?.start ?? 0;
  const stop = selected?.stop ?? end(project.clips.at(-1));
  if (stop - start < 1 / 60) throw Error('请至少选择一帧');
  const options = { range: selected, ffmpeg, subtitles: input.subtitles ?? tracks.subtitles,
    music: input.music ?? tracks.music, jobId: uid() };
  exportClips(project, selected, options.subtitles);
  const id = options.jobId;
  const controller = new AbortController();
  const job = { id, boardId, title, width, height, createdAt: Date.now(), duration: round(stop - start),
    status: 'preparing', progress: 0, engine: ffmpeg ? 'ffmpeg' : 'browser' };
  const patch = changes => report(id, changes);
  patch({ ...job, controller });
  async function run() {
    try {
      const result = await render(project, options, progress => patch({ status: 'running', progress }),
        controller.signal, stage => patch({ stage }));
      if (ffmpeg) {
        receive(result);
        patch(null);
      } else {
        const file = 'video-output/' + id + (result.type.includes('mp4') ? '.mp4' : '.webm');
        patch({ status: 'saving', progress: 99 });
        await window.AgentSpaces.saveDataFile(file, result);
        patch({ status: 'completed', progress: 100, file, controller: null });
      }
    } catch (e) {
      patch(controller.signal.aborted ? { status: 'cancelled', controller: null }
        : { status: 'failed', error: e.message || String(e), controller: null });
    }
  }
  void run();
  return { jobId: id, boardId, status: job.status, engine: job.engine, start, stop, duration: job.duration };
}

export function exportStatus(jobs, boardId, jobId) {
  const rows = jobs.filter(j => j.boardId === boardId && (!jobId || j.id === jobId));
  if (jobId && !rows.length) throw Error('当前项目找不到此导出任务');
  return { jobs: rows.map(({ id, title, status, progress, duration, width, height, createdAt, stage, error, file, engine }) =>
    ({ jobId: id, boardId, title, status, progress, duration, width, height, createdAt, stage, error, file, engine: engine || 'ffmpeg' })) };
}
