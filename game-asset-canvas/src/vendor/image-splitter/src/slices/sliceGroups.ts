import type React from 'react';
import type { Slice } from '../types/editor';
import type { OverlapInfo } from './grouping';
import { buildUniqueFileNames, sanitizeFileName } from './sliceOps';

/** 分组引用：目标分组的 id 与名称 */
export interface SliceGroupRef {
  id: string;
  name: string;
}

export interface SliceGroupInfo extends SliceGroupRef {
  memberIds: string[];
}

/** 切片列表的行模型：重叠提示条 / 分组标题 / 切片行 */
export type SliceListRow =
  | { kind: 'overlap'; ids: string[] }
  | { kind: 'group'; id: string; name: string; memberIds: string[] }
  | { kind: 'slice'; slice: Slice };

/** 列表渲染块：以分组标题为界切分，group 为 null 表示根级行 */
export interface SliceListBlock {
  key: string;
  group: SliceGroupRef | null;
  rows: SliceListRow[];
}

export const DEFAULT_GROUP_NAME = '分组';

const DND_MIME = 'application/x-image-splitter-slices';

let groupSeq = 0;

export function createSliceGroupId(): string {
  groupSeq += 1;
  return `grp_${Date.now().toString(36)}_${groupSeq.toString(36)}`;
}

/** 下一个默认分组名：分组 1、分组 2 ...（跳过已占用的编号） */
export function nextSliceGroupName(slices: Slice[]): string {
  const used = new Set<number>();
  for (const s of slices) {
    const m = /^分组 (\d+)$/.exec(s.groupName ?? '');
    if (m) used.add(Number(m[1]));
  }
  let n = 1;
  while (used.has(n)) n += 1;
  return `${DEFAULT_GROUP_NAME} ${n}`;
}

/** 按成员首次出现顺序收集分组；名称取首个成员的 groupName */
export function collectSliceGroups(slices: Slice[]): SliceGroupInfo[] {
  const byId = new Map<string, SliceGroupInfo>();
  for (const s of slices) {
    if (!s.groupId) continue;
    const existing = byId.get(s.groupId);
    if (existing) existing.memberIds.push(s.id);
    else {
      byId.set(s.groupId, { id: s.groupId, name: s.groupName ?? DEFAULT_GROUP_NAME, memberIds: [s.id] });
    }
  }
  return Array.from(byId.values());
}

/** 就地改写成员的分组字段；无实际变化时返回原数组引用（调用方据此跳过提交） */
function patchGroup(slices: Slice[], idSet: Set<string>, group: SliceGroupRef | null): Slice[] {
  let changed = false;
  const next = slices.map((s) => {
    if (!idSet.has(s.id)) return s;
    const same = group
      ? s.groupId === group.id && s.groupName === group.name
      : s.groupId === undefined;
    if (same) return s;
    changed = true;
    if (group) return { ...s, groupId: group.id, groupName: group.name };
    const ungrouped: Slice = { ...s };
    delete ungrouped.groupId;
    delete ungrouped.groupName;
    return ungrouped;
  });
  return changed ? next : slices;
}

/** 把切片编入新分组；ids 中没有有效切片，或选中的恰好已是一个完整分组时返回 null（不支持嵌套分组） */
export function groupSlicesById(
  slices: Slice[],
  ids: string[]
): { next: Slice[]; group: SliceGroupInfo } | null {
  const idSet = new Set(ids);
  const members = slices.filter((s) => idSet.has(s.id));
  if (members.length === 0) return null;
  // 选中的恰好是一个完整分组时无事可做：不支持嵌套分组，重新编组只会换掉它原有的名字
  const onlyGroupId = members[0].groupId;
  const isWholeGroup =
    Boolean(onlyGroupId) &&
    members.every((m) => m.groupId === onlyGroupId) &&
    !slices.some((s) => s.groupId === onlyGroupId && !idSet.has(s.id));
  if (isWholeGroup) return null;
  const group: SliceGroupRef = { id: createSliceGroupId(), name: nextSliceGroupName(slices) };
  return { next: patchGroup(slices, idSet, group), group: { ...group, memberIds: members.map((s) => s.id) } };
}

/** 移动切片到目标分组；target 为 null 表示移到根级（移出分组） */
export function moveSlicesToGroup(
  slices: Slice[],
  ids: string[],
  target: SliceGroupRef | null
): Slice[] {
  return patchGroup(slices, new Set(ids), target);
}

/** 解散分组：全部成员移到根级（分组随最后一个成员移出而消失） */
export function dissolveSliceGroup(slices: Slice[], groupId: string): Slice[] {
  const idSet = new Set(slices.filter((s) => s.groupId === groupId).map((s) => s.id));
  return patchGroup(slices, idSet, null);
}

/** 重命名分组（写入每个成员的 groupName）。空名、同名或分组不存在时返回原数组 */
export function renameSliceGroup(slices: Slice[], groupId: string, name: string): Slice[] {
  const clean = name.trim();
  const targets = new Set(
    slices.filter((s) => s.groupId === groupId && s.groupName !== clean).map((s) => s.id)
  );
  if (!clean || targets.size === 0) return slices;
  return slices.map((s) => (targets.has(s.id) ? { ...s, groupName: clean } : s));
}

/** 导出时每个分组对应的文件夹名（已清洗并在同一导出集内唯一） */
export function buildGroupFolderNames(slices: Slice[]): Map<string, string> {
  const groups = collectSliceGroups(slices);
  const names = buildUniqueFileNames(groups.map((g) => sanitizeFileName(g.name, 'group')), '');
  return new Map(groups.map((g, i) => [g.id, names[i]]));
}

