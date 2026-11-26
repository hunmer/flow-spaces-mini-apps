import test from 'node:test';
import assert from 'node:assert/strict';
import { computeInputAudios, computeInputImages, computeInputTexts, computeInputVideos, computeInputSpineAssets } from './input-images.js';
import { NODE_TYPES } from './constants.js';

const edge = (source, target) => ({ id: `${source}-${target}`, source, target });

test('computeInputImages replaces stale passthrough data after an upstream version switch', () => {
  const nodes = [
    { id: 'source', type: NODE_TYPES.editImage, data: { output: { images: ['new.png'] } } },
    { id: 'display', type: NODE_TYPES.imageDisplay, data: { images: ['old.png'] } },
    { id: 'target', type: NODE_TYPES.imageProcess, data: {} },
  ];
  const result = computeInputImages(nodes, [edge('source', 'display'), edge('display', 'target')]);

  assert.deepEqual(result.get('display')?.images, ['new.png']);
  assert.deepEqual(result.get('target')?.images, ['new.png']);
});

test('computeInputImages propagates thumbnail resources through passthrough nodes', () => {
  const resource = { url: 'full.png', thumb: 'thumb.jpg', groupName: '动作', label: '待机' };
  const nodes = [
    { id: 'source', type: NODE_TYPES.editImage, data: { output: { images: ['full.png'], resources: [resource] } } },
    { id: 'display', type: NODE_TYPES.imageDisplay, data: {} },
    { id: 'target', type: NODE_TYPES.imageProcess, data: {} },
  ];
  const result = computeInputImages(nodes, [edge('source', 'display'), edge('display', 'target')]);

  assert.deepEqual(result.get('display')?.resources, [resource]);
  assert.deepEqual(result.get('target')?.resources, [resource]);
  assert.deepEqual(result.get('target')?.images, ['full.png']);
});

test('computeInputVideos replaces stale display data after an upstream version switch', () => {
  const nodes = [
    { id: 'source', type: NODE_TYPES.videoGenerator, data: { output: { videos: ['new.mp4'] } } },
    { id: 'display', type: NODE_TYPES.videoDisplay, data: { videos: ['old.mp4'] } },
    { id: 'target', type: NODE_TYPES.videoGenerator, data: {} },
  ];
  const result = computeInputVideos(nodes, [edge('source', 'display'), edge('display', 'target')]);

  assert.deepEqual(result.get('display')?.videos, ['new.mp4']);
  assert.deepEqual(result.get('target')?.videos, ['new.mp4']);
});

test('computeInputImages propagates an empty switched output instead of falling back to stale data', () => {
  const nodes = [
    { id: 'source', type: NODE_TYPES.editImage, data: { output: { images: [] } } },
    { id: 'display', type: NODE_TYPES.imageDisplay, data: { images: ['old.png'] } },
    { id: 'target', type: NODE_TYPES.imageProcess, data: {} },
  ];
  const result = computeInputImages(nodes, [edge('source', 'display'), edge('display', 'target')]);

  assert.deepEqual(result.get('display')?.images, []);
  assert.deepEqual(result.get('target')?.images, []);
});

test('computeInputVideos keeps video editor uploads while forwarding the current upstream value', () => {
  const nodes = [
    { id: 'source', type: NODE_TYPES.videoGenerator, data: { output: { videos: ['new.mp4'] } } },
    { id: 'editor', type: NODE_TYPES.videoEditor, data: { videos: ['upload.mp4'] } },
    { id: 'target', type: NODE_TYPES.videoGenerator, data: {} },
  ];
  const result = computeInputVideos(nodes, [edge('source', 'editor'), edge('editor', 'target')]);

  assert.deepEqual(result.get('editor')?.videos, ['new.mp4']);
  assert.deepEqual(result.get('target')?.videos, ['upload.mp4', 'new.mp4']);
});

test('computeInputImages does not accumulate images across repeated version switches', () => {
  const outputs = [['one.png'], ['one.png', 'two.png'], ['one.png'], ['one.png', 'two.png'], ['one.png']];
  const edges = [edge('source', 'target')];

  const counts = outputs.map((images) => {
    const nodes = [
      { id: 'source', type: NODE_TYPES.editImage, data: { output: { images } } },
      { id: 'target', type: NODE_TYPES.imageProcess, data: {} },
    ];
    return computeInputImages(nodes, edges).get('target')?.images.length;
  });
  assert.deepEqual(counts, [1, 2, 1, 2, 1]);
});

