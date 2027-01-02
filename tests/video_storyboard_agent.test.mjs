import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import api from '../video_storyboard/src/api.js';
import tools from '../video_storyboard/src/tools.js';
import { runTool, editClips } from '../video_storyboard/src/agent.js';
import { libraryByType, normalize, referenceSlots } from '../video_storyboard/src/model.js';

function fixture() {
  const project = normalize({ assets: [{ id: 'img', url: 'https://example.org/a.jpg' }],
    clips: [{ id: 'a', duration: 3, prompt: '推镜' }, { id: 'b', duration: 5, prompt: '远景' }] });
  return { editor: 'here', project: { ...project, boardId: 'board' }, jobs: [], records: [], defaultModels: {} };
}

test('分镜助手声明匹配宿主工具，读取不返回素材地址，旧编辑器无法写入', async () => {
  const read = name => JSON.parse(readFileSync(new URL('../video_storyboard/' + name, import.meta.url)));
  const manifest = read('manifest.json');
  assert.equal(manifest.enableAgents, true);
  // 用户绑定的运行时和模型参数仅存在于本机 agents.json。
  const declarations = read('agents.json').map(({ runtimeKind, modelProvider, providerId, modelId, temperature, maxTokens, ...agent }) => agent);
  assert.deepEqual(manifest.agents, declarations);
  assert.deepEqual(Object.keys(api), tools.map(t => t.name));
  const ui = fixture();
  const ctx = { requestClient(type, { name, input }) {
    assert.equal(type, 'video_storyboard');
    return runTool(name, input, ui);
  } };
  const state = await api.get_storyboard({}, ctx);
  assert.equal(state.editor, ui.editor);
  assert.ok(!JSON.stringify(state).includes('https://'));
  await assert.rejects(api.update_project({ title: '修改' }, ctx), /get_storyboard/);
  await assert.rejects(api.update_project({ editor: 'old' }, ctx), /已切换/);
  ui.update = patch => Object.assign(ui.project, patch);
  await api.update_project({ editor: state.editor, title: '分镜', tracks: { music: false } }, ctx);
  assert.equal(ui.project.title, '分镜');
  assert.equal(ui.project.tracks.music, false);
  assert.equal(ui.project.tracks.video, true);
});

test('助手可提交语音任务并读取音频 ID，不暴露音频地址', async () => {
  const ui = fixture();
  ui.submitAudio = async input => {
    assert.deepEqual(input, { prompt: '你好', plugin: 'libtv', model: 'seed-audio-1.0', voiceId: 'v1' });
    return 'speech';
  };
  const args = { editor: ui.editor, prompt: ' 你好 ', voiceId: 'v1' };
  assert.deepEqual(await runTool('generate_audio', args, ui), { submitted: true, jobId: 'speech' });
  await assert.rejects(runTool('generate_audio', { ...args, model: 's1' }, ui), /不匹配/);
  ui.records = [{ id: 'speech', kind: 'audio', status: 'completed', audio: { id: 'a1', url: 'https://example.org/a.mp3' } }];
  const state = await runTool('get_storyboard', {}, ui);
  assert.deepEqual(state.jobs[0].resultIds, ['a1']);
  assert(!JSON.stringify(state).includes('https://'));
});

test('助手区分发音人设定和服务商音色 ID，允许音频引用且禁止用作画面', async () => {
  const ui = fixture();
  ui.project.assetPrompts = [{ type: 'voice', id: 'S1', name: '老师', prompt: '同学们好。', description: '语速轻快' }];
  ui.project.assets.push({ type: 'audio', id: 'voice' });
  ui.submitAudio = args => {
    assert.equal(args.speakerId, 'S1');
    assert.equal(args.voiceId, 'vendor-id');
    assert.equal(args.prompt, '同学们好。');
    assert.equal(args.voicePrompt, '语速轻快');
    assert.equal(args.model, 'seed-audio-1.5');
    return 'speech-job';
  };
  const call = speakerId => runTool('generate_audio', { editor: 'here', speakerId, voiceId: 'vendor-id' }, ui);
  assert.equal((await call('S1')).jobId, 'speech-job');
  await assert.rejects(call('S2'), /发音人/);
  const edit = patch => editClips(ui.project, [{ action: 'update', clipId: 'a', ...patch }], new Set());
  assert.equal(edit({ videoPrompt: { assetIds: ['voice'] } })[0].videoPrompt.enableSound, 'on');
  assert.throws(() => edit({ sourceId: 'voice' }), /画面/);
});

