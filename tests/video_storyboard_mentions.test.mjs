import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generation, mergeGenerated, normalize } from '../video_storyboard/src/model.js';
import { imagePromptText } from '../video_storyboard/src/images.js';
import { editPrompt, imageMentionOptions, mentionAction, mentionOptions, promptDocument, removeMention, resolveImageMentions } from '../video_storyboard/src/mentions.js';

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
