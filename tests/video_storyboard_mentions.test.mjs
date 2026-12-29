import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generation, mergeGenerated, normalize } from '../video_storyboard/src/model.js';
import { editPrompt, mentionAction, mentionOptions, promptDocument, removeMention } from '../video_storyboard/src/mentions.js';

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
  assert.deepEqual(mentions(doc).map(m => m.kind), ['character', 'voice', 'scene', 'prop']);
  assert.ok(mentions(doc).every(m => m.pending));
  assert.deepEqual(editPrompt(clip, doc, pending, []), { videoPrompt: clip.videoPrompt, promptIds: clip.promptIds });
  const image = { type: 'image', id: 'face', url: 'sample:1', name: '阿岚', promptId: 'C1' };
  const saved = normalize(mergeGenerated(board, [{ status: 'completed', images: [image] }]));
  const next = saved.clips[0];
  const items = mentionOptions(next, saved.assets, saved.assetPrompts);
  const ready = promptDocument(next, items);
  assert.deepEqual(mentions(ready).map(m => m.pending), [false, true, true, true]);
  assert.equal(items.get('preset:C1').visible, false);
  assert.equal(items.get('asset:face').visible, true);
  assert.equal(next.videoPrompt.prompt, clip.videoPrompt.prompt);
  assert.ok(generation(next, saved.assets).input.prompt.startsWith('阿岚{{Mixed 1}}穿'));
  const deleted = structuredClone(ready);
  deleted.content[0].content.splice(1, 1);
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
