// 宿主单独编译此文件，工具描述不依赖前端运行时。
const text = { type: 'string' };
const seconds = { type: 'number', minimum: 0 };
const ids = { type: 'array', items: text, uniqueItems: true };
const choice = (...values) => ({ type: 'string', enum: values });
const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const editor = { type: 'string', description: 'get_storyboard 返回的当前编辑器 ID，切换项目后重新获取' };
const tool = (name, description, properties = {}, required = []) => ({
  name, description, inputSchema: object({ editor, ...properties }, ['editor', ...required]),
});
const flag = { type: 'boolean' };
const many = { ...ids, minItems: 1 };
const preset = object({ id: text, type: choice('character', 'scene', 'prop', 'voice'), name: text, prompt: text, description: text }, ['id','type','name','prompt']);
const presets = { type: 'array', items: preset, minItems: 1 };
const image = { title: text, prompt: text, assetIds: ids, model: text, ratio: text, resolution: text, negativePrompt: text };
const shot = { clipId: text, time: { ...seconds, description: '目标镜头的段内起始秒数，见 get_storyboard 的 shotSlots' },
  form: object({ ...image, assetIds: { ...ids, maxItems: 4 }, mode: choice('image_to_image') }) };
const batch = { clipIds: many, imageModel: text, imageMode: choice('text_to_image','image_to_image'), resolution: text, dryRun: flag, missingOnly: flag };
const fields = {
  shotImages: { type: 'array', items: object({ name: text, time: { ...seconds, description: '片段内相对秒数' },
    form: object({ ...image, mode: choice('image_to_image') }), outputIds: { ...ids, description: '产出图片素材 ID' } }, ['name', 'time']) },
  promptIds: ids, mark: object({ color: text, note: text }, ['color']),
  duration: { type: 'number', minimum: 0.1 }, subtitle: text, resolution: text, sourceId: text, imagePrompt: text,
  videoPrompt: object({ prompt: text, assetIds: ids, model: text, mode: choice('', 'frames2video'),
    aspect: text, duration: text, quality: text, tailOnly: flag, manualDuration: flag, enableSound: choice('on', 'off') }),
};
const clip = object({ ...fields,
  action: choice('insert', 'update', 'move', 'remove'),
  clipId: text, position: { type: 'integer', minimum: 1, description: '插入或移动后的序号，从 1 开始。插入默认追加' },
}, ['action']);

