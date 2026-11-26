# Skill：为 Pixellab 复刻播放器制作自定义动作

本目录是一套离线复刻 Pixellab "Template Motion" 的动画播放器（`pixellab-anim-preview.html`，单文件零依赖）。本文说明如何**程序化编写新动作**并合入播放器。

## 1. 数据格式（一切的基础）

播放器只消费逐帧关节坐标——API/源站动作和自制动作在数据层面完全等价。每份 JSON（`data/<动作id>.json` 为 south 视角，`data/<动作id>.<方向>.json` 为其余 7 向）：

```jsonc
{
  "character_id": "...", "template": "mannequin",
  "animation": "my-motion", "view": "low-top-down", "direction": "south",
  "camera_tilt": 20,
  "rest":     [ { "x":0, "y":-0.175, "z":0, "label":"RIGHT HIP" }, ... 共 18 关节 ],
  "frame_count": 24,
  "frames":   [ { "frame_index": 0, "joints": [ 同上 18 关节 ] }, ... ]
}
```

### 坐标系与骨架（south 视角，角色面向 +z）

- 原点 ≈ 髋中心；**y 向上，x 向右（观察者）**。
- 18 关节标签：`NOSE, NECK, RIGHT/LEFT SHOULDER, ELBOW, ARM, HIP, KNEE, LEG, RIGHT/LEFT EYE, EAR`（ARM=腕，LEG=踝，HEAD 组 = NOSE+双眼+双耳）。
- rest 实测常量（mannequin）：上臂长 0.177（肩→肘），前臂长 0.132（肘→腕），臂展 0.309；NECK ≈ (0.002, 0.121, 0.002)，肩 y≈0.116，髋 y=-0.175，头顶 ~0.30。
- **ARM 是腕关节不是手**；渲染器把头部 5 关节均值当头球心，双眼/耳只影响头部朝向细节。

### 8 方向 = 绕 y 轴旋转（已实测零误差）

```
{south:0, south-east:45, east:90, north-east:135, north:180, north-west:225, west:270, south-west:315}
rotY(p, θ°): x' = x·cosθ + z·sinθ；z' = -x·sinθ + z·cosθ；y 不变
```
帧和 rest **都要**旋转。生成器里写一次 south，循环展开 8 份即可。

## 2. 制作流程

```
写生成器（参考 synth-motions.mjs）
  → 产出 data/<id>.json ×8
  → motions-meta.json 注册 {value, label, category:"Custom", group:"Custom"}
  → node build.js
  → 刷新 pixellab-anim-preview.html，在「自制」tab 里看到新动作
```

`build.js` 会把 `data/*.json` + `motions-meta.json` + `mannequin.fbx`（base64）+ vendor 全部内嵌进单文件 HTML。meta 里已存在的动作**不会被生成器自动更新 category**（去重跳过），改分类要手动编辑 `motions-meta.json`。

## 3. 生成器骨架（最小可用模板）

```js
import fs from "fs"; import path from "path";
const ROOT = "F:/test/pixellab-anim";
const base = JSON.parse(fs.readFileSync(ROOT + "/data/walking.json", "utf8"));
const rest = base.rest.map(j => ({ ...j }));
const IDX = Object.fromEntries(rest.map((j, i) => [j.label, i]));

// 向量工具（Rodrigues 旋转是核心）
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}), add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const mul=(a,s)=>({x:a.x*s,y:a.y*s,z:a.z*s}), len=a=>Math.hypot(a.x,a.y,a.z), norm=a=>mul(a,1/len(a));
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
function rotAxis(v,k,rad){ const c=Math.cos(rad),s=Math.sin(rad);
  const kxv=cross(k,v),kdv=mul(k,dot(k,v)*(1-c));
  return {x:v.x*c+kxv.x*s+kdv.x, y:v.y*c+kxv.y*s+kdv.y, z:v.z*c+kxv.z*s+kdv.z}; }
const easeInOut=t=>t<0.5?2*t*t:1-Math.pow(-2*t+2,2)/2;

function mk(N, fn){ // N 帧；fn(frame, f) 原地改关节
  const frames=[];
  for(let f=0;f<N;f++){ const fr=rest.map(j=>({...j})); fn(fr,f); frames.push(fr); }
  return frames;
}
const HEAD=["NOSE","RIGHT EYE","LEFT EYE","RIGHT EAR","LEFT EAR"];
const NECK_P = rest[IDX["NECK"]];

// 示例：点头（头 5 关节绕颈 x 轴）
const nod = mk(24,(fr,f)=>{
  const t=f/24, env=Math.min(1,Math.min(t,1-t)*4);      // 渐入出包络
  const ang=0.3*Math.sin(t*Math.PI*2*2)*env;
  for(const l of HEAD){ const p=fr[IDX[l]];
    fr[IDX[l]]={...add(NECK_P,rotAxis(sub(p,NECK_P),{x:1,y:0,z:0},ang)),label:l}; }
});

// 方向展开 + 落盘（照抄 synth-motions.mjs 尾部 DIRS 循环）
```

