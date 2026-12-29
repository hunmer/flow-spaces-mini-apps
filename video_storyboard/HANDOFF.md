# 视频分镜 Miniapp 交接

当前版本为 [1.67.1](manifest.json)。封面默认使用文生图表单，[coverCharacters](src/model.js) 按角色设定顺序提取当前图，每个角色一张，默认选中前四张。文生图工作流不接收 images，有参考图时 [ImageDialog](src/ImageDialog.jsx) 按 image_to_image 获取模型、比例并提交，清空后走 text_to_image。

1.67.0 起，顶部「预设库」和项目信息的「智能生成封面」共用 [Cover.jsx](src/Cover.jsx)，预设表单在 [images.js](src/images.js) 的 coverPresets 中定义。封面任务复用 ImageDialog 和图片队列，服务端在保存所有图片后使用宿主 sharp 将第一张转为 WebP。上传与生成共用 `data/storyboards/<boardId>/cover.webp`，队列 covers 按 boardId 保存缓存版本。上传封面或提交封面任务时，即使项目尚无片段也会入库。

1.66.0 起，[片段历史](src/Panels.jsx) 的「生成信息」读取该版本的 videoTask 与 videoPrompt。[跳转地址](src/libtv.js) 仅使用该版本的画布 UUID 和原执行 ID，工作流打开对应的执行快照。上传成片显示「文件信息」。

1.65.0 起，[生成队列](src/services/queue.js) 在下载前把原工作流及画布标识写入每个生成视频的 videoTask。[项目模型](src/model.js) 按素材 ID 补齐旧记录，SQLite 重开、历史版本切换和队列清理后仍可追溯。回查沿用原执行 ID，远端地址去掉查询参数和片段。

1.64.1 起，[projectJobs](src/queueView.js) 按片段最近一次上传时间排除此前的失败任务及其跳过步骤，时间线、队列和批量重试共用。服务端记录 failedAt 和上传时间，旧版无时间的失败视为早于上传。原始队列记录保留。

1.64.0 起，「历史版本 → 上传成片」在浏览器验证视频后，通过 [clipVideo.js](src/services/clipVideo.js) 分块保存至 `data/storyboards/<项目 ID>/assets/`。上传视频用 uploadedClipId 标记来源，保留 generated=false。写入成功后切换目标片段的 sourceId，撤销切换时保留上传版本。

1.63.0 起，视频队列保存 videoTask.executionId 及 LibTV 画布信息。失败后「回查视频」只提交 queryTask 和 projectUuid，通过 libtv_query_video 获取原结果。查询成功沿用本地落盘，失败时保留原执行 ID。

1.62.0 起，[左侧素材库](src/Panels.jsx) 复用宿主 Masonry，图片和视频按原比例展示。ResizeObserver 测量整张卡片，媒体尺寸更新或片段引用换行时重新排布。

1.61.0 起，[后台队列](src/services/queue.js) 在工作流返回后暂存 pendingSave，再下载到 data/storyboards/<boardId>/assets/。重试待保存结果不会再次调用生成工作流。项目记录本地文件路径，运行时通过宿主解析预览地址，LibTV 视频直接使用本地参考文件。

