// 工作流 ID
export const WORKFLOWS = {
  // 文字生成图片
  text_to_image: 'd88dcb7c-7f5f-47c8-962c-89217a2c0ad6',
  // 图生图
  edit_image: '19f5f8a9-305d-43a6-9b05-584597213a8f',
  // 抠图和放大
  image_enchanter: '8425608e-9e0c-49fa-baa3-32675566a3e6',
  // 文字生成语音
  text_to_voice: '820bf3b7-9d50-4f6d-966d-8e442960a233',
  // 生成视频
  video_generator: '5130958f-a78e-4c36-8f03-1f2f733b87d7',
};

// 抠图和放大的处理类型（对应 image_enchanter 工作流 start 节点 process_type）
export const IMAGE_PROCESS_TYPES = {
  segment: 'segment', // 抠图
  enhance: 'enhance', // 放大
};

// 节点类型
export const NODE_TYPES = {
  text: 'text',
  storyboard: 'storyboard',
  textToImage: 'textToImage',
  editImage: 'editImage',
  imageDisplay: 'imageDisplay',
  // 图像处理：旧的单节点（兼容已有 canvas.json，新画布不再添加）
  imageProcess: 'imageProcess',
  // 图像处理：拆分后的独立节点（一个处理器 = 一个节点类型）
  // （GIF 拆帧/合成已下线，GIF 拆帧能力并入帧编辑器 frameEditor；
  //   ipSpriteSplit/Sheet 拆分已下线，序列帧场景用图片拆分器的精灵图模式；
  //   ipWhiteKey/色度键抠图已下线，统一用抠图节点 cutout 的对应模式）
  ipSpriteMerge: 'ipSpriteMerge',
  ipPixelDownscale: 'ipPixelDownscale',
  // 图片放大/图片压缩：vendor/depth-anything-web iframe 引擎（swin2SR 本地放大含云端工作流选项 / jsquash 压缩）
  ipEnhance: 'ipEnhance',
  ipCompress: 'ipCompress',
  ipCrop: 'ipCrop',
  pixelEditor: 'pixelEditor',
  // 图片拆分器：vendored image-splitter（框选/自动检测/网格/裁切切片 + AI 识别），合并旧 uiSplitter/bboxViewer
  imageSplitter: 'imageSplitter',
  promptReverse: 'promptReverse',
  textToVoice: 'textToVoice',
  videoGenerator: 'videoGenerator',
  imageCompare: 'imageCompare',
  note: 'note',
  // 提取深度图：vendor/depth-anything-web iframe 引擎（Depth Anything V2 本地推理，不再走云端工作流）
  depthExtract: 'depthExtract',
  // 建筑素材生成节点：本地参数化像素建筑（vendor parametric-topdown-pixel-architecture）
  pixelBuilding: 'pixelBuilding',
  lpcCharacter: 'lpcCharacter',
  // 角色舞台节点：预设/输入精灵表 → 光标移动人物 + 动作列表播放（assets/character-presets 免费合集）
  characterStage: 'characterStage',
  // 动作模板预览节点：iframe 加载 vendor/pixellab-anim 构建产物（Pixellab Template Motion 复刻）
  pixellabAnim: 'pixellabAnim',
  // 3D导演台节点：iframe 加载 vendor/director-desk-web，截图经 postMessage 回传
  directorDesk: 'directorDesk',
  // 场景搭建器节点：iframe 加载 vendor/camp-builder（Vite+React dist），
  // 生成场景 → 拆分建筑素材 → 自由摆放，生图走节点表单直接执行（scene/sprite/emptyMap 三类模板），多工作区。
  campBuilder: 'campBuilder',
  // 在线PS节点：iframe 加载 Photopea（云端），加载上游/上传图，导出经 saveToOE 回传
  photopea: 'photopea',
  liteCanvas: 'liteCanvas',
  // 网格拼接工作台节点：iframe 加载 vendor/gridstitch-studio（GridStitch-Studio 迁移版，Vite+React dist），
  // 多图网格拼接（排序/裁剪/抠图/合并单元格），导出图集回写节点输出
  gridStitchStudio: 'gridStitchStudio',
  // 像素打光节点：iframe 加载 vendor/pixel-art-lighter（单 HTML 拆分版），
  // 输入图作 albedo，生成法线/Light Mask 贴图并导出
  pixelLighter: 'pixelLighter',
  // 精灵堆叠节点：iframe 加载 vendor/sprite-stack-studio（单 HTML 拆分版）+
  // 本地 Python（vendor/sprite-stacking），四视图切片 → 转台预览 → 透明旋转 WebM
  spriteStack: 'spriteStack',
  // 执行工作流节点：选工作流 + 自定义 JSON 参数 → 执行 → 提取 URL 字段展示到 gallery
  workflowRunner: 'workflowRunner',
  // 骨骼编辑器节点：mini-app 直接加载本地 PixiJS/pixi-spine dist，
  // 支持 Spine 资源(.skel/.atlas/.png)的姿势编辑、动画预览、换肤和导出。
  spineEditor: 'spineEditor',
  // Spine 展示节点：只读预览（动画播放/切换/皮肤切换），输出 spineAssets 供 spineEditor 消费
  spineDisplay: 'spineDisplay',
  // 视频展示节点：展示/上传视频，支持连线接收上游视频产出（对标 imageDisplay）
  videoDisplay: 'videoDisplay',
  audioDisplay: 'audioDisplay',
  // 视频编辑器节点：接收/上传多视频 → ffmpeg 按帧截取 → 帧拖拽到动画组循环播放 + 尺寸调整
  videoEditor: 'videoEditor',
  // 帧编辑器节点：iframe 加载 vendor/framepacker（FrameStudio），浏览器本地视频转序列帧
  frameEditor: 'frameEditor',
  // 蒙版绘制节点：fabric 画笔/套索/矩形选区，产出黑白蒙版图供下游 edit_image 等消费
  maskPaint: 'maskPaint',
  pixelAtlasSearch: 'pixelAtlasSearch',
  // 图库节点（Deeyu/ai-costume-gallery-zh 系列参考图库，共 6 库共用 GalleryLibraryNode）：
  // 按分类浏览参考图，多选设为图片输出或导入画布
  costumeGallery: 'costumeGallery',
  costumeAnimeGallery: 'costumeAnimeGallery',
  portraitGallery: 'portraitGallery',
  poseGallery: 'poseGallery',
  depthGallery: 'depthGallery',
  animeGallery: 'animeGallery',
  uiPrototype: 'uiPrototype',
  // 注：分组不是节点，是 WorkflowGroupOverlay（由 groups 数据驱动，复用 workflow-editor 同源组件）
};

/**
 * 拆分后的图像处理节点类型 → 处理器 id 映射。
 * ImageProcessNode 通过 nodeType 反查固定 processorId（不再有下拉切换）。
 * 旧 imageProcess 节点的 processorId 从 data.params.processor 读（兼容）。
 */
export const NODE_TYPE_TO_PROCESSOR = {
  [NODE_TYPES.ipSpriteMerge]: 'sprite-merge',
  [NODE_TYPES.ipPixelDownscale]: 'pixel-downscale',
  [NODE_TYPES.ipEnhance]: 'enhance',
  [NODE_TYPES.ipCompress]: 'compress',
  [NODE_TYPES.ipCrop]: 'crop',
};

/** 反向：处理器 id → 节点类型（initialData/Canvas 用） */
export const PROCESSOR_TO_NODE_TYPE = Object.fromEntries(
  Object.entries(NODE_TYPE_TO_PROCESSOR).map(([nt, p]) => [p, nt]),
);

/** 判断节点类型是否为拆分后的图像处理节点 */
export function isImageProcessNodeType(type) {
  return Object.prototype.hasOwnProperty.call(NODE_TYPE_TO_PROCESSOR, type);
}

/**
 * 图片接收节点类型注册表（单一来源）。
 * connection-targets.js 的连线目标白名单与 input-images.js 的输入派生白名单
 * 都从这里派生——新增图片接收节点只改这一处，漏一处会出现
 * 「连不上上游图片节点」或「连了线但表单不显示上游图片」。
 */
export const IMAGE_RECEIVER_NODE_TYPES = [
  NODE_TYPES.editImage,
  NODE_TYPES.imageDisplay,
  NODE_TYPES.imageProcess,
  NODE_TYPES.pixelEditor,
  NODE_TYPES.imageSplitter,
  NODE_TYPES.promptReverse,
  NODE_TYPES.videoGenerator,
  NODE_TYPES.imageCompare,
  NODE_TYPES.depthExtract,
  NODE_TYPES.directorDesk,
  NODE_TYPES.photopea,
  NODE_TYPES.liteCanvas,
  NODE_TYPES.gridStitchStudio,
  NODE_TYPES.pixelLighter,
  NODE_TYPES.spriteStack,
  NODE_TYPES.maskPaint,
  NODE_TYPES.characterStage,
  NODE_TYPES.frameEditor,
];

