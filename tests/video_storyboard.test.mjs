import service from '../video_storyboard/src/services/queue.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectJobs, protectedClipIds, queueRows, queueSummary, regeneratingAssetIds, timelineJobs, videoDialogJob, videoSubmitState } from '../video_storyboard/src/queueView.js';
import { appendReferences, assignVoice, normalize, generation, mergeGenerated, end, insert, remove, removeAssets, reorderClips, reorderReferences, boundary } from '../video_storyboard/src/model.js';
import { sample } from '../video_storyboard/src/sample.js';
import { edgeScroller, followTime } from '../video_storyboard/src/timelineScroll.js';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audioInput, voiceDescription } from '../video_storyboard/src/audio.js';
import { assetGeneration, editVideoForm, libraryByType, referenceSlots, regenerateVideo, regenerationTarget, setCurrentVersion, versionGroups } from '../video_storyboard/src/model.js';
import { imageTitle, presetFields } from '../video_storyboard/src/images.js';

test('分镜图保留图生图参数和多张产出，独立于视频引用，删除图片同步清理', () => {
  const assets = ['ref', 'a', 'b'].map(id => ({ id, url: 'https://example.org/' + id + '.png' }));
  const form = { mode: 'image_to_image', title: '近景', prompt: '@[ref]转身', negativePrompt: '文字',
    ratio: '16:9', resolution: '2k', model: 'test', assetIds: ['ref'] };
  const shotImages = [{ time: 0.5, name: '回头', form, outputIds: ['a', 'b'] }];
  const project = normalize({ assets, clips: [{ duration: 2, shotImages }] });
  const [clip] = normalize(JSON.parse(JSON.stringify(project))).clips;
  assert.deepEqual(clip.shotImages, shotImages);
  assert.deepEqual(clip.videoPrompt.assetIds, []);
  assert.equal(clip.sourceId, '');
  const changed = normalize({ ...project, ...removeAssets(project, ['ref', 'b']) });
  assert.deepEqual(changed.clips[0].shotImages[0], { ...shotImages[0], form: { ...form, prompt: '转身', assetIds: [] }, outputIds: ['a'] });
  const parse = row => normalize({ assets, clips: [{ duration: 2, shotImages: [row] }] });
  assert.throws(() => parse({ time: -1 }), /段内时间/);
  assert.throws(() => parse({ time: 0, outputIds: ['missing'] }), /图片素材/);
});

test('分镜预览按段内区间左闭右开匹配，保留空占位，忽略失效引用', async () => {
  const { shotPreviews } = await import('../video_storyboard/src/shotTimes.js');
  const text = '【镜头 1｜段内 0–0.5 秒｜原片 8–8.5 秒】\n画面：海边\n【镜头 2｜段内 0.5–1 秒｜原片 8.5–9 秒】';
  const rows = [{ time: 0, outputIds: [] }, { time: 0.2, outputIds: ['deleted'] },
    { time: 0.9, outputIds: ['c'] }, { time: 0.5, outputIds: ['b', 'a'] }, { time: 1, outputIds: ['d'] }];
  const assets = ['a','b','c','d'].map(id => ({ id, type: 'image' }));
  const previews = shotPreviews(text, rows, assets);
  assert.deepEqual(previews.map(p => [p.index, p.items.map(item => item.asset.id)]), [[0, []], [2, ['b','a','c']]]);
  assert.deepEqual(shotPreviews('普通提示词', rows, assets), []);
});

test('识别乱序和同一行的镜头，按各自正文优先选取提及的图片，跳过无效区间', async () => {
  const { shotPreviews, shotImageDraft, shotScript } = await import('../video_storyboard/src/shotTimes.js');
  const prompt = '【镜头 2｜段内 0.5–1 秒｜原片 8.5–9 秒】画面：@[b] 走近【镜头 1｜段内 0–0.5 秒｜原片 8–8.5 秒】\n海边';
  const assets = ['a','b'].map(id => ({ id, name: id.toUpperCase(), type: 'image' }));
  const clip = { videoPrompt: { prompt, assetIds: ['a','b'] } };
  const shots = shotPreviews(prompt, undefined, assets);
  assert.deepEqual(shots.map(s => [s.label, s.start, s.column, s.body]), [['镜头 2', .5, 0, '画面：@[b] 走近'], ['镜头 1', 0, 1, '海边']]);
  const draft = shotImageDraft(clip, shots[0], assets);
  assert.equal(shotScript(clip, shots[0], assets), '画面：B 走近');
  assert.equal(shotScript(clip, shots[1], assets), '海边');
  assert.equal(draft.form.prompt, '画面：B 走近');
  assert.deepEqual(draft.form.assetIds, ['b','a']);
  assert.deepEqual(shotPreviews('镜头 1｜段内 1–1 秒｜原片 0–1 秒', [], assets), []);
});

test('移除分镜图仅解除本镜头的关联，重开和任务完成后仍可重新添加', async () => {
  const { removeShotImage, applyShotImage } = await import('../video_storyboard/src/model.js');
  const { shotPreviews } = await import('../video_storyboard/src/shotTimes.js');
  const assets = ['a','b'].map(id => ({ id, url: 'https://example.org/' + id + '.png' }));
  const prompt = '镜头 1｜段内 0–1 秒｜原片 0–1 秒\n镜头 2｜段内 1–2 秒｜原片 1–2 秒';
  const shotImages = [0, .5, 1].map(time => ({ time, outputIds: ['a','b'] }));
  const p = normalize({ assets, clips: [{ id: 'c', duration: 2, videoPrompt: { prompt, assetIds: ['a'] }, shotImages }] });
  const [clip] = p.clips;
  const [first] = shotPreviews(prompt, clip.shotImages, p.assets);
  const job = { id: 'old', status: 'completed', boardId: 'board', shot: { clipId: 'c', ...first.row },
    images: [{ id: 'late', type: 'image', url: 'https://example.org/late.png' }] };
  const removed = { ...clip, ...removeShotImage(clip, first, job) };
  const reopened = normalize(JSON.parse(JSON.stringify({ ...p, clips: [removed] })));
  const merged = mergeGenerated({ ...reopened, boardId: job.boardId }, [job]);
  assert.deepEqual(merged.assets.map(a => a.id), ['late', 'a', 'b']);
  assert.deepEqual(merged.clips[0].videoPrompt, clip.videoPrompt);
  assert.deepEqual(merged.clips[0].shotImages, [clip.shotImages[2]]);
  assert.equal(shotPreviews(prompt, merged.clips[0].shotImages, merged.assets)[0].row, undefined);
  const [again] = applyShotImage(merged.clips, job.shot, merged.assets, [assets[0]], 'new');
  assert.deepEqual(shotPreviews(prompt, again.shotImages, merged.assets)[0].row.outputIds, ['a']);
});

test('同片段分镜任务独立排队，防止重复提交，保留多张产出和表单，不改视频参考', async () => {
  const { ctx, finish, read } = serialHarness();
  const { shotPreviews, shotImageDraft } = await import('../video_storyboard/src/shotTimes.js');
  const project = { ...normalize(sample), boardId: 'board' };
  const form = { mode: 'image_to_image', title: '海边', prompt: '浪花', negativePrompt: '文字', ratio: '16:9',
    model: 'test', resolution: '1k', assetIds: ['coast0'] };
  const job = { boardId: 'board', name: '海边', mode: form.mode, refs: form.assetIds, input: { prompt: form.prompt },
    shot: { clipId: project.clips[0].id, time: 0, name: form.title, form } };
  service.enqueueImage({ ...job, id: 'first' }, ctx);
  assert.throws(() => service.enqueueImage({ ...job, id: 'duplicate' }, ctx), /已在队列/);
  service.enqueueImage({ ...job, id: 'second', shot: { ...job.shot, time: .5 } }, ctx);
  const result = (...names) => ({ nodeType: 'end', output: { result: names.map(name => ({ url: 'https://example.org/' + name + '.png' })) } });
  await finish('first', result('one','two'));
  await finish('second', result('three'));
  const merged = mergeGenerated(project, read().jobs);
  const [clip] = normalize(JSON.parse(JSON.stringify(merged))).clips;
  assert.deepEqual(clip.videoPrompt, project.clips[0].videoPrompt);
  assert.equal(clip.sourceId, project.clips[0].sourceId);
  assert.deepEqual(clip.shotImages.map(row => [row.time, row.outputIds.length]), [[0, 2], [.5, 1]]);
  assert.equal(merged.clips[1].shotImages, undefined);
  const { archiveAssets } = await import('../video_storyboard/src/media.js');
  const archived = archiveAssets({ ...merged, clips: [{ ...clip, sourceId: '', videoPrompt: { assetIds: [] } }] }, true);
  assert.deepEqual(new Set(archived.map(a => a.id)), new Set(['coast0', ...clip.shotImages.flatMap(row => row.outputIds)]));
  const [shot] = shotPreviews('镜头 1｜段内 0–0.5 秒｜原片 1–1.5 秒', clip.shotImages, merged.assets);
  assert.deepEqual(shotImageDraft(clip, shot, merged.assets).form, form);
  assert.equal(mergeGenerated(merged, read().jobs), merged);
});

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

test('拖拽参考素材保留引用关系，重开后沿用新首尾帧顺序', () => {
  const project = normalize({
    assets: ['a','b'].map(id => ({ id, url: 'https://example.org/' + id + '.png' })),
    clips: [{ duration: 5, videoPrompt: { mode: 'frames2video', prompt: '@[a] 到 @[b]', assetIds: ['a','b'] } }],
  });
  const form = project.clips[0].videoPrompt;
  form.assetIds = reorderReferences(form.assetIds, 'b', 'a');
  const { clips, assets } = normalize(JSON.parse(JSON.stringify(project)));
  const { refs, input } = generation(clips[0], assets);
  assert.deepEqual(refs.map(a => a.id), ['b','a']);
  assert.equal(input.prompt, '{{Mixed 2}} 到 {{Mixed 1}}');
  assert.deepEqual(reorderReferences(['a','b','c'], 'a', 'c'), ['b','c','a']);
  assert.equal(reorderReferences(form.assetIds, 'a', 'a'), form.assetIds);
});

test('纯文本视频草稿保留手动引用，增删 @ 后重算 Mixed，原片段不变', () => {
  const assets = [{ id: 'v', type: 'video' }, { id: 'i', type: 'image' }, { id: 'a', type: 'audio' }];
  const original = { model: 'wanx3.0', enableSound: 'off', prompt: '前景 @[i]', assetIds: ['i','v'] };
  const next = editVideoForm(original, { prompt: '对白 @[a]\n接着 @[a]' }, assets);
  assert.deepEqual(next.assetIds, ['v', 'a']);
  assert.equal(next.enableSound, 'on');
  assert.equal(generation({ videoPrompt: next, resolution: '640x480', duration: 3 }, assets).input.prompt,
    '对白 {{Mixed 2}}\n接着 {{Mixed 2}}');
  assert.equal(original.prompt, '前景 @[i]');
  assert.deepEqual(original.assetIds, ['i','v']);
  assert.throws(() => editVideoForm(next, { mode: 'frames2video' }, assets), /首尾帧/);
  const tail = { mode: 'frames2video', tailOnly: true, prompt: '', assetIds: ['i'] };
  const frames = editVideoForm(tail, { prompt: '@[head]' }, [...assets, { id: 'head', type: 'image' }]);
  assert.deepEqual(frames.assetIds, ['head', 'i']);
  assert.equal(frames.tailOnly, undefined);
  assert.equal(editVideoForm(frames, { prompt: '' }, assets).tailOnly, true);
});

test('Mixed 序号跟随 LibTV 的实际素材顺序，重复引用保持相同序号', () => {
  const assets = [{ id: 'v', type: 'video' }, { id: 'i', type: 'image' }];
  const { input, refs } = generation({ prompt: '@[v] 和 @[i]、@[v]', assetIds: ['v','i'],
    duration: 5.1, resolution: '720x1280' }, assets);
  assert.deepEqual(refs.map(a => a.id), ['i','v']);
  assert.equal(input.prompt, '{{Mixed 2}} 和 {{Mixed 1}}、{{Mixed 2}}');
  assert.equal(input.duration, '6');
  assert.equal(input.aspect, '9:16');
  assert.equal(input.mode, 'mixed2video');
});

function harness() {
  let state, options;
  const running = new Map();
  const calls = [], controls = [];
  const ctx = {
    user: { id: 'alice', role: 'root' },
    getWorkflowParameterOptions: () => ['libtv+lib-prism'],
    readConfig: path => structuredClone(path === 'generation-options.json' ? options : state),
    writeConfig: (path, next) => {
      if (path === 'generation-options.json') options = structuredClone(next);
      else state = structuredClone(next);
    },
    listRunningTasks: () => [...running.keys()].map(taskId => ({ taskId })),
    controlWorkflow(id, action) {
      controls.push([id, action]);
      return running.has(id);
    },
    runWorkflow: (id, workflow, input, paused, progress, onEvent) => {
      calls.push({ id, workflow, input, paused, progress, onEvent });
      return new Promise(resolve => running.set(id, resolve)).finally(() => running.delete(id));
    },
  };
  const enqueue = (id, clip = id) => service.enqueueVideo({
    id, boardId: 'board', clip, sourceId: 'coast0', name: '片段 01', refs: [],
    input: { duration: '5', prompt: 'test' },
  }, ctx);
  async function finish(id, step) {
    running.get(id)({ steps: [step].flat() });
    await new Promise(resolve => setImmediate(resolve));
  }
  const control = (action, ...ids) => service.controlQueue({ action, ids, boardId: 'board' }, ctx);
  return { ctx, calls, controls, control, enqueue, finish, read: ctx.readConfig, restart: () => running.clear() };
}

function serialHarness() {
  const queue = harness();
  service.setQueueConcurrency({ concurrency: null }, queue.ctx);
  return queue;
}

const url = 'https://example.org/out.mp4';
const endStep = result => ({ nodeId: 'node_1782272191524_rvv1lk', output: { result } });

test('只有管理员可配置生成选项，服务端校验模型、分辨率、批量和队列重试', async () => {
  const { ctx, calls, finish, control } = harness();
  const user = { ...ctx, user: { id: 'alice', role: 'user' } };
  const admin = { ...ctx, user: { id: 'bob', role: 'admin' } };
  const { choices, defaults } = service.generationSettings(null, ctx);
  assert.deepEqual(defaults.videoModels, ['happywan', 'wanx3.0']);
  assert.deepEqual(defaults.qualities, ['480']);
  assert.deepEqual(defaults.imageSizes, ['1k']);
  assert.equal(defaults.imageModels.length, 3);
  assert.throws(() => service.generationSettings(null, user), /管理员/);
  assert.throws(() => service.saveGenerationSettings(choices, user), /管理员/);
  assert.throws(() => service.saveGenerationSettings({ ...defaults, videoModels: [] }, admin), /至少/);
  assert.throws(() => service.saveGenerationSettings({ ...defaults, imageSizes: ['4k'] }, admin), /分辨率/);
  const job = { boardId: 'board', clip: 'c', id: 'v', input: { prompt: 'test', model: 'kling-v4-5', quality: '720', images: [] } };
  assert.throws(() => service.enqueueVideo(job, user), /未开放该模型/);
  assert.throws(() => service.enqueueVideo({ ...job, input: { ...job.input, model: 'wanx3.0' } }, user), /分辨率/);
  assert.throws(() => service.enqueueBatch({ batchId: 'batch', boardId: 'board', items: [{ clip: 'c', video: job }] }, user), /未开放/);
  assert.throws(() => service.enqueueImage({ ...job, mode: 'text_to_image', input: { prompt: '图', model: defaults.imageModels[1], size: '2k' } }, user), /分辨率/);
  assert.equal(calls.length, 0);
  service.saveGenerationSettings(choices, admin);
  service.enqueueVideo(job, user);
  await finish('v', { error: '失败' });
  service.saveGenerationSettings(defaults, ctx);
  assert.throws(() => control('retry', 'v'), /未开放/);
  assert.equal(calls.length, 1);
});

test('片段分辨率仅列出开放清晰度，旧尺寸按原比例回退，不修改项目', async t => {
  const model = await import('../video_storyboard/src/model.js');
  const defaults = service.generationSettings(null, harness().ctx).defaults;
  t.after(() => model.configureGeneration(null));
  model.configureGeneration(defaults);
  const project = normalize({ clips: [{ duration: 5, resolution: '1080x1920', videoPrompt: { quality: '1080' } }] });
  const clip = project.clips[0];
  assert.deepEqual(model.clipSizeOptions(clip), {
    value: '480x854',
    groups: { '16:9': ['854x480'], '9:16': ['480x854'], '1:1': ['480x480'], '4:3': ['640x480'], '3:4': ['480x640'] },
  });
  assert.equal(clip.resolution, '1080x1920');
  assert.equal(project.resolution, '1920x1080');
  model.configureGeneration({ ...defaults, qualities: ['720', '1080'] });
  assert.equal(model.clipSizeOptions(clip).value, '1080x1920');
  assert.deepEqual(model.clipSizeOptions(clip).groups['16:9'], ['1280x720', '1920x1080']);
  model.configureGeneration({ ...defaults, qualities: ['512', '768'] });
  assert.deepEqual(model.clipSizeOptions(clip).groups['9:16'], ['512x910', '768x1366']);
});

test('旧项目保留原始参数，生成时只用已开放的模型、清晰度和图片尺寸', async t => {
  const model = await import('../video_storyboard/src/model.js');
  const images = await import('../video_storyboard/src/images.js');
  const { ctx } = harness();
  const { defaults, choices } = service.generationSettings(null, ctx);
  assert.deepEqual([...model.videoModels].sort(), [...choices.videoModels].sort());
  const before = globalThis.window;
  t.after(() => { model.configureGeneration(null); globalThis.window = before; });
  globalThis.window = { AgentSpaces: { getWorkflowParameterOptions: async () => choices.imageModels } };
  model.configureGeneration(defaults);
  const { clips } = normalize({ clips: [{ duration: 35, videoPrompt: { prompt: '风', model: 'star-video2', quality: '1080' } }] });
  assert.equal(clips[0].videoPrompt.model, 'star-video2');
  const { input } = generation(clips[0], []);
  assert.deepEqual([input.model, input.quality, input.duration], ['happywan', '480', '35']);
  assert.deepEqual(Object.values(model.videoModelGroups).flat(), defaults.videoModels);
  assert.deepEqual(await images.imageModels('text_to_image'), defaults.imageModels);
  assert.deepEqual(images.imageSizes(defaults.imageModels[1]), ['1k']);
  model.configureGeneration({ ...defaults, videoModels: ['wanx3.0'], qualities: ['720'], imageSizes: ['2k'] });
  assert.equal(generation(clips[0], []).input.quality, '720');
  assert.equal(images.imageInput({ model: defaults.imageModels[1], prompt: '云' }).size, '2k');
});

test('按会话归属和完成时间统计，一次多图只记一笔，图片按张计费', async () => {
  const q = serialHarness();
  const range = { start: 0, end: Number.MAX_SAFE_INTEGER };
  const bob = { ...q.ctx, user: { id: 'bob', role: 'user' } };
  const guest = { ...q.ctx, user: { id: null, role: 'guest' } };
  const image = { id: 'pic', mode: 'text_to_image', name: '海岸', boardId: 'A', boardTitle: '试片',
    input: { prompt: '私密提示词', model: 'libtv+lib-prism' }, owner: 'bob', usage: { credits: 500 } };
  assert.throws(() => service.enqueueImage(image, guest), /登录/);
  assert.throws(() => service.getSharedStats(range, guest), /登录/);
  assert.throws(() => service.getSharedStats({ start: 5, end: 5 }, bob), /日期/);
  service.saveGenerationSettings(service.generationSettings(null, q.ctx).choices, q.ctx);
  service.enqueueImage(image, q.ctx);
  service.enqueueImage({ ...image, id: 'other', input: { prompt: '清晨', model: 'imgapi+gpt-image-2.6' } }, q.ctx);
  service.enqueueAudio({ id: 'voice', boardId: 'B', name: '对白', input: audioInput({ prompt: '台词' }) }, bob);
  await q.finish('pic', [{ nodeType: 'libtv_generate_image', status: 'skipped', output: { creditsUsed: 77 } },
    { nodeType: 'libtv_upload', output: { creditsUsed: 99 } },
    { nodeType: 'libtv_generate_image', output: { data: { creditsUsed: 6 } } },
    endStep(['https://example.org/1.jpg', 'https://example.org/2.jpg'])]);
  await q.finish('other', endStep(['https://example.org/3.jpg']));
  await q.finish('voice', endStep(['https://example.org/voice.mp3']));
  const alice = service.getSharedStats({ ...range, owner: 'bob' }, q.ctx);
  assert.deepEqual(alice.counts, { image: 3, video: 0, audio: 0 });
  assert.equal(alice.cost, 0.03);
  assert.deepEqual(alice.rows.map(r => r.cost), [0.03, null]);
  assert.doesNotMatch(JSON.stringify(alice), /credits/);
  assert.equal(alice.unknown, 0);
  assert.equal(alice.rows[1].title, '试片');
  assert.deepEqual(alice.rows[1].assets.map(a => a.name), ['海岸 · 1', '海岸 · 2']);
  assert.doesNotMatch(JSON.stringify(alice), /私密提示词|example.org/);
  assert.deepEqual(service.getSharedStats({ start: alice.rows[1].generatedAt, end: alice.rows[0].generatedAt }, q.ctx).rows, [alice.rows[1]]);
  const report = () => service.getSharedStats(range, bob);
  assert.equal(report().rows.length, 1);
  assert.equal(report().unknown, 0);
  assert.equal(report().cost, 0);
});

test('按实际张数计算三种图片费用，未定价模型不计入花费', () => {
  const { ctx } = serialHarness();
  const jobs = ['imgapi+gpt-image-2.6', 'imgapi+nano-banana-3', 'imgapi+seedream-5.5', 'seedream5.5', 'unknown']
    .map((model, i) => ({ id: model, kind: 'image', owner: 'alice', status: 'completed',
      images: [{ id: 'a' }, { id: 'b' }], usage: { model, generatedAt: i + 1 } }));
  jobs.push({ id: 'old', kind: 'audio', audio: { id: 'sound' }, owner: 'alice', status: 'completed',
    usage: { generatedAt: 6, libtv: true, credits: 3, manual: true } });
  ctx.writeConfig('', { jobs, revision: 1 });
  const report = () => service.getSharedStats({ start: 0, end: 7 }, ctx);
  assert.deepEqual(report().rows.map(r => r.cost), [null, null, 0.36, 0.36, 0.16, 0.06]);
  assert.equal(report().cost, 0.94);
  assert.equal(report().unknown, 0);
});

test('资产库按项目 ID 汇总本人成功任务，金额和缺失时长笔数与生成统计一致', () => {
  const { ctx } = serialHarness();
  const job = { boardId: 'A', boardTitle: '同名', owner: 'alice', status: 'completed', kind: 'video',
    video: { id: 'v' }, usage: { model: 'happywan', duration: 1, generatedAt: 2 } };
  const missing = { ...job, usage: { ...job.usage, duration: undefined } };
  const jobs = [job, { ...job, kind: 'image', images: [{ id: '1' }, { id: '2' }],
    usage: { model: 'imgapi+nano-banana-3', generatedAt: 3 } },
    { ...job, boardId: 'B' }, { ...missing, boardId: 'B' }, { ...job, status: 'failed' },
    { ...job, owner: 'bob' }, { ...job, usage: undefined }, { ...job, usage: { ...job.usage, generatedAt: 4 } }];
  ctx.writeConfig('', { jobs, revision: 1 });
  const range = { start: 2, end: 4 };
  const stats = service.getSharedStats(range, ctx);
  const report = service.getSharedStats({ ...range, byProject: true, owner: 'bob' }, ctx);
  assert.deepEqual(report, { owner: 'alice', projects: [
    { boardId: 'A', cost: 0.268, unknown: 0 }, { boardId: 'B', cost: 0.108, unknown: 1 },
  ] });
  assert.equal(report.projects.reduce((sum, p) => sum + p.cost, 0), stats.cost);
  assert.equal(report.projects.reduce((sum, p) => sum + p.unknown, 0), stats.unknown);
});

test('仅指定视频按生成秒数估算，忽略画质、历史回执和补录金额', () => {
  const { ctx } = serialHarness();
  const jobs = ['happywan', 'wanx3.0', 'kling-v4-5', 'happywan', 'wanx3.0-prime', 'kling-v4', 'wanx3.0']
    .map((model, i) => ({ id: String(i), kind: 'video', owner: 'alice', status: 'completed',
      video: { id: 'v' }, usage: { model, generatedAt: i, duration: i === 6 ? undefined : '5',
        quality: i ? '1080p' : '480p', credits: 99, cost: 88, manual: true } }));
  ctx.writeConfig('', { jobs, revision: 1 });
  const report = service.getSharedStats({ start: 0, end: 7 }, ctx);
  assert.deepEqual(report.rows.map(r => r.cost), [null, null, null, 0.54, 0.72, 0.24, 0.54]);
  assert.equal(report.cost, 2.04);
  assert.equal(report.unknown, 1);
  assert.doesNotMatch(JSON.stringify(report), /manual|credits/);
});

test('LibTV 视频使用项目名和入队账号，忽略伪造署名和调度者身份', async () => {
  const q = serialHarness();
  q.enqueue('first');
  const bob = { ...q.ctx, user: { id: 'bob', username: 'bob', displayName: '小明', role: 'user' } };
  service.enqueueVideo({ id: 'second', boardId: 'board', boardTitle: '  海边 日出  ', clip: 'second', owner: 'other',
    input: { plugin: 'libtv', prompt: 'test', videoNodePrefix: 'other' } }, bob);
  assert.equal(q.calls.length, 1);
  await q.finish('first', endStep(url));
  assert.equal(q.calls[0].input.videoNodePrefix, undefined);
  assert.equal(q.calls[1].input.videoNodePrefix, '海边 日出-bob');
  await q.finish('second', endStep(url));
});

test('LibTV 视频节点最多 20 字符，保留项目、账号和 8 位执行编号，不截断表情', async () => {
  for (const [boardTitle, owner, expected] of [
    ['海上日出第一集', 'bob', '海上日出第一集-bob'],
    ['海上日出第一集续篇', 'bob', '海上日出第一集-bob'],
    ['海岸', 'storyboard', '海岸-storyboa'],
    ['海上日出第一集', 'director', '海上日出第-direc'],
    ['海上日出🌊第一集', 'director', '海上日出-direct'],
  ]) {
    const q = harness();
    q.ctx.user = { id: owner, role: 'user' };
    service.enqueueVideo({ id: 'v', boardId: 'board', boardTitle, clip: 'c',
      input: { plugin: 'libtv', prompt: 'test' } }, q.ctx);
    const prefix = q.calls[0].input.videoNodePrefix;
    assert.equal(prefix, expected);
    assert.ok((prefix + '-12345678').length <= 20);
    await q.finish('v', endStep(url));
  }
});

test('批量视频失败不计，重试归重新提交者，无需回执且排除无账号旧记录', async () => {
  const q = harness();
  const range = { start: 0, end: Number.MAX_SAFE_INTEGER };
  const batch = { boardId: 'board', boardTitle: '追逐', batchId: 'batch', items: [{ clip: 'c', name: '追逐',
    video: { input: { images: [], plugin: 'libtv', model: 'wanx3.0', duration: '6', prompt: '你好' } } }] };
  service.enqueueBatch(batch, q.ctx);
  const id = q.calls[0].id;
  assert.equal(q.calls[0].input.videoNodePrefix, '追逐-alice');
  await q.finish(id, { error: '失败' });
  assert.equal(service.getSharedStats(range, q.ctx).rows.length, 0);
  const bob = { ...q.ctx, user: { id: 'bob', role: 'root' } };
  service.controlQueue({ boardId: 'board', action: 'retry', ids: [id] }, bob);
  assert.equal(q.calls[1].input.videoNodePrefix, '追逐-bob');
  await q.finish(id, endStep(url));
  const report = service.getSharedStats(range, bob);
  assert.equal(report.counts.video, 1);
  assert.equal(report.unknown, 0);
  assert.equal(report.rows[0].cost, 0.288);
  assert.equal(service.getSharedStats(range, q.ctx).rows.length, 0);
  const old = q.read();
  delete old.jobs[0].owner;
  q.ctx.writeConfig('', old);
  assert.equal(service.getSharedStats(range, bob).rows.length, 0);
});

test('单素材重新生成优先使用实际提示词，仅回退至同类型设定，空白和普通上传无入口', () => {
  const presets = [{ id: 'a', type: 'voice', prompt: '试音' }, { id: 'b', type: 'scene', prompt: '街道' }];
  const text = a => assetGeneration(a, presets).initialPrompt;
  assert.equal(text({ type: 'image', promptId: 'b', imagePrompt: '夜景' }), '夜景');
  assert.equal(text({ type: 'image', promptId: 'b', imagePrompt: ' ' }), '街道');
  assert.equal(text({ type: 'audio', promptId: 'a' }), '试音');
  assert.equal(text({ type: 'audio', promptId: 'b' }), '');
  assert.equal(text({ type: 'audio', audioPrompt: '\n ' }), '');
  assert.equal(text({ type: 'image' }), '');
  assert.equal(text({ type: 'video', generated: true }), '');
});

test('音频、视频重开后保留原文，素材库重新生成不占用片段或覆盖画面', async () => {
  const q = harness(), boardId = 'board';
  const project = { ...normalize({ assets: [{ id: 'i', url: 'https://example.org/i.png' }],
    clips: [{ duration: 3, sourceId: 'i', prompt: '推进@[i]' }] }), boardId };
  const clip = project.clips[0];
  service.enqueueAudio({ id: 'a', boardId, name: '旁白', input: audioInput({ prompt: '清晨' }) }, q.ctx);
  await q.finish('a', endStep(['https://example.org/a.mp3']));
  const input = generation(clip, project.assets).input;
  service.saveGenerationSettings(service.generationSettings(null, q.ctx).choices, q.ctx);
  service.enqueueVideo({ id: 'v', boardId, name: '视频', regenerateId: 'old', refs: ['i'],
    videoPrompt: clip.videoPrompt, input }, q.ctx);
  await q.finish('v', endStep(url));
  const saved = normalize(JSON.parse(JSON.stringify(mergeGenerated(project, q.read().jobs))));
  const [video, audio] = saved.assets;
  assert.equal(assetGeneration(audio).initialPrompt, '清晨');
  assert.equal(assetGeneration(video).initialPrompt, '推进@[i]');
  assert.equal(saved.clips[0].sourceId, 'i');
  assert.deepEqual(generation(regenerateVideo(video, saved), saved.assets).input, input);
  const missing = regenerateVideo(video, { ...saved, assets: [video, audio] });
  assert.equal(missing.videoPrompt.prompt, '推进');
  assert.deepEqual(missing.videoPrompt.assetIds, []);
});

test('参考素材重新生成跨片段统一角色音色，视频只替换目标片段，保留已移除的引用', async () => {
  const q = harness(), boardId = 'board';
  const project = { boardId, ...normalize({
    assetPrompts: [{ id: 'S', type: 'voice', name: '阿岚', prompt: '你好' }],
    assets: [{ id: 'v', url }, { id: 'a', url: 'https://example.org/old.mp3', promptId: 'S' }],
    clips: ['first', 'second', 'third'].map((id, i) => ({
      id, duration: 3, promptIds: ['S'], sourceId: 'v', prompt: i === 2 ? '空镜' : '@[a] 和 @[v]、@[a]',
    })),
  }) };
  service.enqueueAudio({ id: 'audio', boardId, name: '音色', input: audioInput({ prompt: '你好' }),
    promptId: 'S', speakerName: '阿岚', referenceTarget: { clipId: 'first', assetId: 'a' } }, q.ctx);
  service.enqueueVideo({ id: 'video', boardId, name: '视频', regenerateId: 'v', refs: [],
    input: { prompt: '平移', duration: '3' }, referenceTarget: { clipId: 'first', assetId: 'v' } }, q.ctx);
  await q.finish('audio', endStep(['https://example.org/new.mp3']));
  await q.finish('video', endStep('https://example.org/new.mp4'));
  const { jobs } = q.read();
  const merged = mergeGenerated(project, jobs);
  const [first, second, third] = merged.clips;
  assert.deepEqual(first.videoPrompt.assetIds, ['audio-audio', 'video-video']);
  assert.equal(first.videoPrompt.prompt, '@[audio-audio] 和 @[video-video]、@[audio-audio]');
  assert.equal(first.sourceId, 'v');
  assert.equal(first.videoPrompt.enableSound, 'on');
  assert.deepEqual(second.videoPrompt.assetIds, ['audio-audio', 'v']);
  assert.equal(second.videoPrompt.prompt, '@[audio-audio] 和 @[v]、@[audio-audio]');
  assert.equal(second.sourceId, 'v');
  assert.equal(third, project.clips[2]);
  assert.equal(merged.assets.length, 4);
  assert.equal(mergeGenerated(merged, jobs), merged);
});

