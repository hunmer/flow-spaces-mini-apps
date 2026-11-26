/** 节点原生拖线结束时，在当前画布内找到最近的可用分组输入。 */
export function findGroupInputAtPoint(root, x, y, radius = 160) {
  let targetId = null;
  let nearest = radius;
  for (const handle of root?.querySelectorAll('[data-group-connect-id]:not(:disabled)') || []) {
    const rect = handle.getBoundingClientRect();
    const distance = Math.hypot(x - rect.left - rect.width / 2, y - rect.top - rect.height / 2);
    if (distance > nearest) continue;
    nearest = distance;
    targetId = handle.dataset.groupConnectId;
  }
  return targetId;
}
