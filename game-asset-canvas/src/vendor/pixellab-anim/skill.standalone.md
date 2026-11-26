# Skill：AI 直接输出 Pixellab 动作文件（自包含，无需 pixellab-anim 目录）

## 0. 交付契约（铁律，优先于本文件的一切其他内容）

**你的交付物是 8 份 JSON 动作文件**（清单见 §1），不是别的任何东西。

- **严禁**把 JS/Python 生成器脚本、计算代码当作交付物输出；**严禁**让用户「自己运行这段代码生成动作」。
- 你所在环境**能执行代码**（有 bash/node/python 工具）：把 §4 的内部计算器写到**临时目录**运行，拿到 JSON 文件后即交付 JSON；计算器脚本不进交付目录，用完删除。
- 你**不能执行代码**（纯对话）：按 §5 手写路径，直接在回复中写出 JSON 数值。
- `motions-meta.json` 注册项（§6）只在用户要求接回播放器预览时才附带，也是 JSON 片段而非代码。

## 1. 交付物清单

一个动作 = 8 份 JSON（同一动作 8 个朝向）：

| 交付文件 | 朝向 | y 轴旋转角 |
|---|---|---|
| `<id>.json` | south（主文件） | 0° |
| `<id>.south-east.json` | south-east | 45° |
| `<id>.east.json` | east | 90° |
| `<id>.north-east.json` | north-east | 135° |
| `<id>.north.json` | north | 180° |
| `<id>.north-west.json` | north-west | 225° |
| `<id>.west.json` | west | 270° |
| `<id>.south-west.json` | south-west | 315° |

每份文件结构（顶层 9 字段）：

```jsonc
{
  "character_id": "06ebaee5-f5a0-4c99-b931-5900ce503aaf",  // 固定照抄
  "template": "mannequin",                                 // 固定照抄
  "animation": "<动作id，与文件名一致>",
  "view": "low-top-down",                                  // 固定照抄
  "direction": "<本文件朝向，如 south-east>",
  "camera_tilt": 20,                                       // 固定照抄
  "rest":   [ { "x":0, "y":0, "z":0, "label":"NOSE" }, /* 18 项，数值见 §2 */ ],
  "frame_count": 16,
  "frames": [ { "frame_index": 0, "joints": [ /* 同 rest 结构的 18 项 */ ] } /* 共 frame_count 帧 */ ]
}
```

硬校验（违反即无法被播放器消费）：18 个关节 label 必须齐全（缺失直接报错）；`frame_count == frames.length`；`frame_index` 从 0 连续；无 NaN；所有 |x|、|y|、|z| < 3；数值精度只需小数点后 4 位。

## 2. mannequin rest 常量（唯一数值基准，south 视角，直接照抄）

坐标系：原点≈髋中心，**y 向上，x 向右（观察者），角色面向 +z**。ARM=腕、LEG=踝。头部 5 关节（NOSE+双眼+双耳）必须总是一起动。骨长硬指标：上臂（肩→肘）≈0.177、前臂（肘→腕）≈0.132，任何帧误差 <0.01。

```
label,            x,        y,        z
NOSE            0.004822  0.235567  0.108103
NECK            0.001913  0.120796  0.002041
RIGHT SHOULDER -0.195457  0.116444 -0.004477
RIGHT ELBOW    -0.248560 -0.051255 -0.019633
RIGHT ARM      -0.271112 -0.177352  0.010273
LEFT SHOULDER   0.199127  0.117003 -0.007554
LEFT ELBOW      0.250889 -0.052755 -0.020888
LEFT ARM        0.273056 -0.176084  0.006620
RIGHT HIP      -0.103781 -0.175351  0.009095
RIGHT KNEE     -0.119357 -0.304509  0.019407
RIGHT LEG      -0.126544 -0.408032 -0.000435
LEFT HIP        0.106728 -0.174736  0.007826
LEFT KNEE       0.121740 -0.303553  0.017612
LEFT LEG        0.128544 -0.407416 -0.004876
RIGHT EYE      -0.052058  0.287936  0.112812
LEFT EYE        0.062180  0.287775  0.111870
RIGHT EAR      -0.096379  0.295435  0.030300
LEFT EAR        0.104369  0.295121  0.032310
```

`rest` 和每帧 `joints` 的数组顺序都用上表顺序。

## 3. 动作设计规则（south 版先做，其余 7 份是纯旋转）