test('computeInputImages routes a selected edit-image mask away from regular inputs', () => {
  const nodes = [
    { id: 'input', type: NODE_TYPES.textToImage, data: { output: { images: ['input.png'] } } },
    { id: 'mask', type: NODE_TYPES.textToImage, data: { output: { images: ['mask.png'] } } },
    { id: 'target', type: NODE_TYPES.editImage, data: {} },
  ];
  const edges = [
    edge('input', 'target'),
    { ...edge('mask', 'target'), id: 'mask-target', data: { inputTarget: 'mask' } },
  ];

  const result = computeInputImages(nodes, edges).get('target');
  assert.deepEqual(result?.images, ['input.png']);
  assert.deepEqual(result?.fileUploads, { mask: ['mask.png'] });
});

test('computeInputTexts routes text products to selected target fields', () => {
  const nodes = [
    { id: 'manual', type: NODE_TYPES.text, data: { output: { text: '# Hero' } } },
    { id: 'reverse', type: NODE_TYPES.promptReverse, data: { output: { text: 'pixel art' } } },
    { id: 'target', type: NODE_TYPES.textToImage, data: {} },
  ];
  const edges = [
    { ...edge('manual', 'target'), data: { inputType: 'text', inputTarget: 'prompt' } },
    { ...edge('reverse', 'target'), id: 'reverse-target', data: { inputType: 'text', inputTarget: 'prompt' } },
  ];

  assert.deepEqual(computeInputTexts(nodes, edges).get('target'), {
    prompt: '# Hero\n\npixel art',
  });
});

test('computeInputTexts ignores image edges and keeps separate text targets', () => {
  const nodes = [
    { id: 'text', type: NODE_TYPES.text, data: { output: { text: 'voice line' } } },
    { id: 'image', type: NODE_TYPES.textToImage, data: { output: { images: ['hero.png'] } } },
    { id: 'target', type: NODE_TYPES.textToVoice, data: {} },
  ];
  const edges = [
    { ...edge('text', 'target'), data: { inputType: 'text', inputTarget: 'prompt' } },
    { ...edge('text', 'target'), id: 'voice-id', data: { inputType: 'text', inputTarget: 'voiceId' } },
    edge('image', 'target'),
  ];

  assert.deepEqual(computeInputTexts(nodes, edges).get('target'), {
    prompt: 'voice line',
    voiceId: 'voice line',
  });
});

test('computeInputTexts replaces only selected variables in the persisted target template', () => {
  const nodes = [
    { id: 'subject', type: NODE_TYPES.text, data: { output: { text: '<p>机械骑士</p>' } } },
    { id: 'style', type: NODE_TYPES.text, data: { output: { text: '像素风' } } },
    {
      id: 'target',
      type: NODE_TYPES.textToImage,
      data: { params: { prompt: '<p>绘制 {subject}，使用 {style}，保留 {lighting}</p>' } },
    },
  ];
  const edges = [
    { ...edge('subject', 'target'), data: { inputType: 'text', inputTarget: 'prompt', inputVariable: 'subject' } },
    { ...edge('style', 'target'), id: 'style-target', data: { inputType: 'text', inputTarget: 'prompt', inputVariable: 'style' } },
  ];

  assert.deepEqual(computeInputTexts(nodes, edges).get('target'), {
    prompt: '绘制 机械骑士，使用 像素风，保留 {lighting}',
  });
});

test('computeInputTexts keeps legacy whole-field replacement ahead of variable edges', () => {
  const nodes = [
    { id: 'whole', type: NODE_TYPES.text, data: { output: { text: '完整提示词' } } },
    { id: 'subject', type: NODE_TYPES.text, data: { output: { text: '机械骑士' } } },
    { id: 'target', type: NODE_TYPES.textToImage, data: { params: { prompt: '绘制 {subject}' } } },
  ];
  const edges = [
    { ...edge('whole', 'target'), data: { inputType: 'text', inputTarget: 'prompt' } },
    { ...edge('subject', 'target'), id: 'subject-target', data: { inputType: 'text', inputTarget: 'prompt', inputVariable: 'subject' } },
  ];

  assert.deepEqual(computeInputTexts(nodes, edges).get('target'), { prompt: '完整提示词' });
});