test('批量时间线编辑保留引用、校验素材与任务，错误不产生部分修改', async () => {
  const ui = fixture();
  const edit = (edits, busy = new Set()) => editClips(ui.project, edits, busy);
  const update = { action: 'update', clipId: 'a', duration: 6, sourceId: 'img', videoPrompt: { prompt: '推近 @[img]' } };
  const next = edit([update, { action: 'move', clipId: 'a', position: 2 }, { action: 'insert', position: 1, duration: 2 },
    { action: 'remove', clipId: 'b' }]);
  assert.deepEqual(next.map(c => [c.start, c.duration]), [[0, 2], [2, 6]]);
  assert.deepEqual(next[1].videoPrompt.assetIds, ['img']);
  assert.throws(() => edit([update, { action: 'update', clipId: 'b', sourceId: 'missing' }]), /素材/);
  assert.equal(ui.project.clips[0].duration, 3);
  assert.throws(() => edit([update], new Set(['a'])), /任务/);
  const range = stop => runTool('timeline_control', { editor: ui.editor, action: 'range', start: 1, stop }, ui);
  ui.setMarks = value => { ui.range = value; };
  await range(7);
  assert.deepEqual(ui.range, { start: 1, stop: 7 });
  await assert.rejects(range(9), /越界/);
});

test('助手复用生图和批量视频入口，未提交真实工作流', async t => {
  const original = globalThis.window;
  globalThis.window = { AgentSpaces: { getWorkflowParameterOptions: async () => ['imgapi+seedream-5.5'] } };
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original; });
  const ui = fixture();
  const call = (name, input) => runTool(name, { editor: ui.editor, ...input }, ui);
  ui.submitImage = (form, clip) => {
    assert.equal(clip.id, 'a');
    assert.equal(form.mode, 'image_to_image');
    assert.equal(form.model, 'imgapi+seedream-5.5');
    return 'image-job';
  };
  assert.equal((await call('generate_image', { prompt: '灯塔', assetIds: ['img'], clipId: 'a' })).jobId, 'image-job');
  let batch;
  ui.submitBatch = (_, items) => { batch = items; };
  await call('generate_video', { clipIds: ['a', 'b'], withImages: true });
  assert.equal(batch.length, 2);
  assert.equal(batch[0].image.input.prompt, '推镜');
  assert.equal(batch[1].video.input.prompt, '远景');
  ui.jobs = [{ clip: 'a' }];
  await assert.rejects(call('generate_video', { clipIds: ['a'] }), /已有生成任务/);
});

test('项目管理区分历史与草稿，切换后按新项目读取，队列控制只接受本项目任务', async () => {
  const ui = fixture();
  const call = (name, input) => runTool(name, { editor: ui.editor, ...input }, ui);
  ui.store = { drafts: new Map([['temp', { boardId: 'temp', title: '草稿' }]]) };
  ui.listProjects = async () => [{ id: 'saved' }];
  assert.deepEqual((await call('list_projects')).map(p => p.id), ['saved', 'temp']);
  ui.importProject = async raw => {
    ui.project = { ...normalize(raw), boardId: 'created' };
    return ui.project.boardId;
  };
  await call('create_project', { title: '新分镜', clips: [{ prompt: '远景' }, { duration: 3 }] });
  const next = await call('get_storyboard');
  assert.equal(next.total, 8);
  assert.equal(next.clips[0].videoPrompt.prompt, '远景');
  ui.chooseProject = async id => { ui.project = { ...normalize({ clips: [] }), boardId: id }; };
  await call('open_project', { boardId: 'saved' });
  assert.equal((await call('get_storyboard')).boardId, 'saved');
  await assert.rejects(call('control_generation', { jobId: 'other', action: 'cancel' }), /找不到任务/);
});