export default [
  { name: 'get_storyboard', description: '读取当前项目、片段与提示词、素材 ID、选区、任务和模型。可指定 boardId 定位已打开的编辑器。',
    inputSchema: object({ boardId: text, includeImageModels: { type: 'boolean' } }) },
  tool('import_assets', '从 Flow Spaces 服务端电脑导入用户指定的本地图片（如 PNG）、视频或音频到当前素材库。传 path 或 paths，必须是绝对路径。单个文件返回 assetId，批量按顺序返回 assets[].assetId。用 edit_timeline 的 sourceId 或 videoPrompt.assetIds 绑定，不自动生成。',
    { path: text, paths: { type: 'array', items: text, minItems: 1 } }),
  tool('import_shot_images', '批量导入本机分镜图并回填到当前项目。先读 get_storyboard.shotSlots，每镜传 clipId、段内起始秒数 time 和图片绝对路径 paths，可传 taskId、group 和 candidateNumbers 去重。首图优先，保留旧候选。不会触发生成。',
    { shots: { type: 'array', minItems: 1, items: object({ clipId: text, time: seconds, paths: many, taskId:text, group:text, candidateNumbers:{ type:"array",items:seconds } }, ['clipId', 'time', 'paths']) } }, ['shots']),
  tool('list_projects', '列出历史项目与当前会话的草稿。'),
  tool('create_project', '新建独立项目并切换，assetIds 复用当前项目素材，clips[].promptIds 绑定新设定，videoPrompt 优先于 prompt。空项目仅为草稿。', {
    title: text, notes: text, resolution: text,
    assetPrompts: presets, assetIds: ids, clips: { type: 'array', items: object({ ...fields, prompt: text }) },
  }, ['title']),
  tool('create_project_from_json', '从完整分镜 JSON 新建独立项目并切换。传入 JSON 对象或 JSON 文本，需包含 clips 数组。保留素材、设定和轨道配置，忽略原 boardId。空片段列表仅创建草稿。', {
    json: { anyOf: [{ type: 'object' }, { type: 'string', minLength: 1 }] },
  }, ['json']),
  tool('open_project', '切换项目。将 list_projects 返回的目标项目或草稿的 id 传给 boardId。', { boardId: text }, ['boardId']),
  tool('update_project', '修改当前项目资料、导出分辨率、轨道可见性或配乐。musicId 为空字符串可移除配乐。', {
    title: text, notes: text, resolution: text, musicId: text, exportAspect: text, frameFit: choice('contain', 'cover'),
    tracks: object({ video: { type: 'boolean' }, subtitles: { type: 'boolean' }, music: { type: 'boolean' } }),
  }),
  tool('edit_timeline', 'mark.color 为 #RRGGBB，空串清除标记。promptIds 绑定设定。按顺序批量编辑，一次撤销。除 insert 外需 clipId。sourceId 为空清除画面，videoPrompt.assetIds 按顺序指定引用，提示词用 @[素材ID]。只修改指定字段，不触发生成。',
    { edits: { type: 'array', minItems: 1, items: clip } }, ['edits']),
  tool('timeline_control', 'select 传 clipId 或 clipIds 多选，unfinished 跳至首个缺视频片段，播放或暂停、定位播放头、设置导出区间（秒）、清除选区、撤销或重做。',
    { action: choice('select', 'play', 'pause', 'unfinished', 'seek', 'range', 'clearRange', 'undo', 'redo'), clipId: text, clipIds: many, time: seconds, start: seconds, stop: seconds }, ['action']),
  tool('generate_audio', '传 speakerId（voice 设定 ID）生成角色音色样本，默认用 LibTV seed-audio-1.5 和角色试音句，截取或补齐为两秒用于视频声线参考。普通配音省略 speakerId，朗读 prompt 全文。voiceId 是服务商音色 ID。仅 LibTV seed-audio-1.0 和 seed-audio-1.5 使用 voicePrompt 描述音色与语气，默认取角色 description，传空字符串可清除。可能计费。',
    { prompt: text, voicePrompt: text, speakerId: text, plugin: choice('libtv', 'minimax', 'fish-audio', 'qianyin'), model: text, voiceId: text }),
  tool('set_shot_image', '设置一个镜头的分镜图名称、图生图参数或已有产出，不生成。form.assetIds 为参考图片 ID，outputIds 为展示图片 ID，传 [] 清空产出。未指定的字段和其他镜头保持不变。',
    { ...shot, name: text, outputIds: ids }, ['clipId', 'time']),
  tool('generate_shot_image', '对单个镜头提交图生图，沿用分镜图表单，form 可覆盖参数。需 1 至 4 张参考图。结果只回填该镜头和素材库。dryRun=true 仅预检，实际提交可能计费。',
    { ...shot, dryRun: flag }, ['clipId', 'time']),
  tool('generate_image', '提交一次生图任务。可指定 clipId 关联参考图或 promptId 关联图片设定。assetIds 为 1 至 4 张图片时走图生图，否则文生图。可能计费。',
    { ...image, clipId: text, promptId: text }, ['prompt']),
  tool('generate_video', '按片段已有提示词和引用生成一个或多个视频。先用 edit_timeline 编辑。先出图再生视频时设 withImages=true。dryRun 仅预检，missingOnly 仅补缺视频。可能计费。',
    { ...batch, withImages: flag }, ['clipIds']),
  tool('export_video', '异步导出当前项目。默认导出时间线选区，没有选区则导出全部。scope=all 强制全片。默认沿用字幕与配乐轨设置。返回 jobId，使用 get_export_status 查询，勿重复提交。浏览器录制需保持页面在前台。',
    { scope: choice('auto', 'all'), subtitles: { type: 'boolean' }, music: { type: 'boolean' } }),
  tool('get_export_status', '查询当前项目导出记录，可按 jobId 查询单项。jobs 中 progress 为 0–100，completed 时 downloadPath 为需携带 Bearer 的 HTTP 相对下载路径，failed 时查看 error。', { jobId: text }),
  tool('control_generation', 'jobId 或 jobIds 控制任务。retry 可能计费，query 仅限单个失败视频。关联步骤联动。',
    { action: choice('pause', 'resume', 'cancel', 'retry', 'query'), jobId: text, jobIds: many }, ['action']),
  tool('manage_presets', '按 ID 新增或完整更新设定，不改类型，不生成。', { presets }, ['presets']),
  tool('generate_presets', '批量生成待生成设定。voiceId 是服务商音色，dryRun 仅预检。可能计费。',
    { promptIds: many, imageModel: text, voiceModel: text, voices: { type: 'array', items: object({ speakerId: text, voiceId: text, voicePrompt: text }, ['speakerId']) }, dryRun: flag }, ['promptIds']),
  tool('get_generation_status', '按 jobId 或 batchId 查询任务进度、依赖、错误和结果 ID，省略则全部。', { jobId: text, batchId: text }),
  tool('query_generation', '回查单个失败的 LibTV 视频，不重新生成。', { jobId: text }, ['jobId']),
  tool('list_asset_versions', '查询素材版本组，assetId 可选，clipId 另查片段成片历史。', { assetId: text, clipId: text }),
  tool('set_asset_version', '切换当前版本，可指定 clipId 同步片段同组引用。clipVideo=true 切换历史成片，需 clipId。', { assetId: text, clipId: text, clipVideo: flag }, ['assetId']),
  tool('assign_image', '将已有图片 assetId 绑定到 assetPrompts 中的人物、场景或道具 promptId，填充设定占位并同步关联片段参考图，跳过首尾帧。不生成、不计费。返回关联片段 clipIds。',
    { assetId: text, promptId: text }, ['assetId', 'promptId']),
  tool('assign_voice', '绑定已有音频到 voice 设定并更新相关片段。', { assetId: text, speakerId: text }, ['assetId', 'speakerId']),
  tool('fill_subtitles', '从对白补齐空字幕，保留已有字幕，默认全片。', { clipIds: many }),
  tool('generate_batch', '批量生成图片、视频或先图后视频。dryRun 仅预检，missingOnly 仅补缺视频。可能计费。', { ...batch, action: choice('image', 'video', 'both') }, ['clipIds', 'action']),
  tool('edit_video_segment', '局部修改，时间按片段内秒数，需 FFmpeg，可能计费，结果需单独应用。', { clipId: text, start: seconds, stop: seconds, note: text, model: text }, ['clipId','start','stop','note']),
  tool('apply_video_edit', '用户确认后拼接已完成的局部修改，保留历史版本。', { jobId: text }, ['jobId']),
  tool('regenerate_asset', '用保存的提示词和可用参数重新生成，可覆盖参数，指定 clipId 同步同组引用。可能计费。', { ...image, assetId: text, clipId: text, voiceId: text, voicePrompt: text, plugin: text }, ['assetId']),
  tool('set_project_cover', '从 get_storyboard 的 cover.imageIds 选择封面。', { imageId: text }, ['imageId']),
  tool('generate_cover', '生成项目封面，默认 3:4，可引用图片，可能计费。', image, ['prompt']),
  tool('reorder_generation', '将排队任务及关联步骤移到目标之前或之后，省略目标置顶。', { jobId: text, targetId: text, after: flag }, ['jobId']),
  tool('export_assets', '在编辑器发起素材 ZIP 下载，含项目 JSON。默认全部，可仅导出引用项。', { referencedOnly: flag }),
  tool('get_usage_stats', '本人跨项目生成数量与预估花费汇总（cost 单位为元，unknown 为缺少时长的计价视频数），毫秒时间戳，左闭右开，默认至今全部。', { start: seconds, end: seconds }),
];
