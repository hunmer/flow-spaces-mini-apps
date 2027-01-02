import { editVideoForm, imageCategory, imagePresetLabels, markFirstMentions } from './model.js';

const labels = { ...imagePresetLabels, voice: '音色', audio: '音频', video: '视频', image: '图片' };
const token = /\{\{\s*Mixed(\d+)\s*\}\}|@\[([^\]]+)\]/g;

export const mentionCategories = { ...imagePresetLabels, shot: '分镜图片', storyboard: '故事板', image: '图片',
  video: '视频', audio: '音频', voice: '音色', all: '全部' };

export function filterMentions(options, category, query) {
  const search = query.toLowerCase();
  return [...options.values()].filter(item => {
    if (!item.visible) return false;
    const preset = item.preset || options.get('preset:' + item.asset.promptId)?.preset;
    const media = item.asset?.type || (preset.type === 'voice' ? 'audio' : 'image');
    if (category !== 'all' && category !== media && category !== preset?.type &&
      category !== imageCategory(item.asset)) return false;
    return item.attrs.label.toLowerCase().includes(search) || preset?.name.toLowerCase().includes(search);
  });
}

// 编辑器用稳定 ID 区分设定和媒体。项目仍保存纯文本及片段自己的 promptIds。
export function mentionOptions(clip, assets, presets = []) {
  const form = clip.videoPrompt;
  const frames = form.mode === 'frames2video';
  const generated = new Map();
  for (const a of assets) {
    if (a.promptId && (!generated.has(a.promptId) || a.currentVersion)) generated.set(a.promptId, a);
  }
  const linked = new Map();
  for (const id of form.assetIds) {
    const a = assets.find(item => item.id === id);
    if (a?.promptId && !linked.has(a.promptId)) linked.set(a.promptId, a);
  }
  const items = new Map();
  function add(id, name, type, asset, visible, preset) {
    const label = name + ' · ' + labels[type];
    items.set(id, { attrs: { id, label, kind: type, pending: !asset }, name, asset, visible, preset });
  }
  for (const p of presets) {
    const asset = linked.get(p.id) || generated.get(p.id);
    add('preset:' + p.id, p.name, p.type, asset, !asset && !frames, p);
  }
  for (const a of assets) {
    const visible = !frames || (a.type === 'image' && (form.assetIds.length < 2 || form.assetIds.includes(a.id)));
    add('asset:' + a.id, a.name, a.type, a, visible);
  }
  return items;
}

export function imageMentionOptions(form, pictures, presets = [], limit = 4) {
  const items = mentionOptions({ videoPrompt: form }, pictures, presets.filter(p => p.type !== 'voice'));
  const reserved = form.promptIds || [];
  const available = form.assetIds.length + reserved.length < limit;
  const byId = new Map(presets.map(p => [p.id, p]));
  for (const item of items.values()) {
    if (item.preset) {
      item.visible = !item.asset && (available || reserved.includes(item.preset.id));
      continue;
    }
    const preset = byId.get(item.asset.promptId);
    if (preset) {
      item.attrs.kind = preset.type;
      item.attrs.label = preset.name + ' · ' + labels[preset.type] + (preset.name === item.name ? '' : ' · ' + item.name);
    }
    item.visible = available || form.assetIds.includes(item.asset.id);
  }
  return items;
}

// 待生成设定只在图片草稿内使用 Mixed 编号，生成后固定为实际素材版本。
export function resolveImageMentions(form, assets) {
  if (!form.promptIds?.length) return form;
  const ready = new Map();
  for (const a of assets) {
    if (a.type === 'image' && form.promptIds.includes(a.promptId) && (!ready.has(a.promptId) || a.currentVersion)) {
      ready.set(a.promptId, a.id);
    }
  }
  if (!ready.size) return form;
  const promptIds = form.promptIds.filter(id => !ready.has(id));
  const assetIds = new Set(form.assetIds);
  const prompt = form.prompt.replace(token, (text, n) => {
    const id = form.promptIds[Number(n) - 1];
    if (!id) return text;
    if (!ready.has(id)) return '{{ Mixed' + (promptIds.indexOf(id) + 1) + ' }}';
    assetIds.add(ready.get(id));
    return '@[' + ready.get(id) + ']';
  });
  return { ...form, prompt, promptIds, assetIds: [...assetIds] };
}