1. **通用式**：绕枢轴 P 旋转一组关节 → `新位置 = P + R(位置 - P)`。点头/抬头绕 NECK 的 x 轴；摇头绕 NECK 的 y 轴；躯干前倾绕髋中心（双髋均值）的 x 轴；侧倾绕 z 轴。枢轴点本身和未受影响的关节不动。
2. **循环无缝**：末帧回到首帧（rest）。给周期项乘包络 `env = min(1, min(t, 1-t)*4)`，t = 帧号/(帧数-1)。
3. **挥臂先弯肘**：手臂伸直时摆动前臂几乎不动；先给肘 ~55° 弯角腕部才有幅度。腕目标超臂长（0.309）必须回拉并把回拉后的腕位写入数据。
4. **二级动作克制**：躯干联动/重心平移幅度要小（躯干 1–2°、重心 2–3cm）；重心平移时腿脚一起平移。
5. **下蹲真弯腿**：髋降多（-5.5cm）、膝降少（-2.8cm）加左右外撇 ~1.4cm、踝不动；全身 y 同步下移 = 假下蹲。
6. **原地惯例**：髋部 x/z 基本不动（位移交给游戏引擎），只有跳跃类动 y。

## 4. 内部计算器（仅当你能执行代码；输出 JSON 后删除，绝不交付）

写到临时目录（如 `%TEMP%/calc.mjs`）运行 `node calc.mjs <输出目录>`。**它是你的私人计算器，不是交付物**：

```js
// calc.mjs — 内部计算器：生成 8 份动作 JSON。用完即删，勿交付。
import fs from "fs"; import path from "path";
const REST=[["NOSE",0.004822,0.235567,0.108103],["NECK",0.001913,0.120796,0.002041],
["RIGHT SHOULDER",-0.195457,0.116444,-0.004477],["RIGHT ELBOW",-0.24856,-0.051255,-0.019633],
["RIGHT ARM",-0.271112,-0.177352,0.010273],["LEFT SHOULDER",0.199127,0.117003,-0.007554],
["LEFT ELBOW",0.250889,-0.052755,-0.020888],["LEFT ARM",0.273056,-0.176084,0.00662],
["RIGHT HIP",-0.103781,-0.175351,0.009095],["RIGHT KNEE",-0.119357,-0.304509,0.019407],
["RIGHT LEG",-0.126544,-0.408032,-0.000435],["LEFT HIP",0.106728,-0.174736,0.007826],
["LEFT KNEE",0.12174,-0.303553,0.017612],["LEFT LEG",0.128544,-0.407416,-0.004876],
["RIGHT EYE",-0.052058,0.287936,0.112812],["LEFT EYE",0.06218,0.287775,0.11187],
["RIGHT EAR",-0.096379,0.295435,0.0303],["LEFT EAR",0.104369,0.295121,0.03231]]
.map(([label,x,y,z])=>({label,x,y,z}));
const IDX=Object.fromEntries(REST.map((j,i)=>[j.label,i]));
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const mul=(a,s)=>({x:a.x*s,y:a.y*s,z:a.z*s}),len=a=>Math.hypot(a.x,a.y,a.z),norm=a=>mul(a,1/len(a));
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
function rotAxis(v,k,rad){const c=Math.cos(rad),s=Math.sin(rad),kxv=cross(k,v),kdv=mul(k,dot(k,v)*(1-c));
  return{x:v.x*c+kxv.x*s+kdv.x,y:v.y*c+kxv.y*s+kdv.y,z:v.z*c+kxv.z*s+kdv.z};}
const HEAD=["NOSE","RIGHT EYE","LEFT EYE","RIGHT EAR","LEFT EAR"];
const NECK_P=REST[IDX["NECK"]];
function mk(N,fn){const frames=[];for(let f=0;f<N;f++){const fr=REST.map(j=>({...j}));fn(fr,f);frames.push(fr);}return frames;}
const setJ=(fr,label,p)=>{fr[IDX[label]]={...p,label};};

// ====== 动作逻辑（示例：16 帧摇头，替换成你的动作）======
const ID="head-shake";
const frames=mk(16,(fr,f)=>{
  const t=f/15,env=Math.min(1,Math.min(t,1-t)*4),ang=0.384*Math.sin(t*Math.PI*2*2.5)*env;
  for(const l of HEAD){const p=fr[IDX[l]];setJ(fr,l,add(NECK_P,rotAxis(sub(p,NECK_P),{x:0,y:1,z:0},ang)));}
});
// ====== 动作逻辑结束 ======

const DIRS=[["south",0],["south-east",45],["east",90],["north-east",135],
            ["north",180],["north-west",225],["west",270],["south-west",315]];
const rotY=(p,deg)=>{const a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  return{x:p.x*c+p.z*s,y:p.y,z:-p.x*s+p.z*c,label:p.label};};
const OUT=process.argv[2]||"./out";fs.mkdirSync(OUT,{recursive:true});
for(const[dir,deg]of DIRS){
  const o={character_id:"06ebaee5-f5a0-4c99-b931-5900ce503aaf",template:"mannequin",
    animation:ID,view:"low-top-down",direction:dir,camera_tilt:20,
    rest:deg===0?REST:REST.map(p=>rotY(p,deg)),frame_count:frames.length,
    frames:frames.map((fr,i)=>({frame_index:i,joints:deg===0?fr:fr.map(p=>rotY(p,deg))}))};
  fs.writeFileSync(path.join(OUT,dir==="south"?`${ID}.json`:`${ID}.${dir}.json`),JSON.stringify(o));
}
console.log("OK",ID,frames.length,"frames x8 ->",OUT);
// 顺手自检（有任何 error 输出即不合格，禁止交付）：
const d=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const q=fr=>Object.fromEntries(fr.map(p=>[p.label,p])); // 关节数组 → 按label索引
const s0=q(frames[0]),sN=q(frames[frames.length-1]);
for(const side of["RIGHT","LEFT"])for(const fr of frames){const w=q(fr);
  if(Math.abs(d(w[side+" SHOULDER"],w[side+" ELBOW"])-0.177)>0.01)console.error("上臂骨长漂移");
  if(Math.abs(d(w[side+" ELBOW"],w[side+" ARM"])-0.132)>0.01)console.error("前臂骨长漂移");}
const loop=REST.reduce((s,j)=>s+d(s0[j.label],sN[j.label]),0);
if(loop>0.2)console.error("循环误差",loop.toFixed(3));
console.log("self-check done");
```

