import { openMedia } from './media.js';
import { isLocalVideo } from './model.js';

// 一页最多一分钟，避免把长视频拼成超出浏览器解码尺寸的单行图片。
const fps = 2, height = 96, columns = 12, pageSize = 120;
const plugin = 'workflow.ffmpeg';

function layout(duration, w, h) {
  if (![duration, w, h].every(n => Number.isFinite(n) && n > 0)) throw Error('视频元数据不可用');
  return { frames: Math.ceil(duration * fps), width: Math.max(48, Math.min(192, 2 * Math.round(height * w / h / 2))) };
}

function pageLayout({ frames, width }, start) {
  const count = Math.min(pageSize, frames - start);
  const cols = Math.min(columns, count), rows = Math.ceil(count / cols);
  return { count, cols, rows, w: cols * width, h: rows * height };
}

// 路径只包含项目 ID 和素材指纹，不保存临时鉴权地址，也不依赖缩放或片段时长。
function fingerprint(value) {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < value.length; i++) {
    a = Math.imul(a ^ value.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ value.charCodeAt(i);
  }
  return (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
}

export function boardDirectory(boardId) {
  const folder = /^[\w-]{1,80}$/.test(boardId) ? boardId : fingerprint(boardId);
  return 'storyboards/' + folder;
}

export function previewDirectory(boardId) {
  return boardDirectory(boardId) + '/previews';
}

function cachePath(boardId, url) {
  return previewDirectory(boardId) + '/v1-' + fingerprint(url);
}

async function ffmpegPage(api, inputPath, info, start) {
  const { count, cols, rows } = pageLayout(info, start);
  const filter = 'trim=start=' + start / fps + ':duration=' + count / fps
    + ',setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=0.5,fps=2:start_time=0:round=up'
    + ',scale=' + info.width + ':' + height + ':force_original_aspect_ratio=increase,crop=' + info.width + ':' + height
    + ',setsar=1,tile=' + cols + 'x' + rows + ':nb_frames=' + count;
  const result = await api.executePluginTool(plugin, 'ffmpeg_custom', {
    inputPath, args: '-an -vf ' + filter + ' -frames:v 1 -q:v 4 -threads 1', outputExt: 'jpg',
  });
  const file = result?.data?.dir;
  if (!result?.success || !/^video-output\/[\w-]+\.jpg$/.test(file)) throw Error('FFmpeg 抽帧失败');
  try {
    const response = await fetch(api.dataFileUrl(file));
    if (!response.ok) throw Error('无法读取抽帧结果');
    return await response.blob();
  } finally {
    await api.deleteDataFile(file).catch(() => {});
  }
}

function seek(video, time) {
  if (time === 0 && video.currentTime === 0) return;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(Error('视频定位超时')), 15000);
    function done(error) {
      clearTimeout(timer);
      video.onseeked = video.onerror = null;
      if (error) reject(error);
      else resolve();
    }
    video.onseeked = () => done();
    video.onerror = () => done(Error('视频定位失败'));
    video.currentTime = time;
  });
}

async function browserPage(video, info, start) {
  const { count, cols, w, h } = pageLayout(info, start);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const scale = Math.max(info.width / video.videoWidth, height / video.videoHeight);
  const sw = info.width / scale, sh = height / scale;
  for (let i = 0; i < count; i++) {
    await seek(video, (start + i) / fps);
    ctx.drawImage(video, (video.videoWidth - sw) / 2, (video.videoHeight - sh) / 2, sw, sh,
      (i % cols) * info.width, Math.floor(i / cols) * height, info.width, height);
  }
  return new Promise((resolve, reject) => canvas.toBlob(blob =>
    blob ? resolve(blob) : reject(Error('缩略图编码失败')), 'image/jpeg', .85));
}

