import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as pages from '../utils/canvas-pages.js';
import * as history from '../utils/canvas-history.js';
import { ensureEdgeIds } from '../utils/canvas-edges.js';
import { applyCanvasCollectionUpdate, summarizeCanvasUpdateValue, UPDATE_METHODS } from '../utils/canvas-state-updates.js';
import { removeEmptyOutputVersions } from '../utils/output-resources.js';

// 执行真实 hook，模拟 React 的提交阶段与可控保存回显，不依赖浏览器或真实配置。
const source = readFileSync(new URL('./useCanvasState.js', import.meta.url), 'utf8')
  .replace(/import[\s\S]*?from\s+'[^']+';/g, '')
  .replace('export default function useCanvasState', 'function useCanvasState');

function mount(initial = {}) {
  const slots = [], timers = new Set(), writes = [], listeners = new Map();
  const configs = new Map(Object.entries(initial));
  let index = 0, pendingEffects = [], dirty = false, current, workspace = 'a';
  const memo = (factory, deps) => {
    const slot = slots[index++] ||= {};
    if (!slot.deps || deps.some((value, i) => !Object.is(value, slot.deps[i]))) {
      slot.value = factory(); slot.deps = deps;
    }
    return slot.value;
  };
  const bindings = {
    ...pages, ...history, ensureEdgeIds, removeEmptyOutputVersions,
    applyCanvasCollectionUpdate, summarizeCanvasUpdateValue, UPDATE_METHODS,
    SAVE_DEBOUNCE: 1000,
    window: { AgentSpaces: { isConfigReady: () => true } },
    useState(initialValue) {
      const slot = slots[index++] ||= { value: initialValue };
      slot.set ||= (value) => {
        const next = typeof value === 'function' ? value(slot.value) : value;
        if (!Object.is(next, slot.value)) { slot.value = next; dirty = true; }
      };
      return [slot.value, slot.set];
    },
    useRef(value) { return slots[index++] ||= { current: value }; },
    useMemo: memo,
    useCallback: (callback, deps) => memo(() => callback, deps),
    useEffect(effect, deps) {
      const slot = slots[index++] ||= {};
      if (!slot.deps || deps.some((value, i) => !Object.is(value, slot.deps[i]))) {
        slot.deps = deps; pendingEffects.push({ slot, effect });
      }
    },
    canvasConfigPath: (id) => id,
    loadCanvas: (id) => configs.get(id) || null,
    onCanvasChanged(id, callback) {
      listeners.set(id, callback); return () => listeners.delete(id);
    },
    saveCanvas(id, state) {
      return new Promise((resolve) => writes.push({ id, state, finish() {
        configs.set(id, state); listeners.get(id)?.(state); resolve();
      } }));
    },
    debounce(callback) {
      let pending;
      const fn = (...args) => { fn.cancel(); pending = () => callback(...args); timers.add(pending); };
      fn.cancel = () => { timers.delete(pending); };
      return fn;
    },
  };
  const hook = new Function(...Object.keys(bindings), `${source}\nreturn useCanvasState;`)(...Object.values(bindings));
  const view = {
    writes,
    get state() { return current; },
    render(id = workspace) {
      workspace = id;
      for (let attempt = 0; attempt < 15; attempt++) {
        dirty = false; index = 0; pendingEffects = [];
        current = hook(workspace);
        const effects = pendingEffects;
        effects.forEach(({ slot }) => slot.cleanup?.());
        effects.forEach(({ slot, effect }) => { slot.cleanup = effect(); });
        if (!dirty) return;
      }
      throw new Error('hook did not settle');
    },
    flush() { const pending = [...timers]; timers.clear(); pending.forEach((fn) => fn()); },
    emit(id, state) { listeners.get(id)?.(state); view.render(); },
    unmount() { slots.forEach((slot) => slot.cleanup?.()); },
    async finishWrites() {
      let cursor = 0;
      while (cursor < writes.length) { writes[cursor++].finish(); await Promise.resolve(); }
      view.render();
    },
  };
  view.render();
  return view;
}

const node = (id) => ({ id, type: 'note', data: { title: id } });