运行后**检查输出无任何 error 行**，把 `<输出目录>` 里的 8 份 JSON 交给用户，删除 calc.mjs 与输出目录之外的任何中间产物。

## 5. 无代码执行时的手写路径（纯对话输出 JSON）

1. **帧数压到 8–12**，动作只动少数关节（如点头/摇头/耸肩）。
2. 先写 south 版：每帧 18 关节 = rest 常量 + 该帧被改动关节的新值，其余关节照抄 rest。角度小、改动少，数值可用三角函数近似计算（sin/cos 取 4 位小数）。
3. 其余 7 份 = south 版逐值旋转（rest 同样要转）。速查（label、y 不变）：

| 朝向 | x' | z' |
|---|---|---|
| 90° | z | -x |
| 180° | -x | -z |
| 270° | -z | x |
| 45° | 0.7071(x+z) | 0.7071(z-x) |
| 135° | 0.7071(z-x) | -0.7071(x+z) |
| 225° | -0.7071(x+z) | 0.7071(x-z) |
| 315° | 0.7071(x-z) | 0.7071(x+z) |

4. 量太大时，可只完整交付 south 主文件 + 其余 7 份按上表逐帧展开——**但展开后必须是 JSON 文件/JSON 文本，不是一段转换代码**。

## 6. 接回播放器（仅用户要求预览时）

8 份 JSON 拷入 `vendor/pixellab-anim/data/`；在 `motions-meta.json` 追加 `{"value":"<id>","label":"<显示名>","category":"Custom","group":"Custom"}`；`node build.cjs` 后刷新 `pixellab-anim-preview.html` 验证（8 方向各切一遍、循环无跳变）。

## 7. 交付前自查

- [ ] 交付目录里**只有 8 份 .json**，没有任何 .mjs/.js/.py/可执行代码。
- [ ] 8 份文件名严格符合 §1 表；顶层 9 字段、4 个固定值照抄。
- [ ] 18 label 齐全、frame_index 连续、无 NaN。
- [ ] 骨长：上臂 0.177 / 前臂 0.132（±0.01）；循环动作首尾帧差 <0.2。
- [ ] 7 份旋转版逐帧 = south 版按角度旋转（抽查中间帧即可）。
