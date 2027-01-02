import { withoutShotObjects } from './shotObjects.js';
import { applyStoryJob } from './story.js';

export const uid = () => crypto.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2);
export const round = n => Math.round(n * 1000) / 1000;
export const end = clip => clip ? round(clip.start + clip.duration) : 0;

// 片段按时间排列且互不重叠。落在空档时返回下一段的位置，越过末尾时返回长度。
export function firstUnfinished(clips, time) {
  let lo = 0, hi = clips.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (end(clips[mid]) <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function clipIndexAt(clips, time) {
  const i = firstUnfinished(clips, time);
  return clips[i]?.start <= time ? i : -1;
}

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

export function isLocalVideo(url) {
  return typeof url === 'string' && /^(?:\/(?!\/|static\/uploads\/)|[a-z]:[\\/])/i.test(url)
    && /\.(mp4|webm|mov|m4v)$/i.test(url) && !/[\0\r\n]/.test(url) && !/(^|[\\/])\.\.([\\/]|$)/.test(url);
}

export function isProjectAsset(url) {
  if (typeof url !== 'string' || /[\0\r\n]/.test(url)) return false;
  const path = url.replaceAll('\\', '/');
  return /^(?:[a-z]:\/|\/(?!\/))/i.test(path) && !path.includes('/../')
    && /\/data\/storyboards\/[\w-]+\/assets\/(?:image|audio|video)-[\w-]+\.(?:png|jpe?g|webp|gif|bmp|avif|mp4|webm|mov|m4v|mp3|wav|ogg|aac|flac|m4a|opus)$/i.test(path);
}

function mediaUrl(url) {
  if (isProjectAsset(url)) return url;
  if (typeof url !== 'string' || !/^(https?:\/\/|\/static\/uploads\/|data:(image|video|audio)\/|sample:[0-3]$)/i.test(url)) {
    throw Error('请为素材提供有效的 HTTP(S) 或媒体 data 地址');
  }
  return url;
}

function unique(items, label) {
  if (new Set(items.map(item => item.id)).size !== items.length) throw Error(label + ' ID 重复');
  return items;
}

const allVideoGroups = {
  Seedance: ['star-video2.5', 'star-video2.5-draft', 'star-video2.5-flash', 'star-video2', 'star-video2-fast', 'star-video2-mini'],
  '可灵 Kling': ['kling-v4-5', 'kling-v4', 'kling-v4-flash', 'kling-v3-omni', 'kling-video-o3'],
  Magi: ['magi-2'],
  '海螺 MiniMax': ['MiniMax-Hailuo-H3', 'MiniMax-Hailuo-H3-Max', 'minimax-h3-hs'],
  '万相 Wan': ['happywan', 'wanx3.0', 'wanx3.0-prime'],
  Vidu: ['vidu-q4'],
};
const allVideoModels = Object.values(allVideoGroups).flat();
export let videoModelGroups = allVideoGroups;
export let videoModels = allVideoModels;
export const aspects = ['16:9', '9:16', '1:1', '4:3', '3:4'];
export const canvasAspects = [...aspects, '3:2', '2:3', '21:9'];

// 预览和成片共用尺寸算法。按项目长短边限制像素数，横竖切换时保留清晰度。
export function previewSize(resolution, aspect) {
  const [w, h] = resolution.split('x').map(Number);
  if (!aspect) return [w, h];
  const [x, y] = aspect.split(':').map(Number);
  const scale = Math.min(Math.max(w, h) / Math.max(x, y), Math.min(w, h) / Math.min(x, y));
  // 常用视频编码需要偶数宽高。
  const unit = Math.max(2, Math.floor(scale / 2) * 2);
  return [x * unit, y * unit];
}

export function exportSize({ resolution, exportAspect }) {
  return previewSize(resolution, exportAspect);
}
export const videoDurations = Array.from({ length: 45 - 2 + 1 }, (_, i) => String(i + 2));

// 与 LibTV 的模型时长范围一致。剪辑保留毫秒，自动生成按整数秒向上取整。
export const durationRanges = {
  'happywan': [2, 45], 'wanx3.0': [2, 30], 'wanx3.0-prime': [2, 30],
  'star-video2.5': [4, 30], 'star-video2.5-draft': [4, 30], 'star-video2.5-flash': [4, 30],
  'star-video2': [4, 15], 'star-video2-fast': [4, 15], 'star-video2-mini': [4, 15],
  'kling-v4-5': [3, 45], 'kling-v4': [3, 30], 'kling-v4-flash': [3, 20],
  'MiniMax-Hailuo-H3': [5, 15], 'MiniMax-Hailuo-H3-Max': [5, 15], 'minimax-h3-hs': [4, 15],
  'magi-2': [4, 30], 'vidu-q4': [3, 16],
};
function automaticDuration(duration, model) {
  const [min, max] = durationRanges[model] || [2, 45];
  return String(Math.max(min, Math.min(max, Math.ceil(duration))));
}

export const generationDuration = clip => clip.videoPrompt?.duration || automaticDuration(clip.duration, clip.videoPrompt && generationForm(clip.videoPrompt).model);

// 调整剪辑长度后恢复自动生成，单纯移动片段不清除用户选定的秒数。
export function withClipDuration(clip, duration) {
  if (duration === clip.duration) return clip;
  if (!clip.videoPrompt?.duration) return { ...clip, duration };
  const videoPrompt = { ...clip.videoPrompt, duration: '' };
  delete videoPrompt.manualDuration;
  return { ...clip, duration, videoPrompt };
}

const allQualities = ['480', '720', '1080', '512', '768'];
export let qualities = allQualities;
export let generationOptions;

// 只约束生成参数，读取旧工程和历史素材时保留原始模型、清晰度。
export function configureGeneration(options) {
  generationOptions = options;
  videoModels = options?.videoModels ?? allVideoModels;
  qualities = options?.qualities ?? allQualities;
  videoModelGroups = Object.fromEntries(Object.entries(allVideoGroups)
    .map(([group, models]) => [group, models.filter(m => videoModels.includes(m))])
    .filter(([, models]) => models.length));
}

export function generationForm(form) {
  if (!generationOptions) return form;
  const model = videoModels.includes(form.model) ? form.model : videoModels[0];
  const quality = qualities.includes(form.quality) ? form.quality : qualities[0];
  return { ...form, model, quality };
}

// 片段按开放的生成清晰度列出尺寸，长边取最近的偶数像素。
export function clipSizeOptions(clip) {
  const [width, height] = clip.resolution.split('x').map(Number);
  const groups = {};
  let value = '';
  for (const aspect of aspects) {
    const [x, y] = aspect.split(':').map(Number);
    const sizes = qualities.map(q => {
      const long = Math.round(Number(q) * Math.max(x, y) / Math.min(x, y) / 2) * 2;
      return x >= y ? long + 'x' + q : q + 'x' + long;
    });
    groups[aspect] = sizes;
    if (Math.abs(width / height - x / y) < 0.01) {
      const quality = generationForm(clip.videoPrompt).quality;
      value = sizes[qualities.indexOf(quality)] ?? sizes[0];
    }
  }
  return { groups, value };
}

export function videoForm(value = {}, defaultModel = videoModels[0]) {
  const form = typeof value === 'string' ? { prompt: value } : value;
  const option = (key, allowed, fallback = '') => {
    const v = String(form[key] || fallback);
    if (v && !allowed.includes(v)) throw Error('视频生成参数无效 · ' + key + ' ' + v);
    return v;
  };
  return {
    prompt: String(form.prompt ?? form.text ?? ''), assetIds: form.assetIds ?? form.references ?? form.assets ?? [],
    model: option('model', allVideoModels, videoModels.includes(defaultModel) ? defaultModel : videoModels[0]), enableSound: [true, 'on'].includes(form.enableSound) ? 'on' : 'off',
    aspect: option('aspect', aspects), quality: option('quality', allQualities), duration: option('duration', videoDurations),
    ...(form.duration && form.manualDuration && { manualDuration: true }),
    ...(form.mode === 'frames2video' ? { mode: 'frames2video', ...(form.tailOnly && { tailOnly: true }) } : {}),
  };
}

export const imagePresetLabels = { character: '人物', scene: '场景', prop: '道具' };

export function assetGeneration(asset, presets = []) {
  const preset = asset.promptId && presets.find(p => p.id === asset.promptId &&
    (p.type === 'voice' ? asset.type === 'audio' : asset.type === 'image'));
  const text = asset.type === 'video' ? asset.videoPrompt?.prompt
    : asset.type === 'audio' ? asset.audioPrompt : asset.imagePrompt;
  return { preset, initialPrompt: text?.trim() ? text : preset?.prompt || '' };
}

export function regenerateVideo(asset, project) {
  const form = asset.videoPrompt;
  const available = new Set(project.assets.map(a => a.id));
  const assetIds = form.assetIds.filter(id => available.has(id));
  const prompt = form.prompt.replace(/@\[([^\]]+)\]/g, (token, id) => {
    if (!available.has(id)) return '';
    if (!assetIds.includes(id)) assetIds.push(id);
    return token;
  });
  return { regenerateId: asset.id, duration: asset.duration, resolution: project.resolution,
    videoPrompt: editVideoForm(form, { prompt, assetIds }, project.assets) };
}

export function clipVideoHistory(assets, clipId) {
  if (!clipId) return [];
  const originals = new Set(assets.filter(a => a.uploadedClipId === clipId && a.editSourceId).map(a => a.editSourceId));
  return assets.filter(a => a.type === 'video' && (originals.has(a.id) || a.uploadedClipId === clipId || (a.generated && a.generatedClipId === clipId)))
    .sort((a, b) => (b.generatedAt || 0) - (a.generatedAt || 0));
}

export const versionRoot = asset => asset.versionRootId || asset.id;

// 手动切换不改变历史顺序。没有指定当前版本时，按素材从新到旧的顺序取第一份。
export function versionGroups(assets) {
  const groups = new Map();
  for (const asset of assets) {
    const id = versionRoot(asset);
    const group = groups.get(id);
    if (group) {
      group.count++;
      group.hasHistory = true;
      if (asset.currentVersion) group.current = asset.id;
      if (asset.id === id) group.name = asset.name;
    } else {
      groups.set(id, { id, name: asset.versionRootName || asset.name, current: asset.id, count: 1, hasHistory: !!asset.generated });
    }
  }
  return groups;
}

export function regenerationTarget(asset, clip, assets) {
  const root = versionRoot(asset);
  const target = { assetId: asset.id, versionRootId: root, versionRootName: asset.versionRootName || asset.name };
  const family = assets.filter(a => a.type === asset.type && versionRoot(a) === root);
  if (asset.type === 'image' && asset.promptId) {
    target.imageVersions = Object.fromEntries(family.filter(a => a.imageVersion).map(a => [a.id, a.imageVersion]));
  }
  if (!clip) return target;
  const source = family.find(a => a.id === clip.sourceId);
  const refs = family.filter(a => clip.videoPrompt.assetIds.includes(a.id));
  // 首尾帧可能分别用了同一来源的两个版本，切换时只替换原来的当前版本。
  const current = family.find(a => a.currentVersion) || family[0];
  const ref = refs.find(a => a.id === asset.id) || (refs.length === 1 ? refs[0] : refs.find(a => a === current));
  if (source || ref) Object.assign(target, { clipId: clip.id, sourceId: source?.id, sourceVersion: source?.imageVersion,
    refId: ref?.id || '', imageVersion: ref?.imageVersion });
  return target;
}

export function regenerationNote(target) {
  return target.clipId ? '首个结果将替换当前片段中对应的画面或引用，旧版可在生成历史查看。'
    : '只保存新版本，不改动片段。旧版可在生成历史查看。';
}

function needsClipImage(clip, hasPreset, hasImage) {
  return clip.imagePrompt?.trim() && !hasPreset && !hasImage;
}

// 占位独立于已有媒体，可勾选生成，不参与下载、删除、预览或拖放。
export function storyReferences(clip) {
  const story = clip.storyboard;
  if (!story) return [];
  return [story.grid?.id, ...(story.video?.refs || []), ...[...story.cells, ...(story.archived || [])].flatMap(c => [c.selected, ...c.refs, ...c.candidates])].filter(Boolean);
}

export function imageCategory(asset) {
  if (asset?.shotGrid || asset?.storyGrid) return 'storyboard';
  return asset?.imageCategory || (asset?.shotKey ? 'shot' : undefined);
}

export function libraryByType({ assets, assetPrompts = [], clips = [], music }, type, {
  status, usage, history, origin, sort = 'time', direction = sort === 'time' || sort === 'newest' ? 'desc' : 'asc',
  groups = versionGroups(assets),
} = {}) {
  const selected = new Set(Array.isArray(type) ? type : type ? [type] : []);
  const matches = key => !selected.size || selected.has(key);
  const types = new Map(assetPrompts.map(p => [p.id, p.type]));
  const images = new Set();
  const ready = new Set();
  for (const a of assets) {
    if (a.type === 'image') images.add(a.id);
    if (a.promptId && a.type === (types.get(a.promptId) === 'voice' ? 'audio' : 'image')) ready.add(a.promptId);
  }
  const usedBy = new Map();
  const linked = new Map();
  const stills = [];
  const matchesUsage = used => !usage || used === (usage === 'used');
  const showPending = !history && status !== 'ready';
  const shots = new Set(), boards = new Set();
  clips.forEach((clip, i) => {
    // 旧项目从产出和整板记录识别，普通参考图不参与分类。
    if (selected.has('shot')) {
      for (const row of clip.shotImages || []) for (const id of row.outputIds) shots.add(id);
    }
    if (selected.has('storyboard') && clip.storyboard) {
      boards.add(clip.storyboard.grid?.id);
      for (const id of Object.keys(clip.storyboard.gridSplits || {})) boards.add(id);
    }
    const refs = clip.videoPrompt.assetIds;
    for (const id of new Set([clip.sourceId, ...refs, ...storyReferences(clip)])) {
      if (!id) continue;
      if (!usedBy.has(id)) usedBy.set(id, []);
      usedBy.get(id).push(i);
    }
    if (!showPending || clip.videoPrompt.mode === 'frames2video') return;
    const keys = clip.promptIds || [];
    for (const id of keys) if (!linked.has(id)) linked.set(id, i);
    if (matches('image') && usage !== 'unused' &&
      needsClipImage(clip, keys.some(id => types.get(id) !== 'voice'), refs.some(id => images.has(id)))) {
      linked.set(clip, i);
      stills.push({ clip, name: '片段 ' + number(i), prompt: clip.imagePrompt });
    }
  });
  const media = status === 'pending' ? [] : assets.filter(a => {
    const group = groups.get(versionRoot(a));
    if (history ? !group.hasHistory || (origin && group.id !== origin) : group.current !== a.id) return false;
    if (!matchesUsage(usedBy.has(a.id) || music?.id === a.id)) return false;
    return matches(a.type) || (a.type === 'image' && (matches(types.get(a.promptId)) ||
      matches(imageCategory(a)) || shots.has(a.id) || boards.has(a.id)));
  });
  const pending = (showPending ? assetPrompts.filter(p =>
    (matches(p.type) || matches(p.type === 'voice' ? 'audio' : 'image')) &&
    !ready.has(p.id) && matchesUsage(linked.has(p.id))) : []).concat(stills);
  // 只排序筛选出的副本，避免改变版本判定和原始引用。
  const order = direction === 'desc' ? -1 : 1;
  if (sort === 'clip') {
    // 真实素材与占位交错排列。相同片段内保留原顺序，音乐轨本身不算片段引用。
    const rows = media.map(asset => ({ asset, first: usedBy.get(asset.id)?.[0] }))
      .concat(pending.map(preset => ({ preset, first: linked.get(preset.clip || preset.id) })));
    const rank = row => row.first == null ? clips.length : order * row.first;
    rows.sort((a, b) => rank(a) - rank(b));
    return { media: rows.filter(r => r.asset).map(r => r.asset), pending: rows.filter(r => r.preset).map(r => r.preset), usedBy, rows };
  }
  if (sort === 'name') {
    const names = new Intl.Collator('zh-CN', { numeric: true });
    const compare = (a, b) => order * names.compare(a.name, b.name);
    media.sort(compare);
    pending.sort(compare);
  } else {
    media.sort((a, b) => order * ((a.generatedAt || 0) - (b.generatedAt || 0)));
  }
  return { media, pending, usedBy };
}

// 封面按项目角色顺序取图，同一人物只占一个参考位，沿用素材库当前版本。
export function coverCharacters(project) {
  const { media } = libraryByType(project, 'character', { status: 'ready' });
  const byRole = new Map();
  for (const asset of media) {
    if (!byRole.has(asset.promptId) || asset.currentVersion) byRole.set(asset.promptId, asset);
  }
  return (project.assetPrompts || []).map(p => byRole.get(p.id)).filter(Boolean);
}

// 每个生成版本独立保留来源，不把工作流输入、运行凭据或回查进度带进项目。
function videoOriginFields(task) {
  if (!task || typeof task !== 'object') return;
  const fields = {};
  for (const key of ['plugin', 'workflowId', 'executionId', 'projectUuid', 'taskId', 'nodeKey', 'nodeName']) {
    const value = task[key];
    if (typeof value === 'string' && value.trim()) fields[key] = value;
    if (key === 'taskId' && Number.isSafeInteger(value)) fields[key] = String(value);
  }
  if (typeof task.remoteUrl === 'string' && /^https?:\/\/[^/?#@]+(?:\/|$)/i.test(task.remoteUrl)) {
    fields.remoteUrl = task.remoteUrl.split(/[?#]/)[0];
  }
  return Object.keys(fields).length ? fields : undefined;
}

export function normalizePresets(presets) {
  return unique(presets.map(({ id, name, type, prompt, description }) => {
    if (![id, name, prompt].every(s => typeof s === 'string' && s.trim()) || ![...Object.keys(imagePresetLabels), 'voice'].includes(type)) {
      throw Error('资产提示词需要 ID、名称、类型（character / scene / prop / voice）和提示词');
    }
    return { id, name, type, prompt, ...(typeof description === 'string' && { description }) };
  }), '资产提示词');
}

export function normalizeShotImages(rows, byId) {
  if (!Array.isArray(rows)) throw Error('分镜图应为数组');
  function imageIds(ids = []) {
    if (!Array.isArray(ids) || ids.some(id => byId.get(id)?.type !== 'image')) throw Error('分镜图需要有效的图片素材 ID');
    return [...new Set(ids)];
  }
  return rows.map(row => {
    if (!Number.isFinite(row?.time) || row.time < 0) throw Error('分镜图段内时间应为非负秒数');
    const form = row.form ?? {};
    return { name: String(row.name ?? ''), time: row.time,
      form: { mode: 'image_to_image', title: String(form.title ?? ''), prompt: String(form.prompt ?? ''),
        negativePrompt: String(form.negativePrompt ?? ''), model: String(form.model ?? ''),
        ratio: String(form.ratio ?? ''), resolution: String(form.resolution ?? ''), assetIds: imageIds(form.assetIds) },
      outputIds: imageIds(row.outputIds) };
  });
}

export function normalize(raw, defaultModel = raw.defaultVideoModel) {
  const size = resolution(raw.resolution ?? raw.分辨率 ?? '1920x1080');
  // 设定与已生成的媒体分开保存，导入时无需占位 URL。
  const assetPrompts = normalizePresets(raw.assetPrompts ?? []);
  const presetTypes = new Map(assetPrompts.map(p => [p.id, p.type]));
  const assets = unique((raw.assets ?? raw.materials ?? raw.素材列表 ?? []).map((item, i) => {
    const a = typeof item === 'string' ? { url: item } : item;
    const path = a.url ?? a.src ?? a.地址;
    const url = isLocalVideo(path) ? path : mediaUrl(path);
    const id = String(a.id ?? i + 1);
    if (!id || /[\]\r\n]/.test(id)) throw Error('素材 ID 不能为空或含有 ] 和换行符');
    const video = /^(video|视频)/i.test(a.type ?? a.类型) || /\.(mp4|webm|mov|m4v)(\?|#|$)|^data:video/i.test(url);
    const audio = /^(audio|音频)/i.test(a.type ?? a.类型) || /\.(mp3|wav|m4a|aac|ogg|opus|flac)(\?|#|$)|^data:audio/i.test(url);
    const prompt = (audio ? a.audioPrompt : video ? a.videoPrompt : a.imagePrompt) ?? a.prompt;
    const videoPrompt = !audio && video && prompt != null ? videoForm(prompt, defaultModel) : null;
    const videoTask = video && !audio && a.generated && !a.uploadedClipId && videoOriginFields(a.videoTask);
    if (videoPrompt && !Array.isArray(videoPrompt.assetIds)) throw Error('视频素材参考列表应为数组');
    return { id, url, type: audio ? 'audio' : video ? 'video' : 'image', name: String(a.name ?? a.名称 ?? '素材 ' + number(i)),
      resolution: a.resolution || a.分辨率 ? resolution(a.resolution ?? a.分辨率) : '',
      ...(!audio && !video && typeof a.shotGrid?.clipId === 'string' &&
        Number.isSafeInteger(a.shotGrid.columns) && a.shotGrid.columns > 0 && a.shotGrid.columns <= Math.max(8, a.shotGrid.times?.length || 0) &&
        Array.isArray(a.shotGrid.times) && a.shotGrid.times.length &&
        a.shotGrid.times.every(t => t === null || (Number.isFinite(t) && t >= 0)) &&
        { shotGrid: { clipId: a.shotGrid.clipId, columns: a.shotGrid.columns, times: a.shotGrid.times } }),
      ...(typeof a.imageVersion === 'string' ? { imageVersion: a.imageVersion } : {}),
      ...(Number.isFinite(a.generatedAt) && { generatedAt: a.generatedAt }),
      ...(video && typeof a.editSourceId === 'string' && { editSourceId: a.editSourceId }),
      ...(!audio && !video && ['shot', 'storyboard'].includes(a.imageCategory) && { imageCategory: a.imageCategory }),
      ...(!audio && !video && a.storyGrid?.rects && { storyGrid:a.storyGrid }),
      ...(!audio && !video && typeof a.shotKey === 'string' && { shotKey:a.shotKey }),
      ...(video && typeof a.uploadedClipId === 'string' && { uploadedClipId: a.uploadedClipId }),
      ...(video && a.generated && typeof a.generatedClipId === 'string' && { generatedClipId: a.generatedClipId }),
      ...(a.currentVersion === true && { currentVersion: true }),
      ...(typeof a.versionRootId === 'string' && a.versionRootId && { versionRootId: a.versionRootId,
        versionRootName: String(a.versionRootName || a.name || a.versionRootId) }),
      ...(typeof a.promptId === 'string' ? { promptId: a.promptId } : {}),
      ...(typeof a.promptName === 'string' && { promptName: a.promptName }),
      ...(audio && typeof a.speakerName === 'string' && { speakerName: a.speakerName }),
      ...(audio && typeof a.voicePrompt === 'string' && { voicePrompt: a.voicePrompt }),
      ...(videoTask && { videoTask }),
      ...(videoPrompt && { videoPrompt }),
      ...(!videoPrompt && typeof prompt === 'string' && { [audio ? 'audioPrompt' : 'imagePrompt']: prompt }),
      duration: Number(a.duration ?? a.时长) || 0, generated: !!a.generated };
  }), '素材');
  let music = null;
  if (raw.music) {
    const url = mediaUrl(raw.music.url);
    music = assets.find(a => a.type === 'audio' && a.id === raw.music.id)
      || assets.find(a => a.type === 'audio' && a.url === url);
    if (!music) {
      music = { id: uid(), type: 'audio', url, name: String(raw.music.name || '背景音乐'),
        duration: 0, resolution: '', generated: false };
      assets.push(music);
    }
  }
  const list = raw.clips ?? raw.segments ?? raw.片段列表;
  if (!Array.isArray(list)) throw Error('缺少片段列表 clips');
  // 兼容旧项目按名称引用，ID 优先，同名素材沿用第一份。
  const byId = new Map(), byName = new Map();
  for (const a of assets) {
    byId.set(a.id, a);
    if (!byName.has(a.name)) byName.set(a.name, a);
  }
  const isAudio = id => byId.get(id)?.type === 'audio';
  let cursor = 0;
  const clips = unique(list.map((c, i) => {
    const start = round(Number(c.start ?? c.startTime ?? c.开始时间 ?? cursor));
    const duration = round(Number(c.duration ?? c.时长));
    if (!Number.isFinite(start + duration) || start < 0 || duration < 0.1) throw Error('片段 ' + number(i) + ' 时间无效，最短 0.1 秒');
    cursor = round(start + duration);
    function resolve(ref) {
      const key = String(ref?.id ?? ref);
      const a = byId.get(key) || byName.get(key);
      if (!a) throw Error('片段 ' + number(i) + ' 找不到素材 ' + key);
      return a.id;
    }
    const form = videoForm(c.videoPrompt ?? c.prompt ?? c.视频提示词, defaultModel);
    const refs = [...new Set([...form.assetIds, ...(c.assetIds ?? c.references ?? c.assets ?? c.materials ?? c.引用的素材列表 ?? [])].map(resolve))];
    const mixed = refs.map(id => byId.get(id)).sort(compareMedia);
    const prompt = form.prompt
      .replace(/\{\{Mixed (\d+)\}\}/g, (_, n) => '@[' + resolve(mixed[n - 1]) + ']')
      .replace(/@\[([^\]]+)\]/g, (_, id) => {
        // 保留编辑中尚未匹配到素材的手写标记，生成前再校验。
        if (!byId.has(id) && !byName.has(id)) return _;
        const key = resolve(id);
        if (!refs.includes(key)) refs.push(key);
        return '@[' + key + ']';
      });
    if (refs.length !== 1) delete form.tailOnly;
    const source = c.sourceId ?? c.画面素材;
    const sourceId = source == null ? refs.find(id => !isAudio(id)) || '' : source === '' ? '' : resolve(source);
    if (isAudio(sourceId)) throw Error('片段 ' + number(i) + ' 不能将音频用作画面');
    if (refs.some(isAudio)) {
      if (form.mode === 'frames2video') throw Error('片段 ' + number(i) + ' 首尾帧模式仅支持图片');
      form.enableSound = 'on';
    }
    let promptIds = c.promptIds ?? [];
    if (!Array.isArray(promptIds) || promptIds.some(id => !presetTypes.has(id))) {
      throw Error('片段 ' + number(i) + ' 的资产提示词引用无效');
    }
    // 旧项目按实际发声者关联音色，迁入设定引用后不再存储逐句配音数据。
    if (Array.isArray(c.lines) && c.lines.length) {
      const speakers = new Set(c.lines.map(line => line?.speakerId).filter(id => presetTypes.get(id) === 'voice'));
      if (speakers.size) {
        promptIds = promptIds.filter(id => presetTypes.get(id) !== 'voice' || speakers.has(id)).concat([...speakers]);
      }
    }
    // 旧分镜导入时固化了生成秒数，提示词调时后可能仍是原长度。
    if (form.duration && !form.manualDuration && form.duration !== automaticDuration(duration, form.model) &&
      /(?:^|\n)[ \t]*镜头\s*\d+\s*[｜|]\s*段内/.test(prompt)) form.duration = '';
    return { id: String(c.id || uid()), start, duration, resolution: resolution(c.resolution ?? c.分辨率 ?? size),
      ...(/^#[0-9a-f]{6}$/i.test(c.mark?.color) && { mark: { color: c.mark.color, note: String(c.mark.note ?? '') } }),
      ...(promptIds.length && { promptIds: [...new Set(promptIds)] }),
      ...(c.storyboard?.schema === 1 && Array.isArray(c.storyboard.cells) && { storyboard:c.storyboard }),
      ...(c.shotImages && { shotImages: normalizeShotImages(c.shotImages, byId) }),
      ...(Array.isArray(c.detachedShotJobs) && { detachedShotJobs: c.detachedShotJobs.filter(id => typeof id === 'string') }),
      ...(typeof c.imagePrompt === 'string' ? { imagePrompt: c.imagePrompt } : {}),
      videoPrompt: { ...form, prompt, assetIds: refs }, subtitle: String(c.subtitle ?? c.字幕 ?? ''),
      sourceId };
  }).sort((a, b) => a.start - b.start), '片段');
  clips.forEach((c, i) => {
    if (c.start < end(clips[i - 1])) throw Error('片段 ' + number(i) + ' 与前一片段重叠');
  });
  return { title: String(raw.title ?? raw.项目标题 ?? '未命名项目'), notes: String(raw.notes ?? raw.comment ?? raw.注释 ?? ''),
    ...(allVideoModels.includes(raw.defaultVideoModel) && { defaultVideoModel: raw.defaultVideoModel }),
    tracks: { subtitles: raw.tracks?.subtitles !== false, video: raw.tracks?.video !== false, music: raw.tracks?.music !== false },
    resolution: size, ...(raw.frameFit === 'cover' && { frameFit: 'cover' }),
    ...(canvasAspects.includes(raw.exportAspect) && { exportAspect: raw.exportAspect }),
    assets, clips: repairSharedVersions(clips, assets), music, ...(assetPrompts.length && { assetPrompts }),
    deletedAssetIds: Array.isArray(raw.deletedAssetIds) ? raw.deletedAssetIds.filter(id => typeof id === 'string') : [] };
}

export function removeAssets(project, ids) {
  const removed = new Set(ids);
  const keep = id => !removed.has(id);
  const clean = text => text.replace(/@\[([^\]]+)\]/g, (token, id) => keep(id) ? token : '');
  const clips = project.clips.map(clip => {
    const form = clip.videoPrompt;
    const videoPrompt = { ...form, assetIds: form.assetIds.filter(keep), prompt: clean(form.prompt) };
    if (form.mode === 'frames2video' && form.assetIds.length === 2 && !keep(form.assetIds[0])) videoPrompt.tailOnly = true;
    if (videoPrompt.assetIds.length !== 1) delete videoPrompt.tailOnly;
    return { ...clip, sourceId: keep(clip.sourceId) ? clip.sourceId : '',
      ...(clip.shotImages && { shotImages: clip.shotImages.map(row => ({ ...row,
        form: { ...row.form, prompt: clean(row.form.prompt), assetIds: row.form.assetIds.filter(keep) }, outputIds: row.outputIds.filter(keep) })) }),
      ...(clip.imagePrompt && { imagePrompt: clean(clip.imagePrompt) }),
      videoPrompt };
  });
  // 保留后台任务历史，避免重新打开项目时再次合并已删除的生成结果。
  const deleted = project.assets.filter(a => a.generated && removed.has(a.id));
  return { clips, assets: project.assets.filter(a => keep(a.id)),
    music: keep(project.music?.id) ? project.music : null,
    deletedAssetIds: [...(project.deletedAssetIds || []), ...deleted.map(a => a.id)] };
}

// 在指定位置整体平移后续片段，保留导入时的空档。
function shift(clips, from, delta) {
  return clips.map((c, i) => i < from ? c : { ...c, start: round(c.start + delta) });
}

export function resize(clips, index, value) {
  const duration = Math.max(0.1, round(value));
  const next = shift(clips, index + 1, duration - clips[index].duration);
  next[index] = withClipDuration(clips[index], duration);
  return next;
}

export function boundary(clips, index, selected, delta) {
  const left = clips[index], right = clips[index + 1];
  if (left.id === selected || !right) return resize(clips, index, left.duration + delta);
  if (right.id === selected) return resize(clips, index + 1, right.duration - delta);
  const change = Math.max(0.1 - left.duration, Math.min(delta, right.duration - 0.1));
  return clips.map((c, i) => {
    if (i === index) return withClipDuration(c, round(c.duration + change));
    if (i === index + 1) return { ...withClipDuration(c, round(c.duration - change)), start: round(c.start + change) };
    return c;
  });
}

// 拖到第 slot 个分界点。空档保留在原来的分界点，素材、字幕和时长跟随片段。
export function reorderClips(clips, id, slot) {
  const from = clips.findIndex(c => c.id === id);
  if (from < 0 || !Number.isInteger(slot) || slot < 0 || slot > clips.length || from === slot || from + 1 === slot) return clips;
  const result = clips.slice();
  const [moved] = result.splice(from, 1);
  result.splice(slot > from ? slot - 1 : slot, 0, moved);
  let cursor = 0;
  return result.map((clip, i) => {
    const start = round(cursor + clips[i].start - end(clips[i - 1]));
    cursor = round(start + clip.duration);
    return start === clip.start ? clip : { ...clip, start };
  });
}

export function insert(project, index, defaultModel) {
  const clips = shift(project.clips, index, 5);
  clips.splice(index, 0, { id: uid(), start: project.clips[index]?.start ?? end(clips.at(-1)),
    duration: 5, resolution: project.resolution, subtitle: '', videoPrompt: videoForm({}, defaultModel), sourceId: '' });
  return clips;
}
export function remove(clips, index) {
  const next = shift(clips, index + 1, -clips[index].duration);
  next.splice(index, 1);
  return next;
}

export function reorderReferences(ids, id, targetId) {
  const from = ids.indexOf(id), to = ids.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return ids;
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

// 对齐 LibTV 的 --left 顺序，同类素材保留用户排序。
const mediaOrder = { image: 0, video: 1, audio: 2 };
const compareMedia = (a, b) => mediaOrder[a.type] - mediaOrder[b.type];
export function references(clip, assets) {
  const ids = (clip.videoPrompt ?? clip).assetIds;
  return ids.map(id => assets instanceof Map ? assets.get(id) : assets.find(a => a.id === id)).sort(compareMedia);
}

// 文字引用与拖入的参考素材共用 assetIds。编辑文字时只移除消失的显式引用。
export function editVideoForm(form, patch, assets) {
  const next = { ...form, ...patch };
  if ('duration' in patch) {
    if (patch.duration) next.manualDuration = true;
    else delete next.manualDuration;
  }
  if ('prompt' in patch && !patch.assetIds) {
    const mentions = text => new Set([...text.matchAll(/@\[([^\]]+)\]/g)].map(m => m[1]));
    const old = mentions(form.prompt), current = mentions(next.prompt);
    const keep = form.assetIds.filter(id => !old.has(id) || current.has(id));
    const added = [...current].filter(id => assets.some(a => a.id === id));
    next.assetIds = [...new Set([...keep, ...added])];
  }
  const refs = next.assetIds.map(id => assets.find(a => a.id === id));
  if (refs.some(a => a?.type === 'audio')) next.enableSound = 'on';
  if (next.mode === 'frames2video') {
    const frames = form.mode === 'frames2video';
    if (refs.length > 2 || refs.some(a => a?.type !== 'image')) {
      if (!frames || refs.length >= form.assetIds.length) throw Error('首尾帧仅支持最多两张图片，请先移除多余的引用');
    }
    if (frames && form.assetIds.length === 2 && next.assetIds[0] === form.assetIds[1] && refs.length === 1) next.tailOnly = true;
    if (form.tailOnly && refs.length === 2 && next.assetIds[0] === form.assetIds[0]) next.assetIds = [...next.assetIds].reverse();
  }
  if (!next.tailOnly || next.mode !== 'frames2video' || refs.length !== 1) delete next.tailOnly;
  return next;
}

// 同名人物图和音色并列。长名称优先，跳过台词原文和手动引用。
export function markFirstMentions(text, tags) {
  const missing = new Set(tags.keys());
  if (!tags.size) return { prompt: text, missing };
  const names = [...tags.keys()].sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'));
  const pattern = new RegExp('@\\[[^\\]]+\\]|\\{[^{}]*\\}|(' + names.join('|') + ')', 'g');
  const prompt = text.replace(pattern, (match, name) =>
    name && missing.delete(name) ? name + tags.get(name) : match);
  return { prompt, missing };
}

function mixedPrompt(clip, form, refs, mode) {
  const tags = new Map(), fallback = [];
  const script = withoutShotObjects(form.prompt);
  const used = new Set([...script.matchAll(/@\[([^\]]+)\]/g)].map(m => m[1]));
  function tag(index) {
    const asset = refs[index];
    return '{{Mixed ' + (index + 1) + '}}' + (asset.type === 'audio' && asset.promptId
      ? '（音色参考，仅模仿声线，不复述样句）' : '');
  }
  // 初稿编号只表示 promptIds 的位置。缺失、移除或重排素材后按实际附件重新编号。
  const text = script.replace(/\{\{\s*Mixed(\d+)\s*\}\}/g, (_, n) => {
    const id = clip.promptIds?.[Number(n) - 1];
    const index = id && mode === 'mixed2video' ? refs.findIndex(a => a.promptId === id) : -1;
    if (index < 0 || used.has(refs[index].id)) return '';
    used.add(refs[index].id);
    return tag(index);
  });
  // 兼容没有初稿标记的旧分镜及重新生成的视频。
  if (mode === 'mixed2video') refs.forEach((a, i) => {
    const name = a.speakerName || a.promptName || a.name;
    if (!name || used.has(a.id)) return;
    tags.set(name, (tags.get(name) || '') + tag(i));
    if (a.promptId) fallback.push({ name, index: i });
  });
  const { prompt, missing } = markFirstMentions(text, tags);
  const declarations = fallback.filter(a => missing.has(a.name)).map(({ name, index }) => {
    const suffix = refs[index].type === 'audio' ? '的音色参考，仅模仿声线，不复述样句' : '';
    return '{{Mixed ' + (index + 1) + '}} 是' + name + suffix + '。\n';
  });
  return declarations.join('') + prompt.replace(/@\[([^\]]+)\]/g, (_, id) => {
    const index = refs.findIndex(a => a.id === id);
    if (index < 0) throw Error('提示词中有无效引用');
    return tag(index);
  });
}

export function generation(clip, assets) {
  const refs = references(clip, assets);
  const form = generationForm(clip.videoPrompt ?? videoForm(clip.prompt));
  let mode = refs.length ? 'mixed2video' : 'text2video';
  if (form.mode === 'frames2video') {
    if (form.tailOnly && refs.length === 1) throw Error('请先补充首帧图片');
    if (refs.length > 2 || refs.some(a => a.type !== 'image')) throw Error('首尾帧模式仅支持图片，最多两张');
    mode = ['text2video', 'singleImage2video', 'frames2video'][refs.length];
  }
  const voices = refs.filter(a => a.type === 'audio');
  if (voices.length) {
    if (form.model === 'kling-v4-5') throw Error('可灵 4.5 不支持音色参考，请切换模型或移除音频');
    if (form.model.startsWith('wanx3.0')) {
      if (voices.length > 5) throw Error('万相 3.0 最多支持 5 条参考音频');
      if (voices.some(a => a.duration > 0 && a.duration < 1) || round(voices.reduce((n, a) => n + (a.duration || 0), 0)) > 15) {
        throw Error('万相 3.0 参考音频每条至少 1 秒，总时长不能超过 15 秒');
      }
    }
  }
  const prompt = mixedPrompt(clip, form, refs, mode);
  const [w, h] = clip.resolution.split('x').map(Number);
  const aspect = form.aspect || aspects.find(s => {
    const [x, y] = s.split(':');
    return Math.abs(w / h - x / y) < 0.01;
  });
  if (!aspect) throw Error('生成支持 16:9、9:16、1:1、4:3 和 3:4，请调整片段分辨率');
  return { refs, input: { prompt, aspect, model: form.model, plugin: 'libtv', enableSound: voices.length ? 'on' : form.enableSound,
    mode, duration: generationDuration(clip),
    quality: form.quality || String([480, 720, 1080].find(n => n >= Math.min(w, h)) || 1080) } };
}

export function appendReferences(clips, clipId, items, slot) {
  const clip = clips.find(c => c.id === clipId);
  if (!clip) return clips;
  const form = clip.videoPrompt;
  const additions = items.filter(a => !form.assetIds.includes(a.id));
  if (!additions.length) return clips;
  const next = { ...form, assetIds: [...new Set([...form.assetIds, ...additions.map(a => a.id)])] };
  if (additions.some(a => a.type === 'audio')) next.enableSound = 'on';
  if (form.mode === 'frames2video') {
    if (additions.some(a => a.type !== 'image')) return clips;
    if (slot != null) {
      if (additions.length !== 1 || form.assetIds.length > 2) return clips;
      const frames = form.tailOnly ? [null, form.assetIds[0]] : [...form.assetIds];
      const previous = frames[slot];
      frames[slot] = additions[0].id;
      next.assetIds = frames.filter(Boolean);
      if (previous) next.prompt = form.prompt.replaceAll('@[' + previous + ']', () => '@[' + additions[0].id + ']');
      if (!frames[0]) next.tailOnly = true;
    } else {
      if (next.assetIds.length > 2) return clips;
      if (form.tailOnly) next.assetIds.reverse();
    }
    if (next.assetIds.length === 2) delete next.tailOnly;
  }
  return clips.map(c => c === clip ? { ...c, videoPrompt: next } : c);
}

// 占位只用于展示，不占用真实素材 ID、Mixed 编号或首尾帧位置。
export function referenceSlots(clip, project, refs, jobs = []) {
  if (clip.videoPrompt.mode === 'frames2video') return clip.videoPrompt.tailOnly
    ? [null, refs[0]] : [refs[0], refs[1], ...refs.slice(2)];
  const presets = project.assetPrompts || [];
  const keys = clip.promptIds || [];
  const slots = [...refs];
  const expected = keys.map(id => presets.find(p => p.id === id)).filter(Boolean);
  for (const preset of expected) {
    // 主动移除引用后，已生成的素材仍可从素材库拖回。
    if (project.assets.some(a => a.promptId === preset.id)) continue;
    const before = slots.findIndex(a => keys.indexOf(a.promptId) > keys.indexOf(preset.id));
    slots.splice(before < 0 ? slots.length : before, 0, {
      pending: preset, job: jobs.find(j => j.promptId === preset.id),
    });
  }
  if (needsClipImage(clip, expected.some(p => p.type !== 'voice'), refs.some(a => a.type === 'image'))) {
    slots.unshift({ pending: { name: '片段参考图', prompt: clip.imagePrompt },
      job: jobs.find(j => j.kind === 'image' && j.clip === clip.id) });
  }
  return slots;
}

export function attachPreset(clips, assets, asset, replace = false) {
  const presets = new Map(assets.filter(a => a.promptId).map(a => [a.id, a.promptId]));
  const audio = asset.type === 'audio';
  return clips.map(c => {
    const form = c.videoPrompt;
    if (form.mode === 'frames2video') return c;
    const keys = c.promptIds || [];
    const index = keys.indexOf(asset.promptId);
    if (index < 0) return c;
    const order = form.assetIds.map(id => keys.indexOf(presets.get(id)));
    const previous = order.indexOf(index);
    const assetIds = [...form.assetIds];
    let prompt = form.prompt;
    if (previous >= 0) {
      if (!replace) return c;
      prompt = prompt.replaceAll('@[' + assetIds[previous] + ']', () => '@[' + asset.id + ']');
      assetIds[previous] = asset.id;
    } else {
      const before = order.findIndex(n => n > index);
      assetIds.splice(before < 0 ? assetIds.length : before, 0, asset.id);
    }
    return { ...c, videoPrompt: { ...form, prompt, assetIds: [...new Set(assetIds)], ...(audio && { enableSound: 'on' }) } };
  });
}

export function assignVoice(project, assetId, speakerId) {
  const voice = project.assetPrompts?.find(p => p.type === 'voice' && p.id === speakerId);
  const audio = project.assets.find(a => a.id === assetId && a.type === 'audio');
  if (!voice || !audio || (audio.promptId && audio.promptId !== speakerId)) throw Error('请选择对应的发音人和音频');
  return assignPresetAsset(project, { ...audio, promptId: speakerId, speakerName: voice.name });
}

export function assignImage(project, assetId, promptId) {
  const preset = project.assetPrompts?.find(p => p.id === promptId && ['character', 'scene', 'prop'].includes(p.type));
  const image = project.assets.find(a => a.id === assetId && a.type === 'image');
  if (!preset || !image) throw Error('请选择已有图片和有效的人物、场景或道具设定');
  if (image.promptId && image.promptId !== promptId) throw Error('图片已绑定其他设定');
  return assignPresetAsset(project, { ...image, promptId, promptName: preset.name });
}

function assignPresetAsset(project, asset) {
  const assets = project.assets.map(a => a.id === asset.id ? asset : a);
  const current = setCurrentVersion({ ...project, assets }, asset);
  return { assets: current.assets, clips: attachPreset(current.clips, current.assets, asset, true) };
}

function remapReferences(clip, replacements) {
  const form = clip.videoPrompt;
  const update = text => text.replace(/@\[([^\]]+)\]/g, (token, id) =>
    replacements.has(id) ? '@[' + replacements.get(id) + ']' : token);
  const imagePrompt = clip.imagePrompt && update(clip.imagePrompt);
  if (!form.assetIds.some(id => replacements.has(id))) {
    return imagePrompt === clip.imagePrompt ? clip : { ...clip, imagePrompt };
  }
  const assetIds = [...new Set(form.assetIds.map(id => replacements.get(id) || id))];
  return { ...clip, ...(imagePrompt && { imagePrompt }),
    videoPrompt: { ...form, assetIds, prompt: update(form.prompt) } };
}

function syncSharedReferences(clips, replacements) {
  if (!replacements.size) return clips;
  return clips.map(c => {
    const next = remapReferences(c, replacements);
    const sourceId = replacements.get(c.sourceId);
    return sourceId ? { ...next, sourceId } : next;
  });
}

// 旧项目只合并同一设定、同一来源的分叉引用，独立生成的多张候选图保持独立。
function repairSharedVersions(clips, assets) {
  const shared = assets.filter(a => (a.type === 'audio' || a.type === 'image') && a.promptId);
  if (shared.length < 2) return clips;
  const used = new Set(clips.flatMap(c => [c.sourceId, ...c.videoPrompt.assetIds]));
  const groups = new Map();
  for (const a of shared) {
    const key = JSON.stringify([a.type, a.promptId, versionRoot(a)]);
    if (!groups.has(key)) groups.set(key, { current: a.id, refs: [] });
    const group = groups.get(key);
    if (a.currentVersion) group.current = a.id;
    if (used.has(a.id)) group.refs.push(a.id);
  }
  const replacements = new Map();
  for (const { current, refs } of groups.values()) {
    if (refs.length < 2) continue;
    for (const id of refs) if (id !== current) replacements.set(id, current);
  }
  return syncSharedReferences(clips, replacements);
}

// 按提交时的片段和素材定位，允许等待期间重新排序，跳过已移除、替换的引用。
function replaceReference(clips, byId, { clipId, sourceId, sourceVersion, assetId, refId = assetId, imageVersion, imageVersions }, result) {
  // 音色按发音人共享。设定图只同步同一素材的版本，不补回已手动移除的引用。
  if (result.promptId && (result.type === 'audio' || result.type === 'image')) {
    const replacements = new Map();
    for (const a of byId.values()) {
      if (a.type !== result.type || a.promptId !== result.promptId || a.id === result.id) continue;
      if (a.type === 'image' && versionRoot(a) !== versionRoot(result)) continue;
      if (imageVersions && a.imageVersion !== imageVersions[a.id]) continue;
      replacements.set(a.id, result.id);
    }
    return syncSharedReferences(clips, replacements);
  }
  if (!clipId) return clips;
  const unchanged = (id, version) => {
    const asset = byId.get(id);
    return asset && asset.type === result.type && asset.imageVersion === version;
  };
  const replaceSource = unchanged(sourceId, sourceVersion);
  const replaceRef = unchanged(refId, imageVersion);
  if (!replaceSource && !replaceRef) return clips;
  const replacements = new Map([[refId, result.id]]);
  return clips.map(clip => {
    if (clip.id !== clipId) return clip;
    if (replaceSource && clip.sourceId === sourceId) clip = { ...clip, sourceId: result.id };
    return replaceRef ? remapReferences(clip, replacements) : clip;
  });
}

function clearCurrentVersion(asset) {
  if (!asset.currentVersion) return asset;
  const { currentVersion, ...rest } = asset;
  return rest;
}

export function setCurrentVersion(project, asset, clip) {
  const target = regenerationTarget(asset, clip, project.assets);
  const assets = project.assets.map(a => {
    if (a.id === asset.id) return { ...a, currentVersion: true };
    return versionRoot(a) === target.versionRootId ? clearCurrentVersion(a) : a;
  });
  const byId = new Map(assets.map(a => [a.id, a]));
  return { assets, clips: replaceReference(project.clips, byId, target, asset) };
}

// 按任务归属补齐旧视频。只重新生成参考素材时，不把结果当作该片段的画面版本。
function videoOrigin(job, parent) {
  if (!job.video) return;
  if (job.clip) return job.clip;
  const target = job.referenceTarget;
  if (target?.clipId) return target.sourceId ? target.clipId : undefined;
  return parent?.generatedClipId;
}

// 一个镜头可能有多个时间点的图。只解除关联，已提交的任务仍可将产出保存到素材库。
export function removeShotImage(clip, shot, job) {
  return { shotImages: (clip.shotImages || []).filter(row => row.time < shot.start || row.time >= shot.end),
    ...(job && { detachedShotJobs: [...(clip.detachedShotJobs || []), job.id] }) };
}

// 入队时保存参数，重开项目时也能从已完成任务独立恢复。新产出排在原有版本之前。
export function applyShotImage(clips, shot, assets, outputs = [], jobId) {
  return clips.map(clip => {
    if (clip.id !== shot.clipId || clip.detachedShotJobs?.includes(jobId)) return clip;
    const rows = [...(clip.shotImages || [])];
    const index = rows.findIndex(row => row.time === shot.time);
    const assetIds = shot.form.assetIds.filter(id => assets.some(a => a.id === id && a.type === 'image'));
    const outputIds = [...new Set([...outputs.map(a => a.id), ...(rows[index]?.outputIds || [])])];
    rows[index < 0 ? rows.length : index] = { time: shot.time, name: shot.name, form: { ...shot.form, assetIds }, outputIds };
    return { ...clip, shotImages: rows };
  });
}

// 队列保存生成历史。每个结果只合并一次，保留用户在生成期间手动替换的画面。
export function mergeGenerated(project, jobs) {
  const byId = new Map(project.assets.map(a => [a.id, a]));
  const deleted = new Set(project.deletedAssetIds);
  const additions = [];
  const regenerated = new Set();
  let migrated = false;
  let clips = project.clips;
  // 项目关闭期间可能有多个任务乱序完成，按完成顺序回填，最后完成的版本生效。
  const completed = jobs.filter(job => !job.edit && job.boardId === project.boardId && job.status === 'completed');
  const generatedAt = job => (job.images?.[0] || job.audio || job.video)?.generatedAt || 0;
  completed.sort((a, b) => generatedAt(a) - generatedAt(b));
  for (const job of completed) {
    if (job.story?.type === 'repair' && !job.composited) continue;
    const results = job.tiles ? [...job.images, ...job.tiles] : job.images || [job.audio || job.video];
    const target = job.referenceTarget;
    const parentId = target?.assetId || job.regenerateId;
    const parent = byId.get(parentId);
    const generatedClipId = videoOrigin(job, parent);
    const category = job.story?.type === 'grid' ? 'storyboard'
      : job.shot || job.story ? 'shot' : imageCategory(parent);
    const versionRootId = target?.versionRootId || (parent ? versionRoot(parent) : parentId);
    const versionRootName = target?.versionRootName || parent?.versionRootName || parent?.name || versionRootId;
    const fresh = [];
    for (const result of results) {
      if (!result || deleted.has(result.id)) continue;
      const existing = byId.get(result.id);
      let asset = existing || result;
      if (existing?.generated && !existing.imageVersion && !isProjectAsset(existing.url) && isProjectAsset(result.url)) {
        asset = { ...existing, url: result.url };
      }
      if (asset.type === 'image' && category && !asset.imageCategory) asset = { ...asset, imageCategory: category };
      if (versionRootId && !asset.versionRootId) asset = { ...asset, versionRootId, versionRootName };
      if (generatedClipId && !asset.generatedClipId) asset = { ...asset, generatedClipId };
      if (job.video && asset.generated && !asset.uploadedClipId) {
        const origin = videoOriginFields(result.videoTask || job.videoTask);
        const saved = asset.videoTask || {};
        const keys = Object.keys(origin || {});
        if (keys.some(k => !saved[k]) && keys.every(k => !saved[k] || saved[k] === origin[k])) {
          asset = { ...asset, videoTask: { ...saved, ...origin } };
        }
      }
      if (existing === asset) continue;
      byId.set(asset.id, asset);
      if (existing) migrated = true;
      else fresh.push(asset);
    }
    if (!fresh.length) continue;
    if (versionRootId) regenerated.add(versionRootId);
    additions.unshift(...fresh);
    if (job.story) {
      if (job.tiles) {
        const split = { ...job, story: { ...job.story, type: 'split', fillOnly: true, gridImageId: job.images[0].id, cuts: {} } };
        clips = applyStoryJob(clips, [...additions, ...project.assets], split, fresh.filter(a => a.cellId));
      } else clips = applyStoryJob(clips,[...additions,...project.assets],job,fresh);
    } else if (job.shot && job.images) {
      clips = applyShotImage(clips, job.shot, [...project.assets, ...additions], fresh, job.id);
    } else if (target) {
      if (fresh[0].id === results[0]?.id) clips = replaceReference(clips, byId, target, fresh[0]);
    } else if (job.audio || job.images) {
      if (job.clip && job.images) clips = appendReferences(clips, job.clip, fresh);
      if (fresh[0].promptId) clips = attachPreset(clips, [...project.assets, ...additions], fresh[0]);
    } else {
      clips = clips.map(c => c.id === job.clip && c.sourceId === job.sourceId ? { ...c, sourceId: job.video.id } : c);
    }
  }
  if (!additions.length && !migrated) return project;
  const assets = project.assets.map(a => {
    const saved = byId.get(a.id);
    return regenerated.has(versionRoot(saved)) ? clearCurrentVersion(saved) : saved;
  });
  const merged = [...additions, ...assets];
  return { ...project, clips: migrated ? repairSharedVersions(clips, merged) : clips, assets: merged,
    ...(project.music && { music: byId.get(project.music.id) || project.music }) };
}
