import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { findGroupInputAtPoint } from './group-input-connection.js';
import { normalizeGroupOutputBinding, collectGroupOutputAssets } from './group-execution.js';

function handle(id, x, y) {
  return { dataset: { groupConnectId: id }, getBoundingClientRect: () => ({ left: x - 10, top: y - 10, width: 20, height: 20 }) };
}

test('原生节点拖线可在半径内命中最近分组输入，半径外不连接', () => {
  const root = { querySelectorAll: () => [handle('a', 100, 100), handle('b', 300, 100)] };
  assert.equal(findGroupInputAtPoint(root, 250, 100), 'b');
  assert.equal(findGroupInputAtPoint(root, 461, 100), null);
  assert.equal(findGroupInputAtPoint(null, 100, 100), null);
});

test('来源节点绑定可序列化并只读取该节点输出，保留来源分组兼容', () => {
  const binding = normalizeGroupOutputBinding({ sourceNodeId: 'source' });
  assert.equal(binding.sourceNodeId, 'source');
  assert.equal(normalizeGroupOutputBinding(JSON.parse(JSON.stringify(binding))).sourceNodeId, 'source');
  const nodes = [
    { id: 'source', type: 'textToImage', data: { output: { images: ['a.png', 'b.png'] } } },
    { id: 'other', type: 'textToImage', data: { output: { images: ['ignored.png'] } } },
  ];
  assert.deepEqual(collectGroupOutputAssets(nodes, ['source'], binding).map((asset) => asset.url), ['a.png', 'b.png']);
  nodes[0].data.output.images = ['new.png'];
  assert.deepEqual(collectGroupOutputAssets(nodes, ['source'], binding).map((asset) => asset.url), ['new.png']);
  assert.equal(normalizeGroupOutputBinding({ sourceGroupId: 'group' }).sourceGroupId, 'group');
});

function nativeConnectionHarness({ valid = false, member = false } = {}) {
  const canvas = readFileSync(new URL('../components/Canvas.jsx', import.meta.url), 'utf8');
  const start = canvas.indexOf('const onConnectEnd = useCallback(');
  const end = canvas.indexOf('\n\n  // 节点删除', start);
  const source = `${canvas.slice(start, end)}\nexports.onConnectEnd = onConnectEnd;`;
  const calls = [];
  const exports = {};
  runInNewContext(source, {
    exports, console: { info() {} },
    useCallback: (callback) => callback,
    setIsConnecting: (value) => calls.push(['connecting', value]),
    wrappingRef: { current: { querySelectorAll: () => [handle('group', 100, 100)] } },
    findGroupInputAtPoint,
    groups: [], collectGroupNodeIds: () => member ? ['source'] : [],
    toast: { error: (message) => calls.push(['error', message]) },
    groupExecution: { setOutputBinding: (id, binding) => calls.push(['bind', id, binding.sourceNodeId]) },
    setDropNodeMenu: (value) => calls.push(['menu', value]),
  });
  exports.onConnectEnd({ clientX: 150, clientY: 100 }, {
    isValid: valid, fromNode: { id: 'source' }, fromHandle: { type: 'source' },
  });
  return calls;
}

test('Canvas 实际 onConnectEnd 将普通节点输出绑定为分组输入，而不弹新增菜单', () => {
  const calls = nativeConnectionHarness();
  assert.ok(calls.some((call) => call[0] === 'bind' && call[1] === 'group' && call[2] === 'source'));
  assert.equal(calls.find((call) => call[0] === 'menu')[1], null);
});

test('原生有效节点连接保持优先，组内来源禁止反馈到本组', () => {
  assert.equal(nativeConnectionHarness({ valid: true }).some((call) => call[0] === 'bind'), false);
  const calls = nativeConnectionHarness({ member: true });
  assert.equal(calls.some((call) => call[0] === 'bind'), false);
  assert.ok(calls.some((call) => call[0] === 'error'));
});
