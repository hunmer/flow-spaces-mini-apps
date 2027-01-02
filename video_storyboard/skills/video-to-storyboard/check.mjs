import assert from 'node:assert/strict';
import { withoutShotObjects } from '../../src/shotObjects.js';
import { dialogueSubtitle, shotPreviews } from '../../src/shotTimes.js';
import { readFileSync } from 'node:fs';
import { normalize, generation, end, round, markFirstMentions } from '../../src/model.js';

// 仅检查 skill 初稿，不限制编辑器已有项目的剪辑时长和媒体类型。
const raw = JSON.parse(readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, ''));
const project = normalize(raw);
assert(project.clips.length && raw.title?.trim(), '缺少标题或片段');
assert.equal(project.assets.length, 0, '初稿请使用 assetPrompts，不要添加占位素材');
const names = new Map();
for (const preset of project.assetPrompts || []) {
  const count = project.clips.filter(c => c.promptIds?.includes(preset.id)).length;
  const label = preset.name + ' (' + preset.id + ')';
  assert(count, '设定未被片段引用 · ' + label);
  assert(count >= 2, '设定需至少 2 个不同片段引用，单段请改用文字描述 · ' + label);
  names.set(preset.id, preset.name);
}
let cursor = 0;
let sourceOffset, shot = 0;
for (const [i, clip] of project.clips.entries()) {
  const label = '片段 ' + (i + 1);
  assert(raw.clips[i].id && clip.id === raw.clips[i].id, label + ' 缺少稳定 ID 或顺序有误');
  assert.equal(raw.clips[i].start, cursor, label + ' 的开始时间不连续');
  assert(clip.duration >= 2 && clip.duration <= 30 && raw.clips[i].duration === clip.duration, label + ' 时长应为 2–30 秒');
  const { input } = generation(clip, project.assets);
  const tags = new Map();
  for (const [index, id] of (clip.promptIds || []).entries()) {
    const name = names.get(id);
    tags.set(name, (tags.get(name) || '') + '{{ Mixed' + (index + 1) + ' }}');
  }
  const { prompt: expected, missing } = markFirstMentions(input.prompt, tags);
  assert(!missing.size, label + ' 缺少素材名称 · ' + [...missing].join('、'));
  assert.equal(withoutShotObjects(clip.videoPrompt.prompt), expected, label + ' 请在首次提及素材后按 promptIds 顺序标注 Mixed');
  assert.equal(clip.videoPrompt.duration, String(Math.ceil(clip.duration)), label + ' 生成秒数错误');
  assert(clip.imagePrompt?.trim() && input.prompt.trim(), label + ' 缺少图片或视频提示词');
  const visible = new Set((clip.promptIds || []).filter(id => project.assetPrompts.find(p => p.id === id)?.type !== 'voice'));
  const used = new Set();
  const slots = shotPreviews(clip.videoPrompt.prompt);
  assert.equal(clip.shotImages?.length, slots.length, label + ' 每镜须有一条画面分镜提示词');
  for (const [i, { label: name, body, start }] of slots.entries()) {
    const row = clip.shotImages[i];
    assert(row.time === start && row.form.prompt.trim(), name + ' 请核对段内起始秒数和画面分镜提示词');
    assert(!/运镜[：:]|转场[：:]|音效[：:]|时长[：:]|段内.*秒|@\[|\{\{ Mixed/.test(row.form.prompt),
      name + ' 画面分镜提示词只写单帧构图与可见状态');
    const lines = body.split('\n');
    assert(lines[0].startsWith('对象：') && lines.filter(line => /^对象[：:]/.test(line)).length === 1,
      name + ' 标题下须有且仅有一行对象引用');
    const text = lines[0].slice(3).trim();
    if (text === '无') continue;
    assert(/^\{\{ Mixed\d+ \}\}(?: +\{\{ Mixed\d+ \}\})*$/.test(text), name + ' 对象请使用 Mixed 引用或无');
    const ids = [...text.matchAll(/\{\{ Mixed(\d+) \}\}/g)].map(m => clip.promptIds?.[+m[1] - 1]);
    assert(ids.every(id => visible.has(id)), name + ' 对象必须是本段人物、场景或道具，不能引用音色');
    assert.equal(new Set(ids).size, ids.length, name + ' 对象重复');
    ids.forEach(id => used.add(id));
  }
  for (const id of visible) assert(used.has(id), label + ' 设定未绑定到任何镜头 · ' + id);
  const shots = input.prompt.split(/(?=^镜头\s*\d+)/m);
  if (!shots[0].startsWith('镜头')) shots.shift();
  let local = 0;
  for (const text of shots) {
    const header = text.match(/^镜头\s*(\d+)\s*[｜|]\s*段内\s*([\d.]+)\s*[–—-]\s*([\d.]+)\s*秒\s*[｜|]\s*原片\s*([\d.]+)\s*[–—-]\s*([\d.]+)\s*秒/);
    assert(header, label + ' 缺少镜头编号或起止秒数');
    const [n, from, to, original, until] = header.slice(1).map(Number);
    const duration = Number(text.match(/^时长[：:]\s*([\d.]+)\s*秒/m)?.[1]);
    assert.equal(n, ++shot, label + ' 镜头编号不连续');
    assert(duration > 0 && from === local && to === round(local + duration), '镜头 ' + n + ' 段内时间与时长不符');
    sourceOffset ??= original;
    assert(original === round(sourceOffset + cursor + from) && until === round(sourceOffset + cursor + to),
      '镜头 ' + n + ' 原片时间与段内时间不符');
    local = to;
  }
  assert.equal(local, clip.duration, label + ' 逐镜时长之和有误');
  const voices = (project.assetPrompts || []).filter(p => p.type === 'voice' && clip.promptIds?.includes(p.id));
  if (clip.videoPrompt.model.startsWith('wanx3.0')) {
    assert(voices.length <= 5, label + ' 超过万相 3.0 的 5 条音色上限');
  }
  const subtitle = dialogueSubtitle(clip.videoPrompt.prompt);
  assert.equal(raw.clips[i].subtitle, subtitle, label + ' 字幕须与本段台词逐句一致');
  assert(!voices.length || subtitle, label + ' 引用了音色却没有台词');
  cursor = end(clip);
}
console.log('校验通过', project.clips.length, '段，共', cursor, '秒');
