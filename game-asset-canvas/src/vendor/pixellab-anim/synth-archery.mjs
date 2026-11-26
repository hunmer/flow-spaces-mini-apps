// synth-archery.mjs — 程序化生成自制动作：archery-shot（拉弓射箭）
// 数据约定：18 关节 {x,y,z,label}，原点≈髋中心，y 向上，x 向右（观察者），south 视图角色面向 +z。
// 8 方向 = 帧与 rest 绕 y 轴旋转 {SE:45,E:90,NE:135,N:180,NW:225,W:270,SW:315}°。
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const base = JSON.parse(fs.readFileSync(path.join(ROOT, "data/walking.json"), "utf8"));
const rest = base.rest.map(j => ({ ...j }));
const IDX = Object.fromEntries(rest.map((j, i) => [j.label, i]));

// ---------- 向量工具 ----------
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const mul = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const len = a => Math.hypot(a.x, a.y, a.z);
const norm = a => mul(a, 1 / len(a));
const cross = (a, b) => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x
});
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
function rotAxis(v, k, rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  const kxv = cross(k, v), kdv = mul(k, dot(k, v) * (1 - c));
  return {
    x: v.x * c + kxv.x * s + kdv.x,
    y: v.y * c + kxv.y * s + kdv.y,
    z: v.z * c + kxv.z * s + kdv.z
  };
}
const clamp01 = t => Math.max(0, Math.min(1, t));
const lerp = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });
const easeInOut = t => {
  t = clamp01(t);
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
};
const easeOutCubic = t => 1 - Math.pow(1 - clamp01(t), 3);
const easeInCubic = t => {
  t = clamp01(t);
  return t * t * t;
};

const HEAD = ["NOSE", "RIGHT EYE", "LEFT EYE", "RIGHT EAR", "LEFT EAR"];
const TORSO_UPPER = ["NECK", "RIGHT SHOULDER", "LEFT SHOULDER", ...HEAD];
const HIP_C = mul(add(rest[IDX["RIGHT HIP"]], rest[IDX["LEFT HIP"]]), 0.5);
const setJ = (fr, label, p) => { fr[IDX[label]] = { ...p, label }; };

// ---------- 精确二段 IK（按左右侧实测骨长）----------
const L_UP_R = len(sub(rest[IDX["RIGHT ELBOW"]], rest[IDX["RIGHT SHOULDER"]]));
const L_FO_R = len(sub(rest[IDX["RIGHT ARM"]], rest[IDX["RIGHT ELBOW"]]));
const L_UP_L = len(sub(rest[IDX["LEFT ELBOW"]], rest[IDX["LEFT SHOULDER"]]));
const L_FO_L = len(sub(rest[IDX["LEFT ARM"]], rest[IDX["LEFT ELBOW"]]));

function ikElbow(S, W, pole, aUp, aFore) {
  let d = sub(W, S), dl = len(d);
  const maxD = aUp + aFore - 0.006;
  const minD = Math.abs(aUp - aFore) + 0.015;
  if (dl < 1e-6) { d = { x: 0, y: -minD, z: 0 }; dl = minD; W = add(S, d); }
  else if (dl > maxD) { d = mul(d, maxD / dl); W = add(S, d); dl = maxD; }
  else if (dl < minD) { d = mul(d, minD / dl); W = add(S, d); dl = minD; }
  const dir = mul(d, 1 / dl);
  const x = (aUp * aUp - aFore * aFore + dl * dl) / (2 * dl);
  const r = Math.sqrt(Math.max(0, aUp * aUp - x * x));
  const C = add(S, mul(dir, x));
  let pv = sub(pole, mul(dir, dot(pole, dir)));
  const pl = len(pv);
  pv = pl < 1e-6 ? { x: 0, y: -1, z: 0 } : mul(pv, 1 / pl);
  return { E: add(C, mul(pv, r)), W };
}