test('AI 导出默认选区，无选区或强制全片时导出完整时间线，并交接同一任务 ID', async () => {
  const { startExport } = await import('../video_storyboard/src/agentExport.js');
  const ui = fixture();
  ui.project.tracks.video = false;
  const range = { start: 1.2, stop: 4.5 };
  let options, received;
  ui.exports = { start: (project, range, input) => startExport(project, range, input, true, () => {},
    jobs => { received = jobs; }, async (_, opts) => { options = opts; return [{ id: opts.jobId }]; }) };
  for (const [selection, scope, expected] of [[range, undefined, 3.3], [null, undefined, 8], [range, 'all', 8]]) {
    ui.range = selection;
    const job = await runTool('export_video', { editor: ui.editor, scope, music: false }, ui);
    assert.equal(job.duration, expected);
    assert.equal(job.jobId, received[0].id);
    assert.equal(options.music, false);
    assert.equal(options.range, expected === 8 ? null : range);
  }
});

test('AI 查询浏览器录制进度、成功下载地址、失败和项目隔离', async t => {
  const { startExport } = await import('../video_storyboard/src/agentExport.js');
  const original = globalThis.window;
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original; });
  let file, finish;
  globalThis.window = { AgentSpaces: { saveDataFile: async path => { file = path; } } };
  const ui = fixture();
  ui.project.tracks.video = false;
  ui.project.exportAspect = '9:16';
  const row = {};
  ui.exports = { jobs: [row, { id: 'other', boardId: 'another' }] };
  const ctx = { projectId: 'my app', requestClient: (_, { name, input }) => runTool(name, input, ui) };
  const query = jobId => api.get_export_status({ editor: ui.editor, jobId }, ctx);
  const report = (_, changes) => Object.assign(row, changes);
  const job = startExport(ui.project, null, {}, false, report, null, (_, opts, progress) => {
    progress(37);
    return new Promise(resolve => { finish = resolve; });
  });
  assert.deepEqual([row.width, row.height], [1080, 1920]);
  assert.equal((await query(job.jobId)).jobs[0].progress, 37);
  finish(new Blob(['test'], { type: 'video/webm' }));
  await new Promise(resolve => setImmediate(resolve));
  const { jobs } = await query();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].status, 'completed');
  assert.equal(jobs[0].progress, 100);
  assert.equal(file, 'video-output/' + job.jobId + '.webm');
  assert.equal(jobs[0].downloadPath, '/api/mini-apps/my%20app/data/file?download=true&path=' + encodeURIComponent(file));
  assert.ok(!('controller' in jobs[0]));
  await assert.rejects(query('other'), /找不到/);
  const failed = startExport(ui.project, null, {}, false, report, null, async () => { throw Error('录制失败'); });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await query(failed.jobId)).jobs[0].error, '录制失败');
});

test('导入本地素材返回稳定 ID，可绑定画面与引用，错误路径不会入库', async t => {
  const { importLocalAssets } = await import('../video_storyboard/src/media.js');
  const ui = fixture();
  const original = globalThis.window;
  const fetchOriginal = globalThis.fetch;
  t.after(() => {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
    globalThis.fetch = fetchOriginal;
  });
  globalThis.window = { AgentSpaces: {
    localFileUrl: path => 'https://host.test/local-file?token=private&path=' + encodeURIComponent(path),
    uploadFile: async file => ({ httpPath: 'https://host.test/static/uploads/' + encodeURIComponent(file.name) }),
  } };
  globalThis.fetch = async url => url.includes('missing') ? new Response(null, { status: 404 }) :
    new Response('image', { headers: { 'Content-Type': 'image/png' } });
  ui.pause = () => {};
  ui.importAssets = async paths => {
    const items = await importLocalAssets(paths);
    ui.project.assets.unshift(...items);
    return items;
  };
  ui.update = patch => Object.assign(ui.project, patch);
  const ctx = { requestClient: (_, { name, input }) => runTool(name, input, ui) };
  const call = params => api.import_assets({ editor: ui.editor, ...params }, ctx);
  const result = await call({ path: '/tmp/首帧 1.png' });
  assert.equal(result.assetId, result.assets[0].assetId);
  assert.equal(result.assets[0].name, '首帧 1.png');
  const batch = await call({ paths: ['C:\\shots\\B.PNG', '/tmp/C.png'] });
  assert.deepEqual(batch.assets.map(a => a.name), ['B.PNG', 'C.png']);
  await api.edit_timeline({ editor: ui.editor, edits: [{ action: 'update', clipId: 'a', sourceId: result.assetId,
    videoPrompt: { assetIds: batch.assets.map(a => a.assetId) } }] }, ctx);
  const restored = normalize(JSON.parse(JSON.stringify(ui.project)));
  assert.equal(restored.clips[0].sourceId, result.assetId);
  assert.deepEqual(restored.clips[0].videoPrompt.assetIds, batch.assets.map(a => a.assetId));
  assert.doesNotMatch(JSON.stringify([restored, result, batch]), /private|local-file|\/tmp\//);
  await assert.rejects(call({ paths: [] }), /路径/);
  await assert.rejects(call({ path: '../a.png' }), /绝对路径/);
  await assert.rejects(call({ path: '/tmp/file.txt' }), /不支持/);
  await assert.rejects(call({ paths: ['/tmp/a.png', '/tmp/missing.png'] }), /404/);
  assert.equal(ui.project.assets.length, 4);
});

function assistant() {
  const ui = fixture();
  ui.update = patch => Object.assign(ui.project, patch);
  const call = (name, input = {}) => api[name]({ editor: ui.editor, ...input }, {
    requestClient: (_, payload) => runTool(payload.name, payload.input, ui),
  });
  return { ui, call };
}

function imageHost(t) {
  const original = globalThis.window;
  globalThis.window = { AgentSpaces: { getWorkflowParameterOptions: async () => ['imgapi+seedream-5.5'] } };
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original; });
}