test('素材菜单重新生成更新当前画面和引用，历史按原始 ID 筛选，旧版分支、重开及删除不丢来源', () => {
  const image = id => ({ id, type: 'image', name: '同名', url: 'https://example.org/' + id + '.jpg', generated: true });
  const board = { boardId: 'b', ...normalize({
    assets: [{ ...image('a'), generated: false }, image('b')],
    clips: ['first', 'other'].map(id => ({ id, duration: 3, sourceId: 'a', prompt: '@[a] 和 @[a]', imagePrompt: '参考 @[a]' })),
  }) };
  const job = (p, ...ids) => ({ boardId: 'b', status: 'completed', images: ids.map(image),
    referenceTarget: regenerationTarget(p.assets.find(a => a.id === 'a'), p.clips[0], p.assets) });
  const first = job(board, 'c', 'd');
  const once = mergeGenerated(board, [first]);
  assert.equal(once.clips[0].sourceId, 'c');
  assert.equal(once.clips[0].videoPrompt.prompt, '@[c] 和 @[c]');
  const second = job(once, 'e');
  const twice = mergeGenerated(once, [first, second]);
  assert.equal(twice.clips[0].sourceId, 'e');
  assert.equal(twice.clips[0].imagePrompt, '参考 @[e]');
  assert.deepEqual(twice.clips[0].videoPrompt.assetIds, ['e']);
  assert.equal(twice.clips[1], board.clips[1]);
  const reopened = { boardId: 'b', ...normalize(JSON.parse(JSON.stringify(twice))) };
  const ids = (p, filters) => libraryByType(p, '', filters).media.map(a => a.id);
  const history = { history: true, origin: 'a' };
  assert.deepEqual(ids(reopened), ['e', 'b']);
  assert.deepEqual(ids(reopened, { usage: 'used' }), ['e']);
  assert.deepEqual(ids(reopened, history), ['e', 'c', 'd', 'a']);
  assert.deepEqual(ids(reopened, { ...history, usage: 'used' }), ['e', 'a']);
  assert.deepEqual(ids(reopened, { ...history, origin: 'b' }), ['b']);
  const removed = { ...reopened, ...removeAssets(reopened, ['a', 'e']) };
  assert.equal(mergeGenerated(removed, [first, second]), removed);
  assert.deepEqual(ids(removed), ['c', 'b']);
  assert.deepEqual(ids(removed, history), ['c', 'd']);
  assert.equal(versionGroups(removed.assets).get('a').name, '同名');
});

test('设为当前版本同时切换画面、引用和标记，可撤销、重开，再次生成采用新结果', async () => {
  const { edit, historyFor } = await import('../video_storyboard/src/history.js');
  const image = id => ({ id, type: 'image', name: id, url: 'https://example.org/' + id + '.jpg', generated: true });
  const board = { boardId: 'b', ...normalize({ assets: [image('a'), image('other')],
    clips: ['first', 'second'].map(id => ({ id, duration: 3, sourceId: 'a', prompt: '@[other] @[a] @[a]', imagePrompt: '参考 @[a]' })) }) };
  const job = (p, id) => ({ boardId: 'b', status: 'completed', images: [image(id)],
    referenceTarget: regenerationTarget(p.assets.find(a => a.id === 'a'), p.clips[0], p.assets) });
  const first = job(board, 'b');
  const generated = mergeGenerated(board, [first]);
  const ids = (p, filters) => libraryByType(p, '', filters).media.map(a => a.id);
  const patch = setCurrentVersion(generated, board.assets[0], generated.clips[0]);
  const state = edit(historyFor(generated), { type: 'edit', patch });
  const saved = state.project;
  assert.deepEqual(ids(saved), ['a', 'other']);
  assert.deepEqual(ids(saved, { history: true, origin: 'a' }), ['b', 'a']);
  assert.equal(saved.clips[0].sourceId, 'a');
  assert.deepEqual(saved.clips[0].videoPrompt.assetIds, ['other', 'a']);
  assert.equal(saved.clips[0].videoPrompt.prompt, '@[other] @[a] @[a]');
  assert.equal(saved.clips[0].imagePrompt, '参考 @[a]');
  assert.equal(saved.clips[1], generated.clips[1]);
  const undone = edit(state, { type: 'undo' });
  assert.equal(undone.project, generated);
  assert.equal(edit(undone, { type: 'redo' }).project, saved);
  const reopened = { boardId: 'b', ...normalize(JSON.parse(JSON.stringify(saved))) };
  assert.deepEqual(ids(reopened), ['a', 'other']);
  assert.equal(mergeGenerated(reopened, [first]), reopened);
  const next = mergeGenerated(reopened, [first, job(reopened, 'c')]);
  assert.deepEqual(ids(next), ['c', 'other']);
  assert.deepEqual(ids(next, { history: true, origin: 'a' }), ['c', 'b', 'a']);
  assert.equal(next.clips[0].sourceId, 'c');
  assert.deepEqual(next.clips[0].videoPrompt.assetIds, ['other', 'c']);
  assert.deepEqual(ids({ ...reopened, ...removeAssets(reopened, ['a']) }), ['b', 'other']);
});

test('首尾帧使用同一来源的不同版本时，只替换原当前版本所在的帧', () => {
  const board = normalize({
    assets: ['a', 'b', 'c'].map(id => ({ id, url: 'https://example.org/' + id + '.jpg',
      versionRootId: 'c', generated: true, currentVersion: id === 'b' })),
    clips: [{ duration: 3, sourceId: '', videoPrompt: { mode: 'frames2video', assetIds: ['a', 'b'] } }],
  });
  const { clips } = setCurrentVersion(board, board.assets[2], board.clips[0]);
  assert.deepEqual(clips[0].videoPrompt.assetIds, ['a', 'c']);
  assert.equal(clips[0].sourceId, '');
});

test('旧项目同源音色分叉按当前版本修复，切换和重生成时双段工作流共用样本，不影响同名角色或配乐', async () => {
  const { prepareVideo } = await import('../video_storyboard/src/media.js');
  const voice = (id, promptId = 'S1') => ({ id, promptId, name: '阿岚', type: 'audio', generated: true,
    url: 'https://example.org/' + id + '.mp3' });
  const raw = {
    assetPrompts: ['S1', 'S2'].map(id => ({ id, type: 'voice', name: '阿岚', prompt: '试音' })),
    assets: [{ ...voice('new'), versionRootId: 'old' }, voice('old'), voice('other', 'S2')],
    music: voice('old'),
    clips: ['@[new]', '@[old] 和 @[other]、@[old]', '@[old] @[new]', '空镜'].map((prompt, i) =>
      ({ id: 'clip' + i, duration: 3, promptIds: ['S1'], prompt })),
  };
  const board = { boardId: 'b', ...normalize(raw) };
  async function check(project, current) {
    const [first, second, third, removed] = project.clips;
    assert.deepEqual(first.videoPrompt.assetIds, [current]);
    assert.deepEqual(second.videoPrompt.assetIds, [current, 'other']);
    assert.equal(second.videoPrompt.prompt, '@[' + current + '] 和 @[other]、@[' + current + ']');
    assert.deepEqual(third.videoPrompt.assetIds, [current]);
    assert.deepEqual(removed.videoPrompt.assetIds, []);
    assert.equal(project.music.id, 'old');
    assert.deepEqual((await prepareVideo(first, project.assets)).audios, [voice(current).url]);
    assert.deepEqual((await prepareVideo(second, project.assets)).audios, [voice(current).url, voice('other').url]);
    assert.deepEqual(libraryByType(project, 'audio').usedBy.get(current), [0, 1, 2]);
  }
  await check(board, 'new');
  const switched = { ...board, ...setCurrentVersion(board, board.assets[1], board.clips[1]) };
  await check(switched, 'old');
  await check(normalize({ ...raw, assets: switched.assets }), 'old');
  const target = regenerationTarget(switched.assets[1], undefined, switched.assets);
  const job = { boardId: 'b', status: 'completed', audio: voice('next'), referenceTarget: target };
  const saved = mergeGenerated(switched, [job]);
  await check(saved, 'next');
  assert.equal(mergeGenerated(saved, [job]), saved);
  await check(normalize(JSON.parse(JSON.stringify(saved))), 'next');
  const applied = { ...saved, ...assignVoice(saved, 'old', 'S1') };
  assert.equal(versionGroups(applied.assets).get('old').current, 'old');
  assert.deepEqual(applied.clips[1].videoPrompt.assetIds, ['old', 'other']);
});

for (const type of ['character', 'scene', 'prop']) {
  test(type + ' 重新生成与切换版本同步所有使用该图的片段，保留独立候选、已移除和手动更换的引用', async () => {
    const image = id => ({ id, name: '同名', url: 'https://example.org/' + id + '.jpg',
      type: 'image', promptId: 'p', generated: true });
    const board = { boardId: 'b', ...normalize({
      assetPrompts: [{ id: 'p', type, name: '设定', prompt: '参考图' }],
      assets: [image('old'), image('other')],
      clips: [
        { duration: 3, sourceId: 'old', prompt: '@[old] 与 @[old]', imagePrompt: '参考 @[old]' },
        { duration: 3, sourceId: 'other', videoPrompt: { mode: 'frames2video', assetIds: ['other', 'old'] } },
        { duration: 3, sourceId: 'old', imagePrompt: '参考 @[old]' },
        { duration: 3, promptIds: ['p'], prompt: '空镜' },
        { duration: 3, prompt: '@[other]' },
      ],
    }) };
    const job = { boardId: 'b', status: 'completed', images: [image('new'), image('extra')],
      referenceTarget: regenerationTarget(board.assets[0], board.clips[0], board.assets) };
    const generated = mergeGenerated(board, [job]);
    function check(project, id) {
      const [first, second, third, removed, independent] = project.clips;
      assert.equal(first.sourceId, id);
      assert.equal(first.videoPrompt.prompt, '@[' + id + '] 与 @[' + id + ']');
      assert.equal(first.imagePrompt, '参考 @[' + id + ']');
      assert.equal(second.sourceId, 'other');
      assert.deepEqual(second.videoPrompt.assetIds, ['other', id]);
      assert.equal(third.sourceId, id);
      assert.equal(third.imagePrompt, '参考 @[' + id + ']');
      assert.deepEqual(removed.videoPrompt.assetIds, []);
      assert.deepEqual(independent.videoPrompt.assetIds, ['other']);
      assert.deepEqual(libraryByType(project, type).usedBy.get(id), [0, 1, 2]);
      assert.deepEqual(generation(first, project.assets).refs.map(a => a.id), [id]);
    }
    check(generated, 'new');
    const restored = { ...generated, ...setCurrentVersion(generated, board.assets[0]) };
    check(restored, 'old');
    check(normalize({ ...generated, clips: [generated.clips[0], ...board.clips.slice(1)] }), 'new');
    check(normalize({ ...restored, clips: [board.clips[0], ...generated.clips.slice(1)] }), 'old');
    const changed = { ...board, assets: [{ ...board.assets[0], imageVersion: 'manual' }, board.assets[1]] };
    check(mergeGenerated(changed, [job]), 'old');
  });
}

test('素材排序按完成时间处理并发任务，筛选与重开不改变版本和项目顺序', async () => {
  const q = harness();
  for (const [id, name] of [['a', '素材10'], ['b', '素材2']]) {
    service.enqueueImage({ id, name, boardId: 'b', mode: 'text_to_image', input: { prompt: name } }, q.ctx);
  }
  for (const id of ['b', 'a']) await q.finish(id, endStep(['https://example.org/' + id + '.jpg']));
  const { jobs } = q.read();
  assert.ok(jobs[0].images[0].generatedAt > jobs[1].images[0].generatedAt);
  const board = { ...normalize({ clips: [] }), boardId: 'b' };
  const saved = mergeGenerated(board, jobs);
  const copy = normalize(JSON.parse(JSON.stringify({ ...saved, assets: [...saved.assets].reverse() })));
  const ids = filters => libraryByType(copy, 'image', filters).media.map(a => a.id);
  assert.deepEqual(ids(), ['image-a-0', 'image-b-0']);
  assert.deepEqual(ids({ history: true, sort: 'oldest' }), ['image-b-0', 'image-a-0']);
  assert.deepEqual(ids({ history: true, sort: 'time', direction: 'asc' }), ['image-b-0', 'image-a-0']);
  assert.deepEqual(ids({ sort: 'name' }), ['image-b-0', 'image-a-0']);
  assert.deepEqual(ids({ sort: 'name', direction: 'desc' }), ['image-a-0', 'image-b-0']);
  assert.deepEqual(copy.assets.map(a => a.id), ['image-b-0', 'image-a-0']);
  const versions = { ...copy, assets: [copy.assets[1], { ...copy.assets[0], currentVersion: true }] };
  versions.assets[0] = { ...versions.assets[0], versionRootId: 'image-b-0' };
  for (const sort of ['newest', 'oldest', 'name']) {
    assert.deepEqual(libraryByType(versions, '', { sort }).media.map(a => a.id), ['image-b-0']);
  }
});

test('按片段顺序混排素材和占位，共用素材按首次引用，重排后更新，未引用与仅配乐置底', () => {
  const board = normalize({
    assets: ['unused', 'music', 'later', 'shared', 'first'].map((id, i) => ({
      id, name: id, generated: true, generatedAt: 10 - i, url: 'https://example.org/' + id + (id === 'music' ? '.mp3' : '.png'),
    })),
    music: { id: 'music', url: 'https://example.org/music.mp3' },
    assetPrompts: ['unusedPreset', 'voice', 'person'].map(id => ({
      id, name: id, type: id === 'voice' ? 'voice' : 'character', prompt: id,
    })),
    clips: [
      { id: 'a', duration: 3, sourceId: 'first', promptIds: ['person'] },
      { id: 'b', duration: 3, imagePrompt: '静帧' },
      { id: 'c', duration: 3, prompt: '@[shared]', promptIds: ['person'] },
      { id: 'd', duration: 3, sourceId: 'later', assetIds: ['shared'], promptIds: ['voice'] },
    ],
  });
  const list = (p, filters) => libraryByType(p, '', { sort: 'clip', ...filters });
  const names = result => result.rows.map(r => (r.asset || r.preset).name);
  const sorted = list(board);
  assert.deepEqual(names(sorted), ['first', 'person', '片段 02', 'shared', 'later', 'voice', 'unused', 'music', 'unusedPreset']);
  assert.deepEqual(names(list(board, { direction: 'desc' })), ['later', 'voice', 'shared', '片段 02', 'first', 'person', 'unused', 'music', 'unusedPreset']);
  assert.deepEqual(sorted.usedBy.get('shared'), [2, 3]);
  assert.deepEqual(sorted.media.map(a => a.id), ['first', 'shared', 'later', 'unused', 'music']);
  assert.deepEqual(names(list(board, { history: true })), ['first', 'shared', 'later', 'unused', 'music']);
  assert.deepEqual(names(list(board, { status: 'pending' })), ['person', '片段 02', 'voice', 'unusedPreset']);
  assert.deepEqual(names(list(board, { usage: 'unused' })), ['unused', 'unusedPreset']);
  const moved = { ...board, clips: reorderClips(board.clips, 'd', 0) };
  assert.deepEqual(names(list(moved)).slice(0, 5), ['later', 'shared', 'voice', 'first', 'person']);
  assert.deepEqual(libraryByType(board, '').media.map(a => a.id), ['unused', 'music', 'later', 'shared', 'first']);
});

test('切换普通音频版本保留配乐和其他片段，无选中片段时只更新全部列表', () => {
  const voice = id => ({ id, type: 'audio', url: 'https://example.org/' + id + '.mp3', generated: true });
  const board = normalize({ assets: [{ ...voice('new'), versionRootId: 'old' }, voice('old')], music: voice('new'),
    clips: ['first', 'second'].map(id => ({ id, duration: 3, prompt: '@[new]' })) });
  const switched = { ...board, ...setCurrentVersion(board, board.assets[1], board.clips[0]) };
  assert.equal(switched.clips[0].videoPrompt.prompt, '@[old]');
  assert.deepEqual(switched.clips[0].videoPrompt.assetIds, ['old']);
  assert.equal(switched.clips[1], board.clips[1]);
  assert.equal(switched.music.id, 'new');
  assert.deepEqual(libraryByType(switched, 'audio', { usage: 'used' }).media.map(a => a.id), ['old']);
  const detached = setCurrentVersion(switched, switched.assets[0]);
  assert.equal(detached.clips, switched.clips);
  assert.deepEqual(libraryByType(detached, 'audio').media.map(a => a.id), ['new']);
  assert.equal(detached.assets.filter(a => a.currentVersion).length, 1);
  const applied = setCurrentVersion(detached, detached.assets[0], detached.clips[0]);
  assert.equal(applied.clips[0].videoPrompt.prompt, '@[new]');
});

test('封面预设保留三位人物、两行标题和场景，按 3:4 提交并允许编辑', async () => {
  const { coverPresets, imageInput, imageRatios } = await import('../video_storyboard/src/images.js');
  const [preset] = coverPresets;
  assert.equal(preset.mode, 'image_to_image');
  assert.equal(preset.ratio, '3:4');
  assert.equal(preset.prompt.match(/<[^>]+>/g).length, 6);
  for (const text of ['人物A（正中）', '人物B（一侧）', '人物C（另一侧）', '第一行文字', '第二行文字', '标题排版硬约束', '<核心场景>', '台标或logo。']) {
    assert.ok(preset.prompt.includes(text));
  }
  const prompt = preset.prompt.replace('<核心场景>', '海边婚礼');
  const model = 'imgapi+gpt-image-2.6';
  assert.ok(imageRatios('image_to_image', model).includes(preset.ratio));
  assert.deepEqual(imageInput({ ...preset, prompt, model }), { prompt, aspect: '3:4', model, size: '1k' });
  assert.ok(preset.prompt.includes('<核心场景>'));
});

test('图生图封面按人物设定顺序使用当前图，排除旧版、同角色候选、未生成角色、场景及道具', async t => {
  const { coverCharacters } = await import('../video_storyboard/src/model.js');
  const { prepareImage } = await import('../video_storyboard/src/media.js');
  const { coverPresets } = await import('../video_storyboard/src/images.js');
  const assetPrompts = ['main', 'scene', 'other', 'prop', 'missing'].map(id => ({
    id, name: id, type: ['scene', 'prop'].includes(id) ? id : 'character', prompt: id,
  }));
  const picture = (id, promptId, generatedAt) => ({ id, promptId, generatedAt, type: 'image',
    url: join(tmpdir(), 'data', 'storyboards', 'board', 'assets', 'image-' + id + '.png') });
  const project = normalize({ assetPrompts, clips: [], assets: [
    picture('scene', 'scene', 6), picture('prop', 'prop', 5), picture('other', 'other', 4),
    { ...picture('new', 'main', 3), versionRootId: 'original' }, picture('candidate', 'other', 2),
    { ...picture('original', 'main', 1), currentVersion: true },
  ] });
  const refs = coverCharacters(project);
  assert.deepEqual(refs.map(a => a.id), ['original', 'other']);
  assert.deepEqual(coverCharacters({ ...project, assetPrompts: [] }), []);
  const previous = globalThis.window;
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  const calls = [];
  globalThis.window = { AgentSpaces: { uploadFilesToPublic: async paths => {
    calls.push(paths);
    return paths.map((_, i) => 'https://example.org/' + i + '.png');
  } } };
  const form = { ...coverPresets[0], model: 'imgapi+gpt-image-2.6', assetIds: refs.map(a => a.id) };
  const input = await prepareImage(form, project.assets);
  assert.deepEqual(calls, [refs.map(a => a.url)]);
  assert.deepEqual(input.images, ['https://example.org/0.png', 'https://example.org/1.png']);
  assert.equal(input.aspect, '3:4');
  await assert.rejects(prepareImage({ ...form, assetIds: [] }, project.assets), /请选择 1 至 4 张参考图片/);
  assert.equal((await prepareImage({ ...form, mode: 'text_to_image' }, project.assets)).images, undefined);
  assert.equal(calls.length, 1);
});

test('编辑封面按当前版本恢复表单，旧项目取最后成功的任务，上传替换后不误用历史', async () => {
  const { coverHistory } = await import('../video_storyboard/src/images.js');
  const coverForm = (...args) => coverHistory(...args).form;
  const project = { boardId: 'board', assets: ['a', 'b'].map(id => ({ id, type: 'image' })) };
  const job = { boardId: 'board', id: 'current', status: 'completed', cover: true, mode: 'image_to_image',
    images: [{ generatedAt: 10, imagePrompt: '海报\n\n请避免：水印' }], refs: ['b', 'deleted', 'a'],
    usage: { model: 'imgapi+seedream-5.5', quality: '1.5k' },
    coverForm: { title: '回家', prompt: '海报', negativePrompt: '水印', ratio: '2:3' } };
  const old = { ...job, id: 'old', name: '旧封面', coverForm: undefined,
    mode: 'text_to_image', refs: [], images: [{ generatedAt: 20, imagePrompt: '旧提示词' }] };
  const records = [old, job, ...[{ status: 'failed' }, { boardId: 'other' }, { cover: false }].map(changes =>
    ({ ...job, ...changes, images: [{ generatedAt: 30 }] }))];
  assert.deepEqual(coverForm('job:current', records, project), {
    ...job.coverForm, mode: job.mode, assetIds: ['b', 'a'], model: job.usage.model, resolution: '1.5k',
  });
  const legacy = coverForm('legacy-version', records, project);
  assert.equal(legacy.mode, 'text_to_image');
  assert.equal(legacy.prompt, '旧提示词');
  assert.equal(legacy.ratio, '3:4');
  assert.equal(coverForm('upload:new', records, project), null);
  assert.equal(coverForm('job:missing', records, project), null);
  assert.equal(coverForm(undefined, records, project), null);
});

test('封面历史按完成时间展示项目生成的每张图，选中同一任务的其他图片时沿用对应表单', async () => {
  const { coverHistory } = await import('../video_storyboard/src/images.js');
  const project = { boardId: 'board', assets: [], deletedAssetIds: ['deleted'] };
  const job = { boardId: 'board', id: 'old', status: 'completed', cover: true, mode: 'image_to_image',
    images: [{ id: 'first', generatedAt: 5 }, { id: 'second', generatedAt: 5 }], coverForm: { prompt: '第一版' } };
  const records = [job, { ...job, id: 'new', images: [{ id: 'latest', generatedAt: 9 }, { id: 'deleted', generatedAt: 9 }] },
    { ...job, status: 'failed' }, { ...job, boardId: 'other' }, { ...job, cover: false }];
  const history = version => coverHistory(version, records, project);
  assert.deepEqual(history('job:old').versions.map(a => a.id), ['latest', 'first', 'second']);
  assert.equal(history('job:old').currentId, 'first');
  assert.equal(history('legacy').currentId, 'latest');
  assert.equal(history('image:second').currentId, 'second');
  assert.equal(history('image:second').form.prompt, '第一版');
  assert.equal(history('upload:file').currentId, undefined);
  assert.equal(history('upload:file').versions.length, 3);
});

test('切换封面只接受当前项目已完成的封面原图，失败时原版本不变且不启动生成', async t => {
  const q = diskQueue(t);
  const job = { boardId: 'board', status: 'completed', cover: true, images: [{ id: 'image-a', url: join(q.folder, 'image-a.png') }] };
  const select = (boardId = 'board', imageId = 'image-a') => service.selectCover({ boardId, imageId }, q.ctx);
  const save = jobs => q.ctx.writeConfig('', { revision: 1, jobs, covers: { board: 'job:previous' } });
  save([job]);
  await assert.rejects(select('other'), /未找到/);
  await assert.rejects(select('board', 'image-missing'), /未找到/);
  for (const patch of [{ status: 'failed' }, { cover: false }]) {
    save([{ ...job, ...patch }]);
    await assert.rejects(select(), /未找到/);
  }
  save([job, { ...job, status: 'running' }]);
  await assert.rejects(select(), /正在生成/);
  save([{ ...job, images: [{ id: 'image-a', url: join(q.ctx.projectDir, 'image-a.png') }] }]);
  await assert.rejects(select(), /素材目录/);
  assert.equal(q.read().covers.board, 'job:previous');
  assert.equal(q.calls.length, 0);
});

test('封面生成按项目互斥，失败保留旧版并允许重试，普通生图不改变封面', async () => {
  const q = harness();
  q.ctx.writeConfig('', { revision: 1, jobs: [], covers: { board: 'previous' } });
  const job = { id: 'cover', name: '亲情微电影海报', boardId: 'board', cover: true, mode: 'text_to_image',
    input: { prompt: '测试海报', aspect: '3:4' } };
  await assert.rejects(service.uploadCover({ boardId: '../test', data: 'AQ==' }, q.ctx), /项目 ID/);
  assert.throws(() => service.enqueueImage({ ...job, clip: 'clip' }, q.ctx), /封面任务/);
  service.enqueueImage(job, q.ctx);
  assert.throws(() => service.enqueueImage({ ...job, id: 'duplicate' }, q.ctx), /已有封面/);
  await assert.rejects(service.uploadCover({ boardId: 'board', data: 'AQ==' }, q.ctx), /封面正在生成/);
  service.enqueueImage({ ...job, id: 'normal', cover: false }, q.ctx);
  await q.finish('normal', endStep(['https://example.org/normal.png']));
  await q.finish('cover', { error: '封面失败' });
  assert.deepEqual(q.read().covers, { board: 'previous' });
  assert.equal(q.read().jobs[0].status, 'failed');
  q.control('retry', 'cover');
  assert.equal(q.read().jobs[0].cover, true);
  await q.finish('cover', endStep(['https://example.org/cover.png']));
  const state = q.read();
  assert.equal(state.covers.board, 'job:cover');
  const board = { ...normalize(sample), boardId: 'board' };
  const merged = mergeGenerated(board, state.jobs);
  assert.deepEqual(merged.clips, board.clips);
  assert.ok(merged.assets.some(a => a.url === 'https://example.org/cover.png'));
  assert.equal(mergeGenerated({ ...board, boardId: 'another' }, state.jobs).assets.length, board.assets.length);
});

test('空分镜添加封面后可独立保存并在项目库重开，不影响普通临时草稿', async t => {
  const store = await storageFixture(t);
  const first = await store.start();
  const second = await store.create({ clips: [] });
  await store.save(first);
  await store.save({ ...second, title: '仅封面' }, false, true);
  assert.deepEqual((await store.list()).map(row => row.id), [second.boardId]);
  assert.equal((await store.open(second.boardId)).title, '仅封面');
  assert.equal(store.drafts.has(first.boardId), true);
});

test('上传成片按顺序写入项目 assets，同名上传不覆盖，拒绝越界和无效分块', async t => {
  const { default: { saveClipVideoChunk } } = await import('../video_storyboard/src/services/clipVideo.js');
  const { isProjectAsset } = await import('../video_storyboard/src/model.js');
  const projectDir = mkdtempSync(join(tmpdir(), '分镜上传-'));
  t.after(() => rmSync(projectDir, { recursive: true, force: true }));
  const directory = 'storyboards/board/assets';
  const chunk = { directory, uploadId: 'first', ext: 'mp4', offset: 0, size: 6, data: 'YWJj' };
  const send = (patch, user = { id: 'alice' }) => saveClipVideoChunk({ ...chunk, ...patch }, { user, projectDir });
  await assert.rejects(send({}, null), /请先登录/);
  for (const patch of [{ directory: 'storyboards/../assets' }, { uploadId: '../x' }, { uploadId: undefined }, { ext: 'txt' }]) {
    await assert.rejects(send(patch), /无效/);
  }
  await assert.rejects(send({ size: 2 }), /大小/);
  assert.equal(await send({}), null);
  await assert.rejects(send({ offset: 2 }), /顺序/);
  const first = await send({ offset: 3, data: 'ZGVm' });
  const second = await send({ size: 3 });
  assert.equal(first.url, join(projectDir, 'data', directory, first.id + '.mp4'));
  assert.ok(isProjectAsset(first.url));
  assert.ok(first.generatedAt > 0);
  assert.notEqual(first.url, second.url);
  assert.equal(readFileSync(first.url, 'utf8'), 'abcdef');
  assert.equal(readFileSync(second.url, 'utf8'), 'abc');
});

test('上传成片清除该片段的旧失败和连带跳过状态，重开后不再批量重试，新失败仍显示', async t => {
  const { edit, historyFor } = await import('../video_storyboard/src/history.js');
  const store = await storageFixture(t);
  await store.start(false);
  const project = await store.create({ clips: [{ id: 'a', duration: 3 }, { id: 'b', duration: 4 }] });
  const job = { boardId: project.boardId, kind: 'video', clip: 'a', status: 'failed', name: '片段 01' };
  const records = [
    { ...job, id: 'legacy' },
    { ...job, id: 'video', failedAt: 5 },
    { ...job, id: 'image', kind: 'image', failedAt: 7 },
    { ...job, id: 'skipped', dependsOn: 'image', status: 'skipped' },
    { ...job, id: 'other', clip: 'b' },
    { ...job, id: 'another', boardId: 'another' },
    { ...job, id: 'preset', kind: 'image', clip: undefined },
  ];
  assert.equal(timelineJobs(projectJobs(records, project)).get('a').status, 'failed');
  const asset = { id: 'uploaded', name: '成片', url, type: 'video', uploadedClipId: 'a', generatedAt: 10 };
  const next = edit(historyFor(project), { type: 'uploadClipVideo', asset }).project;
  await store.save(next);
  for (const board of [next, await store.open(project.boardId)]) {
    const visible = projectJobs(records, board);
    assert.deepEqual(visible.map(j => j.id), ['other', 'preset']);
    assert.equal(timelineJobs(visible).has('a'), false);
    assert.equal(timelineJobs(visible).get('b').status, 'failed');
    assert.equal(queueSummary(visible).counts.failed, 2);
    const later = status => timelineJobs(projectJobs([...records, { ...job, id: 'later', status, failedAt: 11 }], board));
    assert.equal(later('running').get('a').status, 'running');
    assert.equal(later('failed').get('a').id, 'later');
  }
  assert.equal(records[0].status, 'failed');
  assert.deepEqual(projectJobs(records, { ...next, boardId: 'another', assets: [] }).map(j => j.id), ['another']);
});

test('上传成片只切换目标片段，撤销保留版本，重开后按当前成片导出', async t => {
  const { clipVideoHistory } = await import('../video_storyboard/src/model.js');
  const { edit, historyFor } = await import('../video_storyboard/src/history.js');
  const { exportClips } = await import('../video_storyboard/src/media.js');
  const { batchOptions } = await import('../video_storyboard/src/batch.js');
  const store = await storageFixture(t);
  await store.start(false);
  const board = await store.create({
    assets: [{ id: 'old', type: 'video', url, generated: true, generatedClipId: 'a', generatedAt: 1 },
      { id: 'ref', url: 'sample:1' }],
    clips: [{ id: 'a', duration: 3, sourceId: 'old', videoPrompt: { prompt: '@[ref]', assetIds: ['ref'] } },
      { id: 'b', duration: 4, sourceId: 'old' }],
  });
  const asset = { id: 'video-new', name: '成片.mp4', type: 'video', duration: 7, generated: false,
    url: join(tmpdir(), 'data', 'storyboards', board.boardId, 'assets', 'video-new.mp4'),
    uploadedClipId: 'a', generatedAt: 2 };
  const state = edit(historyFor(board), { type: 'uploadClipVideo', asset });
  assert.deepEqual(state.project.clips, [{ ...board.clips[0], sourceId: asset.id }, board.clips[1]]);
  const previous = edit(state, { type: 'undo' });
  assert.deepEqual(previous.project.clips, board.clips);
  assert.deepEqual(clipVideoHistory(previous.project.assets, 'a').map(a => a.id), [asset.id, 'old']);
  await store.save(edit(previous, { type: 'redo' }).project);
  const reopened = await store.open(board.boardId);
  assert.deepEqual(clipVideoHistory(reopened.assets, 'a').map(a => a.id), [asset.id, 'old']);
  assert.deepEqual(clipVideoHistory(reopened.assets, 'b'), []);
  assert.deepEqual(batchOptions(reopened, []).missing, []);
  assert.equal(exportClips(reopened)[0].asset.url, asset.url);
  assert.equal(exportClips(reopened)[0].duration, 3);
});

test('片段视频历史按来源和生成时间排列，旧队列补齐归属且不覆盖手选画面，重排、重开和删除后保持隔离', async t => {
  const { clipVideoHistory } = await import('../video_storyboard/src/model.js');
  const { exportClips } = await import('../video_storyboard/src/media.js');
  const store = await storageFixture(t);
  await store.start(false);
  const video = (id, generatedAt) => ({ id, name: '同名', type: 'video', url, generated: true, generatedAt });
  const board = await store.create({ assets: [video('old', 1), video('other', 2), video('latest', 4),
    video('unknown', 5), { id: 'import', url }, { id: 'i', url: 'sample:1' }],
    clips: [{ id: 'a', duration: 4, sourceId: 'old', prompt: '@[other]' },
      { id: 'b', duration: 3, sourceId: 'other' }] });
  const completed = { boardId: board.boardId, status: 'completed' };
  const jobs = [
    { ...completed, clip: 'a', video: video('latest', 4), sourceId: 'old' },
    { ...completed, clip: 'b', video: video('other', 2) },
    { ...completed, clip: 'a', video: video('old', 1) },
    { ...completed, clip: 'a', video: video('wrong-board', 6), boardId: 'another' },
    { ...completed, clip: 'a', video: video('failed', 7), status: 'failed' },
    { ...completed, clip: 'a', video: video('batch', 3), batchId: 'batch', sourceId: 'i' },
  ];
  const ids = (project, id) => clipVideoHistory(project.assets, id).map(a => a.id);
  const merged = mergeGenerated(board, jobs);
  assert.equal(merged.clips[0].sourceId, 'old');
  assert.deepEqual(ids(merged, 'a'), ['latest', 'batch', 'old']);
  assert.deepEqual(ids(merged, 'b'), ['other']);
  assert.equal(mergeGenerated(merged, jobs), merged);
  const clips = reorderClips(merged.clips, 'b', 0);
  await store.save({ ...merged, clips });
  const reopened = await store.open(board.boardId);
  assert.equal(reopened.clips[1].id, 'a');
  assert.deepEqual(ids(reopened, 'a'), ['latest', 'batch', 'old']);
  assert.equal(exportClips(reopened)[1].asset.id, 'old');
  const removed = { ...reopened, ...removeAssets(reopened, ['batch']) };
  assert.deepEqual(ids(mergeGenerated(removed, jobs), 'a'), ['latest', 'old']);
});

test('片段画面重新生成归入历史，单纯重新生成参考视频不占用该片段的版本', async () => {
  const { clipVideoHistory } = await import('../video_storyboard/src/model.js');
  const board = { ...normalize({ assets: [{ id: 'v', url }],
    clips: [{ id: 'a', duration: 3, sourceId: 'v' }, { id: 'b', duration: 3, sourceId: '', prompt: '@[v]' }] }), boardId: 'b' };
  const jobs = board.clips.map(clip => ({ boardId: 'b', status: 'completed',
    referenceTarget: regenerationTarget(board.assets[0], clip, board.assets),
    video: { id: 'new-' + clip.id, type: 'video', url, generated: true } }));
  const result = mergeGenerated(board, jobs);
  assert.deepEqual(clipVideoHistory(result.assets, 'a').map(a => a.id), ['new-a']);
  assert.deepEqual(clipVideoHistory(result.assets, 'b'), []);
  assert.deepEqual(result.clips[1].videoPrompt.assetIds, ['new-b']);
});

