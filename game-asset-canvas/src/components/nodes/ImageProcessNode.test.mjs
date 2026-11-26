import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// 执行组件实际的自动运行区块，模拟 effect 清理与防抖计时，不依赖浏览器。
const source = readFileSync(new URL('./ImageProcessNode.jsx', import.meta.url), 'utf8');
const start = source.indexOf('  const isAutoRun =');
const end = source.indexOf('  const handleGridDataChange =', start);
assert.ok(start >= 0 && end > start);
const renderAutoRun = new Function(
  'processor', 'running', 'uploading', 'inputImages', 'multipleIn', 'minInputs',
  'processorParams', 'useRef', 'useEffect', 'handleRun', 'setTimeout', 'clearTimeout',
  source.slice(start, end),
);

function mount() {
  const ref = { current: null }, timers = new Map(), calls = [];
  let previous, cleanup, timerId = 0;
  const state = { processor: { autoRun: true }, running: false, uploading: false,
    inputImages: ['input.png'], processorParams: { scale: 2 } };
  return {
    calls,
    timers,
    render(patch = {}) {
      Object.assign(state, patch);
      const params = state.processorParams, images = state.inputImages;
      renderAutoRun(state.processor, state.running, state.uploading, images, false, 1, params,
        () => ref,
        (effect, deps) => {
          if (previous && deps.every((value, i) => Object.is(value, previous[i]))) return;
          cleanup?.();
          previous = deps;
          cleanup = effect();
        },
        // 实际组件每次渲染重新派生 inputImages，handleRun 引用随之变化。
        () => calls.push({ params, images }),
        (callback, delay) => {
          assert.equal(delay, 300);
          const id = ++timerId;
          timers.set(id, callback);
          return id;
        },
        id => timers.delete(id));
    },
    flush() {
      const pending = [...timers.values()];
      timers.clear();
      pending.forEach(callback => callback());
    },
    unmount() { cleanup?.(); },
  };
}

test('加载已有画布不重跑，参数变更后自动运行且不重复', () => {
  const view = mount();
  view.render(); view.flush();
  assert.equal(view.calls.length, 0);
  view.render({ processorParams: { scale: 4 } });
  assert.equal(view.calls.length, 0);
  view.flush();
  assert.deepEqual(view.calls, [{ params: { scale: 4 }, images: ['input.png'] }]);
  view.render(); view.flush();
  assert.equal(view.calls.length, 1);
});

test('防抖期间相同参数的重渲染不会吞掉待执行任务', () => {
  const view = mount();
  view.render();
  view.render({ processorParams: { scale: 4 } });
  view.render({ processorParams: { scale: 4 } });
  assert.equal(view.timers.size, 1);
  view.flush();
  assert.equal(view.calls.length, 1);
});

test('连续修改合并为最新参数的一次执行', () => {
  const view = mount();
  view.render();
  view.render({ processorParams: { scale: 3 } });
  view.render({ processorParams: { scale: 5 } });
  view.render({ processorParams: { scale: 8 } });
  view.flush();
  assert.deepEqual(view.calls.map(call => call.params), [{ scale: 8 }]);
});

test('运行中或上传中暂缓，恢复就绪后使用最新参数执行', () => {
  for (const flag of ['running', 'uploading']) {
    const view = mount();
    view.render();
    view.render({ processorParams: { scale: 4 } });
    view.render({ [flag]: true, processorParams: { scale: 6 } });
    view.flush();
    assert.equal(view.calls.length, 0);
    view.render({ [flag]: false }); view.flush();
    assert.deepEqual(view.calls.map(call => call.params), [{ scale: 6 }]);
  }
});

test('输入变更自动执行，无输入、非自动处理器和卸载时不执行', () => {
  const view = mount();
  view.render();
  view.render({ inputImages: ['next.png'] }); view.flush();
  assert.deepEqual(view.calls.map(call => call.images), [['next.png']]);
  view.render({ inputImages: [] }); view.flush();
  assert.equal(view.calls.length, 1);
  view.render({ inputImages: ['last.png'], processor: { autoRun: false } }); view.flush();
  assert.equal(view.calls.length, 1);
  view.render({ processor: { autoRun: true } });
  view.unmount(); view.flush();
  assert.equal(view.calls.length, 1);
});
