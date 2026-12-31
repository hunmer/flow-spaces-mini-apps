import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, generation } from '../video_storyboard/src/model.js';
import { boardDescription, boardSlots, bindShots, cellRect, videoBoardDraft } from '../video_storyboard/src/shotBoard.js';
import { runTool } from '../video_storyboard/src/agent.js';
import api from '../video_storyboard/src/api.js';

function fixture() {
  const prompt = Array.from({ length: 8 }, (_, i) =>
    '镜头 ' + (13+i) + '｜段内 ' + i + '–' + (i+1) + ' 秒｜原片 ' + (22+i) + '–' + (23+i) + ' 秒\n动作' + i).join('\n');
  const project = normalize({ assets: ['old', 'person', 'board', 'voice'].map(id => ({
    id, type: id === 'voice' ? 'audio' : 'image', url: 'https://example.org/' + id + (id === 'voice' ? '.wav' : '.png')
  })), clips: [{ id: 'c', duration: 8, videoPrompt: { prompt, assetIds: ['person','voice'] },
    shotImages: [{ time: .3, name: '鞋', form: { prompt: '脚步', assetIds: ['person'] }, outputIds: ['old'] }] }] });
  const ui = { editor: 'active', project: { ...project, boardId: 'p' }, jobs: [], records: [], defaultModels: {} };
  const call = (name, params = {}) => api[name]({ editor: ui.editor, ...params }, {
    requestClient: (_, payload) => runTool(payload.name, payload.input, ui)
  });
  return { ui, call };
}

test('六图八镜保持原剧本、人物与音色，故事板排第一，只修改视频草稿', () => {
  const { assets, clips: [clip] } = fixture().ui.project;
  const slots = boardSlots(clip, assets);
  const draft = videoBoardDraft(clip, slots, [0,2,3,4,6,7], 3, 'board');
  assert.deepEqual(draft.videoPrompt.assetIds, ['board','person','voice']);
  assert.deepEqual(clip.videoPrompt.assetIds, ['person','voice']);
  const { input } = generation(draft, assets);
  assert.equal(input.mode, 'mixed2video');
  assert.match(input.prompt, /\{\{Mixed 1\}\} 是3列2行/);
  assert.match(input.prompt, /第2格对应镜头 15/);
  assert.match(input.prompt, /镜头 14、镜头 18没有参考图/);
  assert.ok(input.prompt.endsWith(clip.videoPrompt.prompt));
  const next = videoBoardDraft(draft, slots, [0, 2], 2, 'retry');
  assert.deepEqual(next.videoPrompt.assetIds, ['retry', 'person', 'voice']);
  assert.equal(next.videoPrompt.prompt.split('读图。').length, 2);
  assert.throws(() => videoBoardDraft(clip, slots, [], 3, 'board'), /至少/);
});

test('附加说明随选图变化，自定义说明只用于视频提交，保留原剧本和音色', () => {
  const { assets, clips: [clip] } = fixture().ui.project;
  const slots = boardSlots(clip, assets);
  const initial = structuredClone(clip);
  assert.equal(boardDescription(slots, [], 0), '');
  const note = boardDescription(slots, [0,2,3,4,6,7], 3);
  assert.match(note, /^第一张参考图是3列2行/);
  assert.match(note, /镜头 14、镜头 18没有参考图/);
  assert.doesNotMatch(boardDescription(slots, slots.map(s => s.start), 4), /没有参考图/);
  const custom = '按格子顺序拍摄，保持同一人物。';
  const draft = videoBoardDraft(clip, slots, [0,2], 2, 'board', custom);
  const result = generation(draft, assets);
  assert.equal(result.input.prompt, '{{Mixed 1}} ' + custom + '\n' + initial.videoPrompt.prompt);
  assert.deepEqual(result.refs.map(a => a.id), ['board','person','voice']);
  assert.deepEqual(clip, initial);
  assert.doesNotMatch(generation(clip, assets).input.prompt, /按格子顺序/);
});

test('故事板重开后保留稀疏镜头的网格映射，忽略损坏的映射', () => {
  const { project } = fixture().ui;
  const grid = { clipId: 'c', columns: 3, times: [0, null, 2, 3, 4, 6] };
  project.assets[0].shotGrid = grid;
  assert.deepEqual(normalize(project).assets[0].shotGrid, grid);
  grid.columns = 0;
  assert.equal(normalize(project).assets[0].shotGrid, undefined);
});

test('网格取整不遗漏边缘或重复切片', () => {
  const pixels = new Set();
  for (let i = 0; i < 6; i++) {
    const [x,y,w,h] = cellRect(17,11,3,2,i);
    for (let j=x; j<x+w; j++) for (let k=y; k<y+h; k++) {
      const key = [j,k].join(',');
      assert.ok(j < 17 && k < 11 && !pixels.has(key));
      pixels.add(key);
    }
  }
  assert.equal(pixels.size, 17*11);
});

test('批量回填从素材库到 shotSlots，保留段内偏移、旧图和表单，保存再读一致', async () => {
  const { ui, call } = fixture();
  ui.importAssets = async (paths, bindings) => {
    const items = paths.map((name,i) => ({ id: 'new'+i, type: 'image', name, url: 'https://example.org/'+i+'.png' }));
    const project = { ...ui.project, assets: [...items,...ui.project.assets] };
    ui.project = { ...project, clips: bindShots(project, bindings(items)) };
    return items;
  };
  const res = await call('import_shot_images', { shots: [
    { clipId: 'c', time: 0, paths: ['E:/a.png','E:/b.png'] }, { clipId:'c', time: 4, paths: ['E:/c.png'] }
  ] });
  assert.deepEqual(res.shots.map(s => s.outputIds), [['new0','new1'],['new2']]);
  const result = await call('get_storyboard');
  assert.deepEqual(result.shotSlots[0].outputIds, ['new0','new1','old']);
  assert.deepEqual(result.shotSlots[4].outputIds, ['new2']);
  assert.ok(result.assets.some(a => a.id === 'new2'));
  const [row] = normalize(JSON.parse(JSON.stringify(ui.project))).clips[0].shotImages;
  assert.equal(row.time,.3);
  assert.equal(row.form.prompt,'脚步');
  assert.deepEqual(row.form.assetIds,['person']);
  assert.deepEqual(row.outputIds, ['new0','new1','old']);
});

test('批量回填拒绝失效编辑器、错误时间、重复镜头、非图片和生成中目标，预检失败不上传', async () => {
  const { ui, call } = fixture();
  ui.importAssets = () => assert.fail('不应上传');
  const a = { clipId: 'c', time: 0, paths: ['E:/a.png'] };
  const run = shots => call('import_shot_images', { shots });
  await assert.rejects(call('import_shot_images',{ editor:'old',shots:[a] }), /已切换/);
  await assert.rejects(run([a,{ ...a,time:8 }]), /起始秒数/);
  await assert.rejects(run([a,a]), /合并/);
  await assert.rejects(run([{ ...a, paths:['E:/a.mp4'] }]), /图片路径/);
  ui.jobs.push({ shot:{ clipId:'c',time:.3 } });
  await assert.rejects(run([a]), /正在生成/);
});
