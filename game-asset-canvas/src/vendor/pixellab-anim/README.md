# Pixellab Template Motion 复刻

## 交付物

- **`pixellab-anim-preview.html`**（约 2.1 MB，单文件）—— 双击即可在浏览器打开，零依赖、无需联网。
  完整复刻 https://www.pixellab.ai/create-character/06ebaee5-.../add-animation 页面
  "Template motion" 区域的动作选择与播放体验。

## 复刻内容

- **49 个 mannequin 动作**（Skeleton v3 引擎全部动作），含 label / category / group 元数据，
  分组与原站一致：Walking 19 / Running 3 / Idle 2 / Jumping 4 / Punching 3 / Kicking 5 / Reactions 2 + 11 个散动作
- **8 个朝向**：South / South-East / East / North-East / North / North-West / West / South-West
  （49 动作 × 8 方向 = 392 份骨架数据，共 2400+ 帧）
- **分类筛选**：All / Movement / Combat / Interactions
- **播放器**：8 fps 循环播放（125 ms/帧，与源站一致）、播放/暂停、帧滑块、帧号 x/y
- **3D 渲染**：算法逐行照搬源站 bundle（chunk 2515 模块 33765）：
  - `mannequin.fbx` 紫色 #b6a9ff stand-in 身体（内嵌 base64）
  - 18 关节 → FBX 骨骼的对齐驱动（增量四元数 `setFromUnitVectors` + 根部 `makeBasis` 旋转）
  - 正交相机自动取景（1.22× 包围盒、20° 俯角）
  - 灯光：hemisphere(#e8e4ff, #1a2233, 1.6) + directional(2.2)
- **配色**：按原站 getComputedStyle 实测值（底 #1a202c、teal 选中态、pink 引擎徽章、Inter 字体）

## 数据来源（API）

```
GET https://api.pixellab.ai/skeleton-animation-preview
    ?character_id=06ebaee5-f5a0-4c99-b931-5900ce503aaf
    &template=mannequin
    &animation=<motion-id>
    &view=low-top-down
    &direction=<south|south-east|east|north-east|north|north-west|west|south-west>
Authorization: Bearer <JWT>
```

响应：`{camera_tilt, rest[18 关节], frame_count, frames[{frame_index, joints[18]}]}`
关节：NOSE / NECK / 双侧 SHOULDER·ELBOW·ARM·HIP·KNEE·LEG / 双眼双耳。

## 目录

| 路径 | 说明 |
|---|---|
| `pixellab-anim-preview.html` | 最终单文件交付物 |
| `data/*.json` | 392 份原始 API 响应（`<motion>.json`=south，`<motion>.<dir>.json`=其他方向） |
| `motions-meta.json` | 49 个动作的 value/label/category/group 元数据（源自 bundle 解析） |
| `mannequin.fbx` | 站点预览身体模型（原样下载） |
| `app/*.js` + `template.html` + `build.cjs` + `vendor/` | 复刻页源码与构建脚本（`app/` 为原 app.js 按功能拆分的 15 个片段，build.cjs 按文件名顺序拼回单一 IIFE；three r128 + FBXLoader 内嵌） |
| `ego-scripts/` | 抓取/验证脚本（ego-browser） |
| `js/` | 逆向用的站点 bundle |

## 自制动作（程序化生成，synth-*.mjs）

| 动作 id | 帧数 | 生成器 | 说明 |
|---|---|---|---|
| wave-hello | 24 | synth-wave.mjs | 挥手问候：抬臂+弯肘+绕上臂轴摆手，躯干反相 0.9° |
| head-shake | 16 | synth-motions.mjs | 摇头：头部绕颈 y 轴 ±22°，2.5 周期渐入出 |
| bow | 28 | synth-motions.mjs | 鞠躬：躯干绕髋前倾 40°+微低头，深鞠→浅鞠两次 |
| cheer-jump | 32 | synth-motions.mjs | 欢呼跳：两周期（下蹲蓄力→V 举臂抛物线跳→落地缓冲），真弯腿（髋降多膝降少踝不动） |
| taichi-cloud-hands | 40 | synth-motions.mjs | 太极云手：双腕体前反相画斜圆 + 二段 IK 保骨长 + 重心左右移 + 躯干微倾 |

生成方式：node synth-motions.mjs && node build.cjs（会重写 data/*.json 与 motions-meta.json 的 Custom 项）。
