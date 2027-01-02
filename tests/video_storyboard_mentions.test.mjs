import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generation, mergeGenerated, normalize } from '../video_storyboard/src/model.js';
import { imagePromptText } from '../video_storyboard/src/images.js';
import { editPrompt, filterMentions, imageMentionOptions, mentionAction, mentionOptions, promptDocument, removeMention, resolveImageMentions } from '../video_storyboard/src/mentions.js';

const raw = JSON.parse(readFileSync(new URL('../video_storyboard/skills/video-to-storyboard/example.json', import.meta.url)));
const mentions = doc => doc.content.flatMap(line => line.content.filter(n => n.type === 'mention').map(n => n.attrs));

test('点击待生成提及按设定类型打开表单，保留图片提示词、音色描述和试音句', () => {
  const { clips: [clip], assetPrompts } = normalize(raw);
  const items = mentionOptions(clip, [], assetPrompts);
  for (const preset of assetPrompts) {
    const action = mentionAction(items.get('preset:' + preset.id), clip);
    assert.deepEqual(action, preset.type === 'voice'
      ? { type: 'createAudio', voice: preset, initialPrompt: preset.prompt }
      : { type: 'createImage', clip, preset, initialPrompt: preset.prompt });
  }
});

test('点击已有提及优先预览实际引用版本，手动引用按媒体 ID 区分图片、视频和音频', () => {
  const { clips: [clip], assetPrompts } = normalize(raw);
  const face = { id: 'face', promptId: 'C1', type: 'image', name: '阿岚' };
  const current = { ...face, id: 'latest', currentVersion: true };
  const voice = { id: 'voice', promptId: 'S1', type: 'audio', name: '阿岚' };
  const movie = { id: 'movie', type: 'video', name: '阿岚' };
  clip.videoPrompt.assetIds = [face.id, voice.id, movie.id];
  const items = mentionOptions(clip, [current, face, voice, movie], assetPrompts);
  assert.deepEqual(mentionAction(items.get('preset:C1'), clip), { type: 'preview', asset: face });
  assert.equal(mentionAction(items.get('preset:S1'), clip), voice);
  assert.equal(mentionAction(items.get('asset:voice'), clip), voice);
  assert.deepEqual(mentionAction(items.get('asset:movie'), clip), { type: 'preview', asset: movie });
  assert.deepEqual(mentionAction(items.get('asset:latest'), clip), { type: 'preview', asset: current });
});

test('未生成的四类 Mixed 都是独立提及，生成后同名人物和音色分别更新，重开保留原文', () => {
  const board = normalize(raw);
  const clip = board.clips[0];
  const pending = mentionOptions(clip, [], board.assetPrompts);
  const doc = promptDocument(clip, pending);
  assert.deepEqual(mentions(doc).map(m => m.kind), ['character', 'voice', 'character', 'prop', 'scene', 'scene', 'prop']);
  assert.ok(mentions(doc).every(m => m.pending));
  assert.deepEqual(editPrompt(clip, doc, pending, []), { videoPrompt: clip.videoPrompt, promptIds: clip.promptIds });
  const image = { type: 'image', id: 'face', url: 'sample:1', name: '阿岚', promptId: 'C1' };
  const saved = normalize(mergeGenerated(board, [{ status: 'completed', images: [image] }]));
  const next = saved.clips[0];
  const items = mentionOptions(next, saved.assets, saved.assetPrompts);
  const ready = promptDocument(next, items);
  assert.deepEqual(mentions(ready).map(m => m.pending), [false, true, false, true, true, true, true]);
  assert.equal(items.get('preset:C1').visible, false);
  assert.equal(items.get('asset:face').visible, true);
  assert.equal(next.videoPrompt.prompt, clip.videoPrompt.prompt);
  assert.ok(generation(next, saved.assets).input.prompt.startsWith('阿岚{{Mixed 1}}穿'));
  const deleted = structuredClone(ready);
  deleted.content[0].content.splice(1, 1);
  assert.deepEqual(editPrompt(next, deleted, items, saved.assets).videoPrompt.assetIds, ['face']);
  deleted.content[2].content = deleted.content[2].content.filter(n => n.attrs?.id !== 'preset:C1');
  const patch = editPrompt(next, deleted, items, saved.assets);
  assert.deepEqual(patch.promptIds, ['L1', 'D1', 'S1']);
  assert.deepEqual(patch.videoPrompt.assetIds, []);
  assert.ok(patch.videoPrompt.prompt.startsWith('阿岚{{ Mixed3 }}穿'));
  const undo = { ...next, ...patch };
  assert.deepEqual(editPrompt(undo, ready, mentionOptions(undo, saved.assets, saved.assetPrompts), saved.assets).videoPrompt.assetIds, ['face']);
  assert.ok(removeMention(next, image).startsWith('阿岚{{ Mixed4 }}穿'));
});