test('重新生成视频仅替换提交时匹配的画面，手动更换或无选中片段只保存版本', () => {
  const board = { boardId: 'b', ...normalize({ assets: [{ id: 'v', url }, { id: 'i', url: 'sample:1' }],
    clips: [{ id: 'clip', sourceId: 'v', duration: 3, prompt: '@[i]' }] }) };
  const [clip] = board.clips;
  const job = { boardId: 'b', status: 'completed', video: { id: 'new', type: 'video', url, generated: true },
    referenceTarget: regenerationTarget(board.assets[0], clip, board.assets) };
  const saved = mergeGenerated(board, [job]);
  assert.equal(saved.clips[0].sourceId, 'new');
  assert.equal(saved.clips[0].videoPrompt, clip.videoPrompt);
  const changed = { ...board, clips: [{ ...clip, sourceId: 'i' }] };
  assert.equal(mergeGenerated(changed, [job]).clips[0], changed.clips[0]);
  const detached = mergeGenerated(board, [{ ...job, referenceTarget: regenerationTarget(board.assets[0], null, board.assets) }]);
  assert.equal(detached.clips, board.clips);
  assert.deepEqual(libraryByType(detached, 'video').media.map(a => a.id), ['new']);
});

test('旧队列可恢复音色版本关系，不重放替换或合并同名素材', () => {
  const audio = id => ({ id, type: 'audio', url: 'https://example.org/' + id + '.mp3', name: '同名音色', generated: true });
  const board = { boardId: 'b', ...normalize({ assets: ['new', 'other', 'old'].map(audio),
    clips: [{ id: 'clip', duration: 3, prompt: '@[old]' }] }) };
  const jobs = [{ boardId: 'b', status: 'completed', audio: audio('new'), referenceTarget: { assetId: 'old', clipId: 'clip' } }];
  const saved = mergeGenerated(board, jobs);
  assert.equal(saved.clips, board.clips);
  assert.equal(mergeGenerated(saved, jobs), saved);
  assert.deepEqual(libraryByType(saved, 'audio').media.map(a => a.id), ['new', 'other']);
  const target = regenerationTarget(saved.assets[0], saved.clips[0], saved.assets);
  const updated = mergeGenerated(saved, [{ ...jobs[0], audio: audio('third'), referenceTarget: target }]);
  assert.equal(updated.clips[0].videoPrompt.prompt, '@[third]');
  assert.deepEqual(libraryByType(updated, 'audio', { history: true, origin: 'old' }).media.map(a => a.id), ['third', 'new', 'old']);
});

test('多图结果按最新首尾帧顺序只换第一张，移除、手动替换、失败均不覆盖引用', () => {
  const project = { boardId: 'board', ...normalize({
    assets: ['a', 'b'].map(id => ({ id, url: 'https://example.org/' + id + '.png' })),
    clips: [{ id: 'clip', duration: 4, videoPrompt: { mode: 'frames2video', prompt: '@[a]', assetIds: ['b', 'a'] } }],
  }) };
  const job = { boardId: 'board', status: 'completed', referenceTarget: { clipId: 'clip', assetId: 'a' },
    images: ['new1', 'new2'].map(id => ({ id, type: 'image', url: 'https://example.org/' + id + '.png' })) };
  const merged = mergeGenerated(project, [job]);
  assert.deepEqual(merged.clips[0].videoPrompt.assetIds, ['b', 'new1']);
  assert.equal(merged.clips[0].videoPrompt.prompt, '@[new1]');
  assert.equal(merged.clips[0].videoPrompt.mode, 'frames2video');
  assert.equal(merged.assets.length, 4);
  assert.equal(mergeGenerated(project, [{ ...job, status: 'failed' }]), project);
  const changed = { ...project, assets: project.assets.map(a => ({ ...a, imageVersion: 'manual' })) };
  assert.equal(mergeGenerated(changed, [job]).clips, changed.clips);
  const removed = { ...project, ...removeAssets(project, ['a']) };
  assert.deepEqual(mergeGenerated(removed, [job]).clips, removed.clips);
  const detached = normalize({ ...project, clips: [{ id: 'clip', duration: 3, prompt: '空镜' }] });
  assert.deepEqual(mergeGenerated({ ...detached, boardId: 'board' }, [job]).clips, detached.clips);
});

test('参考占位按设定顺序补齐，跨段显示队列状态，生成后替换占位且自定义标题不改变角色名', async () => {
  const person = { id: 'C', name: '林晚', type: 'character', prompt: '人物三视图' };
  const scene = { id: 'L', name: '门厅', type: 'scene', prompt: '空镜设定图' };
  const raw = { assetPrompts: [person, scene], clips: [
    { duration: 6, promptIds: ['L', 'C'], imagePrompt: '片段静帧', prompt: '推镜' },
    { duration: 5, promptIds: ['C'], prompt: '回头' },
  ] };
  const boardId = 'board';
  const board = { ...normalize(raw), boardId };
  const slots = (project, i, jobs = []) => {
    const clip = project.clips[i];
    const refs = clip.videoPrompt.assetIds.map(id => project.assets.find(a => a.id === id));
    return referenceSlots(clip, project, refs, jobs);
  };
  assert.deepEqual(slots(board, 0).map(s => s.pending), [scene, person]);
  assert.equal(generation(board.clips[0], board.assets).input.mode, 'text2video');
  const fields = presetFields(person);
  assert.deepEqual(fields, { promptId: 'C', title: '林晚', prompt: '人物三视图', ratio: '9:16', resolution: '1k' });
  assert.equal(presetFields(scene).ratio, '4:3');
  assert.equal(imageTitle({ title: '  ', prompt: '空镜' }), 'AI · 空镜');
  const q = harness();
  const name = imageTitle({ ...fields, title: ' 林晚 · 服装稿 ' }, person);
  service.enqueueImage({ id: 'portrait', boardId, name, promptName: person.name, promptId: fields.promptId,
    mode: 'text_to_image', input: { prompt: fields.prompt } }, q.ctx);
  assert.equal(slots(board, 0, q.read().jobs)[1].job.status, 'running');
  assert.equal(slots(board, 1, q.read().jobs)[0].job.id, 'portrait');
  await q.finish('portrait', endStep(['https://example.org/portrait.png']));
  const saved = normalize(JSON.parse(JSON.stringify(mergeGenerated(board, q.read().jobs))));
  assert.equal(slots(saved, 0)[0].pending.id, scene.id);
  assert.equal(slots(saved, 0)[1].name, '林晚 · 服装稿');
  assert.equal(slots(saved, 0)[1].imagePrompt, fields.prompt);
  assert.deepEqual(slots(saved, 1), saved.assets);
  assert.equal(generation(saved.clips[0], saved.assets).input.prompt, '{{Mixed 1}} 是林晚。\n推镜');
  const removed = { ...saved, ...removeAssets(saved, [saved.assets[0].id]) };
  assert.equal(slots(removed, 1)[0].pending.id, 'C');
});

test('片段静帧和音色占位适配旧项目及画外音，首尾帧保持两格', () => {
  const voices = ['甲', '乙'].map(id => ({ id, name: id, type: 'voice', prompt: '样句' }));
  const p = normalize({ assetPrompts: voices, clips: [
    { duration: 4, imagePrompt: '海上灯塔' },
    { duration: 4, imagePrompt: '门厅', videoPrompt: { mode: 'frames2video' } },
    { duration: 4, promptIds: ['甲'], lines: [{ speakerId: '乙', type: '画外音', onScreen: false, text: '你好', start: 8, end: 9 }] },
    { duration: 4, prompt: '视频提示词' },
  ] });
  const slots = (i, refs = []) => referenceSlots(p.clips[i], p, refs);
  assert.equal(slots(0)[0].pending.prompt, '海上灯塔');
  const image = { id: 'img', type: 'image' };
  assert.deepEqual(slots(0, [image]), [image]);
  assert.deepEqual(slots(1), [undefined, undefined]);
  assert.deepEqual(p.clips[2].promptIds, ['乙']);
  assert.ok(!('lines' in p.clips[2]));
  assert.deepEqual(slots(2).map(s => s.pending.id), ['乙']);
  assert.deepEqual(slots(3), []);
});

function voiceOnlySecondClip() {
  const raw = JSON.parse(readFileSync(new URL('../video_storyboard/skills/video-to-storyboard/example.json', import.meta.url)));
  raw.clips[1].promptIds = ['S1'];
  raw.clips[1].videoPrompt.prompt = '画外的阿岚{{ Mixed1 }}说：{看见了。}';
  return raw;
}

test('角色音色只关联发声片段，图音双参考可重开、替换和删除，保留配乐和用户选择', async t => {
  const { prepareVideo, archiveAssets } = await import('../video_storyboard/src/media.js');
  const raw = voiceOnlySecondClip();
  raw.clips.push({ id: 'still', duration: 3, promptIds: ['C1'] },
    { id: 'frames', duration: 3, promptIds: ['S1'], videoPrompt: { mode: 'frames2video' } });
  const store = await storageFixture(t);
  await store.start();
  const board = await store.create(raw);
  const { boardId } = board;
  const q = harness();
  const input = audioInput({ prompt: '这到底是怎么一回事？' });
  for (const id of ['first', 'another']) {
    service.enqueueAudio({ id, boardId, input, promptId: 'S1', speakerName: '阿岚', name: '音色基准 · 阿岚' }, q.ctx);
    await q.finish(id, endStep(['https://example.org/' + id + '.mp3']));
  }
  assert.deepEqual(q.calls[0].input, { ...input, audioPurpose: 'voiceSample', prompt: '单人干声，无配乐、无音效，只说：“这到底是怎么一回事？”' });
  service.enqueueImage({ id: 'face', boardId, promptId: 'C1', name: '阿岚', mode: 'text_to_image', input: { prompt: '三视图' } }, q.ctx);
  await q.finish('face', endStep(['https://example.org/face.png']));
  const { jobs } = q.read();
  await store.save(mergeGenerated(board, jobs));
  const saved = await store.open(boardId);
  assert.deepEqual(saved.clips.map(c => c.videoPrompt.assetIds), [
    ['image-face-0', 'audio-first'], ['audio-first'], ['image-face-0'], [],
  ]);
  assert.equal(saved.music, null);
  assert.equal(saved.clips[1].sourceId, '');
  assert.equal(mergeGenerated(saved, jobs), saved);
  assert.equal(archiveAssets(saved, true).length, 2);
  const request = await prepareVideo(saved.clips[0], saved.assets);
  assert.ok(request.prompt.startsWith('阿岚{{Mixed 1}}{{Mixed 2}}（音色参考，仅模仿声线，不复述样句）'));
  assert.equal(request.prompt.match(/Mixed/g).length, 2);
  assert.deepEqual(request.images, ['https://example.org/face.png']);
  assert.deepEqual(request.audios, ['https://example.org/first.mp3']);
  assert.equal(request.enableSound, 'on');
  assert.equal(request.mode, 'mixed2video');
  const solo = await prepareVideo(saved.clips[1], saved.assets);
  assert.deepEqual(solo.images, []);
  assert.deepEqual(solo.audios, request.audios);
  assert.ok(solo.prompt.startsWith('画外的阿岚{{Mixed 1}}（音色参考'));
  const replaced = { ...saved, ...assignVoice(saved, 'audio-another', 'S1') };
  assert.deepEqual(replaced.clips[0].videoPrompt.assetIds, ['image-face-0', 'audio-another']);
  assert.deepEqual(replaced.clips[1].videoPrompt.assetIds, ['audio-another']);
  const removed = { ...replaced, ...removeAssets(replaced, ['audio-another']) };
  assert.equal(mergeGenerated(removed, jobs), removed);
  assert.equal((await prepareVideo(removed.clips[0], removed.assets)).audios, undefined);
});

test('导入旧分镜只补空字幕，忽略 Mixed 和音效，重开保留手动清空', async t => {
  const store = await storageFixture(t);
  await store.start();
  const project = await store.create({ tracks: { subtitles: false }, clips: [
    { duration: 3, subtitle: '', prompt: '甲{{ Mixed1 }}说：{ 你好！ }\n旁白：{天亮了。} 音效：<铃声>' },
    { duration: 3, prompt: '画外音：{再见！}' },
    { duration: 3, subtitle: '手写字幕', prompt: '甲说：{不覆盖}' },
    { duration: 3, prompt: '远景{{ Mixed2 }}，音效：<海风>' },
  ] });
  assert.equal(project.tracks.subtitles, false);
  assert.deepEqual(project.clips.map(c => c.subtitle), ['你好！\n天亮了。', '再见！', '手写字幕', '']);
  project.clips[0].subtitle = '';
  await store.save(project);
  const { clips } = await store.open(project.boardId);
  assert.equal(clips[0].subtitle, '');
  const { fillEmptySubtitles } = await import('../video_storyboard/src/shotTimes.js');
  const filled = fillEmptySubtitles(clips);
  assert.equal(filled[0].subtitle, '你好！\n天亮了。');
  assert.equal(clips[0].subtitle, '');
  assert.equal(fillEmptySubtitles(filled), filled);
});

test('旧分镜保存后只保留发声音色引用，重开时保留字幕、视频提示词和原声', async t => {
  const store = await storageFixture(t);
  await store.start();
  const project = await store.create({
    assetPrompts: ['甲', '乙', '旁白'].map(id => ({ id, type: 'voice', name: id, prompt: '试音' })),
    clips: [{ duration: 3, promptIds: ['甲', '乙'], subtitle: '灯塔亮了',
      videoPrompt: { prompt: '甲说：{看！} 旁白：{灯塔亮了。}', enableSound: 'on' },
      lines: ['旁白', '甲', '甲'].map(speakerId => ({ speakerId })) }],
  });
  const saved = await store.open(project.boardId);
  assert.deepEqual(saved, project);
  const [clip] = saved.clips;
  assert.ok(!('lines' in clip));
  assert.deepEqual(clip.promptIds, ['甲', '旁白']);
  assert.equal(clip.subtitle, '灯塔亮了');
  const { input } = generation(clip, saved.assets);
  assert.equal(input.prompt, '甲说：{看！} 旁白：{灯塔亮了。}');
  assert.equal(input.enableSound, 'on');
});

test('多发音人按设定顺序引用，按台词归属过滤旁白，批量生图后顺延音频编号', async () => {
  const { prepareVideo } = await import('../video_storyboard/src/media.js');
  const voices = ['甲', '旁白'].map((name, i) => ({ id: 'S' + i, name, type: 'voice', prompt: '样句' }));
  const lines = voices.map((voice, i) => ({ speakerId: voice.id, start: i, end: i + 1, text: '话', type: i ? '旁白' : '对白', onScreen: !i }));
  const base = { ...normalize({ assetPrompts: voices, assets: [{ id: 'v', type: 'video', url }],
    clips: [{ duration: 4, id: 'a', lines, promptIds: ['S0','S1'], videoPrompt: { prompt: '参考 @[v]', assetIds: ['v'] } },
      { duration: 3, id: 'b', lines: [lines[0]], promptIds: ['S0','S1'] }] }), boardId: 'board' };
  const jobs = voices.map(p => ({ status: 'completed', boardId: 'board', audio: { type: 'audio', id: p.id + '-audio',
    name: p.name, speakerName: p.name, promptId: p.id, url: 'https://example.org/' + p.id + '.wav' } })).reverse();
  const project = mergeGenerated(base, jobs);
  assert.deepEqual(project.clips[1].videoPrompt.assetIds, ['S0-audio']);
  const input = await prepareVideo(project.clips[0], project.assets);
  assert.equal(input.enableSound, 'on');
  assert.deepEqual(input.audios, ['https://example.org/S0.wav','https://example.org/S1.wav']);
  assert.ok(input.prompt.includes('{{Mixed 2}} 是甲的音色参考') && input.prompt.includes('{{Mixed 3}} 是旁白的音色参考'));
  const q = serialHarness(), item = batchItem('a');
  service.saveGenerationSettings(service.generationSettings(null, q.ctx).choices, q.ctx);
  item.video = { input, refs: project.clips[0].videoPrompt.assetIds };
  service.enqueueBatch({ batchId: 'dual', boardId: 'board', items: [item] }, q.ctx);
  await q.finish(q.calls[0].id, endStep(['https://example.org/new.png']));
  const sent = q.calls[1].input;
  assert.deepEqual(sent.audios, input.audios);
  assert.ok(sent.prompt.includes('{{Mixed 3}} 是甲的音色参考') && sent.prompt.includes('{{Mixed 4}} 是旁白的音色参考'));
  assert.ok(sent.prompt.endsWith('参考 {{Mixed 2}}'));
});

test('音频可手动引用，不能作为画面或首尾帧，万相检查时长与条数', () => {
  const audios = Array.from({ length: 6 }, (_, i) => ({ id: 'a' + i, type: 'audio', duration: 2, url: 'https://example.org/' + i + '.mp3' }));
  const clip = { duration: 5, videoPrompt: { model: 'wanx3.0', prompt: '试音 @[a0]' } };
  const base = normalize({ clips: [clip], assets: audios });
  assert.equal(base.clips[0].sourceId, '');
  assert.equal(base.clips[0].videoPrompt.enableSound, 'on');
  assert.equal(generation(base.clips[0], base.assets).input.prompt, '试音 {{Mixed 1}}');
  assert.throws(() => normalize({ clips: [{ ...clip, sourceId: 'a0' }], assets: audios }), /不能将音频用作画面/);
  assert.throws(() => normalize({ clips: [{ duration: 3, videoPrompt: { mode: 'frames2video', assetIds: ['a0'] } }], assets: audios }), /首尾帧/);
  assert.throws(() => generation(appendReferences(base.clips, base.clips[0].id, audios)[0], audios), /5 条/);
  assert.throws(() => generation(base.clips[0], [{ ...audios[0], duration: 16 }]), /15 秒/);
  assert.throws(() => generation({ ...clip, videoPrompt: { model: 'kling-v4-5', assetIds: ['a0'] } }, audios), /不支持音色/);
});

test('语音任务按固定工作流串行执行，重试、入库、删除与视频通知互不干扰', async () => {
  const { completedSince } = await import('../video_storyboard/src/notifications.js');
  const q = harness();
  const input = audioInput({ prompt: '早上好。' });
  const submit = id => service.enqueueAudio({ id, boardId: 'board', name: '旁白', input }, q.ctx);
  submit('a'); submit('a'); submit('b');
  assert.equal(q.calls.length, 1);
  assert.equal(q.calls[0].workflow, '820bf3b7-9d50-4f6d-966d-8e442960a233');
  assert.deepEqual(q.calls[0].input, { plugin: 'libtv', model: 'seed-audio-1.0', audioPurpose: 'speech', prompt: '早上好。', voiceId: '' });
  const audio = 'https://example.org/sound.mp3';
  await q.finish('a', endStep([audio]));
  assert.equal(q.calls[1].id, 'b');
  await q.finish('b', { nodeType: 'libtv_upload', output: { urls: [audio] } });
  assert.equal(q.read().jobs[1].status, 'failed');
  q.control('retry', 'b');
  await q.finish('b', endStep({ audio: { audioUrl: audio } }));
  const { jobs } = q.read();
  assert.deepEqual(completedSince([], jobs), []);
  const base = { ...normalize(sample), boardId: 'board' };
  const saved = mergeGenerated(base, jobs);
  assert.equal(saved.assets[0].type, 'audio');
  assert.equal(saved.assets[1].url, audio);
  assert.equal(saved.music, base.music);
  assert.equal(saved.clips, base.clips);
  assert.equal(mergeGenerated(saved, jobs), saved);
  const removed = { ...saved, ...removeAssets(saved, ['audio-a']) };
  assert.equal(mergeGenerated(removed, jobs), removed);
  assert.equal(normalize({ ...saved, music: saved.assets[0] }).music.id, 'audio-b');
});

test('LibTV 解绑只调用已授权的插件动作，提示旧版插件和命令失败', async () => {
  const { unbindLibTVCanvas } = await import('../video_storyboard/src/libtv.js');
  const manifest = JSON.parse(readFileSync(new URL('../video_storyboard/manifest.json', import.meta.url)));
  const calls = [];
  await unbindLibTVCanvas({ executePluginTool: async (...args) => { calls.push(args); return { success: true }; } });
  assert.deepEqual(calls, [['workflow.libtv', 'libtv_project_unuse', {}]]);
  assert.ok(manifest.enabledPlugins.includes(calls[0][0]));
  for (const [result, error] of [
    [{ success: false, message: 'Unknown tool: libtv_project_unuse' }, /1\.7\.3/],
    [{ error: 'Plugin "workflow.libtv" is not enabled in this mini-app' }, /启用 LibTV/],
    [{ success: false, message: '工作目录只读' }, /工作目录只读/],
  ]) await assert.rejects(unbindLibTVCanvas({ executePluginTool: async () => result }), error);
});

test('分镜清单授权语音工作流，LibTV Seed Audio 1.5 保留模型与音色 ID', async () => {
  const manifest = JSON.parse(readFileSync(new URL('../video_storyboard/manifest.json', import.meta.url)));
  const q = harness();
  const input = audioInput({ prompt: '试音', model: 'seed-audio-1.5', voiceId: 'voice-test' });
  assert.throws(() => audioInput({ ...input, plugin: 'minimax' }), /不匹配/);
  service.enqueueAudio({ id: 'seed15', boardId: 'board', name: '旁白', input }, q.ctx);
  assert.ok(manifest.enabledPlugins.includes('@flow-spaces/builtin'));
  assert.ok(manifest.enabledWorkflows.includes(q.calls[0].workflow));
  assert.deepEqual(q.calls[0].input, { plugin: 'libtv', model: 'seed-audio-1.5', audioPurpose: 'speech', prompt: '试音', voiceId: 'voice-test' });
  await q.finish('seed15', endStep(['https://example.org/seed15.mp3']));
  assert.equal(q.read().jobs[0].status, 'completed');
});

test('Seed Audio 单次与重试只拼接一次音频提示词，重开项目后保留两段原文', async () => {
  const q = harness();
  const input = audioInput({ prompt: ' 你好。 ', voicePrompt: ' 中低男声，语速慢。 ' });
  service.enqueueAudio({ id: 'voice', boardId: 'board', name: '旁白', input }, q.ctx);
  assert.deepEqual(q.calls[0].input, { model: 'seed-audio-1.0', plugin: 'libtv', audioPurpose: 'speech', voiceId: '', prompt: '中低男声，语速慢，说：“你好。”' });
  await q.finish('voice', endStep([]));
  q.control('retry', 'voice');
  assert.deepEqual(q.calls[1].input, q.calls[0].input);
  await q.finish('voice', endStep(['https://example.org/voice.wav']));
  const { assets: [asset] } = normalize({ assets: [q.read().jobs[0].audio], clips: [] });
  assert.equal(asset.audioPrompt, '你好。');
  assert.equal(asset.voicePrompt, '中低男声，语速慢。');
  assert.equal(audioInput({ ...input, voicePrompt: '  ' }).voicePrompt, undefined);
  for (const plugin of ['libtv', 'minimax', 'fish-audio', 'qianyin']) {
    const form = audioInput({ plugin, model: plugin === 'libtv' ? 'speech-2.8-hd' : undefined,
      prompt: '你好。', voicePrompt: '中低男声' });
    assert.equal(form.prompt, '你好。');
    assert.equal(form.voicePrompt, undefined);
  }
});

test('语音服务回包兼容多种地址，拒绝空文本、错误分支和无效地址', async () => {
  assert.throws(() => audioInput({ prompt: ' ' }), /语音文本/);
  assert.throws(() => audioInput({ prompt: 'hi', plugin: 'minimax', model: 's1' }), /不匹配/);
  const q = harness();
  const url = '/static/uploads/a.mp3';
  for (const [id, step] of [
    ['fish-audio', endStep({ httpPath: url })], ['qianyin', endStep({ fileUrl: url })],
    ['minimax', endStep({ audioUrl: url })], ['libtv', endStep(JSON.stringify([url]))],
    ['error', { nodeType: 'end', output: { error: '错误的提供商' } }], ['invalid', endStep('data:text/html,hi')],
  ]) {
    const fail = ['error', 'invalid'].includes(id);
    service.enqueueAudio({ id, name: id, boardId: 'board', input: audioInput({ prompt: 'hi', plugin: fail ? 'libtv' : id }) }, q.ctx);
    await q.finish(id, step);
    const job = q.read().jobs.at(-1);
    if (fail) assert.equal(job.status, 'failed');
    else assert.equal(job.audio.url, url);
  }
});

test('初稿 Mixed 按实际素材重排，未生成和已移除的设定不占编号，旧提示词仅补首次提及', () => {
  const raw = JSON.parse(readFileSync(new URL('../video_storyboard/skills/video-to-storyboard/example.json', import.meta.url)));
  const clip = normalize(raw).clips[0];
  const assets = raw.assetPrompts.map(p => ({ id: 'm' + p.id, promptId: p.id, name: p.name,
    type: p.type === 'voice' ? 'audio' : 'image' }));
  const render = (assetIds, prompt = clip.videoPrompt.prompt) =>
    generation({ ...clip, videoPrompt: { ...clip.videoPrompt, assetIds, prompt } }, assets).input.prompt;
  const plain = render([]);
  assert.doesNotMatch(plain, /Mixed/);
  const sorted = render(['mS1', 'mD1', 'mL1', 'mC1']);
  assert.ok(sorted.startsWith('阿岚{{Mixed 3}}{{Mixed 4}}（音色参考'));
  assert.ok(sorted.includes('铜灯座{{Mixed 1}}') && sorted.includes('灯塔机房{{Mixed 2}}'));
  assert.equal(sorted.match(/Mixed/g).length, 4);
  assert.equal(render(['mS1', 'mD1', 'mL1', 'mC1'], plain), sorted);
  assert.equal(render(['mD1', 'mC1'], '小禾说：{阿岚！} 阿岚举起铜灯座，阿岚放下铜灯座。'),
    '小禾说：{阿岚！} 阿岚{{Mixed 2}}举起铜灯座{{Mixed 1}}，阿岚放下铜灯座。');
  assert.equal(render(['mC1'], '阿岚指向 @[mC1]'), '阿岚指向 {{Mixed 1}}');
  assets.find(a => a.id === 'mD1').name = '铜灯座(旧)';
  assets.find(a => a.id === 'mL1').name = '铜灯座';
  assert.equal(render(['mL1', 'mD1'], '铜灯座(旧)旁是铜灯座。'),
    '铜灯座(旧){{Mixed 2}}旁是铜灯座{{Mixed 1}}。');
});

