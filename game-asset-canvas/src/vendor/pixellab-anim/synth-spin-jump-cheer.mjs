// synth-spin-jump-cheer.mjs — 程序化生成自制动作：spin-jump-cheer（转一圈并跳跃庆祝）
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
const easeOutQuad = t => {
  t = clamp01(t);
  return 1 - (1 - t) * (1 - t);
};

const HEAD = ["NOSE", "RIGHT EYE", "LEFT EYE", "RIGHT EAR", "LEFT EAR"];
const TORSO_UPPER = ["NECK", "RIGHT SHOULDER", "LEFT SHOULDER", ...HEAD];
const HIP_C = mul(add(rest[IDX["RIGHT HIP"]], rest[IDX["LEFT HIP"]]), 0.5);
const setJ = (fr, label, p) => { fr[IDX[label]] = { ...p, label }; };

// ---------- 精确二段 IK（手臂 + 腿部，保证骨长恒定、无缩放抖动）----------
const L_UP_R = len(sub(rest[IDX["RIGHT ELBOW"]], rest[IDX["RIGHT SHOULDER"]]));
const L_FO_R = len(sub(rest[IDX["RIGHT ARM"]], rest[IDX["RIGHT ELBOW"]]));
const L_UP_L = len(sub(rest[IDX["LEFT ELBOW"]], rest[IDX["LEFT SHOULDER"]]));
const L_FO_L = len(sub(rest[IDX["LEFT ARM"]], rest[IDX["LEFT ELBOW"]]));

const L_THIGH_R = len(sub(rest[IDX["RIGHT KNEE"]], rest[IDX["RIGHT HIP"]]));
const L_SHIN_R = len(sub(rest[IDX["RIGHT LEG"]], rest[IDX["RIGHT KNEE"]]));
const L_THIGH_L = len(sub(rest[IDX["LEFT KNEE"]], rest[IDX["LEFT HIP"]]));
const L_SHIN_L = len(sub(rest[IDX["LEFT LEG"]], rest[IDX["LEFT KNEE"]]));

function ik2(A, B, pole, l1, l2) {
  let d = sub(B, A), dl = len(d);
  const maxD = l1 + l2 - 0.002;
  const minD = Math.abs(l1 - l2) + 0.015;
  if (dl < 1e-6) { d = { x: 0, y: -minD, z: 0 }; dl = minD; B = add(A, d); }
  else if (dl > maxD) { d = mul(d, maxD / dl); B = add(A, d); dl = maxD; }
  else if (dl < minD) { d = mul(d, minD / dl); B = add(A, d); dl = minD; }
  const dir = mul(d, 1 / dl);
  const x = (l1 * l1 - l2 * l2 + dl * dl) / (2 * dl);
  const r = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const C = add(A, mul(dir, x));
  let pv = sub(pole, mul(dir, dot(pole, dir)));
  const pl = len(pv);
  pv = pl < 1e-6 ? { x: 0, y: 0, z: 1 } : mul(pv, 1 / pl);
  return { mid: add(C, mul(pv, r)), end: B };
}

// ---------- 转一圈并跳跃庆祝（28 帧 @ 8fps = 3.5s/循环）----------
// 阶段划分：
//   [0, 2]   轻微反向扭身预备
//   [2, 12]  原地旋转完整 360°（伴随轻盈小跳律动与双臂舒展张开）
//   [12, 16] 转正衔接真弯腿下蹲蓄力（双臂后下摆蓄势）
//   [16, 23] 高高跃起 + 双臂大 V 字欢呼（最高点微振 + 头微仰 + 空中微收腿）
//   [23, 26] 落地缓冲
//   [26, 28) 平滑回到 rest（无缝循环）
const F = 28;
const REST_WR = rest[IDX["RIGHT ARM"]];
const REST_WL = rest[IDX["LEFT ARM"]];
const REST_FOOT_R = rest[IDX["RIGHT LEG"]];
const REST_FOOT_L = rest[IDX["LEFT LEG"]];

