import service from '../video_storyboard/src/services/queue.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, generation, mergeGenerated, end, insert, remove, boundary } from '../video_storyboard/src/model.js';
import { sample } from '../video_storyboard/src/sample.js';

test('项目支持中文字段、时间空档和 JSON 往返', () => {
  const project = normalize({ 项目标题: '短片', 注释: '测试', 分辨率: '1080×1920',
    素材列表: [{ id: '船', url: 'https://example.org/boat.png' }],
    片段列表: [{ 开始时间: 2, 时长: 3.3, 视频提示词: '靠近@[船]', 字幕: '傍晚', 引用的素材列表: ['船'] }, { 时长: 1 }] });
  assert.equal(project.clips[1].start, 5.3);
  assert.equal(project.clips[0].sourceId, '船');
  assert.equal(project.clips[0].resolution, '1080x1920');
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(project))), project);
  assert.throws(() => normalize({ clips: [{ duration: 3 }, { start: 2, duration: 3 }] }), /重叠/);
  assert.throws(() => normalize({ clips: [{ duration: 3, assetIds: ['无效'] }] }), /找不到素材/);
});

test('边界按选择状态单独调长或等量分配，最短 0.1 秒', () => {
  const { clips } = normalize(sample);
  const lengths = rows => rows.map(c => c.duration);
  assert.deepEqual(lengths(boundary(clips, 0, 'shot0', 1)), [6, 5, 5, 5]);
  assert.deepEqual(lengths(boundary(clips, 0, 'shot1', -1)), [5, 6, 5, 5]);
  for (const delta of [-15, -1.5, 0, 2.5, 20]) {
    const moved = boundary(clips, 0, null, delta);
    assert.equal(end(moved[0]), moved[1].start);
    assert.equal(end(moved[1]), 10);
    assert.ok(moved.every(c => c.duration >= .1));
    assert.deepEqual(moved.slice(2), clips.slice(2));
  }
  assert.deepEqual(lengths(clips), [5,5,5,5]);
});

test('在首尾及中间插入后删除，恢复原时间线', () => {
  const project = normalize(sample);
  for (const i of [0, 1, project.clips.length]) {
    const clips = insert(project, i);
    assert.equal(end(clips.at(-1)), 25);
    assert.deepEqual(remove(clips, i), project.clips);
  }
});

test('Mixed 序号跟随 LibTV 的实际素材顺序，重复引用保持相同序号', () => {
  const assets = [{ id: 'v', type: 'video' }, { id: 'i', type: 'image' }];
  const { input, refs } = generation({ prompt: '@[v] 和 @[i]、@[v]', assetIds: ['v','i'],
    duration: 5.1, resolution: '720x1280' }, assets);
  assert.deepEqual(refs.map(a => a.id), ['i','v']);
  assert.equal(input.prompt, '{{Mixed 2}} 和 {{Mixed 1}}、{{Mixed 2}}');
  assert.equal(input.duration, '10');
  assert.equal(input.aspect, '9:16');
  assert.equal(input.mode, 'mixed2video');
});

function harness() {
  let state;
  const running = new Map();
  const calls = [];
  const ctx = {
    readConfig: () => structuredClone(state),
    writeConfig: (_, next) => { state = structuredClone(next); },
    listRunningTasks: () => [...running.keys()].map(taskId => ({ taskId })),
    runWorkflow: (id, workflow, input) => {
      calls.push({ id, workflow, input });
      return new Promise(resolve => running.set(id, resolve)).finally(() => running.delete(id));
    },
  };
  const enqueue = (id, clip = id) => service.enqueueVideo({
    id, boardId: 'board', clip, sourceId: 'coast0', name: '片段 01', refs: [],
    input: { duration: '5', prompt: 'test' },
  }, ctx);
  async function finish(id, step) {
    running.get(id)({ steps: [step] });
    await new Promise(resolve => setImmediate(resolve));
  }
  return { ctx, calls, enqueue, finish, read: ctx.readConfig, restart: () => running.clear() };
}

const url = 'https://example.org/out.mp4';
const endStep = result => ({ nodeId: 'node_1782272191524_rvv1lk', output: { result } });
test('页面退出后队列仍串行推进，重开恢复历史，重复提交不再次调用', async () => {
  const { ctx, calls, enqueue, finish, read } = harness();
  enqueue('a', 'shot0');
  enqueue('b', 'shot1');
  enqueue('b', 'shot1');
  assert.throws(() => enqueue('c', 'shot1'), /已在生成队列/);
  assert.deepEqual(service.videoQueue(null, ctx).jobs.map(j => j.status), ['running','queued']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].workflow, '5130958f-a78e-4c36-8f03-1f2f733b87d7');
  await finish('a', endStep([url]));
  assert.deepEqual(read().jobs.map(j => j.status), ['completed','running']);
  await finish('b', { nodeId: 'node_1794936170449_a961b1', output: { urls: [url] } });
  const { jobs } = service.videoQueue(null, ctx);
  assert.equal(calls.length, 2);
  assert.ok(jobs.every(j => j.video.url === url && !j.input));
  const project = { ...normalize(sample), boardId: 'board' };
  const merged = mergeGenerated(project, jobs);
  assert.equal(merged.assets.length, 6);
  assert.equal(merged.clips[0].sourceId, 'video-a');
  assert.equal(merged.clips[1].sourceId, 'coast1');
  assert.equal(mergeGenerated(merged, jobs), merged);
  assert.equal(mergeGenerated({ ...project, boardId: 'other' }, jobs).assets.length, 4);
});

