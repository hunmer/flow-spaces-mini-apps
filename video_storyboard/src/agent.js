import { shotObjects } from './shotObjects.js';
import { bindShots } from './shotBoard.js';
import { requireIds, jobAt, jobInfo, controlJobs } from './agentQueue.js';
import { fillEmptySubtitles, shotImageDraft, shotPreviews } from './shotTimes.js';
import { archiveAssets, downloadAssets } from './media.js';
import { generationForm, generationOptions, aspects, end, insert, remove, reorderClips, resize, resolution, videoModels, videoForm, qualities, videoDurations, uid,
  assignImage, assignVoice, assetGeneration, canvasAspects, clipVideoHistory, libraryByType, normalizePresets, normalizeShotImages,
  regenerateVideo, regenerationTarget, setCurrentVersion, versionGroups, versionRoot } from './model.js';
import { exportStatus } from './agentExport.js';
import { coverHistory, imageModels, imageRatios, imageSizes } from './images.js';
import { batchOptions, presetBatch, presetJob, batchPlan, imageDescription, prepareBatch } from './batch.js';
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

function assetAt(assets, id) {
  const asset = assets.find(a => a.id === id);
  check(asset, '找不到素材 ' + id);
  return asset;
}

function coverInfo(ui) {
  const { versions, currentId } = coverHistory(ui.coverVersion, ui.records, ui.project);
  return { currentId, imageIds: versions.map(a => a.id) };
}

function versionInfo(assets, assetId) {
  const groups = versionGroups(assets);
  const root = assetId === undefined ? undefined : versionRoot(assetAt(assets, assetId));
  for (const asset of assets) {
    const group = groups.get(versionRoot(asset));
    (group.assetIds ??= []).push(asset.id);
  }
  return root ? [groups.get(root)] : [...groups.values()];
}