test('助手按镜头设置分镜图、预检并显式生成，保留其他镜头且不泄露素材地址', async t => {
  imageHost(t);
  const { ui, call } = assistant();
  ui.project.clips[0].videoPrompt.prompt = '镜头 1｜段内 0–0.5 秒｜原片 6–6.5 秒\n海边\n镜头 2｜段内 0.5–1 秒｜原片 6.5–7 秒\n灯塔';
  const target = { clipId: 'a', time: .5 };
  assert.deepEqual((await call('get_storyboard')).shotSlots.map(s => s.time), [0,.5]);
  await call('set_shot_image', { clipId: 'a', time: 0, name: '保留' });
  await call('set_shot_image', { ...target, name: '塔', outputIds: ['img'], form: { assetIds: ['img'], prompt: '白塔' } });
  const saved = await call('set_shot_image', { ...target, form: { negativePrompt: '文字' } });
  assert.equal(saved.submitted, false);
  assert.equal(saved.shotImage.form.prompt, '白塔');
  const state = await call('get_storyboard');
  assert.equal(state.clips[0].shotImages[0].name, '保留');
  assert.deepEqual(state.shotSlots[1].outputIds, ['img']);
  assert.ok(!JSON.stringify(state).includes('https://'));
  await assert.rejects(call('set_shot_image', { ...target, outputIds: ['missing'] }), /图片素材/);
  await assert.rejects(call('generate_shot_image', { ...target, time: 6.5 }), /起始秒数/);
  await assert.rejects(call('generate_shot_image', { ...target, form: { assetIds: [] } }), /参考图片/);
  const plan = await call('generate_shot_image', { ...target, dryRun: true });
  assert.equal(plan.submitted, false);
  assert.equal(plan.form.mode, 'image_to_image');
  ui.submitImage = (form, clip, ref, shot) => {
    assert.deepEqual(form, plan.form);
    assert.equal(clip.id, 'a');
    assert.equal(shot.time, .5);
    return 'shot-job';
  };
  assert.deepEqual(await call('generate_shot_image', target), { submitted: true, jobId: 'shot-job' });
  ui.jobs.push({ shot: target });
  await assert.rejects(call('generate_shot_image', target), /队列/);
});