/** 上述注册表的 Set 形式（O(1) 查询，供白名单判断用） */
export const IMAGE_RECEIVER_NODE_TYPE_SET = new Set(IMAGE_RECEIVER_NODE_TYPES);

// 工作流内置插件
export const BUILTIN_PLUGIN = '@flow-spaces/builtin';
export const EXEC_TOOL = 'execute_workflow_sync';

// 模型下拉选项：工作流 run_code 路由关键字（已补全）
// 含 'gpt'/'dall-e'/'flux'/'nano' -> case-3 AI图片文生图
// 含 'jimeng' -> case-2 即梦AI文生图
// 含 'qwen'/'wanx'/'wan2.7' -> case-1 阿里云AI文生图
// 含 'kling' -> case-0 可灵图像生成
export const MODEL_OPTIONS = [
  { value: 'gpt-image-2', label: 'gpt-image-2' },
  { value: 'gpt-image-2.5', label: 'gpt-image-2.5' },
  { value: 'gpt-image-2.5-sunburst', label: 'gpt-image-2.5-sunburst' },
  { value: 'gpt-image-2.5-flare', label: 'gpt-image-2.5-flare' },
  { value: 'gpt-image-2.6-sunburst', label: 'gpt-image-2.6-sunburst' },
  { value: 'gpt-image-2.6-flare', label: 'gpt-image-2.6-flare' },
  { value: 'dall-e-3', label: 'DALL·E 3' },
  { value: 'dall-e-2', label: 'DALL·E 2' },
  { value: 'jimeng-5.0', label: '即梦 5.0' },
  { value: 'jimeng-4.6', label: '即梦 4.6' },
  { value: 'jimeng-4.5', label: '即梦 4.5' },
  { value: 'jimeng-4.1', label: '即梦 4.1' },
  { value: 'qwen-image-2.0-pro', label: '千问图像 2.0 Pro' },
  { value: 'qwen-image-2.0', label: '千问图像 2.0' },
  { value: 'wanx2.1-t2i-turbo', label: '万相 2.1 Turbo' },
  { value: 'flux-pro', label: 'FLUX Pro' },
  { value: 'kling-v2', label: '可灵 v2' },
];

export const DEFAULT_MODEL = 'gpt-image-2';

// 内置 value → label 映射（保留用户自定义模型列表中内置项的友好名称）
const BUILTIN_MODEL_LABELS = Object.fromEntries(MODEL_OPTIONS.map((o) => [o.value, o.label]));

/**
 * 把设置里的模型 value 列表转成 SelectInput 用的 [{value,label}] options。
 * - 空数组/非数组 → 回退内置 MODEL_OPTIONS（保证始终有可选项）
 * - 内置 value → 用内置友好 label（如 gpt-image-2 → "GPT Image 1"）
 * - 非内置 value → label 取 value 本身
 */
export function modelValuesToOptions(values) {
  if (!Array.isArray(values) || values.length === 0) return MODEL_OPTIONS;
  return values
    .map((v) => String(v).trim())
    .filter(Boolean)
    .map((v) => ({ value: v, label: BUILTIN_MODEL_LABELS[v] || v }));
}

// 比例
export const ASPECT_OPTIONS = ['21:9', '16:9', '9:16', '1:1', '4:3', '3:4'];
// 尺寸
export const SIZE_OPTIONS = ['1k', '2k', '4k'];

// ============ 图片高级选项（仅 libtv 插件生效，其他插件忽略）============
// 输出文件格式：仅 Lib Image 2.6 fast/pro 支持（gif 为动图）
export const OUTPUT_FORMAT_OPTIONS = [
  { value: '', label: '默认' },
  { value: 'jpeg', label: 'jpeg' },
  { value: 'png', label: 'png' },
  { value: 'webp', label: 'webp' },
  { value: 'gif', label: 'gif (动图)' },
];
// 背景处理：transparent 仅 Lib Image 2.5/2.6 与 Seedream 5.5 支持
export const BACKGROUND_OPTIONS = [
  { value: '', label: '默认' },
  { value: 'auto', label: '自动' },
  { value: 'transparent', label: '透明背景' },
  { value: 'opaque', label: '保留背景' },
];
// 画质：1K/2K/4K 档位或画质枚举（仅部分模型支持枚举档）
export const IMAGE_QUALITY_OPTIONS = [
  { value: '', label: '默认' },
  { value: '1K', label: '1K (最省)' },
  { value: '2K', label: '2K' },
  { value: '4K', label: '4K' },
  { value: 'low', label: '低画质' },
  { value: 'medium', label: '标准画质' },
  { value: 'high', label: '高画质' },
  { value: 'xhigh', label: '超高画质' },
  { value: 'max', label: '极致画质' },
];

// ============ 文字生成语音（text_to_voice 工作流）============
// 语音服务提供商（工作流 start 节点 model 字段，inputMode=native select）
// fish-audio 传 voiceId=referenceId, minimax 传 voiceId=voiceId, qianyin 传 voiceId=speakerId
export const VOICE_PROVIDER_OPTIONS = [
  { value: 'fish-audio', label: 'Fish Audio' },
  { value: 'minimax', label: 'MiniMax' },
  { value: 'qianyin', label: '千音' },
];

// 语音模型（工作流改造为 plugin+model 后的 model 字段回退常量；
// 主源是工作流 start 节点 inputFields，useWorkflowFieldOptions 读取失败时才用这里）
export const VOICE_MODEL_OPTIONS = [
  's2-pro',
  's1',
  'speech-2.8-hd',
  'speech-2.8-turbo',
  'speech-2.6-hd',
  'speech-2.6-turbo',
  'speech-02-hd',
  'speech-02-turbo',
  'seed-audio-1.0',
  'mureka-9.5',
  'vocal-v3',
  'vocal-music',
  'mureka-8',
].map((v) => ({ value: v, label: v }));
export const DEFAULT_VOICE_MODEL = 's2-pro';

// ============ 生成视频（video_generator 工作流）============
// 比例（工作流 start 节点 aspect select）
export const VIDEO_ASPECT_OPTIONS = ['16:9', '9:16', '1:1', '4:3', '3:4'];
// 质量（工作流 start 节点 quality select）
export const VIDEO_QUALITY_OPTIONS = ['480', '720', '1080', '512', '768'];
// 时长秒（旧 select 选项，NodeExecuteDialog/StoryboardGenerationDialog 等仍用作默认值来源）
export const VIDEO_DURATION_OPTIONS = ['5', '10'];
// 视频生成节点表单的时长滑条范围（1-30 秒，任意整数）与默认值
export const VIDEO_DURATION_MIN = 1;
export const VIDEO_DURATION_MAX = 30;
export const DEFAULT_VIDEO_DURATION = 5;
// 视频生成模式（libtv modeType；'' 为自动：按参考图数量选首尾帧/单图，无图即文生视频）
export const VIDEO_MODE_OPTIONS = [
  { value: '', label: '自动（按参考图）' },
  { value: 'text2video', label: '文生视频' },
  { value: 'mixed2video', label: '全能参考' },
  { value: 'singleImage2video', label: '图生视频' },
  { value: 'frames2video', label: '首尾帧' },
  { value: 'image2video', label: '图片参考' },
  { value: 'videoEdit2video', label: '视频编辑' },
  { value: 'videoExtend2video', label: '视频续写' },
];
// 模式 → 可用模型白名单（null = 不过滤；空数组 = 平台暂无开放模型）。
// 依据 libtv 模型 schema 与实测（2026-11-23）：
// - mixed2video：wanx2.7-video 实测通过；wanx3.0/wanx3.0-prime schema 声明支持（未实测）
// - videoEdit2video / videoExtend2video：Wan 3.0 实测被服务端校验拒绝（模型未开放），暂列空
/** 视频声音开关（libtv enableSound；值 off/on，默认关闭以省成本） */
export const VIDEO_SOUND_OPTIONS = [
  { value: 'off', label: '关' },
  { value: 'on', label: '开' },
];