test('computeInputTexts uses connected text before manual fallback and restores fallback after disconnect', () => {
  const nodes = [
    { id: 'source', type: NODE_TYPES.text, data: { output: { text: '连线角色' } } },
    {
      id: 'target',
      type: NODE_TYPES.textToImage,
      data: {
        params: { prompt: '绘制 {subject}' },
        textVariableValues: { prompt: { subject: '手动角色' } },
      },
    },
  ];
  const connectedEdges = [{
    ...edge('source', 'target'),
    data: { inputType: 'text', inputTarget: 'prompt', inputVariable: 'subject' },
  }];

  assert.deepEqual(computeInputTexts(nodes, connectedEdges).get('target'), { prompt: '绘制 连线角色' });
  assert.deepEqual(computeInputTexts(nodes, []).get('target'), { prompt: '绘制 手动角色' });
});

test('computeInputTexts resolves $$node.key$$ output references at execution time', () => {
  const nodes = [
    { id: 'source', type: NODE_TYPES.text, data: { title: '文案', output: { text: '机械骑士', mood: '史诗' } } },
    { id: 'target', type: NODE_TYPES.textToImage, data: { params: { prompt: '主题 $$文案.text$$，风格 $$文案.mood$$' } } },
  ];
  const edges = [{ ...edge('source', 'target'), data: { inputType: 'text', inputTarget: 'prompt', inputVariable: 'subject' } }];
  assert.deepEqual(computeInputTexts(nodes, edges).get('target'), { prompt: '主题 机械骑士，风格 史诗' });
});

test('computeInputAudios forwards generated audio through display nodes', () => {
  const nodes = [
    { id: 'source', type: NODE_TYPES.textToVoice, data: { output: { audios: ['voice.mp3'] } } },
    { id: 'display-a', type: NODE_TYPES.audioDisplay, data: { audios: [] } },
    { id: 'display-b', type: NODE_TYPES.audioDisplay, data: { audios: [] } },
  ];
  const result = computeInputAudios(nodes, [edge('source', 'display-a'), edge('display-a', 'display-b')]);
  assert.deepEqual(result.get('display-a')?.audios, ['voice.mp3']);
  assert.deepEqual(result.get('display-b')?.audios, ['voice.mp3']);
});

test('storyboard edges forward only their selected source asset', () => {
  const nodes = [
    { id: 'story', type: NODE_TYPES.storyboard, data: { scenes: [] } },
    { id: 'image-target', type: NODE_TYPES.imageDisplay, data: {} },
    { id: 'video-target', type: NODE_TYPES.videoDisplay, data: {} },
    { id: 'audio-target', type: NODE_TYPES.audioDisplay, data: {} },
  ];
  const edges = [
    { ...edge('story', 'image-target'), data: { inputType: 'image', inputTarget: 'images', sourceAsset: { type: 'image', url: 'shot.png', thumb: 'shot-thumb.jpg', label: '图片 1' } } },
    { ...edge('story', 'video-target'), id: 'story-video', data: { inputType: 'video', inputTarget: 'videos', sourceAsset: { type: 'video', url: 'shot.mp4' } } },
    { ...edge('story', 'audio-target'), id: 'story-audio', data: { inputType: 'audio', inputTarget: 'audios', sourceAsset: { type: 'audio', url: 'line.mp3' } } },
  ];

  assert.deepEqual(computeInputImages(nodes, edges).get('image-target')?.images, ['shot.png']);
  assert.deepEqual(computeInputImages(nodes, edges).get('image-target')?.resources, [
    { url: 'shot.png', thumb: 'shot-thumb.jpg', label: '图片 1' },
  ]);
  assert.deepEqual(computeInputVideos(nodes, edges).get('video-target')?.videos, ['shot.mp4']);
  assert.deepEqual(computeInputAudios(nodes, edges).get('audio-target')?.audios, ['line.mp3']);
});

const storyboardSceneNodes = (scene) => [
  { id: 'story', type: NODE_TYPES.storyboard, data: { scenes: [scene] } },
  { id: 'image-target', type: NODE_TYPES.imageDisplay, data: {} },
  { id: 'video-target', type: NODE_TYPES.videoDisplay, data: {} },
  { id: 'audio-target', type: NODE_TYPES.audioDisplay, data: {} },
];

const sceneHandle = (sceneId) => `storyboard-scene:${encodeURIComponent(sceneId)}`;