test('失败不会阻塞后续任务，服务器重启后不重发在途付费请求', async () => {
  const { ctx, calls, enqueue, finish, restart, read } = harness();
  for (const id of ['a','b','c']) enqueue(id);
  await finish('a', { output: { error: '错误的提供商' } });
  assert.equal(read().jobs[0].error, '错误的提供商');
  restart();
  assert.deepEqual(service.videoQueue(null, ctx).jobs.map(j => j.status), ['failed','failed','running']);
  assert.deepEqual(calls.map(c => c.id), ['a','b','c']);
  await finish('c', endStep(JSON.stringify([url])));
  assert.equal(read().jobs[2].video.url, url);
  assert.equal(service.dismissVideoError({ id: 'b' }, ctx).jobs.length, 2);
});

test('videoPrompt 表单与旧字符串项目可导入，参数和素材按片段传入', () => {
  const form = { prompt: '移动到 @[coast1]', references: ['coast0', 'coast1'],
    model: 'star-video2.5-flash', aspect: '9:16', quality: '720', duration: 10, enableSound: 'on' };
  const p = normalize({ assets: sample.assets, clips: [
    { duration: 4, videoPrompt: form }, { duration: 2, prompt: '旧提示词', assetIds: ['coast2'] },
  ] });
  const { input } = generation(p.clips[0], p.assets);
  assert.deepEqual(input, { model: form.model, aspect: '9:16', quality: '720', duration: '10',
    enableSound: 'on', prompt: '移动到 {{Mixed 2}}', mode: 'mixed2video', plugin: 'libtv' });
  assert.deepEqual(p.clips[1].videoPrompt.assetIds, ['coast2']);
  assert.equal(p.clips[1].videoPrompt.prompt, '旧提示词');
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(p))), p);
});

test('文生图和图生图串行执行，只采集结束节点图片，生成参考图不会替换片段画面', async () => {
  const { ctx, calls, finish, read } = harness();
  const image = { boardId: 'board', refs: [], name: '海风', input: { prompt: '浪花' } };
  service.enqueueImage({ ...image, id: 'one', mode: 'text_to_image' }, ctx);
  service.enqueueImage({ ...image, id: 'two', mode: 'image_to_image', clip: 'shot0' }, ctx);
  assert.equal(calls[0].workflow, 'd88dcb7c-7f5f-47c8-962c-89217a2c0ad6');
  await finish('one', { nodeType: 'sub_workflow', output: { result: ['https://example.org/ignore.png'] } });
  assert.equal(read().jobs[0].status, 'failed');
  assert.equal(calls[1].workflow, '19f5f8a9-305d-43a6-9b05-584597213a8f');
  await finish('two', { nodeType: 'end', output: { result: [{ url: 'https://example.org/ok.png' }] } });
  const p = mergeGenerated({ ...normalize(sample), boardId: 'board' }, read().jobs);
  assert.equal(p.assets.length, 5);
  assert.equal(p.assets[0].type, 'image');
  assert.equal(p.clips[0].sourceId, 'coast0');
  assert.deepEqual(p.clips[0].videoPrompt.assetIds, ['coast0', p.assets[0].id]);
  assert.equal(mergeGenerated(p, read().jobs), p);
});

test('连续拖动只记录一次，撤销和重做保留后台生成结果，后续编辑清掉重做栈', async () => {
  const { edit, historyFor } = await import('../video_storyboard/src/history.js');
  const initial = normalize(sample);
  const group = Symbol();
  let state = historyFor(initial);
  for (const delta of [1, 1.5, 2]) {
    state = edit(state, { type: 'edit', group, patch: { clips: boundary(initial.clips, 0, null, delta) } });
  }
  state = edit(state, { type: 'sync', apply: p => ({ ...p, assets: [...p.assets, { id: 'new' }] }) });
  assert.equal(state.past.length, 1);
  state = edit(state, { type: 'undo' });
  assert.equal(state.project.clips[0].duration, 5);
  assert.equal(state.project.assets.at(-1).id, 'new');
  state = edit(state, { type: 'redo' });
  assert.equal(state.project.clips[0].duration, 7);
  state = edit(edit(state, { type: 'undo' }), { type: 'edit', patch: { tracks: { ...initial.tracks, video: false } } });
  assert.equal(state.future.length, 0);
  assert.equal(state.project.tracks.video, false);
});
