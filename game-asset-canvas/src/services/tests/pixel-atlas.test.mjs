import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import library from '../lib/local-python-program.cjs';

const projectDir = fileURLToPath(new URL('../../..', import.meta.url));
const servicePath = fileURLToPath(new URL('../pixel-atlas.js', import.meta.url));
async function compile(run) {
  let source = (await readFile(servicePath, 'utf8')).replace(/^\s*import\s+.*$/gm, '').replace(/\bexport\s+default\s+/, 'module.exports = ');
  if (run) source = source.replace('library.createLocalPythonProgram({', 'createProgram({');
  const module = { exports: {} };
  return new Function('module', 'exports', 'createProgram', source + '\nreturn { handlers: module.exports, program };')(module, module.exports, definition => library.createLocalPythonProgram(definition, { run }));
}
function context(initial) {
  let config = initial;
  const history = [];
  return { projectId: `pixel-test-${crypto.randomUUID()}`, projectDir,
    readConfig: () => config,
    updateConfig(name, update) { assert.equal(name, 'pixel-atlas.json'); config = update(config); history.push({ ...config }); return config; }, history };
}

test('宿主 new Function 编译方式动态加载真实公共模块和三个兼容 handler', async () => {
  const { handlers } = await compile();
  assert.deepEqual(Object.keys(handlers), ['pixel_atlas_status', 'pixel_atlas_install', 'pixel_atlas_search']);
  assert.equal((await handlers.pixel_atlas_status({}, context())).status, 'unconfigured');
});

test('初始状态、重启中断、未就绪搜索及输入边界', async () => {
  const { handlers } = await compile();
  const ctx = context();
  assert.equal((await handlers.pixel_atlas_status({}, ctx)).status, 'unconfigured');
  await assert.rejects(handlers.pixel_atlas_search({ keyword: 'sword' }, ctx), /尚未就绪/);
  await assert.rejects(handlers.pixel_atlas_install({ installDir: 'relative' }, ctx), /绝对路径/);
  const status = await handlers.pixel_atlas_status({}, context({ status: 'installing', installDir: '/old', progress: 50 }));
  assert.equal(status.status, 'error'); assert.equal(status.stage, 'interrupted');
});

test('后台安装快速返回、并发去重、热重载复用任务且完成后共享 ready', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'pixel-atlas-service-'));
  const ctx = context();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const commands = [];
  const service = await compile(async (command, args, options = {}) => {
    commands.push({ command, args });
    if (args.includes('validate')) return JSON.stringify({ result: { count: 3 } });
    if (args.includes('install') && args.includes('--directory')) {
      options.onEvent({ stage: 'download', progress: 50, message: 'fixture progress' }); await gate;
      return JSON.stringify({ result: { dataDir: path.join(directory, 'data'), count: 3 } });
    }
    return '';
  });
  try {
    const responses = await Promise.all([1, 2].map(() => service.handlers.pixel_atlas_install({ installDir: directory, pythonCommand: 'python3' }, ctx)));
    assert.ok(responses.every(value => value.status === 'installing'));
    const reloaded = await compile();
    assert.equal((await reloaded.handlers.pixel_atlas_status({}, ctx)).status, 'installing');
    release(); await (await service.program(ctx)).whenIdle(ctx);
    const ready = await reloaded.handlers.pixel_atlas_status({}, ctx);
    assert.equal(ready.status, 'ready'); assert.equal(ready.progress, 100);
    assert.equal(commands.filter(value => value.args.includes('venv')).length, 1);
    assert.ok(ctx.history.some(value => value.stage === 'download' && value.progress === 50));
    assert.equal(commands[0].command, 'python3');
  } finally { release(); await (await service.program(ctx)).whenIdle(ctx); await rm(directory, { recursive: true, force: true }); }
});

test('安装失败落库并可重试，search 限100且请求经stdin传递', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'pixel-atlas-retry-'));
  const ctx = context(); let fail = true; let request;
  const service = await compile(async (_command, args, options = {}) => {
    if (fail) throw new Error('fixture install failure');
    if (args.includes('search')) { request = options.input; return JSON.stringify({ result: { results: [], total: 0, ...request } }); }
    if (args.includes('validate')) return JSON.stringify({ result: { count: 3 } });
    if (args.includes('install') && args.includes('--directory')) return JSON.stringify({ result: { dataDir: directory, count: 3 } });
    return '';
  });
  try {
    await service.handlers.pixel_atlas_install({ installDir: directory }, ctx); await (await service.program(ctx)).whenIdle(ctx);
    assert.equal((await service.handlers.pixel_atlas_status({}, ctx)).status, 'error');
    fail = false;
    await service.handlers.pixel_atlas_install({ installDir: directory }, ctx); await (await service.program(ctx)).whenIdle(ctx);
    assert.equal((await service.handlers.pixel_atlas_status({}, ctx)).status, 'ready');
    const output = await service.handlers.pixel_atlas_search({ keyword: '  sword; $(bad)  ', searchIn: 'subject', maxResults: 200 }, ctx);
    assert.equal(output.maxResults, 100); assert.deepEqual(request, { keyword: 'sword; $(bad)', searchIn: 'subject', maxResults: 100 });
    await assert.rejects(service.handlers.pixel_atlas_search({ keyword: 'a', searchIn: 'invalid' }, ctx), /searchIn/);
    await assert.rejects(service.handlers.pixel_atlas_search({ keyword: 'a', maxResults: -1 }, ctx), /正整数/);
  } finally { await (await service.program(ctx)).whenIdle(ctx); await rm(directory, { recursive: true, force: true }); }
});

test('存量 ready 配置无需迁移，重启后实际加载验证，损坏环境转 error', async () => {
  const good = await compile(async () => JSON.stringify({ result: { count: 3 } }));
  const config = { status: 'ready', installDir: '/fixture', dataDir: '/fixture/data', progress: 100 };
  assert.equal((await good.handlers.pixel_atlas_status({}, context(config))).status, 'ready');
  const bad = await compile(async () => { throw new Error('bad numpy'); });
  const value = await bad.handlers.pixel_atlas_status({}, context(config));
  assert.equal(value.status, 'error'); assert.match(value.error, /bad numpy/);
});

test('旧配置缺字段同步验证失败后可重装，业务失败清缓存后可重新验证', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'pixel-atlas-missing-config-'));
  const ctx = context({ status: 'ready', installDir: directory, progress: 100 });
  let validations = 0;
  const service = await compile(async (_command, args) => {
    if (args.includes('validate')) { validations += 1; return JSON.stringify({ result: { count: 3 } }); }
    if (args.includes('install') && args.includes('--directory')) return JSON.stringify({ result: { dataDir: path.join(directory, 'data'), count: 3 } });
    if (args.includes('search')) throw new Error('fixture business failure');
    return '';
  });
  try {
    const broken = await service.handlers.pixel_atlas_status({}, ctx);
    assert.equal(broken.status, 'error'); assert.match(broken.error, /缺少数据目录/);
    await service.handlers.pixel_atlas_install({ installDir: directory }, ctx); await (await service.program(ctx)).whenIdle(ctx);
    assert.equal((await service.handlers.pixel_atlas_status({}, ctx)).status, 'ready');
    const before = validations;
    await assert.rejects(service.handlers.pixel_atlas_search({ keyword: 'sword' }, ctx), /business failure/);
    assert.equal((await service.handlers.pixel_atlas_status({}, ctx)).status, 'ready');
    assert.equal(validations, before + 1);
  } finally { await (await service.program(ctx)).whenIdle(ctx); await rm(directory, { recursive: true, force: true }); }
});
