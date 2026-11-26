// 对完整范围排序，保留经过展示节点的依赖；参数在节点真正执行时才解析。
export function orderBatchRunNodes(nodeIds, edges) {
  const ids = [...new Set(nodeIds)];
  const pending = new Set(ids);
  const ordered = [];
  while (pending.size) {
    const ready = ids.filter((id) => pending.has(id)
      && !edges.some((edge) => edge.target === id && pending.has(edge.source)));
    if (!ready.length) throw new Error('分组连线存在循环，无法按依赖运行');
    ready.forEach((id) => { pending.delete(id); ordered.push(id); });
  }
  return ordered;
}

export function hasNodeOutput(node) {
  const output = node?.data?.output;
  if (!output || typeof output !== 'object') return false;
  return Object.values(output).some((value) => {
    if (Array.isArray(value)) return value.some(Boolean);
    if (typeof value === 'string') return value.trim().length > 0;
    return value != null && value !== false;
  });
}

export function countNodesWithOutput(nodes) {
  return (nodes || []).filter(hasNodeOutput).length;
}