test('旧画布迁移为页面 1，切页前保留防抖窗口内的节点、分组和视图', async () => {
  const view = mount({ a: { nodes: [node('old')], edges: [], groups: [] } });
  await view.finishWrites();
  assert.equal(view.state.pages[0].id, 'page-default');
  view.state.setNodes([node('edited')]);
  view.state.setGroups([{ id: 'group-a', nodeIds: ['edited'] }]);
  view.state.setViewport({ x: 50, y: 90, zoom: 0.6 });
  view.render();
  view.state.createPage({ name: '页面 2', description: '场景' }); view.render();
  assert.deepEqual(view.state.nodes, []);
  const second = view.state.activePageId;
  view.state.switchPage('page-default'); view.render();
  assert.equal(view.state.nodes[0].id, 'edited');
  assert.equal(view.state.groups[0].id, 'group-a');
  assert.deepEqual(view.state.viewport, { x: 50, y: 90, zoom: 0.6 });
  view.state.switchPage(second); view.render();
  assert.deepEqual(view.state.nodes, []);
  assert.deepEqual(view.state.viewport, { x: 0, y: 0, zoom: 1 });
  assert.equal(view.state.canUndo, false);
});

test('旧保存回显不能切回旧页面或覆盖快速切页后的状态', async () => {
  const view = mount({ a: { nodes: [node('a')], edges: [], groups: [] } });
  await view.finishWrites();
  view.state.setNodes([node('latest')]); view.render(); view.flush();
  const oldWrite = view.writes.at(-1);
  view.state.createPage({ name: '新页面' }); view.render();
  const nextPage = view.state.activePageId;
  oldWrite.finish(); await Promise.resolve(); view.render();
  assert.equal(view.state.activePageId, nextPage);
  assert.deepEqual(view.state.nodes, []);
  assert.equal(view.writes.at(-1).state.pages[0].nodes[0].id, 'latest');
});

test('页面信息编辑、刷新恢复、删除当前页及至少一页约束', async () => {
  const view = mount(); await view.finishWrites();
  view.state.createPage({ name: '第二页' }); view.render();
  const id = view.state.activePageId;
  view.state.editPage(id, { name: '角色', description: '角色设定' }); view.render();
  const saved = view.writes.at(-1).state;
  assert.equal(saved.pages[1].description, '角色设定');
  const restored = mount({ a: saved });
  assert.equal(restored.state.activePageId, id);
  assert.equal(restored.state.pages[1].name, '角色');
  restored.state.deletePage(id); restored.render();
  assert.equal(restored.state.activePageId, 'page-default');
  restored.state.deletePage('page-default'); restored.render();
  assert.equal(restored.state.pages.length, 1);
});

test('工作区切换前立即保存旧工作区，且不把新工作区数据写入旧路径', async () => {
  const view = mount({ a: { nodes: [node('a')], edges: [], groups: [] }, b: { nodes: [node('b')], edges: [], groups: [] } });
  await view.finishWrites();
  view.state.setNodes([node('a-edited')]); view.render();
  view.render('b');
  assert.equal(view.state.nodes[0].id, 'b');
  assert.ok(view.writes.some((write) => write.id === 'a' && write.state.nodes[0]?.id === 'a-edited'));
  assert.equal(view.writes.some((write) => write.id === 'a' && write.state.nodes[0]?.id === 'b'), false);
});

test('其他客户端的页面信息变更会同步到列表且不会产生保存循环', async () => {
  const view = mount(); await view.finishWrites();
  const before = view.writes.length;
  const state = structuredClone(view.writes.at(-1).state);
  state.pages[0].name = '远端编辑';
  view.emit('a', state);
  assert.equal(view.state.pages[0].name, '远端编辑');
  assert.equal(view.writes.length, before);
});


test('另一端恢复曾由本端保存的页面仍可同步，后台沿用请求标识但修改内容也可同步', async () => {
  const view = mount({ a: { nodes: [node('first')], edges: [], groups: [] } });
  await view.finishWrites();
  const first = structuredClone(view.writes[0].state);
  view.state.createPage({ name: '第二页' }); view.render();
  await view.finishWrites();
  // 远端切回内容完全相同的第一页，但拥有不同请求标识。
  view.emit('a', { ...first, clientMutationId: 'another-client-1' });
  assert.equal(view.state.activePageId, 'page-default');
  assert.equal(view.state.nodes[0].id, 'first');
  const background = structuredClone(first);
  background.nodes[0].data.title = '本地下载完成';
  background.pages[0].nodes = background.nodes;
  view.emit('a', background);
  assert.equal(view.state.nodes[0].data.title, '本地下载完成');
});
