import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import api from '../video_storyboard/src/api.js';
import tools from '../video_storyboard/src/tools.js';
import { runTool, editClips } from '../video_storyboard/src/agent.js';
import { normalize } from '../video_storyboard/src/model.js';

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
