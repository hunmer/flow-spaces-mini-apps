/* ===== app/06-i18n.js · 中英文文案字典与翻译函数 · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  // ---------- i18n ----------
  var lang = "zh";
  var I18N = {
    zh: {
      cats: { "All": "全部", "Favorites": "收藏", "Movement": "移动", "Combat": "战斗", "Interactions": "交互", "Custom": "自制" },
      groups: {
        "Walking": "行走", "Running": "奔跑", "Idle": "待机", "Jumping": "跳跃",
        "Punching": "出拳", "Kicking": "踢腿", "Reactions": "反应", "Custom": "自制",
        "Weapons": "武器攻击", "BattleStates": "战斗状态与技能", "Explore": "探索与生活",
        "Emotes": "剧情与情绪", "Celebration": "庆祝与休闲"
      },
      dirs: { "south": "南", "south-east": "东南", "east": "东", "north-east": "东北", "north": "北", "north-west": "西北", "west": "西", "south-west": "西南" },
      rotationLbl: "旋转角度",
      standBtn: "暂停动作", dirLbl: "方向", cameraHeight: "相机高度", bodyColors: "身体分区着色", jointPanelTitle: "关节角度", lightLbl: "灯光", speedLbl: "播放速度", ratioTitle: "舞台比例",
      joints: { headYaw: "头部摇转", shoulderL: "左肩", elbowL: "左肘", hipL: "左髋", kneeL: "左膝", shoulderR: "右肩", elbowR: "右肘", hipR: "右髋", kneeR: "右膝" },
      note: "角色骨骼绑定在标准假人身体上的预览",
      favEmpty: "暂无收藏：点击动作右侧的星标即可收藏", favAria: "收藏",
      exportBtn: "导出", langBtn: "EN",
      dlgTitle: "导出动画", dlgClose: "取消",
      videoTtl: "导出视频", videoDsc: "WebM 格式 · 当前动作连续播放 2 个循环",
      framesTtl: "导出序列帧", framesDsc: "全部帧逐张导出 PNG 图片",
      sheetTtl: "导出精灵图", sheetDsc: "全部帧平铺为一张透明 PNG 网格，附帧坐标 JSON",
      specialTitle: "特殊导出 · 1:1 方向精灵图",
      fourTtl: "导出四方向精灵图", fourDsc: "当前帧 · 2×2 网格（南/东/北/西）· 每格 512×512 · 附坐标 JSON",
      eightTtl: "导出八方向精灵图", eightDsc: "当前帧 · 3×3 网格（八方向，中心留空）· 每格 512×512 · 附坐标 JSON",
      missingDirections: "当前动作缺少方向数据：", exportError: "方向图导出失败：",
      downloadBtn: "下载", importBtn: "导入到画布",
      resetEditBtn: "重置", editReset: "已恢复原始姿势",
      importFileBtn: "导入动作文件（临时播放）",
      importedSuffix: "（已导入）",
      errImportFmt: "无法识别的动作文件：需要包含 rest+frames（Pixellab 导出）或 t+r+f（预览内建格式）的 JSON",
      errImportJoints: "动作文件的关节数据与模板骨架不匹配：",
      exporting: "正在导出",
      errNoRecorder: "当前浏览器不支持 WebM 视频录制，请改用 Chrome / Edge，或选择导出序列帧"
    },
    en: {
      cats: { "All": "All", "Favorites": "Favorites", "Movement": "Movement", "Combat": "Combat", "Interactions": "Interactions", "Custom": "Custom" },
      groups: {
        "Walking": "Walking", "Running": "Running", "Idle": "Idle", "Jumping": "Jumping",
        "Punching": "Punching", "Kicking": "Kicking", "Reactions": "Reactions", "Custom": "Custom",
        "Weapons": "Weapons", "BattleStates": "Battle States & Skills", "Explore": "Explore & Life",
        "Emotes": "Story Emotes", "Celebration": "Celebration & Leisure"
      },
      dirs: { "south": "South", "south-east": "South-East", "east": "East", "north-east": "North-East", "north": "North", "north-west": "North-West", "west": "West", "south-west": "South-West" },
      rotationLbl: "Rotation",
      standBtn: "Stop motion", dirLbl: "Direction", cameraHeight: "Camera height", bodyColors: "Body part colors", jointPanelTitle: "Joint angles", lightLbl: "Lighting", speedLbl: "Speed", ratioTitle: "Stage ratio",
      joints: { headYaw: "Head yaw", shoulderL: "Left shoulder", elbowL: "Left elbow", hipL: "Left hip", kneeL: "Left knee", shoulderR: "Right shoulder", elbowR: "Right elbow", hipR: "Right hip", kneeR: "Right knee" },
      note: "Your character's skeleton on a stand-in body",
      favEmpty: "No favorites yet — click the star next to a motion to add one", favAria: "Favorite",
      exportBtn: "Export", langBtn: "中文",
      dlgTitle: "Export animation", dlgClose: "Cancel",
      videoTtl: "Export video", videoDsc: "WebM · plays the current motion for 2 loops",
      framesTtl: "Export frames", framesDsc: "All frames as separate PNG images",
      sheetTtl: "Export sprite sheet", sheetDsc: "All frames tiled into one transparent PNG grid + frame JSON",
      specialTitle: "Special export · 1:1 direction sprites",
      fourTtl: "Export 4-direction sheet", fourDsc: "Current frame · 2×2 grid (S/E/N/W) · 512×512 per cell + JSON",
      eightTtl: "Export 8-direction sheet", eightDsc: "Current frame · 3×3 grid (8 dirs, center empty) · 512×512 per cell + JSON",
      missingDirections: "Missing direction data for this motion: ", exportError: "Direction sheet export failed: ",
      downloadBtn: "Download", importBtn: "Import to canvas",
      resetEditBtn: "Reset", editReset: "Pose restored",
      importFileBtn: "Import motion file (temporary)",
      importedSuffix: " (imported)",
      errImportFmt: "Unrecognized motion file: JSON must contain rest+frames (Pixellab export) or t+r+f (preview format)",
      errImportJoints: "Motion file joints do not match the template skeleton:",
      exporting: "Exporting",
      errNoRecorder: "This browser cannot record WebM video. Use Chrome / Edge, or export frames instead."
    }
  };
  function T() { return I18N[lang]; }
  function tCat(c) { return T().cats[c] || c; }
  function tGroup(g) { return T().groups[g] || g; }
  function tDir(d) { return T().dirs[d] || d; }