test('36 项工具均有声明，设定按 ID 更新、拒绝换类型，创建项目可复用素材与设定', async () => {
  assert.equal(new Set(tools.map(t => t.name)).size, 36);
  const { ui, call } = assistant();
  const character = { type: 'character', id: 'hero', name: '主角', prompt: '长发' };
  await call('manage_presets', { presets: [character] });
  await call('manage_presets', { presets: [{ ...character, prompt: '短发' }] });
  await assert.rejects(call('manage_presets', { presets: [{ ...character, type: 'voice' }] }), /类型/);
  assert.equal(ui.project.assetPrompts[0].prompt, '短发');
  ui.importProject = raw => {
    const project = normalize(raw);
    assert.deepEqual(project.clips[0].promptIds, ['hero']);
    assert.deepEqual(project.clips[0].videoPrompt.assetIds, ['img']);
    assert.equal(project.clips[0].sourceId, 'img');
    return 'created';
  };
  await call('create_project', { title: '分镜', assetIds: ['img'], assetPrompts: [character],
    clips: [{ promptIds: ['hero'], sourceId: 'img', videoPrompt: { prompt: '推近 @[img]' } }] });
  await call('update_project', { exportAspect: '9:16', frameFit: 'cover' });
  assert.equal((await call('get_storyboard')).frameFit, 'cover');
  await assert.rejects(call('update_project', { exportAspect: '8:1' }), /比例/);
});

test('台词仅补空字幕，支持标记、音色绑定、跳转、多选及播放暂停', async () => {
  const { ui, call } = assistant();
  const mark = { color: '#abcd00', note: '切镜' };
  ui.project.assetPrompts = [{ id: 's', type: 'voice', prompt: '你好', name: '店员' }];
  ui.project.assets.push({ type: 'audio', id: 'audio' });
  ui.pause = () => { ui.playing = false; };
  ui.play = () => { ui.playing = true; };
  ui.selectMany = ids => { ui.selection = ids; };
  ui.select = clip => { ui.selection = [clip.id]; };
  await call('edit_timeline', { edits: [
    { action: 'update', clipId: 'a', mark, promptIds: ['s'], videoPrompt: { prompt: '{你好}' } },
    { action: 'update', clipId: 'b', subtitle: '手写', videoPrompt: { prompt: '{保留}' } },
  ] });
  assert.deepEqual((await call('fill_subtitles')).clipIds, ['a']);
  await call('assign_voice', { assetId: 'audio', speakerId: 's' });
  assert.deepEqual(ui.project.clips.map(c => c.subtitle), ['你好', '手写']);
  assert.deepEqual(ui.project.clips[0].mark, mark);
  assert.deepEqual(ui.project.clips[0].videoPrompt.assetIds, ['audio']);
  await call('timeline_control', { action: 'select', clipIds: ['b', 'a'] });
  assert.deepEqual(ui.selection, ['b', 'a']);
  await call('timeline_control', { action: 'unfinished' });
  assert.deepEqual(ui.selection, ['a']);
  for (const action of ['play', 'pause']) {
    await call('timeline_control', { action });
    assert.equal(ui.playing, action === 'play');
  }
});

test('批次、依赖、进度、错误可追踪，回查与重排只操作本项目，不返回原始输入', async () => {
  const { ui, call } = assistant();
  ui.records = [
    { id: 'one', batchId: 'batch', status: 'completed' },
    { id: 'two', batchId: 'batch', dependsOn: 'one', status: 'failed', error: '超时 https://private/token', input: { token: 'secret' } },
    { id: 'three', status: 'running', progress: { done: 1, total: 4 } },
  ];
  const state = await call('get_storyboard');
  assert.equal(state.jobs[1].batchId, 'batch');
  assert.equal(state.jobs[2].progress, 25);
  assert(!/private|secret/.test(JSON.stringify(state)));
  const result = await call('get_generation_status', { batchId: 'batch' });
  assert.equal(result.jobs.length, 2);
  assert.equal(result.jobs[1].dependsOn, 'one');
  assert.match(result.jobs[1].error, /超时/);
  ui.control = (action, ids) => {
    assert.equal(action, 'query');
    assert.deepEqual(ids, ['two']);
    return { jobs: [{ id: 'two', status: 'queued' }] };
  };
  assert.equal((await call('query_generation', { jobId: 'two' })).status, 'queued');
  ui.reorder = (...args) => assert.deepEqual(args, ['one','three',true]);
  await call('reorder_generation', { jobId: 'two', targetId: 'three', after: true });
  await assert.rejects(call('control_generation', { action: 'cancel', jobIds: ['one','outside'] }), /找不到任务/);
});