test('storyboard outputAll edges forward every indexed asset instead of the single selected one', () => {
  const scene = {
    id: 'scene-1',
    images: ['shot-1.png', { url: 'shot-2.png', thumb: 'shot-2-thumb.jpg' }],
    videos: ['shot-1.mp4', 'shot-2.mp4'],
    audios: ['line-1.mp3', 'line-2.mp3'],
  };
  const nodes = storyboardSceneNodes(scene);
  const edges = [
    { ...edge('story', 'image-target'), sourceHandle: sceneHandle('scene-1'), data: { inputType: 'image', inputTarget: 'images', outputAll: true, sourceAsset: { type: 'image', url: 'shot-2.png' } } },
    { ...edge('story', 'video-target'), id: 'story-video', sourceHandle: sceneHandle('scene-1'), data: { inputType: 'video', inputTarget: 'videos', outputAll: true } },
    { ...edge('story', 'audio-target'), id: 'story-audio', sourceHandle: sceneHandle('scene-1'), data: { inputType: 'audio', inputTarget: 'audios', outputAll: true } },
  ];

  assert.deepEqual(computeInputImages(nodes, edges).get('image-target')?.images, ['shot-1.png', 'shot-2.png']);
  assert.deepEqual(computeInputImages(nodes, edges).get('image-target')?.resources, [
    { url: 'shot-1.png', thumb: 'shot-1.png', label: '图片 1' },
    { url: 'shot-2.png', thumb: 'shot-2-thumb.jpg', label: '图片 2' },
  ]);
  assert.deepEqual(computeInputVideos(nodes, edges).get('video-target')?.videos, ['shot-1.mp4', 'shot-2.mp4']);
  assert.deepEqual(computeInputAudios(nodes, edges).get('audio-target')?.audios, ['line-1.mp3', 'line-2.mp3']);
});

test('storyboard outputAll is opt-in and keeps the selected asset when absent or false', () => {
  const scene = { id: 'scene-1', images: ['shot-1.png', 'shot-2.png'] };
  const nodes = storyboardSceneNodes(scene);
  const data = {
    inputType: 'image',
    inputTarget: 'images',
    sourceAsset: { type: 'image', url: 'shot-2.png', thumb: 'shot-2-thumb.jpg', label: '图片 2' },
  };

  const absent = computeInputImages(nodes, [{ ...edge('story', 'image-target'), sourceHandle: sceneHandle('scene-1'), data }]);
  assert.deepEqual(absent.get('image-target')?.images, ['shot-2.png']);

  const disabled = computeInputImages(nodes, [{
    ...edge('story', 'image-target'),
    sourceHandle: sceneHandle('scene-1'),
    data: { ...data, outputAll: false },
  }]);
  assert.deepEqual(disabled.get('image-target')?.images, ['shot-2.png']);
});

test('outputAll on a non-storyboard source keeps the default whole-output behavior', () => {
  const nodes = [
    { id: 'source', type: NODE_TYPES.editImage, data: { output: { images: ['a.png', 'b.png'] } } },
    { id: 'target', type: NODE_TYPES.imageDisplay, data: {} },
  ];
  const result = computeInputImages(nodes, [{
    ...edge('source', 'target'),
    data: { inputType: 'image', inputTarget: 'images', outputAll: true },
  }]);
  assert.deepEqual(result.get('target')?.images, ['a.png', 'b.png']);
});

const versionedImageNode = () => ({
  id: 'source',
  type: NODE_TYPES.editImage,
  data: {
    versions: [
      { output: { images: ['v1.png'], resources: [{ url: 'v1.png', thumb: 'v1-thumb.jpg', label: '版本 1' }] } },
      { output: { images: ['v2.png'], resources: [{ url: 'v2.png', thumb: 'v2-thumb.jpg', label: '版本 2' }] } },
    ],
    activeVersion: 1,
    output: { images: ['v2.png'], resources: [{ url: 'v2.png', thumb: 'v2-thumb.jpg', label: '版本 2' }] },
  },
});

test('outputAll edges forward every archived output version on regular edges', () => {
  const nodes = [versionedImageNode(), { id: 'target', type: NODE_TYPES.imageProcess, data: {} }];
  const result = computeInputImages(nodes, [{
    ...edge('source', 'target'),
    data: { inputType: 'image', inputTarget: 'images', outputAll: true },
  }]);
  assert.deepEqual(result.get('target')?.images, ['v1.png', 'v2.png']);
  assert.deepEqual(result.get('target')?.resources, [
    { url: 'v1.png', thumb: 'v1-thumb.jpg', label: '版本 1' },
    { url: 'v2.png', thumb: 'v2-thumb.jpg', label: '版本 2' },
  ]);
});

