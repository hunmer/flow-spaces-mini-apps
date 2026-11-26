import test from 'node:test';
import assert from 'node:assert/strict';
import { decorateGroupOutputEdges } from './group-output-edges.js';

const edge = { id: 'edge', source: 'leaf', target: 'target', targetHandle: 'target-top', data: { sourceGroupId: 'group', outputAll: true } };
const items = [{ group: { id: 'group' }, childNodes: [
  { id: 'a', position: { x: 100, y: 200 }, width: 200 },
  { id: 'b', position: { x: 400, y: 300 }, width: 240 },
] }];

test('分组输出边从右上角绘制且保留叶子数据来源和目标输入点', () => {
  const [result] = decorateGroupOutputEdges([edge], items);
  assert.deepEqual(result.data.groupSourcePosition, { x: 670, y: 142 });
  assert.equal(result.source, 'leaf');
  assert.equal(result.targetHandle, 'target-top');
  assert.equal(result.data.outputAll, true);
  assert.equal(edge.data.groupSourcePosition, undefined);
});

test('分组移动后绘制起点跟随移动，分组移除后回退节点原点', () => {
  const moved = items.map((item) => ({ ...item, childNodes: item.childNodes.map((node) => ({ ...node, position: { x: node.position.x + 50, y: node.position.y + 80 } })) }));
  assert.deepEqual(decorateGroupOutputEdges([edge], moved)[0].data.groupSourcePosition, { x: 720, y: 222 });
  assert.equal(decorateGroupOutputEdges([edge], [])[0], edge);
});

test('普通节点连线不改变；多个叶子输出共享分组输出点', () => {
  const normal = { source: 'node', target: 'target' };
  const results = decorateGroupOutputEdges([edge, { ...edge, source: 'other-leaf' }, normal], items);
  assert.deepEqual(results[0].data.groupSourcePosition, results[1].data.groupSourcePosition);
  assert.equal(results[2], normal);
});
