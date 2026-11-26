import { useCallback } from 'react';
import type { Dispatch } from 'react';
import type { FileTab, Slice } from '../types/editor';
import type { EditorAction } from './fileModel';
import { mergeSlicesById } from '../slices/sliceOps';
import type { SliceGroupRef } from '../slices/sliceGroups';
import {
  DEFAULT_GROUP_NAME,
  dissolveSliceGroup,
  groupSlicesById,
  moveSlicesToGroup,
  renameSliceGroup,
} from '../slices/sliceGroups';

/** 切片分组操作：全部走 COMMIT_SLICES，所以可撤销、随会话持久化 */
export interface SliceGroupActions {
  /** 把给定切片编入一个新分组 */
  groupSlices: (ids: string[]) => void;
  /** 把给定切片移出所在分组 */
  ungroupSlices: (ids: string[]) => void;
  dissolveGroup: (groupId: string) => void;
  renameGroup: (groupId: string, name: string) => void;
  /** target 为 null 表示移到根级 */
  moveSlicesToGroup: (ids: string[], target: SliceGroupRef | null) => void;
  groupSelected: () => void;
  ungroupSelected: () => void;
  mergeSelectedSlices: () => void;
}

const EMPTY_IDS: string[] = [];

export function useSliceGroupActions(params: {
  activeTab: FileTab | undefined;
  dispatch: Dispatch<EditorAction>;
  setStatusMessage: (message: string) => void;
}): SliceGroupActions {
  const { activeTab, dispatch, setStatusMessage } = params;
  const slices = activeTab?.slices;
  const selectedIds = activeTab?.selectedIds ?? EMPTY_IDS;

  // pushTabHistory 无条件入栈，所以没有实际变化时不提交，避免产生空撤销步
  const commit = useCallback(
    (next: Slice[], message: (changed: number) => string) => {
      if (!activeTab || next === activeTab.slices) return;
      const changed = next.filter((s, i) => s !== activeTab.slices[i]).length;
      dispatch({ type: 'COMMIT_SLICES', tabId: activeTab.id, slices: next });
      setStatusMessage(message(changed));
    },
    [activeTab, dispatch, setStatusMessage]
  );

  const groupIds = useCallback(
    (ids: string[]) => {
      if (!slices) return;
      const res = groupSlicesById(slices, ids);
      if (res) commit(res.next, (n) => `已将 ${n} 个切片编入分组「${res.group.name}」`);
    },
    [slices, commit]
  );

  const ungroupIds = useCallback(
    (ids: string[]) => {
      if (slices) commit(moveSlicesToGroup(slices, ids, null), (n) => `已将 ${n} 个切片移出分组`);
    },
    [slices, commit]
  );

  const dissolve = useCallback(
    (groupId: string) => {
      if (!slices) return;
      const name = slices.find((s) => s.groupId === groupId)?.groupName ?? DEFAULT_GROUP_NAME;
      commit(dissolveSliceGroup(slices, groupId), (n) => `已解散分组「${name}」（${n} 个切片）`);
    },
    [slices, commit]
  );

  const rename = useCallback(
    (groupId: string, name: string) => {
      if (!slices) return;
      commit(renameSliceGroup(slices, groupId, name), (n) => `分组已重命名为「${name.trim()}」（${n} 个切片）`);
    },
    [slices, commit]
  );

  const moveTo = useCallback(
    (ids: string[], target: SliceGroupRef | null) => {
      if (!slices) return;
      commit(
        moveSlicesToGroup(slices, ids, target),
        (n) => (target ? `已将 ${n} 个切片移入分组「${target.name}」` : `已将 ${n} 个切片移出分组`)
      );
    },
    [slices, commit]
  );

  const groupSelected = useCallback(() => groupIds(selectedIds), [groupIds, selectedIds]);
  const ungroupSelected = useCallback(() => ungroupIds(selectedIds), [ungroupIds, selectedIds]);

  const mergeSelectedSlices = useCallback(() => {
    if (!activeTab || activeTab.selectedIds.length < 2) return;
    const ids = activeTab.selectedIds;
    const { next, merged } = mergeSlicesById(
      activeTab.slices,
      new Set(ids),
      activeTab.width,
      activeTab.height
    );
    if (!merged) return;
    dispatch({ type: 'COMMIT_SLICES', tabId: activeTab.id, slices: next, selectedIds: [merged.id] });
    setStatusMessage(`已合并 ${ids.length} 个选中切片为 ${merged.name}`);
  }, [activeTab, dispatch, setStatusMessage]);

  return {
    groupSlices: groupIds,
    ungroupSlices: ungroupIds,
    dissolveGroup: dissolve,
    renameGroup: rename,
    moveSlicesToGroup: moveTo,
    groupSelected,
    ungroupSelected,
    mergeSelectedSlices,
  };
}
