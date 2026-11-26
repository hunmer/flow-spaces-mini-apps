import { useEffect } from 'react';
import type React from 'react';

type RowRefs = React.RefObject<Map<string, HTMLDivElement>>;

/**
 * 选区变化时让选中的首个切片行滚动到可见。
 *
 * 折叠分组内的行没有渲染，也不会为此自动展开：在画布上点选切片非常频繁，
 * 自动展开会让折叠形同虚设（PS 同样不展开）。选中项在折叠组内时，
 * 分组标题用「已选 N」提示。
 */
export function useRevealSelectedRow(params: {
  selectedIds: string[];
  rowRefs: RowRefs;
}): void {
  const { selectedIds, rowRefs } = params;

  useEffect(() => {
    const activeId = selectedIds[0];
    if (activeId) rowRefs.current.get(activeId)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedIds]);
}