test('regular edges keep forwarding only the current output without outputAll', () => {
  const nodes = [versionedImageNode(), { id: 'target', type: NODE_TYPES.imageProcess, data: {} }];
  const result = computeInputImages(nodes, [{
    ...edge('source', 'target'),
    data: { inputType: 'image', inputTarget: 'images' },
  }]);
  assert.deepEqual(result.get('target')?.images, ['v2.png']);
  assert.deepEqual(result.get('target')?.resources, [
    { url: 'v2.png', thumb: 'v2-thumb.jpg', label: '版本 2' },
  ]);
});

test('outputAll follows edits and reorders made to the current output', () => {
  const nodes = [versionedImageNode(), { id: 'target', type: NODE_TYPES.imageProcess, data: {} }];
  const data = nodes[0].data;
  // 当前产出追加一张、并把第二张换到前面：versions 同步更新（与 Canvas 产出编辑一致）
  const editedOutput = {
    images: ['v2-extra.png', 'v2.png'],
    resources: [
      { url: 'v2-extra.png', thumb: 'v2-extra-thumb.jpg', label: '版本 2-补' },
      { url: 'v2.png', thumb: 'v2-thumb.jpg', label: '版本 2' },
    ],
  };
  data.output = editedOutput;
  data.versions = [data.versions[0], { ...data.versions[1], output: editedOutput }];

  const result = computeInputImages(nodes, [{
    ...edge('source', 'target'),
    data: { inputType: 'image', inputTarget: 'images', outputAll: true },
  }]);
  assert.deepEqual(result.get('target')?.images, ['v1.png', 'v2-extra.png', 'v2.png']);

  // 从当前产出删除一张后不再转发
  const removed = {
    images: ['v2-extra.png'],
    resources: [{ url: 'v2-extra.png', thumb: 'v2-extra-thumb.jpg', label: '版本 2-补' }],
  };
  data.output = removed;
  data.versions = [data.versions[0], { ...data.versions[1], output: removed }];

  const afterRemove = computeInputImages(nodes, [{
    ...edge('source', 'target'),
    data: { inputType: 'image', inputTarget: 'images', outputAll: true },
  }]);
  assert.deepEqual(afterRemove.get('target')?.images, ['v1.png', 'v2-extra.png']);
});

test('outputAll keeps duplicate urls that belong to different versions and groups', () => {
  const nodes = [{
    id: 'source',
    type: NODE_TYPES.editImage,
    data: {
      versions: [
        { output: { images: ['same.png', 'a.png'], resources: [{ url: 'same.png', thumb: 'same-1.jpg', label: '第一组', groupName: 'G1' }] } },
        { output: { images: ['same.png', 'b.png'], resources: [{ url: 'same.png', thumb: 'same-2.jpg', label: '第二组', groupName: 'G2' }] } },
      ],
      activeVersion: 1,
      output: { images: ['same.png', 'b.png'], resources: [{ url: 'same.png', thumb: 'same-2.jpg', label: '第二组', groupName: 'G2' }] },
    },
  }, { id: 'target', type: NODE_TYPES.imageProcess, data: {} }];
  const result = computeInputImages(nodes, [{
    ...edge('source', 'target'),
    data: { inputType: 'image', inputTarget: 'images', outputAll: true },
  }]);
  // 同一 URL 属于不同版本/分组：保留两次出现及各自的缩略图与标签
  assert.deepEqual(result.get('target')?.images, ['same.png', 'a.png', 'same.png', 'b.png']);
  assert.deepEqual(result.get('target')?.resources, [
    { url: 'same.png', thumb: 'same-1.jpg', label: '第一组', groupName: 'G1' },
    { url: 'a.png', thumb: 'a.png' },
    { url: 'same.png', thumb: 'same-2.jpg', label: '第二组', groupName: 'G2' },
    { url: 'b.png', thumb: 'b.png' },
  ]);
});

test('outputAll with an empty output does not fall back to the selected source asset', () => {
  const selectedAsset = { type: 'image', url: 'selected.png', thumb: 'selected-thumb.jpg', label: '已选' };
  const nodes = [
    { id: 'source', type: NODE_TYPES.editImage, data: { versions: [], output: { images: [], resources: [] } } },
    { id: 'target', type: NODE_TYPES.imageProcess, data: {} },
  ];
  const result = computeInputImages(nodes, [{
    ...edge('source', 'target'),
    data: { inputType: 'image', inputTarget: 'images', outputAll: true, sourceAsset: selectedAsset },
  }]);
  assert.deepEqual(result.get('target')?.images, []);
  assert.deepEqual(result.get('target')?.resources, []);

  // 分镜 scene 同类素材被清空时，同样不回退到单选素材
  const storyNodes = storyboardSceneNodes({ id: 'scene-1', images: [], videos: [], audios: [] });
  const cleared = computeInputImages(storyNodes, [{
    ...edge('story', 'image-target'),
    sourceHandle: sceneHandle('scene-1'),
    data: { inputType: 'image', inputTarget: 'images', outputAll: true, sourceAsset: selectedAsset },
  }]);
  assert.deepEqual(cleared.get('image-target')?.images, []);
});