test('从空片段插入待生成设定，重复提及只关联一次，保留空行与同 ID 真实素材', () => {
  const media = { id: 'C1', type: 'image', name: '上传图片', url: 'sample:1' };
  const clip = normalize({ clips: [{ duration: 3, prompt: '甲\n\n乙' }] }).clips[0];
  const options = mentionOptions(clip, [media], raw.assetPrompts);
  const doc = promptDocument(clip, options);
  const node = id => ({ type: 'mention', attrs: options.get(id).attrs });
  doc.content[0].content.push(node('preset:C1'), node('asset:C1'));
  doc.content[2].content.push(node('preset:C1'));
  const edited = { ...clip, ...editPrompt(clip, doc, options, [media]) };
  assert.deepEqual(edited.promptIds, ['C1']);
  assert.deepEqual(edited.videoPrompt.assetIds, ['C1']);
  assert.equal(edited.videoPrompt.prompt, '甲{{ Mixed1 }}@[C1]\n\n乙{{ Mixed1 }}');
  assert.equal(generation(edited, [media]).input.prompt, '甲{{Mixed 1}}\n\n乙');
  doc.content[2].content.pop();
  assert.deepEqual(editPrompt(edited, doc, options, [media]).promptIds, ['C1']);
});

test('旧项目按首次提及显示待生成设定，首尾帧选择器只列真实图片', () => {
  const clip = normalize({ ...raw, clips: [{ duration: 5, promptIds: ['C1', 'S1'], prompt: '阿岚看向阿岚。' }] }).clips[0];
  const items = mentionOptions(clip, [], raw.assetPrompts);
  assert.equal(mentions(promptDocument(clip, items)).length, 2);
  assert.equal(clip.videoPrompt.prompt, '阿岚看向阿岚。');
  clip.videoPrompt.mode = 'frames2video';
  const frames = mentionOptions(clip, [{ id: 'a', type: 'image', name: '图' }, { id: 'b', type: 'audio', name: '音' }], raw.assetPrompts);
  assert.deepEqual([...frames.values()].filter(a => a.visible).map(a => a.attrs.id), ['asset:a']);
});

test('镜头对象按本段编号解析设定图，优先片段选图，不混入音色、整板或其他镜头', async () => {
  const { shotImageDraft, shotPreviews, promptSpans } = await import('../video_storyboard/src/shotTimes.js');
  const { shotObjects } = await import('../video_storyboard/src/shotObjects.js');
  const { clips: [clip], assetPrompts } = normalize(raw);
  const assets = [['new','C1'],['chosen','C1'],['light','L1'],['base','D1'],['voice','S1'],['board']]
    .map(([id,promptId]) => ({id, name:id, promptId, currentVersion:id==='new', type:id==='voice'?'audio':'image'}));
  clip.videoPrompt.assetIds = ['board','voice','chosen','light'];
  const [shot] = shotPreviews(clip.videoPrompt.prompt);
  const draft = shotImageDraft(clip, shot, assets, assetPrompts);
  assert.deepEqual(draft.objectPromptIds, ['C1','D1','L1']);
  assert.deepEqual(draft.form.assetIds, ['chosen','base','light']);
  assert.doesNotMatch(draft.form.prompt, /对象：|Mixed/);
  assert.equal(promptSpans(shot.body).filter(s => s.kind==='objects').length, 1);
  assert.deepEqual(shotObjects(clip, '对象：@[light] {{ Mixed4 }} @[light]', assets).objectImageIds,['light']);
  assert.deepEqual(shotImageDraft(clip,{...shot,body:'对象：无\n画面：空镜'},assets).form.assetIds,[]);
  assert.deepEqual(shotImageDraft(clip,{...shot,row:{form:{assetIds:['board']}}},assets).form.assetIds,['board']);
  assert.doesNotMatch(generation(clip,assets).input.prompt,/对象：/);
});

