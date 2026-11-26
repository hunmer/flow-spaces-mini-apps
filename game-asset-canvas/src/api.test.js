import test from 'node:test';
import assert from 'node:assert/strict';
import api from './api.js';
import tools from './tools.js';

function assetContext() {
  const configs = new Map([
    ['workspaces.json', { activeId: 'ws-active' }],
    ['workspaces/ws-active/asset-library.json', { categories: [{
      id: 'docs', name: '设定', assets: [
        { id: 'md', name: 'style.MD', title: '美术风格', url: '/style.md', type: 'text', mimeType: 'text/markdown', text: '# 风格\n水彩' },
        { id: 'empty', name: 'empty.txt', url: '/empty.txt', type: 'text', text: '' },
        { id: 'old', name: 'legacy.txt', url: '/legacy.txt' },
        { id: 'img', name: 'hero.png', url: '/hero.png', thumb: '/hero-thumb.jpg' },
      ],
    }] }],
    ['workspaces/ws-other/asset-library.json', { categories: [] }],
  ]);
  const requests = [];
  return {
    configs, requests,
    readConfig: (path) => configs.get(path),
    writeConfig: (path, value) => configs.set(path, value),
    broadcast: () => {},
    requestClient: async (type, payload) => {
      requests.push({ type, payload });
      return { ok: true, nodeId: 'created', position: { x: 0, y: 0 } };
    },
  };
}

test('asset tools list active workspace metadata without text bodies and filter by type', async () => {
  const ctx = assetContext();
  const list = await api.list_assets({ type: 'text' }, ctx);
  assert.equal(list.workspaceId, 'ws-active');
  assert.equal(list.totalAssets, 3);
  assert.equal(list.categories[0].assets[0].title, '美术风格');
  assert.equal(list.categories[0].assets[0].text, undefined);
  assert.deepEqual(list.categories[0].assets[0].reference, {
    workspaceId: 'ws-active', categoryId: 'docs', assetId: 'md', url: '/style.md',
  });
  const image = await api.list_assets({ categoryId: 'docs', type: 'image' }, ctx);
  assert.equal(image.assets.length, 1);
  assert.equal(image.assets[0].thumb, '/hero-thumb.jpg');
  const other = await api.list_assets({ workspaceId: 'ws-other' }, ctx);
  assert.equal(other.totalAssets, 0);
  assert.equal((await api.get_asset({ assetId: 'md', workspaceId: 'ws-other' }, ctx)).ok, false);
});

test('get_asset returns text and image templates that create nodes with source references', async () => {
  const ctx = assetContext();
  const found = await api.find_asset_by_name({ fileName: '美术风格', exact: true }, ctx);
  assert.equal(found.items[0].id, 'md');
  const detail = await api.get_asset({ assetId: 'md' }, ctx);
  assert.equal(detail.asset.text, '# 风格\n水彩');
  assert.equal(detail.nodeTemplate.type, 'text');
  assert.equal((await api.add_node(detail.nodeTemplate, ctx)).ok, true);
  assert.equal(ctx.requests[0].payload.data.output.text, '# 风格\n水彩');
  assert.equal(ctx.requests[0].payload.data.assetReferences[0].assetId, 'md');
  const image = await api.get_asset({ assetId: 'img' }, ctx);
  assert.equal(image.nodeTemplate.type, 'imageDisplay');
  assert.deepEqual(image.nodeTemplate.data.images, ['/hero.png']);
  assert.equal(image.nodeTemplate.data.resources[0].thumb, '/hero-thumb.jpg');
  assert.equal((await api.get_asset({ assetId: 'empty' }, ctx)).nodeTemplate.data.output.text, '');
  assert.equal((await api.get_asset({ assetId: 'old' }, ctx)).nodeTemplate, null);
  assert.equal((await api.get_asset({ assetId: 'md', categoryId: 'wrong' }, ctx)).ok, false);
  assert.equal((await api.get_asset({}, ctx)).ok, false);
});

test('get_asset is exposed as an agent tool and add_asset retains text metadata', async () => {
  assert.ok(tools.some((tool) => tool.name === 'get_asset' && tool.inputSchema.required.includes('assetId')));
  const ctx = assetContext();
  const added = await api.add_asset({ categoryId: 'docs', fileName: 'rules.txt', url: '/rules.txt', text: '规则', mimeType: 'text/plain' }, ctx);
  assert.equal(added.ok, true);
  const detail = await api.get_asset({ assetId: added.assetId }, ctx);
  assert.equal(detail.asset.type, 'text');
  assert.equal(detail.asset.text, '规则');
});


