import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import library from '../lib/local-python-program.cjs';
const { createLocalPythonProgram, runProcess, parseResult } = library;
const projectDir = fileURLToPath(new URL('../../..', import.meta.url));
function context() {
  const values = new Map();
  return { projectDir, projectId: crypto.randomUUID(), readConfig: key => values.get(key), updateConfig(key, fn) { const value = fn(values.get(key)); values.set(key, value); return value; }, values };
}
// 第二个程序不使用 atlas 的 dataDir/count 协议，证明公共代码与图标数据无耦合。
function definition(id = 'fixture-tool') {
  return { id, sourceDir: 'src/python', files: ['pixel_atlas.py'], script: 'pixel_atlas.py', requirements: null,
    installArgs: config => ['prepare-tool', config.installDir], validateArgs: config => ['check-tool', config.modelVersion],
    installResult(value) { if (!value.modelVersion) throw new Error('模型缺失'); return { modelVersion: value.modelVersion }; },
    validateResult(value) { if (!value.usable) throw new Error('模型不可用'); } };
}
function fakeRun(_command, args, options = {}) {
  if (args.includes('prepare-tool')) { options.onEvent?.({ stage: 'model', progress: 70 }); return Promise.resolve(JSON.stringify({ result: { modelVersion: 'v2' } })); }
  if (args.includes('check-tool')) return Promise.resolve(JSON.stringify({ result: { usable: true } }));
  return Promise.resolve('');
}

test('真实子进程解析多行进度、尾行和 UTF-8，并处理失败和超时', async () => {
  const events = [];
  const output = await runProcess(process.execPath, ['-e', 'console.log(JSON.stringify({stage:"download",message:"下载中"}));process.stdout.write(JSON.stringify({result:{count:3}}))'], { onEvent: event => events.push(event) });
  assert.equal(events[0].message, '下载中'); assert.deepEqual(parseResult(output), { count: 3 }); assert.equal(events.length, 2);
  await assert.rejects(runProcess(process.execPath, ['-e', 'console.error("fixture failed");process.exit(2)']), /fixture failed/);
  await assert.rejects(runProcess(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeout: 30 }), /超时/);
});

test('两个不同程序使用同一工厂且状态、目录、配置和业务调用彼此独立', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'local-program-independent-'));
  const ctx = context(); const a = createLocalPythonProgram(definition('fixture-tool'), { run: fakeRun }); const b = createLocalPythonProgram(definition('second-tool'), { run: fakeRun });
  try {
    await Promise.all([a.install({ installDir: path.join(root, 'a') }, ctx), b.install({ installDir: path.join(root, 'b') }, ctx)]);
    await Promise.all([a.whenIdle(ctx), b.whenIdle(ctx)]);
    assert.equal((await a.status({}, ctx)).status, 'ready'); assert.equal((await b.status({}, ctx)).status, 'ready');
    assert.equal(ctx.values.size, 2); assert.equal(ctx.values.get('local-programs/fixture-tool.json').modelVersion, 'v2');
    assert.notEqual(ctx.values.get('local-programs/fixture-tool.json').installDir, ctx.values.get('local-programs/second-tool.json').installDir);
    assert.equal(await b.runReady(ctx, ({ config }) => config.modelVersion), 'v2');
    assert.ok((await readFile(path.join(root, 'a', '.local-python-program.json'), 'utf8')).includes('fixture-tool'));
  } finally { await Promise.all([a.whenIdle(ctx), b.whenIdle(ctx)]); await rm(root, { recursive: true, force: true }); }
});

test('跨程序并发占用相同目录时只有一个成功，后续重试也不能覆盖环境', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'local-program-conflict-')); const ctx = context();
  const programs = ['first-tool', 'second-tool'].map(id => createLocalPythonProgram(definition(id), { run: fakeRun }));
  try {
    await Promise.all(programs.map(p => p.install({ installDir: directory }, ctx))); await Promise.all(programs.map(p => p.whenIdle(ctx)));
    const statuses = await Promise.all(programs.map(p => p.status({}, ctx)));
    assert.deepEqual(statuses.map(x => x.status).sort(), ['error', 'ready']);
    assert.match(statuses.find(x => x.status === 'error').error, /占用/);
    const loser = programs[statuses.findIndex(x => x.status === 'error')];
    await loser.install({ installDir: directory }, ctx); await loser.whenIdle(ctx);
    assert.match((await loser.status({}, ctx)).error, /占用/);
  } finally { await Promise.all(programs.map(p => p.whenIdle(ctx))); await rm(directory, { recursive: true, force: true }); }
});

test('安装命令成功但真实验证失败不能进入 ready，重试可恢复', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'local-program-validation-')); const ctx = context(); let valid = false;
  const program = createLocalPythonProgram(definition(), { run: (cmd, args, opts) => args.includes('check-tool') ? Promise.resolve(JSON.stringify({ result: { usable: valid } })) : fakeRun(cmd, args, opts) });
  try {
    await program.install({ installDir: directory }, ctx); await program.whenIdle(ctx); assert.equal((await program.status({}, ctx)).status, 'error');
    valid = true; await program.install({ installDir: directory }, ctx); await program.whenIdle(ctx); assert.equal((await program.status({}, ctx)).status, 'ready');
  } finally { await program.whenIdle(ctx); await rm(directory, { recursive: true, force: true }); }
});

test('runReady 串行业务调用，失败后队列可继续', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'local-program-queue-')); const ctx = context(); const p = createLocalPythonProgram(definition(), { run: fakeRun });
  try {
    await p.install({ installDir: directory }, ctx); await p.whenIdle(ctx);
    const order = []; let release; const gate = new Promise(resolve => { release = resolve; }); let entered; const started = new Promise(resolve => { entered = resolve; });
    const first = p.runReady(ctx, async () => { order.push('start'); entered(); await gate; order.push('end'); });
    await started; const second = p.runReady(ctx, () => { order.push('second'); });
    release(); await Promise.all([first, second]); assert.deepEqual(order, ['start', 'end', 'second']);
    await assert.rejects(p.runReady(ctx, () => { throw new Error('business failed'); }), /business failed/);
    assert.equal(await p.runReady(ctx, () => 42), 42);
  } finally { await p.whenIdle(ctx); await rm(directory, { recursive: true, force: true }); }
});

test('配置中断与新程序输入校验不依赖 atlas', async () => {
  const ctx = context(); const p = createLocalPythonProgram(definition(), { run: fakeRun });
  assert.equal((await p.status({}, ctx)).status, 'unconfigured');
  await assert.rejects(p.install({ installDir: 'relative' }, ctx), /绝对路径/);
  await assert.rejects(p.install({ installDir: tmpdir(), pythonCommand: 'py\nBAD' }, ctx), /命令/);
  ctx.values.set('local-programs/fixture-tool.json', { status: 'installing', installDir: '/interrupted' });
  assert.equal((await p.status({}, ctx)).stage, 'interrupted');
  assert.throws(() => createLocalPythonProgram({ ...definition(), files: ['../escape'] }), /相对路径/);
});
