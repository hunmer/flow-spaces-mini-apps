import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Slice } from '../types/editor';
import { createFileTab, editorReducer, initialEditorState } from '../files/fileModel';
import { buildZipEntryPath } from '../export/exporter';
import { computeOverlapInfo, clusterByOverlap } from './grouping';
import { createSlice, mergeSlicesById } from './sliceOps';
import {
  buildGroupFolderNames,
  buildListBlocks,
  buildSliceListRows,
  collectSliceGroups,
  dissolveSliceGroup,
  groupSlicesById,
  moveSlicesToGroup,
  nextSliceGroupName,
  renameSliceGroup,
} from './sliceGroups';
import type { SliceListRow } from './sliceGroups';

/** a 与 b 重叠（同一重叠簇），c、d 各自独立 */
function makeSlices(): [Slice, Slice, Slice, Slice] {
  return [
    createSlice({ x: 0, y: 0, w: 30, h: 30 }, 0, 100, 100),
    createSlice({ x: 10, y: 0, w: 30, h: 30 }, 1, 100, 100),
    createSlice({ x: 60, y: 0, w: 30, h: 30 }, 2, 100, 100),
    createSlice({ x: 60, y: 60, w: 30, h: 30 }, 3, 100, 100),
  ];
}

const rowKey = (row: SliceListRow): string =>
  row.kind === 'slice'
    ? `slice:${row.slice.id}`
    : row.kind === 'group'
      ? `group:${row.name}`
      : `overlap:${row.ids.join(',')}`;

const sliceIdsOf = (rows: SliceListRow[]): string[] =>
  rows.flatMap((r) => (r.kind === 'slice' ? [r.slice.id] : []));

test('sliceGroups: 编组写入分组字段，默认名递增，未涉及的切片保持原引用', () => {
  const [a, b, c, d] = makeSlices();
  const first = groupSlicesById([a, b, c, d], [b.id, d.id]);
  assert.ok(first);
  assert.equal(first.group.name, '分组 1');
  assert.deepEqual(first.group.memberIds, [b.id, d.id]);
  // 只改字段、不重排：数组顺序不变，未涉及的切片是同一个对象
  assert.equal(first.next.length, 4);
  assert.equal(first.next[0], a);
  assert.equal(first.next[2], c);
  assert.equal(first.next[1].groupId, first.group.id);
  assert.equal(first.next[1].groupName, '分组 1');
  assert.equal(first.next[3].groupId, first.group.id);

  const second = groupSlicesById(first.next, [a.id]);
  assert.ok(second);
  assert.equal(second.group.name, '分组 2');
  assert.equal(nextSliceGroupName(second.next), '分组 3');

  // 选中的恰好已是一个完整分组时不重复编组；没有有效切片时返回 null
  assert.equal(groupSlicesById(second.next, [b.id, d.id]), null);
  assert.equal(groupSlicesById([a, b, c, d], []), null);
  assert.equal(groupSlicesById([a, b, c, d], ['missing']), null);

  // 「完整的分组 1 + 分组 2 的一部分」不是单个完整分组，可以重新编组
  const third = groupSlicesById(second.next, [b.id, d.id, a.id]);
  assert.ok(third);
  assert.equal(third.group.name, '分组 3');
  assert.deepEqual(
    collectSliceGroups(third.next).map((g) => [g.name, g.memberIds]),
    [['分组 3', [a.id, b.id, d.id]]]
  );
});

test('sliceGroups: 中文分组名写入 ZIP 后是带 UTF-8 标志位的真实目录条目', () => {
  const [a, b] = makeSlices();
  const g = groupSlicesById([a, b], [b.id]);
  assert.ok(g);
  const folderByGroup = buildGroupFolderNames(g.next);
  const entries: Record<string, Uint8Array> = {};
  for (const s of g.next) {
    const folder = s.groupId ? folderByGroup.get(s.groupId) : undefined;
    entries[buildZipEntryPath('sheet', folder, `${s.name}.png`)] = strToU8(s.id);
  }
  const zipped = zipSync(entries, { level: 6 });

  // 分组名沿用文件名清洗规则：空白替换为下划线
  assert.deepEqual(Object.keys(entries).sort(), ['sheet/slice_00.png', 'sheet/分组_1/slice_01.png']);
  assert.deepEqual(Object.keys(unzipSync(zipped)).sort(), Object.keys(entries).sort());
  assert.equal(strFromU8(unzipSync(zipped)['sheet/分组_1/slice_01.png']), b.id);

  // local file header 的 general purpose bit 11：为 0 时 Windows 解压会把中文文件夹名解成乱码
  const zhOnly = zipSync({ 'sheet/分组_1/slice_01.png': strToU8('x') });
  assert.equal(zhOnly[6] | (zhOnly[7] << 8), 0x800);
});