const frames = [];
for (let f = 0; f < F; f++) {
  const fr = rest.map(j => ({ ...j }));

  // 1) 旋转角（绕 y 轴）：先反扭 -18°，再顺畅转满 360° 回到正前方
  let spinYaw = 0;
  if (f <= 2) {
    spinYaw = lerp(0, -0.32, easeInOut(f / 2));
  } else if (f <= 12) {
    spinYaw = lerp(-0.32, Math.PI * 2, easeInOut((f - 2) / 10));
  } else {
    spinYaw = 0; // 已转回正面（2π ≡ 0）
  }

  // 2) 垂直位移：转圈时轻盈小弹跳 + 庆祝时大跳抛物线
  let yJump = 0;
  if (f >= 3 && f <= 11) {
    yJump = 0.048 * Math.sin(Math.PI * (f - 3) / 8);
  } else if (f >= 16 && f <= 23) {
    yJump = 0.145 * Math.sin(Math.PI * (f - 16) / 7);
  }

  // 3) 下蹲系数（真弯腿：转前微蹲、大跳前深蹲蓄力、落地缓冲）
  let crouch = 0;
  if (f <= 2) {
    crouch = 0.35 * easeInOut(f / 2);
  } else if (f <= 4) {
    crouch = 0.35 * (1 - (f - 2) / 2);
  } else if (f >= 12 && f <= 15) {
    crouch = easeInOut((f - 12) / 3);
  } else if (f === 16) {
    crouch = 0.35;
  } else if (f >= 23 && f <= 25) {
    crouch = 0.72 * Math.sin(Math.PI * (f - 23) / 2);
  } else if (f > 25) {
    crouch = 0;
  }

  // 空中微收腿系数（仅大跳腾空阶段）
  const airTuck = (f >= 17 && f <= 22) ? Math.sin(Math.PI * (f - 16) / 7) : 0;

  // 髋部高度偏移
  const hipDy = -0.052 * crouch + yJump;
  const hipR = { x: rest[IDX["RIGHT HIP"]].x, y: rest[IDX["RIGHT HIP"]].y + hipDy, z: rest[IDX["RIGHT HIP"]].z };
  const hipL = { x: rest[IDX["LEFT HIP"]].x, y: rest[IDX["LEFT HIP"]].y + hipDy, z: rest[IDX["LEFT HIP"]].z };
  setJ(fr, "RIGHT HIP", hipR);
  setJ(fr, "LEFT HIP", hipL);

  // 腿部二段 IK（下蹲时踝贴地、膝前外屈；腾空时脚后收微屈，腿总长严格恒定）
  const footR = {
    x: REST_FOOT_R.x - 0.018 * airTuck,
    y: REST_FOOT_R.y + yJump + 0.045 * airTuck,
    z: REST_FOOT_R.z - 0.055 * airTuck
  };
  const footL = {
    x: REST_FOOT_L.x + 0.018 * airTuck,
    y: REST_FOOT_L.y + yJump + 0.045 * airTuck,
    z: REST_FOOT_L.z - 0.055 * airTuck
  };
  const legIKR = ik2(hipR, footR, norm({ x: -0.25, y: 0.1, z: 1 }), L_THIGH_R, L_SHIN_R);
  const legIKL = ik2(hipL, footL, norm({ x: 0.25, y: 0.1, z: 1 }), L_THIGH_L, L_SHIN_L);
  setJ(fr, "RIGHT KNEE", legIKR.mid); setJ(fr, "RIGHT LEG", legIKR.end);
  setJ(fr, "LEFT KNEE", legIKL.mid); setJ(fr, "LEFT LEG", legIKL.end);

  // 躯干与头部：随髋升降；蓄力微前倾，转圈与大跳微仰胸抬头
  const curHipC = mul(add(hipR, hipL), 0.5);
  let torsoPitch = 0.14 * crouch - 0.06 * airTuck;
  let headPitch = -0.18 * airTuck - 0.06 * (f >= 3 && f <= 11 ? 1 : 0);

  for (const l of TORSO_UPPER) {
    let v = sub(rest[IDX[l]], HIP_C);
    v = rotAxis(v, { x: 1, y: 0, z: 0 }, torsoPitch);
    setJ(fr, l, add(curHipC, v));
  }
  const curNeck = fr[IDX["NECK"]];
  for (const l of HEAD) {
    let v = sub(fr[IDX[l]], curNeck);
    v = rotAxis(v, { x: 1, y: 0, z: 0 }, headPitch);
    setJ(fr, l, add(curNeck, v));
  }

  // 双臂目标姿态（相对于当前肩部局部坐标，避免跳跃时滞后）
  const SR = fr[IDX["RIGHT SHOULDER"]];
  const SL = fr[IDX["LEFT SHOULDER"]];

  // 各关键姿态的腕部相对肩偏移（对称设计：右 x<0，左 x>0）
  const offRestR = sub(REST_WR, rest[IDX["RIGHT SHOULDER"]]);
  const offRestL = sub(REST_WL, rest[IDX["LEFT SHOULDER"]]);
  const offSpinR = { x: -0.255, y: 0.065, z: 0.085 };   // 转圈舒展微抬
  const offSpinL = { x: 0.255, y: 0.065, z: 0.085 };
  const offCrouchR = { x: -0.125, y: -0.215, z: -0.115 }; // 下蹲后摆蓄势
  const offCrouchL = { x: 0.125, y: -0.215, z: -0.115 };
  // 大 V 字高举欢呼 + 最高点轻微欢呼抖动
  const cheerWiggle = (f >= 18 && f <= 21) ? Math.sin((f - 18) * Math.PI) * 0.022 : 0;
  const offCheerR = { x: -0.165 - cheerWiggle, y: 0.235, z: 0.075 };
  const offCheerL = { x: 0.165 + cheerWiggle, y: 0.235, z: 0.075 };

  let offR, offL, poleR, poleL;
  const pRestR = norm({ x: -0.6, y: -0.6, z: -0.5 });
  const pRestL = norm({ x: 0.6, y: -0.6, z: -0.5 });
  const pOutR = norm({ x: -0.6, y: -0.5, z: -0.6 });
  const pOutL = norm({ x: 0.6, y: -0.5, z: -0.6 });
  const pCheerR = norm({ x: -0.85, y: 0.2, z: -0.45 });
  const pCheerL = norm({ x: 0.85, y: 0.2, z: -0.45 });

  if (f <= 3) {
    const k = easeInOut(f / 3);
    offR = lerp3(offRestR, offSpinR, k);
    offL = lerp3(offRestL, offSpinL, k);
    poleR = norm(lerp3(pRestR, pOutR, k));
    poleL = norm(lerp3(pRestL, pOutL, k));
  } else if (f <= 11) {
    offR = offSpinR;
    offL = offSpinL;
    poleR = pOutR;
    poleL = pOutL;
  } else if (f <= 15) {
    const k = easeInOut((f - 11) / 4);
    offR = lerp3(offSpinR, offCrouchR, k);
    offL = lerp3(offSpinL, offCrouchL, k);
    poleR = norm(lerp3(pOutR, pRestR, k));
    poleL = norm(lerp3(pOutL, pRestL, k));
  } else if (f <= 18) {
    const k = easeOutQuad((f - 15) / 3);
    offR = lerp3(offCrouchR, offCheerR, k);
    offL = lerp3(offCrouchL, offCheerL, k);
    poleR = norm(lerp3(pRestR, pCheerR, k));
    poleL = norm(lerp3(pRestL, pCheerL, k));
  } else if (f <= 22) {
    offR = offCheerR;
    offL = offCheerL;
    poleR = pCheerR;
    poleL = pCheerL;
  } else {
    const k = easeInOut((f - 22) / (F - 22));
    offR = lerp3(offCheerR, offRestR, k);
    offL = lerp3(offCheerL, offRestL, k);
    poleR = norm(lerp3(pCheerR, pRestR, k));
    poleL = norm(lerp3(pCheerL, pRestL, k));
  }

  const armIKR = ik2(SR, add(SR, offR), poleR, L_UP_R, L_FO_R);
  const armIKL = ik2(SL, add(SL, offL), poleL, L_UP_L, L_FO_L);
  setJ(fr, "RIGHT ELBOW", armIKR.mid); setJ(fr, "RIGHT ARM", armIKR.end);
  setJ(fr, "LEFT ELBOW", armIKL.mid); setJ(fr, "LEFT ARM", armIKL.end);

  // 整体绕角色垂直中轴（过 HIP_C）施加 360° 旋转
  if (Math.abs(spinYaw) > 1e-6) {
    const pivot = { x: HIP_C.x, y: 0, z: HIP_C.z };
    for (let i = 0; i < fr.length; i++) {
      const p = fr[i];
      const r = rotAxis(sub(p, pivot), { x: 0, y: 1, z: 0 }, spinYaw);
      fr[i] = { x: pivot.x + r.x, y: pivot.y + r.y, z: pivot.z + r.z, label: p.label };
    }
  }

  frames.push(fr);
}