test('skill 初稿的四类设定均须跨片段引用，单段对白无需设定', t => {
  const skill = new URL('../video_storyboard/skills/video-to-storyboard/', import.meta.url);
  const raw = JSON.parse(readFileSync(new URL('example.json', skill)));
  const dir = mkdtempSync(join(tmpdir(), 'storyboard-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'draft.json');
  function check(draft) {
    writeFileSync(file, JSON.stringify(draft));
    return spawnSync(process.execPath, [fileURLToPath(new URL('check.mjs', skill)), file], { encoding: 'utf8' });
  }
  const example = check(raw);
  assert.equal(example.status, 0, example.stderr);
  const noFrame = structuredClone(raw);
  delete noFrame.clips[0].shotImages;
  assert.match(check(noFrame).stderr, /画面分镜提示词/);
  const videoFrame = structuredClone(raw);
  videoFrame.clips[0].shotImages[0].form.prompt = videoFrame.clips[0].videoPrompt.prompt;
  assert.match(check(videoFrame).stderr, /单帧构图/);
  for (const line of ['', '对象：{{ Mixed4 }}', '对象：{{ Mixed99 }}', '对象：{{ Mixed2 }} {{ Mixed2 }}']) {
    const draft = structuredClone(raw);
    draft.clips[0].videoPrompt.prompt = draft.clips[0].videoPrompt.prompt.replace(/^对象：.*$/m, line);
    assert.match(check(draft).stderr, /对象/);
  }
  const missingSubtitle = structuredClone(raw);
  missingSubtitle.clips[1].subtitle = '';
  assert.match(check(missingSubtitle).stderr, /字幕须与本段台词逐句一致/);
  const clip = structuredClone(raw.clips[0]);
  clip.videoPrompt.prompt = clip.videoPrompt.prompt.replace(/^对象：.*$/m, '对象：无').replace(/\{\{ Mixed\d+ \}\}/g, '');
  const single = check({ ...raw, assetPrompts: [], clips: [{ ...clip, promptIds: [] }] });
  assert.equal(single.status, 0, single.stderr);
  for (const replacement of ['', '{{ Mixed1 }}', '{{ Mixed2 }}{{ Mixed2 }}']) {
    const draft = structuredClone(raw);
    draft.clips[0].videoPrompt.prompt = draft.clips[0].videoPrompt.prompt.replace('{{ Mixed2 }}', replacement);
    assert.match(check(draft).stderr, /首次提及素材/);
  }
  const late = structuredClone(raw);
  late.clips[0].videoPrompt.prompt = late.clips[0].videoPrompt.prompt
    .replace('{{ Mixed2 }}', '').replace('阿岚举起', '阿岚{{ Mixed2 }}举起');
  assert.match(check(late).stderr, /首次提及素材/);
  for (const id of ['C1', 'S1', 'L1', 'D1']) {
    const draft = structuredClone(raw);
    draft.clips[0].promptIds.push(id);
    draft.clips[1].promptIds = draft.clips[1].promptIds.filter(key => key !== id);
    const result = check(draft);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, new RegExp('至少.*2.*片段.*' + id));
  }
});

test('skill 示例可导入、重开和再导入，保留人物、试音和视频提示词中的台词，设定图首次生成关联对应片段', async t => {
  const raw = JSON.parse(readFileSync(new URL('../video_storyboard/skills/video-to-storyboard/example.json', import.meta.url)));
  const store = await storageFixture(t);
  await store.start();
  const project = await store.create(raw);
  assert.deepEqual(await store.open(project.boardId), project);
  assert.deepEqual(project.assetPrompts, raw.assetPrompts);
  assert.ok(raw.clips.every(c => !('lines' in c)));
  assert.ok(project.clips.every(c => !('lines' in c)));
  assert.match(generation(project.clips[1], []).input.prompt, /看见了。/);
  assert.equal(project.assetPrompts.find(p => p.id === 'S1').prompt, '这到底是怎么一回事？');
  assert.deepEqual(project.clips.map(c => generation(c, []).input.duration), ['3', '5']);
  assert.equal(end(project.clips.at(-1)), 8);
  assert.throws(() => normalize({ ...raw, assetPrompts: [] }), /引用无效/);
  const q = harness();
  const job = { boardId: project.boardId, promptId: 'C1', name: '阿岚', mode: 'text_to_image', input: { prompt: '设定图' } };
  for (const id of ['i1', 'i2']) {
    service.enqueueImage({ ...job, id }, q.ctx);
    await q.finish(id, endStep(['https://example.org/' + id + '.jpg']));
  }
  const saved = mergeGenerated(project, q.read().jobs);
  assert.deepEqual(saved.clips[0].videoPrompt.assetIds, ['image-i1-0']);
  assert.deepEqual(saved.clips[1].videoPrompt.assetIds, ['image-i1-0']);
  assert.match(generation(saved.clips[0], saved.assets).input.prompt, /^阿岚\{\{Mixed 1\}\}穿/);
  const copy = await store.create(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual({ ...copy, boardId: saved.boardId }, saved);
});

test('素材库按设定筛选人物、场景和道具，改名、多图和 JSON 往返均保留分类', async () => {
  const raw = JSON.parse(readFileSync(new URL('../video_storyboard/skills/video-to-storyboard/example.json', import.meta.url)));
  const board = { ...normalize(raw), boardId: 'sample' };
  const q = harness();
  for (const [type, id] of [['prop', 'D1'], ['character', 'C1'], ['scene', 'L1']]) {
    const { media, pending } = libraryByType(board, type);
    assert.deepEqual(media, []);
    assert.deepEqual(pending.map(p => p.id), [id]);
    service.enqueueImage({ id, boardId: board.boardId, promptId: id, promptName: pending[0].name,
      name: '自定义标题', mode: 'text_to_image', input: { prompt: pending[0].prompt } }, q.ctx);
    await q.finish(id, endStep(['https://example.org/' + id + '.jpg', 'https://example.org/' + id + '-2.jpg']));
  }
  const saved = mergeGenerated(board, q.read().jobs);
  const copy = normalize(JSON.parse(JSON.stringify({ ...saved, assets: [...saved.assets,
    { id: 'upload', name: '铜灯座', url: 'sample:1' },
    { id: 'voice', name: '阿岚', promptId: 'S1', type: 'audio', url: 'https://example.org/a.mp3' }] })));
  for (const type of ['character', 'scene', 'prop']) {
    const { media, pending } = libraryByType(copy, type);
    assert.deepEqual(pending, []);
    const id = copy.assetPrompts.find(p => p.type === type).id;
    assert.deepEqual(media.map(a => a.id), ['image-' + id + '-0', 'image-' + id + '-1']);
  }
  assert.deepEqual(copy.clips[0].videoPrompt.assetIds, ['image-L1-0', 'image-C1-0', 'image-D1-0']);
  assert.deepEqual(copy.clips[1].videoPrompt.assetIds, ['image-L1-0', 'image-C1-0', 'image-D1-0']);
  assert.match(generation(copy.clips[0], copy.assets).input.prompt, /铜灯座\{\{Mixed 3\}\}/);
  assert.equal(libraryByType(copy, 'image').media.length, 7);
  assert.equal(libraryByType(copy, 'audio').media.length, 1);
  assert.equal(libraryByType(copy, '').media.length, 8);
  assert.deepEqual(libraryByType({ assets: copy.assets }, 'prop'), { media: [], pending: [], usedBy: new Map() });
});

test('素材占位保留最近的生成失败，视频失败不影响参考图，重试后清除旧失败', async () => {
  const { presetFailures, presetKey, presetJob } = await import('../video_storyboard/src/batch.js');
  const failures = [
    { kind: 'image', promptId: 'a', status: 'failed' },
    { kind: 'audio', promptId: 'b', status: 'failed' },
    { kind: 'image', clip: 'a', status: 'failed' },
    { kind: 'video', clip: 'a', status: 'failed' },
    { kind: 'video', clip: 'c', status: 'failed' },
  ];
  const failed = presetFailures(failures);
  assert.equal(failed.size, 3);
  assert.equal(failed.get(presetKey({ id: 'a' })), failures[0]);
  assert.equal(failed.get(presetKey({ id: 'b' })), failures[1]);
  assert.equal(failed.get(presetKey({ clip: { id: 'a' } })), failures[2]);
  const retry = { ...failures[0], status: 'queued' };
  assert.equal(presetJob({ id: 'a' }, [retry]), retry);
  for (const status of ['queued', 'running', 'completed', 'cancelled']) {
    assert.equal(presetFailures([...failures, { ...retry, status }]).has('preset-a'), false);
  }
});

test('素材库默认展示共享设定、音色和独立片段占位，可组合筛选状态、类型与引用', () => {
  const board = normalize({
    assetPrompts: [
      { id: 'c', type: 'character', name: '阿明', prompt: '人像' },
      { id: 's', type: 'voice', name: '阿明', prompt: '你好' },
      { id: 'd', type: 'prop', name: '手表', prompt: '旧表' },
    ],
    assets: [{ id: 'upload', url: 'sample:1' }, { id: 'result', url: 'sample:2', generated: true }],
    clips: [
      { duration: 3, promptIds: ['c', 's'], imagePrompt: '人物' },
      { duration: 3, promptIds: ['c'] },
      { duration: 3, id: 'still', imagePrompt: '街道空镜' },
      { duration: 3, imagePrompt: '已有图片', assetIds: ['result'] },
      { duration: 3, imagePrompt: '首尾帧', videoPrompt: { mode: 'frames2video' } },
    ],
  });
  const ids = (type, filters) => libraryByType(board, type, filters).pending.map(p => p.id || p.clip.id);
  assert.deepEqual(ids(''), ['c', 's', 'd', 'still']);
  assert.deepEqual(ids('image', { status: 'pending', usage: 'used' }), ['c', 'still']);
  assert.deepEqual(ids('audio', { usage: 'used' }), ['s']);
  assert.deepEqual(ids('', { usage: 'unused' }), ['d']);
  assert.deepEqual(ids('video'), []);
  assert.deepEqual(ids('', { status: 'ready' }), []);
  assert.deepEqual(ids('', { history: true }), []);
  assert.deepEqual(libraryByType(board, '', { status: 'pending' }).media, []);
  assert.deepEqual(libraryByType(board, '', { status: 'ready' }).media, board.assets);
  assert.deepEqual(libraryByType(board, '', { history: true }).media.map(a => a.id), ['result']);
  const saved = mergeGenerated(board, [
    { status: 'completed', audio: { type: 'audio', id: 'voice', promptId: 's' } },
    { status: 'completed', images: [{ type: 'image', id: 'face', promptId: 'c' }] },
    { status: 'completed', clip: 'still', images: [{ type: 'image', id: 'shot' }] },
  ]);
  const { media, pending, usedBy } = libraryByType(saved, '', { usage: 'used' });
  assert.deepEqual(pending, []);
  assert.deepEqual(usedBy.get('face'), [0, 1]);
  assert.deepEqual(media.map(a => a.id).sort(), ['face', 'result', 'shot', 'voice']);
  assert.deepEqual(libraryByType(saved, '', { status: 'pending' }).pending.map(p => p.id), ['d']);
});

test('素材批量生成一次入队，四类设定及独立参考图乱序完成，重开项目按片段回填', async t => {
  const { presetBatch, presetJob } = await import('../video_storyboard/src/batch.js');
  const store = await storageFixture(t);
  await store.start();
  const board = await store.create(voiceOnlySecondClip()); // 第二段另测无设定图时的独立参考图占位。
  const presets = libraryByType(board, '').pending;
  const items = presetBatch(presets, { model: 'imgapi+gpt-image-2.6', voiceModel: 'seed-audio-1.5', voiceIds: new Map([['S1', 'vendor']]) });
  const batch = { batchId: 'library', boardId: board.boardId, items };
  const q = harness();
  service.enqueueBatch(batch, q.ctx);
  service.enqueueBatch(batch, q.ctx);
  assert.equal(q.calls.length, 5);
  assert.deepEqual(q.calls.map(c => c.input.aspect), ['9:16','4:3','4:3',undefined,'4:3']);
  assert.deepEqual(q.calls[3].input, { plugin: 'libtv', model: 'seed-audio-1.5', audioPurpose: 'voiceSample',
    prompt: '三十多岁男声，真实素人录音，禁止动漫风格，禁止配音演员，单人干声，无配乐、无音效，只说：“这到底是怎么一回事？”', voiceId: 'vendor' });
  assert.equal(voiceDescription('成年中低男声，语速缓慢，句末收轻。第一镜开口与口型吻合，第二镜画外声与前句音色一致。'), '成年中低男声，语速缓慢，句末收轻。');
  const [cleared] = presetBatch([presets[3]], { voiceIds: new Map(), voicePrompts: new Map([['S1', '']]) });
  assert.equal(cleared.audio.voicePrompt, undefined);
  assert.equal(cleared.audio.model, 'seed-audio-1.5');
  assert.equal(q.calls[3].workflow, '820bf3b7-9d50-4f6d-966d-8e442960a233');
  assert.ok(presets.every(p => presetJob(p, q.read().jobs)));
  assert.throws(() => service.enqueueBatch({ ...batch, batchId: 'duplicate' }, q.ctx), /已在队列/);
  let saved = board;
  for (const i of [3, 4, 2, 0, 1]) {
    await q.finish(q.calls[i].id, endStep(['https://example.org/' + i + (i === 3 ? '.mp3' : '.jpg')]));
    saved = mergeGenerated(saved, q.read().jobs);
  }
  await store.save(saved);
  const loaded = await store.open(board.boardId);
  assert.deepEqual(libraryByType(loaded, '').pending, []);
  assert.equal(loaded.assets.length, 5);
  assert.deepEqual(loaded.clips[0].videoPrompt.assetIds.map(id => loaded.assets.find(a => a.id === id).promptId), ['L1','C1','D1','S1']);
  assert.deepEqual(loaded.clips[1].videoPrompt.assetIds.map(id => loaded.assets.find(a => a.id === id).url).sort(),
    ['https://example.org/3.mp3', 'https://example.org/4.jpg']);
  assert.equal(mergeGenerated(loaded, q.read().jobs), loaded);
});

test('素材整批校验失败不部分提交，同名音色按独立设定串行生成', async () => {
  const { presetBatch } = await import('../video_storyboard/src/batch.js');
  const q = harness();
  const items = presetBatch(['S1','S2'].map(id => ({ id, type: 'voice', name: '旁白', prompt: '试音' })), { voiceIds: new Map() });
  const submit = items => service.enqueueBatch({ boardId: 'board', batchId: 'voices', items }, q.ctx);
  assert.throws(() => submit([items[0], items[0]]), /已在队列/);
  assert.throws(() => submit([items[0], { ...items[1], audio: {} }]), /语音服务/);
  assert.equal(q.read(), undefined);
  assert.equal(q.calls.length, 0);
  submit(items);
  assert.equal(q.calls.length, 1);
  await q.finish(q.calls[0].id, endStep(['https://example.org/a.mp3']));
  assert.equal(q.calls.length, 2);
  await q.finish(q.calls[1].id, endStep(['https://example.org/b.mp3']));
  assert.deepEqual(q.read().jobs.map(j => j.audio.promptId), ['S1','S2']);
});

test('跨段复用同一人物图，场景图晚到仍排在人物前，移除引用不残留说明', () => {
  const project = { ...normalize({
    assetPrompts: [{ id: 'C1', name: '甲', type: 'character', prompt: '人物' }, { id: 'L1', name: '门厅', type: 'scene', prompt: '空镜' }],
    clips: [{ duration: 30, prompt: '出门', promptIds: ['L1', 'C1'] }, { duration: 2, prompt: '归来', promptIds: ['L1', 'C1'] },
      { duration: 4, videoPrompt: { mode: 'frames2video', prompt: '远景' }, promptIds: ['C1'] }],
  }), boardId: 'b' };
  const jobs = project.assetPrompts.map(({ id, name }) => ({
    status: 'completed', boardId: 'b', promptId: id, images: [{ promptId: id, id: 'img' + id, name, type: 'image' }],
  }));
  const saved = mergeGenerated(project, jobs);
  for (const clip of saved.clips.slice(0, 2)) {
    assert.deepEqual(clip.videoPrompt.assetIds, ['imgL1', 'imgC1']);
    assert.ok(generation(clip, saved.assets).input.prompt.startsWith('{{Mixed 1}} 是门厅。\n{{Mixed 2}} 是甲。\n'));
  }
  assert.deepEqual(saved.clips[2].videoPrompt.assetIds, []);
  const removed = removeAssets(saved, ['imgL1', 'imgC1']);
  assert.equal(generation(removed.clips[0], removed.assets).input.prompt, '出门');
});
test('页面退出后队列仍串行推进，重开恢复历史，重复提交不再次调用', async () => {
  const { ctx, calls, enqueue, finish, read } = serialHarness();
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
  const { ctx, calls, enqueue, finish, restart, read } = serialHarness();
  for (const id of ['a','b','c']) enqueue(id);
  await finish('a', { output: { error: '错误的提供商' } });
  assert.equal(read().jobs[0].error, '错误的提供商');
  assert.ok(read().jobs[0].failedAt > 0);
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
  const { ctx, calls, finish, read } = serialHarness();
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

function batchItem(clip) {
  return {
    clip, sourceId: 'coast0', name: clip,
    image: { mode: 'text_to_image', input: { prompt: '参考图 ' + clip } },
    video: { refs: ['coast0', 'v'], input: {
      prompt: '{{Mixed 1}} 跟随 {{Mixed 2}}', images: ['old.png'], videos: [url], duration: '5',
    } },
  };
}

test('默认模型保存在应用设置中，只为新建和未指定视频模型的片段填入默认值', () => {
  const { ctx, read } = harness();
  service.saveGenerationSettings(service.generationSettings(null, ctx).choices, ctx);
  const defaultModels = { video: 'kling-v4-5', image: 'imgapi+seedream-5.5' };
  service.saveSettings({ concurrency: null, defaultModels }, ctx);
  assert.equal(read().concurrency, null);
  assert.deepEqual(service.videoQueue(null, ctx).defaultModels, defaultModels);
  service.setQueueConcurrency({ concurrency: { image: 2, video: 1 } }, ctx);
  assert.deepEqual(read().defaultModels, defaultModels);
  const project = normalize({ clips: [
    { duration: 1, videoPrompt: { model: 'star-video2.5' } },
    { duration: 2, prompt: '拉远' }, { duration: 3, 视频提示词: { prompt: '推镜' } },
  ] }, defaultModels.video);
  const next = insert(project, 1, defaultModels.video);
  assert.deepEqual(next.map(c => c.videoPrompt.model), ['star-video2.5', 'kling-v4-5', 'kling-v4-5', 'kling-v4-5']);
  assert.equal(generation(next[2], []).input.model, defaultModels.video);
  assert.deepEqual(normalize(project), project);
});

test('新队列及未设置并发的旧队列默认图片并发 5 个、视频并发 3 个，分别补位', async () => {
  const { ctx, calls, enqueue, finish, read } = harness();
  assert.deepEqual(service.videoQueue(null, ctx).concurrency, { image: 5, video: 3 });
  ctx.writeConfig('generation-queue.json', { revision: 7, jobs: [] });
  for (let i = 0; i < 6; i++) {
    enqueue('v' + i);
    service.enqueueImage({ id: 'i' + i, boardId: 'board', mode: 'text_to_image', input: { prompt: '图' } }, ctx);
  }
  assert.deepEqual(read().concurrency, { image: 5, video: 3 });
  assert.equal(calls.length, 8);
  assert.deepEqual(read().jobs.filter(j => j.status === 'queued').map(j => j.id), ['v3', 'v4', 'v5', 'i5']);
  await finish('i0', endStep(['https://example.org/i0.png']));
  assert.equal(calls.at(-1).id, 'i5');
  await finish('v0', endStep(url));
  assert.equal(calls.at(-1).id, 'v3');
  assert.equal(calls.length, 10);
});

test('设置独立的图片和视频并发数，跨项目共用，同段视频等待自己的参考图', async () => {
  const { ctx, calls, finish, read } = harness();
  const concurrency = { image: 2, video: 1 };
  service.setQueueConcurrency({ concurrency }, ctx);
  service.enqueueBatch({ boardId: 'board', batchId: 'b', items: ['a','b','c'].map(batchItem) }, ctx);
  service.enqueueImage({ boardId: 'other', id: 'img', mode: 'image_to_image', input: { prompt: '图' } }, ctx);
  assert.deepEqual(calls.map(c => c.id), ['b-0-image','b-1-image']);
  await finish('b-1-image', endStep(['https://example.org/1.png']));
  assert.deepEqual(calls.slice(2).map(c => c.id), ['b-1-video','b-2-image']);
  assert.equal(calls[2].input.images.at(-1), 'https://example.org/1.png');
  await Promise.all(['b-0-image', 'b-2-image'].map(id => finish(id, endStep(['https://example.org/' + id + '.png']))));
  assert.deepEqual(read().jobs.map(j => j.status), ['completed','queued','completed','running','completed','queued','running']);
  assert.deepEqual(service.videoQueue(null, ctx).concurrency, concurrency);
  await finish('b-1-video', endStep(url));
  assert.equal(calls.at(-1).id, 'b-0-video');
  assert.equal(calls.at(-1).input.images.at(-1), 'https://example.org/b-0-image.png');
});

test('调整并发立即补位，降额和恢复串行不会中断执行或重复派发', async () => {
  const { ctx, calls, controls, enqueue, finish, read, control } = serialHarness();
  const set = video => service.setQueueConcurrency({ concurrency: { image: 1, video } }, ctx);
  for (const id of ['a','b','c','d','e']) enqueue(id);
  for (const invalid of [0, -1, 1.5, '2', undefined]) assert.throws(() => set(invalid), /正整数/);
  assert.equal(calls.length, 1);
  set(3);
  set(3);
  assert.deepEqual(calls.map(c => c.id), ['a','b','c']);
  set(2);
  assert.deepEqual(controls, []);
  await finish('b', endStep(url));
  assert.equal(calls.length, 3);
  control('pause', 'a');
  assert.equal(calls.length, 3);
  calls[0].paused();
  assert.equal(calls.at(-1).id, 'd');
  control('resume', 'a');
  assert.deepEqual(controls, [['a','pause']]);
  await finish('c', endStep(url));
  assert.deepEqual(controls.at(-1), ['a','resume']);
  service.setQueueConcurrency({ concurrency: null }, ctx);
  await finish('a', endStep(url));
  assert.equal(calls.length, 4);
  await finish('d', endStep(url));
  assert.equal(calls.at(-1).id, 'e');
  assert.equal(read().concurrency, null);
});

test('批量任务按时间线顺序执行，参考图回填本段并调整视频引用序号，重试不重复入队', async () => {
  const { ctx, calls, finish, read } = serialHarness();
  const first = batchItem('shot0'), second = batchItem('shot1');
  first.video.videoPrompt = { prompt: '@[coast0] 跟随 @[v]' };
  second.video.refs = [];
  second.video.input = { prompt: '推镜', images: [], videos: [], duration: '5', mode: 'text2video' };
  const batch = { boardId: 'board', batchId: 'batch', items: [first, second] };
  service.enqueueBatch(batch, ctx);
  service.enqueueBatch(batch, ctx);
  assert.equal(read().jobs.length, 4);
  assert.equal(calls.length, 1);
  const image = 'https://example.org/shot0.png';
  await finish(calls[0].id, endStep([image]));
  assert.deepEqual(calls[1].input.images, ['old.png', image]);
  assert.equal(calls[1].input.prompt, '{{Mixed 1}} 跟随 {{Mixed 3}}');
  assert.deepEqual(calls[1].input.videos, [url]);
  await finish(calls[1].id, endStep(url));
  const other = 'https://example.org/shot1.png';
  await finish(calls[2].id, endStep([other]));
  assert.equal(calls[3].input.mode, 'mixed2video');
  assert.deepEqual(calls[3].input.images, [other]);
  await finish(calls[3].id, endStep(url));
  const { jobs } = read();
  assert.equal(jobs[1].video.videoPrompt.prompt, first.video.videoPrompt.prompt);
  assert.deepEqual(jobs[1].video.videoPrompt.assetIds, ['coast0', 'v', jobs[0].images[0].id]);
  const project = mergeGenerated({ ...normalize(sample), boardId: 'board' }, jobs);
  assert.deepEqual(project.clips[0].videoPrompt.assetIds, ['coast0',jobs[0].images[0].id]);
  assert.deepEqual(project.clips[1].videoPrompt.assetIds, ['coast1',jobs[2].images[0].id]);
  assert.equal(project.clips[0].sourceId, jobs[1].video.id);
  assert.equal(project.clips[1].sourceId, 'coast1');
  assert.equal(mergeGenerated(project, jobs), project);
});

test('批次校验失败不提交半批，出图失败只跳过同段视频', async () => {
  const { ctx, calls, finish, read } = harness();
  const batch = { boardId: 'board', batchId: 'batch', items: [batchItem('a'), batchItem('a')] };
  assert.throws(() => service.enqueueBatch(batch, ctx), /已在队列中/);
  assert.equal(calls.length, 0);
  assert.equal(read(), undefined);
  batch.items[1] = batchItem('b');
  service.enqueueBatch(batch, ctx);
  await finish(calls[0].id, { error: '出图失败' });
  assert.deepEqual(read().jobs.map(j => j.status), ['failed','skipped','running','queued']);
  assert.equal(calls[1].input.prompt, '参考图 b');
  await finish(calls[1].id, endStep(['https://example.org/b.png']));
  await finish(calls[2].id, endStep(url));
  assert.equal(calls.length, 3);
  assert.equal(read().jobs[3].status, 'completed');
});

test('批量视频默认选择空画面和图片，跳过已有视频及队列任务', async () => {
  const { batchOptions } = await import('../video_storyboard/src/batch.js');
  const project = normalize({
    assets: [{ id: 'v', url: 'https://example.org/out.mp4' }, { id: 'img', url: 'sample:1' }],
    clips: [{ id: 'done', duration: 5, sourceId: 'v' }, { id: 'empty', duration: 5 },
      { id: 'still', duration: 5, sourceId: 'img', assetIds: ['v'] }, { id: 'busy', duration: 5 }],
  });
  const { available, missing } = batchOptions(project, [{ clip: 'busy', status: 'queued' }]);
  assert.deepEqual(available, ['done', 'empty', 'still']);
  assert.deepEqual(missing, ['empty', 'still']);
  project.clips.forEach(c => { c.sourceId = 'v'; });
  assert.deepEqual(batchOptions(project, []).missing, []);
});

test('批量生成仅处理选中的分镜，文生图使用独立提示词，视频保留表单参数', async () => {
  const { batchPlan, imageDescription, prepareBatch } = await import('../video_storyboard/src/batch.js');
  const project = normalize({ clips: [
    { duration: 5, imagePrompt: '远山', prompt: '日落' }, { duration: 5 },
    { duration: 4, resolution: '720x1280', videoPrompt: { prompt: '走近', quality: '720' } },
  ] });
  const [a, b, c] = project.clips;
  const params = { action: 'both', mode: 'text_to_image', model: 'imgapi+gpt-image-2.6', resolution: '1k',
    prompts: { [a.id]: imageDescription(a, []), [c.id]: '林间' } };
  const rows = batchPlan(project, [c.id, a.id], params);
  const items = await prepareBatch(rows, [], () => {});
  assert.deepEqual(items.map(i => i.clip), [a.id, c.id]);
  assert.deepEqual(items.map(i => i.image.input.prompt), ['远山','林间']);
  assert.equal(items[1].image.input.aspect, '9:16');
  assert.equal(items[1].video.input.prompt, '走近');
  assert.deepEqual(items[1].video.videoPrompt, c.videoPrompt);
  assert.equal(items[1].video.input.quality, '720');
  assert.throws(() => batchPlan(project, [b.id], { action: 'video' }), /片段 02 缺少视频提示词/);
  assert.throws(() => batchPlan(project, [a.id], { ...params, mode:'image_to_image' }), /1 至 4/);
});

test('批量暂停整条生成链，重开恢复，继续挂起的执行不重复发起，其他任务照常推进', async () => {
  const { ctx, calls, controls, control, enqueue, finish, read } = serialHarness();
  service.enqueueBatch({ boardId: 'board', batchId: 'b', items: ['a', 'b'].map(batchItem) }, ctx);
  enqueue('c');
  service.controlQueue({ boardId: 'other', action: 'cancel', ids: ['c'] }, ctx);
  control('pause', 'b-0-image', 'b-1-video');
  assert.deepEqual(read().jobs.map(j => j.status), ['pausing', 'paused', 'paused', 'paused', 'queued']);
  assert.throws(() => enqueue('d', 'b'), /已在生成队列/);
  calls[0].paused();
  assert.deepEqual(service.videoQueue(null, ctx).jobs.map(j => j.status),
    ['paused', 'paused', 'paused', 'paused', 'running']);
  control('resume', 'b-0-video', 'b-1-image');
  assert.deepEqual(controls, [['b-0-image', 'pause']]);
  await finish('c', endStep(url));
  assert.deepEqual(controls[1], ['b-0-image', 'resume']);
  assert.equal(calls.length, 2);
  await finish('b-0-image', endStep(['https://example.org/a.png']));
  assert.equal(calls[2].id, 'b-0-video');
  control('cancel', 'b-0-image', 'b-1-image');
  assert.deepEqual(controls[2], ['b-0-video', 'cancel']);
  await finish('b-0-video', endStep(url));
  assert.deepEqual(read().jobs.map(j => j.status), ['completed', 'cancelled', 'cancelled', 'cancelled', 'completed']);
  assert.ok(read().jobs.every(j => !j.input));
  assert.equal(calls.length, 3);
});

test('暂停生效前参考图已返回时只保留图，继续后直接运行视频', async () => {
  const { ctx, calls, control, finish, read } = harness();
  service.enqueueBatch({ boardId: 'board', batchId: 'b', items: [batchItem('a')] }, ctx);
  control('pause', 'b-0-image');
  await finish('b-0-image', endStep(['https://example.org/a.png']));
  assert.deepEqual(read().jobs.map(j => j.status), ['completed', 'paused']);
  control('resume', 'b-0-image');
  assert.deepEqual(calls.map(c => c.id), ['b-0-image', 'b-0-video']);
  await finish('b-0-video', endStep(url));
});

test('重试出图恢复后续视频，连续重试失败视频只复用一次成功的参考图和原始编号', async () => {
  const { ctx, calls, control, finish, read } = harness();
  service.enqueueBatch({ boardId: 'board', batchId: 'b', items: [batchItem('shot0')] }, ctx);
  await finish('b-0-image', { error: '失败' });
  control('retry', 'b-0-image');
  control('retry', 'b-0-image');
  assert.equal(calls.length, 2);
  const png = 'https://example.org/a.png';
  await finish('b-0-image', endStep([png]));
  for (let i = 0; i < 2; i++) {
    await finish('b-0-video', { error: '视频失败' });
    control('retry', 'b-0-video');
    control('retry', 'b-0-video');
    assert.equal(calls.length, 4 + i);
    assert.deepEqual(calls.at(-1).input.images, ['old.png', png]);
    assert.equal(calls.at(-1).input.prompt, '{{Mixed 1}} 跟随 {{Mixed 3}}');
    assert.equal(read().jobs[1].refs.length, 3);
  }
  await finish('b-0-video', endStep(url));
  assert.equal(calls.filter(c => c.id.endsWith('image')).length, 2);
  const project = mergeGenerated({ ...normalize(sample), boardId: 'board' }, read().jobs);
  assert.equal(project.clips[0].videoPrompt.assetIds.length, 2);
  assert.equal(project.clips[0].sourceId, 'video-b-0-video');
});

test('服务重启后不自动重发挂起的工作流，取消和重试互不影响', async () => {
  const { ctx, calls, control, restart, enqueue, read } = serialHarness();
  enqueue('a');
  enqueue('b');
  control('pause', 'a', 'b');
  calls[0].paused();
  restart();
  assert.deepEqual(service.videoQueue(null, ctx).jobs.map(j => j.status), ['failed', 'paused']);
  control('cancel', 'b');
  control('retry', 'a', 'b');
  assert.deepEqual(read().jobs.map(j => j.status), ['running', 'cancelled']);
  assert.deepEqual(calls.map(c => c.id), ['a', 'a']);
});

function timelineView() {
  let scroll = 0;
  return {
    get scrollLeft() { return scroll; },
    set scrollLeft(x) { scroll = Math.max(0, Math.min(x, this.scrollWidth - this.clientWidth)); },
    clientWidth: 400, scrollWidth: 1000,
    getBoundingClientRect: () => ({ left: 80, right: 480, width: 400 }),
    firstElementChild: { getBoundingClientRect: () => ({ left: 87 - scroll }) },
  };
}

test('时间线播放与跳转双向跟随，视口内不偏移，首尾不会越界', () => {
  const view = timelineView();
  followTime(view, 810);
  const right = view.scrollLeft;
  assert.ok(right > 417 && right < 600);
  followTime(view, 620);
  assert.equal(view.scrollLeft, right);
  followTime(view, 100);
  assert.ok(view.scrollLeft < 107 && view.scrollLeft > 0);
  followTime(view, 0);
  assert.equal(view.scrollLeft, 0);
  followTime(view, 986);
  assert.equal(view.scrollLeft, 600);
});

test('手动滚动暂停跟随，播放推进、重播和缩放不恢复，主动跳转后恢复', async () => {
  const { playbackClock } = await import('../video_storyboard/src/timelineScroll.js');
  const clock = playbackClock(0);
  const view = timelineView();
  clock.subscribe(() => clock.timeline.follow(view, clock.getTime() * 10));
  clock.setTime(60);
  clock.timeline.check(view);
  const left = view.scrollLeft;
  clock.setTime(70);
  assert.ok(view.scrollLeft > left);
  view.scrollLeft = 20;
  clock.timeline.check(view);
  clock.setTime(80);
  assert.equal(view.scrollLeft, 20);
  view.scrollLeft = 300;
  clock.timeline.sync(view);
  clock.setTime(0);
  assert.equal(view.scrollLeft, 300);
  clock.timeline.resume();
  clock.setTime(1);
  assert.equal(view.scrollLeft, 0);
  // 播放帧先于 scroll 事件到达也不能抢回视口。
  view.scrollLeft = 500;
  clock.setTime(2);
  assert.equal(view.scrollLeft, 500);
});

test('时间线边缘停留连续滚动并重算落点，回到中间、松手或达到调时上限后停止', () => {
  const view = timelineView();
  let tick, x;
  const move = value => { x = value; };
  const scroller = edgeScroller({
    requestAnimationFrame(fn) { tick = fn; return 1; },
    cancelAnimationFrame() { tick = null; },
  });
  function frame(now) { const run = tick; tick = null; run(now); }
  scroller.drag(view, 500, move, 45);
  assert.equal(x, 393);
  frame(0);
  frame(16);
  assert.ok(view.scrollLeft > 16);
  assert.equal(x, 393 + view.scrollLeft);
  frame(32);
  frame(48);
  assert.equal(view.scrollLeft, 45);
  assert.equal(tick, null);
  scroller.drag(view, 70, move);
  frame(64);
  assert.ok(view.scrollLeft < 45);
  assert.equal(x, view.scrollLeft - 7);
  scroller.drag(view, 300, move);
  assert.equal(tick, null);
  scroller.drag(view, 479, move);
  scroller.stop();
  assert.equal(tick, null);
  view.scrollWidth = view.clientWidth;
  scroller.drag(view, 479, move);
  assert.equal(tick, null);
});

test('拖动时间线片段保留分界空档、时长和字幕，一次撤销或重做整个排序', async () => {
  const { historyFor, edit } = await import('../video_storyboard/src/history.js');
  const clips = [
    { id: 'a', start: 1, duration: 3.5, subtitle: '甲', sourceId: 'img' },
    { id: 'b', start: 5, duration: 1.1 },
    { id: 'c', start: 8, duration: 2.4 },
  ];
  const next = reorderClips(clips, 'a', 3);
  assert.deepEqual(next.map(c => [c.id, c.start]), [['b', 1], ['c', 2.6], ['a', 6.9]]);
  assert.deepEqual(next[2], { ...clips[0], start: 6.9 });
  assert.equal(end(next.at(-1)), end(clips.at(-1)));
  assert.deepEqual(reorderClips(next, 'a', 0), clips);
  assert.equal(reorderClips(clips, 'b', 2), clips);
  const state = edit(historyFor({ clips }), { type: 'edit', patch: { clips: next } });
  const undone = edit(state, { type: 'undo' });
  assert.equal(undone.project.clips, clips);
  assert.equal(edit(undone, { type: 'redo' }).project.clips, next);
});

test('置顶和拖拽只改变等待任务，整条生成链重开后仍按调整后的顺序执行', async () => {
  const { ctx, calls, enqueue, finish, control } = serialHarness();
  enqueue('running');
  service.enqueueBatch({ boardId: 'board', batchId: 'b', items: ['a', 'b', 'c', 'd'].map(batchItem) }, ctx);
  const move = (id, targetId, after) => service.reorderQueue({ boardId: 'board', id, targetId, after }, ctx);
  control('pause', 'b-1-image');
  assert.throws(() => move('running'), /排队状态/);
  assert.throws(() => move('b-1-image'), /排队状态/);
  assert.throws(() => move('b-0-image', 'running'), /排队状态/);
  assert.throws(() => service.reorderQueue({ boardId: 'else', id: 'b-2-image' }, ctx), /排队状态/);
  move('b-3-image');
  move('b-0-image', 'b-2-image', true);
  const restored = service.videoQueue(null, ctx).jobs;
  assert.deepEqual(queueRows(restored).map(r => r.id), ['running','b-3-image','b-2-image','b-0-image','b-1-image']);
  await finish('running', endStep(url));
  assert.throws(() => move('b-3-image'), /排队状态/);
  await finish('b-3-image', endStep(['https://example.org/3.png']));
  await finish('b-3-video', endStep(url));
  assert.deepEqual(calls.map(c => c.id), ['running','b-3-image','b-3-video','b-2-image']);
});

test('重新生成只标记排队或运行中的原素材，不标记同源版本、编辑目标或参考素材', () => {
  const image = { kind: 'image', status: 'queued', refs: ['ref'],
    referenceTarget: { assetId: 'image', refId: 'ref', versionRootId: 'root' } };
  const jobs = [image, { ...image, status: 'running' },
    { kind: 'audio', status: 'running', referenceTarget: { assetId: 'voice' } },
    { kind: 'video', status: 'queued', regenerateId: 'video' },
    { kind: 'image', status: 'running', editId: 'edit', refs: ['ref'] }];
  assert.deepEqual(regeneratingAssetIds(jobs), new Set(['image', 'voice', 'video']));
  for (const status of ['preparing', 'paused', 'pausing', 'failed', 'completed', 'cancelled', 'skipped']) {
    assert.equal(regeneratingAssetIds([{ ...image, status }]).size, 0);
  }
});

test('队列徽标只累计生成和排队行，连续出图与视频不重复计数', () => {
  const inactive = ['paused', 'pausing', 'failed', 'completed', 'cancelled', 'skipped'].map(status => ({ id: status, status }));
  const pair = [{ id: 'image', status: 'running' }, { id: 'video', dependsOn: 'image', status: 'queued' }];
  const summary = queueSummary([...inactive, ...pair, { id: 'voice', status: 'queued' }]);
  assert.equal(summary.counts.running, 1);
  assert.equal(summary.counts.queued, 1);
  assert.equal(summary.active, 2);
  assert.equal(summary.counts.paused, 2);
  pair[0].status = 'completed';
  assert.equal(queueSummary(pair).active, 1);
  assert.equal(queueSummary(pair).counts.queued, 1);
  assert.equal(queueSummary(inactive).active, 0);
  assert.equal(queueSummary([]).active, 0);
});

test('实时节点进度可恢复，全部重试只补失败的步骤，执行中的片段不受影响', async () => {
  const { ctx, calls, finish, control, read } = serialHarness();
  service.enqueueBatch({ boardId: 'board', batchId: 'b', items: ['a', 'b', 'c'].map(batchItem) }, ctx);
  const rows = () => queueRows(service.videoQueue(null, ctx).jobs);
  calls[0].progress({ done: 1, total: 2, label: '生图' });
  assert.equal(rows()[0].progress, 25);
  await finish('b-0-image', endStep(['https://example.org/0.png']));
  calls[1].progress({ done: 1, total: 2, label: '生视频' });
  assert.equal(rows()[0].progress, 75);
  await finish('b-0-video', { error: '视频失败' });
  await finish('b-1-image', { error: '图片失败' });
  const failed = rows().filter(r => r.status === 'failed').map(r => r.job.id);
  assert.deepEqual(failed, ['b-0-video', 'b-1-image']);
  control('retry', ...failed);
  control('retry', ...failed);
  assert.deepEqual(rows().map(r => [r.status, r.progress]), [['running', 0], ['queued', 50], ['queued', 0]]);
  control('cancel', 'b-2-image');
  calls[3].progress({ done: 2, total: 2 });
  assert.equal(read().jobs.at(-2).progress, undefined);
  await finish('b-0-video', endStep(url));
  await finish('b-1-image', endStep(['https://example.org/1.png']));
  await finish('b-1-video', endStep(url));
  assert.deepEqual(calls.slice(4).map(c => c.id), ['b-0-video', 'b-1-image', 'b-1-video']);
  assert.deepEqual(calls[4].input.images, ['old.png', 'https://example.org/0.png']);
  assert.deepEqual(rows().map(r => [r.status, r.progress]), [['completed', 100], ['completed', 100], ['cancelled', 0]]);
});

test('时间线拼图按半秒采样并跨片段复用，重开读取项目缓存，长视频只补缺页', async t => {
  const { filmstripStore } = await import('../video_storyboard/src/filmstrip.js');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const original = globalThis.Image;
  const files = new Set(), calls = [], deleted = [];
  t.after(() => {
    db.close();
    if (original === undefined) delete globalThis.Image;
    else globalThis.Image = original;
  });
  globalThis.Image = class {
    async decode() {
      if (!files.has(this.src)) throw Error('缓存缺失');
      const first = this.src.endsWith('-0.jpg');
      this.naturalWidth = 54 * (first ? 12 : 2);
      this.naturalHeight = 96 * (first ? 10 : 1);
    }
  };
  const api = {
    db: () => ({
      exec: async s => db.exec(s), get: (s, args) => db.prepare(s).get(...args),
      run: (s, args) => db.prepare(s).run(...args),
    }),
    getPluginInfo: async id => ({ enabled: id === 'workflow.ffmpeg' }),
    executePluginTool: async (id, action, params) => {
      if (action === 'ffmpeg_probe') return { data: { video: { width: 90, height: 160, duration: 60.8 } } };
      assert.equal(action, 'ffmpeg_custom');
      calls.push(params);
      return { success: true, data: { dir: 'video-output/tmp.jpg' } };
    },
    dataFileUrl: path => path === 'video-output/tmp.jpg' ? 'data:image/jpeg;base64,AA==' : path,
    saveDataFile: async (path, blob) => { assert.ok(blob.size); files.add(path); },
    deleteDataFile: async path => deleted.push(path),
  };
  const video = { id: 'v', url, type: 'video' };
  const load = filmstripStore(api);
  const [a, b] = await Promise.all([load('board', video), load('board', { ...video, duration: 2 })]);
  assert.equal(a, b);
  assert.equal(a.frames, 122);
  assert.equal(a.images.length, 2);
  assert.match(calls[0].args, /fps=2:start_time=0:round=up/);
  assert.match(calls[1].args, /trim=start=60:duration=1/);
  assert.deepEqual(deleted, ['video-output/tmp.jpg', 'video-output/tmp.jpg']);
  assert.ok([...files].every(p => p.startsWith('storyboards/board/previews/')));
  await filmstripStore(api)('board', video);
  assert.equal(calls.length, 2);
  files.delete(a.images[1].src);
  await load('board', video);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].args, calls[1].args);
  await load('another', video);
  await load('board', { ...video, url: 'https://example.org/changed.mp4' });
  assert.equal(calls.length, 7);
});

test('时间线缩放只重绘缓存帧，按片段时长取样并在素材末尾停帧', async () => {
  const { drawFilmstrip } = await import('../video_storyboard/src/filmstrip.js');
  function sample(slots, duration) {
    const frames = [];
    const canvas = { clientWidth: slots * 96, clientHeight: 96,
      getContext: () => ({ drawImage(page, x, y) { frames.push(page * 120 + y / 96 * 12 + x / 96); } }) };
    drawFilmstrip(canvas, { width: 96, frames: 122, images: [0, 1] }, duration);
    return frames;
  }
  assert.deepEqual(sample(3, 3), [0, 2, 4]);
  assert.deepEqual(sample(6, 3), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(sample(6, 1.5), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual(sample(6, 1.6), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual(sample(124, 62).slice(-5), [119, 120, 121, 121, 121]);
});

async function storageFixture(t, old = null, creator = 'alice', database, copyText, collaboration) {
  const { DatabaseSync } = await import('node:sqlite');
  const { projectStore } = await import('../video_storyboard/src/storage.js');
  const db = database || new DatabaseSync(':memory:');
  if (!database) t.after(() => db.close());
  return projectStore({
    collaboration, copyText,
    db(name) {
      assert.equal(name, 'storyboards');
      return {
        exec: sql => db.exec(sql),
        get: (sql, params = []) => db.prepare(sql).get(...params),
        all: (sql, params = []) => db.prepare(sql).all(...params),
        run: (sql, params) => db.prepare(sql).run(...params),
      };
    },
    readConfigJson: async name => { assert.equal(name, 'storyboard.json'); return old; },
  }, creator);
}

test('工程地址保留宿主路由，分享只携带应用和工程 ID，优先打开指定工程', async t => {
  const { projectShareUrl, syncProjectUrl } = await import('../video_storyboard/src/storage.js');
  const store = await storageFixture(t);
  await store.start(false);
  const first = await store.create(sample);
  const next = await store.create(sample);
  const location = new URL('https://host/mini-apps-preview?id=app%2B1&embedded=1&token=secret#/route');
  const history = { state: { idx: 2 }, replaceState(state, _, url) {
    assert.equal(state, this.state);
    location.href = url;
  } };
  syncProjectUrl(first.boardId, { location, history });
  assert.equal(location.searchParams.get('boardId'), first.boardId);
  assert.equal(location.hash, '#/route');
  assert.equal(location.searchParams.get('embedded'), '1');
  const shared = new URL(projectShareUrl(first.boardId, location.href));
  assert.deepEqual([...shared.searchParams], [['id', 'app+1'], ['boardId', first.boardId]]);
  assert.equal(shared.hash, '');
  assert.equal((await store.start(false, shared.searchParams.get('boardId'))).boardId, first.boardId);
  assert.equal((await store.start()).boardId, first.boardId);
  await assert.rejects(store.start(true, 'missing'), /未找到该项目/);
  syncProjectUrl(next.boardId, { location, history });
  assert.deepEqual(location.searchParams.getAll('boardId'), [next.boardId]);
  syncProjectUrl(null, { location, history });
  assert.equal(location.searchParams.has('boardId'), false);
  assert.equal(projectShareUrl('a & b', 'https://host/mini-apps/app%2B1?token=secret'), 'https://host/mini-apps-preview?id=app%2B1&boardId=a+%26+b');
});

test('成片库按项目 ID 取最新有文件的成功导出，筛选和排序不改变版本', async () => {
  const { finishedMovies } = await import('../video_storyboard/src/ffmpeg.js');
  const projects = [{ id: 'a', createdBy: '甲' }, { id: 'b', createdBy: '乙' }];
  const job = { title: '同名', boardId: 'a', file: 'video-output/a.mp4', status: 'completed', createdAt: 10 };
  const newer = { ...job, createdAt: 40 };
  const jobs = [job, { ...newer, status: 'failed' }, { ...newer, status: 'running' }, { ...newer, file: '' },
    { ...job, boardId: 'b', createdAt: 30 }, { ...job, createdAt: 20, file: 'video-output/final.mp4' },
    { ...job, boardId: 'b', createdAt: 15 }];
  const list = query => finishedMovies(jobs, projects, query);
  assert.deepEqual(list().map(m => m.creator), ['乙', '甲']);
  assert.deepEqual(list({ oldest: true }).map(m => m.createdAt), [20, 30]);
  assert.deepEqual(list({ boardId: 'a' }).map(m => m.file), ['video-output/final.mp4']);
  assert.deepEqual(list({ creator: '乙' }).map(m => m.boardId), ['b']);
  assert.deepEqual(list({ boardId: 'b', creator: '甲' }), []);
  assert.equal(finishedMovies(jobs, [])[0].creator, undefined);
});

test('资产库按工程匹配人物、场景、音色和历史版本，包含本地草稿，分页不重不漏', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const store = await storageFixture(t, null, 'alice', db);
  const other = await storageFixture(t, null, 'bob', db);
  await store.start(false);
  const preset = (id, type) => ({ id, type, name: id, prompt: 'test' });
  const img = { id: 'img', promptId: 'p', url: 'sample:0', generatedAt: 1 };
  const scene = await other.create({ clips: [], title: '场景', assetPrompts: [preset('p', 'scene')], assets: [
    { ...img, url: 'sample:1' }, ...Array.from({ length: 60 }, (_, i) => ({ ...img, id: 's' + i, url: 'sample:1', generatedAt: 10 })),
  ] });
  await other.save(scene, false, true);
  const project = await store.create({ clips: [], title: '人物', assetPrompts: [preset('p', 'character'), preset('v', 'voice')], assets: [
    img, { id: 'version', versionRootId: 'img', url: 'sample:2', generatedAt: 5 },
    { id: 'voice', type: 'audio', promptId: 'v', url: 'https://example.org/test.wav' },
    { id: 'music', type: 'audio', url: 'https://example.org/bgm.mp3' },
    { id: 'video', type: 'video', promptId: 'p', url: 'https://example.org/film.mp4' },
  ] });
  const local = await store.assetPage(project, { all: false });
  assert.deepEqual(local.counts, { all: 5, image: 2, character: 2, voice: 1, audio: 2, video: 1 });
  assert.equal(local.rows[0].id, 'version');
  const page = query => store.assetPage(project, { all: true, type: 'all', ...query });
  const first = await store.assetPage(project);
  assert.equal(first.rows.length, 48);
  assert.equal(first.counts.scene, 61);
  assert.equal(first.counts.all, 66);
  const rows = first.rows.concat((await page({ offset: 48 })).rows);
  assert.equal(rows.length, 66);
  assert.deepEqual(rows.slice(0, 5).map(r => r.title), Array(5).fill('人物'));
  assert.ok(rows.slice(5).every(r => r.title === '场景' && r.url === 'sample:1'));
  assert.equal(rows[5].stamp, 10);
  assert.equal(rows.at(-1).stamp, 1);
  assert.equal(new Set(rows.map(r => r.boardId + ':' + r.id)).size, 66);
  assert.deepEqual((await page({ type: 'character', oldest: true })).rows.map(r => r.id), ['img', 'version']);
  assert.deepEqual((await page({ type: 'voice' })).rows.map(r => r.id), ['voice']);
  assert.equal((await page({ type: 'scene', oldest: true })).rows[0].id, 'img');
  assert.equal((await page({ creator: 'bob' })).counts.all, 61);
  await store.save(project, false, true);
  assert.equal((await page({})).counts.all, 66);
});

test('资产库按工程统计全量素材和片段画面，跨页和类型筛选保持创建信息及数量', async t => {
  const store = await storageFixture(t);
  await store.start(false);
  const project = await store.create({ title: '夜航', assets: [
    ...Array.from({ length: 49 }, (_, i) => ({ id: 'i' + i, url: 'sample:0' })),
    { id: 'v', url: 'https://example.org/movie.mp4' }, { id: 'a', url: 'https://example.org/music.mp3' },
  ], clips: ['i1', 'v', 'v', ''].map(sourceId => ({ duration: 2, sourceId })) });
  const [{ createdAt }] = await store.list();
  const summary = ({ createdBy, createdAt, assetCount, images, videos, audios, clipCount, videoClips, imageClips }) =>
    [createdBy, createdAt, assetCount, images, videos, audios, clipCount, videoClips, imageClips];
  const expected = ['alice', createdAt, 51, 49, 1, 1, 4, 2, 1];
  for (const query of [{}, { type: 'audio' }, { offset: 48 }]) {
    assert.deepEqual(summary((await store.assetPage(null, query)).rows[0]), expected);
  }
  const edited = { ...project, clips: project.clips.slice(0, 2) };
  const current = await store.assetPage(edited, { all: false, type: 'video' });
  assert.deepEqual(summary(current.rows[0]), ['alice', createdAt, 51, 49, 1, 1, 2, 1, 1]);
  const draft = await store.create({ clips: [], assets: ['sample:0'] });
  const local = await store.assetPage(draft, { all: false });
  assert.deepEqual(summary(local.rows[0]), ['alice', null, 1, 1, 0, 0, 0, 0, 0]);
});

test('未打开项目时资产库只读全部已存项目，同名项目独立分组，改名和删除素材即时生效', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const store = await storageFixture(t, null, 'alice', db);
  await store.start(false);
  assert.deepEqual((await store.assetPage()).rows, []);
  const make = (boardId, stamps) => ({ boardId, title: '同名', resolution: '1920x1080', clips: [],
    assets: stamps.map((generatedAt, i) => ({ id: String(i), url: 'sample:' + i, type: 'image', generatedAt })) });
  await store.save(make('b', [2, 4]));
  await store.save(make('a', [1, 3]));
  const before = db.prepare('SELECT total_changes() AS n').get().n;
  const rows = (await store.assetPage()).rows;
  assert.deepEqual(rows.map(r => [r.boardId, r.stamp]), [['a', 3], ['a', 1], ['b', 4], ['b', 2]]);
  assert.equal(db.prepare('SELECT total_changes() AS n').get().n, before);
  await store.save({ ...make('b', [2]), title: 'B' });
  assert.deepEqual((await store.assetPage()).rows.map(r => r.title), ['B', '同名', '同名']);
});

test('仅桌面端打开当前项目目录，自动创建空目录并隔离不同项目', async t => {
  const { openProjectFolder } = await import('../video_storyboard/src/storage.js');
  const { statSync } = await import('node:fs');
  const projectDir = mkdtempSync(join(tmpdir(), '分镜 目录-'));
  t.after(() => rmSync(projectDir, { recursive: true, force: true }));
  const ctx = { projectDir, user: { id: 'alice' } };
  const opened = [];
  const api = {
    invokeService: (name, args) => service[name](args, ctx),
    revealAbsolutePath: path => opened.push(path),
  };
  const desktop = { electronAPI: { isElectron: true }, AgentSpaces: api };
  await assert.rejects(openProjectFolder('a', { AgentSpaces: api }), /桌面端/);
  await assert.rejects(service.ensureStoryboardDirectory({ directory: 'storyboards/../db' }, ctx), /无效/);
  for (const id of ['a', 'a', 'b']) await openProjectFolder(id, desktop);
  assert.deepEqual(opened, ['a', 'a', 'b'].map(id => join(projectDir, 'data', 'storyboards', id)));
  assert.ok(opened.every(path => statSync(path).isDirectory()));
});

test('复制项目信息按当前分镜定位真实数据库，区分草稿，不复制素材地址和提示词', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const { mkdirSync } = await import('node:fs');
  const root = mkdtempSync(join(tmpdir(), '视频 分镜-'));
  mkdirSync(join(root, 'data', 'db'), { recursive: true });
  const file = join(root, 'data', 'db', 'storyboards.sqlite');
  const db = new DatabaseSync(file);
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  let text;
  const store = await storageFixture(t, null, 'alice', db, value => { text = value; });
  const draft = await store.start();
  await store.copyProjectInfo(draft);
  assert.ok(text.includes(draft.boardId));
  assert.match(text, /临时草稿，尚未入库/);
  const saved = await store.create({ title: '分镜 A', resolution: '1280x720',
    assets: [{ id: 'img', url: 'https://example.com/a.png?token=secret' }],
    clips: [{ duration: 3.5, videoPrompt: { prompt: '私有提示词' } }] });
  await store.copyProjectInfo(saved);
  for (const field of [saved.title, saved.boardId, '1280x720', '3.5 秒', '片段：1，素材：1', 'projects', file,
    join(root, 'data', 'storyboards', saved.boardId, 'previews'), join(root, 'configs', 'generation-queue.json')]) {
    assert.ok(text.includes(field), field);
  }
  assert.ok(!text.includes(draft.boardId));
  assert.doesNotMatch(text, /草稿|secret|私有提示词/);
});

test('旧项目升级保留未知归属，按修改日期可查，编辑不补写创建信息', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT, resolution TEXT, clipCount INTEGER, assetCount INTEGER, duration REAL, updatedAt INTEGER, body TEXT, opened INTEGER)');
  db.prepare('INSERT INTO projects VALUES (?, ?, ?, 4, 4, 20, ?, ?, 1)')
    .run('old', '旧项目', '1920x1080', new Date(2026, 0, 1, 23, 59, 59, 999).getTime(), JSON.stringify(sample));
  const store = await storageFixture(t, null, 'alice', db);
  const old = await store.start();
  const query = { creator: ':unknown', from: '2026-01-01', to: '2026-01-01' };
  assert.equal((await store.list(query)).total, 0);
  assert.equal((await store.list({ ...query, modified: true })).total, 1);
  await store.save({ ...old, title: '编辑后' });
  const { rows, creators } = await store.list({ creator: ':unknown', loadCreators: true });
  assert.deepEqual(creators, [':unknown']);
  assert.equal(rows[0].createdBy, null);
  assert.equal(rows[0].createdAt, null);
  assert.equal((await store.start()).title, '编辑后');
});

