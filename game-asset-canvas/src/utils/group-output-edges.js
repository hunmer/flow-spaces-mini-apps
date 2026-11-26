/** 分组边保留真实 source 参与数据派生，绘制起点使用分组右上角。 */
export function decorateGroupOutputEdges(edges, items) {
  const points = new Map(items.map(({ group, childNodes }) => {
    if (!childNodes.length) {
      return [group.id, { x: (group.x ?? 50) + (group.width ?? 300), y: group.y ?? 50 }];
    }
    const left = Math.min(...childNodes.map((node) => node.position.x - 30));
    const right = Math.max(...childNodes.map((node) => node.position.x + (node.width || 200) + 30));
    const top = Math.min(...childNodes.map((node) => node.position.y - 58));
    return [group.id, { x: left + Math.max(200, right - left), y: top }];
  }));
  return edges.map((edge) => {
    const point = points.get(edge.data?.sourceGroupId);
    return point ? { ...edge, data: { ...edge.data, groupSourcePosition: point } } : edge;
  });
}