export const VIDEO_MODE_MODEL_WHITELIST = {
  mixed2video: ['wanx2.7-video', 'wanx3.0', 'wanx3.0-prime'],
  videoEdit2video: [],
  videoExtend2video: [],
};
// 视频模型输入约束（与 libtv 插件 actions.js 的 VIDEO_MODEL_CONSTRAINTS 保持一致，
// 供节点表单按模型收敛 分辨率/时长 选项；match 对模型 key/显示名不区分大小写）。
// resolutions 存 quality 体系值（数字或 '4K'/'2K'，后端 normalizeResolution 会归一为枚举）；
// duration: [min,max] 秒；durationValues: 离散时长枚举（优先于范围）。
export const VIDEO_MODEL_CONSTRAINTS = [
  { match: /seedance[\s-]*2\.5[\s-]*(flash|lite)/i, resolutions: ['480', '720'], duration: [4, 30] },
  { match: /seedance[\s-]*2\.5/i, resolutions: ['480', '720', '1080', '4K'], duration: [4, 30] },
  { match: /seedance[\s-]*2\.0[\s-]*(fast|mini)/i, resolutions: ['480', '720'], duration: [4, 15] },
  { match: /seedance[\s-]*2\.0/i, resolutions: ['480', '720', '1080', '4K'], duration: [4, 15] },
  { match: /(kling|kiling)[\s-]*v?4(\.0)?[\s-]*(flash|lite)/i, resolutions: ['720'], duration: [3, 20] },
  { match: /(kling|kiling)[\s-]*v?4(\.0)?/i, resolutions: ['720', '1080', '4K'], duration: [3, 30] },
  { match: /h3[\s-]*(hs|fast)/i, resolutions: ['768'], duration: [4, 15] },
  { match: /h3[\s-]*max/i, resolutions: ['480', '768'], duration: [5, 15] },
  { match: /(hailuo[\s-]*)?h3/i, resolutions: ['768', '2K'], duration: [5, 15] },
  { match: /wan[\sx-]*3(\.0)?[\s-]*(prime)?/i, resolutions: ['480', '720', '1080'], duration: [2, 30] },
  { match: /vidu/i, resolutions: ['540', '720', '1080', '2K', '4K'], duration: [3, 16] },
  { match: /pixverse/i, resolutions: ['540', '720', '1080'], duration: null, durationValues: [5, 8, 10] },
];
// 按模型 key/显示名取第一个匹配的约束；未匹配返回 null（不约束）
export function getVideoModelConstraint(modelKey) {
  const name = String(modelKey || '');
  if (!name) return null;
  for (const c of VIDEO_MODEL_CONSTRAINTS) {
    if (c.match.test(name)) return c;
  }
  return null;
}
// 视频模型选项（按 provider 分组，与 video_generator 工作流 run_code 路由关键字一致）：
// - jimeng 系列 → case jimeng（jimeng_text_to_video 节点）
// - minimax 系列 → case minimax（minimax_image_to_video / minimax_start_end_to_video，按是否多图分流）
// - 其余 → case aliyun（aliyun_image_to_video_v27，需 ≥1 张参考图）
// 注：aliyun 分支会取 images[0]/images[1] 作为首尾帧，无图时该分支会失败
export const VIDEO_MODEL_OPTIONS = [
  {
    group: '即梦 Jimeng',
    options: [
      { value: 'jimeng-video-3.5-pro', label: 'Jimeng Video 3.5 Pro' },
      { value: 'jimeng-video-3.0-pro', label: 'Jimeng Video 3.0 Pro' },
      { value: 'jimeng-video-3.0', label: 'Jimeng Video 3.0' },
      { value: 'jimeng-video-3.0-fast', label: 'Jimeng Video 3.0 Fast' },
      { value: 'jimeng-video-2.0-pro', label: 'Jimeng Video 2.0 Pro' },
      { value: 'jimeng-video-2.0', label: 'Jimeng Video 2.0' },
    ],
  },
  {
    group: 'MiniMax 海螺',
    options: [
      { value: 'MiniMax-Hailuo-2.3', label: 'Hailuo 2.3' },
      { value: 'MiniMax-Hailuo-2.3-Fast', label: 'Hailuo 2.3 Fast' },
      { value: 'MiniMax-Hailuo-02', label: 'Hailuo 02' },
      { value: 'I2V-01-Director', label: 'I2V-01 Director' },
      { value: 'I2V-01-live', label: 'I2V-01 Live' },
      { value: 'I2V-01', label: 'I2V-01' },
    ],
  },
  {
    group: '阿里云 Aliyun（需参考图）',
    options: [
      { value: 'wanx2.7-image-to-video', label: '万相 2.7 图生视频' },
      { value: 'wanx2.1-image-to-video', label: '万相 2.1 图生视频' },
    ],
  },
];
// 默认视频模型（即梦 3.0，纯文生视频也可用，不强依赖参考图）
export const DEFAULT_VIDEO_MODEL = 'jimeng-video-3.0';
// 判断模型是否属于 aliyun 分支（需参考图）：未在 jimeng/minimax 枚举里的都走 aliyun
export function isAliyunVideoModel(model) {
  if (!model) return false;
  for (const g of VIDEO_MODEL_OPTIONS) {
    if (g.group.startsWith('即梦') || g.group.startsWith('MiniMax')) {
      if (g.options.some((o) => o.value === model)) return false;
    }
  }
  return true;
}

// ============ 视频编辑器（videoEditor 节点，ffmpeg_extract_frames）============
// 帧截取模式（对应 ffmpeg plugin action mode select）
export const FRAME_EXTRACT_MODE_OPTIONS = [
  { value: 'all', label: '全部原始帧' },
  { value: 'interval', label: '每 N 帧抽取' },
  { value: 'seconds', label: '每 N 秒抽取' },
  { value: 'count', label: '按数量' },
  { value: 'fps', label: '按帧率' },
];