// ---------- 质量校验 ----------
let maxArmErr = 0, maxLegErr = 0, hasNaN = false, maxAbs = 0;
for (let f = 0; f < F; f++) {
  const fr = frames[f];
  for (const j of fr) {
    if (Number.isNaN(j.x) || Number.isNaN(j.y) || Number.isNaN(j.z)) hasNaN = true;
    maxAbs = Math.max(maxAbs, Math.abs(j.x), Math.abs(j.y), Math.abs(j.z));
  }
  maxArmErr = Math.max(
    maxArmErr,
    Math.abs(len(sub(fr[IDX["RIGHT ELBOW"]], fr[IDX["RIGHT SHOULDER"]])) - L_UP_R),
    Math.abs(len(sub(fr[IDX["RIGHT ARM"]], fr[IDX["RIGHT ELBOW"]])) - L_FO_R),
    Math.abs(len(sub(fr[IDX["LEFT ELBOW"]], fr[IDX["LEFT SHOULDER"]])) - L_UP_L),
    Math.abs(len(sub(fr[IDX["LEFT ARM"]], fr[IDX["LEFT ELBOW"]])) - L_FO_L)
  );
  maxLegErr = Math.max(
    maxLegErr,
    Math.abs(len(sub(fr[IDX["RIGHT KNEE"]], fr[IDX["RIGHT HIP"]])) - L_THIGH_R),
    Math.abs(len(sub(fr[IDX["RIGHT LEG"]], fr[IDX["RIGHT KNEE"]])) - L_SHIN_R),
    Math.abs(len(sub(fr[IDX["LEFT KNEE"]], fr[IDX["LEFT HIP"]])) - L_THIGH_L),
    Math.abs(len(sub(fr[IDX["LEFT LEG"]], fr[IDX["LEFT KNEE"]])) - L_SHIN_L)
  );
}
let loopErr = 0;
for (let i = 0; i < rest.length; i++) {
  loopErr += len(sub(frames[0][i], frames[F - 1][i]));
}
console.log(`check: hasNaN=${hasNaN} maxAbs=${maxAbs.toFixed(4)} maxArmErr=${maxArmErr.toFixed(5)} maxLegErr=${maxLegErr.toFixed(5)} loopErr(f0-fLast)=${loopErr.toFixed(4)}`);
if (hasNaN || maxArmErr > 0.01 || maxLegErr > 0.01) {
  throw new Error("Validation failed!");
}

// ---------- 方向展开 + 落盘 ----------
const ID = "spin-jump-cheer";
const LABEL = "Spin Jump Cheer";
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
