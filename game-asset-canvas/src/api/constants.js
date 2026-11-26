export const VALID_NODE_TYPES = [
  'text', 'storyboard', 'textToImage', 'imageToImage', 'editImage', 'imageDisplay', 'imageProcess',
  'ipSpriteMerge', 'gridStitchStudio', 'ipPixelDownscale',
  'ipEnhance', 'ipCompress', 'pixelEditor', 'imageSplitter',
  'promptReverse', 'textToVoice', 'videoGenerator', 'imageCompare',
  'depthExtract', 'pixelBuilding', 'lpcCharacter', 'pixellabAnim', 'pixelAtlasSearch', 'directorDesk', 'photopea', 'liteCanvas', 'pixelLighter', 'spriteStack', 'workflowRunner', 'spineEditor',
  'spineDisplay', 'videoDisplay', 'audioDisplay', 'videoEditor', 'frameEditor', 'maskPaint', 'costumeGallery', 'costumeAnimeGallery', 'portraitGallery', 'poseGallery', 'depthGallery', 'animeGallery', 'uiPrototype', 'note',
];

export const NODE_LABELS = {
  text: '文字', storyboard: '分镜创作', textToImage: '文字生成图片', imageToImage: '图生图', editImage: '图生图',
  imageDisplay: '图片展示', imageProcess: '图像处理',
  ipSpriteMerge: '网格拼接（旧版）', gridStitchStudio: '网格拼接', ipPixelDownscale: '像素画降采样',
  ipEnhance: '图片放大', ipCompress: '图片压缩', pixelEditor: '像素编辑器',
  imageSplitter: '图片拆分器', promptReverse: '反推提示词', textToVoice: '生成配音',
  videoGenerator: '生成视频', imageCompare: '图片对比', depthExtract: '提取深度图',
  pixelAtlasSearch: '像素图标搜索', pixelBuilding: '建筑素材生成', lpcCharacter: '角色素材生成', pixellabAnim: '动作模板预览',
  directorDesk: '3D导演台', photopea: '在线PS', liteCanvas: '图片编辑器', pixelLighter: '像素打光', spriteStack: '精灵堆叠', workflowRunner: '执行工作流', spineEditor: '骨骼编辑器',
  spineDisplay: 'Spine展示', videoDisplay: '视频展示', audioDisplay: '音频展示', videoEditor: '视频编辑器', frameEditor: '帧编辑器',
  maskPaint: '蒙版绘制', costumeGallery: '服装库', costumeAnimeGallery: '动画服装库', portraitGallery: '脸型库', poseGallery: '姿势库', depthGallery: '深度库', animeGallery: '二次元库', uiPrototype: 'UI原型绘制', note: '便签',
};
