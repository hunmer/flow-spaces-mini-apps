import { exportSize, isLocalVideo, isProjectAsset, uid } from './model.js';
import { source } from './sample.js';

const plugin = 'workflow.ffmpeg';

export async function hasFFmpeg(host = window) {
  const api = host.AgentSpaces;
  if (!(host.electronAPI?.isElectron || host.electron || /Electron\//i.test(host.navigator?.userAgent || ''))) return false;
  if (!api?.executePluginTool || !api.saveDataFile || !api.deleteDataFile || !api.dataFileUrl) return false;
  try {
    return !!(await api.getPluginInfo(plugin))?.enabled;
  } catch {
    return false;
  }
}

export function finishedMovies(jobs, projects, { boardId, creator, oldest } = {}) {
  const owners = new Map(projects.map(p => [p.id, p.createdBy]));
  const latest = new Map();
  for (const job of jobs) {
    if (job.status !== 'completed' || !job.file || !job.boardId) continue;
    if (boardId && job.boardId !== boardId) continue;
    const author = owners.get(job.boardId);
    if (creator && author !== creator) continue;
    const previous = latest.get(job.boardId);
    if (!previous || job.createdAt > previous.createdAt) latest.set(job.boardId, { ...job, creator: author });
  }
  return [...latest.values()]
    .sort((a, b) => oldest ? a.createdAt - b.createdAt : b.createdAt - a.createdAt);
}

export async function exportQueue(operation = 'list', params = {}) {
  const result = await window.AgentSpaces.executePluginTool(plugin, 'ffmpeg_export_queue', { operation, ...params });
  if (!result?.success || !Array.isArray(result.jobs)) {
    if (/not enabled/i.test(result?.error)) throw Error('请为视频分镜启用 FFmpeg 插件，并重开应用');
    throw Error(result?.error || '请更新 FFmpeg 插件至 1.1.0 或更高版本并重启服务端');
  }
  return result.jobs;
}

// Canvas 只负责静帧、透明字幕。入队后暂存文件归插件管理，关闭页面无需等待编码。
export async function enqueueExport(project, clips, music, frame, status, signal, musicOffset = 0, id = uid()) {
  const api = window.AgentSpaces;
  const needsRange = (music && musicOffset) || clips.some(c => (c.asset?.type === 'video' && c.offset) || c.duration < .1);
  const local = new Map();
  function collect(asset) {
    if (!asset || !isProjectAsset(asset.url)) return;
    const path = asset.url.replaceAll('\\', '/');
    const relative = path.slice(path.lastIndexOf('/storyboards/') + 1);
    if (relative.startsWith('storyboards/' + project.boardId + '/assets/' + asset.type + '-')) local.set(asset.url, relative);
  }
  for (const { asset } of clips) if (asset?.type === 'video') collect(asset);
  if (music) collect(music);
  const crop = project.frameFit === 'cover' && clips.some(c => c.asset?.type === 'video');
  if (needsRange || local.size || crop) {
    const result = await api.executePluginTool(plugin, 'ffmpeg_export_queue', { operation: 'list' });
    if (crop && !result?.supportsCrop) throw Error('裁剪填充需要 FFmpeg 插件 1.4.0 或更高版本，请更新并重启服务端，或勾选浏览器实时录制');
    if (!result?.supportsProjectAssets) local.clear();
    if (needsRange && !result?.supportsRange) throw Error('请更新 FFmpeg 插件至 1.2.0 并重启服务端，或勾选浏览器实时录制');
  }
  const files = [], paths = new Map();
  async function stage(blob, ext) {
    signal.throwIfAborted();
    const name = 'tmp-' + id + '-' + files.length + '.' + ext;
    files.push('video-output/' + name);
    await api.saveDataFile('video-output/' + name, blob);
    return name;
  }
  async function mediaPath(asset) {
    const url = asset.url;
    if (local.has(url)) return local.get(url);
    if (/^https?:\/\//i.test(url) || url.startsWith('/static/uploads/')) return url;
    if (!url.startsWith('data:') && !isLocalVideo(url) && !isProjectAsset(url)) throw Error('不支持的媒体地址');
    if (!paths.has(url)) {
      const src = source(url);
      if (!src) throw Error('当前宿主无法读取本地视频');
      const response = await fetch(src, { signal });
      if (!response.ok) throw Error('读取导出素材失败 · ' + asset.name);
      paths.set(url, await stage(await response.blob(), 'media'));
    }
    return paths.get(url);
  }
  let submitted = false;
  try {
    const prepared = [];
    for (const [i, clip] of clips.entries()) {
      signal.throwIfAborted();
      status('准备素材 ' + (i + 1) + ' / ' + clips.length);
      const { asset, subtitle, start, duration } = clip;
      const item = { start, duration };
      if (asset?.type === 'video') {
        item.video = true;
        if (crop) item.crop = true;
        if (clip.offset) item.offset = clip.offset;
        item.path = await mediaPath(asset);
        if (subtitle) item.overlay = await stage(await frame(null, subtitle, true), 'png');
      } else {
        item.path = await stage(await frame(asset, subtitle, false), 'png');
      }
      prepared.push(item);
    }
    const soundtrack = music && await mediaPath(music);
    const [width, height] = exportSize(project);
    signal.throwIfAborted();
    status('正在加入导出队列');
    const jobs = await exportQueue('enqueue', { id, title: project.title, boardId: project.boardId,
      width, height, clips: prepared, music: soundtrack, musicOffset });
    submitted = true;
    return jobs;
  } finally {
    if (!submitted) await Promise.allSettled(files.map(file => api.deleteDataFile(file)));
  }
}
