import { useState } from 'react';
import type React from 'react';
import type { Slice } from '../types/editor';
import type { SliceGroupInfo, SliceGroupRef } from '../slices/sliceGroups';
import {
  hasSliceDragData,
  isLeavingTarget,
  readSliceDragData,
  writeSliceDragData,
} from '../slices/sliceGroups';

type DragEvent = React.DragEvent<HTMLDivElement>;

/** 元素作为放置目标时的拖放处理 */
export interface DropTargetHandlers {
  isTarget: boolean;
  onDragOver: (e: DragEvent) => void;
  onDragLeave: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
}

/** 切片行：既是放置目标，也可被拖动 */
export interface SliceRowDnd extends DropTargetHandlers {
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
}

/** 放置目标的键：slice:<id>、group:<id>，或 ROOT_DROP（列表空白处） */
export interface SliceListDnd {
  dropTarget: string | null;
  /** 当前放置目标所属的分组：拖到组内成员行上时，分组标题一并高亮 */
  dropTargetGroup: SliceGroupInfo | undefined;
  dropHandlers: (
    key: string,
    resolveTarget: () => SliceGroupRef | null,
    alsoTarget?: boolean
  ) => DropTargetHandlers;
  rowDnd: (slice: Slice) => SliceRowDnd;
  rootDrop: DropTargetHandlers;
}

/** 拖到列表空白处 = 移到根级 */
export const ROOT_DROP = '__root__';

/**
 * 切片列表内的拖放：拖动切片行，放到分组标题或另一行上即移入其所在分组，
 * 放到列表空白处则移到根级。dragover 只认列表内的切片拖拽，文件拖入仍由外层处理。
 */
export function useSliceListDnd(params: {
  groups: SliceGroupInfo[];
  sliceById: Map<string, Slice>;
  selectedIds: string[];
  onMove: (ids: string[], target: SliceGroupRef | null) => void;
}): SliceListDnd {
  const { groups, sliceById, selectedIds, onMove } = params;
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const selectedSet = new Set(selectedIds);

  const dropHandlers = (
    key: string,
    resolveTarget: () => SliceGroupRef | null,
    alsoTarget = false
  ): DropTargetHandlers => ({
    isTarget: dropTarget === key || alsoTarget,
    onDragOver: (e) => {
      if (!hasSliceDragData(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDropTarget(key);
    },
    onDragLeave: (e) => {
      if (isLeavingTarget(e)) setDropTarget((prev) => (prev === key ? null : prev));
    },
    onDrop: (e) => {
      e.preventDefault();
      e.stopPropagation();
      const ids = readSliceDragData(e);
      if (ids.length > 0) onMove(ids, resolveTarget());
    },
  });

  const rowDnd = (slice: Slice): SliceRowDnd => ({
    ...dropHandlers(`slice:${slice.id}`, () => {
      const own = groups.find((g) => g.id === slice.groupId);
      return own ? { id: own.id, name: own.name } : null;
    }),
    // 已选中的行被拖动时连同整个选区一起移动
    onDragStart: (e) => writeSliceDragData(e, selectedSet.has(slice.id) ? selectedIds : [slice.id]),
    onDragEnd: () => setDropTarget(null),
  });

  const dropTargetGroup = dropTarget?.startsWith('group:')
    ? groups.find((g) => g.id === dropTarget.slice(6))
    : dropTarget?.startsWith('slice:')
      ? groups.find((g) => g.id === sliceById.get(dropTarget.slice(6))?.groupId)
      : undefined;

  const blank = dropHandlers(ROOT_DROP, () => null);
  // 只有列表空白区域算根级放置目标：行与分组标题各自处理自己的拖放
  const rootDrop: DropTargetHandlers = {
    ...blank,
    onDragOver: (e) => {
      if (e.target === e.currentTarget) blank.onDragOver(e);
    },
  };

  return { dropTarget, dropTargetGroup, dropHandlers, rowDnd, rootDrop };
}

/**
 * 只在事件目标是元素自身（而非它的子元素）时才处理。
 * 用于包住行的容器：行自己处理拖放并冒泡上来，容器只认落在自己身上的那部分。
 */
export function selfOnly(handler: (e: DragEvent) => void): (e: DragEvent) => void {
  return (e) => {
    if (e.target === e.currentTarget) handler(e);
  };
}