function markValue(mark) {
  if (mark?.color === '') return undefined;
  check(/^#[0-9a-f]{6}$/i.test(mark?.color), '标记颜色需为 #RRGGBB');
  return { color: mark.color, note: String(mark.note ?? '') };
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
    if (edit.mark !== undefined) next.mark = markValue(edit.mark);
    if (edit.shotImages !== undefined) next.shotImages = normalizeShotImages(edit.shotImages, new Map(project.assets.map(a => [a.id, a])));
    if (edit.promptIds !== undefined) {
      check(Array.isArray(edit.promptIds) && edit.promptIds.every(id => project.assetPrompts?.some(p => p.id === id)), '无效的设定 ID');
      next.promptIds = [...new Set(edit.promptIds)];
    }
    if (edit.resolution !== undefined) next.resolution = resolution(edit.resolution);
    if (next.sourceId) visual(project.assets, next.sourceId);
    if (edit.videoPrompt) {
      if (edit.videoPrompt.model) check(videoModels.includes(edit.videoPrompt.model), '视频模型未开放');
      if (edit.videoPrompt.quality) check(qualities.includes(String(edit.videoPrompt.quality)), '视频清晰度未开放');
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
  const { project, records, jobs = [], defaultModels, editor } = ui;
  if (!project) {
    if (name === 'get_storyboard') return { editor, boardId: null, message: '暂无打开的项目，可新建、从 JSON 创建或打开历史项目' };
    check(['create_project', 'create_project_from_json', 'list_projects', 'open_project'].includes(name), '请先新建或打开项目');
  }
  const { boardId, clips, assets, title, notes, tracks, music } = project || { clips: [], assets: [] };
  const busy = new Set(jobs.map(j => j.clip));
  const total = end(clips.at(-1));
  if (name === 'get_storyboard') {
    const models = { defaults: defaultModels, imageSizes: generationOptions?.imageSizes, videoModels, audioModels, aspects, qualities, videoDurations };
    if (input.includeImageModels) {
      for (const mode of ['text_to_image', 'image_to_image']) models[mode] = await imageModels(mode).catch(() => []);
    }
    return { editor, boardId, title, notes, tracks, resolution: project.resolution, musicId: music?.id,
      exportAspect: project.exportAspect || '', frameFit: project.frameFit || 'contain', canvasAspects,
      cover: coverInfo(ui), versions: versionInfo(assets), playing: ui.playing,
      selection: ui.selection, time: ui.time, range: ui.range, total, clips, models,
      shotSlots: clips.flatMap(c => shotPreviews(c.videoPrompt.prompt, c.shotImages, assets).map(s => ({
        ...shotObjects(c, s.body, assets), clipId: c.id, label: s.label, time: s.start, end: s.end, outputIds: s.items.map(item => item.asset.id) }))),
      assets: assets.map(({ id, name, type, duration, resolution, promptId }) => ({ id, name, type, duration, resolution, ...(promptId && { promptId }) })),
      assetPrompts: project.assetPrompts,
      jobs: records.map(jobInfo) };
  }
  check(editor === input.editor, '编辑器已切换，请重新读取分镜');
  if (name === 'get_generation_status') {
    const selected = records.filter(j => (input.jobId === undefined || j.id === input.jobId)
      && (input.batchId === undefined || j.batchId === input.batchId));
    return { boardId, jobs: selected.map(jobInfo) };
  }
  if (name === 'list_asset_versions') {
    const clip = input.clipId && clipAt(clips, input.clipId);
    return { versions: versionInfo(assets, input.assetId), ...(clip && { sourceId: clip.sourceId,
      videoIds: clipVideoHistory(assets, clip.id).map(a => a.id) }) };
  }
  if (name === 'get_usage_stats') {
    const { start = 0, end = Date.now() + 1 } = input;
    check(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && start < end, '无效统计区间');
    const { counts, cost, unknown } = await ui.getStats({ start, end });
    return { start, end, counts, cost, unknown };
  }
  if (name === 'get_export_status') {
    if (ui.exports.ready === null) throw Error('正在读取导出任务，请稍后再试');
    const result = exportStatus(ui.exports.jobs, boardId, input.jobId);
    if (ui.exports.error) result.warning = ui.exports.error;
    return result;
  }
  if (name === 'list_projects') return [...await ui.listProjects(),
    ...Array.from(ui.store.drafts.values(), p => ({ id: p.boardId, title: p.title, draft: true }))];
  check(!ui.blocked, '请等待当前提交或切换完成');
  const creating = name === 'create_project_from_json' || name === 'create_project';
  const addingShots = ui.modal?.type === 'shotBoard' && ui.modal.mode === 'edit' && name === 'import_shot_images';
  if (ui.modal && !addingShots) {
    check(ui.modal === 'history' && creating && ui.runInHistory, '请先结束弹窗操作或等待当前提交完成');
  }
  const createProject = raw => ui.modal ? ui.runInHistory(() => ui.importProject(raw)) : ui.importProject(raw);
  for (const key of ['dryRun', 'missingOnly', 'referencedOnly', 'clipVideo', 'after']) {
    if (input[key] !== undefined) check(typeof input[key] === 'boolean', key + ' 必须是布尔值');
  }
  switch (name) {
    case 'manage_presets': {
      check(Array.isArray(input.presets) && input.presets.length, '请提供设定');
      const presets = normalizePresets(input.presets);
      const map = new Map(project.assetPrompts?.map(p => [p.id, p]));
      for (const preset of presets) {
        check(!map.has(preset.id) || map.get(preset.id).type === preset.type, '不能修改设定类型');
        check(!presetJob(preset, jobs), '设定正在生成');
        map.set(preset.id, preset);
      }
      ui.update({ assetPrompts: [...map.values()] });
      return { promptIds: presets.map(p => p.id) };
    }
    case 'assign_image': {
      const { assetId, promptId } = input;
      check(!jobs.some(j => j.promptId === promptId), '设定正在生成');
      const patch = assignImage(project, assetId, promptId);
      ui.update(patch);
      const clipIds = patch.clips.filter(c => c.videoPrompt.mode !== 'frames2video' &&
        c.promptIds?.includes(promptId) && c.videoPrompt.assetIds.includes(assetId)).map(c => c.id);
      return { ok: true, assetId, promptId, clipIds };
    }
    case 'assign_voice':
      ui.update(assignVoice(project, input.assetId, input.speakerId));
      return { ok: true };
    case 'set_asset_version': {
      const asset = assetAt(assets, input.assetId);
      const clip = input.clipId && clipAt(clips, input.clipId);
      check(!clip || !busy.has(clip.id), '片段正在生成');
      if (input.clipVideo) {
        check(clip && clipVideoHistory(assets, clip.id).includes(asset), '找不到对应片段历史成片');
        ui.update({ clips: clips.map(c => c === clip ? { ...c, sourceId: asset.id } : c) });
      } else ui.update(setCurrentVersion(project, asset, clip));
      return { assetId: asset.id };
    }
    case 'fill_subtitles': {
      const selected = input.clipIds === undefined ? clips : requireIds(input.clipIds).map(id => clipAt(clips, id));
      const filled = fillEmptySubtitles(selected);
      const changed = new Map(filled.filter((c, i) => c !== selected[i]).map(c => [c.id, c]));
      if (changed.size) ui.update({ clips: clips.map(c => changed.get(c.id) || c) });
      return { clipIds: [...changed.keys()] };
    }
    case 'set_project_cover':
      check(coverInfo(ui).imageIds.includes(input.imageId), '找不到封面版本');
      await ui.saveCover({ imageId: input.imageId });
      return { imageId: input.imageId };
    case 'export_assets': {
      const items = archiveAssets(project, input.referencedOnly);
      check(items.length, '没有可导出的素材');
      await downloadAssets(items, () => {}, project.title, project);
      return { downloadRequested: true, count: items.length };
    }
    case 'import_shot_images': {
      const shots = input.shots;
      check(Array.isArray(shots) && shots.length, '请提供分镜图片');
      // A/B 可以共用同一源镜头。旧调用不带组别时仍要求一次合并传完。
      const grouped = new Map();
      for (const [index, shot] of shots.entries()) {
        const { clipId, time, group } = shot;
        const key = JSON.stringify([clipId, time]);
        const entry = grouped.get(key) || { clipId, time, indexes: [] };
        check(!entry.indexes.length || (group && entry.indexes.every(i => shots[i].group && shots[i].group !== group)),
          '同一镜头的候选图请合并传入');
        entry.indexes.push(index);
        grouped.set(key, entry);
      }
      bindShots(project, [...grouped.values()].map(({ clipId, time }) => ({ clipId, time, outputIds: [] })), jobs);
      const paths = [], keys = [];
      const positions = [];
      for (const shot of shots) {
        check(Array.isArray(shot.paths) && shot.paths.length && shot.paths.every(p => typeof p === 'string' && /\.(png|jpe?g|gif|webp|bmp|ico)$/i.test(p)), '请提供分镜图片路径');
        const list = [];
        for (const [i,path] of shot.paths.entries()) {
          const identity = [shot.clipId,shot.time,shot.group,shot.taskId,shot.taskId ? shot.candidateNumbers?.[i] ?? i+1 : path];
          const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(identity)));
          const key = Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
          const existing = assets.find(a => a.shotKey === key);
          if (!existing && !keys.includes(key)) { paths.push(path); keys.push(key); }
          list.push({id:existing?.id,index:keys.indexOf(key)});
        }
        positions.push(list);
      }
      const bindings = items => {
        items.forEach((a,i) => { a.shotKey=keys[i]; });
        return [...grouped.values()].map(({ clipId, time, indexes }) => ({
          clipId, time, outputIds: [...new Set(indexes.flatMap(i => positions[i].map(p => p.id || items[p.index].id)))],
        }));
      };
      const items = paths.length ? await ui.importAssets(paths,bindings) : [];
      if (!paths.length) {
        const entries = bindings(items).filter(entry => {
          const clip = clips.find(c => c.id === entry.clipId);
          const slot = shotPreviews(clip.videoPrompt.prompt, clip.shotImages, assets).find(s => s.start === entry.time);
          return entry.outputIds.some(id => !slot.items.some(item => item.asset.id === id));
        });
        if (entries.length) ui.update({ clips: bindShots(project, entries, jobs) });
      }
      return {boardId, shots:bindings(items)};
    }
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
    case 'create_project_from_json': {
      let raw = input.json;
      if (typeof raw === 'string') {
        try { raw = JSON.parse(raw.trim()); }
        catch { throw Error('分镜 JSON 格式错误，请检查内容'); }
      }
      check(raw && typeof raw === 'object' && !Array.isArray(raw), '请提供分镜 JSON 对象或文本');
      const created = await createProject(raw);
      return { boardId: created, message: '已从 JSON 新建项目，请重新读取分镜' };
    }
    case 'create_project': {
      check(input.title?.trim(), '请填写项目名');
      const rows = (input.clips || []).map(({ duration = 5, subtitle, imagePrompt, shotImages, prompt, videoPrompt, sourceId, promptIds, resolution, mark }) =>
        ({ duration, subtitle, imagePrompt, shotImages, prompt, videoPrompt, sourceId, promptIds, resolution, mark: mark && markValue(mark) }));
      const selected = (input.assetIds || []).map(id => assetAt(assets, id));
      const created = await createProject({ title: input.title, notes: input.notes, resolution: input.resolution,
        assetPrompts: input.assetPrompts, assets: selected, clips: rows });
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
      if (input.exportAspect !== undefined) {
        check(['', ...canvasAspects].includes(input.exportAspect), '无效的导出比例');
        patch.exportAspect = input.exportAspect;
      }
      if (input.frameFit !== undefined) {
        check(['contain','cover'].includes(input.frameFit), '无效的画面适配方式');
        patch.frameFit = input.frameFit;
      }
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
    case 'set_shot_image':
    case 'generate_shot_image': {
      const clip = clipAt(clips, input.clipId);
      const slot = shotPreviews(clip.videoPrompt.prompt, clip.shotImages, assets).find(s => s.start === input.time);
      check(slot, '请根据 shotSlots 指定镜头的段内起始秒数');
      check(!jobs.some(j => j.shot?.clipId === clip.id && j.shot.time >= slot.start && j.shot.time < slot.end), '该分镜图已在队列中');
      const draft = shotImageDraft(clip, slot, assets, project.assetPrompts);
      const [row] = normalizeShotImages([{ time: draft.time, name: input.name ?? draft.name,
        form: { ...(name === 'generate_shot_image' ? draft.form : slot.row?.form || draft.form), ...input.form },
        outputIds: input.outputIds ?? slot.row?.outputIds }], new Map(assets.map(a => [a.id, a])));
      check(row.form.assetIds.length <= 4, '请最多选择四张参考图');
      if (name === 'generate_shot_image') {
        check(row.form.assetIds.length, '分镜图需要参考图片');
        return generateSingle(name, { ...row.form, clipId: clip.id, dryRun: input.dryRun }, ui, row);
      }
      const rows = clip.shotImages || [];
      const shotImages = slot.row ? rows.map(r => r === slot.row ? row : r) : [...rows, row];
      ui.update({ clips: clips.map(c => c === clip ? { ...clip, shotImages } : c) });
      return { submitted: false, clipId: clip.id, shotImage: row };
    }
    case 'edit_timeline': {
      const next = editClips(project, input.edits, busy, defaultModels.video);
      ui.pause();
      ui.update({ clips: next });
      return { total: end(next.at(-1)), clipIds: next.map(c => c.id) };
    }
    case 'timeline_control': {
      const { action, time, start, stop } = input;
      if (action === 'select' && input.clipIds !== undefined) {
        check(input.clipId === undefined, '请提供 clipId 或 clipIds 其中一项');
        ui.selectMany(requireIds(input.clipIds).map(id => clipAt(clips, id).id));
      } else if (action === 'select') ui.select(clipAt(clips, input.clipId));
      else if (action === 'play') ui.play();
      else if (action === 'pause') ui.pause();
      else if (action === 'unfinished') {
        const [id] = batchOptions(project, jobs).missing;
        check(id, '没有待补视频的空闲片段');
        ui.select(clipAt(clips, id));
        return { clipId: id };
      }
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
    case 'reorder_generation': {
      const root = id => jobAt(records, id).dependsOn || id;
      await ui.reorder(root(input.jobId), input.targetId && root(input.targetId), !!input.after);
      return { ok: true };
    }
    case 'query_generation':
      return controlJobs('query', { jobId: input.jobId }, ui);
    case 'control_generation':
      return controlJobs(input.action, input, ui);
    case 'edit_video_segment': {
      const clip = clipAt(clips, input.clipId);
      const { start, stop, note, model = generationForm(clip.videoPrompt).model } = input;
      check(!busy.has(clip.id) && assetAt(assets, clip.sourceId).type === 'video', '请指定空闲的视频片段');
      check(Number.isFinite(start) && Number.isFinite(stop) && start >= 0 && stop <= clip.duration && start < stop &&
        note?.trim() && videoModels.includes(model), '请检查区间、修改意见与模型');
      const jobId = await ui.submitEdit(clip, { start, stop, note: note.trim(), model, duration: clip.duration });
      return { submitted: true, jobId };
    }
    case 'apply_video_edit': {
      const job = jobAt(records, input.jobId);
      check(job.edit && job.status === 'completed' && job.video, '需要已完成的修改任务');
      const clip = clipAt(clips, job.clip);
      check(!busy.has(clip.id) && clip.sourceId === job.sourceId && clip.duration === job.edit.duration, '片段忙碌或原片已改变');
      return { assetId: await ui.mergeEdit(job, clip) };
    }
    case 'generate_presets':
      return generatePresets(input, ui);
    case 'generate_video':
      check(input.withImages === undefined || typeof input.withImages === 'boolean', 'withImages 必须是布尔值');
      return generateBatch(input.withImages ? 'both' : 'video', input, ui);
    case 'generate_batch':
      return generateBatch(input.action, input, ui);
    case 'generate_audio':
    case 'generate_cover':
    case 'generate_image':
    case 'regenerate_asset':
      return generateSingle(name, input, ui);
    default: throw Error('未知的分镜工具');
  }
}

async function generatePresets(input, ui) {
  const pending = libraryByType(ui.project, '', { status: 'pending' }).pending;
  const presets = requireIds(input.promptIds).map(id => {
    const preset = pending.find(p => !p.clip && p.id === id);
    check(preset && !presetJob(preset, ui.jobs), '设定不存在、已生成或已入队 ' + id);
    return preset;
  });
  const voiceIds = new Map(), voicePrompts = new Map();
  for (const { speakerId, voiceId, voicePrompt } of input.voices || []) {
    check(presets.some(p => p.id === speakerId && p.type === 'voice') && !voiceIds.has(speakerId), '无效或重复的发音人');
    voiceIds.set(speakerId, voiceId);
    voicePrompts.set(speakerId, voicePrompt);
  }
  const model = presets.some(p => p.type !== 'voice')
    ? await imageModel('text_to_image', input.imageModel, ui.defaultModels.image) : '';
  const items = presetBatch(presets, { model, voiceModel: input.voiceModel, voiceIds, voicePrompts });
  return submitPlan(ui, input.dryRun, items, false);
}

async function submitPlan(ui, dryRun, items, selectClips) {
  const plan = { count: items.length, taskCount: items.reduce((sum, i) => sum + (i.image && i.video ? 2 : 1), 0),
    ids: items.map(i => i.promptId || i.clip) };
  if (dryRun || !items.length) return { submitted: false, ...plan };
  const batchId = uid();
  await ui.submitBatch(batchId, items, selectClips);
  return { submitted: true, batchId, ...plan };
}

async function generateBatch(action, input, ui) {
  const { project, jobs, defaultModels } = ui;
  const { assets, clips } = project;
  check(['image', 'video', 'both'].includes(action), '请选择生成类型');
  check(!input.missingOnly || action !== 'image', '仅补缺视频不适用于单独生图');
  const { busy, missing } = batchOptions(project, jobs);
  const selected = requireIds(input.clipIds).map(id => clipAt(clips, id)).filter(c =>
    (!input.missingOnly || missing.includes(c.id)) && (action === 'image' || !ui.boardClips || ui.boardClips.has(c.id)));
  if (!selected.length) return submitPlan(ui, input.dryRun, [], true);
  const prompts = Object.create(null);
  for (const clip of selected) {
    check(!busy.has(clip.id), '片段已有生成任务');
    prompts[clip.id] = imageDescription(clip, assets);
  }
  const { imageMode: mode = 'text_to_image' } = input;
  check(['text_to_image','image_to_image'].includes(mode), '无效图片模式');
  const model = action === 'video' ? '' : await imageModel(mode, input.imageModel, defaultModels.image);
  const resolution = input.resolution || (model && imageSizes(model)[0]);
  if (model) check(imageSizes(model).includes(resolution), '无效的图片尺寸');
  const rows = batchPlan(project, selected.map(c => c.id), { action, mode, model, resolution, prompts });
  // 预检不调用 prepareBatch，避免上传参考素材。
  if (input.dryRun) return submitPlan(ui, true, rows.map(r => ({ clip: r.clip.id, image: r.form, video: r.video })), true);
  return submitPlan(ui, false, await prepareBatch(rows, assets, () => {}), true);
}

async function generateSingle(name, input, ui, shot) {
  const { project, records, defaultModels, jobs } = ui;
  const { clips, assets } = project;
  const asset = name === 'regenerate_asset' ? assetAt(assets, input.assetId) : null;
  const clip = input.clipId === undefined ? undefined : clipAt(clips, input.clipId);
  const target = asset && regenerationTarget(asset, clip, assets);
  const previous = asset && records.find(j => j.audio?.id === asset.id || j.images?.some(a => a.id === (asset.imageVersion || asset.id)));
  const { preset, initialPrompt } = asset ? assetGeneration(asset, project.assetPrompts) : {};
  if (asset) {
    check(!jobs.some(j => j.referenceTarget?.assetId === asset.id || j.regenerateId === asset.id), '素材正在重新生成');
    check(!clip || !jobs.some(j => j.clip === clip.id), '片段正在生成');
  }
  if (asset?.type === 'video') {
    check(asset.videoPrompt, '原视频没有生成参数');
    const video = regenerateVideo(asset, project);
    if (input.assetIds !== undefined) {
      check(Array.isArray(input.assetIds) && input.assetIds.every(id => assets.some(a => a.id === id)), '视频引用素材不存在');
    }
    if (input.model) check(videoModels.includes(input.model), '视频模型未开放');
    const form = generationForm(video.videoPrompt);
    video.videoPrompt = videoForm({ ...form, model: input.model ?? form.model,
      prompt: input.prompt ?? form.prompt, assetIds: input.assetIds ?? form.assetIds });
    check(video.videoPrompt.prompt.trim(), '缺少视频提示词');
    const jobId = await ui.submitVideo(video, undefined, target);
    return { submitted: true, jobId };
  }
  if (name === 'generate_audio' || asset?.type === 'audio') {
    const voice = asset ? preset : voicePreset(project, input.speakerId);
    const savedModel = previous?.usage?.model;
    const plugin = input.plugin ?? previous?.settings?.plugin ?? (asset && savedModel
      ? Object.keys(audioModels).find(key => audioModels[key].includes(savedModel)) : undefined);
    const model = input.model ?? (input.plugin ? undefined : savedModel || undefined);
    const form = audioInput({ plugin, model, voiceId: input.voiceId ?? previous?.settings?.voiceId,
      speakerId: voice?.id, prompt: input.prompt ?? initialPrompt ?? voice?.prompt,
      voicePrompt: input.voicePrompt ?? asset?.voicePrompt ?? voiceDescription(voice?.description) });
    const jobId = await ui.submitAudio(voice ? { ...form, speakerId: voice.id } : form, target || undefined);
    return { submitted: true, jobId };
  }
  const cover = name === 'generate_cover';
  const promptId = asset ? preset?.id : input.promptId;
  if (promptId !== undefined) {
    check((asset || !clip) && project.assetPrompts?.some(p => p.id === promptId && p.type !== 'voice'), '请指定有效图片设定，不能同时指定片段');
    check(!jobs.some(j => j.promptId === promptId), '设定正在生成');
  }
  const assetIds = input.assetIds ?? previous?.refs ?? [];
  const prompt = input.prompt ?? initialPrompt;
  check(Array.isArray(assetIds) && assetIds.length <= 4 && assetIds.every(id => assetAt(assets, id).type === 'image'), '请最多选择四张参考图');
  check(prompt?.trim(), '请检查图片提示词');
  const mode = assetIds.length ? 'image_to_image' : 'text_to_image';
  const savedModel = previous?.usage?.model;
  const model = await imageModel(mode, input.model, savedModel || defaultModels.image);
  const [w, h] = (clip || project).resolution.split('x').map(Number);
  const ratio = input.ratio || previous?.settings?.aspect || (cover ? '3:4' : w === h ? '1:1' : w > h ? '16:9' : '9:16');
  check(imageRatios(mode, model).includes(ratio), '图片比例不可用');
  const sizes = imageSizes(model);
  const resolution = input.resolution || (sizes.includes(previous?.usage?.quality) ? previous.usage.quality : sizes[0]);
  check(sizes.includes(resolution), '图片尺寸可选 ' + sizes.join('、'));
  const form = { title: input.title, negativePrompt: input.negativePrompt, prompt, promptId,
    mode, assetIds, model, ratio, resolution, cover };
  if (shot && input.dryRun) return { submitted: false, clipId: clip.id, time: shot.time, form };
  const jobId = await ui.submitImage(form, asset ? undefined : clip, target || undefined, shot);
  return { submitted: true, jobId };
}
