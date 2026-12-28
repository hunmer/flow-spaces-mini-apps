# 视频分镜 Miniapp 交接

当前版本为 [1.15.3](manifest.json)，应用代码基线为 `b7f84e1`。本轮已完成 CV00–CV06 本地成片接入，没有待执行的生成或导入请求。下一轮先确认用户要继续修改应用、转换分镜，还是排查某个项目。

## 从哪里接手

- 操作和数据格式见 [README](README.md)。从 [入口](src/index.jsx) 追踪项目切换和导入，从 [项目存储](src/storage.js) 区分历史项目和新导入副本。
- [交付目录](../../cv00_cv09_cutscenes/) 中的 [CV00–CV06 压缩包](../../cv00_cv09_cutscenes/cv00_cv06_storyboards.zip) 包含 7 份主项目和 CV05 的 3 份分段文件。CV05 两个战后结局互斥。CV07–CV09 保持之前的首尾帧版本。
- 用户选择以绝对路径引用本地 MP4。压缩包不包含视频文件。换机或移动目录后，先检查宿主能否访问原片。没有采用大 JSON 分块保存方案。排查时区分 [视频读取](src/sample.js)、[生成引用](src/model.js) 和 [导出暂存](src/ffmpeg.js)，不要把带鉴权信息的运行时地址写回 JSON。
- LibTV 并发重名问题已在 [工作流模板](../../flow-spaces-workflows/video-generator.json) 和 [本地工作流](../../flow-spaces-workflows/5130958f-a78e-4c36-8f03-1f2f733b87d7/workflow.json) 修复，见工作流仓库 `efdab0f`。若再次出现，先核对实际执行的节点名是否包含执行 ID。

## 已验证和未验证

- 在 Miniapp 仓库根目录运行 `node --test "tests/video_storyboard.test.mjs"`，39 项通过。改动源码后的构建入口见 [宿主构建脚本](../../flow_spaces/scripts/build-mini-app.mjs) 和 [商店索引说明](../README.md)。
- 10 份 JSON 已在隔离数据库中实际导入并重开。逐段核对了 55 个视频路径和 110 张首尾帧，原提示词、字幕和时间轴未变。浏览器测试使用宿主本地文件接口，验证了播放、跳转、原文件下载及 CV05 结局 B 的 14 秒带音轨 FFmpeg 导出。
- 未向用户正式项目库写入副本。先查看已有历史项目，旧项目不会随磁盘 JSON 更新。LibTV 仅做模拟并发验证，未发起付费重试。

## Suggested skills（建议技能）

- 转换新分镜或补齐成片时，使用 [anime-cutscene-pipeline](../../Tactics/.agents/skills/anime-cutscene-pipeline/SKILL.md) 的「分镜交接」章节和[转换脚本](../../Tactics/.agents/skills/anime-cutscene-pipeline/scripts/storyboard.mjs)，对应 Tactics 仓库 `a6d8b8aa`。
- 继续交接时使用 [handoff](../../flow_spaces/packages/templates/skills/handoff/SKILL.md)，更新验证范围和未决事项。本文链接按本机各仓库同级放置的目录结构编写。