**关节旋转的通用套路**：绕枢轴点 P 旋转关节集合 —— `newPos = P + rotAxis(pos - P, axis, angle)`。躯干前倾绕髋中心（+x 轴正向 = 低头向 +z），摇头绕颈 y 轴，侧倾绕 z 轴。

## 4. 关键技术点（实战经验）

1. **循环无缝**：末帧 ≈ 首帧（rest）。周期性动作让包络 `env=min(1, min(t,1-t)*k)` 首尾归零；跳跃类确保落地缓冲在末帧前结束（缓冲窗口别顶到 t=1）。
2. **先弯肘再摆手**：手臂伸直时绕上臂轴摆动，前臂几乎不动（平行分量 ≈95%）。挥臂动作必须先给肘一个弯角（55° 左右见效），摆动才有腕部幅度。
3. **二段 IK 保骨长**：手部动作用「给定肩 S、腕目标 W，反解肘 E」而不是直接摆肘：
   ```
   d=|W-S|（clamp ≤ a+b-0.01）；x=(a²-b²+d²)/(2d)；r=√(a²-x²)
   肘圆心 C=S+dir·x；肘 = C + pole⊥·r（pole 取外侧偏下）
   ```
   **腕越界被 clamp 后必须把 clamp 后的 W 落盘**（返回 {E, W}），否则前臂被视觉拉长（实测踩坑 15cm）。
4. **二级动作克制**：躯干联动、重心移动是「生动感」来源，但幅度要小（躯干 1-2°、重心 2-3cm）。过大会抢主动作（wave-hello 第一版躯干 2.2° 被要求回调到 0.9°）。
5. **真弯腿 vs 假下蹲**：全身 y 同步下移 = 滑落感。下蹲应「髋降多（-5.5cm）、膝降少（-2.8cm）+ x 外撇、踝不动」——腿才真的弯。
6. **原地动作惯例**：源站跑/走都是原地（髋中心基本不动，位移交给游戏引擎），自制动作也保持髋部 x/z 基本静止，只有跳跃类动 y。

## 5. 调试与验证清单

- 帧数据：无 NaN、|值|<3、循环误差（Σ|f0-fN|）≈0 或 <0.2。
- IK 类：逐帧验证 |肩-肘|≈0.177、|肘-腕|≈0.132（误差 <0.01）。
- 视觉：在播放器里切到新动作，拖滑块对比首帧/中帧像素差（中段应有 1-4% 画面变化）；8 方向各切一遍。
- 导出（视频/序列帧/精灵图）与动作无关，无需专测。

## 6. 文件清单

| 文件 | 作用 |
|---|---|
| `pixellab-anim-preview.html` | 最终交付物（全部数据已内嵌） |
| `app/*.js` + `template.html` + `vendor/` | 播放器源码（原 app.js 按功能拆分的拼接片段，build.cjs 按文件名顺序拼回；three.js r128 + FBXLoader + fflate） |
| `build.cjs` | 把 data + meta + fbx + vendor + app/ 片段内嵌成单文件 HTML |
| `data/*.json` | 54 动作 ×8 方向源数据（49 官方 API 抓取 + 5 自制生成） |
| `motions-meta.json` | 动作注册表（value/label/category/group） |
| `synth-wave.mjs` / `synth-motions.mjs` | 自制动作生成器（本文的完整示例） |
| `mannequin.fbx` | 替身模型（build 内嵌用） |