test('历史默认只看本人，名称按字面搜索并在分页前与日期、账号组合', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const alice = await storageFixture(t, null, 'alice', db);
  const bob = await storageFixture(t, null, 'bob', db);
  await alice.start(false);
  const item = { ...sample, title: '海边 Cut_100% 终版' };
  for (let i = 0; i < 11; i++) await alice.create(item);
  await alice.create({ ...sample, title: '海边 cut-1000' });
  const other = await bob.create(item);
  assert.equal((await alice.list({})).total, 12);
  assert.deepEqual((await bob.list({ creator: ':me' })).rows.map(row => row.id), [other.boardId]);
  const query = { title: '  边 cut_100%  ', from: '2000-01-01', to: '2100-01-01' };
  const second = await alice.list({ ...query, page: 2 });
  assert.equal(second.total, 11);
  assert.equal(second.rows.length, 1);
  assert.equal(second.rows[0].createdBy, 'alice');
  assert.equal((await alice.list({ ...query, creator: ':all' })).total, 12);
  assert.equal((await alice.list({ ...query, creator: 'bob' })).total, 1);
  assert.equal((await alice.list({ ...query, to: '2000-01-01' })).total, 0);
  assert.equal((await alice.list({ title: '   ' })).total, 12);
});

test('历史按账号和本地日期组合分页，重名同时间项目不重不漏，只恢复指定标签', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const alice = await storageFixture(t, null, 'alice', db);
  const bob = await storageFixture(t, null, 'bob', db);
  await Promise.all([alice.start(false), bob.start(false)]);
  const ids = [];
  for (let i = 0; i < 23; i++) ids.push((await alice.create(sample)).boardId);
  const copy = await bob.create({ ...sample, createdBy: 'alice' });
  const day = new Date(2026, 2, 8).getTime(), next = new Date(2026, 2, 9).getTime();
  db.prepare('UPDATE projects SET createdAt = ?, updatedAt = ?, opened = 1').run(day, day);
  db.prepare('UPDATE projects SET createdAt = ? WHERE id = ?').run(next - 1, ids[0]);
  db.prepare('UPDATE projects SET createdAt = ? WHERE id = ?').run(next, ids[1]);
  const query = { creator: 'alice', from: '2026-03-08', to: '2026-03-08' };
  const first = await alice.list({ ...query, loadCreators: true });
  assert.deepEqual(first.creators, ['alice', 'bob']);
  assert.equal(first.pages, 3);
  assert.equal(first.total, 22);
  const pages = [first, await alice.list({ ...query, page: 2 }), await alice.list({ ...query, page: 3 })];
  assert.deepEqual(pages.map(p => p.rows.length), [10, 10, 2]);
  const rows = pages.flatMap(p => p.rows);
  assert.deepEqual(rows.map(row => row.id), ids.filter(id => id !== ids[1]).sort());
  assert.ok(rows.every(row => row.createdBy === 'alice' && !('body' in row)));
  assert.equal((await alice.list({ creator: 'bob' })).rows[0].id, copy.boardId);
  assert.equal((await alice.list({ from: '2026-03-09' })).total, 1);
  assert.equal((await alice.list({ to: '2026-03-07' })).total, 0);
  await assert.rejects(alice.list({ from: '2026-03-10', to: '2026-03-08' }), /开始日期/);
  await bob.save(await bob.read(ids[0]));
  const recent = (await bob.list(query)).rows[0];
  assert.equal(recent.id, ids[0]);
  assert.equal(recent.createdAt, next - 1);
  const draft = await alice.create({ clips: [] });
  const tabs = await alice.tabs([ids[2], 'deleted', draft.boardId, ids[0]]);
  assert.deepEqual(tabs.map(p => p.id), [ids[2], draft.boardId, ids[0]]);
  assert.deepEqual(Object.keys(tabs[0]), ['id', 'title']);
});

test('应用数据库按项目 ID 保存，同名重复导入互不覆盖，启动恢复上次打开的项目', async t => {
  const store = await storageFixture(t);
  const blank = await store.start();
  assert.equal(blank.clips.length, 0);
  assert.deepEqual(await store.list(), []);
  const a = await store.create(sample);
  const b = await store.create(a);
  assert.notEqual(a.boardId, b.boardId);
  assert.equal((await store.start()).boardId, b.boardId);
  await store.save({ ...a, title: '第一版' });
  const rows = await store.list();
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => !r.body && r.duration === 20 && r.clipCount === 4 && r.assetCount === 4));
  assert.equal((await store.start()).boardId, b.boardId);
  assert.equal((await store.open(a.boardId)).title, '第一版');
  assert.deepEqual(await store.open(b.boardId), b);
  await assert.rejects(store.open('missing'), /未找到/);
  await assert.rejects(store.create({ clips: [{ duration: 0 }] }), /时间无效/);
  assert.deepEqual(await store.start(), b);
});

test('关闭全部标签后启动只初始化项目库，不新建草稿，历史仍可打开', async t => {
  const store = await storageFixture(t);
  assert.equal(await store.start(false), null);
  assert.deepEqual(await store.list(), []);
  const board = await store.create(sample);
  assert.equal(await store.start(false), null);
  assert.equal(store.drafts.size, 0);
  assert.deepEqual((await store.list()).map(p => p.id), [board.boardId]);
  assert.deepEqual(await store.open(board.boardId), board);
});

test('迁移旧配置只执行一次，保留队列 ID 与已生成素材，后续保存不覆盖别的分镜', async t => {
  const old = { ...sample, boardId: 'cv07' };
  const store = await storageFixture(t, old);
  const first = await store.start();
  assert.equal(first.boardId, 'cv07');
  assert.equal((await store.list({ creator: ':unknown' })).total, 1);
  const job = { boardId: 'cv07', clip: 'shot0', status: 'completed', images: [
    { id: 'image-1', url: 'https://example.org/image.png', name: '图', type: 'image', generated: true },
  ] };
  const second = await store.create(first);
  assert.equal(mergeGenerated(second, [job]), second);
  await store.save(mergeGenerated(first, [job]));
  assert.equal((await store.start()).boardId, second.boardId);
  const loaded = await store.open('cv07');
  assert.equal(loaded.assets[0].id, 'image-1');
  assert.equal((await store.start()).boardId, 'cv07');
  assert.equal((await store.list()).length, 2);
});

test('首尾帧分镜保留模型、日文字幕、原声、精确秒数和两张图片的顺序', async () => {
  const { batchPlan } = await import('../video_storyboard/src/batch.js');
  const project = normalize({ resolution: '854x480',
    assets: ['end','start'].map(id => ({ id, url: 'data:image/webp;base64,AA==', imagePrompt: id })),
    clips: [6,7,6,8,7,9,7].map((duration, i) => ({
      id: 'C0' + (i+1), duration, subtitle: i ? '' : '……兄さん。',
      videoPrompt: { model: 'kling-v4-5', mode: 'frames2video', prompt: '硬切', duration,
        aspect: '16:9', quality: '480', enableSound: 'on', assetIds: ['start','end'] },
    })),
  });
  assert.equal(end(project.clips.at(-1)), 50);
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(project))), project);
  const rows = batchPlan(project, project.clips.map(c => c.id), { action: 'video' });
  for (const { clip } of rows) {
    const { input, refs } = generation(clip, project.assets);
    assert.equal(input.mode, 'frames2video');
    assert.equal(input.model, 'kling-v4-5');
    assert.equal(input.duration, String(clip.duration));
    assert.equal(input.enableSound, 'on');
    assert.deepEqual(refs.map(r => r.id), ['start','end']);
  }
  const clip = project.clips[0];
  for (const [assetIds, mode] of [[['start'], 'singleImage2video'], [[], 'text2video']]) {
    clip.videoPrompt.assetIds = assetIds;
    const [row] = batchPlan(project, [clip.id], { action: 'video' });
    const result = generation(row.clip, project.assets);
    assert.equal(result.input.mode, mode);
    assert.deepEqual(result.refs.map(a => a.id), assetIds);
    assert.equal(clip.videoPrompt.mode, 'frames2video');
  }
  clip.videoPrompt.assetIds = ['start', 'end', 'third'];
  assert.throws(() => generation(clip, [...project.assets, { id: 'third', type: 'image' }]), /最多两张/);
  clip.videoPrompt.assetIds = ['video'];
  assert.throws(() => generation(clip, [{ id: 'video', type: 'video' }]), /仅支持图片/);
});

test('素材替换保护按片段生效，保留生成中的任务和已生成视频，删除结果后可重新替换', () => {
  const project = normalize({
    assets: [{ id: 'gen', type: 'video', generated: true, url }, { id: 'manual', type: 'video', url }],
    clips: ['gen', 'manual', 'busy', 'done', 'deleted', 'ref', 'failed'].map(id =>
      ({ id, duration: 1, sourceId: ['gen','manual'].includes(id) ? id : '' })),
    deletedAssetIds: ['removed'],
  });
  const records = [
    { clip: 'done', status: 'completed', video: { id: 'video-a' } },
    { clip: 'deleted', status: 'completed', video: { id: 'removed' } },
    { clip: 'ref', status: 'completed', images: [{ id: 'img' }] },
    { clip: 'failed', status: 'failed' },
  ];
  for (const status of ['preparing','queued','running','pausing','paused']) {
    assert.deepEqual(protectedClipIds(project, [{ clip: 'busy', status }], records), new Set(['busy','done','gen']));
  }
  assert.deepEqual(protectedClipIds(project, [], records), new Set(['done','gen']));
});

test('时间线按片段显示正在执行的步骤，旧结果和等待中的视频不会盖住出图状态', async () => {
  const { ctx, calls, read, finish, control } = serialHarness();
  const old = { clip: 'a', id: 'old', status: 'completed', kind: 'video' };
  const status = clip => timelineJobs([old, ...read().jobs]).get(clip);
  service.enqueueBatch({ boardId: 'board', batchId: 'b', items: ['a', 'b'].map(batchItem) }, ctx);
  assert.equal(status('a').kind, 'image');
  assert.equal(status('a').status, 'running');
  assert.equal(status('b').status, 'queued');
  await finish(calls[0].id, { error: '出图失败' });
  assert.equal(status('a').status, 'failed');
  control('cancel', 'b-1-image');
  assert.equal(status('b').status, 'cancelled');
  control('retry', 'b-0-image');
  await finish('b-0-image', endStep(['https://example.org/a.png']));
  assert.equal(status('a').kind, 'video');
  assert.equal(status('a').status, 'running');
  control('pause', 'b-0-video');
  assert.equal(status('a').status, 'pausing');
  calls.at(-1).paused();
  assert.equal(status('a').status, 'paused');
  control('resume', 'b-0-video');
  await finish('b-0-video', endStep(url));
  assert.equal(status('a').status, 'completed');
  assert.equal(status('a').id, 'b-0-video');
});

test('时间线只显示关联片段的任务，入队后不再显示提交中', () => {
  const pending = { clip: 'a', id: 'job', status: 'preparing' };
  const image = { kind: 'image', status: 'running' };
  assert.equal(timelineJobs([image], [pending]).size, 1);
  assert.equal(timelineJobs([], [pending]).get('a').status, 'preparing');
  assert.equal(timelineJobs([{ ...pending, status: 'completed' }], [pending]).get('a').status, 'completed');
});

test('成片下载按实际尺寸、最简比例和导出时间命名', async () => {
  const { exportFilename } = await import('../video_storyboard/src/media.js');
  const job = { title: '短片:一.mp4', width: 1920, height: 1080, createdAt: new Date(2026, 0, 2, 3, 4, 5).getTime(), file: 'out.mp4' };
  assert.equal(exportFilename(job), '短片_一_1920x1080_16-9_v20260102-030405.mp4');
  assert.equal(exportFilename({ ...job, width: 1080, height: 1920, file: 'out.webm' }),
    '短片_一_1080x1920_9-16_v20260102-030405.webm');
  assert.equal(exportFilename({ ...job, width: 1080, createdAt: job.createdAt + 1000 }),
    '短片_一_1080x1080_1-1_v20260102-030406.mp4');
});

test('素材与片段下载保留媒体格式，清理文件名并避免重复后缀', async () => {
  const { mediaFilename } = await import('../video_storyboard/src/media.js');
  const video = { name: '片段 01 · 12:34:56.mp4', type: 'video', url: 'https://example.org/out.mov?token=abc' };
  assert.equal(mediaFilename(video, 'video/mp4'), '片段 01 · 12_34_56.mp4');
  assert.equal(mediaFilename(video, 'video/webm; codecs=vp9', '项目/一 · 片段 01'), '项目_一 · 片段 01.webm');
  assert.equal(mediaFilename(video, 'application/octet-stream'), '片段 01 · 12_34_56.mov');
  const image = { name: '参考图', type: 'image', url: 'data:image/webp;base64,AA==' };
  assert.equal(mediaFilename(image, 'image/webp'), '参考图.webp');
  assert.equal(mediaFilename(image, 'image/jpeg'), '参考图.jpg');
  assert.equal(mediaFilename(image, 'image/svg+xml'), '参考图.svg');
});

test('跨域下载失败会尝试宿主代理，拒绝将错误页当成素材保存', async t => {
  const { downloadAsset } = await import('../video_storyboard/src/media.js');
  const prev = globalThis.window;
  globalThis.window = { AgentSpaces: { proxyImageUrl: () => '/proxy' } };
  t.after(() => { if (prev === undefined) delete globalThis.window; else globalThis.window = prev; });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(url);
    if (url !== '/proxy') throw Error('CORS');
    return new Response('error', { headers: { 'content-type': 'text/html' } });
  });
  const video = { type: 'video', name: '视频', url: 'https://example.org/out.mp4' };
  await assert.rejects(downloadAsset(video), /未获取到有效的媒体文件/);
  assert.deepEqual(calls, [video.url, '/proxy']);
});

test('批量删除清除跨片段引用和配乐，撤销时间线和生成历史均不会回填', async () => {
  const { removeAssets } = await import('../video_storyboard/src/model.js');
  const { edit, historyFor } = await import('../video_storyboard/src/history.js');
  const project = { ...normalize({
    assets: [{ id: 'a', url: 'sample:1', generated: true }, { id: 'ab', url: 'sample:2' },
      { id: 'v', url: 'https://example.org/output.mp4', generated: true }],
    music: { url: 'https://example.org/music.mp3' },
    clips: [{ duration: 3, sourceId: 'v', prompt: '@[a]和@[ab]与@[a]', subtitle: '保留' },
      { duration: 2, sourceId: 'ab', assetIds: ['a', 'v'], imagePrompt: '参考@[a]' }],
  }), boardId: 'board' };
  assert.equal(project.music.type, 'audio');
  const changed = edit(historyFor(project), { type: 'edit', patch: { tracks: { ...project.tracks, video: false } } });
  const state = edit(changed, { type: 'sync', apply: p => ({ ...p, ...removeAssets(p, ['a', 'v', project.music.id]) }) });
  const after = state.project;
  assert.deepEqual(after.assets.map(a => a.id), ['ab']);
  assert.equal(after.music, null);
  assert.deepEqual(after.clips.map(c => [c.sourceId, c.duration, c.videoPrompt.assetIds]), [['', 3, ['ab']], ['ab', 2, []]]);
  assert.equal(after.clips[0].subtitle, '保留');
  assert.equal(after.clips[1].imagePrompt, '参考');
  assert.equal(generation(after.clips[0], after.assets).input.prompt, '和{{Mixed 1}}与');
  const reopened = { ...normalize(JSON.parse(JSON.stringify(after))), boardId: 'board' };
  const job = { boardId: 'board', clip: after.clips[0].id, status: 'completed' };
  assert.deepEqual(mergeGenerated(reopened, [{ ...job, images: [project.assets[0]] }, { ...job, video: project.assets[2] }]), after);
  const undo = edit(state, { type: 'undo' });
  assert.deepEqual(undo.project, { ...after, tracks: project.tracks });
  assert.deepEqual(edit(undo, { type: 'redo' }).project, after);
});

test('音乐轨复用音频素材，兼容旧版配乐数据，JSON 往返不重复', () => {
  const music = { name: '背景音', url: 'https://example.org/theme.m4a?x=1' };
  const legacy = normalize({ clips: [], music });
  assert.deepEqual(normalize(legacy), legacy);
  const current = normalize({ clips: [], music, assets: [{ ...music, id: 'm' }, { id: 's', 类型: '音频', url: 'https://example.org/stream' }] });
  assert.deepEqual(current.assets.map(a => a.type), ['audio', 'audio']);
  assert.equal(current.music.id, 'm');
});

test('批量下载按实际格式命名，重名自动编号，下载失败不发送残缺 ZIP', async t => {
  const { downloadAssets } = await import('../video_storyboard/src/media.js');
  const prev = globalThis.window;
  const zips = [];
  globalThis.window = { AgentSpaces: { downloadZip: async (files, name) => {
    zips.push({ name, files });
    for (const file of files) assert.equal((await fetch(file.url)).ok, true);
  } } };
  t.after(() => { if (prev === undefined) delete globalThis.window; else globalThis.window = prev; });
  const img = { type: 'image', name: '图.png', url: 'data:image/png;base64,AA==' };
  const audio = { type: 'audio', name: '音乐.mp3', url: 'data:audio/mpeg;base64,AA==' };
  await downloadAssets([img, img, audio], () => {}, '潮汐来信');
  assert.equal(zips[0].name, '潮汐来信.zip');
  assert.deepEqual(zips[0].files.map(f => f.filename), ['图.png', '图-2.png', '音乐.mp3']);
  await assert.rejects(fetch(zips[0].files[0].url));
  await assert.rejects(downloadAssets([img, { ...audio, url: 'data:text/html,error' }], () => {}), /音乐.mp3/);
  assert.equal(zips.length, 1);
  await downloadAssets([img], () => {}, ' CV07 / 夜景.ZIP ');
  assert.equal(zips[1].name, 'CV07 _ 夜景.zip');
  await downloadAssets([img], () => {}, '  ');
  assert.equal(zips[2].name, '分镜素材.zip');
});