async function generate(api, asset, save) {
  const inputPath = asset.url;
  if (api.executePluginTool && api.deleteDataFile &&
    (isLocalVideo(inputPath) || /^(https?:\/\/|\/static\/uploads\/)/i.test(inputPath))) {
    try {
      if ((await api.getPluginInfo(plugin))?.enabled) {
        const probe = await api.executePluginTool(plugin, 'ffmpeg_probe', { inputPath });
        const video = probe?.data?.video;
        const raw = probe?.data?.raw?.streams?.find(s => s.codec_type === 'video');
        const rotation = raw?.side_data_list?.find(s => s.rotation != null)?.rotation ?? raw?.tags?.rotate;
        const rotate = Math.abs(Number(rotation)) % 180 === 90;
        const info = layout(video?.duration || probe?.data?.duration,
          rotate ? video?.height : video?.width, rotate ? video?.width : video?.height);
        return await save(info, start => ffmpegPage(api, inputPath, info, start));
      }
    } catch {
      // 插件未安装、解码失败或无法访问该素材时，走与主画面相同的浏览器读取路径。
    }
  }
  const video = await openMedia(asset);
  try {
    const info = layout(video.duration, video.videoWidth, video.videoHeight);
    return await save(info, start => browserPage(video, info, start));
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

export function filmstripStore(api) {
  const pending = new Map();
  let queue = Promise.resolve(), ready;
  async function read(path, asset) {
    const db = api.db('storyboards');
    ready ??= db.exec('CREATE TABLE IF NOT EXISTS filmstrips (path TEXT PRIMARY KEY, frames INTEGER, width INTEGER)');
    await ready;
    const cached = await db.get('SELECT frames, width FROM filmstrips WHERE path = ?', [path]);
    const decoded = new Map();
    async function pages(info, build) {
      const images = [];
      for (let start = 0; start < info.frames; start += pageSize) {
        const file = path + '-' + start / pageSize + '.jpg';
        const { w, h } = pageLayout(info, start);
        let image = decoded.get(start);
        if (image?.naturalWidth !== w || image?.naturalHeight !== h) {
          image = new Image();
          if (build) await api.saveDataFile(file, await build(start));
          image.src = api.dataFileUrl(file);
          try {
            await image.decode();
            if (image.naturalWidth !== w || image.naturalHeight !== h) throw Error('缩略图尺寸不匹配');
          } catch (error) {
            if (build) throw error;
            continue;
          }
          decoded.set(start, image);
        }
        images.push(image);
      }
      return images.length === Math.ceil(info.frames / pageSize) ? { ...info, images } : null;
    }
    if (cached) {
      const existing = await pages(cached);
      if (existing) return existing;
    }
    const result = await generate(api, asset, pages);
    await db.run('INSERT OR REPLACE INTO filmstrips (path, frames, width) VALUES (?, ?, ?)', [path, result.frames, result.width]);
    return result;
  }
  return (boardId, asset, active = () => true) => {
    const path = cachePath(boardId, asset.url);
    if (!pending.has(path)) {
      // 同源片段合并请求，不同视频串行抽帧。跨窗口拿到锁后先重新检查磁盘缓存。
      // 快速滚过的片段可能还在排队，所有引用都离开视口后跳过。
      const subscribers = [];
      const needed = () => subscribers.some(live => live());
      const load = () => needed() ? read(path, asset) : null;
      const run = () => needed() && (globalThis.navigator?.locks?.request('video_storyboard:' + path, load) ?? load());
      const task = queue.then(run).finally(() => pending.delete(path));
      queue = task.catch(() => {});
      pending.set(path, { task, subscribers });
    }
    const { task, subscribers } = pending.get(path);
    subscribers.push(active);
    return task;
  };
}

// 缩放只改变取样密度。放大超过每半秒一格时复用该时间点的帧，超出素材尾部停在末帧。
export function drawFilmstrip(canvas, strip, duration) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
  canvas.width = Math.min(8192, Math.round(w * ratio));
  canvas.height = Math.min(256, Math.round(h * ratio));
  const ctx = canvas.getContext('2d');
  const slots = Math.min(canvas.width, Math.max(1, Math.round(w * height / (h * strip.width))));
  const scale = Math.max(w / slots / strip.width, h / height);
  const sw = w / slots / scale, sh = h / scale;
  for (let i = 0; i < slots; i++) {
    const frame = Math.min(strip.frames - 1, Math.floor(i * duration * fps / slots));
    const page = Math.floor(frame / pageSize), index = frame % pageSize;
    const x = Math.round(i * canvas.width / slots);
    ctx.drawImage(strip.images[page], (index % columns) * strip.width + (strip.width - sw) / 2,
      Math.floor(index / columns) * height + (height - sh) / 2, sw, sh,
      x, 0, Math.round((i + 1) * canvas.width / slots) - x, canvas.height);
  }
}
