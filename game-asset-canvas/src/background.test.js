import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('background download finds a node on an inactive page without changing the current page or unrelated history', async () => {
  const original = 'https://cdn.example.com/inactive.png';
  const path = 'workspaces/ws-pages/canvas.json';
  const active = { id: 'page-a', nodes: [{ id: 'active', data: { output: { images: ['active.png'] } } }], edges: [], groups: [], viewport: { x: 3, y: 4, zoom: 2 } };
  const inactive = { id: 'page-b', nodes: [{ id: 'inactive', data: { output: { images: [original] } } }], edges: [], groups: [] };
  const historyPath = 'workspaces/ws-pages/generation-history.json';
  const unrelated = { id: 'unrelated', nodeId: 'active', images: [original] };
  const { ctx, configs } = createContext({
    [path]: { ...active, activePageId: active.id, pages: [active, inactive] },
    [historyPath]: [{ id: 'history-inactive', nodeId: 'inactive', images: [original] }, unrelated],
  });
  const result = await loadHandler()({
    type: 'persist-images', taskId: 'inactive-task', workspaceId: 'ws-pages', nodeId: 'inactive', urls: [original],
  }, ctx);
  const state = configs.get(path);
  assert.equal(result.nodeUpdated, true);
  assert.equal(state.activePageId, active.id);
  assert.deepEqual(state.pages[0], active);
  assert.deepEqual(state.nodes, active.nodes);
  assert.deepEqual(state.viewport, active.viewport);
  assert.deepEqual(state.pages[1].nodes[0].data.output.images, [result.mappings[0].localUrl]);
  assert.deepEqual(configs.get(historyPath)[0].images, [result.mappings[0].localUrl]);
  assert.deepEqual(configs.get(historyPath)[1], unrelated);
});

test('background download updates the frozen group run on an inactive page and keeps active page mirror consistent', async () => {
  const original = 'https://cdn.example.com/inactive-run.png';
  const path = 'workspaces/ws-pages/canvas.json';
  const active = { id: 'page-a', nodes: [], edges: [], groups: [] };
  const group = {
    id: 'group-b', batchExecution: { assets: { activeId: 'run-b', runs: [{
      id: 'run-b', nodeIds: { template: 'exec-b' }, nodeStates: { template: { output: { images: [original] } } },
    }] } },
  };
  const inactive = { id: 'page-b', nodes: [{ id: 'template', data: { output: { images: [original] } } }], groups: [group] };
  const { ctx, configs } = createContext({ [path]: { ...active, activePageId: active.id, pages: [active, inactive] } });
  const result = await loadHandler()({
    type: 'persist-images', taskId: 'inactive-run', workspaceId: 'ws-pages', nodeId: 'template', urls: [original],
    executionTarget: { groupId: 'group-b', mode: 'assets', runId: 'run-b', templateNodeId: 'template', nodeId: 'exec-b' },
  }, ctx);
  const state = configs.get(path);
  assert.equal(result.nodeUpdated, true);
  assert.deepEqual(state.nodes, []);
  assert.deepEqual(state.groups, []);
  assert.deepEqual(state.pages[0], active);
  const page = state.pages[1];
  assert.deepEqual(page.groups[0].batchExecution.assets.runs[0].nodeStates.template.output.images, [result.mappings[0].localUrl]);
  assert.deepEqual(page.nodes[0].data.output.images, [result.mappings[0].localUrl]);
});

test('background download mirrors updates of the current page into legacy top-level fields', async () => {
  const original = 'https://cdn.example.com/current.png';
  const path = 'workspaces/ws-pages/canvas.json';
  const active = { id: 'page-a', nodes: [{ id: 'current', data: { output: { images: [original] } } }], edges: [], groups: [] };
  const { ctx, configs } = createContext({ [path]: { ...active, activePageId: active.id, pages: [active] } });
  const result = await loadHandler()({
    type: 'persist-images', taskId: 'current-task', workspaceId: 'ws-pages', nodeId: 'current', urls: [original],
  }, ctx);
  const state = configs.get(path);
  assert.deepEqual(state.nodes, state.pages[0].nodes);
  assert.deepEqual(state.nodes[0].data.output.images, [result.mappings[0].localUrl]);
});

