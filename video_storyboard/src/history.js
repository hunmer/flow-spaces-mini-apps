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
  const { patch, group, time } = action;
  const merge = group && group === state.group && (typeof group === 'symbol' || time - state.time < 700);
  return {
    project: { ...project, ...patch }, group, time, future: [],
    past: merge ? past : [...past.slice(-79), project],
  };
}
