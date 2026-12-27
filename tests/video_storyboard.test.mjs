import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, generation, resultUrl, end, insert, remove, boundary } from '../video_storyboard/src/model.js';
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

test('提取工作流结束节点视频或 LibTV 的 urls，透传工作流错误', () => {
  const url = 'https://example.org/out.mp4';
  for (const result of [url, [url], JSON.stringify([url])]) {
    assert.equal(resultUrl({ steps: [{ nodeId: 'node_1782272191524_rvv1lk', output: { result } }] }), url);
  }
  assert.equal(resultUrl({ steps: [{ nodeId: 'node_1794936170449_a961b1', output: { urls: [url] } }] }), url);
  assert.throws(() => resultUrl({ steps: [{ output: { error: '错误的提供商' } }] }), /错误的提供商/);
});
