export const workflowId = '5130958f-a78e-4c36-8f03-1f2f733b87d7';
export const uid = () => crypto.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2);
export const round = n => Math.round(n * 1000) / 1000;
export const end = clip => clip ? round(clip.start + clip.duration) : 0;
export const number = i => String(i + 1).padStart(2, '0');
export function timecode(t) {
  const ms = Math.round(t * 100);
  return [Math.floor(ms / 6000), Math.floor(ms / 100) % 60, ms % 100]
    .map(n => String(n).padStart(2, '0')).join(':');
}

export function resolution(value) {
  const raw = typeof value === 'object' && value ? value.width + 'x' + value.height : value;
  const match = String(raw).match(/^\s*(\d+)\s*[xX×*]\s*(\d+)\s*$/);
  if (!match || match.slice(1).some(v => v < 1 || v > 8192)) throw Error('分辨率应为宽 × 高，例如 1920x1080');
  return Number(match[1]) + 'x' + Number(match[2]);
}

function mediaUrl(url) {
  if (typeof url !== 'string' || !/^(https?:\/\/|\/static\/uploads\/|data:(image|video|audio)\/|sample:[0-3]$)/i.test(url)) {
    throw Error('请为素材提供有效的 HTTP(S) 或媒体 data 地址');
  }
  return url;
}

function unique(items, label) {
  if (new Set(items.map(item => item.id)).size !== items.length) throw Error(label + ' ID 重复');
  return items;
}

export function normalize(raw) {
  const size = resolution(raw.resolution ?? raw.分辨率 ?? '1920x1080');
  const assets = unique((raw.assets ?? raw.materials ?? raw.素材列表 ?? []).map((item, i) => {
    const a = typeof item === 'string' ? { url: item } : item;
    const url = mediaUrl(a.url ?? a.src ?? a.地址);
    const id = String(a.id ?? i + 1);
    if (!id || /[\]\r\n]/.test(id)) throw Error('素材 ID 不能为空或含有 ] 和换行符');
    const video = /^(video|视频)/i.test(a.type ?? a.类型) || /\.(mp4|webm|mov|m4v)(\?|#|$)|^data:video/i.test(url);
    return { id, url, type: video ? 'video' : 'image', name: String(a.name ?? a.名称 ?? '素材 ' + number(i)),
      resolution: a.resolution || a.分辨率 ? resolution(a.resolution ?? a.分辨率) : '',
      duration: Number(a.duration ?? a.时长) || 0, generated: !!a.generated };
  }), '素材');
  const list = raw.clips ?? raw.segments ?? raw.片段列表;
  if (!Array.isArray(list)) throw Error('缺少片段列表 clips');
  let cursor = 0;
  const clips = unique(list.map((c, i) => {
    const start = round(Number(c.start ?? c.startTime ?? c.开始时间 ?? cursor));
    const duration = round(Number(c.duration ?? c.时长));
    if (!Number.isFinite(start + duration) || start < 0 || duration < 0.1) throw Error('片段 ' + number(i) + ' 时间无效，最短 0.1 秒');
    cursor = round(start + duration);
    function resolve(ref) {
      const key = String(ref?.id ?? ref);
      const a = assets.find(a => a.id === key) || assets.find(a => a.name === key);
      if (!a) throw Error('片段 ' + number(i) + ' 找不到素材 ' + key);
      return a.id;
    }
    const refs = [...new Set((c.assetIds ?? c.references ?? c.assets ?? c.materials ?? c.引用的素材列表 ?? []).map(resolve))];
    const prompt = String(c.prompt ?? c.videoPrompt ?? c.视频提示词 ?? '')
      .replace(/\{\{Mixed (\d+)\}\}/g, (_, n) => '@[' + resolve(refs[n - 1]) + ']')
      .replace(/@\[([^\]]+)\]/g, (_, id) => {
        // 保留编辑中尚未匹配到素材的手写标记，生成前再校验。
        if (!assets.some(a => a.id === id || a.name === id)) return _;
        const key = resolve(id);
        if (!refs.includes(key)) refs.push(key);
        return '@[' + key + ']';
      });
    const source = c.sourceId ?? c.画面素材;
    return { id: String(c.id || uid()), start, duration, resolution: resolution(c.resolution ?? c.分辨率 ?? size),
      prompt, subtitle: String(c.subtitle ?? c.字幕 ?? ''), assetIds: refs,
      sourceId: source == null ? refs[0] || '' : source === '' ? '' : resolve(source) };
  }).sort((a, b) => a.start - b.start), '片段');
  clips.forEach((c, i) => {
    if (c.start < end(clips[i - 1])) throw Error('片段 ' + number(i) + ' 与前一片段重叠');
  });
  return { title: String(raw.title ?? raw.项目标题 ?? '未命名项目'), notes: String(raw.notes ?? raw.comment ?? raw.注释 ?? ''),
    resolution: size, assets, clips, music: raw.music ? { name: String(raw.music.name || '背景音乐'), url: mediaUrl(raw.music.url) } : null };
}