for (const [type, field, compute, value] of [
  [NODE_TYPES.imageDisplay, 'images', computeInputImages, 'asset.png'],
  [NODE_TYPES.videoDisplay, 'videos', computeInputVideos, 'asset.mp4'],
  [NODE_TYPES.audioDisplay, 'audios', computeInputAudios, 'asset.mp3'],
]) {
  test(`${field}: disabled edges clear stale passthrough inputs and can be re-enabled`, () => {
    const nodes = [
      { id: 'source', type, data: { output: { [field]: [value] } } },
      { id: 'display', type, data: { [field]: ['stale'], output: { [field]: ['stale'] } } },
      { id: 'target', type, data: {} },
    ];
    const edges = [{ ...edge('source', 'display'), data: { enabled: false } }, edge('display', 'target')];
    const disabled = compute(nodes, edges);
    assert.deepEqual(disabled.get('display')[field], []);
    assert.deepEqual(disabled.get('target')[field], []);
    edges[0].data.enabled = true;
    const enabled = compute(nodes, edges);
    assert.deepEqual(enabled.get('display')[field], [value]);
    assert.deepEqual(enabled.get('target')[field], [value]);
  });
}

test('disabled image edges skip selected assets, all outputs and mask inputs while keeping active inputs', () => {
  const nodes = [
    { id: 'source', type: NODE_TYPES.editImage, data: { output: { images: ['source.png'] } } },
    { id: 'active', type: NODE_TYPES.editImage, data: { output: { images: ['active.png'] } } },
    { id: 'target', type: NODE_TYPES.editImage, data: {} },
  ];
  const edges = [
    { ...edge('source', 'target'), data: { enabled: false, outputAll: true, sourceAsset: { type: 'image', url: 'selected.png' } } },
    { ...edge('source', 'target'), id: 'mask', data: { enabled: false, inputTarget: 'mask' } },
    edge('active', 'target'),
  ];
  const result = computeInputImages(nodes, edges).get('target');
  assert.deepEqual(result.images, ['active.png']);
  assert.deepEqual(result.fileUploads, {});
});

test('disabled text edges restore manual variables and hide output token values', () => {
  const nodes = [
    { id: 'source', type: NODE_TYPES.text, data: { title: '上游', output: { text: '连线文本', style: '秘密风格' } } },
    { id: 'target', type: NODE_TYPES.textToImage, data: {
      params: { prompt: '{角色} $$上游.style$$' },
      textVariableValues: { prompt: { 角色: '手动角色' } },
    } },
  ];
  const edges = [{ ...edge('source', 'target'), data: { enabled: false, inputType: 'text', inputTarget: 'prompt', inputVariable: '角色' } }];
  assert.deepEqual(computeInputTexts(nodes, edges).get('target'), { prompt: '手动角色 $$上游.style$$' });
  edges[0].data.enabled = true;
  assert.deepEqual(computeInputTexts(nodes, edges).get('target'), { prompt: '连线文本 秘密风格' });
  edges[0].data.enabled = false;
  delete edges[0].data.inputVariable;
  assert.deepEqual(computeInputTexts(nodes, edges).get('target'), { prompt: '手动角色 $$上游.style$$' });
});

test('disabled Spine edges do not forward assets and retain an empty derived input', () => {
  const assets = { skel: 'a.skel', atlas: 'a.atlas', png: 'a.png' };
  const nodes = [
    { id: 'source', type: NODE_TYPES.spineDisplay, data: { spineAssets: assets } },
    { id: 'display', type: NODE_TYPES.spineDisplay, data: {} },
    { id: 'target', type: NODE_TYPES.spineEditor, data: {} },
  ];
  const edges = [{ ...edge('source', 'display'), data: { enabled: false } }, edge('display', 'target')];
  const result = computeInputSpineAssets(nodes, edges);
  assert.equal(result.get('display').spineAssets, null);
  assert.equal(result.get('target').spineAssets, null);
  edges[0].data.enabled = true;
  assert.deepEqual(computeInputSpineAssets(nodes, edges).get('target').spineAssets, assets);
});
