import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import shared from '../ai_image_video/src/services/shared.js';
import history from '../ai_image_video/src/services/history.js';
import { buildWorkflowArgs, loadWorkflowModels, readVisibleModels } from '../ai_image_video/src/utils/providers.js';

const manifest = JSON.parse(readFileSync(new URL('../ai_image_video/manifest.json', import.meta.url)));
const [upload, text, image] = manifest.enabledWorkflows;
const model = 'imgapi+seedream-5.5';
const meta = { creatorName: 'alice', mode: 'text_to_image' };
const input = { model, prompt: '风景', aspect: '1:1', size: '1k' };
function setup() {
  const config = { 'generation-history.json': [{ id: 'other', creatorName: 'bob', url: 'https://example.org/art.jpg' }] };
  const calls = [];
  const ctx = {
    user: { id: 'alice', role: 'user' },
    readConfig: key => config[key],
    writeConfig: (key, value) => config[key] = value,
    updateConfig: (key, fn) => config[key] = fn(config[key]),
    invokeService: (name, args) => history[name](args, ctx),
    getWorkflowParameterOptions: id => [text, image].includes(id) ? [model] : [],
    runWorkflow: async (_, id, args) => {
      calls.push({ id, args });
      const output = id === upload ? { urls: ['https://example.org/ref.jpg'] } : { result: ['https://example.org/art.jpg'] };
      if (id === upload) return { status: 'completed', steps: [
        { nodeType: 'end', nodeId: 'node_1783937424474_end', output },
        { nodeType: 'end', output: { url: 'https://example.org/inner.jpg' } },
      ] };
      return { status: 'completed', steps: [{ status: 'skipped', error: 'Inactive branch' }, { nodeType: 'end', output }] };
    },
  };
  const invoke = async (action, params) => shared.sharedWorkspace({ action, params }, ctx);
  return { ctx, config, calls, invoke };
}

test('分享模型、文生图、计费与历史按登录账号隔离', async t => {
  assert.equal(manifest.requireLogin, true);
  const { invoke, calls, config } = setup();
  globalThis.window = { AgentSpaces: { getWorkflowParameterOptions: (workflowId, key) => invoke('options', { workflowId, key }) } };
  t.after(() => delete globalThis.window);
  const modes = await loadWorkflowModels();
  assert.deepEqual(readVisibleModels(modes), [model]);
  const args = buildWorkflowArgs(meta.mode, { ...input, resolution: '1k' }, modes);
  const { items } = await invoke('generate', { input: { ...args.input, extra: true }, meta });
  assert.deepEqual(calls, [{ id: text, args: input }]);
  const page = await invoke('list_results', {});
  assert.equal(page.total, 1);
  assert.deepEqual(page.options.creatorName, ['alice']);
  assert.equal(page.items[0].url, items[0].url);
  assert.deepEqual(await invoke('download_images', { ids: ['other'] }), []);
  await invoke('clear_results');
  assert.equal(config['generation-history.json'][0].creatorName, 'bob');
  assert.ok((await invoke('get_billing_stats', { creatorName: 'bob' })).total.costCents > 0);
});

test('分块上传完成后使用公网参考图生成，清理临时文件', async t => {
  const { ctx, invoke, calls } = setup();
  ctx.projectDir = mkdtempSync(join(tmpdir(), 'ai-image-'));
  t.after(() => rmSync(ctx.projectDir, { recursive: true, force: true }));
  const chunk = { uploadId: crypto.randomUUID(), ext: 'jpg', size: 4, data: 'YWI=' };
  assert.equal(await invoke('upload', { ...chunk, offset: 0 }), null);
  const { url } = await invoke('upload', { ...chunk, offset: 2 });
  assert.equal(calls[0].id, upload);
  assert.equal(existsSync(calls[0].args.urls[0]), false);
  await invoke('generate', { meta: { ...meta, mode: 'image_to_image' }, input: { ...input, images: [url] } });
  assert.deepEqual(calls[1], { id: image, args: { ...input, images: [url], imageSource: 'public' } });
});

test('拒绝未授权调用、伪造身份和本地路径，失败不写入历史', async () => {
  const { ctx, invoke, calls } = setup();
  await assert.rejects(invoke('add_results', {}));
  await assert.rejects(invoke('generate', { meta: { ...meta, creatorName: 'bob' }, input }));
  await assert.rejects(invoke('generate', { meta, input: { ...input, model: 'other' } }));
  for (const url of ['file:///tmp/x', 'http://127.0.0.1/private']) {
    await assert.rejects(invoke('generate', { meta: { ...meta, mode: 'image_to_image' }, input: { ...input, images: [url] } }));
  }
  assert.equal(calls.length, 0);
  ctx.runWorkflow = async () => ({ status: 'failed' });
  await assert.rejects(invoke('generate', { input, meta }));
  assert.equal((await invoke('list_results')).total, 0);
  ctx.user.role = 'guest';
  await assert.rejects(invoke('generate', { input, meta }));
});