export function mentionAction({ asset, preset }, clip) {
  if (asset) return asset.type === 'audio' ? asset : { type: 'preview', asset };
  if (preset.type === 'voice') return { type: 'createAudio', voice: preset, initialPrompt: preset.prompt };
  return { type: 'createImage', clip, preset, initialPrompt: preset.prompt };
}

function withLegacyMentions(clip, items) {
  const keys = clip.promptIds || [];
  let text = clip.videoPrompt.prompt;
  // 旧项目只有设定列表时，按首次提及显示待生成对象，不主动改写项目。
  if (!text.includes('{{') && clip.videoPrompt.mode !== 'frames2video') {
    const tags = new Map();
    keys.forEach((id, i) => {
      const item = items.get('preset:' + id);
      if (!item || (item.asset && (!clip.videoPrompt.assetIds.includes(item.asset.id) ||
        text.includes('@[' + item.asset.id + ']')))) return;
      const name = item.name;
      tags.set(name, (tags.get(name) || '') + '{{ Mixed' + (i + 1) + ' }}');
    });
    text = markFirstMentions(text, tags).prompt;
  }
  return text;
}

export function promptDocument(clip, items) {
  const keys = clip.promptIds || [];
  const content = withLegacyMentions(clip, items).split('\n').map(line => {
    const nodes = [];
    let start = 0;
    for (const m of line.matchAll(token)) {
      const key = m[1] ? 'preset:' + keys[Number(m[1]) - 1] : 'asset:' + m[2];
      const item = items.get(key);
      if (!item) continue;
      if (m.index > start) nodes.push({ type: 'text', text: line.slice(start, m.index) });
      nodes.push({ type: 'mention', attrs: item.attrs });
      start = m.index + m[0].length;
    }
    if (start < line.length) nodes.push({ type: 'text', text: line.slice(start) });
    return { type: 'paragraph', content: nodes };
  });
  return { type: 'doc', content };
}

export function editPrompt(clip, doc, items, assets) {
  const before = clip.promptIds || [];
  const form = clip.videoPrompt;
  const ids = new Set();
  for (const block of doc.content) for (const node of block.content || []) {
    const key = node.attrs?.id;
    if (node.type === 'mention' && key?.startsWith('preset:') && items.has(key)) ids.add(key.slice(7));
  }
  // 删除最后一个提及才解除该设定。未写入正文的其他片段引用保持原样。
  const previous = new Set([...withLegacyMentions(clip, items).matchAll(token)].filter(m => m[1]).map(m => before[Number(m[1]) - 1]));
  const removed = new Set([...previous].filter(id => id && !ids.has(id)));
  const promptIds = [...new Set([...before.filter(id => !removed.has(id)), ...ids])];
  const prompt = doc.content.map(block => (block.content || []).map(node => {
    if (node.type === 'hardBreak') return '\n';
    if (node.type !== 'mention') return node.text || '';
    const key = node.attrs.id;
    if (!items.has(key)) return node.attrs.label || '';
    if (key.startsWith('asset:')) return '@[' + key.slice(6) + ']';
    return '{{ Mixed' + (promptIds.indexOf(key.slice(7)) + 1) + ' }}';
  }).join('')).join('\n');
  const videoPrompt = editVideoForm(form, { prompt }, assets);
  // 撤销删除或从同项目另一片段粘贴设定时，补回已有的真实引用。
  for (const id of ids) {
    const asset = items.get('preset:' + id).asset;
    if (asset && !previous.has(id) && !videoPrompt.assetIds.includes(asset.id) && form.mode !== 'frames2video') {
      videoPrompt.assetIds.push(asset.id);
      if (asset.type === 'audio') videoPrompt.enableSound = 'on';
    }
  }
  if (removed.size) videoPrompt.assetIds = videoPrompt.assetIds.filter(id =>
    prompt.includes('@[' + id + ']') || !removed.has(assets.find(a => a.id === id)?.promptId));
  return { videoPrompt, promptIds };
}

export function removeMention(clip, asset) {
  return clip.videoPrompt.prompt.replace(token, (text, index, id) => {
    if (id) return id === asset.id ? '' : text;
    return asset.promptId && clip.promptIds?.[Number(index) - 1] === asset.promptId ? '' : text;
  });
}
