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
const clip = object({
  action: choice('insert', 'update', 'move', 'remove'),
  clipId: text, position: { type: 'integer', minimum: 1, description: '插入或移动后的序号，从 1 开始。插入默认追加' },
  duration: { type: 'number', minimum: 0.1 }, subtitle: text, resolution: text, sourceId: text, imagePrompt: text,
  videoPrompt: object({ prompt: text, assetIds: ids, model: text, mode: choice('', 'frames2video'),
    aspect: text, duration: text, quality: text, enableSound: choice('on', 'off') }),
}, ['action']);

export default [
  { name: 'get_storyboard', description: '读取当前项目、片段与提示词、素材 ID、选区、任务和模型。可指定 boardId 定位已打开的编辑器。',
    inputSchema: object({ boardId: text, includeImageModels: { type: 'boolean' } }) },
  tool('import_assets', '从 Flow Spaces 服务端电脑导入用户指定的本地图片（如 PNG）、视频或音频到当前素材库。传 path 或 paths，必须是绝对路径。单个文件返回 assetId，批量按顺序返回 assets[].assetId。用 edit_timeline 的 sourceId 或 videoPrompt.assetIds 绑定，不自动生成。',
    { path: text, paths: { type: 'array', items: text, minItems: 1 } }),
  tool('list_projects', '列出历史项目与当前会话的草稿。'),
  tool('create_project', '新建独立项目并切换，可传入按顺序排列的片段。空项目仅为草稿。', {
    title: text, notes: text, resolution: text,
    clips: { type: 'array', items: object({ duration: { type: 'number', minimum: 0.1 }, subtitle: text, imagePrompt: text, prompt: text }) },
  }, ['title']),
  tool('open_project', '用 list_projects 得到的 boardId 切换项目。', { boardId: text }, ['boardId']),
  tool('update_project', '修改当前项目资料、导出分辨率、轨道可见性或配乐。musicId 为空字符串可移除配乐。', {
    title: text, notes: text, resolution: text, musicId: text,
    tracks: object({ video: { type: 'boolean' }, subtitles: { type: 'boolean' }, music: { type: 'boolean' } }),
  }),
  tool('edit_timeline', '按顺序批量编辑，一次撤销。除 insert 外需 clipId。sourceId 为空清除画面，videoPrompt.assetIds 按顺序指定引用，提示词用 @[素材ID]。只修改指定字段，不触发生成。',
    { edits: { type: 'array', minItems: 1, items: clip } }, ['edits']),
  tool('timeline_control', '选择片段、定位播放头、设置导出区间（秒）、清除选区、撤销或重做。',
    { action: choice('select', 'seek', 'range', 'clearRange', 'undo', 'redo'), clipId: text, time: seconds, start: seconds, stop: seconds }, ['action']),
  tool('generate_audio', '传 speakerId（voice 设定 ID）生成角色音色样本，默认用 LibTV seed-audio-1.5 和角色试音句，截取或补齐为两秒用于视频声线参考。普通配音省略 speakerId，朗读 prompt 全文。voiceId 是服务商音色 ID。仅 LibTV seed-audio-1.0 和 seed-audio-1.5 使用 voicePrompt 描述音色与语气，默认取角色 description，传空字符串可清除。可能计费。',
    { prompt: text, voicePrompt: text, speakerId: text, plugin: choice('libtv', 'minimax', 'fish-audio', 'qianyin'), model: text, voiceId: text }),
  tool('generate_image', '提交一次生图任务。可指定 clipId 自动关联参考图。assetIds 为 1 至 4 张图片时走图生图，否则文生图。可能计费。',
    { title: text, prompt: text, clipId: text, assetIds: ids, model: text, ratio: text, resolution: text, negativePrompt: text }, ['prompt']),
  tool('generate_video', '按片段已有提示词和引用生成一个或多个视频。先用 edit_timeline 编辑。先出图再生视频时设 withImages=true。可能计费。',
    { clipIds: { ...ids, minItems: 1 }, withImages: { type: 'boolean' }, imageModel: text }, ['clipIds']),
  tool('export_video', '异步导出当前项目。默认导出时间线选区，没有选区则导出全部。scope=all 强制全片。默认沿用字幕与配乐轨设置。返回 jobId，使用 get_export_status 查询，勿重复提交。浏览器录制需保持页面在前台。',
    { scope: choice('auto', 'all'), subtitles: { type: 'boolean' }, music: { type: 'boolean' } }),
  tool('get_export_status', '查询当前项目导出记录，可按 jobId 查询单项。jobs 中 progress 为 0–100，completed 时 downloadPath 为需携带 Bearer 的 HTTP 相对下载路径，failed 时查看 error。', { jobId: text }),
  tool('control_generation', '按任务 ID 暂停、恢复、取消或重试当前项目的生成任务。重试可能计费。',
    { action: choice('pause', 'resume', 'cancel', 'retry'), jobId: text }, ['action', 'jobId']),
];