// ---------- 拉弓射箭（28 帧 @ 8fps = 3.5s/循环）----------
// 阶段划分：
//   [0, 6]   起势侧身、左手举弓前伸、右手搭箭近胸
//   [6, 14]  蓄力拉满弓（右手沿箭线拉至右颊，右肘抬高后引）
//   [14, 18] 满弓瞄准停顿（微张力呼吸）
//   [18, 20] 撒放回弹（右手快速后甩过耳侧，左手持弓微上扬后坐）
//   [20, 23] 余势保持
//   [23, 28) 收势平滑回归 rest（无缝循环）
const F = 28;
const REST_WR = rest[IDX["RIGHT ARM"]];
const REST_WL = rest[IDX["LEFT ARM"]];
const REST_POLE_R = norm({ x: -0.6, y: -0.6, z: -0.5 });
const REST_POLE_L = norm({ x: 0.6, y: -0.6, z: -0.5 });

const frames = [];
for (let f = 0; f < F; f++) {
  const fr = rest.map(j => ({ ...j }));

  // 1) 侧身站姿权重（0→1 在 [0,6]，保持至 22，[22,28) 归零）
  let stance = 0;
  if (f <= 6) stance = easeInOut(f / 6);
  else if (f <= 22) stance = 1;
  else stance = 1 - easeInOut((f - 22) / (F - 22));

  // 2) 拉弦进度 draw（[6,14] 0→1，[14,18] 保持 1，撒放后归零）
  let draw = 0;
  if (f >= 6 && f <= 14) draw = easeInOut((f - 6) / 8);
  else if (f > 14 && f <= 18) draw = 1;

  // 3) 撒放权重 release（[18,20] 快速 0→1，[20,23] 保持余势，[23,28) 归零）
  let release = 0;
  if (f > 18 && f <= 20) release = easeOutCubic((f - 18) / 2);
  else if (f > 20 && f <= 23) release = 1 - 0.15 * ((f - 20) / 3);
  else if (f > 23) release = 0.85 * (1 - easeInOut((f - 23) / (F - 23)));

  // 满弓瞄准期的细微张力抖动
  const aimPulse = (f >= 14 && f <= 18) ? Math.sin((f - 14) * Math.PI * 0.5) * 0.004 : 0;

  // --- 下肢：轻微侧身弓步下沉（踝基本固定，髋降少许+膝微曲）---
  const hipYaw = -0.32 * stance; // ≈ -18°
  const hipDrop = -0.022 * stance - 0.006 * draw;
  const kneeDrop = -0.010 * stance;
  const hips = ["RIGHT HIP", "LEFT HIP"];
  const knees = ["RIGHT KNEE", "LEFT KNEE"];
  const legs = ["RIGHT LEG", "LEFT LEG"];

  for (const l of hips) {
    const p = rotAxis(sub(rest[IDX[l]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw);
    setJ(fr, l, { x: HIP_C.x + p.x, y: HIP_C.y + p.y + hipDrop, z: HIP_C.z + p.z });
  }
  for (const l of knees) {
    const p = rotAxis(sub(rest[IDX[l]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw * 0.7);
    const side = l === "LEFT KNEE" ? 1 : -1;
    setJ(fr, l, {
      x: HIP_C.x + p.x + side * 0.012 * stance,
      y: HIP_C.y + p.y + kneeDrop,
      z: HIP_C.z + p.z + (l === "LEFT KNEE" ? 0.022 : -0.012) * stance
    });
  }
  for (const l of legs) {
    const p = rotAxis(sub(rest[IDX[l]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw * 0.5);
    setJ(fr, l, {
      x: HIP_C.x + p.x + (l === "LEFT LEG" ? 0.015 : -0.015) * stance,
      y: rest[IDX[l]].y, // 脚踝贴地不动
      z: HIP_C.z + p.z + (l === "LEFT LEG" ? 0.028 : -0.022) * stance
    });
  }

  // --- 上身：绕髋中心侧转 -48°（左肩朝向 +z 目标，右肩后退），伴随微弱蓄力后仰 ---
  const torsoYaw = -0.84 * stance - 0.08 * draw + 0.06 * release; // 约 -48° ~ -53°
  const torsoPitch = -0.04 * draw + 0.03 * release; // 蓄力微挺胸，撒放微前倾
  const curHipC = mul(add(fr[IDX["RIGHT HIP"]], fr[IDX["LEFT HIP"]]), 0.5);

  for (const l of TORSO_UPPER) {
    let v = sub(rest[IDX[l]], HIP_C);
    v = rotAxis(v, { x: 1, y: 0, z: 0 }, torsoPitch);
    v = rotAxis(v, { x: 0, y: 1, z: 0 }, torsoYaw);
    setJ(fr, l, add(curHipC, v));
  }

  // --- 头部：反向回转，始终盯住 +z 靶心 ---
  const curNeck = fr[IDX["NECK"]];
  const headCounterYaw = -torsoYaw * 0.94; // 几乎完全回正面向 +z
  const headTilt = 0.04 * draw; // 瞄准时头微偏贴弦
  for (const l of HEAD) {
    let v = sub(fr[IDX[l]], curNeck);
    v = rotAxis(v, { x: 0, y: 1, z: 0 }, headCounterYaw);
    v = rotAxis(v, { x: 0, y: 0, z: 1 }, headTilt);
    setJ(fr, l, add(curNeck, v));
  }

  // --- 左臂（持弓手）：朝 +z 稳稳伸直，撒放时微上扬回弹 ---
  const SL = fr[IDX["LEFT SHOULDER"]];
  const SR = fr[IDX["RIGHT SHOULDER"]];

  const bowHoldPos = {
    x: 0.045,
    y: 0.132 + aimPulse * 0.4,
    z: SL.z + 0.285
  };
  const bowRecoilPos = {
    x: 0.055,
    y: 0.158,
    z: SL.z + 0.275
  };
  let WL;
  if (f <= 6) {
    WL = lerp3(REST_WL, bowHoldPos, easeInOut(f / 6));
  } else if (f <= 18) {
    WL = bowHoldPos;
  } else if (f <= 20) {
    WL = lerp3(bowHoldPos, bowRecoilPos, easeOutCubic((f - 18) / 2));
  } else if (f <= 23) {
    WL = lerp3(bowRecoilPos, bowHoldPos, (f - 20) / 3);
  } else {
    WL = lerp3(bowHoldPos, REST_WL, easeInOut((f - 23) / (F - 23)));
  }
  const poleL = norm(lerp3(REST_POLE_L, { x: 0.82, y: -0.52, z: -0.22 }, stance));
  const ikL = ikElbow(SL, WL, poleL, L_UP_L, L_FO_L);
  setJ(fr, "LEFT ELBOW", ikL.E);
  setJ(fr, "LEFT ARM", ikL.W);

  // --- 右臂（拉弦手）：搭箭 → 沿箭线拉至右颊（高肘）→ 撒放向后甩开 → 归位 ---
  const nockPos = { x: 0.015, y: 0.132, z: SL.z + 0.21 };      // 搭箭位（靠近左手弓弦）
  const fullDrawPos = { x: -0.055, y: 0.168 + aimPulse, z: 0.045 - aimPulse }; // 满弓靠颊位
  const releasePos = { x: -0.175, y: 0.155, z: -0.145 };       // 撒放后甩位
  const settlePos = { x: -0.195, y: 0.110, z: -0.115 };        // 余势回落

  let WR, poleR;
  if (f <= 6) {
    const k = easeInOut(f / 6);
    WR = lerp3(REST_WR, nockPos, k);
    poleR = norm(lerp3(REST_POLE_R, { x: -0.85, y: 0.15, z: -0.15 }, k));
  } else if (f <= 14) {
    const k = easeInOut((f - 6) / 8);
    WR = lerp3(nockPos, fullDrawPos, k);
    // 拉弓时右肘抬高并向后外展（经典射箭高肘姿态）
    poleR = norm(lerp3({ x: -0.85, y: 0.15, z: -0.15 }, { x: -0.78, y: 0.52, z: -0.35 }, k));
  } else if (f <= 18) {
    WR = fullDrawPos;
    poleR = norm({ x: -0.78, y: 0.52, z: -0.35 });
  } else if (f <= 20) {
    const k = easeOutCubic((f - 18) / 2);
    WR = lerp3(fullDrawPos, releasePos, k);
    poleR = norm(lerp3({ x: -0.78, y: 0.52, z: -0.35 }, { x: -0.85, y: 0.42, z: -0.30 }, k));
  } else if (f <= 23) {
    const k = easeInOut((f - 20) / 3);
    WR = lerp3(releasePos, settlePos, k);
    poleR = norm(lerp3({ x: -0.85, y: 0.42, z: -0.30 }, { x: -0.80, y: 0.10, z: -0.35 }, k));
  } else {
    const k = easeInOut((f - 23) / (F - 23));
    WR = lerp3(settlePos, REST_WR, k);
    poleR = norm(lerp3({ x: -0.80, y: 0.10, z: -0.35 }, REST_POLE_R, k));
  }

  const ikR = ikElbow(SR, WR, poleR, L_UP_R, L_FO_R);
  setJ(fr, "RIGHT ELBOW", ikR.E);
  setJ(fr, "RIGHT ARM", ikR.W);

  frames.push(fr);
}

// ---------- 质量校验 ----------
let maxBoneErr = 0, hasNaN = false, maxAbs = 0;
for (let f = 0; f < F; f++) {
  const fr = frames[f];
  for (const j of fr) {
    if (Number.isNaN(j.x) || Number.isNaN(j.y) || Number.isNaN(j.z)) hasNaN = true;
    maxAbs = Math.max(maxAbs, Math.abs(j.x), Math.abs(j.y), Math.abs(j.z));
  }
  const eRU = Math.abs(len(sub(fr[IDX["RIGHT ELBOW"]], fr[IDX["RIGHT SHOULDER"]])) - L_UP_R);
  const eRF = Math.abs(len(sub(fr[IDX["RIGHT ARM"]], fr[IDX["RIGHT ELBOW"]])) - L_FO_R);
  const eLU = Math.abs(len(sub(fr[IDX["LEFT ELBOW"]], fr[IDX["LEFT SHOULDER"]])) - L_UP_L);
  const eLF = Math.abs(len(sub(fr[IDX["LEFT ARM"]], fr[IDX["LEFT ELBOW"]])) - L_FO_L);
  maxBoneErr = Math.max(maxBoneErr, eRU, eRF, eLU, eLF);
}
let loopErr = 0;
for (let i = 0; i < rest.length; i++) {
  loopErr += len(sub(frames[0][i], frames[F - 1][i]));
}
console.log(`check: hasNaN=${hasNaN} maxAbs=${maxAbs.toFixed(4)} maxBoneErr=${maxBoneErr.toFixed(5)} loopErr(f0-fLast)=${loopErr.toFixed(4)}`);
if (hasNaN || maxBoneErr > 0.01) {
  throw new Error("Validation failed!");
}

// ---------- 方向展开 + 落盘 ----------
const ID = "archery-shot";
const LABEL = "Archery Shot";
const DIRS = [
  ["south", 0], ["south-east", 45], ["east", 90], ["north-east", 135],
  ["north", 180], ["north-west", 225], ["west", 270], ["south-west", 315]
];
function rotY(p, deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c + p.z * s, y: p.y, z: -p.x * s + p.z * c, label: p.label };
}
for (const [dir, deg] of DIRS) {
  const out = {
    character_id: base.character_id,
    template: "mannequin",
    animation: ID,
    view: base.view,
    direction: dir,
    camera_tilt: base.camera_tilt,
    rest: deg === 0 ? rest : rest.map(p => rotY(p, deg)),
    frame_count: F,
    frames: frames.map((fr, i) => ({
      frame_index: i,
      joints: deg === 0 ? fr : fr.map(p => rotY(p, deg))
    }))
  };
  const file = dir === "south" ? `${ID}.json` : `${ID}.${dir}.json`;
  fs.writeFileSync(path.join(ROOT, "data", file), JSON.stringify(out));
}
console.log(`written ${ID} ${F} frames ×8 dirs`);

// ---------- meta 注册 ----------
const metaPath = path.join(ROOT, "motions-meta.json");
const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
if (!meta.some(m => m.value === ID)) {
  meta.push({ value: ID, label: LABEL, category: "Custom", group: "Custom" });
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
  console.log(`meta: added ${ID} (Custom)`);
} else {
  console.log(`meta: ${ID} already exists`);
}