test('重试走 UI 恢复入口，区分重裁的新 ID 与原地重试，批量返回各自结果', async () => {
  const { ui, call } = assistant();
  ui.records = ['legacy','crop','failed'].map(id => ({ id, status: 'failed' }));
  ui.retry = job => {
    if (job.id === 'crop') return 'new';
    if (job.id === 'failed') throw Error('无法恢复');
    return { jobs: [{ id: job.id, status: 'queued' }] };
  };
  const { results } = await call('control_generation', { action: 'retry', jobIds: ui.records.map(j => j.id) });
  assert.deepEqual(results, [{ jobId: 'legacy', status: 'queued' },
    { jobId: 'new', originalJobId: 'crop', submitted: true }, { jobId: 'failed', error: '无法恢复' }]);
  await assert.rejects(call('control_generation', { action: 'deleteEdit', jobId: 'crop' }), /未知/);
});

test('要求故事板时批量视频只提交已生成整板的片段，关闭后允许全部片段', async () => {
  const { ui, call } = assistant();
  const plan = () => call('generate_video', { clipIds: ['a', 'b'], dryRun: true });
  ui.boardClips = new Set(['b']);
  assert.deepEqual((await plan()).ids, ['b']);
  ui.boardClips.clear();
  assert.deepEqual((await plan()).ids, []);
  ui.boardClips = null;
  assert.deepEqual((await plan()).ids, ['a', 'b']);
});

test('预检不上传或入队，批量按缺视频筛选并支持图生图，设定可混合生成', async t => {
  imageHost(t);
  const { ui, call } = assistant();
  ui.project.assets.push({ id: 'movie', type: 'video' });
  ui.project.clips[0].sourceId = 'movie';
  ui.project.clips[1].videoPrompt.assetIds = ['img'];
  const plan = await call('generate_batch', { action: 'both', imageMode: 'image_to_image',
    clipIds: ['a','b'], missingOnly: true, dryRun: true });
  assert.equal(plan.taskCount, 2);
  assert.deepEqual(plan.ids, ['b']);
  assert.equal(plan.submitted, false);
  assert.equal((await call('generate_video', { clipIds: ['a'], missingOnly: true })).count, 0);
  let items;
  ui.submitBatch = (_, rows) => { items = rows; };
  await call('generate_batch', { clipIds: ['a'], action: 'image' });
  assert(items[0].image && !items[0].video);
  ui.project.assetPrompts = [{ id: 'v', name: '猫', type: 'voice', prompt: '喵' },
    { id: 'p', name: '场景', type: 'scene', prompt: '花园' }];
  await call('generate_presets', { promptIds: ['v','p'], voices: [{ speakerId: 'v', voiceId: 'cat' }] });
  assert.equal(items[0].audio.voiceId, 'cat');
  assert.equal(items[1].image.input.prompt, '花园');
  ui.jobs = [{ promptId: 'v' }];
  await assert.rejects(call('generate_presets', { promptIds: ['v'] }), /入队/);
});

test('版本切换与重新生成保留目标，封面独立选择，统计仅返回汇总', async t => {
  imageHost(t);
  const { ui, call } = assistant();
  ui.project.assets.push({ id: 'next', name: '新图', type: 'image', versionRootId: 'img', imagePrompt: '雪山' });
  ui.project.clips[0].sourceId = 'img';
  await call('set_asset_version', { assetId: 'next', clipId: 'a' });
  assert.equal(ui.project.clips[0].sourceId, 'next');
  assert.equal((await call('list_asset_versions', { assetId: 'img' })).versions[0].current, 'next');
  ui.records = [{ boardId: 'board', id: 'cover', cover: true, status: 'completed', images: [{ id: 'cover1' }] }];
  ui.saveCover = input => assert.equal(input.imageId, 'cover1');
  await call('set_project_cover', { imageId: 'cover1' });
  await assert.rejects(call('set_project_cover', { imageId: 'img' }), /封面/);
  ui.submitImage = (form, _, target) => {
    if (form.cover) assert.equal(form.ratio, '3:4');
    else {
      assert.equal(form.prompt, '雪山');
      assert.equal(target.versionRootId, 'img');
    }
    return 'image';
  };
  await call('generate_cover', { prompt: '山水' });
  await call('regenerate_asset', { assetId: 'next', clipId: 'a' });
  ui.getStats = () => ({ cost: 0.06, unknown: 0, counts: { image: 2 }, rows: ['private'] });
  assert.deepEqual(await call('get_usage_stats', { start: 1, end: 2 }),
    { start: 1, end: 2, cost: 0.06, unknown: 0, counts: { image: 2 } });
});