1.60.0 起，「片段信息 → 历史版本」以缩略图列出该片段生成的视频。mergeGenerated 根据项目队列补齐 generatedClipId，点击版本仅切换当前片段的 sourceId。时间线上方「批量生成」直接打开视频任务列表，只提交视频任务。素材库批量生图和音色生成沿用 PresetBatchDialog。「项目信息」中的「复制项目信息」通过 [storage.js](src/storage.js) 读取当前 SQLite 连接的数据库路径，复制项目 ID、分镜概况和存储位置。片段生成视频时，左侧素材库的参考素材不再显示「队列中」，生图任务的提示保留。片段时长变更后恢复自动生成，按模型范围向上取整。重开带「镜头｜段内」格式的旧分镜时，若生成秒数与自动值不符且无 manualDuration 手动标记，则回到自动。全屏提示词中的参考视频只在初始定位时避开底部工具栏，拖动和缩放可到达窗口底边。片段信息的「保存」和生成弹窗的「保存到片段」调用 [retimePrompts](src/shotTimes.js)。按本次编辑的时长或段内区间重排镜头，按累计时差平移后续片段及原片时间。输入期间只同步提示词，跨页修改可一次保存。全屏提示词右上角「跟随播放」默认关闭，片段信息和生成弹窗共用当前工作区设置。自动翻页按主时间线的播放片段更新，不执行 seek。点击提示词时间后保持当前页，直到播放离开跳转目标所在片段。「项目信息 → LibTV 画布 → 解除绑定」通过 [libtv.js](src/libtv.js) 调用 LibTV 插件 1.3.0 的 libtv_project_unuse（插件仓库 65847a5）。绑定按插件工作目录共享，切换账号后可手动清除，下次生成自动创建画布。提示词的场景、画面、运镜、音效、转场、时长六个字段名分别高亮。音效字段内的尖括号描述按段落识别，支持同一行多个音效及穿插 @ 引用。悬停正文 @ 标签时以原节点定位 HoverCard，复用 AssetPreview 展示当前片段引用的媒体，待生成设定展示提示词。视频提示词的单层花括号台词使用暖橙色高亮，点击只定位光标。全屏提示词右上角可切换相邻片段，保持对话框打开并定位到片段起点。生成视频弹窗按片段保留临时草稿，仅提交当前片段，重新生成单个素材时不显示片段切换。点击参考视频可切换播放，空项目沿用参考视频时长。编辑区外空格播放或暂停，左右键移动 1 秒。[镜头时间](src/shotTimes.js) 使用 CSS Highlight 标记提示词，点击段内按片段起点定位，点击原片对齐参考视频。主播放器静音控制原声和配乐，参考视频单独调节音量。提示词全屏编辑时通过原生 popover 置顶同一参考视频浮窗，保留音量和播放进度。参考视频支持拖动四角按原视频比例缩放。时间线工具栏可选择本地[参考视频](src/ReferenceVideo.jsx)，浮窗跟随主时间线。切换项目、替换或关闭时释放本地视频地址。[视频提示词](src/Prompt.jsx) 底部工具栏可打开全屏编辑对话框，沿用同一个 Tiptap 实例，保留选区和撤销记录。点击时间线字幕会切到片段信息并聚焦字幕输入框。素材库和参考素材共用 [AssetCard](src/AssetCard.jsx)，缩略图按钮使用宿主 HoverCard。点击提示词中的 @ 标签可打开对应生成表单或预览实际引用版本，返回时保留视频草稿。「AI批量生成」默认选中当前筛选下未入队的全部未生成占位。片段和生成弹窗共用 Tiptap 编辑器。[提及转换](src/mentions.js) 用设定 ID 和素材 ID 区分待生成与已有引用，仍保存纯文本。播放器下方可切换预览比例，自动跟随项目分辨率，手动选择只调整当前预览画布。历史项目默认仅本人，名称搜索可组合创建人和日期筛选，按页读取。旧项目缺少创建信息时使用修改时间查询。分镜初稿中的 {{ Mixed1 }} 按片段 promptIds 编号，提交时由 model.js 按实际附件转为 {{Mixed 1}}，旧分镜按名称补首次引用。素材库和片段参考区的生成占位共用类型图标和配色。时间线播放、定位及拖动时的视口跟随见 [timelineScroll.js](src/timelineScroll.js)。顶部账号可查个人生成统计，登录与 LibTV 积分口径见 [README](README.md)。项目和片段分辨率、模型下拉框共用 ui.jsx 中的 GroupedSelect。包含这些控件的弹窗使用 SelectDialog，避免原生模态框遮挡菜单。右键和「…」共用素材菜单，可删除单个素材。多选只管理已有素材，计数左侧为全选框，右侧为下载、删除和取消图标。批量生成从「AI 生成」进入。对白直接写入视频提示词。旧项目读取时把发音人转为音色设定引用，保存后不再写入逐句配音数据。筛选菜单顶部可一键清空条件，保留当前标签和排序。素材库的筛选和排序已移到标签右侧的图标菜单，底部「AI 生成」整合生图、生视频、生音频和批量生成。当前没有待执行的生成、重试或导入请求。

