---
name: storyboard-import
description: 将 Codex 生成的本机分镜图、角色图、视频或音色直接导入 Flow Spaces 视频分镜，按段内时间批量绑定候选图。适用于已打开的 video_storyboard 项目。
---

# 导入剧本和生成素材

在本目录用 Node 22+ 执行 [import.mjs](import.mjs)。脚本连接本机 Flow Spaces，令牌由运行环境通过 FLOW_SPACES_TOKEN 注入，勿写入清单或输出。也可用官方 MCP 的 execute_miniapp_tool，miniapp_id 为 video_storyboard。

新建独立项目时执行 `node import.mjs create story.json`，剧本需包含标题 title 和非空 clips 数组。可以停留在「历史项目」列表，脚本通过 API 创建并按新项目 ID 回读。若正在确认删除、编辑或提交，请保留现场并报告阻塞原因，不要操控应用关闭弹窗或重复创建。

1. 打开目标项目。运行 `node import.mjs list` 或 `node import.mjs list 项目ID`，核对标题、boardId、shotSlots 和已有候选。MCP 用 get_storyboard 获取 editor，切换项目后重新读取。
2. 按用户指定的镜头匹配 clipId 和段内起点 time。图片生成落盘后，写临时 UTF-8 JSON 清单，执行 `node import.mjs shots 清单.json`。同镜头的候选放到同一个 paths 数组，第一张优先。MCP 用 import_shot_images，传 editor 和 shots。
3. 整板、角色、场景、道具、音频和成片仅入素材库时，执行 `node import.mjs assets 清单.json`，MCP 用 import_assets，传 editor 和 paths。已有图片需要填充人物、场景或道具设定占位时，先用 get_storyboard 核对图片和设定，再调用 assign_image，传 editor、assetId 和 promptId。无需重新生成，按返回的 clipIds 核对关联片段。整板可在片段信息的「导入故事板」窗口切分。已有素材用 set_shot_image 绑定，保留想继续使用的旧 outputIds。
4. 脚本会回读核对。超时或异常先 list，避免重复写入。不要直接修改数据库或提交付费任务。

分镜图清单示例

```json
{"boardId":"项目ID","shots":[{"clipId":"clip_3","time":0,"paths":["E:/shots/SH13-1.png","E:/shots/SH13-2.png"]},{"clipId":"clip_3","time":2.5,"paths":["E:/shots/SH15.png"]}]}
```

素材清单示例

```json
{"boardId":"项目ID","paths":["E:/shots/board.png","E:/shots/clip-03.mp4"]}
```
