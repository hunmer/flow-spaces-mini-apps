import { aspects, generation, number } from './model.js';
import { prepareImage, prepareVideo, upload } from './media.js';
import { imageInput, presetFields } from './images.js';
import { boardSlots } from './shotBoard.js';
import { distinct, fixedStory, planImages } from './story.js';
import { boardImageReferences, fillBoardInput, storyFile } from './storyCanvas.js';
import { audioInput, voiceDescription } from './audio.js';

export const presetKey = p => p.clip ? 'clip-' + p.clip.id : 'preset-' + p.id;

// 队列按提交顺序追加。只显示同一素材最近一次生成的失败，片段视频不代表参考图。
export function presetFailures(records) {
  const failed = new Map();
  for (const job of records) {
    if (job.kind !== 'image' && job.kind !== 'audio') continue;
    if (!job.promptId && !(job.kind === 'image' && job.clip)) continue;
    const key = job.promptId ? 'preset-' + job.promptId : 'clip-' + job.clip;
    if (job.status === 'failed') failed.set(key, job);
    else failed.delete(key);
  }
  return failed;
}
export const presetJob = (p, jobs) => jobs.find(j => p.clip ? j.clip === p.clip.id : j.promptId === p.id);

export function presetBatch(presets, { model, voiceModel, voiceIds, voicePrompts }) {
  return presets.map(p => {
    if (p.type === 'voice') {
      return { promptId: p.id, name: p.name, audio: audioInput({
        prompt: p.prompt, speakerId: p.id, voicePrompt: voicePrompts?.get(p.id) ?? voiceDescription(p.description),
        model: voiceModel, voiceId: voiceIds.get(p.id),
      }) };
    }
    const fields = presetFields(p);
    if (p.clip) fields.ratio = aspectFor(p.clip);
    return { promptId: p.id, clip: p.clip?.id, name: p.name,
      image: { mode: 'text_to_image', input: imageInput({ ...fields, model }) } };
  });
}

export function batchOptions({ clips, assets }, jobs) {
  const busy = new Set(jobs.map(job => job.clip));
  const videos = new Set(assets.filter(a => a.type === 'video').map(a => a.id));
  const available = clips.filter(c => !busy.has(c.id));
  return { busy, available: available.map(c => c.id),
    missing: available.filter(c => !videos.has(c.sourceId)).map(c => c.id) };
}

export function gridPlan(project, clip, jobs) {
  const { assets, assetPrompts } = project;
  if (jobs.some(j => j.clip === clip.id || j.story?.clipId === clip.id || j.shot?.clipId === clip.id))
    return { skip: '已有任务进行中' };
  const slots = boardSlots(clip, assets);
  if (!slots.length) return { skip: '未识别到镜头' };
  const board = fixedStory(clip, project, slots);
  const missing = planImages(board, [], null, assets).filter(p => !p.skip);
  if (!missing.length) return { skip: '所有镜头已有图或已锁定' };
  if (board.cells.some(c => c.locked && !c.selected && !c.candidates.length)) return { skip: '锁定镜头缺少图片' };
  const targets = missing.map(p => p.cell.id);
  const refs = boardImageReferences(board.cells, targets, clip, slots, assets, assetPrompts);
  if (refs.promptIds.length) return { skip: '请先生成引用的设定图' };
  // 整板底图占第一张，其余三张与整板提示词中的对象引用顺序一致。
  const ids = (refs.objectImageIds.length ? refs.objectImageIds : distinct(missing.flatMap(p => p.refs))).slice(0, 3);
  return { board, targets, cells: refs.cells, ids };
}

export async function prepareGrids(project, selected, plans, model, progress) {
  const items = [];
  for (const [i, clip] of project.clips.entries()) {
    if (!selected.includes(clip.id)) continue;
    const name = '片段 ' + number(i);
    progress(name);
    const { board, targets, cells, ids } = plans.get(clip.id);
    try {
      const base = await storyFile(board, project.assets, targets);
      const { prompt, ratio } = fillBoardInput(base, cells, targets);
      const grid = await upload(base.file);
      const mode = 'image_to_image';
      const form = { mode, model, prompt, ratio, assetIds: [grid.id, ...ids] };
      const input = await prepareImage(form, [grid, ...project.assets]);
      const story = { type: 'grid', autoSplit: true, clipId: clip.id, script: clip.videoPrompt.prompt,
        revision: board.revision, token: board.token, targets, cells: board.cells, layout: base.layout,
        ratio: board.ratio, prompt, refs: ids, options: { model, ratio, resolution: input.size } };
      items.push({ clip: clip.id, name, image: { mode, refs: ids, input, story } });
    } catch (e) { throw Error(name + ' · ' + e.message); }
  }
  return items;
}

export function imageDescription(clip, assets) {
  return clip.imagePrompt || clip.videoPrompt.prompt.replace(/@\[([^\]]+)\]/g,
    (_, id) => assets.find(a => a.id === id)?.name || id) || clip.subtitle;
}

function aspectFor(clip) {
  if (clip.videoPrompt.aspect) return clip.videoPrompt.aspect;
  const [w, h] = clip.resolution.split('x').map(Number);
  const distance = value => {
    const [x, y] = value.split(':').map(Number);
    return Math.abs(w / h - x / y);
  };
  return aspects.reduce((a, b) => distance(a) <= distance(b) ? a : b);
}

// 先校验全部片段，再准备上传，最后一次性提交到后台。
export function batchPlan(project, selected, { action, mode, model, resolution, prompts }) {
  const rows = [];
  const picked = new Set(selected);
  const byId = new Map(project.assets.map(a => [a.id, a]));
  project.clips.forEach((clip, i) => {
    if (!picked.has(clip.id)) return;
    const name = '片段 ' + number(i);
    const row = { clip, name };
    if (action !== 'video') {
      const prompt = prompts[clip.id]?.trim();
      if (!prompt) throw Error(name + ' 缺少参考图提示词');
      const refs = mode === 'image_to_image' ? clip.videoPrompt.assetIds
        .filter(id => byId.get(id)?.type === 'image') : [];
      if (mode === 'image_to_image' && (!refs.length || refs.length > 4)) {
        throw Error(name + ' 图生图需 1 至 4 张参考图片，请调整素材或改用文生图');
      }
      row.form = { prompt, mode, model, resolution, ratio: aspectFor(clip), assetIds: refs };
    }
    if (action !== 'image') {
      if (row.form && clip.videoPrompt.mode === 'frames2video') throw Error(name + ' 已使用首尾帧，请选择「仅生成视频」');
      if (!clip.videoPrompt.prompt.trim()) throw Error(name + ' 缺少视频提示词');
      try { generation(clip, byId); }
      catch (e) { throw Error(name + ' · ' + e.message); }
      row.video = true;
    }
    rows.push(row);
  });
  if (!rows.length) throw Error('请至少选择一个片段');
  return rows;
}

export async function prepareBatch(rows, assets, progress) {
  const items = [];
  const byId = new Map(assets.map(a => [a.id, a]));
  for (const { clip, name, form, video } of rows) {
    progress(name);
    const item = { clip: clip.id, sourceId: clip.sourceId, name };
    try {
      if (form) item.image = { mode: form.mode, refs: form.assetIds, input: await prepareImage(form, assets) };
      if (video) item.video = { refs: clip.videoPrompt.assetIds, videoPrompt: clip.videoPrompt, input: await prepareVideo(clip, byId) };
    } catch (e) { throw Error(name + ' · ' + e.message); }
    items.push(item);
  }
  return items;
}