## 从哪里接手

- 代码在 `E:\flow-spaces-mini-apps\video_storyboard`，与宿主 `E:\flow_spaces` 分属不同 Git 仓库。操作和数据格式见 [README](README.md)。[应用入口](src/index.jsx) 管理导入、项目标签和选择状态。最后一个标签可关闭，空白页提供新建和导入入口。
- [项目存储](src/storage.js) 按 `boardId` 保存到 `data/db/storyboards.sqlite`。每次导入 JSON 都会创建独立副本，修改磁盘 JSON 不会更新已导入项目。排查时先确认项目 ID，再核对素材 ID、片段画面 `sourceId` 和参考列表 `videoPrompt.assetIds`。
- [后台队列](src/services/queue.js) 保存在 `configs/generation-queue.json`。右上角徽标统计当前项目运行中和排队中的任务。校验和调试优先用隔离数据库与模拟任务，避免重复提交付费请求。

## 时间线预览

- [Timeline.jsx](src/Timeline.jsx) 在没有成片时横向展示静帧和参考素材，跳过音频。有视频后，[filmstrip.js](src/filmstrip.js) 优先调用 `workflow.ffmpeg` 的 `ffmpeg_probe` 和 `ffmpeg_custom`，失败时通过 [浏览器媒体读取](src/media.js) 抽帧。两种方式都从第 0 秒开始，每 0.5 秒取一帧。
- 同一项目内按视频地址复用缓存。每 120 帧拼成一页 JPEG，保存在 `data/storyboards/<boardId>/previews/`。SQLite 的 `filmstrips` 表记录路径、帧数和单帧宽度。缩放和调整时长只重绘缓存，超出视频时长的部分停在末帧。重开项目会补齐损坏或缺失的页。
- 已知限制是同路径覆盖本地视频不会改变缓存键。若仍显示旧画面，核对项目和原片后，只清理对应视频的预览页再重开。预览图不参与导出。

## 素材版本、音色与生成

- [素材库与片段面板](src/Panels.jsx) 支持占位、多选、批量生成、重新生成和查看历史。生成时间、名称、片段顺序均可递增或递减，默认按生成时间递减。「片段顺序」将占位和已生成素材按首次引用混排，未引用和仅配乐项置底。图、音、视频弹窗按入口预填提示词。
- [版本与引用逻辑](src/model.js) 重点看 `mergeGenerated`、`setCurrentVersion`、`repairSharedVersions`。「全部」只显示当前版本，「生成历史」按来源筛选。重新生成或设为当前版本时，人物、场景、道具按同一素材来源跨片段同步，角色音色按发音人同步。普通图片、音频和视频只替换所选片段的对应引用。保留手动移除的引用、独立候选图和配乐。旧项目打开时会修复同源设定的分叉引用。
- [角色试音](src/AudioDialog.jsx) 用于 LibTV 图像与音色双参考，实际台词由视频提示词决定。默认 Seed Audio 1.5，也支持 1.0。试音句和音频提示词分开传入，`audioPurpose=voiceSample` 由 [text_to_voice 工作流](../../flow-spaces-workflows/820bf3b7-9d50-4f6d-966d-8e442960a233/workflow.json) 传给 [LibTV 插件](../../flow-spaces-plugins/libtv/actions.js)。跨仓库基线分别为 `66e5886` 和 `2e05746`。LibTV 样本经 FFmpeg 处理为 2 秒单声道 WAV，裁切无法消除已有背景声。其他语音服务保留原始时长。

## 历史项目与外部依赖