// 在指定位置整体平移后续片段，保留导入时的空档。
function shift(clips, from, delta) {
  return clips.map((c, i) => i < from ? c : { ...c, start: round(c.start + delta) });
}

export function resize(clips, index, value) {
  const duration = Math.max(0.1, round(value));
  const next = shift(clips, index + 1, duration - clips[index].duration);
  next[index] = { ...clips[index], duration };
  return next;
}

export function boundary(clips, index, selected, delta) {
  const left = clips[index], right = clips[index + 1];
  if (left.id === selected || !right) return resize(clips, index, left.duration + delta);
  if (right.id === selected) return resize(clips, index + 1, right.duration - delta);
  const change = Math.max(0.1 - left.duration, Math.min(delta, right.duration - 0.1));
  return clips.map((c, i) => {
    if (i === index) return { ...c, duration: round(c.duration + change) };
    if (i === index + 1) return { ...c, start: round(c.start + change), duration: round(c.duration - change) };
    return c;
  });
}

export function insert(project, index) {
  const clips = shift(project.clips, index, 5);
  clips.splice(index, 0, { id: uid(), start: project.clips[index]?.start ?? end(clips.at(-1)),
    duration: 5, resolution: project.resolution, subtitle: '', prompt: '', assetIds: [], sourceId: '' });
  return clips;
}
export function remove(clips, index) {
  const next = shift(clips, index + 1, -clips[index].duration);
  next.splice(index, 1);
  return next;
}

// LibTV 用 --left 依次传图片、视频，Mixed 的序号从 1 开始。
export function references(clip, assets) {
  return clip.assetIds.map(id => assets.find(a => a.id === id))
    .sort((a, b) => Number(a.type === 'video') - Number(b.type === 'video'));
}

export function generation(clip, assets) {
  const refs = references(clip, assets);
  const prompt = clip.prompt.replace(/@\[([^\]]+)\]/g, (_, id) => {
    const index = refs.findIndex(a => a.id === id);
    if (index < 0) throw Error('提示词中有无效引用');
    return '{{Mixed ' + (index + 1) + '}}';
  });
  const [w, h] = clip.resolution.split('x').map(Number);
  const aspect = ['16:9', '9:16', '1:1', '4:3', '3:4'].find(s => {
    const [x, y] = s.split(':');
    return Math.abs(w / h - x / y) < 0.01;
  });
  if (!aspect) throw Error('生成支持 16:9、9:16、1:1、4:3 和 3:4，请调整片段分辨率');
  return { refs, input: { prompt, aspect, model: 'star-video2.5', plugin: 'libtv', enableSound: 'off',
    mode: refs.length ? 'mixed2video' : 'text2video', duration: clip.duration <= 5 ? '5' : '10',
    quality: String([480, 720, 1080].find(n => n >= Math.min(w, h)) || 1080) } };
}

export function resultUrl(response) {
  const run = response?.data ?? response?.result ?? response;
  const steps = run?.steps || [];
  const last = steps.find(s => s.nodeId === 'node_1782272191524_rvv1lk' && s.status !== 'skipped');
  const result = last?.output?.result ?? steps.find(s => s.nodeId === 'node_1794936170449_a961b1')?.output?.urls;
  let video = result?.video ?? result;
  if (typeof video === 'string' && video.trim().startsWith('[')) {
    try { video = JSON.parse(video); } catch { video = null; }
  }
  const url = Array.isArray(video) ? video[0] : video;
  if (typeof url === 'string' && url) return mediaUrl(url);
  const error = response?.error || run?.error || steps.find(s => s.error)?.error || steps.find(s => s.output?.error)?.output.error;
  throw Error(error?.message || error || (run?.timedOut ? '工作流等待超时' : '工作流未返回视频，请检查 LibTV 配置或执行记录'));
}
