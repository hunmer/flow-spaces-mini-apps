// character-design-presets 单测：四面图/八向图快捷生成预设的构造逻辑。
// 运行：node --experimental-test-module-mocks --test src/utils/character-design-presets.test.js
//
// canvas-constants.js 是依赖聚合点（import 全部节点组件，仅浏览器可加载）；
// workflow.js 的 resolveReferenceImages 依赖 window.AgentSpaces（仅浏览器存在）。
// 两者都先用 mock.module 拦截，再动态 import 被测模块。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';

const DEFAULT_SIZE_STUB = {
  imageDisplay: { w: 260, h: 240 },
  editImage: { w: 290, h: 240 },
  default: { w: 290, h: 240 },
};
mock.module(new URL('./canvas-constants.js', import.meta.url).href, {
  exports: { DEFAULT_SIZE: DEFAULT_SIZE_STUB },
});

// resolveReferenceImages stub：前缀 R: 标记，便于断言「模板 references 已被解析写入」
mock.module(new URL('./workflow.js', import.meta.url).href, {
  exports: {
    resolveReferenceImages: (refs) => (Array.isArray(refs) ? refs.filter(Boolean).map((r) => `R:${r}`) : []),
  },
});

const {
  CHARACTER_DESIGN_KINDS,
  resolveCharacterDesignPrompt,
  characterMainViewUrl,
  buildCharacterDesignPreset,
} = await import('./character-design-presets.js');

const character = {
  id: 'char-1',
  name: '艾拉',
  images: [
    { id: 'img-a', url: 'https://cdn.example.com/a.png', selected: false },
    { id: 'img-b', url: 'https://cdn.example.com/b.png', selected: true },
  ],
  designs: [],
};

test('CHARACTER_DESIGN_KINDS 登记四面图/八向图，复用用户模板 id（char-four-view / char-eight-dir-turnaround）', () => {
  assert.deepEqual(CHARACTER_DESIGN_KINDS, [
    { kind: '四面图', promptId: 'char-four-view' },
    { kind: '八向图', promptId: 'char-eight-dir-turnaround' },
  ]);
});

test('resolveCharacterDesignPrompt 返回整条模板条目，库为空时返回 null', () => {
  const merged = [
    { id: 'other', prompt: '无关提示词' },
    { id: 'char-four-view', prompt: '四面图提示词文本', aspect: '16:9' },
  ];
  // 按 id 复用整条模板（文本+参考图+画幅一起取），而非仅文本
  assert.equal(resolveCharacterDesignPrompt(merged, '四面图'), merged[1]);
  assert.equal(resolveCharacterDesignPrompt(merged, '八向图'), null);
  assert.equal(resolveCharacterDesignPrompt(null, '四面图'), null);
  assert.equal(resolveCharacterDesignPrompt(merged, '未知类型'), null);
});

test('characterMainViewUrl 优先 selected 星标图，回退第一张，无图返回 null', () => {
  assert.equal(characterMainViewUrl(character), 'https://cdn.example.com/b.png');
  assert.equal(characterMainViewUrl({ images: [{ id: 'x', url: 'https://cdn.example.com/x.png', selected: false }] }), 'https://cdn.example.com/x.png');
  assert.equal(characterMainViewUrl({ images: [] }), null);
  assert.equal(characterMainViewUrl(null), null);
});

test('buildCharacterDesignPreset 产出「主视图→图片编辑」节点组（连线+分组+持久化标记）', () => {
  const preset = buildCharacterDesignPreset({ character, kind: '四面图', promptText: 'PROMPT-TEXT' });
  assert.ok(preset);
  // 两节点：imageDisplay（主视图）+ editImage（生成）
  const [ref, gen] = preset.nodes;
  assert.equal(preset.nodes.length, 2);
  assert.equal(ref.type, 'imageDisplay');
  assert.deepEqual(ref.data.images, ['https://cdn.example.com/b.png']);
  assert.equal(gen.type, 'editImage');
  assert.equal(gen.data.params.pickedPrompt, 'PROMPT-TEXT');
  assert.equal(gen.data.params.aspect, '16:9');
  assert.deepEqual(gen.data.characterDesign, { characterId: 'char-1', characterName: '艾拉', kind: '四面图' });
  // 连线 ref → gen，分组包住两节点
  assert.equal(preset.edges.length, 1);
  assert.equal(preset.edges[0].source, ref.id);
  assert.equal(preset.edges[0].target, gen.id);
  assert.equal(preset.groups.length, 1);
  assert.deepEqual([...preset.groups[0].childNodeIds].sort(), [ref.id, gen.id].sort());
  assert.equal(preset.name, '艾拉·四面图');
});