/**
 * 生成切片列表的行序列：
 * - 未分组切片保持原顺序，重叠簇成员相邻（与 clusterByOverlap 一致）；
 * - 分组在其首个成员的位置展开为「分组标题 + 全部可见成员」，成员内同样聚集重叠簇；
 * - 每个重叠簇只输出一条提示行。
 */
export function buildSliceListRows(visible: Slice[], overlap: OverlapInfo): SliceListRow[] {
  const rows: SliceListRow[] = [];
  const emitted = new Set<string>();
  const seenOverlap = new Set<number>();
  const rootSlices = visible.filter((s) => !s.groupId);

  const pushCluster = (seed: Slice, pool: Slice[]) => {
    const g = overlap.groupIndexOf.get(seed.id);
    if (g !== undefined && !seenOverlap.has(g)) {
      seenOverlap.add(g);
      rows.push({ kind: 'overlap', ids: overlap.groups[g] });
    }
    emitted.add(seed.id);
    rows.push({ kind: 'slice', slice: seed });
    if (g === undefined) return;
    for (const other of pool) {
      if (!emitted.has(other.id) && overlap.groupIndexOf.get(other.id) === g) {
        emitted.add(other.id);
        rows.push({ kind: 'slice', slice: other });
      }
    }
  };

  for (const slice of visible) {
    if (emitted.has(slice.id)) continue;
    if (!slice.groupId) {
      pushCluster(slice, rootSlices);
      continue;
    }
    const members = visible.filter((s) => s.groupId === slice.groupId);
    rows.push({
      kind: 'group',
      id: slice.groupId,
      name: slice.groupName ?? DEFAULT_GROUP_NAME,
      memberIds: members.map((m) => m.id),
    });
    for (const m of members) {
      if (!emitted.has(m.id)) pushCluster(m, members);
    }
  }
  return rows;
}

/**
 * 以分组标题为界把行序列切成渲染块：根级块，或「分组标题 + 成员行」块。
 * 分组之后的根级切片会开启新的根级块，不会被并进分组；空块丢弃。
 */
export function buildListBlocks(rows: SliceListRow[]): SliceListBlock[] {
  const blocks: SliceListBlock[] = [];
  let rootSeq = 0;
  let current: SliceListBlock | null = null;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.kind === 'group') {
      current = { key: `group:${row.id}`, group: { id: row.id, name: row.name }, rows: [row] };
      blocks.push(current);
      continue;
    }
    // 重叠提示行总是紧挨着它的首个成员，归属由后面那条切片行决定
    const owner = row.kind === 'overlap' ? rows[i + 1] : row;
    const inGroup =
      current !== null &&
      current.group !== null &&
      owner?.kind === 'slice' &&
      owner.slice.groupId === current.group.id;
    // 行不属于当前分组块（或当前已是根级块之外的空状态）时，开启/沿用根级块
    if (!current || (!inGroup && current.group)) {
      current = { key: `root:${rootSeq++}`, group: null, rows: [] };
      blocks.push(current);
    }
    current.rows.push(row);
  }
  return blocks.filter((b) => b.rows.length > 0);
}

// ---- 列表内拖拽：把切片行拖到分组标题或其他切片行上即可移动分组 ----

export function writeSliceDragData(e: React.DragEvent, ids: string[]): void {
  e.dataTransfer.setData(DND_MIME, JSON.stringify(ids));
  e.dataTransfer.effectAllowed = 'move';
}

export function hasSliceDragData(e: React.DragEvent): boolean {
  return e.dataTransfer.types.includes(DND_MIME);
}

export function readSliceDragData(e: React.DragEvent): string[] {
  try {
    const parsed: unknown = JSON.parse(e.dataTransfer.getData(DND_MIME) || '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * 重新自动检测后，让新切片继承位置对应的旧切片的分组。
 * 以「中心点落在对方范围内」认定候选，取重叠面积最大者，且重叠不得小于两者较小面积的 1/4；
 * 没有任何切片继承到分组时返回原数组，调用方据此不必额外处理。
 */
export function carryOverSliceGroups(prev: Slice[], next: Slice[]): Slice[] {
  if (!prev.some((s) => s.groupId)) return next;
  const area = (s: Slice) => Math.max(1, s.w) * Math.max(1, s.h);
  const overlap = (a: Slice, b: Slice) => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h : 0;
  };
  const inside = (s: Slice, x: number, y: number) =>
    x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h;
  const carried = next.map((s) => {
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;
    let best: Slice | undefined;
    let bestArea = 0;
    for (const p of prev) {
      if (!p.groupId) continue;
      if (!inside(p, cx, cy) && !inside(s, p.x + p.w / 2, p.y + p.h / 2)) continue;
      const o = overlap(p, s);
      if (o < Math.min(area(p), area(s)) / 4) continue;
      if (o > bestArea) {
        best = p;
        bestArea = o;
      }
    }
    if (!best) return s;
    return { ...s, groupId: best.groupId, groupName: best.groupName };
  });
  return carried.every((s, i) => s === next[i]) ? next : carried;
}

/** dragleave 时判断指针是否真的离开了当前元素（进入子元素不算离开） */
export function isLeavingTarget(e: React.DragEvent<HTMLElement>): boolean {
  return !e.currentTarget.contains(e.relatedTarget as Node | null);
}