test('sliceGroups: 在分组间移动 / 移到根级 / 解散，无变化时返回原数组', () => {
  const [a, b, c, d] = makeSlices();
  const g1 = groupSlicesById([a, b, c, d], [b.id, d.id]);
  assert.ok(g1);
  const g2 = groupSlicesById(g1.next, [a.id]);
  assert.ok(g2);

  // 分组顺序跟随首个成员在 slices 中的位置
  assert.deepEqual(collectSliceGroups(g2.next).map((g) => [g.name, g.memberIds]), [
    ['分组 2', [a.id]],
    ['分组 1', [b.id, d.id]],
  ]);

  const toG2 = moveSlicesToGroup(g2.next, [d.id], { id: g2.group.id, name: g2.group.name });
  assert.deepEqual(collectSliceGroups(toG2).map((g) => [g.name, g.memberIds]), [
    ['分组 2', [a.id, d.id]],
    ['分组 1', [b.id]],
  ]);

  // 全部成员移出后分组消失
  const toRoot = moveSlicesToGroup(toG2, [a.id, d.id], null);
  assert.equal(toRoot[0].groupId, undefined);
  assert.equal(toRoot[0].groupName, undefined);
  assert.equal(toRoot[3].groupId, undefined);
  assert.deepEqual(collectSliceGroups(toRoot).map((g) => g.memberIds), [[b.id]]);

  // 已是目标状态：返回原数组引用（调用方据此跳过提交，避免空撤销步）
  assert.equal(moveSlicesToGroup(toRoot, [a.id], null), toRoot);
  assert.equal(moveSlicesToGroup(toRoot, ['missing'], null), toRoot);
  assert.equal(dissolveSliceGroup(toRoot, 'missing'), toRoot);

  const dissolved = dissolveSliceGroup(toG2, g1.group.id);
  assert.equal(dissolved[1].groupId, undefined);
  assert.deepEqual(collectSliceGroups(dissolved).map((g) => g.memberIds), [[a.id, d.id]]);
});

test('sliceGroups: 重命名写入每个成员；空名 / 同名 / 分组不存在时保持原数组', () => {
  const [a, b] = makeSlices();
  const g = groupSlicesById([a, b], [a.id, b.id]);
  assert.ok(g);

  const renamed = renameSliceGroup(g.next, g.group.id, '  UI 按钮  ');
  assert.ok(renamed.every((s) => s.groupName === 'UI 按钮'));
  assert.equal(collectSliceGroups(renamed)[0].name, 'UI 按钮');

  assert.equal(renameSliceGroup(renamed, g.group.id, '   '), renamed);
  assert.equal(renameSliceGroup(renamed, g.group.id, 'UI 按钮'), renamed);
  assert.equal(renameSliceGroup(renamed, 'missing', 'x'), renamed);
});

test('sliceGroups: 导出文件夹名经过清洗并在同一导出集内唯一', () => {
  const [a, b, c] = makeSlices();
  const slices = [
    { ...a, groupId: 'g1', groupName: 'ui/btn: 1' },
    { ...b, groupId: 'g2', groupName: 'ui_btn__1' },
    { ...c, groupId: 'g3', groupName: '...' },
  ];
  assert.deepEqual([...buildGroupFolderNames(slices)], [
    ['g1', 'ui_btn__1'],
    ['g2', 'ui_btn__1_1'],
    ['g3', 'group'],
  ]);
});