// 节点显示配置
export const NODE_META = {
  [NODE_TYPES.text]: { label: '文字', subtitle: '文本输入与引用', icon: '📝', color: '#0f766e' },
  [NODE_TYPES.storyboard]: { label: '分镜创作', subtitle: '场景规划与素材生成', icon: '🎞️', color: '#d97706' },
  [NODE_TYPES.textToImage]: { label: '文字生成图片', subtitle: '根据提示词生成图片', icon: '✍️', color: '#6366f1' },
  [NODE_TYPES.editImage]: { label: '图生图', subtitle: '参考图片与提示词编辑', icon: '🖌️', color: '#ec4899' },
  [NODE_TYPES.imageDisplay]: { label: '图片展示', subtitle: '展示与传递图片素材', icon: '🖼️', color: '#10b981' },
  [NODE_TYPES.imageProcess]: { label: '图像处理', subtitle: '处理与转换图片', icon: '🔧', color: '#14b8a6' },
  // 拆分后的图像处理节点（共用青色系，按处理器语义给 icon）
  // （ipSpriteSplit/Sheet 拆分已下线，迁移为图片拆分器精灵图模式）
  [NODE_TYPES.ipSpriteMerge]: { label: '网格拼接（旧版）', subtitle: '按网格拼接图片（轻量参数版）', icon: '▦', color: '#14b8a6' },
  [NODE_TYPES.gridStitchStudio]: { label: '网格拼接', subtitle: '多图网格拼接工作台', icon: '▦', color: '#14b8a6' },
  [NODE_TYPES.ipPixelDownscale]: { label: '像素画降采样', subtitle: 'OkLab 聚类降采样出像素画', icon: '🧮', color: '#14b8a6' },
  [NODE_TYPES.ipEnhance]: { label: '图片放大', subtitle: 'swin2SR 本地放大 / 云端工作流', icon: '🔼', color: '#14b8a6' },
  [NODE_TYPES.ipCompress]: { label: '图片压缩', subtitle: 'jsquash 本地压缩（JPEG/WebP/PNG）', icon: '🗜️', color: '#14b8a6' },
  [NODE_TYPES.ipCrop]: { label: '裁切图片', subtitle: '按比例或区域裁剪图片', icon: '📐', color: '#14b8a6' },
  [NODE_TYPES.pixelEditor]: { label: '像素编辑器', subtitle: '编辑像素素材', icon: '👾', color: '#22c55e' },
  [NODE_TYPES.imageSplitter]: { label: '图片拆分器', subtitle: '框选/检测/网格切片并导出', icon: '🧩', color: '#0ea5e9' },
  [NODE_TYPES.promptReverse]: { label: '反推提示词', subtitle: '从图片提取描述', icon: '🔍', color: '#8b5cf6' },
  [NODE_TYPES.textToVoice]: { label: '生成配音', subtitle: '将文本转换为语音', icon: '🔊', color: '#a855f7' },
  [NODE_TYPES.videoGenerator]: { label: '生成视频', subtitle: '根据提示词生成视频', icon: '🎬', color: '#ef4444' },
  [NODE_TYPES.imageCompare]: { label: '图片对比', subtitle: '并排对比两张图片', icon: '🔀', color: '#06b6d4' },
  [NODE_TYPES.note]: { label: '便签', subtitle: '记录画布备注', icon: '📝', color: '#f59e0b' },
  [NODE_TYPES.depthExtract]: { label: '提取深度图', subtitle: 'Depth Anything 本地引擎', icon: '🏔️', color: '#6366f1' },
  [NODE_TYPES.pixelAtlasSearch]: { label: '像素图标搜索', subtitle: '本地搜索 16×16 像素精灵', icon: '🔎', color: '#22c55e' },
  [NODE_TYPES.pixelBuilding]: { label: '建筑素材生成', subtitle: '参数化像素建筑俯视图', icon: '🏛️', color: '#f59e0b' },
  [NODE_TYPES.lpcCharacter]: { label: '角色素材生成', subtitle: 'LPC 通用角色精灵表', icon: '🧙', color: '#22c55e' },
  [NODE_TYPES.characterStage]: { label: '角色舞台', subtitle: '预设角色移动与动作预览', icon: '🎭', color: '#a855f7' },
  [NODE_TYPES.pixellabAnim]: { label: '动作模板预览', subtitle: 'Pixellab 骨骼动作模板', icon: '🏃', color: '#fb7185' },
  [NODE_TYPES.directorDesk]: { label: '3D导演台', subtitle: '编辑三维镜头', icon: '🎥', color: '#7c3aed' },
  [NODE_TYPES.campBuilder]: { label: '场景搭建器', subtitle: '生成场景拆分建筑自由摆放', icon: '🏗️', color: '#65a30d' },
  [NODE_TYPES.photopea]: { label: '在线PS', subtitle: '在线编辑图片', icon: '🖌️', color: '#0ea5e9' },
  [NODE_TYPES.liteCanvas]: { label: '图片编辑器', subtitle: '多图编辑与合成', icon: '🧽', color: '#38bdf8' },
  [NODE_TYPES.pixelLighter]: { label: '像素打光', subtitle: '法线/光照遮罩生成', icon: '💡', color: '#f59e0b' },
  [NODE_TYPES.spriteStack]: { label: '精灵堆叠', subtitle: '四视图转假3D旋转视频', icon: '📦', color: '#8b5cf6' },
  [NODE_TYPES.workflowRunner]: { label: '执行工作流', subtitle: '运行自定义工作流', icon: '⚙️', color: '#0ea5e9' },
  [NODE_TYPES.spineEditor]: { label: '骨骼编辑器', subtitle: '编辑 Spine 动画', icon: '🦴', color: '#8b5cf6' },
  [NODE_TYPES.spineDisplay]: { label: 'Spine展示', subtitle: '预览 Spine 动画', icon: '🦴', color: '#8b5cf6' },
  [NODE_TYPES.videoDisplay]: { label: '视频展示', subtitle: '展示与传递视频素材', icon: '🎬', color: '#ec4899' },
  [NODE_TYPES.audioDisplay]: { label: '音频展示', subtitle: '展示与传递音频素材', icon: '🔊', color: '#0891b2' },
  [NODE_TYPES.videoEditor]: { label: '视频编辑器', subtitle: '截帧与编辑视频', icon: '🎞️', color: '#8b5cf6' },
  [NODE_TYPES.frameEditor]: { label: '帧编辑器', subtitle: '视频转序列帧（FrameStudio）', icon: '🎬', color: '#0ea5e9' },
  [NODE_TYPES.maskPaint]: { label: '蒙版绘制', subtitle: '绘制黑白蒙版', icon: '🎭', color: '#0ea5e9' },
  [NODE_TYPES.costumeGallery]: { label: '服装库', subtitle: '按分类浏览服装参考图', icon: '👗', color: '#e879f9' },
  [NODE_TYPES.costumeAnimeGallery]: { label: '动画服装库', subtitle: '按分类浏览动画服装参考图', icon: '🎀', color: '#f472b6' },
  [NODE_TYPES.portraitGallery]: { label: '脸型库', subtitle: '按发长发型浏览脸型参考图', icon: '🙂', color: '#fbbf24' },
  [NODE_TYPES.poseGallery]: { label: '姿势库', subtitle: '按体系浏览姿势参考图', icon: '🧍', color: '#34d399' },
  [NODE_TYPES.depthGallery]: { label: '深度库', subtitle: '按体系浏览深度图参考', icon: '🌫️', color: '#60a5fa' },
  [NODE_TYPES.animeGallery]: { label: '二次元库', subtitle: '按类型浏览二次元参考图', icon: '✨', color: '#a78bfa' },
  [NODE_TYPES.uiPrototype]: { label: 'UI原型绘制', subtitle: '绘制多页面 UI 原型并导出图片', icon: '🎨', color: '#f472b6' },
};

// 图片展示节点的来源标签（不同来源传不同 tag 做区分）
// 用于 data.tags 数组，节点内渲染为小标签
export const IMAGE_TAGS = {
  textToImage: '文生图',
  editImage: '图生图',
  upload: '上传',
  url: 'URL',
  segment: '抠图',
  enhance: '放大',
  crop: '裁切',
  imageProcess: '图像处理',
  frameEditor: '帧编辑器',
  pixelEditor: '像素',
  imageSplitter: '图片拆分',
  history: '记录',
  upstream: '连线',
  export: '导出',
  depthExtract: '深度图',
  pixelBuilding: '像素建筑',
  lpcCharacter: '角色精灵表',
  directorDesk: '3D导演台',
  photopea: '在线PS',
  liteCanvas: '图片编辑器',
  gridStitchStudio: '网格拼接',
  pixelLighter: '像素打光',
  spriteStack: '精灵堆叠',
  maskPaint: '蒙版绘制',
  costumeGallery: '服装库',
  uiPrototype: 'UI原型',
};

// 持久化配置文件名（工作区共享的顶层配置）
export const CANVAS_CONFIG = 'canvas.json';
export const HISTORY_CONFIG = 'generation-history.json';
// 每工作区、每节点类型的上次提交参数（KV: { [nodeType]: paramsSubset }）
export const LAST_PARAMS_CONFIG = 'last-params.json';
// 自动保存防抖(ms)
// 全量画布保存可能包含大量节点数据；降低触发频率，配合 saveCanvas 单飞合并。
export const SAVE_DEBOUNCE = 1000;

// ============ 多工作区隔离 ============
// 工作区清单（全局共享）：{ workspaces: [{id,name,createdAt}], activeId }
export const WORKSPACES_CONFIG = 'workspaces.json';
// 默认工作区 id（首次无清单时用）
export const DEFAULT_WORKSPACE_ID = 'default';
export const DEFAULT_WORKSPACE_NAME = '默认工作区';

/**
 * 工作区隔离的 config 路径：节点和生成记录按工作区隔离存到 configs/workspaces/<id>/ 下。
 * settings/prompt-library/panel-layout 仍共享（用户级偏好）。
 * @param {string} workspaceId
 * @param {string} fileName 'canvas.json' | 'generation-history.json'
 * @returns {string} 相对 configs 的路径，如 'workspaces/default/canvas.json'
 */
export function workspaceConfigPath(workspaceId, fileName) {
  const id = workspaceId || DEFAULT_WORKSPACE_ID;
  return `workspaces/${id}/${fileName}`;
}

export const WORKSPACE_CANVAS = 'canvas.json';
export const WORKSPACE_HISTORY = 'generation-history.json';
// 素材库（按工作区隔离）：分类 + 分类下的图片资产
export const ASSET_LIBRARY_CONFIG = 'asset-library.json';
// 节点预设库（全局共享）：保存选中节点/组子图作为可复用模板，拖拽到画布即可还原
export const NODE_PRESETS_CONFIG = 'node-presets.json';

// ============ 图像处理节点 ============
// 处理器分类（下拉按此分组），与 utils/image-ops/index.js 的 PROCESSORS 的 id 一一对应。
// run 实现在 image-ops 层，这里只定义 UI 可见的参数表。
export const IMAGE_PROCESSOR_CATEGORIES = [
  { id: 'gif', label: 'GIF 处理', icon: '🎬' },
  { id: 'sprite', label: 'Sprite Sheet', icon: '🎞️' },
  { id: 'pixel', label: '像素处理', icon: '🟦' },
  { id: 'matte', label: '抠图去背', icon: '✂️' },
  { id: 'compose', label: '图层合成', icon: '🧬' },
  { id: 'enhance', label: '画质增强', icon: '🔍' },
  { id: 'compress', label: '图片压缩', icon: '🗜️' },
  { id: 'crop', label: '裁切', icon: '📐' },
];

/**
 * 处理器清单。字段：
 * - id：与 image-ops/PROCESSORS 的 key 一致
 * - multipleIn：是否需要多输入（多张连线图作为输入，如合成）
 * - multipleOut：是否产出多帧（拆帧类）
 * - params：UI 参数表，{ key, label, type, default, min?, max?, options? }
 *   type: 'number' | 'color' | 'select' | 'bool'
 */
