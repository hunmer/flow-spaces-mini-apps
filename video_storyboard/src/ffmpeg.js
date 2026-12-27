import { end, uid } from './model.js';

const plugin = 'workflow.ffmpeg';

export async function hasFFmpeg(host = window) {
  const api = host.AgentSpaces;
  if (!(host.electronAPI?.isElectron || host.electron || /Electron\//i.test(host.navigator?.userAgent || ''))) return false;
  if (!api?.executePluginTool || !api.saveDataFile || !api.deleteDataFile || !api.dataFileUrl || !api.invokeService) return false;
  try {
    return !!(await api.getPluginInfo(plugin))?.enabled;
  } catch {
    return false;
  }
}

// ffmpeg_custom 单独接收第一个输入，其余参数由插件按双引号分词。
// 字幕只以透明 PNG 传入，文件名、字幕和项目文本都不进入滤镜表达式。
export function movieCommand(width, height, clips, music) {
  const inputs = [], filters = [], video = [], audio = [];
  const format = width % 2 || height % 2 ? 'yuv444p' : 'yuv420p';
  const frames = seconds => Math.round(seconds * 30);
  function input(path) {
    if (!path || /["\x00-\x1f]/.test(path) || !/^(https?:\/\/|\/|[A-Za-z]:[\\/])/i.test(path)) throw Error('无效的媒体路径');
    return inputs.push(path) - 1;
  }
  function sound(index, start, duration) {
    const label = '[a' + audio.length + ']';
    filters.push('[' + index + ':a:0]atrim=duration=' + duration + ',asetpts=PTS-STARTPTS,aresample=48000,' +
      'aformat=channel_layouts=stereo,adelay=' + Math.round(start * 1000) + ':all=1' + label);
    audio.push(label);
  }
  let cursor = 0;
  for (const clip of clips) {
    const start = frames(clip.start), stop = frames(end(clip));
    if (start > cursor) {
      const gap = '[v' + video.length + ']';
      filters.push('color=c=0x07080a:s=' + width + 'x' + height + ':r=30,format=' + format + ',trim=end_frame=' + (start - cursor) + gap);
      video.push(gap);
    }
    const index = input(clip.path);
    const label = '[v' + video.length + ']';
    let chain = '[' + index + ':v:0]setpts=PTS-STARTPTS,scale=' + width + ':' + height +
      ':force_original_aspect_ratio=decrease,pad=' + width + ':' + height + ':(ow-iw)/2:(oh-ih)/2:0x07080a,setsar=1,' +
      'fps=30,tpad=stop_mode=clone:stop=-1,trim=end_frame=' + (stop - start);
    if (clip.overlay) {
      chain += '[base' + index + '];[base' + index + '][' + input(clip.overlay) + ':v:0]overlay=0:0:format=auto';
    }
    filters.push(chain + ',format=' + format + label);
    if (clip.audio) sound(index, clip.start, clip.duration);
    video.push(label);
    cursor = stop;
  }
  const duration = end(clips.at(-1));
  if (music) sound(input(music), 0, duration);
  filters.push(video.join('') + 'concat=n=' + video.length + ':v=1:a=0,setpts=N/(30*TB)[out]');
  if (audio.length) filters.push(audio.join('') + 'amix=inputs=' + audio.length +
    ':normalize=0,apad,atrim=duration=' + duration + '[mix]');
  const args = ['-nostdin', '-loglevel error', ...inputs.slice(1).map(path => '-i "' + path + '"'),
    '-filter_complex "' + filters.join(';') + '"', '-map [out]', '-c:v libx264 -preset veryfast -crf 18 -r 30',
    audio.length ? '-map [mix] -c:a aac -b:a 192k' : '-an', '-movflags +faststart'];
  return { inputPath: inputs[0], args: args.join(' '), outputExt: 'mp4' };
}

export async function renderFFmpeg(canvas, clips, music, frame, localPaths, status, signal) {
  const api = window.AgentSpaces;
  const root = await api.invokeService('exportDataDir');
  const files = [], paths = new Map(), hasAudio = new Map();
  async function stage(blob, ext) {
    signal.throwIfAborted();
    const name = 'video-output/tmp-' + uid() + '.' + ext;
    files.push(name);
    await api.saveDataFile(name, blob);
    return root + '/' + name;
  }
  async function mediaPath(asset) {
    const url = asset.url;
    if (localPaths.has(url)) return localPaths.get(url);
    if (/^https?:\/\//i.test(url)) return new URL(url).href;
    if (url.startsWith('/static/uploads/')) return new URL(url, new URL(api.dataFileUrl('video-output'), location.href)).href;
    if (!url.startsWith('data:')) throw Error('不支持的媒体地址');
    if (!paths.has(url)) paths.set(url, await stage(await (await fetch(url, { signal })).blob(), 'media'));
    return paths.get(url);
  }
  try {
    const prepared = [];
    for (const [i, clip] of clips.entries()) {
      signal.throwIfAborted();
      status('准备素材 ' + (i + 1) + ' / ' + clips.length);
      const { asset, subtitle, start, duration } = clip;
      const item = { start, duration };
      if (asset?.type === 'video') {
        item.path = await mediaPath(asset);
        if (!hasAudio.has(item.path)) {
          const probe = await api.executePluginTool(plugin, 'ffmpeg_probe', { inputPath: item.path }, { signal });
          if (!probe?.success || !probe.data?.video) throw Error(probe?.error || '无法读取片段 ' + (i + 1) + ' 的视频流');
          hasAudio.set(item.path, !!probe.data.audio);
        }
        item.audio = hasAudio.get(item.path);
        if (subtitle) item.overlay = await stage(await frame(null, subtitle, true), 'png');
      } else {
        item.path = await stage(await frame(asset, subtitle, false), 'png');
      }
      prepared.push(item);
    }
    const soundtrack = music && await mediaPath(music);
    const args = movieCommand(canvas.width, canvas.height, prepared, soundtrack);
    signal.throwIfAborted();
    status('正在合成 MP4');
    // 插件不能终止已启动的编码。取消后仍接收产物路径，以便清理文件。
    const result = await api.executePluginTool(plugin, 'ffmpeg_custom', args);
    const file = result?.data?.dir;
    if (!result?.success || !/^video-output\/[\w-]+\.mp4$/.test(file)) throw Error(result?.error || 'FFmpeg 未返回 MP4 文件');
    files.push(file);
    signal.throwIfAborted();
    status('正在读取成片');
    const response = await fetch(api.dataFileUrl(file), { signal });
    if (!response.ok) throw Error('读取成片失败');
    const blob = await response.blob();
    if (!blob.size || /^(text\/|application\/json)/i.test(blob.type)) throw Error('未获取到有效的成片');
    return blob;
  } finally {
    await Promise.allSettled(files.map(file => api.deleteDataFile(file)));
  }
}