test('整板标注只关联实际圈到的镜头，跨格去重，不包含只接触边界的相邻格', async () => {
  const { markedCells } = await import('../video_storyboard/src/shotObjects.js');
  const layout = {rects:[[0,0],[50,0],[0,50],[50,50]].map(([x,y],id)=>({id,rect:[x,y,50,50]}))};
  const box = {points:[[10,10],[50,10],[50,50],[10,50]]};
  const triangle = {points:[[10,10],[85,10],[10,85]]};
  assert.deepEqual(markedCells(layout,[box]),[0]);
  assert.deepEqual(markedCells(layout,[box,triangle]),[0,1,2]);
});

test('图片提示词按对象名称搜索，重复引用只附一张图，提交按参考图顺序编号', () => {
  const assets = ['背景', '定妆图', '灯', '桌', '椅'].map((name, i) => ({ id: String(i), name, type: 'image' }));
  assets[1].promptId = 'person';
  const presets = [{ id: 'person', type: 'character', name: '阿岚' }];
  const form = { mode: 'image_to_image', assetIds: ['0'], prompt: '背景' };
  const items = imageMentionOptions(form, assets, presets);
  assert.equal(items.get('asset:1').attrs.label, '阿岚 · 人物 · 定妆图');
  const doc = promptDocument({ videoPrompt: { ...form, prompt: '@[1]走近@[1]' } }, items);
  const { videoPrompt } = editPrompt({ videoPrompt: form }, doc, items, assets);
  assert.deepEqual(videoPrompt.assetIds, ['0', '1']);
  assert.equal(imagePromptText(videoPrompt, assets), '定妆图（参考图2）走近定妆图（参考图2）');
  assert.equal(imagePromptText({ ...videoPrompt, mode: 'text_to_image' }, assets), '定妆图走近定妆图');
  const cleared = editPrompt({ videoPrompt }, promptDocument({ videoPrompt: form }, items), items, assets);
  assert.deepEqual(cleared.videoPrompt.assetIds, ['0']);
  const full = imageMentionOptions({ ...form, assetIds: ['0', '1', '2', '3'] }, assets, presets);
  assert.equal(full.get('asset:1').visible, true);
  assert.equal(full.get('asset:4').visible, false);
});