- CV00–CV06 旧交付记录为 7 份主项目和 CV05 的 3 份分段文件。CV05 两个战后结局互斥。CV07–CV09 保持之前的首尾帧版本。本次核对未在旧位置 `E:\cv00_cv09_cutscenes\cv00_cv06_storyboards.zip` 找到压缩包，恢复交付前需核实实际位置。
- 用户选择以绝对路径引用本地 MP4。压缩包不包含视频文件。换机或移动目录后，先检查宿主能否访问原片。没有采用大 JSON 分块保存方案。排查时区分 [视频读取](src/sample.js)、[生成引用](src/model.js) 和 [导出暂存](src/ffmpeg.js)，不要把带鉴权信息的运行时地址写回 JSON。
- LibTV 并发重名问题已在 [工作流模板](../../flow-spaces-workflows/video-generator.json) 和 [本地工作流](../../flow-spaces-workflows/5130958f-a78e-4c36-8f03-1f2f733b87d7/workflow.json) 修复，见工作流仓库 `efdab0f`。若再次出现，先核对实际执行的节点名是否包含执行 ID。

## 已验证和未验证

- 1.67.1 通过 144 项分镜测试。Chromium 隔离验证五角色默认勾选四张、清空回到纯文字、换选、参考顺序与封面重开。未上传实际素材或提交付费任务。

- 1.67.0 通过 143 项分镜测试和示例校验。Chromium 隔离验证两个入口、手动上传、文生图与图生图切换、3:4 参数、生成后重开和大图预览。宿主 sharp 实测 WebP 转码、多图取首张、替换失败后重试仅保存。使用模拟工作流结果，未调用付费生图。

- 1.64.1 通过 137 项分镜测试和示例校验。Chromium 隔离验证上传失败保留原状态，上传成功清除旧失败，其他片段和后续失败正常显示。

- 1.64.0 通过 136 项分镜测试和示例校验。Chromium 隔离验证无效文件拦截、WebM 分块保存、同名上传、预览、撤销及片段隔离。SQLite 重开和导出素材选择由代码测试覆盖。

- 1.62.0 通过 132 项分镜测试。Chromium 隔离加载宿主 Masonry 和素材库，验证 220、332 像素栏宽下的横竖图片与视频、引用换行、多选、预览回调、生成历史切换和素材定位。

- 1.61.0 通过 132 项分镜测试，覆盖本地图片、视频和音频写入、SQLite 重开、图生视频引用、失败重试不重复生成及 LibTV 错误提示。未提交付费生成。

