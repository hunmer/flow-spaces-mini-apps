/** 旧连线默认启用，仅显式 enabled=false 时停止传递输入。 */
export function isEdgeEnabled(edge) {
  return edge?.data?.enabled !== false;
}

export function toggleEdgeEnabled(edge) {
  if (!edge || typeof edge !== 'object') return edge;
  return {
    ...edge,
    data: { ...(edge.data || {}), enabled: !isEdgeEnabled(edge) },
  };
}

/**
 * 连线产出范围：outputAll === true 表示传递上游全部产出索引。
 * 缺省或 false 保持历史行为——只转发当前产出（当前版本 / 分镜选中的单个素材）。
 */
export function isEdgeOutputAll(edge) {
  return edge?.data?.outputAll === true;
}

/** 在「全部索引资源 ↔ 选中单个素材」之间切换并返回新边（不修改入参）。 */
export function toggleEdgeOutputAll(edge) {
  if (!edge || typeof edge !== 'object') return edge;
  return {
    ...edge,
    data: { ...(edge.data || {}), outputAll: !isEdgeOutputAll(edge) },
  };
}

function edgeIdBase(edge) {
  const parts = [
    edge?.source,
    edge?.sourceHandle,
    edge?.target,
    edge?.targetHandle,
    edge?.data?.inputTarget,
  ];
  if (edge?.data?.inputVariable) parts.push(edge.data.inputVariable);
  const encodedParts = parts.map((value) => encodeURIComponent(String(value || '')));
  return `edge-${encodedParts.join('-')}`;
}

/** 保留已有唯一 ID，并为缺失或重复 ID 的边生成稳定唯一 ID。 */
export function ensureEdgeIds(edges) {
  if (!Array.isArray(edges) || !edges.length) return Array.isArray(edges) ? edges : [];

  const reserved = new Set();
  for (const edge of edges) {
    if (typeof edge?.id === 'string' && edge.id.trim()) reserved.add(edge.id);
  }

  const seenExisting = new Set();
  const generated = new Set();
  let changed = false;
  const normalized = edges.map((edge) => {
    const existingId = typeof edge?.id === 'string' ? edge.id.trim() : '';
    if (existingId && !seenExisting.has(existingId)) {
      seenExisting.add(existingId);
      return edge;
    }

    changed = true;
    const base = edgeIdBase(edge);
    let id = base;
    let suffix = 2;
    while (reserved.has(id) || generated.has(id)) {
      id = `${base}-${suffix}`;
      suffix += 1;
    }
    generated.add(id);
    return { ...edge, id };
  });

  return changed ? normalized : edges;
}