export const IMAGE_PROCESSORS = [
  // （gif-split/gif-merge 已下线：GIF 拆帧能力并入帧编辑器 frameEditor）
  // ---- Sprite Sheet ----
  {
    id: 'sprite-split', label: 'Sheet 拆分', category: 'sprite', multipleOut: true,
    desc: '按行列均匀切分，或自动按透明行列拆分',
    params: [
      { key: 'cols', label: '列数', type: 'number', default: 4, min: 1, max: 32 },
      { key: 'rows', label: '行数', type: 'number', default: 4, min: 1, max: 32 },
      { key: 'auto', label: '自动透明拆分', type: 'bool', default: false },
    ],
  },
  {
    id: 'sprite-merge', label: '网格拼接', category: 'sprite', multipleIn: true,
    desc: '多图按网格拼接，可调整顺序、抠图和统一背景（需 ≥2 张输入）',
    params: [
      { key: 'columns', label: '列数', type: 'number', default: 4, min: 1, max: 32 },
      { key: 'spacing', label: '间隔(px)', type: 'number', default: 0, min: 0, max: 64 },
    ],
  },
  // ---- 像素处理 ----
  {
    id: 'pixel-downscale', label: '像素画降采样', category: 'pixel', autoRun: true,
    desc: '把大图/AI 图重绘为手作像素画（块内 OkLab 聚类取色，可选全局量化与最近邻放大输出）',
    params: [
      {
        key: 'by', label: '目标方式', type: 'select', default: 'width',
        options: [{ value: 'width', label: '按宽度' }, { value: 'factor', label: '按倍数' }],
      },
      { key: 'width', label: '目标宽(px)', type: 'number', default: 64, min: 8, max: 512, showWhen: { key: 'by', eq: 'width' } },
      { key: 'factor', label: '缩小倍数', type: 'number', default: 8, min: 1.5, max: 32, step: 0.5, showWhen: { key: 'by', eq: 'factor' } },
      {
        key: 'mode', label: '取色模式', type: 'select', default: 'k-centroid',
        options: [
          { value: 'k-centroid', label: 'K-Centroid 聚类' },
          { value: 'dominant', label: '主导色' },
          { value: 'nearest', label: '最近邻' },
        ],
      },
      {
        key: 'k', label: '聚类簇数', type: 'select', default: '2', showWhen: { key: 'mode', eq: 'k-centroid' },
        options: [{ value: '2', label: '2 簇' }, { value: '3', label: '3 簇' }],
      },
      { key: 'colors', label: '颜色数(0=全部)', type: 'number', default: 0, min: 0, max: 64 },
      { key: 'alphaThreshold', label: '透明门限(0-1)', type: 'number', default: 0.5, min: 0, max: 1, step: 0.05 },
      {
        key: 'exportScale', label: '输出放大', type: 'select', default: '1',
        options: [{ value: '1', label: '1×' }, { value: '2', label: '2×' }, { value: '4', label: '4×' }, { value: '8', label: '8×' }],
      },
    ],
  },
  {
    id: 'chroma-key', label: '色度键抠图', category: 'matte',
    desc: '绿幕/蓝幕/自定义键色抠除，带平滑带',
    params: [
      { key: 'keyColor', label: '键色', type: 'color', default: '#00ff00' },
      { key: 'tolerance', label: '容差', type: 'number', default: 80, min: 0, max: 200 },
      { key: 'smoothness', label: '平滑', type: 'number', default: 30, min: 0, max: 100 },
      { key: 'erode', label: '侵蚀(px)', type: 'number', default: 0, min: 0, max: 5 },
    ],
  },
  {
    id: 'white-key', label: '白底抠图', category: 'matte',
    desc: '把接近白色的像素置透明',
    params: [
      { key: 'tolerance', label: '容差', type: 'number', default: 30, min: 0, max: 100 },
      { key: 'erode', label: '侵蚀(px)', type: 'number', default: 0, min: 0, max: 5 },
    ],
  },
  // ---- 画质增强（engine 选择：云端 AI 工作流 / LumiMatte 插件本地超分）----
  {
    id: 'enhance', label: '图片放大', category: 'enhance', multipleIn: true, minInputs: 1,
    desc: 'AI 放大高清化，支持批量：云端 image_enchanter 工作流，或 LumiMatte 插件本地超分（2x/4x）',
    params: [
      {
        key: 'engine', label: '执行引擎', type: 'select', default: 'cloud',
        options: [
          { value: 'cloud', label: '云端工作流（image_enchanter）' },
          { value: 'lumimatte', label: 'LumiMatte 插件（本地超分）' },
        ],
      },
      {
        key: 'scale', label: '放大倍数', type: 'select', default: '2',
        options: [
          { value: '2', label: '2x' },
          { value: '4', label: '4x' },
        ],
        showWhen: { key: 'engine', eq: 'lumimatte' },
      },
      { key: 'denoiseLevel', label: '降噪强度(0-1)', type: 'number', default: 0.5, min: 0, max: 1, step: 0.05,
        showWhen: { key: 'engine', eq: 'lumimatte' } },
      { key: 'faceEnhance', label: '面部增强', type: 'bool', default: true,
        showWhen: { key: 'engine', eq: 'lumimatte' } },
      { key: 'tileSize', label: '分块尺寸', type: 'number', default: 256, min: 64, max: 1024,
        showWhen: { key: 'engine', eq: 'lumimatte' } },
      { key: 'concurrency', label: '并发上限', type: 'number', default: 2, min: 1, max: 8,
        tooltip: '批量多图时同时处理的张数（LumiMatte 推理串行，过大无收益）',
        showWhen: { key: 'engine', eq: 'lumimatte' } },
    ],
  },
  // ---- 图片压缩（browser-image-compression，本地浏览器端，Web Worker 不卡 UI）----
  // mode='size'：压缩到目标体积（maxSizeMB）。mode='dimensions'：缩放到最长边 ≤ maxWidthOrHeight。
  // format='jpeg'/'webp' 体积小、'png' 无损但大；quality 仅 jpeg/webp 有效。
  {
    id: 'compress', label: '图片压缩', category: 'compress', multipleIn: true, minInputs: 1,
    desc: '本地浏览器端压缩：按目标体积或目标尺寸缩放，支持 jpeg/webp/png 格式',
    params: [
      {
        key: 'mode', label: '压缩模式', type: 'select', default: 'size',
        options: [
          { value: 'size', label: '按体积' },
          { value: 'dimensions', label: '按尺寸' },
        ],
      },
      {
        key: 'maxSizeMB', label: '目标体积(MB)', type: 'number', default: 1, min: 0.01, max: 50, step: 0.1,
        showWhen: { key: 'mode', eq: 'size' },
      },
      {
        key: 'maxWidthOrHeight', label: '最长边(px)', type: 'number', default: 1920, min: 16, max: 8192,
        showWhen: { key: 'mode', eq: 'dimensions' },
      },
      {
        key: 'format', label: '输出格式', type: 'select', default: 'jpeg',
        options: [
          { value: 'jpeg', label: 'JPEG（小）' },
          { value: 'webp', label: 'WebP（更小）' },
          { value: 'png', label: 'PNG（无损）' },
        ],
      },
      {
        key: 'quality', label: '质量(0-1)', type: 'number', default: 0.8, min: 0.1, max: 1, step: 0.05,
        showWhen: { key: 'format', in: ['jpeg', 'webp'] },
      },
    ],
  },
  // ---- 裁切（本地像素裁剪，支持批量：图片展示节点菜单「裁切图片」快速执行也走此处理器）----
  {
    id: 'crop', label: '裁切图片', category: 'crop', multipleIn: true, minInputs: 1,
    desc: '按比例（锚点对齐）或自定义百分比区域裁剪图片，支持批量',
    params: [
      {
        key: 'mode', label: '裁切方式', type: 'select', default: 'ratio',
        options: [
          { value: 'ratio', label: '按比例' },
          { value: 'custom', label: '自定义区域' },
        ],
      },
      {
        key: 'ratio', label: '目标比例', type: 'select', default: '1:1',
        options: ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3'],
        showWhen: { key: 'mode', eq: 'ratio' },
      },
      {
        key: 'anchor', label: '锚点', type: 'select', default: 'center',
        options: [
          { value: 'center', label: '居中' },
          { value: 'top', label: '顶部居中' },
          { value: 'bottom', label: '底部居中' },
          { value: 'left', label: '左侧居中' },
          { value: 'right', label: '右侧居中' },
          { value: 'topleft', label: '左上角' },
          { value: 'topright', label: '右上角' },
          { value: 'bottomleft', label: '左下角' },
          { value: 'bottomright', label: '右下角' },
        ],
        showWhen: { key: 'mode', eq: 'ratio' },
      },
      { key: 'x', label: '区域 X(%)', type: 'number', default: 0, min: 0, max: 100, step: 0.5,
        showWhen: { key: 'mode', eq: 'custom' } },
      { key: 'y', label: '区域 Y(%)', type: 'number', default: 0, min: 0, max: 100, step: 0.5,
        showWhen: { key: 'mode', eq: 'custom' } },
      { key: 'w', label: '区域宽(%)', type: 'number', default: 100, min: 1, max: 100, step: 0.5,
        showWhen: { key: 'mode', eq: 'custom' } },
      { key: 'h', label: '区域高(%)', type: 'number', default: 100, min: 1, max: 100, step: 0.5,
        showWhen: { key: 'mode', eq: 'custom' } },
    ],
  },
];