test('图片待生成引用排除音色，去重预留名额，异步生成按实际素材回填并保留其余标签', () => {
  const presets = [
    { id: 'P', name: '怀表', type: 'prop', prompt: '黄铜怀表' },
    { id: 'S', name: '街角', type: 'scene', prompt: '街道' },
    { id: 'V', name: '旁白', type: 'voice' },
  ];
  const form = { prompt: '', assetIds: ['base', 'other'] };
  const items = imageMentionOptions(form, [], presets);
  assert.ok(!items.has('preset:V'));
  const prop = items.get('preset:P');
  assert.ok(prop.visible && prop.attrs.pending);
  assert.equal(mentionAction(prop, {}).initialPrompt, '黄铜怀表');
  const doc = { content: [{ content: ['P', 'S', 'P'].map(id => ({ type: 'mention', attrs: items.get('preset:' + id).attrs })) }] };
  const { videoPrompt, promptIds } = editPrompt({ videoPrompt: form }, doc, items, []);
  const draft = { ...videoPrompt, promptIds };
  assert.deepEqual(promptIds, ['P', 'S']);
  const photo = { id: 'photo', type: 'image', promptId: 'P' };
  const full = imageMentionOptions(draft, [{ id: 'extra', type: 'image' }], presets);
  assert.equal(full.get('asset:extra').visible, false);
  assert.equal(full.get('preset:P').visible, true);
  const partial = resolveImageMentions(draft, [photo]);
  assert.deepEqual(partial.promptIds, ['S']);
  assert.equal(partial.prompt, '@[photo]{{ Mixed1 }}@[photo]');
  assert.deepEqual(partial.assetIds, ['base', 'other', 'photo']);
  const done = resolveImageMentions(partial, [photo, { id: 'road', type: 'image', promptId: 'S' }]);
  assert.deepEqual(done.promptIds, []);
  assert.equal(done.prompt, '@[photo]@[road]@[photo]');
  assert.deepEqual(done.assetIds, ['base', 'other', 'photo', 'road']);
});

