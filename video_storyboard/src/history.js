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
  if (action.type === 'sync') return {
    ...state, project: action.apply(project), past: past.map(action.apply), future: future.map(action.apply),
  };
  if (action.type === 'replaceImage') {
    const { id, image } = action;
    if (!project.assets.some(a => a.id === id && a.type === 'image')) return state;
    const assets = project.assets.map(a => a.id === id
      ? { ...a, url: image.url, resolution: '' } : a);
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
