// synth-attacks.mjs — 程序化生成攻击动作组：
//   1) spear-thrust-combo（长枪连续刺击，28 帧）
//   2) machete-slash（挥舞砍刀，24 帧）
//   3) pistol-aim-shoot（手枪瞄准发射，24 帧）
// 数据约定：18 关节 {x,y,z,label}，原点≈髋中心，y 向上，x 向右（观察者），south 视图角色面向 +z。
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const base = JSON.parse(fs.readFileSync(path.join(ROOT, "data/walking.json"), "utf8"));
const rest = base.rest.map(j => ({ ...j }));
const IDX = Object.fromEntries(rest.map((j, i) => [j.label, i]));

// ---------- 向量与插值工具 ----------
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
const quadBezier3 = (a, b, c, t) => {
  t = clamp01(t);
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * b.x + t * t * c.x,
    y: u * u * a.y + 2 * u * t * b.y + t * t * c.y,
    z: u * u * a.z + 2 * u * t * b.z + t * t * c.z
  };
};

const HEAD = ["NOSE", "RIGHT EYE", "LEFT EYE", "RIGHT EAR", "LEFT EAR"];
const TORSO_UPPER = ["NECK", "RIGHT SHOULDER", "LEFT SHOULDER", ...HEAD];
const HIP_C = mul(add(rest[IDX["RIGHT HIP"]], rest[IDX["LEFT HIP"]]), 0.5);
const setJ = (fr, label, p) => { fr[IDX[label]] = { ...p, label }; };

// ---------- 精确二段 IK（手臂 + 腿部，骨长严格守恒）----------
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
  const maxD = l1 + l2 - 0.003;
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

const REST_WR = rest[IDX["RIGHT ARM"]];
const REST_WL = rest[IDX["LEFT ARM"]];
const REST_FOOT_R = rest[IDX["RIGHT LEG"]];
const REST_FOOT_L = rest[IDX["LEFT LEG"]];
const REST_POLE_R = norm({ x: -0.6, y: -0.6, z: -0.5 });
const REST_POLE_L = norm({ x: 0.6, y: -0.6, z: -0.5 });

