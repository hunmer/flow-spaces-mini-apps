import { exportStatus } from './agentExport.js';
import { aspects, end, insert, remove, reorderClips, resize, resolution, videoModels, videoForm, qualities, videoDurations, uid } from './model.js';
import { imageModels, imageRatios, imageSizes } from './images.js';
import { batchPlan, imageDescription, prepareBatch } from './batch.js';
import { audioModels, audioInput, voiceDescription, voicePreset } from './audio.js';

function check(ok, message) {
  if (!ok) throw Error(message);
}
function clipAt(clips, id) {
  const clip = clips.find(c => c.id === id);
  check(clip, '找不到片段，请重新读取分镜');
  return clip;
}
function visual(assets, id) {
  check(assets.some(a => a.id === id && a.type !== 'audio'), '无效的画面素材 ' + id);
}

export function editClips(project, edits, busy, defaultModel) {
  check(Array.isArray(edits) && edits.length, '请指定编辑操作');
  let clips = project.clips;
  for (const edit of edits) {
    const { action, clipId, position } = edit;
    const adding = action === 'insert';
    const index = adding ? (position ?? clips.length + 1) - 1 : clips.indexOf(clipAt(clips, clipId));
    check(Number.isInteger(index) && index >= 0 && index <= clips.length, '插入位置无效');
    if (action === 'move') {
      check(Number.isInteger(position) && position >= 1 && position <= clips.length, '移动位置无效');
      clips = reorderClips(clips, clipId, position > index + 1 ? position : position - 1);
      continue;
    }
    check(adding || !busy.has(clipId), '片段有未结束的生成任务');
    if (action === 'remove') { clips = remove(clips, index); continue; }
    check(adding || action === 'update', '未知的编辑操作');
    if (adding) clips = insert({ ...project, clips }, index, defaultModel);
    if (edit.duration !== undefined) {
      check(Number.isFinite(edit.duration) && edit.duration >= .1, '时长最短 0.1 秒');
      clips = resize(clips, index, edit.duration);
    }
    const next = { ...clips[index] };
    for (const key of ['subtitle', 'imagePrompt', 'sourceId']) {
      if (edit[key] !== undefined) {
        check(typeof edit[key] === 'string', key + ' 必须是文本');
        next[key] = edit[key];
      }
    }
    if (edit.resolution !== undefined) next.resolution = resolution(edit.resolution);
    if (next.sourceId) visual(project.assets, next.sourceId);
    if (edit.videoPrompt) {
      const form = videoForm({ ...next.videoPrompt, ...edit.videoPrompt }, defaultModel);
      if (edit.videoPrompt.duration) form.manualDuration = true;
      check(Array.isArray(form.assetIds), '参考素材需为 ID 数组');
      form.assetIds = [...new Set(form.assetIds)];
      for (const match of form.prompt.matchAll(/@\[([^\]]+)\]/g)) {
        if (!form.assetIds.includes(match[1])) form.assetIds.push(match[1]);
      }
      for (const id of form.assetIds) {
        const asset = project.assets.find(a => a.id === id);
        check(asset, '无效的参考素材 ' + id);
        if (asset.type === 'audio') {
          check(form.mode !== 'frames2video', '首尾帧模式仅支持图片');
          form.enableSound = 'on';
        }
      }
      next.videoPrompt = form;
    }
    clips = clips.slice();
    clips[index] = next;
  }
  return clips;
}

async function imageModel(mode, requested, fallback) {
  const models = await imageModels(mode);
  check(!requested || models.includes(requested), '图片模型不可用，请查询 includeImageModels');
  return requested || (models.includes(fallback) ? fallback : models[0]);
}

