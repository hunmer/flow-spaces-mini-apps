import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalize, generation, end, round } from '../../src/model.js';

// 仅检查 skill 初稿，不限制编辑器已有项目的剪辑时长和媒体类型。
const raw = JSON.parse(readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, ''));
const project = normalize(raw);
assert(project.clips.length && raw.title?.trim(), '缺少标题或片段');
assert.equal(project.assets.length, 0, '初稿请使用 assetPrompts，不要添加占位素材');
let cursor = 0;
let sourceOffset, shot = 0;
for (const [i, clip] of project.clips.entries()) {
  const label = '片段 ' + (i + 1);
  assert(raw.clips[i].id && clip.id === raw.clips[i].id, label + ' 缺少稳定 ID 或顺序有误');
  assert.equal(raw.clips[i].start, cursor, label + ' 的开始时间不连续');
  assert(clip.duration >= 2 && clip.duration <= 30 && raw.clips[i].duration === clip.duration, label + ' 时长应为 2–30 秒');
  const { input } = generation(clip, project.assets);
  assert.equal(clip.videoPrompt.duration, String(Math.ceil(clip.duration)), label + ' 生成秒数错误');
  assert(clip.imagePrompt?.trim() && input.prompt.trim(), label + ' 缺少图片或视频提示词');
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
  const hasDialogue = /\{[^{}]+\}/.test(input.prompt);
  assert(!voices.length || hasDialogue, label + ' 引用了音色却没有台词');
  cursor = end(clip);
}
for (const preset of project.assetPrompts || []) {
  const count = project.clips.filter(c => c.promptIds?.includes(preset.id)).length;
  const label = preset.name + ' (' + preset.id + ')';
  assert(count, '设定未被片段引用 · ' + label);
  if (preset.type === 'character' || preset.type === 'voice') {
    assert(count >= 2, '人物图和音色各需至少 2 个不同片段引用，单段请改用文字描述 · ' + label);
  }
}
console.log('校验通过', project.clips.length, '段，共', cursor, '秒');
