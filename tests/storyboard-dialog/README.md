# 候选直切与统一视频生成 · 1.101.1

分镜自动测试 239 项通过，0 失败，0 跳过。Chrome 在《战友聚会》隔离副本中使用应用入口和宿主 Dialog、Select、Tiptap，队列和数据库使用本机服务。上传和模型响应采用本地样例，未发起付费生成，未测试真实出图效果。

[浏览器记录](browser.txt) · [单元测试](tests.txt) · [请求与成片回读](request.json) · [浏览器脚本](../storyboard-browser.mjs)

| 检查 | 结果 |
|---|---|
| A01–A04 固定网格、切换和保存 | [候选 2 单击生效](01-switch.jpg)，选中标记和主图同时更新，无二次弹窗。撤销、重做、锁定和重载通过。镜头 38 从提示词移除后，39 沿用第 4 张。 |
| A05–A07 补图与排版 | [仅两张有图](02-picked.jpg)时原弹窗显示 2 图 / 6 镜。批量只生成缺少的 4 格。[整板回填](14-split-good.jpg)和单镜重做保留原采用图。 |
| A08–A10 返修 | [两区圈选](07-regions.jpg)后[直接采用](08-adopt.jpg)，第二次返修的底图为前一次结果。圈外改变 0 像素，切回候选 1 恢复原图。 |
| A11–A13 统一生成 | 从编辑器或[整板预览](09-board.jpg)打开同一个[AI 生成视频](10-dialog.jpg)弹窗，自动勾选「使用故事板」。普通入口保持默认关闭。取消无任务，切换和关闭可用。点击[生成视频](10-preview.jpg)两次只提交一次。换图后旧任务仅入历史，临时提示没有写入正式剧本。 |
| A14–A18 成片与回填 | [固定视频回调](11-movie.jpg)通过，时长设为 23 秒。模拟[写入失败](16-retry.jpg)后单独重试，下一片段起点为 92.5 秒。切回旧片恢复到 84 秒。[导入导出](15-legacy.jpg)和原单镜生图通过。 |

在 Mini App 仓库根目录运行 `node --test "tests/"video_storyboard*.test.mjs` 和 `node "tests/storyboard-browser.mjs"`。复现环境需要 Node 22、全局 Playwright、Chrome、FFmpeg、ffprobe、sharp 及相邻的 flow_spaces、duanju/projects。可用 STORYBOARD_EVIDENCE 指定截图目录。