test('局部修改只提交，应用时按任务定位片段并拒绝原片变化', async () => {
  const { ui, call } = assistant();
  ui.project.assets.push({ type: 'video', id: 'source' });
  ui.project.clips[1].sourceId = 'source';
  ui.submitEdit = (clip, edit) => {
    ui.records.push({ id: 'edit', clip: clip.id, edit, status: 'queued', sourceId: clip.sourceId });
    return 'edit';
  };
  await call('edit_video_segment', { clipId: 'b', start: 1, stop: 2, note: '改成夜景' });
  await assert.rejects(call('apply_video_edit', { jobId: 'edit' }), /已完成/);
  Object.assign(ui.records[0], { status: 'completed', video: { id: 'part' } });
  ui.mergeEdit = (job, clip) => { assert.equal(clip.id, 'b'); return 'merged'; };
  assert.equal((await call('apply_video_edit', { jobId: 'edit' })).assetId, 'merged');
  ui.project.clips[1].sourceId = 'img';
  await assert.rejects(call('apply_video_edit', { jobId: 'edit' }), /原片/);
});

test('导出引用素材 ZIP 时包含项目 JSON，排除未引用素材', async t => {
  imageHost(t);
  const { ui, call } = assistant();
  ui.project.clips[0].sourceId = 'img';
  ui.project.assets.push({ id: 'unused', type: 'image' });
  t.mock.method(globalThis, 'fetch', async () => new Response(new Blob(['img'], { type: 'image/jpeg' })));
  window.AgentSpaces.downloadZip = files => {
    assert.equal(files.length, 2);
    assert.equal(files[1].filename, 'project.json');
  };
  assert.equal((await call('export_assets', { referencedOnly: true })).count, 1);
});

test('音视频重生成复用原参数，图片可独立绑定设定，历史成片可恢复', async t => {
  imageHost(t);
  const { ui, call } = assistant();
  ui.project.assets.push({ id: 'speech', type: 'audio', audioPrompt: '早上好' },
    { id: 'video', type: 'video', generated: true, generatedClipId: 'a', duration: 3,
      videoPrompt: { ...ui.project.clips[0].videoPrompt, assetIds: ['img'] } });
  ui.project.assetPrompts = [{ id: 'scene', name: '清晨', prompt: '晨光', type: 'scene' }];
  ui.records = [{ id: 'old', audio: { id: 'speech' }, settings: { plugin: 'fish-audio', voiceId: 'voice' },
    usage: { model: 's1' } }];
  ui.submitAudio = (form, target) => {
    assert.equal(target.assetId, 'speech');
    assert.deepEqual(form, { plugin: 'fish-audio', model: 's1', voiceId: 'voice', prompt: '早上好' });
    return 'audio-job';
  };
  ui.submitVideo = (video, _, target) => {
    assert.equal(target.assetId, 'video');
    assert.equal(video.regenerateId, 'video');
    assert.deepEqual(video.videoPrompt.assetIds, ['img']);
    return 'video-job';
  };
  ui.submitImage = form => { assert.equal(form.promptId, 'scene'); return 'image-job'; };
  assert.equal((await call('regenerate_asset', { assetId: 'speech' })).jobId, 'audio-job');
  assert.equal((await call('regenerate_asset', { assetId: 'video' })).jobId, 'video-job');
  assert.equal((await call('generate_image', { promptId: 'scene', prompt: '早晨' })).jobId, 'image-job');
  await call('set_asset_version', { clipVideo: true, clipId: 'a', assetId: 'video' });
  assert.equal(ui.project.clips[0].sourceId, 'video');
  await assert.rejects(call('set_asset_version', { clipVideo: true, clipId: 'b', assetId: 'video' }), /历史成片/);
});

