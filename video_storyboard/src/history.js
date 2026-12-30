import { mergeGenerated } from './model.js';

export function historyFor(project) {
  return { project, past: [], future: [] };
}

export function edit(state, action) {
  const { project, past, future } = state;
  if (action.type === 'reset') return historyFor(action.project);
  if (action.type === 'undo') return past.length
    ? { project: past.at(-1), past: past.slice(0, -1), future: [...future, project] } : state;
  if (action.type === 'redo') return future.length
    ? { project: future.at(-1), past: [...past, project], future: future.slice(0, -1) } : state;
  // 已生成的素材属于项目，撤销剪辑时保留异步到达的结果。
  if (action.type === 'sync') {
    const current = action.apply(project);
    const before = past.map(action.apply), after = future.map(action.apply);
    if (project === current && before.every((p, i) => p === past[i]) && after.every((p, i) => p === future[i])) return state;
    return { ...state, project: current, past: before, future: after };
  }
  if (action.type === 'generated') {
    let next = state;
    for (const job of action.jobs) {
      if (!job.replace || job.boardId !== project.boardId || job.status !== 'completed') continue;
      const image = job.images?.[0];
      const current = next.project;
      if (!image || current.deletedAssetIds?.includes(image.id) || current.assets.some(a => a.id === image.id)) continue;
      const target = current.assets.find(a => a.type === 'image' && a.id === job.editId);
      // 等待期间原图已变更或删除时，按普通生成结果保留。
      if (!target || target.imageVersion !== job.imageVersion) continue;
      // 所有快照都跳过已用于替换的结果，撤销或重开项目也不会重复回填。
      next = edit(next, { type: 'sync', apply: p => ({ ...p, deletedAssetIds: [...(p.deletedAssetIds || []), image.id] }) });
      next = edit(next, { type: 'replaceImage', id: target.id, image });
    }
    // 进度更新通常没有新素材。共用同一素材库和删除记录的撤销快照只需核对一次。
    const current = next.project;
    const merged = mergeGenerated(current, action.jobs);
    return edit(next, { type: 'sync', apply: p => {
      if (p === current) return merged;
      if (merged === current && p.assets === current.assets && p.deletedAssetIds === current.deletedAssetIds) return p;
      return mergeGenerated(p, action.jobs);
    } });
  }
  if (action.type === 'uploadClipVideo') {
    const { asset } = action;
    // 上传素材随项目保留，撤销时只还原片段画面。等待上传期间可能已切换或编辑片段。
    const next = edit(state, { type: 'sync', apply: p => ({ ...p, assets: [asset, ...p.assets] }) });
    if (!project.clips.some(c => c.id === asset.uploadedClipId)) return next;
    const clips = project.clips.map(c => c.id === asset.uploadedClipId ? { ...c, sourceId: asset.id } : c);
    return edit(next, { type: 'edit', patch: { clips } });
  }
  if (action.type === 'replaceImage') {
    const { id, image } = action;
    if (!project.assets.some(a => a.id === id && a.type === 'image')) return state;
    const assets = project.assets.map(a => {
      if (a.id !== id) return a;
      const next = { ...a, url: image.url, imageVersion: image.id, resolution: image.resolution || '' };
      if (image.generatedAt) next.generatedAt = image.generatedAt;
      else delete next.generatedAt;
      if (image.imagePrompt) next.imagePrompt = image.imagePrompt;
      else delete next.imagePrompt;
      return next;
    });
    return edit(state, { type: 'edit', patch: { assets } });
  }
  const { patch, group, time } = action;
  // 项目资料始终与所有时间线快照同步，不消耗撤销步骤或清空重做记录。
  if (!('assets' in patch || 'clips' in patch || 'tracks' in patch || 'music' in patch)) {
    return edit(state, { type: 'sync', apply: p => ({ ...p, ...patch }) });
  }
  const merge = group && group === state.group && (typeof group === 'symbol' || time - state.time < 700);
  return {
    project: { ...project, ...patch }, group, time, future: [],
    past: merge ? past : [...past.slice(-79), project],
  };
}