test('重生整版按镜头引用对象图，保留底图、片段已选版本和局部编号，待生成对象回填后按附件顺序提交', async () => {
  const { regenerateBoardInput } = await import('../video_storyboard/src/storyCanvas.js');
  const { layoutFor } = await import('../video_storyboard/src/story.js');
  const presets = [
    { id: 'C', type: 'character', name: '小雨' }, { id: 'P', type: 'prop', name: '雨伞' },
    { id: 'L', type: 'scene', name: '山路' }, { id: 'V', type: 'voice', name: '旁白' },
  ];
  const assets = [
    { id: 'new', type: 'image', promptId: 'C', name: '新版', currentVersion: true },
    { id: 'actor', type: 'image', promptId: 'C', name: '定妆照' },
    { id: 'road', type: 'image', promptId: 'L', name: '山路图' },
  ];
  const clip = { promptIds: ['C', 'L', 'V'], videoPrompt: { assetIds: ['actor'] } };
  const slots = [{ body: '对象：{{ Mixed1 }} {{ Mixed2 }} {{ Mixed3 }}' }, {}, {}];
  const cells = [
    { id: '1', description: '小雨走上山路，小雨回头。' },
    { id: '2', description: '撑开雨伞。', script: { prompt: '对象：{{ Mixed1 }} @[actor]', promptIds: ['P'] } },
    { id: '3', description: '锁定' },
  ];
  const board = { layout: layoutFor(cells, '4:3') };
  const draft = regenerateBoardInput(board, cells, ['1', '2'], clip, slots, assets, presets);
  assert.deepEqual(draft.objectImageIds, ['actor', 'road']);
  assert.deepEqual(draft.promptIds, ['P']);
  assert.match(draft.prompt, /小雨@\[actor\]走上山路@\[road\]，小雨回头/);
  assert.doesNotMatch(draft.prompt, /锁定|旁白|新版/);
  const form = { mode: 'image_to_image', assetIds: ['base', ...draft.objectImageIds], prompt: draft.prompt, promptIds: draft.promptIds };
  const doc = promptDocument({ videoPrompt: form, promptIds: form.promptIds }, imageMentionOptions(form, assets, presets));
  assert.deepEqual(mentions(doc).map(t => t.id), ['asset:actor', 'asset:road', 'asset:actor', 'preset:P']);
  assets.push({ id: 'umbrella', name: '道具图', promptId: 'P', type: 'image' });
  const ready = resolveImageMentions(form, assets);
  const text = imagePromptText(ready, assets);
  assert.match(text, /定妆照（参考图2）走上山路山路图（参考图3）/);
  assert.match(text, /雨伞道具图（参考图4）/);
  assert.doesNotMatch(text, /Mixed|@\[/);
});

test('重生整版兼容纯文本对象名，超过三张对象图时保留所有引用', async () => {
  const { regenerateBoardInput } = await import('../video_storyboard/src/storyCanvas.js');
  const { layoutFor } = await import('../video_storyboard/src/story.js');
  const presets = ['人物甲', '人物乙', '人物丙', '人物丁'].map(name => ({ id: name, name, type: 'character' }));
  const assets = presets.map(({ id }) => ({ id, name: id, promptId: id, type: 'image' }));
  const clip = { videoPrompt: { assetIds: [] } };
  const cells = [{ id: '1', description: '画面：人物甲与人物乙、人物丙、人物丁交谈。' }];
  const draft = regenerateBoardInput({ layout: layoutFor(cells, '4:3') }, cells, ['1'], clip, [{ body: '画面：集体交谈' }], assets, presets);
  assert.equal(draft.prompt.match(/@\[/g).length, 4);
  assert.match(draft.prompt, /人物甲@\[人物甲\].*人物丁@\[人物丁\]交谈/);
});

test('整板补图只标缺图格，单独生图可引用四张图，空描述不插入标签', async () => {
  const { storyImageReferences, boardImageReferences, fillBoardInput } = await import('../video_storyboard/src/storyCanvas.js');
  const { layoutFor } = await import('../video_storyboard/src/story.js');
  const presets = ['小雨', '街道', '路灯', '雨伞'].map((name, i) => ({ id: 'p'+i, name, type: 'prop' }));
  const assets = presets.map(({ id, name }) => ({ id: name, name, type: 'image', promptId: id }));
  const script = { promptIds: presets.map(p => p.id), videoPrompt: { assetIds: [], prompt: '对象：{{ Mixed1 }} {{ Mixed2 }} {{ Mixed3 }} {{ Mixed4 }}' } };
  const text = '小雨站在街道的路灯下，撑着雨伞。';
  const single = storyImageReferences([{ text, script }], assets, presets, 4);
  assert.equal(single.prompts[0].match(/@\[/g).length, 4);
  assert.equal(storyImageReferences([{ text: '', script }], assets, presets, 4).prompts[0], '');
  const cells = [{ id: 'a', description: '已有图' }, { id: 'b', description: text }];
  const refs = boardImageReferences(cells, ['b'], script, [{ body: '' }, { body: script.videoPrompt.prompt }], assets, presets);
  const fill = fillBoardInput({ layout: layoutFor(cells, '4:3') }, refs.cells, ['b']);
  assert.equal(fill.prompt.match(/@\[/g).length, 4);
  assert.doesNotMatch(fill.prompt, /已有图/);
  assert.match(fill.prompt, /@\[雨伞\]/);
  assert.equal(cells[1].description, text);
});

test('批量故事板保留全部四张对象图，并与提示词引用顺序一致', async () => {
  const { gridPlan } = await import('../video_storyboard/src/batch.js');
  const assetPrompts = ['小雨', '街道', '路灯', '雨伞'].map((name, i) => ({ id: 'p'+i, name, type: 'prop' }));
  const assets = assetPrompts.map(({ id, name }) => ({ id: name, name, type: 'image', promptId: id }));
  const clip = { id: 'c', promptIds: assetPrompts.map(p => p.id), videoPrompt: { assetIds: assets.map(a => a.id),
    prompt: '镜头 1｜段内 0–2 秒｜原片 0–2 秒\n对象：{{ Mixed1 }} {{ Mixed2 }} {{ Mixed3 }} {{ Mixed4 }}\n画面：小雨站在街道的路灯下，撑着雨伞。' } };
  const plan = gridPlan({ assets, assetPrompts }, clip, []);
  assert.deepEqual(plan.ids, ['小雨', '街道', '路灯', '雨伞']);
  assert.deepEqual([...plan.cells[0].description.matchAll(/@\[([^\]]+)\]/g)].map(m => m[1]), plan.ids);
  assert.equal(clip.videoPrompt.assetIds.length, 4);
});

test('多区域修改意见识别新对象，优先片段选图，跨区去重，排除音色与同名短词', async () => {
  const { storyImageReferences, markedBoardInput } = await import('../video_storyboard/src/storyCanvas.js');
  const { layoutFor } = await import('../video_storyboard/src/story.js');
  const presets = [
    { name: '蓝伞', id: 'blue', type: 'prop' }, { name: '伞', id: 'short', type: 'prop' },
    { name: '石桥', id: 'bridge', type: 'scene' }, { name: '旁白', id: 'voice', type: 'voice' },
  ];
  const assets = ['latest', 'chosen'].map(id => ({ id, type: 'image', name: id, promptId: 'blue', currentVersion: id === 'latest' }));
  const script = { videoPrompt: { assetIds: ['chosen'] } };
  const parts = ['改成蓝伞，旁白不变', '蓝伞移到石桥上'].map(text => ({ text, note: true, script }));
  const refs = storyImageReferences(parts, assets, presets);
  assert.deepEqual(refs.objectImageIds, ['chosen']);
  assert.deepEqual(refs.promptIds, ['bridge']);
  const layout = layoutFor([{id:'shot'}], '4:3');
  const input = markedBoardInput({}, layout, refs.prompts.map(instruction => ({ instruction, points: [[0,0],[50,0],[0,50]] })));
  assert.match(input.prompt, /改成蓝伞@\[chosen\]/);
  assert.match(input.prompt, /蓝伞@\[chosen\]移到石桥\{\{ Mixed1 \}\}上/);
});

test('修改意见保留手选图片和删除操作，跨区重新编号，生成后替换待生成标签', async () => {
  const { editNote, noteReferences } = await import('../video_storyboard/src/storyCanvas.js');
  const presets = ['小雨', '石桥', '蓝伞'].map(name => ({ name, type: 'prop', id: name }));
  const assets = [{ id: 'a', type: 'image', promptId: '蓝伞' }, { id: 'b', type: 'image' }];
  const script = { videoPrompt: { assetIds: [] } };
  let marks = [{ instruction: '' }, { instruction: '' }];
  const edit = (index, prompt, promptIds = []) => {
    marks = editNote(marks, index, { videoPrompt: { prompt }, promptIds }, script, assets, presets);
  };
  edit(0, '改成小雨撑蓝伞');
  assert.equal(marks[0].instruction, '改成小雨{{ Mixed1 }}撑蓝伞@[a]');
  edit(0, '改成小雨{{ Mixed1 }}撑蓝伞', ['小雨']);
  edit(0, '改成小雨{{ Mixed1 }}撑蓝伞。', ['小雨']);
  assert.equal(marks[0].instruction, '改成小雨{{ Mixed1 }}撑蓝伞。');
  edit(1, '@石桥');
  assert.equal(marks[1].instruction, '@石桥');
  edit(1, '{{ Mixed1 }}上出现小雨@[b]', ['石桥']);
  const refs = noteReferences(marks, assets);
  assert.deepEqual(refs.promptIds, ['小雨', '石桥']);
  assert.deepEqual(refs.objectImageIds, ['b']);
  assert.equal(refs.prompts[1], '{{ Mixed2 }}上出现小雨{{ Mixed1 }}@[b]');
  const more = editNote(marks, 1, { videoPrompt: { prompt: marks[1].instruction + '@[a]' },
    promptIds: marks[1].promptIds }, script, assets, presets);
  assert.deepEqual(noteReferences(more, assets).objectImageIds, ['b', 'a']);
  const ready = noteReferences(marks, [...assets, { id: 'c', type: 'image', promptId: '小雨' }]);
  assert.deepEqual(ready.promptIds, ['石桥']);
  assert.equal(ready.prompts[1], '{{ Mixed1 }}上出现小雨@[c]@[b]');
});

test('技能逐镜静帧按形象描述，从对象行关联图片和待生成设定，正文不补人名', async () => {
  const { initialStory, storyText } = await import('../video_storyboard/src/story.js');
  const { boardSlots } = await import('../video_storyboard/src/shotBoard.js');
  const { storyImageReferences } = await import('../video_storyboard/src/storyCanvas.js');
  const project = normalize(raw);
  const clip = project.clips[0];
  const assets = [{ id: 'face', promptId: 'C1', type: 'image', name: '阿岚' }];
  const slots = boardSlots(clip, assets);
  const cell = initialStory(clip, project, slots).cells[0];
  assert.equal(cell.description, raw.clips[0].shotImages[0].form.prompt);
  const script = storyText(clip, slots[0], cell);
  const draft = storyImageReferences([{ text: cell.description, script }], assets, project.assetPrompts, 4);
  assert.match(draft.prompts[0], /黑色短卷发男子/);
  assert.doesNotMatch(draft.prompts[0], /阿岚|运镜|台词|转场|时长/);
  assert.deepEqual(draft.objectImageIds, ['face']);
  assert.deepEqual(draft.promptIds, ['D1', 'L1']);
  assert.match(draft.prompts[0], /@\[face\]/);
});

test('静帧手选版本与待生成引用跨格重排，整板只标记能附带的图片', async () => {
  const { storyImageReferences } = await import('../video_storyboard/src/storyCanvas.js');
  const parts = [
    { text: '左侧@[old]{{ Mixed1 }}', descriptionPromptIds: ['bridge'] },
    { text: '右侧{{ Mixed1 }}{{ Mixed2 }}{{ Mixed3 }}', descriptionPromptIds: ['lamp','bridge','other'] },
  ];
  const assets = [{ id: 'old', type: 'image', promptId: 'coat' }, { id: 'new', type: 'image', promptId: 'coat', currentVersion: true }];
  const board = storyImageReferences(parts, assets);
  assert.deepEqual(board.prompts, ['左侧@[old]{{ Mixed1 }}', '右侧{{ Mixed2 }}{{ Mixed1 }}']);
  assert.deepEqual(board.promptIds, ['bridge', 'lamp']);
  assert.deepEqual(board.objectImageIds, ['old']);
  const ready = storyImageReferences(parts, [...assets, { id: 'b', type: 'image', promptId: 'bridge' }]);
  assert.deepEqual(ready.prompts, ['左侧@[old]@[b]', '右侧{{ Mixed1 }}@[b]']);
  assert.deepEqual(ready.objectImageIds, ['old','b']);
});

test('@ 分类兼容已生成图片、待生成对象、音色及图片数量限制', () => {
  const { clips: [clip], assetPrompts } = normalize(raw);
  const pictures = [
    { id: 'face', type: 'image', name: 'C1-1.png', promptId: 'C1' },
    { id: 'frame', type: 'image', name: '分镜1', imageCategory: 'shot' },
    { id: 'board', type: 'image', name: '整板', storyGrid: true },
  ];
  const options = mentionOptions(clip, [...pictures, { id: 'voice', name: 'S1.wav', type: 'audio', promptId: 'S1' }], assetPrompts);
  const keys = (category, query = '') => filterMentions(options, category, query).map(i => i.attrs.id);
  assert.deepEqual(keys('character', '阿岚'), ['asset:face']);
  assert.deepEqual(keys('character', 'c1'), ['asset:face']);
  assert.deepEqual(keys('scene', '灯塔'), ['preset:L1']);
  assert.deepEqual(keys('prop'), ['preset:D1']);
  assert.deepEqual(keys('voice'), ['asset:voice']);
  assert.deepEqual(keys('all', '阿岚'), ['asset:face', 'asset:voice']);
  assert.deepEqual(keys('shot'), ['asset:frame']);
  assert.deepEqual(keys('storyboard'), ['asset:board']);
  const full = imageMentionOptions({assetIds: ['face']}, pictures, assetPrompts, 1);
  assert.deepEqual(filterMentions(full, 'all', '').map(i => i.attrs.id), ['asset:face']);
});