test('浏览历史项目时允许两种新建工具，保留确认弹窗、提交和其他写操作的保护', async () => {
  for (const project of [null, fixture().project]) {
    const ui = { ...fixture(), project, modal: 'history' };
    let imports = 0, guarded = 0;
    ui.importProject = async () => 'new-' + ++imports;
    const call = (name, input = {}) => api[name]({ editor: ui.editor, ...input }, {
      requestClient: (_, { name, input }) => runTool(name, input, ui),
    });
    const json = { title: '导入', clips: [{ duration: 3 }] };
    const create = () => call('create_project_from_json', { json });
    ui.runInHistory = null;
    await assert.rejects(create(), /弹窗/);
    ui.runInHistory = async action => { guarded++; return action(); };
    await assert.rejects(call('open_project', { boardId: 'other' }), /弹窗/);
    ui.blocked = true;
    await assert.rejects(create(), /等待/);
    ui.blocked = false;
    ui.modal = 'import';
    await assert.rejects(create(), /弹窗/);
    ui.modal = 'history';
    assert.equal((await create()).boardId, 'new-1');
    assert.equal((await call('create_project', json)).boardId, 'new-2');
    assert.equal(guarded, 2);
  }
});

test('assign_image 将已引用的九张图片绑定到设定，补全关联片段，重开后没有占位或重复引用', async () => {
  const { ui, call } = assistant();
  const assetPrompts = Array.from({ length: 9 }, (_, i) => ({
    id: 'p' + i, type: ['character', 'scene', 'prop'][i % 3], name: '设定' + i, prompt: '内容' + i,
  }));
  const assets = assetPrompts.map((_, i) => ({ id: 'img' + i, url: 'https://example.org/' + i + '.jpg' }));
  const ids = assets.map(a => a.id);
  const promptIds = assetPrompts.map(p => p.id);
  ui.project = normalize({ assets, assetPrompts, clips: [
    { id: 'existing', duration: 3, promptIds, videoPrompt: { assetIds: ids } },
    { id: 'missing', duration: 3, promptIds },
    { id: 'frames', duration: 3, promptIds, videoPrompt: { mode: 'frames2video', assetIds: ['img0'] } },
    { id: 'other', duration: 3 },
  ] });
  assert.equal(libraryByType(ui.project, 'image').pending.length, 9);
  for (const i of [8, 4, 7, 0, 1, 2, 3, 5, 6, 0]) {
    const result = await call('assign_image', { promptId: promptIds[i], assetId: ids[i] });
    assert.deepEqual(result.clipIds, ['existing', 'missing']);
  }
  const saved = normalize(JSON.parse(JSON.stringify(ui.project)));
  assert.equal(libraryByType(saved, 'image').pending.length, 0);
  assert.deepEqual(saved.assets.map(a => a.promptId), promptIds);
  assert.deepEqual(saved.assets.map(a => a.promptName), assetPrompts.map(p => p.name));
  assert.deepEqual(saved.clips.map(c => c.videoPrompt.assetIds), [ids, ids, ['img0'], []]);
  assert.ok(referenceSlots(saved.clips[0], saved, saved.assets).every(slot => !slot.pending));
  assert.equal((await call('get_storyboard')).assets[0].promptId, 'p0');
});

test('assign_image 拒绝错误类型、跨设定改绑和生成中的设定，替换旧图时同步提示词', async () => {
  const { ui, call } = assistant();
  ui.project.assetPrompts = [{ type: 'character', id: 'hero', name: '人物' },
    { type: 'scene', id: 'room', name: '房间' }, { type: 'voice', id: 's', name: '音色' }];
  ui.project.assets.push({ type: 'audio', id: 'audio' }, { type: 'image', id: 'old', promptId: 'hero' });
  const clip = ui.project.clips[0];
  clip.promptIds = ['hero'];
  clip.videoPrompt = { ...clip.videoPrompt, assetIds: ['old'], prompt: '特写 @[old]' };
  const bind = (assetId, promptId) => call('assign_image', { assetId, promptId });
  await assert.rejects(bind('audio', 'hero'), /图片/);
  await assert.rejects(bind('img', 's'), /设定/);
  await assert.rejects(bind('img', 'unknown'), /设定/);
  await assert.rejects(bind('old', 'room'), /已绑定/);
  ui.jobs = [{ promptId: 'hero' }];
  await assert.rejects(bind('img', 'hero'), /正在生成/);
  ui.jobs = [];
  await bind('img', 'hero');
  assert.equal(ui.project.clips[0].videoPrompt.prompt, '特写 @[img]');
  assert.deepEqual(ui.project.clips[0].videoPrompt.assetIds, ['img']);
});