/** 按 id 取处理器元信息 */
export function getImageProcessor(id) {
  return IMAGE_PROCESSORS.find((p) => p.id === id);
}

/** 处理器默认参数（初始化节点 data.params.processorParams 用） */
export function defaultProcessorParams(processorId) {
  const p = getImageProcessor(processorId);
  if (!p) return {};
  const out = {};
  for (const param of p.params || []) {
    out[param.key] = param.default;
  }
  return out;
}

// ============ BBox AI 分析（agent_run）============
// Agent preset 初始名称（openAgentEditor 用）；系统提示词在 preset 内配置（openAgentEditor 弹窗里编辑）
export const BBOX_AGENT_INIT_NAME = 'BBox 检测器';

// 默认系统提示词（作为 openAgentEditor 的 initialPrompt，用户可在 preset 弹窗里改）
export const BBOX_AI_SYSTEM_PROMPT = `# Role
你是一个精准的 UI/游戏界面检测与资产标记 AI。你的任务是分析输入的界面图像，定位其中的各类 UI 元素与游戏组件，并输出标准严格的 JSON 数据。

# Task Instructions
对输入图像中的所有 UI 元素、角色、数值及文本进行检测与层级识别，生成包含坐标、属性、OCR文本和父子关系的完整树状 JSON 结构。

# Rules & Logic

1. **顶级结构 (Top-Level Structure):**
   - 必须包含顶层配置信息：
     - \`title\`: 根据图片内容生成一个简洁准确的界面标题（如 \`"游戏战斗界面"\`、\`"主城 UI 布局"\` 等）。
     - \`elements\`: 包含所有顶层 UI 节点的数组。

2. **元素字段与属性映射 (Element Fields & Attribute Mapping):**
   每个元素节点必须包含以下字段：
   - \`id\`: 唯一标识符，格式为 \`det-X\`（其中 X 为递增数字，如 \`det-0\`, \`det-1\` ...）。
   - \`type\`: 元素类型，必须从以下限定集合中选择：
     \`"Panel"\`, \`"Button"\`, \`"Image"\`, \`"Text"\`, \`"Icon"\`, \`"HealthBar"\`, \`"Character"\`
   - \`label\`: 英文描述标签，简要说明该元素功能（如 \`"player info panel"\`, \`"gold icon"\`, \`"attack button"\` 等）。
   - \`coords\`: 边界框坐标数组，格式为 \`[x, y, width, height]\`（必须基于输入图片原始像素尺寸）：
     - \`x\`: 左上角横坐标
     - \`y\`: 左上角纵坐标
     - \`width\`: 宽度
     - \`height\`: 高度
     - 不要重采样、拉伸或假设图片是 1280x720、1920x1080、1000x1000；只按实际输入图像的像素坐标输出。
   - \`polygon\` (可选，非矩形形状时输出): 多边形顶点点集，格式为 \`[[x1,y1],[x2,y2],...]\`（基于原图像素，按顺时针或逆时针给出轮廓顶点，不重复首点）：
     - 元素形状明显不是矩形时（圆形/椭圆按钮、菱形、六边形、星形、异形图标、不规则面板边界等）必须输出 \`polygon\`，至少 3 个顶点；圆/椭圆用 8-12 个顶点近似。
     - \`coords\` 仍必须输出（取多边形包围盒），两者保持一致。
     - 矩形元素（多数面板/按钮/文本框）无需 \`polygon\`，只给 \`coords\` 即可。
   - \`parentId\`: 父节点的 \`id\`（若为顶层根节点，则为 \`null\`；若为嵌套子节点，填入父节点 ID）。
   - \`exportSlice\`: 布尔值 (\`true\` 或 \`false\`)。独立切片资产（如按钮、图标、角色、独立图片/卡片）设为 \`true\`；容器面板、纯文本和血条等动态 UI 设为 \`false\`。
   - \`ocrText\` (仅针对包含文本的元素，可选): 识别到的实际文本内容（如 \`"艾尔文 Lv. 24"\`, \`"1280/1280"\`, \`"攻击"\`）。
   - \`textRole\` (仅针对包含文本/OCR的元素，可选):
     - \`"dynamic"\`: 动态数据/数值文本（如名字、等级、血量数值、货币数量、伤害统计等）。
     - \`"decorative"\`: 静态/装饰性/按钮文本（如关卡名、按钮文字等）。
   - \`children\` (可选): 若该元素包含内部组件，递归嵌入子元素列表，形成树状结构。

3. **嵌套与层级规则 (Hierarchy Rules):**
   - 面板 (Panel)、复杂按钮 (Button) 或角色 (Character) 等内部若包含细分元素（如面板内的文字、图标、子血条），必须放入父元素的 \`children\` 数组中。
   - 子元素中的 \`parentId\` 必须与其父元素的 \`id\` 一致。

# Output Format
仅输出纯 JSON 格式数据，请勿包含 markdown 以外的多余解释性文字。`;

// 默认用户提示词（图片以 base64 附件形式传给 AI，不嵌 prompt 文本）
export const BBOX_AI_USER_PROMPT = `请分析这张界面图像，按系统提示词的 JSON schema 输出检测结果。`;

// ============ 文生 UI（agent_run，纯文本需求 → JSON 布局）============
// Agent preset 初始名称（openAgentEditor 用）；系统提示词在 preset 内配置（openAgentEditor 弹窗里编辑）
export const UI_TEXT_AGENT_INIT_NAME = '文生 UI 设计师';

// 默认系统提示词（作为 openAgentEditor 的 initialPrompt，用户可在 preset 弹窗里改）。
// 输出 schema 与 BBox 检测同款（applyUiAnalysisToPage 直接消费），区别是输入从图片换成需求描述。
export const UI_TEXT_SYSTEM_PROMPT = `# Role
你是一个专业的游戏/UI 界面布局设计师 AI。你的任务是根据用户的自然语言需求描述设计完整界面布局，输出标准严格的 JSON 数据（与 UI 检测同款 schema），供原型画布直接落成可编辑组件。

# Task Instructions
根据用户给出的界面需求（界面类型、功能模块、风格倾向等），规划界面元素及其位置尺寸，生成包含坐标、属性和父子关系的完整树状 JSON 结构。

# Rules & Logic

1. **顶级结构 (Top-Level Structure):**
   - \`title\`: 根据需求生成简洁准确的界面标题（如 \`"游戏背包界面"\`、\`"战斗结算面板"\`）。
   - \`elements\`: 包含所有顶层 UI 节点的数组。

2. **元素字段与属性映射 (Element Fields & Attribute Mapping):**
   每个元素节点必须包含以下字段：
   - \`id\`: 唯一标识符，格式为 \`det-X\`（X 为递增数字，如 \`det-0\`, \`det-1\` ...）。
   - \`type\`: 元素类型，必须从以下限定集合中选择：
     \`"Panel"\`, \`"Button"\`, \`"Image"\`, \`"Text"\`, \`"Icon"\`, \`"HealthBar"\`, \`"Character"\`
   - \`label\`: 英文描述标签，简要说明该元素功能（如 \`"gold icon"\`, \`"close button"\`, \`"item grid panel"\`）。
   - \`coords\`: 边界框坐标数组，格式为 \`[x, y, width, height]\`（必须基于用户给定的画布像素尺寸）：
     合理铺满布局、分区清晰、间距均匀、元素不重叠错位。
   - \`polygon\` (可选，非矩形形状时输出): 多边形顶点点集 \`[[x1,y1],[x2,y2],...]\`（画布像素，≥3 个顶点，圆/椭圆用 8-12 个顶点近似）；\`coords\` 取该多边形包围盒。
   - \`value\`: 该元素在 UI 上的实际内容文本——按钮文字、数值文本（如 \`"1280/3200"\`）、图标含义（如 \`"金币图标"\`）；纯装饰性容器为空字符串 \`""\`。
   - \`ocrText\` (仅文本/按钮类元素，必须输出): 实际显示的文本内容（与 \`value\` 一致）。
   - \`textRole\` (仅含文本元素，可选): \`"dynamic"\` 动态数值文本（名字、血量数值、货币数量）| \`"decorative"\` 静态/按钮文本。
   - \`parentId\`: 父节点 \`id\`（顶层根节点为 \`null\`）。
   - \`children\` (可选): 内部细分元素（面板内文字、图标、子血条）递归嵌入，子元素 \`parentId\` 与父元素 \`id\` 一致。

3. **布局规则 (Layout Rules):**
   - 遵循用户描述的功能分区（顶栏/侧栏/内容网格/底栏等）；常见界面遵循平台惯例（HUD、背包、商城、主城、结算等）。
   - 元素间留 8-16px 间距，贴边元素留 12-24px 安全边距；文本元素的 \`coords\` 高度约为字号的 1.4-1.8 倍。
   - 物品数量角标等计数元素：\`label\` 中包含 \`badge\` 或 \`count\` 关键词，\`value\` 填数字。

# Output Format
仅输出纯 JSON 格式数据，请勿包含 markdown 代码块以外的多余解释性文字。`;