test('仅桌面环境且插件启用时优先 FFmpeg，检测失败可继续使用浏览器', async () => {
  const { hasFFmpeg } = await import('../video_storyboard/src/ffmpeg.js');
  const noop = () => {};
  const api = { executePluginTool: noop, invokeService: noop, saveDataFile: noop,
    deleteDataFile: noop, dataFileUrl: noop, getPluginInfo: async id => ({ enabled: id === 'workflow.ffmpeg' }) };
  const desktop = { AgentSpaces: api, electronAPI: { isElectron: true } };
  assert.equal(await hasFFmpeg({ AgentSpaces: api }), false);
  assert.equal(await hasFFmpeg(desktop), true);
  api.getPluginInfo = async () => ({ enabled: false });
  assert.equal(await hasFFmpeg(desktop), false);
  api.getPluginInfo = async () => { throw Error('offline'); };
  assert.equal(await hasFFmpeg(desktop), false);
});

test('项目表单不进入时间线撤销历史，编辑项目后仍可重做时间线', async () => {
  const { edit, historyFor } = await import('../video_storyboard/src/history.js');
  const original = normalize(sample);
  const clips = insert(original, 0);
  let state = edit(historyFor(original), { type: 'edit', patch: { clips } });
  state = edit(state, { type: 'edit', patch: { title: '新标题', resolution: '720x1280' } });
  assert.equal(state.past.length, 1);
  state = edit(state, { type: 'undo' });
  assert.equal(state.project.title, '新标题');
  assert.equal(state.project.clips.length, original.clips.length);
  state = edit(state, { type: 'edit', patch: { notes: '注释' } });
  state = edit(state, { type: 'redo' });
  assert.equal(state.project.notes, '注释');
  assert.equal(state.project.resolution, '720x1280');
  assert.equal(state.project.clips, clips);
});

test('入队交接暂存文件，关闭页面不删除后台输入，准备阶段取消会清理', async t => {
  const { enqueueExport } = await import('../video_storyboard/src/ffmpeg.js');
  const prev = globalThis.window;
  const deleted = [], saved = [], tasks = [];
  const controller = new AbortController();
  globalThis.window = { AgentSpaces: {
    saveDataFile: async name => { saved.push(name); if (saved.length === 2) controller.abort(); },
    deleteDataFile: async name => deleted.push(name),
    executePluginTool: async (plugin, tool, args) => {
      assert.equal(tool, 'ffmpeg_export_queue');
      tasks.push(args);
      return { success: true, jobs: [{ id: args.id, status: 'queued' }] };
    },
  } };
  t.after(() => { if (prev === undefined) delete globalThis.window; else globalThis.window = prev; });
  const submit = () => enqueueExport({ title: '测试', boardId: 'a', resolution: '320x180' },
    [{ start: 0, duration: 1 }], null, async () => new Blob(), () => {}, controller.signal);
  assert.equal((await submit())[0].id, tasks[0].id);
  assert.equal('video-output/' + tasks[0].clips[0].path, saved[0]);
  assert.deepEqual(deleted, []);
  await assert.rejects(submit(), { name: 'AbortError' });
  assert.deepEqual(deleted, [saved[1]]);
  assert.equal(tasks.length, 1);
});

test('本地成片按原路径保存，预览解析宿主地址，生成只引用首尾帧，导出仅传暂存文件', async t => {
  const { source } = await import('../video_storyboard/src/sample.js');
  const { enqueueExport } = await import('../video_storyboard/src/ffmpeg.js');
  const { batchOptions } = await import('../video_storyboard/src/batch.js');
  const path = '/Users/示例/分镜 01/C01_kling45_480p.mp4';
  const project = normalize({ title: '本地视频', assets: [
    { id: 'start', url: 'sample:0' }, { id: 'end', url: 'sample:1' },
    { id: 'result', url: path, generated: true },
  ], clips: [{ id: 'C01', sourceId: 'result', duration: 7,
    videoPrompt: { prompt: '运镜', mode: 'frames2video', assetIds: ['start','end'] } }] });
  const asset = project.assets[2];
  assert.equal(asset.type, 'video');
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(project))), project);
  assert.deepEqual(batchOptions(project, []).missing, []);
  assert.deepEqual(generation(project.clips[0], project.assets).refs.map(a => a.id), ['start','end']);
  for (const url of ['../clip.mp4', '/tmp/../clip.mp4', '/tmp/secret.txt', '//host/clip.mp4']) {
    assert.throws(() => normalize({ assets: [{ url }], clips: [] }));
  }
  const prev = globalThis.window;
  t.after(() => { if (prev === undefined) delete globalThis.window; else globalThis.window = prev; });
  let staged;
  globalThis.window = { AgentSpaces: {
    localFileUrl: value => { assert.equal(value, path); return 'data:video/mp4;base64,QUJD'; },
    saveDataFile: async (name, blob) => { staged = name; assert.equal(blob.size, 3); },
    executePluginTool: async (plugin, tool, args) => {
      assert.equal('video-output/' + args.clips[0].path, staged);
      assert.ok(!JSON.stringify(args).includes(path));
      return { success: true, jobs: [{ id: args.id }] };
    },
  } };
  assert.equal(source(path), 'data:video/mp4;base64,QUJD');
  assert.equal(source('/static/uploads/clip.mp4'), '/static/uploads/clip.mp4');
  await enqueueExport(project, [{ start: 0, duration: 7, asset }], null, null, () => {}, new AbortController().signal);
  assert.ok(staged);
  assert.equal(asset.url, path);
});

test('新建空分镜仅在会话内切换，添加首段后入库，已有项目允许清空', async t => {
  const store = await storageFixture(t);
  const first = await store.start();
  const second = await store.create({ clips: [] });
  for (const draft of [first, second]) {
    await store.save({ ...draft, title: '临时标题' });
    assert.equal((await store.open(draft.boardId)).title, '临时标题');
  }
  assert.deepEqual(await store.list(), []);
  await store.save({ ...first, clips: [{ start: 0, duration: 1 }] });
  assert.equal((await store.list())[0].clipCount, 1);
  await store.save(first);
  assert.equal((await store.list())[0].clipCount, 0);
});

test('选区裁切首尾、保留空档并跳过范围外缺失的素材', async () => {
  const { exportClips } = await import('../video_storyboard/src/media.js');
  const project = { tracks: { video: true }, assets: [{ id: 'v', type: 'video' }], clips: [
    { start: 0, duration: 1 },
    { start: 1, duration: 3, sourceId: 'v', subtitle: '开始' },
    { start: 5, duration: 3, sourceId: 'v', subtitle: '结束' },
  ] };
  const clips = exportClips(project, { start: 2.2, stop: 5.5 }, true);
  assert.deepEqual(clips.map(c => [c.start, c.duration, c.offset, c.subtitle]), [[0, 1.8, 1.2, '开始'], [2.8, .5, 0, '结束']]);
  assert.deepEqual(exportClips(project, { start: 4, stop: 4.8 }), [{ start: 0, duration: .8 }]);
  assert.throws(() => exportClips(project), /片段 1/);
});

test('新旧队列默认开启三类通知，可独立关闭且并发设置不覆盖通知', () => {
  const { ctx } = harness();
  const settings = () => service.videoQueue(null, ctx).notifications;
  assert.deepEqual(settings(), { export: true, video: true, grid: true });
  ctx.writeConfig('generation-queue.json', { revision: 4, jobs: [], concurrency: null });
  assert.deepEqual(settings(), { export: true, video: true, grid: true });
  service.saveSettings({ concurrency: null, notifications: { export: false } }, ctx);
  assert.deepEqual(settings(), { export: false, video: true, grid: true });
  service.saveSettings({ concurrency: null, notifications: { export: true, video: false, grid: false } }, ctx);
  service.setQueueConcurrency({ concurrency: { image: 3, video: 2 } }, ctx);
  assert.deepEqual(settings(), { export: true, video: false, grid: false });
});

test('完成通知排除历史、重复快照、图片、失败和取消，支持批量视频和后台导出', async () => {
  const { completedSince } = await import('../video_storyboard/src/notifications.js');
  const old = [{ id: 'history', status: 'completed' }, { id: 'video', status: 'running' }];
  const jobs = [old[0], { id: 'video', kind: 'video', status: 'completed' },
    { id: 'batch', kind: 'video', status: 'completed' }, { id: 'export', status: 'completed' },
    { id: 'image', kind: 'image', status: 'completed' }, { id: 'cancel', status: 'cancelled' },
    { id: 'fail', status: 'failed' }];
  assert.deepEqual(completedSince(undefined, old), []);
  assert.deepEqual(completedSince(old, jobs).map(j => j.id), ['video', 'batch', 'export']);
  assert.deepEqual(completedSince(jobs, structuredClone(jobs)), []);
});

test('调用 Miniapp 原生通知，权限不可用时改发通知中心', async () => {
  const { notifyCompletion } = await import('../video_storyboard/src/notifications.js');
  const sent = [];
  const host = {
    sendNotifiction: async (...args) => { sent.push(args); return { ok: true }; },
    sendNotification: async (...args) => sent.push(args),
  };
  await notifyCompletion('video', '分镜 · 片段 01', host);
  const onClick = () => {};
  await notifyCompletion('grid', '整板', host, { tag: 'grid', onClick, autoCloseMs: 8000 });
  host.sendNotifiction = async () => ({ ok: false, reason: 'denied' });
  await notifyCompletion('export', '分镜', host);
  assert.deepEqual(sent, [
    ['视频生成完毕', '分镜 · 片段 01', { autoCloseMs: 5000 }],
    ['故事板图片生成完毕', '整板', { tag: 'grid', onClick, autoCloseMs: 8000 }],
    ['issue_completed', '导出完成', '分镜'],
  ]);
});

test('保存时按逐镜时长重排段内和原片时间，保留引用、原片偏移及片段间空档', async () => {
  const { retimePrompts } = await import('../video_storyboard/src/shotTimes.js');
  const first = '镜头 1｜段内 0–1.5 秒｜原片 10–11.5 秒\n画面：{{ Mixed1 }}说：{时长：7 秒}\n时长：1.5 秒。\n' +
    '镜头 2 | 段内 1.5-4 秒 | 原片 11.5-14 秒\n时长: 2.5 秒';
  const last = '镜头 3｜段内 0–3 秒｜原片 15–18 秒\n时长：3 秒';
  const { clips } = normalize({ clips: [
    { id: 'a', duration: 4, prompt: first.replace('时长：1.5', '时长：2.75') },
    { id: 'b', start: 5, duration: 3, prompt: last, subtitle: '保留字幕' },
  ] });
  const next = retimePrompts(clips, new Map([['a', first]]));
  assert.deepEqual(next.map(c => [c.start, c.duration]), [[0, 5.25], [6.25, 3]]);
  assert.equal(next[0].videoPrompt.prompt, '镜头 1｜段内 0–2.75 秒｜原片 10–12.75 秒\n画面：{{ Mixed1 }}说：{时长：7 秒}\n时长：2.75 秒。\n' +
    '镜头 2 | 段内 2.75-5.25 秒 | 原片 12.75-15.25 秒\n时长: 2.5 秒');
  assert.equal(next[1].videoPrompt.prompt, last.replace('15–18', '16.25–19.25'));
  assert.equal(next[1].subtitle, '保留字幕');
  assert.equal(clips[1].start, 5);
  assert.equal(retimePrompts(next, new Map()), next);
});

test('跨页保存合并多个片段的时长差，段内区间单独修改时同步时长字段', async () => {
  const { retimePrompts } = await import('../video_storyboard/src/shotTimes.js');
  const b = '镜头 2｜段内 0–3 秒｜原片 12–15 秒\n时长：3 秒。';
  const { clips } = normalize({ clips: [
    { id: 'a', duration: 2, prompt: '时长：1.25秒' },
    { id: 'b', duration: 3, prompt: b.replace('0–3', '0–3.5') },
    { id: 'c', duration: 1, prompt: '镜头 3｜段内 0–1 秒｜原片 15–16 秒' },
  ] });
  const next = retimePrompts(clips, new Map([['a', '时长：2秒'], ['b', b]]));
  assert.deepEqual(next.map(c => [c.start,c.duration]), [[0,1.25],[1.25,3.5],[4.75,1]]);
  assert.equal(next[1].videoPrompt.prompt, '镜头 2｜段内 0–3.5 秒｜原片 11.25–14.75 秒\n时长：3.5 秒。');
  assert.match(next[2].videoPrompt.prompt, /原片 14.75–15.75 秒/);
});

test('只改正文不覆盖手动剪辑长度，非法时长不应用任何片段的重排', async () => {
  const { retimePrompts } = await import('../video_storyboard/src/shotTimes.js');
  const { clips } = normalize({ clips: [
    { id: 'a', duration: 4, prompt: '画面：下雨\n时长：3 秒' },
    { id: 'b', duration: 2, prompt: '时长：0 秒' },
  ] });
  assert.equal(retimePrompts(clips, new Map([['a', '画面：下雪\n时长：3 秒']])), clips);
  assert.throws(() => retimePrompts(clips, new Map([['a', '时长：4 秒'], ['b', '时长：2 秒']])), /片段 02.*时长无效/);
  assert.equal(clips[1].start, 4);
});

test('提示词的六类字段分别着色，包含中英文冒号，跳过正文和台词里的同名词', async () => {
  const { promptSpans } = await import('../video_storyboard/src/shotTimes.js');
  const text = '场景：灯塔\n画面: 海面 运镜 ：推近 音效：风声\n转场：淡出\n时长: 3 秒\n切换场景：室内，{画面：别动。}';
  assert.deepEqual(promptSpans(text).map(s => [s.kind, text.slice(s.from, s.to)]), [
    ['dialogue', '{画面：别动。}'], ['scene', '场景：'], ['visual', '画面:'], ['camera', '运镜 ：'], ['sound', '音效：'],
    ['transition', '转场：'], ['duration', '时长:'],
  ]);
});

test('音效仅高亮字段内的完整尖括号内容，支持多个音效和中间的素材引用', async () => {
  const { promptSpans } = await import('../video_storyboard/src/shotTimes.js');
  const text = '画面：<字样> 音效：<雨点敲窗，海风呼啸> \uFFFC <雷声> {<台词>} 转场：<淡出>\n音效: <> <  > <未闭合\n<其他内容>';
  assert.deepEqual(promptSpans(text).filter(s => s.kind === 'effect').map(s => text.slice(s.from, s.to)),
    ['<雨点敲窗，海风呼啸>', '<雷声>']);
});

test('提示词高亮单层花括号台词，跳过素材引用、空白和未闭合内容', async () => {
  const { dialogueSpans } = await import('../video_storyboard/src/shotTimes.js');
  const text = '阿岚{{ Mixed1 }}用普通话说：{做一辈子枯禅，不如救今天一条命！} 小禾说：{ 好！ }';
  assert.deepEqual(dialogueSpans(text).map(s => [s.kind, text.slice(s.from, s.to)]), [
    ['dialogue', '{做一辈子枯禅，不如救今天一条命！}'], ['dialogue', '{ 好！ }'],
  ]);
  assert.deepEqual(dialogueSpans('{{Mixed 2}} {} {   } {跨行\n台词} {未闭合'), []);
});

test('镜头标题识别完整区间、常见分隔符和多行位置，忽略倒序及不完整时间', async () => {
  const { shotTimes } = await import('../video_storyboard/src/shotTimes.js');
  const text = '镜头 3｜段内 4.9–7.9 秒｜原片 4.9–7.9 秒\n镜头4 | 段内0-2秒 | 原片 12—14 秒';
  assert.deepEqual(shotTimes(text).map(s => [s.kind, text.slice(s.from, s.to)]), [
    ['number', '镜头 3'], ['local', '段内 4.9–7.9 秒'], ['original', '原片 4.9–7.9 秒'],
    ['number', '镜头4'], ['local', '段内0-2秒'], ['original', '原片 12—14 秒'],
  ]);
  assert.deepEqual(shotTimes('段内 0–2 秒｜原片 3–5 秒\n镜头 1｜段内 2–1 秒｜原片 3–5 秒\n镜头 2｜段内 0–1 秒｜原片 5–5 秒'), []);
});

test('段内时间相对片段起点，原片跳转对齐参考视频，没有参考视频时按时间线绝对秒数定位', async () => {
  const { shotTimes, shotPosition } = await import('../video_storyboard/src/shotTimes.js');
  const [, local, original] = shotTimes('镜头 2｜段内 1.5–3 秒｜原片 61.5–63 秒');
  assert.deepEqual(shotPosition(4, local, true), { time: 5.5, offset: 0 });
  assert.deepEqual(shotPosition(4, original, true), { time: 5.5, offset: 56 });
  assert.deepEqual(shotPosition(4, original, false), { time: 61.5, offset: 0 });
});

test('参考视频四角等比缩放固定对角，横竖屏都保留标题栏并限制在工作区内', async () => {
  const { dragReferenceVideo } = await import('../video_storyboard/src/media.js');
  const bounds = { left: 14, top: 14, width: 1000, height: 900 };
  for (const ratio of [16 / 9, 9 / 16]) {
    const box = { left: 314, top: 214, width: 200, height: 36 + 200 / ratio };
    for (const corner of ['nw', 'ne', 'sw', 'se']) {
      const west = corner.endsWith('w'), north = corner.startsWith('n');
      for (const delta of [-500, 40, 2000]) {
        const { x, y, width } = dragReferenceVideo(box, bounds, corner, ratio,
          west ? -delta : delta, (north ? -delta : delta) / ratio);
        const height = 36 + width / ratio;
        const left = (bounds.width - width) * x / 100;
        const top = (bounds.height - height) * y / 100;
        assert.ok(Math.abs((west ? left + width : left) - (west ? 500 : 300)) < 1e-6);
        assert.ok(Math.abs((north ? top + height : top) - (north ? 200 + box.height : 200)) < 1e-6);
        assert.ok(left >= 0 && top >= 0 && left + width <= bounds.width && top + height <= bounds.height);
        if (delta < 0) assert.equal(width, 168);
        if (delta === 40) assert.equal(width, 240);
      }
    }
    assert.deepEqual(dragReferenceVideo(box, bounds, null, ratio, -800, 900), { x: 0, y: 100 });
  }
});

function mockReferenceStorage(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  const data = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value),
  } });
  return data;
}

test('参考视频浮窗恢复相对位置和缩放宽度，异常记录回退默认布局', async t => {
  const { loadReferenceWindow, saveReferenceWindow } = await import('../video_storyboard/src/media.js');
  const data = mockReferenceStorage(t);
  assert.deepEqual(loadReferenceWindow(), {});
  saveReferenceWindow({ x: 0, y: 100 });
  assert.deepEqual(loadReferenceWindow(), { x: 0, y: 100, width: undefined });
  const resized = { x: 27.5, y: 36, width: 445.25 };
  saveReferenceWindow(resized);
  assert.deepEqual(loadReferenceWindow(), resized);
  const [key] = data.keys();
  for (const invalid of ['{', '{"x":101,"y":50}', '{"x":0,"y":40,"width":-5}']) {
    data.set(key, invalid);
    assert.deepEqual(loadReferenceWindow(), {});
  }
});

test('提示词滚动按多行镜头的整体高度居中，超长镜头从标题开始', async () => {
  const { centerPlaybackBlock } = await import('../video_storyboard/src/shotTimes.js');
  const line = (top, bottom) => ({ getBoundingClientRect: () => ({ top, bottom }) });
  const body = { scrollTop: 60, clientHeight: 400, getBoundingClientRect: () => ({ top: 100 }),
    children: [line(100, 380), line(380, 410), line(410, 540), line(540, 900)] };
  centerPlaybackBlock(body, { first: 2, last: 3 });
  assert.equal(body.scrollTop, 220);
  body.scrollTop = 60;
  centerPlaybackBlock(body, { first: 2, last: 4 });
  assert.equal(body.scrollTop, 324);
});

test('参考视频重开恢复音量，静音保留上次音量，存储异常时默认静音', async t => {
  const { loadReferenceVolume, saveReferenceVolume } = await import('../video_storyboard/src/media.js');
  const data = mockReferenceStorage(t);
  const defaults = { volume: 0, lastVolume: 100 };
  assert.deepEqual(loadReferenceVolume(), defaults);
  saveReferenceVolume(36, 100);
  assert.deepEqual(loadReferenceVolume(), { volume: 36, lastVolume: 36 });
  saveReferenceVolume(0, 36);
  assert.deepEqual(loadReferenceVolume(), { volume: 0, lastVolume: 36 });
  const [key] = data.keys();
  for (const invalid of ['{', '{"level":101,"muted":false}', '{"level":-1,"muted":false}']) {
    data.set(key, invalid);
    assert.deepEqual(loadReferenceVolume(), defaults);
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('拒绝访问'); } });
  assert.doesNotThrow(() => saveReferenceVolume(25, 36));
  assert.deepEqual(loadReferenceVolume(), defaults);
});

test('参考视频跟随项目时间，播放时校正漂移，暂停后精确定位，越过末尾后可回放', async () => {
  const { syncReferenceVideo } = await import('../video_storyboard/src/media.js');
  const events = [];
  const video = {
    duration: 6, currentTime: 0, paused: true,
    play() { events.push('play'); this.paused = false; },
    pause() { events.push('pause'); this.paused = true; },
  };
  syncReferenceVideo(video, 4, false);
  assert.equal(video.currentTime, 4);
  syncReferenceVideo(video, 4, true);
  syncReferenceVideo(video, 4.03, true);
  assert.equal(video.currentTime, 4);
  syncReferenceVideo(video, 4.5, true);
  assert.equal(video.currentTime, 4.5);
  syncReferenceVideo(video, 4.53, false);
  assert.equal(video.currentTime, 4.53);
  syncReferenceVideo(video, 5, true);
  syncReferenceVideo(video, 6, true);
  syncReferenceVideo(video, 9, true);
  assert.equal(video.currentTime, 6);
  assert.equal(video.paused, true);
  syncReferenceVideo(video, 0, true);
  assert.equal(video.currentTime, 0);
  assert.deepEqual(events, ['play', 'pause', 'play', 'pause', 'play']);
});

test('导出比例随项目保存，自动、旧项目和未知比例沿用项目分辨率', async () => {
  const { exportSize, canvasAspects } = await import('../video_storyboard/src/model.js');
  const raw = { resolution: '1920x1080', clips: [{ duration: 1 }] };
  for (const exportAspect of [undefined, '', 'unknown']) {
    assert.deepEqual(exportSize(normalize({ ...raw, exportAspect })), [1920, 1080]);
  }
  for (const exportAspect of canvasAspects) {
    const project = normalize({ ...raw, exportAspect });
    const reopened = normalize(JSON.parse(JSON.stringify(project)));
    assert.equal(reopened.exportAspect, exportAspect);
    assert.equal(reopened.resolution, raw.resolution);
    assert.equal(reopened.clips[0].resolution, raw.resolution);
    const [w, h] = exportSize(reopened);
    const [x, y] = exportAspect.split(':').map(Number);
    assert.equal(w * y, h * x);
    assert.ok(w > 0 && h > 0 && !(w % 2 || h % 2));
  }
});

test('浏览器录制画布和 FFmpeg 选区任务使用相同的竖屏导出尺寸', async t => {
  const { exportMovie } = await import('../video_storyboard/src/media.js');
  const project = normalize({ exportAspect: '9:16', clips: [{ duration: 2 }] });
  project.tracks.video = false;
  const previous = { window: globalThis.window, document: globalThis.document };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  });
  let task, canvas;
  globalThis.window = { MediaRecorder: {}, AgentSpaces: {
    async saveDataFile() {},
    async executePluginTool(plugin, tool, args) { task = args; return { success: true, jobs: [] }; },
  } };
  globalThis.document = { createElement: () => (canvas = {
    getContext: () => ({ fillRect() {} }),
    toBlob: callback => callback(new Blob()),
    captureStream() { throw Error('已到录制入口'); },
  }) };
  const run = ffmpeg => exportMovie(project, { ffmpeg, range: { start: 0, stop: 1 } },
    () => {}, new AbortController().signal, () => {});
  await assert.rejects(run(false), /已到录制入口/);
  assert.deepEqual([canvas.width, canvas.height], [1080, 1920]);
  await run(true);
  assert.deepEqual([task.width, task.height], [1080, 1920]);
  assert.deepEqual([canvas.width, canvas.height], [task.width, task.height]);
});

test('播放比例自动沿用项目尺寸，手动切换计算等比画布', async () => {
  const { previewSize } = await import('../video_storyboard/src/media.js');
  assert.deepEqual(previewSize('854x480', ''), [854, 480]);
  assert.deepEqual(previewSize('1920x1080', '4:3'), [1440, 1080]);
  assert.deepEqual(previewSize('1920x1080', '3:4'), [1080, 1440]);
  assert.deepEqual(previewSize('1080x1920', '16:9'), [1920, 1080]);
  assert.deepEqual(previewSize('1920x1080', '9:16'), [1080, 1920]);
  assert.deepEqual(previewSize('1920x1080', '1:1'), [1080, 1080]);
  const [w, h] = previewSize('1280x720', '21:9');
  assert.ok(w > 0 && w <= 1280 && h > 0 && h <= 720 && w * 9 === h * 21);
});

test('画面适配随项目保存，预览从等比留边切换到中心裁剪，定位完成后仍生效', async () => {
  const { preview } = await import('../video_storyboard/src/media.js');
  const project = normalize({ frameFit: 'cover', clips: [{ duration: 1 }] });
  assert.equal(normalize(JSON.parse(JSON.stringify(project))).frameFit, 'cover');
  const asset = { url: 'shot.mp4', type: 'video' };
  const media = { videoWidth: 160, videoHeight: 90, currentTime: 0, duration: 1, pause() {} };
  const cache = { ticket: 0, url: asset.url, ready: Promise.resolve(media) };
  const frames = [];
  const canvas = { width: 90, height: 90, getContext: () => ({
    fillRect() {}, drawImage(_, ...rect) { frames.push(rect); },
  }) };
  const render = fit => preview(canvas, asset, 0, '', false, cache, null, false, fit);
  await render();
  await render(project.frameFit);
  assert.deepEqual(frames, [[0, 19.6875, 90, 50.625], [-35, 0, 160, 90]]);
  media.seeking = true;
  canvas.width = 160;
  media.videoWidth = 90;
  media.videoHeight = 160;
  await render('cover');
  media.onseeked();
  assert.ok(frames.at(-1)[1] < 0);
  assert.equal(frames.at(-1)[2], 160);
});

test('主播放器静音在播放前生效，切换音量不重新加载视频或改变进度', async () => {
  const { preview } = await import('../video_storyboard/src/media.js');
  const asset = { type: 'video', url: 'test.webm' };
  const media = {
    videoWidth: 16, videoHeight: 9, duration: 5, currentTime: 2, paused: true, muted: false,
    play() { assert.equal(this.muted, true); this.paused = false; },
  };
  const cache = { ticket: 0, url: asset.url, ready: Promise.resolve(media) };
  const canvas = { width: 16, height: 9, getContext: () => ({ fillRect() {}, drawImage() {} }) };
  for (const muted of [true, false, true]) {
    await preview(canvas, asset, 2, '', true, cache, null, muted);
    assert.equal(cache.media, media);
    assert.equal(media.muted, muted);
    assert.equal(media.paused, false);
    assert.equal(media.currentTime, 2);
  }
});

test('连续预览提前加载下一段，等待首帧时保留画面，时间空档仍清屏', async t => {
  const { preview } = await import('../video_storyboard/src/media.js');
  const videos = [], frames = [], cache = { ticket: 0 };
  const original = globalThis.document;
  t.after(() => {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  });
  globalThis.document = { createElement() {
    const video = { videoWidth: 16, videoHeight: 9, currentTime: 0, duration: 3, paused: true,
      play() { this.paused = false; }, pause() { this.paused = true; } };
    videos.push(video);
    return video;
  } };
  const canvas = { width: 16, height: 9, getContext: () => ({
    fillRect: () => frames.push(null), drawImage: media => frames.push(media.src)
  }) };
  const [a, b] = ['a', 'b'].map(name => ({ type: 'video', url: 'https://example.org/' + name + '.mp4' }));
  const first = preview(canvas, a, 0, '', true, cache, b);
  videos[0].onloadeddata();
  await first;
  assert.equal(videos[1].src, b.url);
  assert.equal(videos[1].paused, true);
  const second = preview(canvas, b, 0, '', true, cache);
  assert.equal(videos.length, 2);
  assert.equal(videos[0].paused, true);
  assert.equal(frames.at(-1), a.url);
  videos[1].onloadeddata();
  await second;
  assert.equal(frames.at(-1), b.url);
  await preview(canvas, null, 0, '', true, cache);
  assert.equal(frames.at(-1), null);
});

test('替换图片保留名称和全部片段引用，支持撤销和重做', async () => {
  const { edit, historyFor } = await import('../video_storyboard/src/history.js');
  const project = normalize({ assets: [{ id: 'a', name: '场景', url: 'https://example.org/a.png', resolution: '1920x1080' }],
    clips: [{ duration: 2, sourceId: 'a' }, { duration: 3, videoPrompt: { prompt: '@[a]', assetIds: ['a'] } }] });
  const image = { id: 'new', name: 'b.png', url: 'https://example.org/b.png', type: 'image' };
  const state = edit(historyFor(project), { type: 'replaceImage', id: 'a', image });
  const generated = { ...project, assets: [{ ...project.assets[0], imagePrompt: '旧图' }] };
  assert.equal(edit(historyFor(generated), { type: 'replaceImage', id: 'a', image }).project.assets[0].imagePrompt, undefined);
  assert.deepEqual(state.project.assets, [{ ...project.assets[0], url: image.url, imageVersion: image.id, resolution: '' }]);
  assert.equal(state.project.clips, project.clips);
  const undone = edit(state, { type: 'undo' });
  assert.deepEqual(undone.project, project);
  assert.deepEqual(edit(undone, { type: 'redo' }).project, state.project);
});

test('图生图完成后仅首图替换原图，撤销、重开和队列刷新不重复回填', async () => {
  const { edit, historyFor } = await import('../video_storyboard/src/history.js');
  const { ctx, finish, read } = serialHarness();
  const project = { ...normalize(sample), boardId: 'board' };
  const job = { boardId: 'board', id: 'paint', name: '海风', mode: 'image_to_image',
    refs: ['coast0'], editId: 'coast0', replace: true, input: { prompt: '浪花' } };
  service.enqueueImage(job, ctx);
  const merge = state => edit(state, { type: 'generated', jobs: read().jobs });
  const initial = historyFor(project);
  assert.equal(merge(initial).project, project);
  const urls = ['https://example.org/a.png', 'https://example.org/b.png'];
  await finish(job.id, { nodeType: 'end', output: { result: urls } });
  const result = merge(initial);
  assert.equal(result.project.assets.length, project.assets.length + 1);
  assert.equal(result.project.assets[0].url, urls[1]);
  assert.equal(result.project.assets.find(a => a.id === 'coast0').url, urls[0]);
  assert.equal(result.project.assets.find(a => a.id === 'coast0').imagePrompt, '浪花');
  assert.equal(result.project.clips, project.clips);
  assert.equal(merge(result).project, result.project);
  const undone = merge(edit(result, { type: 'undo' }));
  assert.equal(undone.project.assets.find(a => a.id === 'coast0').url, project.assets[0].url);
  assert.deepEqual(edit(undone, { type: 'redo' }).project, result.project);
  const reopened = { ...normalize(JSON.parse(JSON.stringify(result.project))), boardId: 'board' };
  assert.equal(merge(historyFor(reopened)).project, reopened);
  const newer = edit(initial, { type: 'replaceImage', id: 'coast0', image: { id: 'manual', url: 'https://example.org/new.png' } });
  const safe = merge(newer);
  assert.equal(safe.project.assets.find(a => a.id === 'coast0').url, 'https://example.org/new.png');
  assert.equal(safe.project.assets.length, project.assets.length + 2);
  for (const status of ['failed', 'cancelled']) {
    assert.equal(edit(initial, { type: 'generated', jobs: [{ ...read().jobs[0], status }] }).project, project);
  }
});

test('拖到片段只追加引用，首尾帧支持先放尾帧、补首帧和满位取消', () => {
  const project = normalize({ assets: sample.assets, clips: [
    { id: 'pair', duration: 5, sourceId: 'coast3', videoPrompt: { mode: 'frames2video' } },
    { id: 'auto', duration: 3, sourceId: 'coast0' },
  ] });
  const [a, b, c] = project.assets;
  const auto = appendReferences(project.clips, 'auto', [a, b, c]);
  assert.equal(auto[1].sourceId, 'coast0');
  assert.deepEqual(auto[1].videoPrompt.assetIds, [a.id, b.id, c.id]);
  assert.equal(appendReferences(auto, 'auto', [a]), auto);
  assert.equal(appendReferences(auto, 'pair', [{ id: 'v', type: 'video' }]), auto);
  const tail = appendReferences(auto, 'pair', [b], 1);
  const reopened = normalize(JSON.parse(JSON.stringify({ ...project, clips: tail })));
  assert.throws(() => generation(reopened.clips[0], reopened.assets), /补充首帧/);
  const full = appendReferences(reopened.clips, 'pair', [a]);
  assert.deepEqual(full[0].videoPrompt.assetIds, [a.id, b.id]);
  assert.equal(full[0].sourceId, 'coast3');
  assert.equal(generation(full[0], project.assets).input.mode, 'frames2video');
  assert.equal(appendReferences(full, 'pair', [c]), full);
  full[0].videoPrompt.prompt = '@[' + a.id + '] 到 @[' + b.id + ']';
  const replaced = appendReferences(full, 'pair', [c], 0);
  assert.deepEqual(replaced[0].videoPrompt.assetIds, [c.id, b.id]);
  assert.equal(replaced[0].videoPrompt.prompt, '@[' + c.id + '] 到 @[' + b.id + ']');
});