test('add_nodes sends structured params when tool data arrives as $text', async () => {
  const requests = [];
  const ctx = {
    requestClient: async (type, payload) => {
      requests.push({ type, payload });
      return { ok: true, nodeIds: ['new-1'], edges: { created: 0, skipped: 0, invalid: 0 } };
    },
  };

  const result = await api.add_nodes({
    nodes: [{
      type: 'editImage',
      data: { $text: '{"params":{"prompt":"expression sheet","aspect":"1:1"}}' },
    }],
  }, ctx);

  assert.equal(result.ok, true);
  assert.deepEqual(requests[0].payload.nodes[0].data, {
    params: { prompt: 'expression sheet', aspect: '1:1' },
  });
});

test('update_nodes rejects malformed $text before sending an RPC', async () => {
  let requested = false;
  const result = await api.update_nodes({
    nodes: [{ nodeId: 'node-1', data: { $text: '{bad json' } }],
  }, {
    requestClient: async () => {
      requested = true;
      return { ok: true };
    },
  });

  assert.equal(result.ok, false);
  assert.equal(requested, false);
  assert.match(result.message, /不是合法 JSON/);
});

test('add_nodes forwards autoLayout options to the canvas RPC', async () => {
  const requests = [];
  const result = await api.add_nodes({
    nodes: [{ type: 'note' }, { type: 'note' }],
    autoLayout: { direction: 'TB', grid: { rows: 2, columns: 1, horizontalGap: 20, verticalGap: 30 } },
  }, {
    requestClient: async (type, payload) => {
      requests.push({ type, payload });
      return { ok: true, nodeIds: ['a', 'b'], edges: { created: 0 } };
    },
  });

  assert.equal(result.ok, true);
  assert.deepEqual(requests[0].payload.autoLayout, {
    direction: 'TB',
    grid: { rows: 2, columns: 1, horizontalGap: 20, verticalGap: 30 },
  });
});

test('arrange_group accepts grid gaps greater than 300', async () => {
  const requests = [];
  const result = await api.arrange_group({
    groupName: 'large-gap',
    grid: { rows: 1, columns: 2, horizontalGap: 1200, verticalGap: 800 },
  }, {
    requestClient: async (type, payload) => {
      requests.push({ type, payload });
      return { ok: true, groupName: 'large-gap', arrangedCount: 2 };
    },
  });

  assert.equal(result.ok, true);
  assert.equal(requests[0].payload.grid.horizontalGap, 1200);
  assert.equal(requests[0].payload.grid.verticalGap, 800);
});

test('canvas versions can be created, listed, and restored', async () => {
  const config = new Map();
  const requests = [];
  const ctx = {
    readConfig: (path) => config.get(path),
    writeConfig: (path, value) => config.set(path, value),
    broadcast: () => {},
    requestClient: async (type, payload) => {
      requests.push({ type, payload });
      if (type === 'canvas.getCanvasSnapshot') {
        return { ok: true, nodes: [{ id: 'n1', type: 'note', data: { text: 'v1' }, position: { x: 1, y: 2 } }], edges: [], groups: [] };
      }
      return { ok: true };
    },
  };
  const created = await api.create_canvas_version({ name: '版本一' }, ctx);
  const listed = await api.list_canvas_versions({}, ctx);
  const restored = await api.restore_canvas_version({ versionId: created.id }, ctx);
  assert.equal(created.ok, true);
  assert.equal(listed.total, 1);
  assert.equal(restored.ok, true);
  assert.equal(requests.at(-1).type, 'canvas.restoreCanvas');
  assert.equal(requests.at(-1).payload.nodes[0].data.text, 'v1');
});

test('add_node accepts imageToImage alias and maps it to canvas editImage', async () => {
  const requests = [];
  const result = await api.add_node({
    type: 'imageToImage',
    data: { params: { prompt: 'redesign the shield' } },
  }, {
    requestClient: async (type, payload) => {
      requests.push({ type, payload });
      return { ok: true, nodeId: 'n1', position: { x: 1, y: 2 } };
    },
  });

  assert.equal(result.ok, true);
  // 下发画布 RPC 用内部类型 editImage（前端节点注册表/存量数据仍是旧名）
  assert.equal(requests[0].payload.type, 'editImage');
  assert.deepEqual(requests[0].payload.data, { params: { prompt: 'redesign the shield' } });
  // 回传 agent 统一用正式名 imageToImage / 图生图
  assert.equal(result.type, 'imageToImage');
  assert.equal(result.typeLabel, '图生图');
});

test('add_nodes accepts imageToImage alias and normalizes each spec type', async () => {
  const requests = [];
  const result = await api.add_nodes({
    nodes: [{ type: 'imageToImage' }, { type: 'editImage' }],
  }, {
    requestClient: async (type, payload) => {
      requests.push({ type, payload });
      return { ok: true, nodeIds: ['a', 'b'], edges: { created: 0 } };
    },
  });

  assert.equal(result.ok, true);
  assert.equal(requests[0].payload.nodes[0].type, 'editImage');
  assert.equal(requests[0].payload.nodes[1].type, 'editImage');
});
