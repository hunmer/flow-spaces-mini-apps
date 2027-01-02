import { storyReferences, exportSize, clipIndexAt, end, round, generation, isLocalVideo, isProjectAsset, resolution, uid } from './model.js';
import { enqueueExport, exportQueue } from './ffmpeg.js';
import { imageInput, imagePromptText } from './images.js';
import { source } from './sample.js';

export function download(blob, name) {
  const a = document.createElement('a');
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function filenameBase(name, suffix) {
  const base = name.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(suffix, '').replace(/[. ]+$/, '');
  return (Array.from(base).slice(0, 80).join('') || '分镜素材');
}

export function mediaFilename(asset, mime, name = asset.name) {
  const type = mime.split(';')[0].toLowerCase();
  const suffix = /\.(png|jpe?g|webp|avif|gif|bmp|svg|mp4|m4v|mov|webm|mkv|mp3|wav|m4a|aac|ogg|opus|flac|weba)(?:[?#]|$)/i;
  const ext = { 'image/jpeg': 'jpg', 'image/svg+xml': 'svg', 'video/quicktime': 'mov', 'video/x-matroska': 'mkv',
    'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/x-wav': 'wav', 'audio/webm': 'weba' }[type]
    || type.match(/^(?:video|image|audio)\/([a-z0-9]+)$/)?.[1]
    || asset.url.match(suffix)?.[1] || asset.name.match(suffix)?.[1]
    || (asset.type === 'video' ? 'mp4' : asset.type === 'audio' ? 'mp3' : 'png');
  return filenameBase(name, suffix) + '.' + ext;
}

export function exportFilename({ title, width, height, createdAt, file }, ext = /\.webm$/i.test(file) ? 'webm' : 'mp4') {
  const base = filenameBase(title || '未命名项目', /\.(mp4|webm)$/i);
  let a = width, b = height;
  while (b) [a, b] = [b, a % b];
  const date = new Date(createdAt);
  const pad = n => String(n).padStart(2, '0');
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(pad).join('');
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join('');
  return `${base}_${width}x${height}_${width / a}-${height / a}_v${day}-${time}.${ext}`;
}

async function fetchAsset(asset) {
  const url = source(asset.url);
  if (!url) throw Error('请在支持本地文件的宿主中打开项目');
  let response;
  try {
    response = await fetch(url);
  } catch (e) {
    const proxy = window.AgentSpaces?.proxyImageUrl?.(url);
    if (!proxy || proxy === url) throw e;
    response = await fetch(proxy);
  }
  if (!response.ok) throw Error('HTTP ' + response.status);
  const blob = await response.blob();
  if (!blob.size || /^(text\/|application\/json)/i.test(blob.type)) throw Error('未获取到有效的媒体文件');
  return blob;
}

export async function downloadAsset(asset, name) {
  const blob = await fetchAsset(asset);
  download(blob, mediaFilename(asset, blob.type, name));
}

export function archiveAssets(project, referencedOnly) {
  if (!referencedOnly) return project.assets;
  const used = new Set(project.clips.flatMap(c => [c.sourceId, ...c.videoPrompt.assetIds, ...storyReferences(c)]));
  for (const clip of project.clips) for (const row of clip.shotImages || []) {
    for (const id of [...row.form.assetIds, ...row.outputIds]) used.add(id);
  }
  if (project.music) used.add(project.music.id);
  return project.assets.filter(a => used.has(a.id));
}

export async function downloadAssets(assets, progress, projectTitle = '', project) {
  const files = [], names = new Set();
  try {
    for (const asset of assets) {
      progress('下载中 ' + (files.length + 1) + '/' + assets.length);
      const blob = await fetchAsset(asset).catch(e => { throw Error(asset.name + ' · ' + e.message); });
      const base = mediaFilename(asset, blob.type);
      let filename = base, n = 2;
      while (names.has(filename.toLowerCase())) filename = base.replace(/\.[^.]+$/, '-' + n++ + '$&');
      names.add(filename.toLowerCase());
      files.push({ url: URL.createObjectURL(blob), filename: project ? 'assets/' + filename : filename });
    }
    if (project) {
      const entries = assets.map((a, i) => ({ ...a, archivePath: files[i].filename }));
      const snapshot = { ...project, assets: entries, music: entries.find(a => a.id === project.music?.id) || null };
      const json = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      files.push({ url: URL.createObjectURL(json), filename: 'project.json' });
    }
    progress('打包中…');
    await window.AgentSpaces.downloadZip(files, filenameBase(projectTitle, /\.zip$/i) + '.zip');
  } finally {
    files.forEach(f => URL.revokeObjectURL(f.url));
  }
}

function load(url, type) {
  return new Promise((resolve, reject) => {
    const media = type === 'image' ? new Image() : document.createElement(type);
    media.crossOrigin = 'anonymous';
    if (type === 'video') media.preload = 'auto';
    const timeout = setTimeout(() => reject(Error('加载媒体超时')), 45000);
    media[type === 'image' ? 'onload' : 'onloadeddata'] = () => {
      clearTimeout(timeout);
      resolve(media);
    };
    media.onerror = () => {
      clearTimeout(timeout);
      reject(Error('无法解码媒体或没有跨域权限'));
    };
    media.src = url;
  });
}

export async function openMedia(asset) {
  const url = source(asset.url);
  if (!url) throw Error('请在支持本地文件的宿主中打开项目');
  try {
    return await load(url, asset.type);
  } catch (err) {
    const proxy = /^https?:/.test(url) && window.AgentSpaces?.proxyImageUrl?.(url);
    if (proxy && proxy !== url) return load(proxy, asset.type);
    if (isLocalVideo(asset.url) || isProjectAsset(asset.url)) throw Error('无法读取本地素材，请检查文件路径 · ' + asset.url);
    throw Error(asset.name + ' · ' + err.message);
  }
}

export async function videoFileInfo(file) {
  const url = URL.createObjectURL(file);
  try {
    const video = await load(url, 'video');
    if (!video.videoWidth || !video.videoHeight) throw Error('未检测到视频画面');
    const info = metadata(video);
    resolution(info.resolution);
    return info;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function metadata(media) {
  const width = media.videoWidth || media.naturalWidth;
  return { duration: Number.isFinite(media.duration) ? +media.duration.toFixed(2) : 0,
    resolution: width ? width + 'x' + (media.videoHeight || media.naturalHeight) : '' };
}

const uploadPaths = new Map();
export async function upload(file) {
  const saved = await window.AgentSpaces.uploadFile(file);
  const url = saved.httpPath || saved.url;
  if (saved.path) uploadPaths.set(url, saved.path);
  return { id: uid(), name: file.name, url,
    type: file.type.startsWith('audio') ? 'audio' : file.type.startsWith('video') ? 'video' : 'image' };
}

// 只在读取时使用宿主鉴权地址。入库沿用手动上传后的素材和工作流路径。
export async function importLocalAssets(paths) {
  const host = window.AgentSpaces;
  if (!host?.localFileUrl || !host.uploadFile) throw Error('当前宿主不支持本地素材导入');
  const names = paths.map((path, i) => {
    if (typeof path !== 'string' || !/^(?:\/(?!\/)|[a-z]:[\\/])/i.test(path) || /[\0\r\n]|(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path)) {
      throw Error('第 ' + (i + 1) + ' 项需要本地文件绝对路径');
    }
    const name = path.split(/[\\/]/).pop();
    if (!/\.(png|jpe?g|gif|webp|bmp|ico|mp4|webm|mov|m4v|mp3|wav|flac|aac|m4a|ogg|opus)$/i.test(name)) {
      throw Error('不支持的素材格式 · ' + name);
    }
    return name;
  });
  const files = await Promise.all(paths.map(async (path, i) => {
    const response = await fetch(host.localFileUrl(path));
    if (!response.ok) throw Error('读取失败 · ' + names[i] + ' (HTTP ' + response.status + ')');
    const blob = await response.blob();
    if (!blob.size || !/^(image|video|audio)\//.test(blob.type)) throw Error('无效的媒体文件 · ' + names[i]);
    return new File([blob], names[i], { type: blob.type });
  }));
  return Promise.all(files.map(upload));
}

// 本地视频被显式选作参考时，先通过宿主上传，避免将本地读取地址发给模型。
async function workflowSource(asset) {
  if (isProjectAsset(asset.url)) return asset.url;
  const url = source(asset.url);
  if (uploadPaths.has(url)) return uploadPaths.get(url);
  if (!url) throw Error('请在支持本地文件的宿主中打开项目');
  if (!isLocalVideo(asset.url) && /^https?:/.test(url) && !new URL(url).pathname.startsWith('/static/uploads/')) return url;
  let blob;
  if (asset.url.startsWith('sample:')) {
    const canvas = document.createElement('canvas');
    canvas.width = 1920;
    canvas.height = 1080;
    canvas.getContext('2d').drawImage(await openMedia(asset), 0, 0);
    blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95));
  } else {
    const response = await fetch(url);
    if (!response.ok) throw Error('读取参考素材失败');
    blob = await response.blob();
  }
  const ext = asset.type === 'audio' ? mediaFilename(asset, blob.type).split('.').pop() : blob.type.split('/')[1]?.split(';')[0] || 'bin';
  const saved = await window.AgentSpaces.uploadFile(new File([blob], uid() + '.' + ext, { type: blob.type }));
  if (saved.path) uploadPaths.set(url, saved.path);
  return saved.path || saved.httpPath;
}

export async function prepareImage(form, assets) {
  const input = imageInput({ ...form, prompt: imagePromptText(form, assets) });
  if (form.mode === 'image_to_image') {
    const refs = form.assetIds.map(id => assets.find(a => a.id === id && a.type === 'image'));
    if (!refs.length || refs.length > 4 || refs.includes(undefined)) throw Error('请选择 1 至 4 张参考图片');
    const paths = await Promise.all(refs.map(workflowSource));
    input.images = await window.AgentSpaces.uploadFilesToPublic(paths);
    input.imageSource = 'public';
  }
  return input;
}

export async function prepareVideo(clip, assets) {
  const { input, refs } = generation(clip, assets);
  const urls = await Promise.all(refs.map(workflowSource));
  const paths = type => urls.filter((_, i) => refs[i].type === type);
  const audios = paths('audio');
  return { ...input, images: paths('image'), videos: paths('video'), ...(audios.length && { audios }) };
}

// 每块画布只保留最近一次的换行结果，视频连续帧和录制复用同一排版。
const captions = new WeakMap();
function captionLines(canvas, ctx, subtitle) {
  const { width, height } = canvas;
  const cached = captions.get(canvas);
  if (cached?.subtitle === subtitle && cached.width === width && cached.height === height) return cached.lines;
  const lines = [''];
  for (const ch of subtitle) {
    if (ch === '\n' || ctx.measureText(lines.at(-1) + ch).width > width * .87) lines.push('');
    if (ch !== '\n') lines[lines.length - 1] += ch;
  }
  lines.reverse();
  captions.set(canvas, { width, height, subtitle, lines });
  return lines;
}

function draw(canvas, media, subtitle, frameFit, transparent = false) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  if (transparent) ctx.clearRect(0, 0, w, h);
  else {
    ctx.fillStyle = '#07080a';
    ctx.fillRect(0, 0, w, h);
  }
  if (media) {
    const mw = media.videoWidth || media.naturalWidth, mh = media.videoHeight || media.naturalHeight;
    const scale = (frameFit === 'cover' ? Math.max : Math.min)(w / mw, h / mh);
    ctx.drawImage(media, (w - mw * scale) / 2, (h - mh * scale) / 2, mw * scale, mh * scale);
  }
  if (!subtitle) return;
  const size = Math.min(h * .043, w * .052);
  ctx.font = '600 ' + size + 'px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'white';
  ctx.strokeStyle = '#0009';
  ctx.lineWidth = size * .1;
  ctx.lineJoin = 'round';
  captionLines(canvas, ctx, subtitle).forEach((line, i) => {
    const y = h * .91 - i * size * 1.35;
    ctx.strokeText(line, w / 2, y);
    ctx.fillText(line, w / 2, y);
  });
}

export { previewSize } from './model.js';

// 四角缩放固定对角，将指针位移投影到视频对角线，标题栏高度不参与缩放。
export function dragReferenceVideo(box, bounds, corner, ratio, dx, dy) {
  let { width, height } = box;
  let left = box.left - bounds.left, top = box.top - bounds.top;
  if (corner) {
    const west = corner.endsWith('w'), north = corner.startsWith('n');
    const header = height - width / ratio;
    const anchorX = west ? left + width : left;
    const anchorY = north ? top + height : top;
    const maxWidth = west ? anchorX : bounds.width - anchorX;
    const maxHeight = north ? anchorY : bounds.height - anchorY;
    const delta = ((west ? -dx : dx) + (north ? -dy : dy) / ratio) / (1 + 1 / ratio ** 2);
    width = Math.min(maxWidth, (maxHeight - header) * ratio, Math.max(168, width + delta));
    height = header + width / ratio;
    if (west) left = anchorX - width;
    if (north) top = anchorY - height;
  } else {
    left += dx;
    top += dy;
  }
  const percent = (value, room) => Math.min(100, Math.max(0, value * 100 / Math.max(1, room)));
  const position = { x: percent(left, bounds.width - width), y: percent(top, bounds.height - height) };
  return corner ? { ...position, width } : position;
}

const referenceWindowKey = 'video_storyboard.referenceWindow';

export function loadReferenceWindow() {
  try {
    const { x, y, width } = JSON.parse(localStorage.getItem(referenceWindowKey) || '{}');
    if ([x, y].every(n => Number.isFinite(n) && n >= 0 && n <= 100) &&
        (width === undefined || (Number.isFinite(width) && width > 0))) {
      return { x, y, width };
    }
  } catch { /* 无法读取时沿用浮窗默认布局。 */ }
  return {};
}

export function saveReferenceWindow(position) {
  try {
    localStorage.setItem(referenceWindowKey, JSON.stringify(position));
  } catch { /* 存储受限时仍可移动和缩放。 */ }
}

const referenceVolumeKey = 'video_storyboard.referenceVolume';

export function loadReferenceVolume() {
  try {
    const saved = JSON.parse(localStorage.getItem(referenceVolumeKey));
    if (Number.isInteger(saved?.level) && saved.level > 0 && saved.level <= 100 && typeof saved.muted === 'boolean') {
      return { volume: saved.muted ? 0 : saved.level, lastVolume: saved.level };
    }
  } catch { /* 存储不可用或旧值损坏时保持默认静音。 */ }
  return { volume: 0, lastVolume: 100 };
}

export function saveReferenceVolume(volume, lastVolume) {
  try {
    localStorage.setItem(referenceVolumeKey, JSON.stringify({ level: volume || lastVolume, muted: !volume }));
  } catch { /* 存储受限时仍可调节本次播放的音量。 */ }
}

// 参考片按项目绝对时间对齐，连续播放时只校正明显漂移，避免每帧触发解码跳转。
export function syncReferenceVideo(video, time, playing) {
  const run = playing && time < video.duration;
  const target = Math.min(time, video.duration);
  const tolerance = run && !video.paused ? .1 : .001;
  if (!run && !video.paused) video.pause();
  if (Math.abs(target - video.currentTime) > tolerance) video.currentTime = target;
  if (run && video.paused) return video.play();
}

// 预览和导出共享绘制、补帧及字幕换行规则。
export async function preview(canvas, asset, offset, subtitle, playing, cache, nextAsset, muted = false, frameFit) {
  if (!asset) {
    cache.ticket++;
    cache.media?.pause?.();
    cache.url = cache.media = cache.ready = null;
    return draw(canvas, null, subtitle);
  }
  if (cache.url !== asset.url) {
    cache.media?.pause?.();
    if (!playing) draw(canvas, null, '');
    cache.url = asset.url;
    cache.ready = cache.next?.url === asset.url ? cache.next.ready : openMedia(asset);
    cache.next = null;
  }
  if (nextAsset && nextAsset.url !== cache.url && cache.next?.url !== nextAsset.url) {
    const ready = openMedia(nextAsset);
    cache.next = { url: nextAsset.url, ready };
    // 预加载失败不打断当前片段，切换时重新加载。
    ready.catch(() => {
      if (cache.next?.ready === ready) cache.next = null;
    });
  }
  const ticket = ++cache.ticket;
  let media;
  try {
    media = await cache.ready;
  } catch (error) {
    if (ticket !== cache.ticket) return;
    cache.url = null;
    throw error;
  }
  if (ticket !== cache.ticket || cache.url !== asset.url) return;
  cache.media = media;
  if (asset.type === 'video') {
    if (media.muted !== muted) media.muted = muted;
    const target = Math.min(offset, Math.max(0, media.duration - .03));
    if (Math.abs(target - media.currentTime) > (playing ? .2 : .015)) media.currentTime = target;
    if (playing && offset < media.duration && media.paused) {
      try { await media.play(); }
      catch (error) { if (ticket === cache.ticket) throw error; }
      if (ticket !== cache.ticket) return;
    }
    if (!playing || offset >= media.duration) media.pause();
    if (media.seeking) {
      media.onseeked = () => {
        if (ticket === cache.ticket) draw(canvas, media, subtitle, frameFit);
      };
      return;
    }
  }
  draw(canvas, media, subtitle, frameFit);
}

export function exportClips(project, range, subtitles) {
  const { start = 0, stop = end(project.clips.at(-1)) } = range || {};
  const clips = [];
  const byId = new Map(project.assets.map(a => [a.id, a]));
  for (const [i, clip] of project.clips.entries()) {
    const from = Math.max(start, clip.start);
    const to = Math.min(stop, end(clip));
    if (to <= from) continue;
    const asset = project.tracks.video && byId.get(clip.sourceId);
    if (project.tracks.video && !asset) throw Error('请先为片段 ' + (i + 1) + ' 指定画面或生成视频');
    clips.push({ start: round(from - start), duration: round(to - from), offset: round(from - clip.start),
      asset, subtitle: subtitles ? clip.subtitle : '' });
  }
  // 选区可能完全落在空档，或以空档结束。
  const tail = end(clips.at(-1));
  const remaining = round(stop - start - tail);
  if (remaining > 0) clips.push({ start: tail, duration: remaining });
  return clips;
}

// 仅上传选区输出。原片只用来构造本地裁剪任务，不经过 workflowSource。
export async function prepareEditVideo(boardId, request, original, offset) {
  const { input } = generation(request, [original]);
  const segments = [{ start: 0, offset, duration: request.duration, asset: original }];
  const file = await mergeClipVideo({ boardId, resolution: request.resolution, title: '视频编辑选区', tracks: { video: true } },
    segments, !window.AgentSpaces.shared, () => {}, new AbortController().signal);
  if (!file.size) throw Error('未输出选区视频');
  const saved = await window.AgentSpaces.uploadFile(file);
  const path = saved.path || saved.httpPath;
  if (!path) throw Error('选区视频上传失败');
  return { ...input, images: [], videos: [path] };
}

export async function mergeClipVideo(project, segments, ffmpeg, progress, signal) {
  const jobId = uid();
  const result = await exportMovie({ ...project, exportAspect: undefined, frameFit: undefined }, { segments, jobId, ffmpeg }, progress, signal, () => {});
  let movie = result;
  if (ffmpeg) {
    let job = result.find(j => j.id === jobId);
    while (job && ['running', 'queued'].includes(job.status)) {
      if (signal.aborted) {
        await exportQueue('cancel', { id: jobId });
        signal.throwIfAborted();
      }
      progress(job.progress);
      await new Promise(resolve => setTimeout(resolve, 500));
      job = (await exportQueue()).find(j => j.id === jobId);
    }
    if (job?.status !== 'completed') throw Error(job?.error || '未完成视频合并');
    const response = await fetch(window.AgentSpaces.dataFileUrl(job.file), { signal });
    if (!response.ok) throw Error('读取合并视频失败');
    movie = await response.blob();
  }
  signal.throwIfAborted();
  const ext = movie.type.includes('webm') ? 'webm' : 'mp4';
  return new File([movie], project.title + '.' + ext, { type: 'video/' + ext });
}

export async function exportMovie(project, { subtitles, music, ffmpeg, range, jobId, segments }, progress, signal, status) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = exportSize(project);
  const clips = segments || exportClips(project, range, subtitles);
  const total = end(clips.at(-1));
  if (total < 1 / 60) throw Error('请至少选择一帧');
  const soundtrack = music && project.music;
  if (ffmpeg) {
    async function frame(asset, subtitle, transparent) {
      draw(canvas, asset ? await openMedia(asset) : null, subtitle, project.frameFit, transparent);
      return new Promise((resolve, reject) => canvas.toBlob(blob =>
        blob ? resolve(blob) : reject(Error('无法生成画面')), 'image/png'));
    }
    return enqueueExport(project, clips, soundtrack, frame, status, signal, range?.start, jobId);
  }
  const createdAt = Date.now();
  if (!window.MediaRecorder) throw Error('当前浏览器不支持录制，请用 Chrome 打开');
  const sound = (soundtrack || project.tracks.video && clips.some(c => c.asset?.type === 'video')) ? new AudioContext() : null;
  const tracks = [];
  const players = [];
  try {
    await sound?.resume();
    const mixer = sound?.createMediaStreamDestination();
    async function prepare(asset, offset) {
      const media = await openMedia(asset);
      if (media.play) {
        players.push(media);
        if (offset >= media.duration && asset.type === 'audio') return null;
        if (offset > 0) {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('定位导出起点超时')), 45000);
            media.onseeked = () => { clearTimeout(timer); resolve(); };
            media.onerror = () => reject(Error('无法定位导出起点'));
            media.currentTime = Math.min(offset, Math.max(0, media.duration - .001));
          });
        }
        sound.createMediaElementSource(media).connect(mixer);
      }
      return media;
    }
    for (const c of clips) {
      signal.throwIfAborted();
      if (c.asset) c.media = await prepare(c.asset, c.offset);
    }
    const bg = soundtrack && await prepare({ ...soundtrack, type: 'audio' }, range?.start);
    signal.throwIfAborted();
    tracks.push(...canvas.captureStream(30).getVideoTracks(), ...(mixer?.stream.getAudioTracks() || []));
    const mimeType = ['video/mp4;codecs=avc1.42001f,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm']
      .find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw Error('浏览器不支持 MP4 或 WebM 编码');
    const recorder = new MediaRecorder(new MediaStream(tracks), { mimeType, videoBitsPerSecond: 8000000 });
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    await new Promise((resolve, reject) => {
      let active, frame, percent;
      const stop = error => {
        cancelAnimationFrame(frame);
        if (error) reject(error);
        if (recorder.state !== 'inactive') recorder.stop();
      };
      signal.addEventListener('abort', () => stop(signal.reason), { once: true });
      recorder.onerror = e => stop(e.error);
      recorder.onstop = resolve;
      recorder.start(1000);
      if (bg) bg.play().catch(stop);
      const start = performance.now();
      function tick() {
        try {
          const t = (performance.now() - start) / 1000;
          if (t >= total) return stop();
          const clip = clips[clipIndexAt(clips, t)];
          if (clip !== active) {
            active?.media?.pause?.();
            clip?.media?.play?.().catch(stop);
            active = clip;
          }
          draw(canvas, clip?.media, clip?.subtitle, project.frameFit);
          const next = Math.floor(t / total * 100);
          if (next !== percent) {
            percent = next;
            progress(percent);
          }
          frame = requestAnimationFrame(tick);
        } catch (error) { stop(error); }
      }
      tick();
    });
    if (!chunks.length) throw Error('没有录制到视频');
    const movie = new Blob(chunks, { type: mimeType });
    if (jobId) return movie;
    download(movie, exportFilename({ title: project.title, width: canvas.width, height: canvas.height,
      createdAt }, mimeType.includes('mp4') ? 'mp4' : 'webm'));
  } finally {
    players.forEach(m => m.pause());
    tracks.forEach(t => t.stop());
    await sound?.close();
  }
}