// 默认用户提示词模板（宿主在其后拼接画布尺寸与用户需求描述）
export const UI_TEXT_USER_PROMPT = `请根据下面的 UI 需求描述，按系统提示词的 JSON schema 输出完整界面布局。`;

// ============ 反推提示词（agent_run，多图）============
// Agent preset 初始名称（openAgentEditor 用）；系统提示词在 preset 内配置（openAgentEditor 弹窗里编辑）
export const PROMPT_REVERSE_AGENT_INIT_NAME = '反推提示词';

// 默认系统提示词（作为 openAgentEditor 的 initialPrompt，用户可在 preset 弹窗里改）
// 产出是「可直接用于文生图」的提示词文本（纯文本 / Markdown），每张图一段。
export const PROMPT_REVERSE_SYSTEM_PROMPT = `你是一位图片分析师，根据参考图片输出详尽且全面的 JSON 格式提示词，旨在涵盖精准复刻原图所需的一切要素。
内容须具体包含：画面元素(如 身体部位，道具）矩形box信息(sx, sy, ex, ey),  主体对象、服饰穿搭、发型设计、精微细节、配饰道具、拍摄设备、场景环境、光影布局、艺术风格、肢体姿态、构图、色彩、材质、氛围及其他所有相关元素，以确保原图的每一处细节均能被精确重现。只输出 JSON。`;

// 默认用户提示词（图片以 base64 附件形式传给 AI，不嵌 prompt 文本）
export const PROMPT_REVERSE_USER_PROMPT = `请对附带的每张图片分别反推一段可直接用于文生图的提示词，按系统提示词的格式输出。`;

// ============ 提示词优化（agent_run，纯文本，无图）============
// 与 BBox / 反推提示词同款：systemPrompt 在 agent preset 内配置，settings 只存 id + userPrompt 模板。
// 供文生图/编辑图片节点提示词框右下角「优化」图标调用，弹框输入优化方向后调 agent，diff 展示新旧差异。
export const PROMPT_OPTIMIZE_AGENT_INIT_NAME = '提示词优化师';

// 默认系统提示词（作为 openAgentEditor 的 initialPrompt，用户可在 preset 弹窗里改）
export const PROMPT_OPTIMIZE_SYSTEM_PROMPT = `# Role
你是一名资深的 AI 绘画提示词工程师，专精 Stable Diffusion / Midjourney / 即梦 / DALL·E / GPT Image 等文生图与图生图模型的提示词优化。

# Task
用户会给你一段原始提示词（中文或英文）和一个「优化方向」（自然语言描述，如「更写实一点」「增加光影细节」「改成赛博朋克风」）。你需要输出一段优化后的提示词，并说明改了什么。

# Rules
1. 保留原始提示词的核心主体和意图，不要凭空更换主题。
2. 严格按「优化方向」调整，方向里没要求的部分不要擅自大改。
3. 输出语言：原始提示词是英文就输出英文，是中文就输出中文；方向用哪种语言不影响输出语言。一般文生图推荐英文。
4. 优化后的提示词应结构清晰：主体描述 → 风格关键词 → 细节关键词（材质/光影/镜头/质量），关键词用英文逗号分隔便于复用。
5. 长度控制在 30-80 个英文单词（或等量中文），不要太短也不要堆砌。

# Output Format
第一行直接输出优化后的提示词正文（纯文本，不要 markdown 代码块包裹，不要前后缀解释）。
然后空一行。
然后用简短一两句中文说明本次主要改了什么（如「补充了体积光和材质质感关键词，去掉了模糊表述」）。

不要输出 JSON，不要输出多个版本，不要重复原始提示词。`;

// 默认用户提示词模板（{prompt}=原始提示词，{direction}=优化方向，由调用方替换）
export const PROMPT_OPTIMIZE_USER_PROMPT = `原始提示词：
{prompt}

优化方向：
{direction}`;

// ============ 统一抠图节点（cutout）============
// 合并「白底抠图」「色度键抠图」「工作流抠图」「Rembg 插件」四种能力，
// 节点内 select 切换 mode，参数表随 mode 切换（ParamField 的 showWhen 联动）。
//
// - mode=whiteKey    本地算法：把接近白色的像素置透明（utils/image-ops PROCESSORS['white-key']）
// - mode=chromaKey   本地算法：绿幕/蓝幕/自定义键色抠除（PROCESSORS['chroma-key']）
// - mode=workflow    云端工作流：调 image_enchanter 工作流 process_type=segment
// - mode=rembg       Rembg 插件：调 workflow.rembg 插件（rembg_remove/mask/alpha_matting/sam）
//                    rembgMode 子下拉切换 rembg 动作（白底/色度键模式参数表互斥；workflow/rembg 用各自的子参数表）
//
// 参数表统一存 data.params，格式与 IMAGE_PROCESSORS 一致（ParamField 可直接渲染）。
// 多图批量：所有模式均支持多张输入（FileUpload 多图 + 上游连线）。
export const CUTOUT_MODES = [
  { value: 'whiteKey', label: '白底抠图（本地）', desc: '把接近白色的像素置透明，适合白底图' },
  { value: 'chromaKey', label: '色度键抠图（本地）', desc: '绿幕/蓝幕/自定义键色抠除，带平滑带' },
  { value: 'workflow', label: '工作流抠图（云端）', desc: '调用 image_enchanter 工作流云端 AI 抠图' },
  { value: 'rembg', label: 'Rembg 抠图（插件）', desc: '调用 Rembg 插件 HTTP 服务，多分割模型可选' },
  { value: 'lumimatte', label: 'LumiMatte 抠图（插件）', desc: '调用 LumiMatte 插件 ISNet 本地推理抠图（人像/发丝/商品）' },
];

// 默认 mode
export const DEFAULT_CUTOUT_MODE = 'whiteKey';

// Rembg 支持的模型列表（与 rembg 插件 actions.js 的 MODEL_OPTIONS 一致）
// 必须在 CUTOUT_PARAMS 之前定义（CUTOUT_PARAMS.rembg 引用此常量，避免 TDZ）
export const REMBG_MODELS = [
  { value: 'u2net', label: 'u2net (默认·通用)' },
  { value: 'u2netp', label: 'u2netp (轻量·快速)' },
  { value: 'u2net_human_seg', label: 'u2net_human_seg (人像)' },
  { value: 'u2net_cloth_seg', label: 'u2net_cloth_seg (服饰)' },
  { value: 'silueta', label: 'silueta (通用·小体积)' },
  { value: 'isnet-general-use', label: 'isnet-general-use (通用·高精度)' },
  { value: 'isnet-anime', label: 'isnet-anime (动漫角色)' },
  { value: 'birefnet-general', label: 'birefnet-general (通用·BiRefNet)' },
  { value: 'birefnet-general-lite', label: 'birefnet-general-lite (通用·轻量)' },
  { value: 'birefnet-portrait', label: 'birefnet-portrait (人像)' },
  { value: 'birefnet-dis', label: 'birefnet-dis (二分图)' },
  { value: 'birefnet-hrsod', label: 'birefnet-hrsod (高分辨率显著性)' },
  { value: 'birefnet-cod', label: 'birefnet-cod (伪装目标)' },
  { value: 'birefnet-massive', label: 'birefnet-massive (大规模训练)' },
  { value: 'bria-rmbg', label: 'bria-rmbg (商业级)' },
  { value: 'sam', label: 'sam (需 prompt 提示)' },
];