test('buildCharacterDesignPreset 八向图使用 1:1 画幅；无主视图返回 null', () => {
  const preset = buildCharacterDesignPreset({ character, kind: '八向图', promptText: 'X' });
  assert.equal(preset.nodes[1].data.params.aspect, '1:1');
  assert.equal(buildCharacterDesignPreset({ character: { ...character, images: [] }, kind: '四面图', promptText: 'X' }), null);
  assert.equal(buildCharacterDesignPreset({ character: null, kind: '四面图', promptText: 'X' }), null);
});

test('buildCharacterDesignPreset 的 baseParams（上次提交参数）接管 model/size 等，pickedPrompt/aspect 强制覆盖', () => {
  // 无 baseParams：内置默认值兜底（与 initialData(editImage) 一致）
  const plain = buildCharacterDesignPreset({ character, kind: '四面图', promptText: 'P' });
  assert.equal(plain.nodes[1].data.params.model, 'gpt-image-2');
  assert.equal(plain.nodes[1].data.params.size, '1k');
  // 有 baseParams：model/size/count 沿用上次提交值
  const withLast = buildCharacterDesignPreset({
    character,
    kind: '四面图',
    promptText: 'P',
    baseParams: {
      model: 'seedream-4.0', size: '2k', count: 4, concurrency: 2,
      prompt: '上次的自由提示词', aspect: '9:16',
    },
  });
  const params = withLast.nodes[1].data.params;
  assert.equal(params.model, 'seedream-4.0');
  assert.equal(params.size, '2k');
  assert.equal(params.count, 4);
  assert.equal(params.concurrency, 2);
  // 设定图专属字段始终强制：pickedPrompt=本次提示词、prompt 置空、aspect=类型画幅
  assert.equal(params.pickedPrompt, 'P');
  assert.equal(params.prompt, '');
  assert.equal(params.aspect, '16:9');
  // baseParams 为 null/非对象时回到默认值
  const nullBase = buildCharacterDesignPreset({ character, kind: '八向图', promptText: 'P', baseParams: null });
  assert.equal(nullBase.nodes[1].data.params.model, 'gpt-image-2');
});

test('baseParams 残留的提示词库字段（上次模板的参考图/画幅/文本）不进入设定图节点', () => {
  const preset = buildCharacterDesignPreset({
    character,
    kind: '四面图',
    promptText: '本次文本',
    baseParams: {
      model: 'seedream-4.0',
      prompt: '上次的自由提示词',
      pickedPrompt: '上次模板文本',
      pickedPromptId: 'last-template',
      referenceImages: ['https://cdn.example.com/stale-ref.png'],
      aspect: '9:16',
    },
  });
  const params = preset.nodes[1].data.params;
  // 生成参数沿用上次
  assert.equal(params.model, 'seedream-4.0');
  // 提示词库专属字段全部跟随本次（无 promptItem → 无残留、无模板字段）
  assert.equal(params.prompt, '');
  assert.equal(params.pickedPrompt, '本次文本');
  assert.equal(params.pickedPromptId, undefined);
  assert.equal(params.referenceImages, undefined);
  assert.equal(params.aspect, '16:9');
});

test('buildCharacterDesignPreset 传入 promptItem 时按模板整条复用（id+参考图+画幅），优先于 promptText/类型画幅', () => {
  const promptItem = {
    id: 'char-four-view',
    prompt: '模板提示词文本',
    aspect: '21:9',
    references: ['assets/references/char/ref1.png', '@data/references/face.png'],
  };
  const preset = buildCharacterDesignPreset({ character, kind: '四面图', promptText: '旧文本', promptItem });
  const params = preset.nodes[1].data.params;
  // 文本以模板为准
  assert.equal(params.pickedPrompt, '模板提示词文本');
  // 记录复用来源模板 id
  assert.equal(params.pickedPromptId, 'char-four-view');
  // 模板参考图经 resolveReferenceImages 解析后写入（与「📋 提示词库」onPick 同构）
  assert.deepEqual(params.referenceImages, [
    'R:assets/references/char/ref1.png',
    'R:@data/references/face.png',
  ]);
  // 模板画幅优先于类型默认画幅
  assert.equal(params.aspect, '21:9');

  // 无 references 的模板：不写 referenceImages / pickedPromptId 缺省无碍
  const noRefs = buildCharacterDesignPreset({
    character, kind: '八向图', promptText: 'T',
    promptItem: { id: 'x', prompt: 'Y' },
  });
  assert.equal(noRefs.nodes[1].data.params.pickedPrompt, 'Y');
  assert.equal(noRefs.nodes[1].data.params.referenceImages, undefined);
  assert.equal(noRefs.nodes[1].data.params.aspect, '1:1');

  // 不传 promptItem（纯文本路径）：无 pickedPromptId / referenceImages
  const plainText = buildCharacterDesignPreset({ character, kind: '四面图', promptText: 'PLAIN' });
  assert.equal(plainText.nodes[1].data.params.pickedPrompt, 'PLAIN');
  assert.equal(plainText.nodes[1].data.params.pickedPromptId, undefined);
  assert.equal(plainText.nodes[1].data.params.referenceImages, undefined);
});