export async function runTool(name, input, ui) {
  const { project, records, jobs, defaultModels, editor } = ui;
  const { boardId, clips, assets, title, notes, tracks, music } = project;
  const busy = new Set(jobs.map(j => j.clip));
  const total = end(clips.at(-1));
  if (name === 'get_storyboard') {
    const models = { defaults: defaultModels, videoModels, audioModels, aspects, qualities, videoDurations };
    if (input.includeImageModels) {
      for (const mode of ['text_to_image', 'image_to_image']) models[mode] = await imageModels(mode).catch(() => []);
    }
    return { editor, boardId, title, notes, tracks, resolution: project.resolution, musicId: music?.id,
      selection: ui.selection, time: ui.time, range: ui.range, total, clips, models,
      assets: assets.map(({ id, name, type, duration, resolution, promptId }) => ({ id, name, type, duration, resolution, ...(promptId && { promptId }) })),
      assetPrompts: project.assetPrompts,
      jobs: records.map(({ id, clip, kind, status, name, video, images, audio }) => ({
        id, clip, kind, status, name, resultIds: audio ? [audio.id] : video ? [video.id] : images?.map(a => a.id),
      })) };
  }
  check(editor === input.editor, '编辑器已切换，请重新读取分镜');
  if (name === 'get_export_status') {
    if (ui.exports.ready === null) throw Error('正在读取导出任务，请稍后再试');
    const result = exportStatus(ui.exports.jobs, boardId, input.jobId);
    if (ui.exports.error) result.warning = ui.exports.error;
    return result;
  }
  if (name === 'list_projects') return [...await ui.listProjects(),
    ...Array.from(ui.store.drafts.values(), p => ({ id: p.boardId, title: p.title, draft: true }))];
  check(!ui.blocked, '请先结束弹窗操作或等待当前提交完成');
  switch (name) {
    case 'import_assets': {
      check((input.path !== undefined) !== (input.paths !== undefined), '请提供 path 或 paths 其中一项');
      const paths = input.path !== undefined ? [input.path] : input.paths;
      check(Array.isArray(paths) && paths.length, '请提供本地素材路径');
      const items = await ui.importAssets(paths);
      const assets = items.map(({ id, name, type }) => ({ assetId: id, name, type }));
      return { boardId, ...(assets.length === 1 ? { assetId: assets[0].assetId } : {}), assets };
    }
    case 'export_video':
      return ui.exports.start(project, ui.range, input);
    case 'create_project': {
      check(input.title?.trim(), '请填写项目名');
      const rows = (input.clips || []).map(({ duration = 5, subtitle, imagePrompt, prompt }) => ({ duration, subtitle, imagePrompt, prompt }));
      const created = await ui.importProject({ title: input.title, notes: input.notes, resolution: input.resolution, clips: rows });
      return { boardId: created, message: '已新建，请重新读取分镜' };
    }
    case 'open_project':
      check(input.boardId, '请指定项目 ID');
      if (input.boardId !== boardId) await ui.chooseProject(input.boardId);
      return { boardId: input.boardId, message: '请重新读取分镜' };
    case 'update_project': {
      const patch = {};
      for (const key of ['title', 'notes']) if (typeof input[key] === 'string') patch[key] = input[key];
      if (input.resolution !== undefined) patch.resolution = resolution(input.resolution);
      if (input.tracks) {
        patch.tracks = { ...tracks };
        for (const key of Object.keys(tracks)) if (typeof input.tracks[key] === 'boolean') patch.tracks[key] = input.tracks[key];
      }
      if (input.musicId !== undefined) {
        patch.music = input.musicId === '' ? null : assets.find(a => a.id === input.musicId && a.type === 'audio');
        check(patch.music !== undefined, '找不到配乐');
      }
      ui.update(patch);
      return { ok: true };
    }
    case 'edit_timeline': {
      const next = editClips(project, input.edits, busy, defaultModels.video);
      ui.pause();
      ui.update({ clips: next });
      return { total: end(next.at(-1)), clipIds: next.map(c => c.id) };
    }
    case 'timeline_control': {
      const { action, time, start, stop } = input;
      if (action === 'select') ui.select(clipAt(clips, input.clipId));
      else if (action === 'seek') {
        check(Number.isFinite(time) && time >= 0 && time <= total, '播放位置越界');
        ui.seek(time);
      } else if (action === 'range') {
        check(Number.isFinite(start) && Number.isFinite(stop) && start >= 0 && start < stop && stop <= total, '选区越界');
        ui.setMarks({ start, stop });
      } else if (action === 'clearRange') ui.setMarks({});
      else if (action === 'undo' || action === 'redo') ui.move(action);
      else throw Error('未知的时间线操作');
      return { ok: true };
    }
    case 'generate_audio': {
      const voice = voicePreset(project, input.speakerId);
      const form = audioInput({ ...input, prompt: input.prompt ?? voice?.prompt, voicePrompt: input.voicePrompt ?? voiceDescription(voice?.description) });
      const jobId = await ui.submitAudio(voice ? { ...form, speakerId: voice.id } : form);
      return { submitted: true, jobId };
    }
    case 'generate_image': {
      const clip = input.clipId ? clipAt(clips, input.clipId) : null;
      const assetIds = input.assetIds ?? [];
      check(assetIds.length <= 4, '请最多选择四张参考图');
      check(Array.isArray(assetIds) && input.prompt?.trim(), '请检查图片提示词和引用');
      const mode = assetIds.length ? 'image_to_image' : 'text_to_image';
      const model = await imageModel(mode, input.model, defaultModels.image);
      const [w, h] = (clip || project).resolution.split('x').map(Number);
      const ratio = input.ratio || (w === h ? '1:1' : w > h ? '16:9' : '9:16');
      check(imageRatios(mode, model).includes(ratio), '图片比例不可用');
      const sizes = imageSizes(model);
      check(!input.resolution || sizes.includes(input.resolution), '图片尺寸可选 ' + sizes.join('、'));
      const jobId = await ui.submitImage({ ...input, mode, assetIds, model, ratio, resolution: input.resolution || sizes[0] }, clip);
      return { submitted: true, jobId };
    }
    case 'generate_video': {
      const { clipIds, withImages = false } = input;
      check(typeof withImages === 'boolean', 'withImages 必须是布尔值');
      check(Array.isArray(clipIds) && clipIds.length, '请选择片段');
      const prompts = {};
      for (const id of clipIds) {
        const clip = clipAt(clips, id);
        check(!busy.has(id), '片段已有生成任务');
        prompts[id] = imageDescription(clip, assets);
      }
      const model = withImages ? await imageModel('text_to_image', input.imageModel, defaultModels.image) : '';
      const rows = batchPlan(project, clipIds, { action: withImages ? 'both' : 'video', mode: 'text_to_image', model, prompts, resolution: '1k' });
      const items = await prepareBatch(rows, assets, () => {});
      const batchId = uid();
      await ui.submitBatch(batchId, items);
      return { submitted: true, batchId, count: items.length };
    }
    case 'control_generation': {
      const job = records.find(j => j.id === input.jobId);
      check(job, '找不到任务');
      const state = await ui.control(input.action, [job.id]);
      return { jobId: job.id, status: state.jobs.find(j => j.id === job.id)?.status };
    }
    default: throw Error('未知的分镜工具');
  }
}