// 通用下半身 + 躯干 + 头部辅助器
function applyBody(fr, { hipYaw = 0, hipDrop = 0, hipShiftZ = 0, footOffsetL = { x: 0, z: 0 }, footOffsetR = { x: 0, z: 0 }, torsoYaw = 0, torsoPitch = 0, torsoRoll = 0, headKeepForward = 0.92, headPitch = 0 }) {
  const hipR0 = rotAxis(sub(rest[IDX["RIGHT HIP"]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw);
  const hipL0 = rotAxis(sub(rest[IDX["LEFT HIP"]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw);
  const hipR = { x: HIP_C.x + hipR0.x, y: HIP_C.y + hipR0.y + hipDrop, z: HIP_C.z + hipR0.z + hipShiftZ };
  const hipL = { x: HIP_C.x + hipL0.x, y: HIP_C.y + hipL0.y + hipDrop, z: HIP_C.z + hipL0.z + hipShiftZ };
  setJ(fr, "RIGHT HIP", hipR);
  setJ(fr, "LEFT HIP", hipL);

  const footR = { x: REST_FOOT_R.x + footOffsetR.x, y: REST_FOOT_R.y, z: REST_FOOT_R.z + footOffsetR.z };
  const footL = { x: REST_FOOT_L.x + footOffsetL.x, y: REST_FOOT_L.y, z: REST_FOOT_L.z + footOffsetL.z };
  const poleLegR = rotAxis(norm({ x: -0.22, y: 0.08, z: 1 }), { x: 0, y: 1, z: 0 }, hipYaw * 0.6);
  const poleLegL = rotAxis(norm({ x: 0.22, y: 0.08, z: 1 }), { x: 0, y: 1, z: 0 }, hipYaw * 0.6);
  const legR = ik2(hipR, footR, poleLegR, L_THIGH_R, L_SHIN_R);
  const legL = ik2(hipL, footL, poleLegL, L_THIGH_L, L_SHIN_L);
  setJ(fr, "RIGHT KNEE", legR.mid); setJ(fr, "RIGHT LEG", legR.end);
  setJ(fr, "LEFT KNEE", legL.mid); setJ(fr, "LEFT LEG", legL.end);

  const curHipC = mul(add(hipR, hipL), 0.5);
  for (const l of TORSO_UPPER) {
    let v = sub(rest[IDX[l]], HIP_C);
    v = rotAxis(v, { x: 1, y: 0, z: 0 }, torsoPitch);
    v = rotAxis(v, { x: 0, y: 0, z: 1 }, torsoRoll);
    v = rotAxis(v, { x: 0, y: 1, z: 0 }, torsoYaw);
    setJ(fr, l, add(curHipC, v));
  }
  const curNeck = fr[IDX["NECK"]];
  for (const l of HEAD) {
    let v = sub(fr[IDX[l]], curNeck);
    v = rotAxis(v, { x: 0, y: 1, z: 0 }, -torsoYaw * headKeepForward);
    v = rotAxis(v, { x: 1, y: 0, z: 0 }, headPitch - torsoPitch * 0.5);
    setJ(fr, l, add(curNeck, v));
  }
}

// ============================================================================
// 1) spear-thrust-combo — 长枪连续刺击（28 帧：架枪 → 短快刺 → 上刺 → 蓄力重刺 → 复位）
// ============================================================================
function buildSpearThrust() {
  const F = 28;
  const frames = [];
  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    // 站姿包络（[0,4] 进入弓步架枪，[23,28) 归位）
    let stance = 0;
    if (f <= 4) stance = easeInOut(f / 4);
    else if (f <= 23) stance = 1;
    else stance = 1 - easeInOut((f - 23) / (F - 23));

    // 三段刺击曲线（负值=蓄力回拉，正值=前刺伸展）
    let thrust = 0;
    let aimY = 0; // 第二刺略偏高，第三刺居中重刺
    if (f >= 4 && f <= 9) {
      // 第一刺：短快刺
      if (f <= 5) thrust = lerp(0, -0.30, (f - 4));
      else if (f <= 7) thrust = lerp(-0.30, 0.78, easeOutCubic((f - 5) / 2));
      else thrust = lerp(0.78, 0, easeInOut((f - 7) / 2));
    } else if (f > 9 && f <= 14) {
      // 第二刺：快连上刺
      if (f <= 10) thrust = lerp(0, -0.25, f - 9);
      else if (f <= 12) thrust = lerp(-0.25, 0.88, easeOutCubic((f - 10) / 2));
      else thrust = lerp(0.88, 0, easeInOut((f - 12) / 2));
      aimY = 0.045 * Math.max(0, thrust);
    } else if (f > 14 && f <= 23) {
      // 第三刺：深度蓄力 → 爆发重刺 → 停顿收枪
      if (f <= 17) thrust = lerp(0, -0.58, easeInOut((f - 14) / 3));
      else if (f <= 19) thrust = lerp(-0.58, 1.12, easeOutCubic((f - 17) / 2));
      else if (f <= 21) thrust = 1.12;
      else thrust = lerp(1.12, 0, easeInOut((f - 21) / 2));
    }

    const posThrust = Math.max(0, thrust);
    const pullBack = Math.max(0, -thrust);

    applyBody(fr, {
      hipYaw: -0.45 * stance + 0.14 * posThrust - 0.10 * pullBack,
      hipDrop: -0.032 * stance - 0.016 * posThrust - 0.010 * pullBack,
      hipShiftZ: 0.025 * posThrust - 0.018 * pullBack,
      footOffsetL: { x: 0.015 * stance, z: 0.055 * stance },
      footOffsetR: { x: -0.020 * stance, z: -0.048 * stance },
      torsoYaw: -0.78 * stance + 0.34 * posThrust - 0.16 * pullBack,
      torsoPitch: 0.08 * stance + 0.14 * posThrust - 0.06 * pullBack,
      headKeepForward: 0.94
    });

    const SL = fr[IDX["LEFT SHOULDER"]];
    const SR = fr[IDX["RIGHT SHOULDER"]];

    // 双手沿同一枪杆轴线前后握持并同步推进
    const guardWL = { x: 0.035, y: 0.045 + aimY, z: 0.21 };
    const guardWR = { x: -0.075, y: -0.005 + aimY * 0.7, z: -0.08 };
    const WL_target = {
      x: guardWL.x - 0.02 * posThrust,
      y: guardWL.y + 0.035 * posThrust,
      z: guardWL.z + 0.155 * posThrust - 0.085 * pullBack
    };
    const WR_target = {
      x: guardWR.x + 0.055 * posThrust - 0.025 * pullBack,
      y: guardWR.y + 0.065 * posThrust - 0.020 * pullBack,
      z: guardWR.z + 0.225 * posThrust - 0.095 * pullBack
    };

    const WL = lerp3(REST_WL, WL_target, stance);
    const WR = lerp3(REST_WR, WR_target, stance);
    const poleL = norm(lerp3(REST_POLE_L, { x: 0.75, y: -0.60, z: -0.25 }, stance));
    const poleR = norm(lerp3(REST_POLE_R, { x: -0.85, y: -0.25 + 0.35 * posThrust, z: -0.45 }, stance));

    const ikL = ik2(SL, WL, poleL, L_UP_L, L_FO_L);
    const ikR = ik2(SR, WR, poleR, L_UP_R, L_FO_R);
    setJ(fr, "LEFT ELBOW", ikL.mid); setJ(fr, "LEFT ARM", ikL.end);
    setJ(fr, "RIGHT ELBOW", ikR.mid); setJ(fr, "RIGHT ARM", ikR.end);

    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 2) machete-slash — 挥舞砍刀（24 帧：高举蓄力 → 斜劈下斩 → 反手横斩 → 归位）
// ============================================================================
function buildMacheteSlash() {
  const F = 24;
  const frames = [];

  // 右手挥刀弧线关键点（相对髋中心上方空间，始终绕体前挥出避免穿模）
  const pWindup = { x: -0.23, y: 0.29, z: -0.02 };    // 右上高举蓄力
  const pArc1Mid = { x: -0.02, y: 0.18, z: 0.31 };    // 斜劈体前弧顶
  const pSlash1End = { x: 0.18, y: -0.10, z: 0.17 };  // 左下收刀
  const pBackCoil = { x: 0.21, y: -0.02, z: 0.14 };   // 反手蓄力
  const pArc2Mid = { x: 0.01, y: 0.08, z: 0.32 };     // 横斩体前弧顶
  const pSlash2End = { x: -0.27, y: 0.12, z: 0.05 };  // 右侧横斩收刀

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let stance = 0;
    if (f <= 4) stance = easeInOut(f / 4);
    else if (f <= 19) stance = 1;
    else stance = 1 - easeInOut((f - 19) / (F - 19));

    // 躯干拧转与俯仰随两段挥刀强烈联动
    let torsoYaw = 0, torsoPitch = 0, hipDrop = -0.028 * stance, hipShiftZ = 0;
    let WR, WL, poleR, poleL;

    if (f <= 5) {
      const k = easeInOut(f / 5);
      torsoYaw = lerp(0, -0.58, k);
      torsoPitch = lerp(0, -0.10, k);
      WR = lerp3(REST_WR, pWindup, k);
      WL = lerp3(REST_WL, { x: 0.14, y: 0.04, z: 0.19 }, k);
      poleR = norm(lerp3(REST_POLE_R, { x: -0.85, y: 0.35, z: -0.35 }, k));
      poleL = norm(lerp3(REST_POLE_L, { x: 0.80, y: -0.50, z: -0.20 }, k));
    } else if (f <= 10) {
      // 第一刀：斜劈下斩（高速甩弧）
      const k = easeOutCubic((f - 5) / 5);
      torsoYaw = lerp(-0.58, 0.64, k);
      torsoPitch = lerp(-0.10, 0.22, k);
      hipDrop = -0.046;
      hipShiftZ = 0.028 * k;
      WR = quadBezier3(pWindup, pArc1Mid, pSlash1End, k);
      WL = lerp3({ x: 0.14, y: 0.04, z: 0.19 }, { x: 0.24, y: -0.08, z: -0.08 }, k);
      poleR = norm(lerp3({ x: -0.85, y: 0.35, z: -0.35 }, { x: -0.35, y: -0.70, z: 0.50 }, k));
      poleL = norm({ x: 0.80, y: -0.50, z: -0.40 });
    } else if (f <= 12) {
      // 停顿并转腕准备反手横斩
      const k = easeInOut((f - 10) / 2);
      torsoYaw = lerp(0.64, 0.56, k);
      torsoPitch = lerp(0.22, 0.14, k);
      hipDrop = -0.042;
      hipShiftZ = 0.022;
      WR = lerp3(pSlash1End, pBackCoil, k);
      WL = { x: 0.24, y: -0.08, z: -0.08 };
      poleR = norm({ x: -0.25, y: -0.75, z: 0.45 });
      poleL = norm({ x: 0.80, y: -0.50, z: -0.40 });
    } else if (f <= 17) {
      // 第二刀：反手横斩
      const k = easeOutCubic((f - 12) / 5);
      torsoYaw = lerp(0.56, -0.62, k);
      torsoPitch = lerp(0.14, 0.08, k);
      hipDrop = -0.036;
      hipShiftZ = lerp(0.022, 0.010, k);
      WR = quadBezier3(pBackCoil, pArc2Mid, pSlash2End, k);
      WL = lerp3({ x: 0.24, y: -0.08, z: -0.08 }, { x: 0.16, y: 0.02, z: 0.15 }, k);
      poleR = norm(lerp3({ x: -0.25, y: -0.75, z: 0.45 }, { x: -0.85, y: -0.25, z: -0.45 }, k));
      poleL = norm({ x: 0.78, y: -0.55, z: -0.20 });
    } else if (f <= 19) {
      // 横斩余势微稳
      const k = (f - 17) / 2;
      torsoYaw = lerp(-0.62, -0.48, k);
      torsoPitch = lerp(0.08, 0.05, k);
      hipDrop = -0.030;
      WR = lerp3(pSlash2End, { x: -0.26, y: 0.05, z: 0.05 }, k);
      WL = { x: 0.16, y: 0.02, z: 0.15 };
      poleR = norm({ x: -0.85, y: -0.35, z: -0.45 });
      poleL = norm({ x: 0.78, y: -0.55, z: -0.20 });
    } else {
      // 平滑归位
      const k = easeInOut((f - 19) / (F - 19));
      torsoYaw = lerp(-0.48, 0, k);
      torsoPitch = lerp(0.05, 0, k);
      WR = lerp3({ x: -0.26, y: 0.05, z: 0.05 }, REST_WR, k);
      WL = lerp3({ x: 0.16, y: 0.02, z: 0.15 }, REST_WL, k);
      poleR = norm(lerp3({ x: -0.85, y: -0.35, z: -0.45 }, REST_POLE_R, k));
      poleL = norm(lerp3({ x: 0.78, y: -0.55, z: -0.20 }, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipYaw: torsoYaw * 0.42,
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.022 * stance, z: 0.045 * stance },
      footOffsetR: { x: -0.022 * stance, z: -0.038 * stance },
      torsoYaw,
      torsoPitch,
      headKeepForward: 0.88
    });

    const SR = fr[IDX["RIGHT SHOULDER"]];
    const SL = fr[IDX["LEFT SHOULDER"]];
    const ikR = ik2(SR, WR, poleR, L_UP_R, L_FO_R);
    const ikL = ik2(SL, WL, poleL, L_UP_L, L_FO_L);
    setJ(fr, "RIGHT ELBOW", ikR.mid); setJ(fr, "RIGHT ARM", ikR.end);
    setJ(fr, "LEFT ELBOW", ikL.mid); setJ(fr, "LEFT ARM", ikL.end);

    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 3) pistol-aim-shoot — 手枪瞄准发射（24 帧：举枪瞄准 → 两次点射后坐力 → 收枪归位）
// ============================================================================
function buildPistolShoot() {
  const F = 24;
  const frames = [];

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let aim = 0;
    if (f <= 5) aim = easeInOut(f / 5);
    else if (f <= 18) aim = 1;
    else aim = 1 - easeInOut((f - 18) / (F - 18));

    // 两次点射后坐力脉冲（第 9-12 帧第一发，第 13-16 帧第二发）
    let recoil = 0;
    if (f === 9) recoil = 1.0;
    else if (f === 10) recoil = 0.48;
    else if (f === 11) recoil = 0.12;
    else if (f === 13) recoil = 1.08;
    else if (f === 14) recoil = 0.52;
    else if (f === 15) recoil = 0.14;

    const breath = (f >= 5 && f <= 8) ? Math.sin((f - 5) * Math.PI * 0.5) * 0.003 : 0;

    applyBody(fr, {
      hipYaw: -0.18 * aim,
      hipDrop: -0.024 * aim,
      hipShiftZ: -0.008 * recoil,
      footOffsetL: { x: 0.015 * aim, z: 0.032 * aim },
      footOffsetR: { x: -0.015 * aim, z: -0.032 * aim },
      torsoYaw: -0.24 * aim,
      torsoPitch: 0.09 * aim - 0.075 * recoil,
      headKeepForward: 0.96,
      headPitch: 0.02 * aim
    });

    const SR = fr[IDX["RIGHT SHOULDER"]];
    const SL = fr[IDX["LEFT SHOULDER"]];

    // 双手合握据枪（右手主握 + 左手包覆托枪，位于视线下沿 +z 正前方）
    const gunWR = {
      x: -0.016,
      y: 0.132 + breath + 0.068 * recoil,
      z: 0.285 - 0.034 * recoil
    };
    const gunWL = {
      x: 0.018,
      y: 0.126 + breath + 0.064 * recoil,
      z: 0.278 - 0.032 * recoil
    };

    const WR = lerp3(REST_WR, gunWR, aim);
    const WL = lerp3(REST_WL, gunWL, aim);
    const poleR = norm(lerp3(REST_POLE_R, { x: -0.78, y: -0.58, z: -0.18 }, aim));
    const poleL = norm(lerp3(REST_POLE_L, { x: 0.78, y: -0.58, z: -0.18 }, aim));

    const ikR = ik2(SR, WR, poleR, L_UP_R, L_FO_R);
    const ikL = ik2(SL, WL, poleL, L_UP_L, L_FO_L);
    setJ(fr, "RIGHT ELBOW", ikR.mid); setJ(fr, "RIGHT ARM", ikR.end);
    setJ(fr, "LEFT ELBOW", ikL.mid); setJ(fr, "LEFT ARM", ikL.end);

    frames.push(fr);
  }
  return frames;
}

// ---------- 校验 + 8 方向展开 + 落盘 ----------
const DIRS = [
  ["south", 0], ["south-east", 45], ["east", 90], ["north-east", 135],
  ["north", 180], ["north-west", 225], ["west", 270], ["south-west", 315]
];
function rotY(p, deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c + p.z * s, y: p.y, z: -p.x * s + p.z * c, label: p.label };
}

function validate(id, frames) {
  let maxArmErr = 0, maxLegErr = 0, hasNaN = false, maxAbs = 0;
  for (const fr of frames) {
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
    loopErr += len(sub(frames[0][i], frames[frames.length - 1][i]));
  }
  console.log(`[${id}] frames=${frames.length} hasNaN=${hasNaN} maxAbs=${maxAbs.toFixed(4)} maxArmErr=${maxArmErr.toFixed(5)} maxLegErr=${maxLegErr.toFixed(5)} loopErr=${loopErr.toFixed(4)}`);
  if (hasNaN || maxArmErr > 0.01 || maxLegErr > 0.01) {
    throw new Error(`Validation failed for ${id}`);
  }
}

const MOTIONS = [
  ["spear-thrust-combo", "Spear Thrust Combo", buildSpearThrust()],
  ["machete-slash", "Machete Slash", buildMacheteSlash()],
  ["pistol-aim-shoot", "Pistol Aim Shoot", buildPistolShoot()]
];

const metaPath = path.join(ROOT, "motions-meta.json");
const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));

for (const [id, label, frames] of MOTIONS) {
  validate(id, frames);
  for (const [dir, deg] of DIRS) {
    const out = {
      character_id: base.character_id,
      template: "mannequin",
      animation: id,
      view: base.view,
      direction: dir,
      camera_tilt: base.camera_tilt,
      rest: deg === 0 ? rest : rest.map(p => rotY(p, deg)),
      frame_count: frames.length,
      frames: frames.map((fr, i) => ({
        frame_index: i,
        joints: deg === 0 ? fr : fr.map(p => rotY(p, deg))
      }))
    };
    const file = dir === "south" ? `${id}.json` : `${id}.${dir}.json`;
    fs.writeFileSync(path.join(ROOT, "data", file), JSON.stringify(out));
  }
  if (!meta.some(m => m.value === id)) {
    meta.push({ value: id, label, category: "Custom", group: "Custom" });
  }
}

fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
console.log(`meta: ${meta.length} motions (Custom: ${meta.filter(m => m.group === "Custom").length})`);