// 模式对应的参数表（ParamField 渲染，支持 showWhen 条件显隐）。
// workflow 模式无参数（云端黑盒）；其余模式按各自算法/插件字段定义。
// 每个参数表的 key 与 cutout.js 的 runCutout 解析一一对应。
// showWhen 格式与 ImageProcessNode.ParmField 一致：{ key, eq?|in? }，按 allParams[key] 判断。
export const CUTOUT_PARAMS = {
  // ---- 白底抠图（本地算法 whiteKey）----
  whiteKey: [
    { key: 'tolerance', label: '容差', type: 'number', default: 30, min: 0, max: 100 },
    { key: 'erode', label: '侵蚀(px)', type: 'number', default: 0, min: 0, max: 5 },
  ],
  // ---- 色度键抠图（本地算法 chromaKey）----
  chromaKey: [
    { key: 'keyColor', label: '键色', type: 'color', colorPicker: true, default: '#00ff00' },
    { key: 'tolerance', label: '容差', type: 'number', default: 80, min: 0, max: 200 },
    { key: 'smoothness', label: '平滑', type: 'number', default: 30, min: 0, max: 100 },
    { key: 'erode', label: '侵蚀(px)', type: 'number', default: 0, min: 0, max: 5 },
  ],
  // ---- 工作流抠图（云端 image_enchanter）----
  workflow: [],
  // ---- Rembg 抠图（插件，子动作切换）----
  // rembgMode 子下拉：去背景/掩码/Alpha Matting/SAM（批量由多图输入自动触发）
  // model/baseUrl/timeout 由插件配置注入，不在表单里；af/ab/ae 仅 alphaMatting 显；
  // backgroundColor 仅 remove/alphaMatting 显；postProcessMask 仅 mask 显；extras 仅 sam 显。
  rembg: [
    {
      key: 'rembgMode', label: 'Rembg 动作', type: 'select', default: 'remove',
      options: [
        { value: 'remove', label: '去背景（透明）' },
        { value: 'mask', label: '生成掩码（黑白）' },
        { value: 'alphaMatting', label: 'Alpha Matting（精细）' },
        { value: 'sam', label: 'SAM 提示分割' },
      ],
    },
    {
      key: 'model', label: '分割模型', type: 'select', default: 'u2net',
      options: REMBG_MODELS,
    },
    {
      key: 'backgroundColor', label: '背景色', type: 'text', colorPicker: true, default: '',
      tooltip: '可选纯色背景，如 "255,255,255,255" 或 "#FFFFFF"。留空=透明',
      showWhen: { key: 'rembgMode', in: ['remove', 'alphaMatting'] },
    },
    // Alpha Matting 专用参数
    { key: 'af', label: '前景阈值', type: 'number', default: 240, min: 0, max: 255,
      showWhen: { key: 'rembgMode', eq: 'alphaMatting' } },
    { key: 'ab', label: '背景阈值', type: 'number', default: 10, min: 0, max: 255,
      showWhen: { key: 'rembgMode', eq: 'alphaMatting' } },
    { key: 'ae', label: '侵蚀尺寸', type: 'number', default: 10, min: 0, max: 100,
      showWhen: { key: 'rembgMode', eq: 'alphaMatting' } },
    // 掩码后处理（mask 模式）
    { key: 'postProcessMask', label: '掩码后处理', type: 'bool', default: false,
      showWhen: { key: 'rembgMode', eq: 'mask' } },
    // SAM prompt（sam 模式）
    { key: 'extras', label: 'SAM Prompt(JSON)', type: 'text', default: '',
      tooltip: 'JSON 对象，如 {"sam_prompt":[{"type":"point","data":[724,740],"label":1}]}',
      showWhen: { key: 'rembgMode', eq: 'sam' } },
    // 并发上限（批量多图时限流，避免压垮插件服务）
    { key: 'concurrency', label: '并发上限', type: 'number', default: 4, min: 1, max: 8,
      tooltip: '批量多图时同时处理的张数' },
  ],
  // ---- LumiMatte 抠图（插件，ISNet 本地推理）----
  // baseUrl/timeout 由插件配置注入；服务端推理全局串行，并发默认 2（超出部分在服务端排队）
  lumimatte: [
    { key: 'concurrency', label: '并发上限', type: 'number', default: 2, min: 1, max: 8,
      tooltip: '批量多图时同时处理的张数（LumiMatte 推理串行，过大无收益）' },
  ],
};

/** 抠图模式对应参数表的默认值（初始化节点 data.params.modeParams 用） */
export function defaultCutoutParams(mode) {
  const params = CUTOUT_PARAMS[mode] || [];
  const out = {};
  for (const p of params) out[p.key] = p.default;
  return out;
}

// ============ Depth Anything Web 引擎节点（ipEnhance / ipCompress / depthExtract）============
// 三个独立节点共用 vendor/depth-anything-web iframe 引擎（协议见 utils/depth-anything-bridge.js）。
// 节点类型 → 固定任务：ipEnhance=upscale（swin2SR 放大，engine=cloud 时转走 image_enchanter 工作流）、
// ipCompress=compress（jsquash 压缩）、depthExtract=depth（Depth Anything V2 深度图）。
export const DEPTH_TASK_BY_TYPE = {
  [NODE_TYPES.ipEnhance]: 'upscale',
  [NODE_TYPES.ipCompress]: 'compress',
  [NODE_TYPES.depthExtract]: 'depth',
};

// 三任务参数表（各节点只取自己任务的表）
export const DEPTH_ENGINE_PARAMS = {
  depth: [
    {
      key: 'modelId',
      label: '模型',
      type: 'select',
      default: 'onnx-community/depth-anything-v2-small',
      options: [
        { value: 'onnx-community/depth-anything-v2-small', label: 'V2 Small（快，默认）' },
        { value: 'onnx-community/depth-anything-v2-base', label: 'V2 Base（均衡）' },
        { value: 'onnx-community/depth-anything-v2-large', label: 'V2 Large（慢，精细）' },
      ],
    },
    {
      key: 'maxSize',
      label: '分辨率上限',
      type: 'select',
      default: '1024',
      tooltip: '推理前把长边缩到此值（模型再缩到 518），越大越慢',
      options: [
        { value: '512', label: '512' },
        { value: '768', label: '768' },
        { value: '1024', label: '1024（默认）' },
        { value: '1536', label: '1536' },
        { value: '2048', label: '2048' },
      ],
    },
    {
      key: 'colormap',
      label: '配色',
      type: 'select',
      default: 'gray',
      options: [
        { value: 'gray', label: '灰度图（默认）' },
        { value: 'heat', label: '彩色热力图' },
      ],
    },
    {
      key: 'invert',
      label: '反色',
      type: 'bool',
      default: false,
      tooltip: '近处白/远处黑 反转',
    },
  ],
  upscale: [
    {
      key: 'engine',
      label: '引擎',
      type: 'select',
      default: 'local',
      tooltip: '本地=iframe 内 swin2SR 模型离线推理；云端=image_enchanter 工作流',
      options: [
        { value: 'local', label: '本地（swin2SR，离线）' },
        { value: 'cloud', label: '云端（image_enchanter 工作流）' },
      ],
    },
    {
      key: 'scale',
      label: '放大倍数',
      type: 'select',
      default: '2',
      options: [
        { value: '2', label: '2x' },
        { value: '4', label: '4x' },
      ],
    },
    {
      key: 'modelId',
      label: '模型',
      type: 'select',
      default: '',
      tooltip: '留空按倍数选默认：2x=lightweight，4x=realworld',
      options: [
        { value: '', label: '默认（按倍数）' },
        { value: 'Xenova/swin2SR-lightweight-x2-64', label: 'lightweight-x2（快）' },
        { value: 'Xenova/swin2SR-classical-sr-x2-64', label: 'classical-x2' },
        { value: 'Xenova/swin2SR-realworld-sr-x4-64-bsrgan-psnr', label: 'realworld-x4（默认 4x）' },
        { value: 'Xenova/swin2SR-classical-sr-x4-64', label: 'classical-x4' },
        { value: 'Xenova/swin2SR-compressed-sr-x4-48', label: 'compressed-x4' },
      ],
    },
    {
      key: 'sharpen',
      label: '锐化强度',
      type: 'number',
      default: 0,
      min: 0,
      max: 1,
      step: 0.1,
      tooltip: '0-1，仅本地引擎生效',
    },
  ],
  compress: [
    {
      key: 'format',
      label: '输出格式',
      type: 'select',
      default: 'jpeg',
      options: [
        { value: 'jpeg', label: 'JPEG' },
        { value: 'webp', label: 'WebP' },
        { value: 'png', label: 'PNG（无损压缩）' },
      ],
    },
    {
      key: 'quality',
      label: '质量',
      type: 'number',
      default: 80,
      min: 1,
      max: 100,
      tooltip: '有损格式 1-100，越高越清晰体积越大',
    },
    {
      key: 'scale',
      label: '缩放百分比',
      type: 'number',
      default: 100,
      min: 10,
      max: 100,
      step: 5,
      tooltip: '输出相对输入的百分比',
    },
    {
      key: 'maxDimension',
      label: '最长边上限',
      type: 'number',
      default: 0,
      min: 0,
      max: 8192,
      tooltip: '像素，0=不限制',
    },
    {
      key: 'effort',
      label: '压缩力度',
      type: 'number',
      default: 3,
      min: 1,
      max: 6,
      tooltip: 'PNG/WebP 编码器搜索力度，越高越小越慢',
    },
  ],
};

/** 旧 depthExtract 参数（grayscale/predOnly 字符串）→ 新深度任务参数迁移 */
export function migrateLegacyDepthParams(params = {}) {
  const out = {};
  for (const p of DEPTH_ENGINE_PARAMS.depth) out[p.key] = p.default;
  if (params.grayscale === 'false') out.colormap = 'heat';
  return out;
}

/** 引擎节点某任务参数默认值（建节点/重置参数时用） */
export function defaultDepthEngineParams(task) {
  const list = DEPTH_ENGINE_PARAMS[task] || [];
  const out = {};
  for (const p of list) out[p.key] = p.default;
  return out;
}