test('片段从 21 秒改为 10.5 秒，面板、单条和批量请求均使用 11 秒，剪辑保留小数', async () => {
  const { generationDuration, resize } = await import('../video_storyboard/src/model.js');
  const { prepareVideo } = await import('../video_storyboard/src/media.js');
  const { batchPlan, prepareBatch } = await import('../video_storyboard/src/batch.js');
  const { retimePrompts } = await import('../video_storyboard/src/shotTimes.js');
  const prompt = '镜头 6｜段内 0–21 秒｜原片 144.8–165.8 秒\n时长：21 秒。';
  const project = normalize({ clips: [
    { id: 'c6', start: 144.8, duration: 21, videoPrompt: { model: 'wanx3.0', duration: '21', prompt } },
    { id: 'c7', duration: 5, videoPrompt: { duration: '8', prompt: '远景' } },
  ] });
  const edited = structuredClone(project.clips);
  edited[0].videoPrompt.prompt = prompt.replace('时长：21', '时长：10.5');
  const retimed = retimePrompts(edited, new Map([['c6', prompt]]));
  for (const clips of [resize(project.clips, 0, 10.5), boundary(project.clips, 0, 'c6', -10.5), retimed]) {
    const [clip, next] = clips;
    assert.equal(clip.duration, 10.5);
    assert.equal(next.start, 155.3);
    assert.equal(generationDuration(next), '8');
    assert.equal(generationDuration(clip), '11');
    assert.equal((await prepareVideo(clip, [])).duration, '11');
    const rows = batchPlan({ ...project, clips }, ['c6'], { action: 'video' });
    const items = await prepareBatch(rows, [], () => {});
    assert.equal(items[0].video.input.duration, '11');
  }
  const both = boundary(project.clips, 0, null, -10.5);
  assert.deepEqual(both.map(generationDuration), ['11', '16']);
});

test('重开旧分镜修复残留秒数，重新手动设置后可保留，恢复自动按剪辑时长取整', async () => {
  const { generationDuration } = await import('../video_storyboard/src/model.js');
  const raw = { clips: [{ duration: 10.5, videoPrompt: {
    model: 'wanx3.0', duration: '21', prompt: '镜头 6｜段内 0–10.5 秒｜原片 144.8–155.3 秒\n时长：10.5 秒。' } }] };
  const project = normalize(raw);
  const clip = project.clips[0];
  assert.equal(generationDuration(clip), '11');
  clip.videoPrompt = editVideoForm(clip.videoPrompt, { duration: '15' }, []);
  const reopened = normalize(JSON.parse(JSON.stringify(project))).clips[0];
  assert.equal(generationDuration(reopened), '15');
  reopened.videoPrompt = editVideoForm(reopened.videoPrompt, { duration: '' }, []);
  assert.equal(generationDuration(reopened), '11');
  assert.equal(generationDuration({ ...reopened, duration: 0.5 }), '2');
  assert.equal(generationDuration({ ...reopened, duration: 31 }), '30');
});

test('生成时长支持 2 到 45 秒的整数，重开后按原值提交且不改变剪辑时长', () => {
  const board = duration => normalize({ clips: [{ duration: 6, videoPrompt: { duration, model: 'wanx3.0' } }] });
  for (const duration of [2, 3, 11, 30, 45, '']) {
    const project = normalize(JSON.parse(JSON.stringify(board(duration))));
    const clip = project.clips[0];
    assert.equal(clip.duration, 6);
    assert.equal(generation(clip, []).input.duration, String(duration || 6));
  }
  for (const duration of [1, 2.5, 46]) assert.throws(() => board(duration), /duration/);
});

test('项目压缩包按引用过滤画面、参考图和配乐，重名映射到实际文件且不写入宿主鉴权地址', async t => {
  const { archiveAssets, downloadAssets } = await import('../video_storyboard/src/media.js');
  const project = normalize({ title: '夜景', assets: [
    { id: 'movie', name: '成片', url: '/tmp/shot.mp4', type: 'video' },
    ...['a', 'b', 'unused'].map(id => ({ id, name: '场景', url: 'data:image/png;base64,AA==' })),
  ], clips: [{ duration: 3, sourceId: 'movie', videoPrompt: { assetIds: ['a', 'b'] } },
    { duration: 2, sourceId: 'a' }], music: { name: '配乐', url: 'data:audio/mpeg;base64,AA==' } });
  const prev = globalThis.window;
  t.after(() => { if (prev === undefined) delete globalThis.window; else globalThis.window = prev; });
  const zips = [];
  globalThis.window = { AgentSpaces: {
    localFileUrl: () => 'data:video/mp4,private-runtime-token',
    async downloadZip(files, name) {
      const json = await (await fetch(files.at(-1).url)).text();
      assert.ok(!json.includes('private-runtime-token'));
      assert.equal(name, '夜景.zip');
      assert.equal(files.at(-1).filename, 'project.json');
      const snapshot = JSON.parse(json);
      assert.deepEqual(snapshot.assets.map(a => a.archivePath), files.slice(0, -1).map(f => f.filename));
      zips.push(snapshot);
    },
  } };
  for (const only of [true, false]) await downloadAssets(archiveAssets(project, only), () => {}, project.title, project);
  assert.deepEqual(zips[0].assets.map(a => a.archivePath), ['assets/成片.mp4', 'assets/场景.png', 'assets/场景-2.png', 'assets/配乐.mp3']);
  assert.equal(zips[0].music.id, project.music.id);
  assert.equal(zips[0].assets[0].url, '/tmp/shot.mp4');
  assert.deepEqual(normalize(zips[0]).clips, project.clips);
  assert.deepEqual(normalize(zips[1]), project);
  assert.equal(project.assets[0].archivePath, undefined);
  const empty = normalize({ title: '夜景', clips: [{ duration: 1 }] });
  await downloadAssets([], () => {}, empty.title, empty);
  assert.deepEqual(zips[2].assets, []);
});