function loadHandler() {
  const source = fs.readFileSync(new URL('./background.js', import.meta.url), 'utf8')
    .replace(/\bexport\s+default\s+/, 'module.exports = ');
  const module = { exports: {} };
  new Function('module', 'exports', source)(module, module.exports);
  return module.exports;
}

function createContext(initial) {
  const configs = new Map(Object.entries(initial || {}));
  return {
    configs,
    ctx: {
      readConfig: (path) => configs.get(path) ?? null,
      updateConfig: (path, updater) => {
        const next = updater(configs.get(path) ?? null);
        configs.set(path, next);
        return next;
      },
      saveImage: async (url) => ({
        filePath: `C:/saved/${url.split('/').at(-1)}`,
        httpUrl: `/api/mini-apps/game-asset-canvas/data/file?path=${encodeURIComponent(url.split('/').at(-1))}`,
      }),
    },
  };
}

test('background image download replaces normal node outputs and history', async () => {
  const handler = loadHandler();
  const original = 'https://cdn.example.com/hero.png';
  const canvasPath = 'workspaces/ws-1/canvas.json';
  const historyPath = 'workspaces/ws-1/generation-history.json';
  const { ctx, configs } = createContext({
    [canvasPath]: {
      nodes: [{
        id: 'node-1',
        data: {
          output: { images: [original], resources: [{ id: 'r1', url: original, thumb: original }] },
          versions: [{ output: { images: [original] } }],
        },
      }],
      groups: [],
    },
    [historyPath]: [{ id: 'hist-1', nodeId: 'node-1', images: [original] }],
  });

  const result = await handler({
    type: 'persist-images',
    taskId: 'task-1',
    workspaceId: 'ws-1',
    nodeId: 'node-1',
    historyId: 'hist-1',
    urls: [original],
  }, ctx);

  const localUrl = result.mappings[0].localUrl;
  const data = configs.get(canvasPath).nodes[0].data;
  assert.deepEqual(data.output.images, [localUrl]);
  assert.equal(data.output.resources[0].url, localUrl);
  assert.equal(data.output.resources[0].thumb, localUrl);
  assert.deepEqual(data.versions[0].output.images, [localUrl]);
  assert.deepEqual(configs.get(historyPath)[0].images, [localUrl]);
  assert.equal(configs.get('download-queue.json')[0].status, 'done');
  assert.equal(configs.get('download-queue.json')[0].nodeUpdated, true);
});

test('background image download updates only the frozen group run', async () => {
  const handler = loadHandler();
  const original = 'https://cdn.example.com/run.png';
  const canvasPath = 'workspaces/ws-2/canvas.json';
  const target = {
    groupId: 'group-1', mode: 'assets', runId: 'run-b',
    templateNodeId: 'node-1', nodeId: 'exec-run-b-node-1',
  };
  const { ctx, configs } = createContext({
    [canvasPath]: {
      nodes: [{ id: 'node-1', data: { output: { images: ['active.png'] } } }],
      groups: [{
        id: 'group-1',
        batchExecution: {
          mode: 'assets',
          assets: {
            activeId: 'run-a',
            runs: [
              { id: 'run-a', nodeIds: { 'node-1': 'exec-run-a-node-1' }, nodeStates: { 'node-1': { output: { images: ['active.png'] } } } },
              { id: 'run-b', nodeIds: { 'node-1': 'exec-run-b-node-1' }, nodeStates: { 'node-1': { output: { images: [original] } } } },
            ],
          },
        },
      }],
    },
    'workspaces/ws-2/generation-history.json': [],
  });

  const result = await handler({
    type: 'persist-images', taskId: 'task-2', workspaceId: 'ws-2',
    nodeId: 'node-1', executionTarget: target, urls: [original],
  }, ctx);

  const canvas = configs.get(canvasPath);
  const runs = canvas.groups[0].batchExecution.assets.runs;
  assert.deepEqual(canvas.nodes[0].data.output.images, ['active.png']);
  assert.deepEqual(runs[0].nodeStates['node-1'].output.images, ['active.png']);
  assert.deepEqual(runs[1].nodeStates['node-1'].output.images, [result.mappings[0].localUrl]);
});