test('sliceGroups: 列表行在首成员位置展开分组，每个重叠簇只出一条提示行', () => {
  const [a, b, c, d] = makeSlices();
  const info = computeOverlapInfo([a, b, c, d]);

  // 未分组：切片行顺序与画布用的 clusterByOverlap 一致
  const plain = buildSliceListRows([b, a, c, d], info);
  assert.deepEqual(sliceIdsOf(plain), clusterByOverlap([b, a, c, d], info.groupIndexOf).map((s) => s.id));
  assert.equal(plain.filter((r) => r.kind === 'overlap').length, 1);

  const g = groupSlicesById([a, b, c, d], [b.id, d.id]);
  assert.ok(g);
  const rows = buildSliceListRows(g.next, computeOverlapInfo(g.next));
  assert.deepEqual(
    rows.map(rowKey),
    [`overlap:${a.id},${b.id}`, `slice:${a.id}`, 'group:分组 1', `slice:${b.id}`, `slice:${d.id}`, `slice:${c.id}`]
  );

  // 分组之后的根级切片要开启新的根级块，不能被并进分组
  const blocks = buildListBlocks(rows);
  assert.deepEqual(
    blocks.map((x) => [x.key, x.group?.name ?? null, x.rows.length]),
    [
      ['root:0', null, 2],
      [`group:${g.group.id}`, '分组 1', 3],
      ['root:1', null, 1],
    ]
  );

  // 筛选后的可见顺序变化时，重叠提示行出现在该簇首个可见成员之前
  const grouped = g.next; // [a, b, c, d]，其中 b、d 在分组内
  const filtered = buildSliceListRows([grouped[2], grouped[1], grouped[3], grouped[0]], computeOverlapInfo(grouped));
  assert.deepEqual(filtered.map(rowKey), [
    `slice:${c.id}`,
    'group:分组 1',
    `overlap:${a.id},${b.id}`,
    `slice:${b.id}`,
    `slice:${d.id}`,
    `slice:${a.id}`,
  ]);
  assert.deepEqual(
    buildListBlocks(filtered).map((x) => x.key),
    ['root:0', `group:${g.group.id}`, 'root:1']
  );

  // 只剩分组内成员可见时，空的根级块被丢弃（b 仍属于 a/b 重叠簇，提示行保留）
  const onlyGroup = buildListBlocks(
    buildSliceListRows([grouped[1], grouped[3]], computeOverlapInfo(grouped))
  );
  assert.deepEqual(
    onlyGroup.map((x) => [x.key, x.rows.length]),
    [[`group:${g.group.id}`, 4]]
  );
});

test('sliceGroups: 合并切片继承首成员的分组，ZIP 条目按分组套一层目录', () => {
  const [a, b] = makeSlices();
  const g = groupSlicesById([a, b], [a.id, b.id]);
  assert.ok(g);
  const { next, merged } = mergeSlicesById(g.next, new Set([a.id, b.id]), 100, 100);
  assert.ok(merged);
  assert.equal(merged.groupId, g.group.id);
  assert.equal(merged.groupName, g.group.name);
  assert.deepEqual(collectSliceGroups(next).map((x) => x.memberIds), [[merged.id]]);

  // 未分组的切片合并后不会凭空产生分组
  const loose = mergeSlicesById([a, b], new Set([a.id, b.id]), 100, 100);
  assert.ok(loose.merged);
  assert.equal(loose.merged.groupId, undefined);

  assert.equal(buildZipEntryPath('sheet', 'ui_btn__1', 'slice_01.png'), 'sheet/ui_btn__1/slice_01.png');
  assert.equal(buildZipEntryPath(undefined, 'ui_btn__1', 'slice_01.png'), 'ui_btn__1/slice_01.png');
  assert.equal(buildZipEntryPath('sheet', undefined, 'slice_01.png'), 'sheet/slice_01.png');
  assert.equal(buildZipEntryPath(undefined, undefined, 'slice_01.png'), 'slice_01.png');
});

test('fileModel: 编组是一步可撤销操作', () => {
  const tab = createFileTab({
    id: 't_groups',
    fileName: 'sheet.png',
    mimeType: 'image/png',
    imageId: 'img_groups',
    width: 100,
    height: 100,
    thumbnailUrl: 'data:image/png;base64,',
    viewport: { scale: 1, panX: 0, panY: 0 },
  });
  const [a, b] = makeSlices();
  let state = editorReducer(initialEditorState, { type: 'ADD_TABS', tabs: [tab] });
  state = editorReducer(state, { type: 'COMMIT_SLICES', tabId: tab.id, slices: [a, b] });
  assert.equal(state.tabs[0].undoStack.length, 1);

  const g = groupSlicesById([a, b], [a.id]);
  assert.ok(g);
  state = editorReducer(state, { type: 'COMMIT_SLICES', tabId: tab.id, slices: g.next });
  assert.equal(state.tabs[0].undoStack.length, 2);
  assert.equal(state.tabs[0].slices[0].groupId, g.group.id);
  assert.equal(state.tabs[0].slices[1], b);

  state = editorReducer(state, { type: 'UNDO', tabId: tab.id });
  assert.equal(state.tabs[0].slices[0].groupId, undefined);
  assert.equal(state.tabs[0].slices[0].name, a.name);
  assert.equal(state.tabs[0].undoStack.length, 1);
  assert.equal(state.tabs[0].redoStack.length, 1);
});