- 本次在 Miniapp 仓库根目录运行 `node --test "tests/video_storyboard*.test.mjs"`，129 项通过。运行 `node video_storyboard/skills/video-to-storyboard/check.mjs video_storyboard/skills/video-to-storyboard/example.json` 校验通过，示例为 3 秒和 5 秒两段。
- 1.60.0 用隔离数据库验证历史归属、重排、重新生成、删除和重开。Chromium 模拟宿主并加载三段 WebM，验证缩略图、选中状态、播放器切换、保存、撤销、切换片段与空列表。
- 1.59.0 用 Chromium 和模拟队列验证时间线批量生成无模式页签或生图表单，已入队片段不可选，清空、全选、仅选未生成和视频任务提交正常。未提交真实生成任务。
- 1.58.0 使用临时 SQLite 文件验证真实路径、草稿状态和复制字段，Chromium 模拟宿主剪贴板验证跨项目切换、成功反馈与失败提示。
- 1.57.3 用 Chromium 和模拟队列验证视频排队、批量生成、暂停时的素材角标，以及生图排队、编辑中和队列计数。未发起真实生成。
- 1.57.2 在隔离项目中验证万相 3.0 旧分镜由 21 秒调整至 10.5 秒后，底部、弹窗和模拟入队参数都显示生成 11 秒。单测覆盖批量生成、拖动边界和手动覆盖。
- 1.57.1 用 Chromium 验证两个全屏编辑入口的横竖屏参考视频拖动、首次拖动位移、缩放和窗口高度变化。浮窗可贴到窗口底部，退出全屏恢复 14 像素边距。
- 1.57.0 用 Chromium 隔离项目验证片段面板、全屏及生成弹窗保存，多镜头加长和缩短、跨页同时修改、非法时长提示及后续片段原片区间平移。
- 1.56.0 用 Chromium 验证全屏跟随开关、跨片段连续播放、原片偏移、无参考视频时跨片段跳转、手动翻页、生成弹窗草稿及空格暂停。
- 1.55.0 在 Chromium 隔离宿主中验证构建后的按钮、取消、旧插件报错和成功提示。真实 CLI 只对临时目录执行解绑。插件测试模拟换号后的新建、绑定及复用，未提交付费任务。
- 1.54.1 用 Chromium 验证普通和全屏编辑、生成弹窗的字段及音效高亮、编辑尖括号时实时更新、@ 音频试听和镜头时间跳转。
- 1.54.0 用 Chromium 验证字段高亮和实时输入、片段和全屏编辑中的 @ 悬浮预览、视频和音频播放及移开停止、待生成设定、生成弹窗点击预览和全屏切换片段。
- 1.53.1 用 Chromium 验证普通和全屏提示词内的台词高亮、点击编辑、实时更新与镜头时间跳转。
- 1.53.0 用 Chromium 验证两个全屏入口的连续切换、首尾禁用、草稿隔离、时间线和参考视频定位、编辑器焦点及切换后的镜头时间跳转。
- 1.52.0 用 Chromium 验证参考视频单击与拖动、空项目播放、空格和方向键、编辑时按键避让，以及片段信息、全屏编辑和生成视频弹窗的镜头时间跳转。
- 1.51.0 用 Chromium 验证主播放器和参考视频独立静音、滑条归零和恢复、两处全屏提示词编辑时浮窗的拖动、缩放及调音。
- 1.50.0 用 Chromium 验证横竖屏视频的四角缩放、固定对角、尺寸边界和播放中静音切换。
- 1.49.0 用 Chromium 和横竖屏 WebM 文件验证参考视频同步、末帧、拖动、缩放、全屏、替换、无效文件提示及关闭释放。
- 1.47.0 用 Chromium 和隔离素材验证左右面板、@ 候选、图生图、生成视频和批量生成的悬浮预览。检查了媒体切换、移开停止、播放受限提示、右键菜单、拖动和多选，没有提交生成任务。
- 1.38.0 已用隔离项目验证旧版音色引用迁移和重开，用 Chromium 检查片段面板的字幕、视频提示词、原声和音色试音。未提交生成任务。
- 1.37.0 用 Chromium 和隔离样例验证了组合筛选、历史来源、排序方向、键盘操作、220 像素窄栏和四个 AI 菜单项。生成回调使用模拟实现，未提交真实任务。
- 1.36.0 已用真实 FFmpeg 插件和 Chromium 验证。3 秒换色视频取到 6 帧，重复引用、缩放和重新挂载均复用缓存。60.8 秒竖屏素材得到 122 帧、两页拼图，移除第二页后仅重建缺页。未发起真实付费生成。
- 历史验证覆盖 10 份 CV 项目的隔离导入与重开、55 个视频路径、110 张首尾帧、播放、跳转、下载和 CV05 结局 B 的 14 秒带音轨 FFmpeg 导出。本次未重跑该批项目，也未改写用户正式项目库。
- 修改源码后在 Miniapp 仓库根目录运行 `node ../flow_spaces/scripts/build-mini-app.mjs video_storyboard`。参见[构建脚本](../../flow_spaces/scripts/build-mini-app.mjs)和[商店索引说明](../README.md)。提交时核对 `dist/index.cjs`、`files.json`、根目录索引和校验值，避免夹带其他应用的变化或运行时数据。

## Suggested skills（建议技能）

- 参考视频转分镜使用本应用的 [video-to-storyboard](skills/video-to-storyboard/SKILL.md) 和[示例 JSON](skills/video-to-storyboard/example.json)。每段 2–30 秒，默认输出到 `data/storyboards/`。通过 `assetPrompts[].type` 区分人物、场景、道具、音色，用 `promptIds` 关联片段。
- 转换新分镜或补齐成片时，使用 [anime-cutscene-pipeline](../../Tactics/.agents/skills/anime-cutscene-pipeline/SKILL.md) 的「分镜交接」章节和[转换脚本](../../Tactics/.agents/skills/anime-cutscene-pipeline/scripts/storyboard.mjs)，对应 Tactics 仓库 `a6d8b8aa`。
- 继续交接时使用 [handoff](../../flow_spaces/packages/templates/skills/handoff/SKILL.md)，更新验证范围和未决事项。本文链接按本机各仓库同级放置的目录结构编写。