function diskQueue(t) {
  const q = harness();
  const root = q.ctx.projectDir = mkdtempSync(join(tmpdir(), '分镜生成-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const wait = async (id, status = 'completed') => {
    for (let i = 0; i < 300; i++) {
      const job = q.read().jobs.find(j => j.id === id);
      if (job.status === status) return job;
      if (job.status === 'failed') assert.fail(job.error);
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail(id + ' 未到达 ' + status);
  };
  return { ...q, wait, folder: join(root, 'data', 'storyboards', 'board', 'assets') };
}

test('缩略图从原文件推导，兼容跨项目、换图、上传和旧版生成链接，普通外链和音频走原件', async t => {
  const { thumbnailSource } = await import('../video_storyboard/src/sample.js');
  const previous = globalThis.window;
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  globalThis.window = { AgentSpaces: { dataFileUrl: path => 'preview:' + path } };
  const image = { id: 'old', type: 'image', url: 'E:\\app\\data\\storyboards\\a\\assets\\image-new-0.jpg' };
  const video = { type: 'video', url: '/app/data/storyboards/b/assets/video-1.mp4' };
  assert.equal(thumbnailSource(image), 'preview:storyboards/a/thumbnails/image-new-0.webp');
  assert.equal(thumbnailSource(video), 'preview:storyboards/b/thumbnails/video-1.webp');
  assert.equal(thumbnailSource({ ...video, uploadedClipId: 'clip' }), 'preview:storyboards/b/thumbnails/video-1.webp');
  const legacy = { ...image, generated: true, url: 'https://example.org/image.jpg' };
  assert.equal(thumbnailSource(legacy, 'a'), 'preview:storyboards/a/thumbnails/old.webp');
  assert.equal(thumbnailSource({ ...legacy, boardId: 'b' }, 'a'), 'preview:storyboards/b/thumbnails/old.webp');
  assert.equal(thumbnailSource({ ...video, id: 'up', url: 'http://localhost/static/uploads/1.mp4' }, 'a'),
    'preview:storyboards/a/thumbnails/up.webp');
  assert.equal(thumbnailSource({ ...legacy, id: '../other' }, 'a'), undefined);
  assert.equal(thumbnailSource(legacy, '../other'), undefined);
  assert.equal(thumbnailSource({ ...legacy, generated: false }, 'a'), undefined);
  assert.equal(thumbnailSource({ ...image, url: 'https://example.org/data/storyboards/a/assets/image-new-0.jpg' }), undefined);
  assert.equal(thumbnailSource({ type: 'audio', url: '/app/data/storyboards/b/assets/audio-1.wav' }), undefined);
  assert.equal(thumbnailSource({ ...video, url: '/other/video-1.mp4' }), undefined);
});

test('整板按片段显示进度，完成即可生成视频，无需拆分，设置可关闭', async () => {
  const { generatedBoardClips } = await import('../video_storyboard/src/story.js');
  const { ctx } = harness();
  assert.equal(service.videoQueue(null, ctx).requireStoryboard, true);
  service.saveSettings({ concurrency: null, requireStoryboard: false }, ctx);
  assert.equal(service.videoQueue(null, ctx).requireStoryboard, false);
  const project = { boardId: 'p', clips: [{ id: 'c' }] };
  const job = { id: 'grid', boardId: 'p', kind: 'image', story: { clipId: 'c', type: 'grid' }, status: 'running' };
  assert.equal(timelineJobs([job]).get('c'), job);
  assert.equal(generatedBoardClips(project, [job]).size, 0);
  const done = { ...job, status: 'completed', images: [{ id: 'board' }] };
  assert.deepEqual([...generatedBoardClips(project, [done])], ['c']);
  assert.equal(generatedBoardClips(project, [{ ...done, boardId: 'other' }, { ...done, story: { type: 'cell', clipId: 'c' } }]).size, 0);
  assert.equal(timelineJobs([done]).size, 0);
});

test('批量故事板后台拆分并采用缺图格，保留整板、已锁定格及提交后修改的剧本', async t => {
  const sharp = await import('sharp').then(m => m.default).catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
  if (!sharp) return t.skip('需要宿主 sharp');
  const { gridPlan } = await import('../video_storyboard/src/batch.js');
  const { fixedStory, layoutFor } = await import('../video_storyboard/src/story.js');
  const q = diskQueue(t);
  const prompt = [0, 1, 2].map(i => '镜头 ' + (i + 1) + '｜段内 ' + i + '–' + (i + 1) + ' 秒｜原片 ' + i + '–' + (i + 1) + ' 秒\n画面：山').join('\n');
  const project = { ...normalize({ clips: [{ id: 'c', duration: 3, prompt }] }), boardId: 'board' };
  const clip = project.clips[0];
  const board = clip.storyboard = fixedStory(clip, project);
  const { targets } = gridPlan(project, clip, []);
  assert.equal(targets.length, 3);
  const story = { clipId: 'c', type: 'grid', autoSplit: true, targets, script: prompt, cells: board.cells,
    layout: layoutFor(board.cells, board.ratio), revision: board.revision };
  const input = { prompt: '山', images: ['https://example.org/base.png'] };
  service.enqueueBatch({ batchId: 'grid', boardId: 'board', items: [
    { clip: 'c', name: '片段 01', image: { mode: 'image_to_image', story, input } },
  ] }, q.ctx);
  const png = await sharp({ create: { width: 301, height: 100, channels: 3, background: '#ffeeaa' } }).png().toBuffer();
  await q.finish('grid-0-image', endStep(['data:image/png;base64,' + png.toString('base64')]));
  const job = await q.wait('grid-0-image');
  assert.deepEqual(job.tiles.map(t => t.resolution), ['100x100','101x100','100x100']);
  assert.equal(job.images.length, 1);
  board.cells[1].locked = true;
  const next = mergeGenerated(project, [job]);
  assert.deepEqual(next.clips[0].storyboard.cells.map(c => c.selected), [job.tiles[0].id, '', job.tiles[2].id]);
  assert.equal(next.clips[0].shotImages.length, 2);
  assert.equal(mergeGenerated(next, [job]), next);
  clip.videoPrompt.prompt += '已修改';
  assert.equal(mergeGenerated(project, [job]).clips, project.clips);
});

test('后台为多张生成图片保存等比 WebP，保留原始尺寸和透明通道', async t => {
  const sharp = await import('sharp').then(m => m.default).catch(error => {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  });
  if (!sharp) return t.skip('需要宿主 sharp');
  const q = diskQueue(t);
  const png = await sharp({ create: { width: 600, height: 1200, channels: 4, background: '#55aa8880' } }).png().toBuffer();
  const url = 'data:image/png;base64,' + png.toString('base64');
  service.enqueueImage({ boardId: 'board', id: 'poster', mode: 'text_to_image', input: { prompt: '海岸' } }, q.ctx);
  await q.finish('poster', endStep([url, url]));
  const { images } = await q.wait('poster');
  assert.equal(images.length, 2);
  for (const asset of images) {
    assert.deepEqual(readFileSync(asset.url), png);
    assert.equal(asset.resolution, '600x1200');
    const info = await sharp(readFileSync(join(q.folder, '..', 'thumbnails', asset.id + '.webp'))).metadata();
    assert.deepEqual([info.format, info.width, info.height, info.hasAlpha], ['webp', 240, 480, true]);
  }
  assert.equal(q.calls.length, 1);
});

test('视频生成后提取首帧，缩略图不改变原件时长和分辨率', async t => {
  const command = (name, args) => spawnSync(name, args, { windowsHide: true, timeout: 10000 });
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg', ffprobe = process.env.FFPROBE_PATH || 'ffprobe';
  if (command(ffmpeg, ['-version']).status !== 0 || command(ffprobe, ['-version']).status !== 0 ||
    !command(ffmpeg, ['-encoders']).stdout?.includes('libwebp')) return t.skip('需要 FFmpeg、libwebp 和 ffprobe');
  const q = diskQueue(t);
  const file = join(q.ctx.projectDir, 'test.mp4');
  const made = command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=960x540:d=0.8', '-c:v', 'mpeg4', file]);
  assert.equal(made.status, 0, made.stderr.toString());
  q.enqueue('movie');
  await q.finish('movie', endStep('data:video/mp4;base64,' + readFileSync(file, 'base64')));
  const { video } = await q.wait('movie');
  assert.deepEqual(readFileSync(video.url), readFileSync(file));
  assert.equal(video.resolution, '960x540');
  assert.equal(video.duration, 0.8);
  const path = join(q.folder, '..', 'thumbnails', video.id + '.webp');
  const info = command(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_name,width,height', '-of', 'json', path]);
  assert.deepEqual(JSON.parse(info.stdout).streams[0], { codec_name: 'webp', width: 480, height: 270 });
});

test('后台先保存生成图片，再以本地路径启动视频，音视频落盘后跨 SQLite 重开复用', async t => {
  const q = diskQueue(t);
  const { prepareVideo } = await import('../video_storyboard/src/media.js');
  const { source } = await import('../video_storyboard/src/sample.js');
  const input = { prompt: '测试', images: [], duration: '5' };
  service.enqueueBatch({ boardId: 'board', batchId: 'gen', items: [{ clip: 'clip', name: '片段',
    image: { mode: 'text_to_image', input: { prompt: '海岸', aspect: '3:4' } }, video: { input } }] }, q.ctx);
  await q.finish('gen-0-image', endStep(['data:image/png;base64,QUJD', 'data:image/jpeg;base64,REVG']));
  const image = await q.wait('gen-0-image');
  assert.equal(image.settings.aspect, '3:4');
  assert.equal(image.input, undefined);
  const paths = image.images.map(a => a.url);
  assert.deepEqual(paths, [join(q.folder, 'image-gen-0-image-0.png'), join(q.folder, 'image-gen-0-image-1.jpg')]);
  assert.deepEqual(paths.map(p => readFileSync(p, 'utf8')), ['ABC', 'DEF']);
  assert.deepEqual(q.calls[1].input.images, paths);
  await q.finish('gen-0-video', endStep('data:video/mp4;base64,R0hJ'));
  const { video } = await q.wait('gen-0-video');
  assert.equal(readFileSync(video.url, 'utf8'), 'GHI');
  service.enqueueAudio({ id: 'sound', boardId: 'board', name: '声音',
    input: { prompt: '测试', plugin: 'libtv', model: 'seed-audio-1.5', voiceId: 'sample' } }, q.ctx);
  await q.finish('sound', endStep('data:audio/wav;base64,SktM'));
  const { audio, settings } = await q.wait('sound');
  assert.deepEqual(settings, { plugin: 'libtv', voiceId: 'sample' });
  assert.equal(readFileSync(audio.url, 'utf8'), 'JKL');
  const store = await storageFixture(t);
  await store.start(false);
  const old = { ...image.images[0], url: 'https://example.org/expired.png' };
  const project = { ...normalize({ assets: [old], clips: [{ id: 'clip', duration: 5, prompt: '测试' }] }), boardId: 'board' };
  const merged = mergeGenerated(project, q.read().jobs);
  await store.save({ ...merged, music: audio });
  const saved = await store.open('board');
  assert.equal(saved.music.url, audio.url);
  assert.equal(saved.assets.find(a => a.id === old.id).url, paths[0]);
  const prev = globalThis.window;
  t.after(() => { if (prev === undefined) delete globalThis.window; else globalThis.window = prev; });
  globalThis.window = { AgentSpaces: { localFileUrl: path => 'runtime-token:' + path } };
  assert.equal(source(audio.url), 'runtime-token:' + audio.url);
  const { clips, assets } = normalize({ assets: saved.assets, clips: [{ duration: 5,
    videoPrompt: { prompt: '测试', assetIds: [old.id, audio.id, video.id] } }] });
  const next = await prepareVideo(clips[0], assets);
  assert.deepEqual([next.images, next.audios, next.videos], [[paths[0]], [audio.url], [video.url]]);
  assert.doesNotMatch(JSON.stringify(saved), /expired|runtime-token/);
});

test('服务热重载不打断下载，限流和断流自动退避重试，不重复调用工作流', async t => {
  const { createServer } = await import('node:http');
  const { readdirSync } = await import('node:fs');
  const { default: reloaded } = await import('../video_storyboard/src/services/queue.js?reload');
  const q = diskQueue(t);
  let requests = 0;
  const server = createServer((_, res) => {
    const revision = q.read().revision;
    reloaded.videoQueue({}, q.ctx);
    assert.equal(q.read().revision, revision);
    if (++requests === 1) return res.writeHead(429, { 'Retry-After': '0' }).end();
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': 5 });
    if (requests === 2) return res.write('vi', () => res.destroy());
    res.end('video');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  q.enqueue('reload');
  await q.finish('reload', endStep('http://127.0.0.1:' + server.address().port + '/video'));
  const job = await q.wait('reload');
  assert.equal(requests, 3);
  assert.equal(q.calls.length, 1);
  assert.deepEqual(readdirSync(q.folder), ['video-reload.mp4']);
  assert.equal(readFileSync(job.video.url, 'utf8'), 'video');
});

test('重启后自动恢复在途和旧版误报中断的保存任务，复用已改名的本地原件', async t => {
  const { mkdirSync } = await import('node:fs');
  const q = diskQueue(t);
  mkdirSync(q.folder, { recursive: true });
  writeFileSync(join(q.folder, 'audio-saved.wav'), 'saved');
  const jobs = ['saved', 'remote'].map(id => ({
    id, kind: 'audio', boardId: 'board', input: { model: 'test' },
    ...(id === 'saved' ? { status: 'failed', error: '保存中断，重试仅下载已生成的素材', failedAt: 1 } : { status: 'running' }),
    pendingSave: { status: 'completed', audio: { id: 'audio-' + id, type: 'audio',
      url: id === 'saved' ? 'https://expired.invalid/file' : 'data:audio/wav;base64,YXVkaW8=' } },
  }));
  q.ctx.writeConfig('generation-queue.json', { revision: 1, jobs });
  service.videoQueue({}, q.ctx);
  const saved = await q.wait('saved');
  assert.equal(readFileSync(saved.audio.url, 'utf8'), 'saved');
  assert.equal(saved.error, undefined);
  assert.equal(saved.failedAt, undefined);
  assert.equal(readFileSync((await q.wait('remote')).audio.url, 'utf8'), 'audio');
  assert.equal(q.calls.length, 0);
});

test('下载期间轮询不误判重启，拒绝失效页面，重试只下载且忽略回执金额', async t => {
  const { createServer } = await import('node:http');
  const { readdirSync } = await import('node:fs');
  const q = diskQueue(t);
  let requests = 0;
  const server = createServer((_, res) => {
    assert.equal(service.videoQueue({}, q.ctx).jobs[0].status, 'running');
    res.setHeader('Content-Type', ++requests === 1 ? 'text/html' : 'video/mp4');
    res.end(requests === 1 ? 'invalid' : 'video');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  q.enqueue('clip');
  await q.finish('clip', [{ nodeType: 'libtv_generate_video', output: { creditsUsed: 12 } },
    endStep('http://127.0.0.1:' + server.address().port + '/file?token=temp')]);
  assert.match((await q.wait('clip', 'failed')).error, /重试仅下载/);
  assert.deepEqual(readdirSync(q.folder), []);
  q.control('retry', 'clip');
  const job = await q.wait('clip');
  assert.equal(q.calls.length, 1);
  assert.equal(requests, 2);
  assert.equal(job.usage.cost, undefined);
  assert.equal(job.video.videoTask.remoteUrl, 'http://127.0.0.1:' + server.address().port + '/file');
  assert.deepEqual(readdirSync(q.folder), ['video-clip.mp4']);
  assert.doesNotMatch(JSON.stringify(job), /token=temp|pendingSave/);
});

test('视频失败展示 LibTV 下载错误，忽略未执行分支', async () => {
  const q = harness();
  q.enqueue('fail');
  const message = 'image reference 1 (download): socket hang up';
  await q.finish('fail', [{ status: 'skipped', error: 'Inactive branch' },
    { nodeId: 'node_1794936170449_a961b1', output: { success: false, message } }, endStep([])]);
  assert.equal(q.read().jobs[0].error, message);
});

test('生成弹窗只核对当前片段或重生成素材，首次生成和已完成视频可直接提交', () => {
  const job = { id: 'j', clip: 'a', kind: 'video', status: 'failed', input: { plugin: 'libtv' },
    videoTask: { executionId: 'original' } };
  const regen = { ...job, id: 'r', clip: undefined, regenerateId: 'asset' };
  const records = [job, { ...job, id: 'edit', edit: {} }, { ...job, id: 'image', kind: 'image' }, regen];
  assert.equal(videoDialogJob(records, { id: 'a' }), job);
  assert.equal(videoDialogJob(records, { regenerateId: 'asset' }), regen);
  assert.deepEqual(videoSubmitState(videoDialogJob(records, { id: 'b' })), {});
  assert.deepEqual(videoSubmitState(videoDialogJob([...records, { ...job, status: 'completed' }], { id: 'a' })), {});
  assert.deepEqual(videoSubmitState({ ...job, videoTask: { status: 'not_submitted' } }), {});
  assert.deepEqual(videoSubmitState({ ...job, input: { plugin: 'other' } }), {});
  assert.match(videoSubmitState({ ...job, videoTask: null }).label, /队列中回查/);
  assert.match(videoSubmitState({ ...job, pendingSave: {} }).label, /重试保存/);
  assert.equal(videoSubmitState(job, { id: 'r' }).query, 'j');
  assert.equal(videoSubmitState(regen, { id: 'j' }).query, 'r');
  assert.match(videoSubmitState(job, { id: 'j', error: '网络错误' }).label, /回查失败/);
});

test('回查完成前禁用提交，原任务确认失败才允许重提，错配不能沿用失败状态', async () => {
  const q = harness();
  service.enqueueVideo({ id: 'v', clip: 'c', boardId: 'board', input: { plugin: 'libtv', prompt: 'test' } }, q.ctx);
  q.calls[0].onEvent({ type: 'workflow:accepted', executionId: 'original' });
  q.restart();
  service.videoQueue({}, q.ctx);
  const checked = { id: 'v' };
  const state = marker => videoSubmitState(q.read().jobs[0], marker);
  assert.deepEqual(state(), { query: 'v', label: '正在回查视频…' });
  const finish = (status, nodeName = '工作流生成视频-original') => q.finish('v', {
    nodeType: 'libtv_query_video', output: { success: true, task: { nodeName, status, progressPercent: 28 } },
  });
  q.control('query', 'v');
  assert.deepEqual(state(checked), { label: '正在回查视频…' });
  await finish('running');
  assert.deepEqual(state(checked), { label: '仍在生成（28%）' });
  q.control('query', 'v');
  await finish('failed');
  assert.equal(state(checked).label, undefined);
  assert.equal(state().query, 'v');
  q.control('query', 'v');
  await finish('failed', '其他节点');
  assert.match(state(checked).label, /暂未确认/);
  assert.match(state(checked).detail, /不符/);
  assert.ok(q.calls.slice(1).every(call => call.input.queryTask === 'original' && !call.input.prompt));
});

test('视频受理即保存执行 ID，重启和再次回查中断均保留原执行', () => {
  const q = harness();
  const executionId = '10000000-0000-4000-8000-000000000001';
  service.enqueueVideo({ id: 'v', clip: 'c', boardId: 'board', boardTitle: '海岸',
    input: { plugin: 'libtv', prompt: 'test' } }, q.ctx);
  q.calls[0].onEvent({ type: 'workflow:accepted', executionId });
  q.calls[0].onEvent({ type: 'node:start', executionId, nodeId: 'a' });
  assert.deepEqual(q.read().jobs[0].videoTask, { executionId, videoNodePrefix: '海岸-alice' });
  for (let i = 1; i <= 2; i++) {
    q.restart();
    const [job] = service.videoQueue({}, q.ctx).jobs;
    assert.equal(job.status, 'failed');
    assert.match(job.error, /回查视频/);
    q.control('query', 'v');
    assert.deepEqual(q.calls[i].input, { queryTask: executionId, projectUuid: '', videoNodePrefix: '海岸-alice' });
    assert.equal(q.calls[i].onEvent, undefined);
  }
});

test('旧视频手动回查仅传节点和画布，拒绝错配并保留更正入口', async () => {
  const q = harness();
  service.enqueueVideo({ id: 'v', clip: 'c', boardId: 'board', boardTitle: '海岸',
    input: { plugin: 'libtv', prompt: 'test' } }, q.ctx);
  q.restart();
  service.videoQueue({}, q.ctx);
  const lookup = queryTask => service.controlQueue({ boardId: 'board', ids: ['v'], action: 'query',
    replacement: { queryTask, projectUuid: 'https://www.libtv.com/canvas?spaceId=123&projectId=abc' } }, q.ctx);
  assert.throws(() => lookup(''), /执行 ID/);
  assert.throws(() => lookup('20261230112803855645225'), /执行 ID/);
  lookup('v-old');
  assert.deepEqual(q.calls[1].input, { queryTask: 'v-old', projectUuid: 'abc' });
  const reply = { nodeType: 'libtv_query_video', output: { success: true, urls: [url],
    task: { status: 'completed', projectUuid: 'abc', nodeKey: 'v-right', nodeName: '旧片' } } };
  await q.finish('v', reply);
  assert.match(q.read().jobs[0].error, /回查结果与原视频任务不符/);
  lookup('v-right');
  await q.finish('v', reply);
  assert.equal(q.read().jobs[0].video.videoTask.nodeKey, 'v-right');
  assert.equal(q.read().jobs[0].video.videoTask.executionId, undefined);
});

test('失败视频回查只传原执行和画布，进度未完成时保留原标识，取回后落盘', async t => {
  const { createServer } = await import('node:http');
  const server = createServer((_, res) => { res.setHeader('Content-Type', 'video/mp4'); res.end('movie'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const q = diskQueue(t);
  const executionId = '10000000-0000-4000-8000-000000000001';
  const task = { projectUuid: 'board123', taskId: '20261229165403806955225', nodeName: '工作流生成视频-' + executionId };
  const replies = [
    { executionId, steps: [{ nodeType: 'libtv_generate_video', output: { success: false, message: '写回失败', task } }] },
    ...['running', 'completed'].map(status => ({ executionId: 'query-' + status, steps: [
      { nodeType: 'libtv_query_video', output: { success: true, message: '仍在生成', task: { ...task, status, progressPercent: 85 },
        urls: ['http://127.0.0.1:' + server.address().port + '/movie.mp4'] } },
    ] })),
  ];
  const calls = [];
  q.ctx.runWorkflow = async (_, __, input) => { calls.push(input); return replies.shift(); };
  service.enqueueVideo({ id: 'video', boardId: 'board', clip: 'clip', name: '场景',
    input: { plugin: 'libtv', prompt: '提示词', model: 'happywan', duration: '5', images: ['ref.png'] } }, q.ctx);
  const original = await q.wait('video', 'failed');
  assert.equal(original.videoTask.executionId, executionId);
  q.control('query', 'video');
  assert.match((await q.wait('video', 'failed')).error, /85%/);
  q.control('query', 'video');
  const completed = await q.wait('video');
  assert.equal(completed.videoTask.executionId, executionId);
  assert.deepEqual(completed.video.videoTask, { ...task, executionId, plugin: 'libtv', workflowId: '5130958f-a78e-4c36-8f03-1f2f733b87d7',
    remoteUrl: 'http://127.0.0.1:' + server.address().port + '/movie.mp4' });
  assert.equal(readFileSync(completed.video.url, 'utf8'), 'movie');
  assert.deepEqual(calls.slice(1), Array(2).fill({ queryTask: executionId, projectUuid: 'board123' }));
  assert.throws(() => q.control('query', 'video'), /没有可回查/);
});

test('项目视频回查沿用原账号前缀和完整执行 ID，拒绝不同节点的结果', async () => {
  const q = harness();
  const executionId = '10000000-0000-4000-8000-000000000001';
  const task = { nodeName: '海岸-alice-10000000', projectUuid: 'canvas', taskId: '123' };
  const calls = [];
  q.ctx.runWorkflow = async (_, __, input) => {
    calls.push(input);
    if (!input.queryTask) return { executionId, steps: [
      { nodeType: 'libtv_generate_video', output: { success: false, task } },
    ] };
    const nodeName = calls.length === 2 ? '海岸-bob-10000000' : task.nodeName;
    return { steps: [{ nodeType: 'libtv_query_video', output: {
      success: true, task: { ...task, nodeName, status: 'completed' }, urls: [url],
    } }] };
  };
  service.enqueueVideo({ id: 'v', clip: 'c', boardId: 'board', boardTitle: '海岸',
    input: { plugin: 'libtv', prompt: 'test' } }, q.ctx);
  await new Promise(resolve => setImmediate(resolve));
  q.ctx.user = { id: 'bob', role: 'user' };
  q.control('query', 'v');
  await new Promise(resolve => setImmediate(resolve));
  assert.match(q.read().jobs[0].error, /回查结果与原视频任务不符/);
  q.control('query', 'v');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls.slice(1), Array(2).fill({ queryTask: executionId, projectUuid: 'canvas', videoNodePrefix: '海岸-alice' }));
  assert.equal(q.read().jobs[0].video.videoTask.nodeName, task.nodeName);
});

test('参考图下载失败时禁止回查未提交的任务', async () => {
  const q = harness();
  q.ctx.runWorkflow = async () => ({ executionId: 'local', steps: [{ nodeType: 'libtv_generate_video',
    output: { success: false, message: 'download failed', task: { status: 'not_submitted' } } }] });
  service.enqueueVideo({ id: 'failed', boardId: 'board', clip: 'clip', input: { plugin: 'libtv', prompt: 'test' } }, q.ctx);
  await new Promise(resolve => setImmediate(resolve));
  assert.throws(() => q.control('query', 'failed'), /没有可回查/);
});

test('各历史版本单独保存生成来源，重开和切换不依赖队列，上传成片不继承', async t => {
  const { clipVideoHistory } = await import('../video_storyboard/src/model.js');
  const q = harness();
  const store = await storageFixture(t);
  await store.start(false);
  const board = await store.create({ clips: [{ id: 'clip', duration: 5, prompt: '测试' }] });
  const origins = {};
  for (const id of ['first', 'second']) {
    const task = { nodeKey: 'v-' + id, taskId: '20261229174203532205225' + id, projectUuid: 'canvas-' + id,
      nodeName: '工作流生成视频-' + id };
    const remoteUrl = 'https://example.org/' + id + '.mp4';
    q.ctx.runWorkflow = async (_, workflowId) => {
      origins['video-' + id] = { ...task, workflowId, plugin: 'libtv', executionId: id, remoteUrl };
      return { executionId: id, steps: [{ nodeId: 'node_1794936170449_a961b1', nodeType: 'libtv_generate_video',
        output: { success: true, urls: [remoteUrl + '?token=private#temporary'], task: { ...task, status: 'completed', secret: 'private' } } }] };
    };
    service.enqueueVideo({ id, boardId: board.boardId, clip: 'clip', name: '片段',
      sourceId: id === 'first' ? '' : 'video-first', input: { plugin: 'libtv', duration: '5', prompt: 'test' } }, q.ctx);
    await new Promise(resolve => setImmediate(resolve));
  }
  const jobs = q.read().jobs;
  for (const job of jobs) {
    assert.deepEqual(job.video.videoTask, origins[job.video.id]);
    job.video.url = 'https://example.org/local-' + job.id + '.mp4';
  }
  const merged = mergeGenerated(board, jobs);
  assert.equal(merged.clips[0].sourceId, 'video-second');
  await store.save({ ...merged, assets: [...merged.assets, { ...merged.assets[0], id: 'upload', generated: false, uploadedClipId: 'clip' }] });
  for (const sourceId of ['video-first', 'video-second']) {
    const p = await store.open(board.boardId);
    assert.equal(mergeGenerated(p, []), p);
    const history = clipVideoHistory(p.assets, 'clip');
    assert.equal(history.length, 3);
    for (const asset of history) assert.deepEqual(asset.videoTask, origins[asset.id]);
    await store.save({ ...p, clips: [{ ...p.clips[0], sourceId }] });
  }
});

test('补齐已有视频来源只按素材 ID 匹配，保留已知值并拒绝混入另一任务', () => {
  const asset = { type: 'video', id: 'movie', url, generated: true, generatedClipId: 'clip', videoTask: { executionId: 'original' } };
  const board = { ...normalize({ clips: [{ id: 'clip', duration: 3 }], assets: [asset] }), boardId: 'board' };
  const job = { status: 'completed', boardId: 'board', clip: 'clip', video: { ...asset, videoTask: undefined },
    videoTask: { executionId: 'original', taskId: '12345', projectUuid: 'canvas', loading: false } };
  const merged = mergeGenerated(board, [job]);
  assert.deepEqual(merged.assets[0].videoTask, { executionId: 'original', taskId: '12345', projectUuid: 'canvas' });
  assert.equal(merged.clips[0].sourceId, '');
  assert.equal(mergeGenerated(merged, [job]), merged);
  assert.equal(mergeGenerated(merged, [{ ...job, videoTask: { executionId: 'other', nodeKey: 'v-other' } }]), merged);
});

test('历史视频只跳转该版本的 LibTV 画布和原执行快照，缺失标识时分别降级', async () => {
  const { videoHistoryLinks } = await import('../video_storyboard/src/libtv.js');
  const asset = { type: 'video', generated: true };
  const links = videoTask => videoHistoryLinks({ ...asset, videoTask });
  const task = { plugin: 'libtv', workflowId: 'wf-1', executionId: 'run-1', projectUuid: 'canvas1' };
  const canvas = 'https://www.liblib.tv/canvas?projectId=canvas1';
  const execution = '/workflows/wf-1?executionLogId=run-1&preview=1';
  assert.deepEqual(links(task), { canvas, execution });
  assert.deepEqual(links({ ...task, projectUuid: 'canvas2', executionId: 'run-2' }), {
    canvas: 'https://www.liblib.tv/canvas?projectId=canvas2', execution: '/workflows/wf-1?executionLogId=run-2&preview=1' });
  assert.deepEqual(links({ ...task, projectUuid: undefined }), { execution });
  assert.deepEqual(links({ ...task, executionId: undefined }), { canvas });
  assert.deepEqual(links({ ...task, plugin: 'other' }), { execution });
  assert.deepEqual(links({ ...task, projectUuid: 'abc&x=1', workflowId: '../admin' }), {});
  assert.deepEqual(links({ ...task, executionId: 'id#override' }), { canvas });
  assert.deepEqual(videoHistoryLinks({ ...asset, uploadedClipId: 'clip', videoTask: task }), {});
  assert.deepEqual(links(undefined), {});
});

test('跟随播放按镜头覆盖完整段落，保留空行并跳过开头人物说明', async () => {
  const { playbackBlocks } = await import('../video_storyboard/src/shotTimes.js');
  const text = '人物说明\n镜头 3｜段内 0–1.5 秒｜原片 10–11.5 秒\n画面：甲\n\n时长：1.5 秒\n镜头4 | 段内1.5-3秒 | 原片11.5—13秒\n画面：乙';
  assert.deepEqual(playbackBlocks(text), [
    { start: 0, end: 1.5, first: 2, last: 5 },
    { start: 1.5, end: 3, first: 6, last: 7 },
  ]);
  assert.deepEqual(playbackBlocks('自由提示词\n第二行'), [{ start: 0, end: Infinity, first: 1, last: 2 }]);
});


test('新版 FFmpeg 直读项目视频和音频，只暂存字幕及静帧，旧版仍按文件去重暂存', async t => {
  const { enqueueExport } = await import('../video_storyboard/src/ffmpeg.js');
  const prev = globalThis.window;
  t.after(() => { if (prev === undefined) delete globalThis.window; else globalThis.window = prev; });
  const project = { title: '测试', boardId: 'a', resolution: '320x180' };
  const asset = { type: 'video', url: 'E:\\项目\\data\\storyboards\\a\\assets\\video-1.mp4' };
  const music = { type: 'audio', url: '/项目/data/storyboards/a/assets/audio-1.wav' };
  const clips = [{ start: 0, duration: 1, asset, offset: .2, subtitle: '字幕' },
    { start: 1, duration: 1, asset }, { start: 2, duration: 1 }];
  const saved = [], reads = [];
  let direct = true, task, lists = 0;
  globalThis.window = { AgentSpaces: {
    localFileUrl(url) { reads.push(url); return 'data:application/octet-stream;base64,QUJD'; },
    async saveDataFile(name) { saved.push(name); },
    async executePluginTool(plugin, tool, args) {
      if (args.operation === 'list') { lists++; return { supportsRange: true, supportsCrop: direct, supportsProjectAssets: direct }; }
      task = args;
      return { success: true, jobs: [] };
    },
  } };
  const submit = () => enqueueExport(project, clips, music, async () => new Blob(), () => {}, new AbortController().signal);
  await submit();
  assert.equal(lists, 1);
  assert.deepEqual(reads, []);
  assert.deepEqual(saved, [task.clips[0].overlay, task.clips[2].path].map(name => 'video-output/' + name));
  assert.equal(task.clips[0].path, 'storyboards/a/assets/video-1.mp4');
  assert.equal(task.clips[0].offset, .2);
  assert.equal(task.music, 'storyboards/a/assets/audio-1.wav');
  assert.equal(task.clips[0].crop, undefined);
  project.frameFit = 'cover';
  await submit();
  assert.deepEqual(task.clips.map(c => c.crop), [true, true, undefined]);
  direct = false;
  await assert.rejects(submit(), /裁剪填充需要 FFmpeg/);
  project.frameFit = 'contain';
  await submit();
  assert.deepEqual(reads, [asset.url, music.url]);
  assert.match(task.clips[0].path, /^tmp-.*\.media$/);
  assert.equal(task.clips[0].path, task.clips[1].path);
  direct = true;
  project.boardId = 'other';
  await submit();
  assert.deepEqual(reads, [asset.url, music.url, asset.url, music.url]);
});

test('播放器只通知时间变更，暂停定位和退出项目后释放订阅', async () => {
  const { playbackClock } = await import('../video_storyboard/src/timelineScroll.js');
  const clock = playbackClock(3);
  const events = [];
  const unsubscribe = clock.subscribe(() => events.push(clock.getTime()));
  clock.setTime(3);
  clock.setTime(4);
  clock.setTime(0);
  unsubscribe();
  clock.setTime(2);
  assert.deepEqual(events, [4, 0]);
  assert.equal(clock.getTime(), 2);
});

test('播放定位与线性查找结果一致，覆盖空档、相邻边界和片尾', async () => {
  const { clipIndexAt } = await import('../video_storyboard/src/model.js');
  const clips = [{ start: .1, duration: .2 }, { start: .3, duration: .2 }, { start: 2, duration: 3 }];
  for (const t of [0, .1, .2999, .3, .5, .9, 2, 4.999, 5, 6]) {
    assert.equal(clipIndexAt(clips, t), clips.findIndex(c => t >= c.start && t < end(c)));
  }
  assert.equal(clipIndexAt([], 0), -1);
});

test('万段时间线只渲染窗口及缓冲区，保留拖动片段和跨窗长片段', async () => {
  const { timelineWindow } = await import('../video_storyboard/src/timelineScroll.js');
  const clips = Array.from({ length: 10000 }, (_, i) => ({ start: i * 5, duration: 5 }));
  for (const page of [0, 1, 250, 1998]) {
    const { indices, left, right } = timelineWindow(clips, 600, 12, page, 10);
    assert(indices.length <= 26);
    assert(indices.includes(10));
    const wanted = clips.map((_, i) => i).filter(i => i === 10 || (i + 1) * 60 > left && i * 60 < right);
    assert.deepEqual(indices, wanted);
  }
  const gap = [{ start: 0, duration: 90 }, { start: 300, duration: 10 }];
  assert.deepEqual(timelineWindow(gap, 600, 12, 4).indices, [0]);
  assert.deepEqual(timelineWindow(gap, 600, 12, 6).indices, []);
  assert.deepEqual(timelineWindow(gap, 600, 12, 2, 1).indices, [0, 1]);
});

test('素材索引保持 ID 优先、同名取首份和混合引用排序', () => {
  const project = normalize({
    assets: [{ id: 'bg', name: '海', url: 'sample:1' }, { id: 'b', name: '海', url: 'sample:2' },
      { id: '海', name: '原片', url }, { id: 'c', name: '云', url: 'sample:0' }, { id: 'd', name: '云', url: 'sample:3' }],
    clips: [{ duration: 5, sourceId: '海', assetIds: ['原片', '云'], prompt: '{{Mixed 1}} {{Mixed 2}} @[云] @[未知]' }],
  });
  assert.equal(project.clips[0].sourceId, '海');
  assert.deepEqual(project.clips[0].videoPrompt.assetIds, ['海', 'c']);
  assert.equal(project.clips[0].videoPrompt.prompt, '@[c] @[海] @[c] @[未知]');
});

test('滚出时间线后跳过未开始的抽帧，共享同一视频的可见片段仍能加载', async () => {
  const { filmstripStore } = await import('../video_storyboard/src/filmstrip.js');
  let reads = 0;
  const load = filmstripStore({ db: () => {
    reads++;
    throw Error('进入缓存读取');
  } });
  const asset = { type: 'video', url };
  let live = true;
  const pending = load('board', asset, () => live);
  live = false;
  await pending;
  assert.equal(reads, 0);
  const a = load('board', asset, () => false);
  const b = load('board', asset, () => true);
  assert.equal(a, b);
  await assert.rejects(b, /进入缓存读取/);
  assert.equal(reads, 1);
});

test('预览同一句字幕复用换行，字幕内容或画布尺寸变化才重新测量', async () => {
  const { preview } = await import('../video_storyboard/src/media.js');
  const cache = { ticket: 0 };
  let measures = 0, frames = 0;
  const ctx = {
    fillRect() { frames++; }, strokeText() {}, fillText() {},
    measureText(text) { measures++; return { width: text.length * 10 }; },
  };
  const canvas = { width: 100, height: 50, getContext: () => ctx };
  const render = text => preview(canvas, null, 0, text, true, cache);
  await render('初稿');
  await render('初稿');
  assert.equal(measures, 2);
  await render('修改');
  canvas.height = 75;
  await render('修改');
  canvas.width = 75;
  await render('修改');
  assert.equal(measures, 8);
  assert.equal(frames, 5);
});

test('队列进度不重建撤销历史，素材库不同的历史快照仍会收到生成结果', async () => {
  const { edit, historyFor } = await import('../video_storyboard/src/history.js');
  const project = { ...normalize(sample), boardId: 'board' };
  let state = edit(historyFor(project), { type: 'edit', patch: { clips: project.clips.slice(0, 2) } });
  const job = { boardId: 'board', status: 'running', clip: 'shot0', sourceId: 'coast0' };
  assert.equal(edit(state, { type: 'generated', jobs: [job] }), state);
  const video = { id: 'v', url, type: 'video', generated: true, generatedClipId: 'shot0' };
  state = edit(state, { type: 'edit', patch: { assets: [...project.assets, video] } });
  const updated = edit(state, { type: 'generated', jobs: [{ ...job, video, status: 'completed' }] });
  assert.equal(updated.project, state.project);
  assert(updated.past.every(p => p.assets.some(a => a.id === video.id) && p.clips[0].sourceId === video.id));
});

test('片段 Mark 和修改前的普通视频在项目重开后保留，历史不跨片段', async () => {
  const { clipVideoHistory } = await import('../video_storyboard/src/model.js');
  const mark = { color: '#be5533', note: '调亮' };
  const project = normalize({ assets: [{ id: 'src', url }, { id: 'merged', url, uploadedClipId: 'a', editSourceId: 'src', generatedAt: 20 }],
    clips: [{ id: 'a', duration: 5, sourceId: 'merged', mark }, { id: 'b', duration: 5, mark: { color: 'invalid' } }] });
  const reopened = normalize(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(reopened.clips[0].mark, mark);
  assert.equal(reopened.clips[1].mark, undefined);
  assert.deepEqual(clipVideoHistory(reopened.assets, 'a').map(a => a.id), ['merged', 'src']);
  assert.deepEqual(clipVideoHistory(reopened.assets, 'b'), []);
});

test('视频编辑按模型取整生成秒数，合并仅替换选区并恢复原片偏移', async () => {
  const { editRequest, editSegments } = await import('../video_storyboard/src/clipEdit.js');
  const { clips: [clip], assets } = normalize({ assets: [{ id: 'src', url }], clips: [{ id: 'a', duration: 6, sourceId: 'src' }] });
  const edit = { start: 1.25, stop: 3.6, duration: 6, model: 'star-video2.5', note: '调亮' };
  const { input, refs } = generation(editRequest(clip, edit), assets);
  assert.equal(input.duration, '4');
  assert.equal(input.model, edit.model);
  assert.match(input.prompt, /Mixed 1.*第 0 秒.*2.35 秒.*调亮/);
  assert.deepEqual(refs, assets);
  const job = { clip: 'a', sourceId: 'src', edit, video: { id: 'out' } };
  const parts = editSegments(clip, assets[0], job);
  assert.deepEqual(parts.map(c => [c.asset.id, c.start, c.duration, c.offset || 0]),
    [['src', 0, 1.25, 0], ['out', 1.25, 2.35, 0], ['src', 3.6, 2.4, 3.6]]);
  assert.equal(editSegments(clip, assets[0], { ...job, edit: { ...edit, start: 0, stop: 6 } }).length, 1);
  assert.throws(() => editSegments({ ...clip, duration: 4 }, assets[0], job), /时长/);
  assert.throws(() => editRequest(clip, { ...edit, start: 5 }), /有效区间/);
  assert.throws(() => editRequest({ ...clip, duration: 40 }, { ...edit, stop: 40 }), /上限/);
});

test('修改任务可取消、重试保留多个结果，完成后不自动切换，删除仅移除指定版本', async () => {
  const q = harness();
  const project = { boardId: 'board', assets: [], clips: [{ id: 'a', sourceId: 'src' }] };
  const submit = id => service.enqueueVideo({ id, boardId: 'board', clip: 'a', sourceId: 'src', name: '片段 01 · 视频编辑',
    edit: { start: 1, stop: 3, note: '调亮', model: 'wanx3.0', duration: 5, cropped: true }, input: { duration: '2', prompt: 'test', videos: ['cut.mp4'] } }, q.ctx);
  submit('x');
  assert.throws(() => q.control('deleteEdit', 'x'), /先取消/);
  q.control('cancel', 'x');
  q.control('deleteEdit', 'x');
  for (const id of ['one', 'two']) {
    submit(id);
    await q.finish(id, endStep(url));
  }
  const jobs = projectJobs(q.read().jobs, project);
  assert.deepEqual(jobs.map(j => [j.id, j.status, j.edit.note]), [['one', 'completed', '调亮'], ['two', 'completed', '调亮']]);
  assert.equal(mergeGenerated(project, jobs), project);
  assert.equal(protectedClipIds(project, [], jobs).size, 0);
  q.control('deleteEdit', 'one');
  assert.deepEqual(projectJobs(q.read().jobs, project).map(j => j.id), ['two']);
});

test('视频编辑只上传 FFmpeg 输出，裁剪失败不上传、不回退整片', async t => {
  const { prepareEditVideo } = await import('../video_storyboard/src/media.js');
  const { editRequest } = await import('../video_storyboard/src/clipEdit.js');
  const { assets, clips } = normalize({ assets: [{ id: 'src', url }], clips: [{ duration: 8, sourceId: 'src' }] });
  const request = editRequest(clips[0], { start: 2.5, stop: 4, model: 'wanx3.0', note: '变亮' });
  const previous = { window: globalThis.window, document: globalThis.document };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  let fail = false;
  const uploads = [];
  globalThis.document = { createElement: () => ({}) };
  globalThis.window = { AgentSpaces: {
    executePluginTool: async (_, tool, args) => {
      assert.equal(tool, 'ffmpeg_export_queue');
      if (args.operation === 'list') return { success: true, supportsRange: true, jobs: [] };
      assert.deepEqual(args.clips, [{ start: 0, offset: 2.5, duration: 1.5, video: true, path: url }]);
      return { success: true, jobs: [{ id: args.id, file: 'cut.mp4', status: fail ? 'failed' : 'completed', error: '裁剪失败' }] };
    },
    dataFileUrl: file => 'data:video/mp4,' + file,
    uploadFile: async file => { uploads.push(await file.text()); return { path: '/static/uploads/cut.mp4' }; },
  } };
  const prepare = () => prepareEditVideo('board', request, assets[0], 2.5);
  const input = await prepare();
  assert.deepEqual(input.videos, ['/static/uploads/cut.mp4']);
  assert.equal(input.duration, '2');
  assert.ok(!JSON.stringify(input).includes(url));
  fail = true;
  await assert.rejects(prepare, /裁剪失败/);
  assert.deepEqual(uploads, ['cut.mp4']);
});

test('旧修改任务携带整片引用时后台拒绝直接执行', async () => {
  const q = harness();
  service.enqueueVideo({ id: 'legacy', boardId: 'board', clip: 'a', sourceId: 'src', name: '视频编辑',
    edit: { start: 1, stop: 3 }, input: { duration: '2', prompt: 'test', videos: [url] } }, q.ctx);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(q.calls.length, 0);
  assert.match(q.read().jobs[0].error, /裁剪/);
});

test('分享页复用分镜库和队列，账号独立保存视图，不能转发管理操作或本地路径', async t => {
  const { default: shared } = await import('../video_storyboard/src/services/shared.js');
  const { default: boards } = await import('../video_storyboard/src/services/boards.js');
  const { projectStore, projectShareUrl } = await import('../video_storyboard/src/storage.js');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const root = await storageFixture(t, null, 'root', db);
  await root.start(false);
  const project = await root.create({ title: '原项目', assets: [], clips: [] });
  await root.save(project, false, true);
  const configs = new Map(), queue = { revision: 5, jobs: [] };
  function session(id) {
    const ctx = {
      user: { id, role: 'user' }, projectDir: '/workspace',
      readConfig: key => configs.get(key), writeConfig: (key, value) => configs.set(key, value),
      db: () => ({
        exec: sql => db.exec(sql),
        get: (sql, args = []) => db.prepare(sql).get(...args),
        all: (sql, args = []) => db.prepare(sql).all(...args),
        run: (sql, args) => db.prepare(sql).run(...args),
      }),
      invokeService: (name, params) => {
        if (name === 'videoQueue') return queue;
        assert.equal(name, 'boardQuery');
        return boards.boardQuery(params, ctx);
      },
    };
    return (action, params) => shared.sharedWorkspace({ action, params }, ctx);
  }
  const alice = session('alice'), bob = session('bob');
  const store = projectStore({ shared: true, invokeService: alice }, 'root');
  const opened = await store.start(true, project.boardId);
  await store.save({ ...opened, title: '修改后' });
  assert.equal((await root.read(project.boardId)).title, '修改后');
  await store.save({ ...opened, boardId: 'new' });
  assert.equal((await root.list()).find(p => p.id === 'new').createdBy, 'alice');
  assert.equal(await alice('videoQueue'), queue);
  for (const path of ['project-tabs.json', 'layout.json', 'active-board.json']) {
    await alice('writeConfig', { path, value: 'a' });
    assert.equal(await alice('readConfig', { path }), 'a');
    assert.equal(await bob('readConfig', { path }), undefined);
  }
  assert.equal(projectShareUrl('new', 'https://example.org/share/abc'), 'https://example.org/share/abc?boardId=new');
  for (const action of ['saveGenerationSettings', 'generationSettings', 'executePluginTool', 'db']) {
    await assert.rejects(alice(action, {}), /不支持/);
  }
  await assert.rejects(alice('writeConfig', { path: 'generation-options.json' }), /无权/);
  await assert.rejects(alice('enqueueVideo', { input: { videos: ['/private.mp4'] } }), /仅可读取/);
  const media = 'storyboards/demo/assets/video-1.mp4';
  assert.equal(shared.sharedMedia('/workspace/data/' + media, { projectDir: '/workspace' }), media);
  for (const path of ['db/storyboards.sqlite', '../configs/layout.json', '/other/data/' + media]) {
    assert.throws(() => shared.sharedMedia(path, { projectDir: '/workspace' }), /仅可读取/);
  }
});

test('新建和导入按项目保存默认视频模型，保留指定的片段模型', async t => {
  const store = await storageFixture(t);
  await store.start(false);
  const info = { title: '夜航', defaultVideoModel: 'wanx3.0' };
  const draft = await store.createBlank(info);
  assert.equal(draft.defaultVideoModel, info.defaultVideoModel);
  const imported = await store.createBlank(info, [], null, {
    title: '原名', defaultVideoModel: 'happywan',
    clips: [{ duration: 3 }, { duration: 2, videoPrompt: { model: 'happywan' } }],
  });
  const project = await store.read(imported.boardId);
  assert.equal(project.title, info.title);
  assert.equal(project.defaultVideoModel, info.defaultVideoModel);
  assert.deepEqual(project.clips.map(c => c.videoPrompt.model), ['wanx3.0', 'happywan']);
});

test('新建协同分镜先入库再邀请，重试沿用同一项目，只有创建者可开通频道', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const { default: boards } = await import('../video_storyboard/src/services/boards.js');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const attempts = [];
  const collaboration = { async create(input) {
    attempts.push(input);
    assert.equal((await store.read(input.projectId)).title, '夜航');
    assert.equal(store.drafts.has(input.projectId), false);
    if (attempts.length === 1) throw Error('断线');
  } };
  const store = await storageFixture(t, null, 'alice', db, null, collaboration);
  await store.start(false);
  const info = { title: '夜航', resolution: '1920x1080' };
  const draft = await store.createBlank(info);
  assert.equal(store.drafts.has(draft.boardId), true);
  assert.equal(attempts.length, 0);
  let pending;
  await assert.rejects(store.createBlank(info, ['bob']), e => {
    pending = e.pending;
    return e.message.includes('断线');
  });
  const project = await store.createBlank(info, ['bob'], pending);
  const expected = { projectId: project.boardId, title: info.title, userIds: ['bob'] };
  assert.deepEqual(attempts, [expected, expected]);
  assert.equal((await store.list()).length, 1);
  const ctx = id => ({ user: { id }, db: () => ({ get: (sql, args) => db.prepare(sql).get(...args) }) });
  assert.equal(await boards.collaborationProject(expected, ctx('alice')), true);
  assert.equal(await boards.collaborationProject(expected, ctx('bob')), false);
  assert.equal(await boards.collaborationProject({ ...expected, title: '其他' }, ctx('alice')), false);
});

test('编辑普通分镜可按原 ID 开启协同，区分创建者、其他账号和已加入成员', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  let invitation;
  const collaboration = {
    isMember: async id => invitation?.projectId === id,
    create: async input => { invitation = input; },
  };
  const owner = await storageFixture(t, null, 'alice', db, null, collaboration);
  const guest = await storageFixture(t, null, 'bob', db, null, collaboration);
  await owner.start(false);
  const draft = await owner.createBlank({ title: '初稿' });
  const id = draft.boardId;
  assert.equal(await owner.collaborationState(id), 'owner');
  const edited = { ...draft, title: '定稿' };
  await owner.save(edited, false, true);
  assert.equal(await owner.collaborationState(id), 'owner');
  assert.equal(await guest.collaborationState(id), 'other');
  await owner.invite(edited, ['bob']);
  assert.deepEqual(invitation, { projectId: id, title: '定稿', userIds: ['bob'] });
  assert.equal(await guest.collaborationState(id), 'member');
  collaboration.project = async () => ({ owner: true, member: true, userIds: ['bob'] });
  assert.deepEqual(await owner.collaborationState(id), { userIds: ['bob'] });
  collaboration.project = async () => ({ owner: false, member: true });
  assert.equal(await guest.collaborationState(id), 'member');
  collaboration.project = async () => ({ owner: false, member: false });
  assert.equal(await owner.collaborationState(id), 'owner');
  assert.equal(await guest.collaborationState(id), 'other');
  assert.equal((await guest.read(id)).title, '定稿');
  assert.equal((await owner.list()).length, 1);
});

test('协同分镜复用项目库，修正时间线和素材引用，保留创建者及本地选择', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const { default: boards } = await import('../video_storyboard/src/services/boards.js');
  const { syncOptions, selectionAfterChange } = await import('../video_storyboard/src/collaboration.js');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const store = await storageFixture(t, null, 'alice', db);
  await store.start(false);
  const { boardId } = await store.create({ title: '夜航', clips: [{ id: '1', duration: 3 }, { id: '2', duration: 4 }] });
  const ctx = { db: name => {
    assert.equal(name, 'storyboards');
    return {
      get: (sql, args) => db.prepare(sql).get(...args),
      run: (sql, args) => db.prepare(sql).run(...args),
    };
  } };
  assert.throws(() => boards.collaborationAdapter({ projectId: boardId, documentId: 'other' }, ctx));
  const adapter = boards.collaborationAdapter({ projectId: boardId, ...syncOptions(boardId) }, ctx);
  const project = adapter.read();
  project.title = '晨光';
  project.clips[1].start = 1;
  project.clips[1].videoPrompt.assetIds = ['removed'];
  adapter.write(project);
  const next = await store.read(boardId);
  assert.equal(next.boardId, boardId);
  assert.equal(next.clips[1].start, 3);
  assert.deepEqual(next.clips[1].videoPrompt.assetIds, []);
  const row = db.prepare('SELECT title, duration, clipCount, createdBy FROM projects WHERE id=?').get(boardId);
  assert.deepEqual({ ...row }, { title: '晨光', duration: 7, clipCount: 2, createdBy: 'alice' });
  assert.deepEqual(selectionAfterChange(['2'], next.clips, next.clips.slice(0, 1)), ['1']);
  assert.deepEqual(selectionAfterChange(['1', '2'], next.clips, next.clips.slice(1)), ['2']);
  assert.deepEqual(selectionAfterChange(['1'], next.clips, []), []);
});

test('无链接启动自动发现协同分镜，优先上次协同，跳过失效项目并尊重显式链接', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const owner = await storageFixture(t, null, 'alice', db);
  await owner.start(false);
  const first = await owner.create({ title: '协作一', clips: [{ duration: 1 }] });
  const second = await owner.create({ title: '协作二', clips: [{ duration: 1 }] });
  const normal = await owner.create({ title: '普通', clips: [{ duration: 1 }] });
  let joined = ['deleted', second.boardId, first.boardId];
  const guest = await storageFixture(t, null, 'bob', db, null, { projects: async () => joined });
  assert.equal((await guest.start()).boardId, second.boardId);
  assert.equal((await guest.start(false)).boardId, second.boardId);
  assert.equal((await guest.start(true, null, normal.boardId)).boardId, second.boardId);
  assert.equal((await guest.start(true, null, first.boardId)).boardId, first.boardId);
  assert.equal((await guest.start(true, normal.boardId, first.boardId)).boardId, normal.boardId);
  joined = ['deleted'];
  assert.equal((await guest.start(true, null, normal.boardId)).boardId, normal.boardId);
  joined = [];
  assert.equal(await guest.start(false, null, first.boardId), null);
  assert.equal((await guest.start(true, null, normal.boardId)).boardId, normal.boardId);
  assert.equal((await owner.start(true, null, first.boardId)).boardId, first.boardId);
});

test('分镜仅本人或管理员可删除，回收站和恢复仅限管理员，旧窗口不能覆盖已删除正文', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const { default: boards } = await import('../video_storyboard/src/services/boards.js');
  const { projectStore } = await import('../video_storyboard/src/storage.js');
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const owner = await storageFixture(t, null, 'alice', db);
  await owner.start(false);
  const project = await owner.create(sample);
  const id = project.boardId;
  function session(role) {
    const ctx = {
      user: { id: 'bob', role },
      db: () => ({
        all: (sql, args = []) => db.prepare(sql).all(...args),
        get: (sql, args = []) => db.prepare(sql).get(...args),
        run: (sql, args) => db.prepare(sql).run(...args),
      }),
    };
    return projectStore({ invokeService: (_, params) => boards.boardQuery(params, ctx) }, 'alice');
  }
  const other = session('user'), admin = session('admin');
  const trash = { creator: ':all', trash: true };
  await assert.rejects(other.deleteProject(id), /无权/);
  await owner.deleteProject(id);
  await assert.rejects(owner.list(trash), /仅管理员/);
  await assert.rejects(owner.restoreProject(id), /无权/);
  await assert.rejects(owner.open(id), /未找到/);
  await assert.rejects(owner.save({ ...project, title: '覆盖' }), /已删除/);
  assert.deepEqual(await owner.tabs([id]), []);
  assert.deepEqual(await owner.list(), []);
  assert.equal((await owner.assetPage(null)).rows.length, 0);
  const result = await admin.list(trash);
  assert.ok(result.admin && result.rows[0].deletedAt);
  assert.equal(result.rows[0].id, id);
  const { deletedAt } = result.rows[0];
  await assert.rejects(owner.purgeProject(id, deletedAt), /仅管理员/);
  await assert.rejects(other.purgeProject(id, deletedAt), /仅管理员/);
  await assert.rejects(admin.purgeProject(id), /确认永久删除/);
  await assert.rejects(admin.purgeProject(id, deletedAt - 1), /状态已变更/);
  await admin.restoreProject(id);
  await assert.rejects(admin.purgeProject(id, deletedAt), /状态已变更/);
  assert.equal((await owner.read(id)).title, project.title);
  await admin.deleteProject(id);
  await session('root').restoreProject(id);
  assert.equal((await admin.list(trash)).total, 0);
  await owner.deleteProject(id);
  await admin.purgeProject(id, (await admin.list(trash)).rows[0].deletedAt);
  assert.equal((await admin.list(trash)).total, 0);
  assert.equal(db.prepare('SELECT id FROM projects WHERE id = ?').get(id), undefined);
  await assert.rejects(admin.restoreProject(id), /状态已变更/);
  await assert.rejects(owner.save(project), /永久删除/);

  const kept = await owner.create(sample);
  for (let i = 0; i < 11; i++) {
    const item = await owner.create({ ...sample, title: '清理-' + i });
    await owner.deleteProject(item.boardId);
  }
  const filtered = await admin.list({ ...trash, title: '清理-0' });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.trashSummary.total, 11);
  await assert.rejects(owner.emptyTrash(filtered.trashSummary), /仅管理员/);
  await assert.rejects(admin.emptyTrash({}), /重新确认/);
  await admin.restoreProject(filtered.rows[0].id);
  await assert.rejects(admin.emptyTrash(filtered.trashSummary), /已变更/);
  await admin.deleteProject(filtered.rows[0].id);
  const page = await admin.list({ ...trash, page: 2 });
  assert.equal(page.rows.length, 1);
  await admin.emptyTrash(page.trashSummary);
  assert.equal((await admin.list(trash)).total, 0);
  assert.deepEqual((await owner.list()).map(item => item.id), [kept.boardId]);
  await assert.rejects(admin.restoreProject(filtered.rows[0].id), /状态已变更/);
});

test('工具从空白页和已打开项目导入完整分镜 JSON，独立保存并拒绝无效输入', async t => {
  const { default: api } = await import('../video_storyboard/src/api.js');
  const { runTool } = await import('../video_storyboard/src/agent.js');
  const store = await storageFixture(t);
  await store.start(false);
  const ui = {
    editor: 'empty', store, records: [], listProjects: store.list,
    async importProject(raw) {
      const project = await store.create(raw);
      ui.project = project;
      ui.editor = 'editor-' + project.boardId;
      return project.boardId;
    },
  };
  const ctx = { requestClient: (_, { name, input }) => runTool(name, input, ui) };
  const empty = await api.get_storyboard({}, ctx);
  assert.equal(empty.boardId, null);
  assert.deepEqual(await api.list_projects({ editor: empty.editor }, ctx), []);
  const json = {
    boardId: 'original', title: '海边日出', frameFit: 'cover', tracks: { subtitles: false },
    assets: [{ id: 'coast', url: 'https://example.org/coast.jpg' }],
    clips: [{ id: 'shot', sourceId: 'coast', duration: 4, prompt: '远景' }],
  };
  const create = (json, editor = ui.editor) => api.create_project_from_json({ editor, json }, ctx);
  const first = await create(json, empty.editor);
  assert.notEqual(first.boardId, json.boardId);
  const saved = await store.read(first.boardId);
  assert.equal(saved.tracks.subtitles, false);
  assert.equal(saved.frameFit, 'cover');
  assert.equal(saved.assets[0].url, json.assets[0].url);
  assert.equal(saved.clips[0].sourceId, 'coast');
  await assert.rejects(create(json, empty.editor), /已切换/);
  await assert.rejects(create('{'), /格式错误/);
  await assert.rejects(create(null), /JSON 对象/);
  await assert.rejects(create({ title: '缺少片段' }), /缺少片段/);
  assert.equal(ui.project.boardId, first.boardId);
  const second = await create(JSON.stringify(json));
  assert.notEqual(second.boardId, first.boardId);
  assert.equal((await store.list()).length, 2);
  const draft = await create({ clips: [] });
  assert.ok(store.drafts.has(draft.boardId));
});

test('素材类型多选按并集去重，分镜图片与故事板分类随生成、重开和历史版本保留', () => {
  const image = id => ({ id, name: id, type: 'image', url: 'https://example.org/' + id + '.png' });
  const project = { ...normalize({
    assets: [image('ref'), image('old'), { ...image('export'), shotGrid: { clipId: 'c', columns: 1, times: [0] } }],
    clips: [{ id: 'c', duration: 2, videoPrompt: { assetIds: ['ref'] }, shotImages: [{ time: 0, outputIds: ['old'] }] }],
    assetPrompts: [{ id: 'p', name: '怀表', type: 'prop', prompt: '黄铜怀表' }],
  }), boardId: 'b' };
  const jobs = ['grid', 'cell', 'repair', 'single'].map(id => ({
    id, boardId: 'b', status: 'completed', images: [{ ...image(id), generated: true }],
    ...(id === 'single' ? { shot: { clipId: 'c', time: 1, form: { assetIds: ['ref'] } } }
      : { story: { clipId: 'c', type: id }, composited: true }),
  }));
  const merged = mergeGenerated(project, jobs);
  const saved = normalize(JSON.parse(JSON.stringify(merged)));
  const ids = (types, filters) => libraryByType(saved, types, filters).media.map(a => a.id).sort();
  assert.deepEqual(ids(['shot']), ['cell', 'old', 'repair', 'single']);
  assert.deepEqual(ids(['storyboard']), ['export', 'grid']);
  assert.deepEqual(ids(['shot', 'storyboard']), ['cell', 'export', 'grid', 'old', 'repair', 'single']);
  assert.deepEqual(ids(['shot', 'storyboard', 'image']), ids([]));
  assert.deepEqual(ids(['shot', 'storyboard'], { history: true }), ['cell', 'grid', 'repair', 'single']);
  assert.deepEqual(libraryByType(saved, ['shot', 'storyboard']).pending, []);
  assert.deepEqual(libraryByType(saved, ['shot', 'prop']).pending.map(p => p.id), ['p']);
  assert.equal(mergeGenerated(merged, jobs), merged);
});
