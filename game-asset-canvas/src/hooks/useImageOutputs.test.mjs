import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./useImageOutputs.js', import.meta.url), 'utf8');
const start = source.indexOf('export default function useImageOutputs');
const end = source.indexOf('\n/**', start);
const hookSource = source.slice(start, end).replace('export default ', '');

function setup() {
  let resolveDimensions, nextId = 0, nodes = [], groups = [];
  const counts = [];
  const dimensions = new Promise((resolve) => { resolveDimensions = resolve; });
  const bindings = {
    useCallback: (fn) => fn,
    genId: () => `node-${++nextId}`,
    NODE_TYPES: { imageDisplay: 'imageDisplay' }, NODE_META: {}, IMAGE_TAGS: { export: 'export' },
    dedupeTags: (tags) => tags,
    loadImageDimensions: () => dimensions,
    buildImageNodes: (_prev, urls) => ({ additions: urls.map((url) => ({ data: { images: [url] } })) }),
    setTimeout: (fn) => fn(),
  };
  const useImageOutputs = new Function(...Object.keys(bindings), `${hookSource}\nreturn useImageOutputs;`)(...Object.values(bindings));
  const hook = useImageOutputs({
    setNodes: (update) => { nodes = update(nodes); },
    setGroups: (update) => { groups = update(groups); },
    onPendingChange: (delta) => counts.push(delta),
  });
  return {
    hook, counts, get nodes() { return nodes; }, get groups() { return groups; },
    async complete() {
      resolveDimensions({ width: 100, height: 100 });
      for (let i = 0; i < 6; i++) await Promise.resolve();
    },
  };
}

test('图片尺寸预读开始立即阻止切页，节点写入后解除保护', async () => {
  const view = setup();
  const ids = view.hook.addImageNodesFromUrls(['image.png']);
  assert.deepEqual(view.counts, [1]);
  assert.deepEqual(view.nodes, []);
  await view.complete();
  assert.deepEqual(view.counts, [1, -1]);
  assert.equal(view.nodes[0].id, ids[0]);
});

test('分组图片预读期间保持保护，保留同步返回的节点标识', async () => {
  const view = setup();
  const ids = view.hook.addImageNodesGrouped(['a.png', 'b.png']);
  assert.deepEqual(view.groups[0].childNodeIds, ids);
  assert.deepEqual(view.counts, [1]);
  await view.complete();
  assert.deepEqual(view.nodes.map((node) => node.id), ids);
  assert.deepEqual(view.counts, [1, -1]);
});
