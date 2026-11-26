import { useEffect, useMemo, useRef, useState } from 'react';
import type { AssetMode, Slice } from '../types/editor';
import type { SliceGroupActions } from '../files/useSliceGroupActions';
import type { SliceListRow } from '../slices/sliceGroups';
import { filterSlices } from '../slices/sliceOps';
import { computeOverlapInfo } from '../slices/grouping';
import { buildListBlocks, buildSliceListRows, collectSliceGroups } from '../slices/sliceGroups';
import { OverlapHeadRow, SliceRow } from './SliceRow';
import { SliceGroupHeader } from './SliceGroupHeader';
import { SliceGroupMenuPanel } from './SliceGroupMenu';
import type { GroupPick } from './SliceGroupMenu';
import { SliceListToolbar } from './SliceListToolbar';
import { SliceSelectionBar } from './SliceSelectionBar';
import { ROOT_DROP, selfOnly, useSliceListDnd } from './useSliceListDnd';
import { useRevealSelectedRow } from './useRevealSelectedRow';

/** 选择栏上的分组菜单键（不会与切片 id 冲突） */
const SELECTION_MENU = '__selection__';

interface SliceListProps {
  assetMode: AssetMode;
  slices: Slice[];
  thumbnails: Record<string, string>;
  selectedIds: string[];
  hoveredId: string | null;
  typeFilter: string;
  searchQuery: string;
  onFilterChange: (typeFilter?: string, searchQuery?: string) => void;
  onSelectSlice: (slice: Slice, additive: boolean) => void;
  onFocusSlice: (slice: Slice) => void;
  onHoverSlice: (id: string | null) => void;
  onToggleIncluded: (sliceId: string, included: boolean) => void;
  onOpenBatchCutout: () => void;
  onOpenSingleCutout: (slice: Slice) => void;
  onDownloadSingle: (slice: Slice) => void;
  onClearAll: () => void;
  onMergeGroup: (ids: string[]) => void;
  onMergeAll: () => void;
  sliceGroupActions: SliceGroupActions;
}

export function SliceList({
  assetMode,
  slices,
  thumbnails,
  selectedIds,
  hoveredId,
  typeFilter,
  searchQuery,
  onFilterChange,
  onSelectSlice,
  onFocusSlice,
  onHoverSlice,
  onToggleIncluded,
  onOpenBatchCutout,
  onOpenSingleCutout,
  onDownloadSingle,
  onClearAll,
  onMergeGroup,
  onMergeAll,
  sliceGroupActions,
}: SliceListProps) {
  const uniqueTypes = Array.from(new Set(slices.map((s) => s.type).filter(Boolean)));
  const visibleSlices = filterSlices(slices, typeFilter, searchQuery);
  const selectedSet = new Set(selectedIds);
  const overlap = useMemo(() => computeOverlapInfo(slices), [slices]);
  const groups = useMemo(() => collectSliceGroups(slices), [slices]);
  const blocks = useMemo(
    () => buildListBlocks(buildSliceListRows(visibleSlices, overlap)),
    [visibleSlices, overlap]
  );
  const sliceById = useMemo(() => new Map(slices.map((s) => [s.id, s])), [slices]);

  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [openMenuFor, setOpenMenuFor] = useState<string | null>(null);
  useRevealSelectedRow({ selectedIds, rowRefs });

  const { dropTarget, dropTargetGroup, dropHandlers, rowDnd, rootDrop } = useSliceListDnd({
    groups,
    sliceById,
    selectedIds,
    onMove: sliceGroupActions.moveSlicesToGroup,
  });

  // 菜单打开时，点击菜单以外的任何位置或按 Esc 都关闭它
  useEffect(() => {
    if (!openMenuFor) return;
    const close = () => setOpenMenuFor(null);
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (target instanceof Element && target.closest('[data-slice-group-menu]')) return;
      close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuFor]);

  // 选区变化后，行内菜单随行卸载，选择栏菜单也不应残留
  useEffect(() => {
    setOpenMenuFor(null);
  }, [selectedIds]);

  // 一组切片的分组状态。全部同在一个分组时菜单不再列出它（移入是空操作）；
  // 有成员在组内时提供「移到根级」——部分在组 A、部分在根级时两者都要有
  const groupStateOf = (ids: string[]) => {
    const groupIds = ids.map((id) => sliceById.get(id)?.groupId);
    const first = groupIds[0];
    return {
      inGroup: groupIds.some(Boolean),
      allInGroupId: first && groupIds.every((g) => g === first) ? first : undefined,
    };
  };
  const selectionGroups = groupStateOf(selectedIds);

  const pickFor = (ids: string[]) => (target: GroupPick) => {
    setOpenMenuFor(null);
    if (target === 'new') sliceGroupActions.groupSlices(ids);
    else sliceGroupActions.moveSlicesToGroup(ids, target);
  };

  const toggleCollapse = (groupId: string) =>
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });

  const renderRow = (row: SliceListRow) => {
    // 分组标题行由下面的块渲染处理，这里只画重叠提示和切片行
    if (row.kind !== 'slice') {
      if (row.kind !== 'overlap') return null;
      return (
        <OverlapHeadRow
          key={`overlap:${row.ids[0]}`}
          ids={row.ids}
          color={overlap.groupColorOf.get(row.ids[0])}
          onMerge={onMergeGroup}
        />
      );
    }
    const slice = row.slice;
    // 行在选区内时，菜单作用于整个选区（与 PS 一致）
    const menuIds = selectedSet.has(slice.id) ? selectedIds : [slice.id];
    return (
      <div key={slice.id}>
        <SliceRow
          slice={slice}
          thumb={thumbnails[slice.id]}
          isSelected={selectedSet.has(slice.id)}
          isHovered={hoveredId === slice.id}
          overlapColor={overlap.groupColorOf.get(slice.id)}
          rowRef={(el) => {
            if (el) rowRefs.current.set(slice.id, el);
            else rowRefs.current.delete(slice.id);
          }}
          onOpenGroupMenu={() => setOpenMenuFor((prev) => (prev === slice.id ? null : slice.id))}
          onHoverSlice={onHoverSlice}
          onSelectSlice={onSelectSlice}
          onFocusSlice={onFocusSlice}
          onToggleIncluded={onToggleIncluded}
          onOpenSingleCutout={onOpenSingleCutout}
          onDownloadSingle={onDownloadSingle}
          dnd={rowDnd(slice)}
        />
        {openMenuFor === slice.id && (
          <SliceGroupMenuPanel
            groups={groups}
            excludeGroupId={groupStateOf(menuIds).allInGroupId}
            inGroup={groupStateOf(menuIds).inGroup}
            onPick={pickFor(menuIds)}
            onClose={() => setOpenMenuFor(null)}
          />
        )}
      </div>
    );
  };

  return (
    <section aria-label="切片列表" className="relative flex-1 flex flex-col min-h-[200px]">
      <SliceListToolbar
        total={slices.length}
        visibleCount={visibleSlices.length}
        overlapGroupCount={overlap.groups.length}
        searchQuery={searchQuery}
        typeFilter={typeFilter}
        uniqueTypes={uniqueTypes}
        onSearch={(query) => onFilterChange(undefined, query)}
        onTypeFilter={(value) => onFilterChange(value, undefined)}
        onMergeAll={onMergeAll}
        onOpenBatchCutout={onOpenBatchCutout}
        onClearAll={onClearAll}
      />

      {selectedIds.length > 0 && (
        <SliceSelectionBar
          count={selectedIds.length}
          hasGrouped={selectionGroups.inGroup}
          groups={groups}
          excludeGroupId={selectionGroups.allInGroupId}
          menuOpen={openMenuFor === SELECTION_MENU}
          onToggleMenu={() =>
            setOpenMenuFor((prev) => (prev === SELECTION_MENU ? null : SELECTION_MENU))
          }
          onGroup={sliceGroupActions.groupSelected}
          onUngroup={sliceGroupActions.ungroupSelected}
          onPick={pickFor(selectedIds)}
        />
      )}

      <div
        onDragOver={rootDrop.onDragOver}
        onDragLeave={rootDrop.onDragLeave}
        onDrop={rootDrop.onDrop}
        className={`flex-1 overflow-y-auto transition-colors ${
          dropTarget === ROOT_DROP ? 'bg-[var(--accent)]' : ''
        }`}
      >
        {slices.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--muted-foreground)]">
            {assetMode === 'sprite'
              ? '暂无切片，可在画布拖拽拉框、自动检测或使用网格切分'
              : '暂无切片，可在画布拖拽拉框或使用自动检测'}
          </div>
        ) : visibleSlices.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--muted-foreground)]">
            无匹配当前筛选条件的切片
          </div>
        ) : (
          blocks.map((block) => {
            const group = block.group;
            const head = block.rows[0];
            if (!group || head.kind !== 'group') {
              return (
                <div key={block.key} className="divide-y divide-[var(--border)]">
                  {block.rows.map(renderRow)}
                </div>
              );
            }
            // 分组块：标题 + 成员（左侧竖线缩进、底线闭合）；折叠时只留标题
            const collapsed = collapsedIds.has(group.id);
            const groupDnd = dropHandlers(block.key, () => group, dropTargetGroup?.id === group.id);
            return (
              <div key={block.key} className="divide-y divide-[var(--border)]">
                <SliceGroupHeader
                  id={group.id}
                  name={group.name}
                  memberCount={head.memberIds.length}
                  selectedCount={slices.filter((s) => s.groupId === group.id && selectedSet.has(s.id)).length}
                  collapsed={collapsed}
                  onToggleCollapse={() => toggleCollapse(group.id)}
                  onRename={(name) => sliceGroupActions.renameGroup(group.id, name)}
                  onDissolve={() => sliceGroupActions.dissolveGroup(group.id)}
                  dnd={groupDnd}
                />
                {/* 左侧缩进区也算分组：拖到这里同样移入，不会落成外层的「移到根级」 */}
                {!collapsed && (
                  <div
                    onDragOver={selfOnly(groupDnd.onDragOver)}
                    onDragLeave={groupDnd.onDragLeave}
                    onDrop={groupDnd.onDrop}
                    className="border-l-2 border-b border-[var(--border)] pl-3 divide-y divide-[var(--border)]"
                  >
                    {block.rows.slice(1).map(renderRow)}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {dropTarget && (
        <div
          role="status"
          className="absolute bottom-0 left-0 right-0 z-10 px-3 py-1.5 border-t border-dashed border-[var(--primary)] bg-[var(--accent)] text-[11px] text-[var(--foreground)] truncate pointer-events-none"
        >
          {dropTargetGroup ? `松开以移入分组「${dropTargetGroup.name}」` : '松开以移到根级（移出分组）'}
        </div>
      )}
    </section>
  );
}
