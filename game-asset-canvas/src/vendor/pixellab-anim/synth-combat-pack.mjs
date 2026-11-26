// synth-combat-pack.mjs — 扩充战斗/武器动作包（5 套）：
//   1) greatsword-heavy-cleave（双手大剑重劈，28 帧）
//   2) shield-block-counter（盾牌格挡反击，26 帧）
//   3) rifle-burst-sweep（步枪扫射，28 帧）
//   4) staff-spell-cast（法杖施法，28 帧）
//   5) dual-dagger-flurry（双匕首快速连斩，26 帧）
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
const easeInQuad = t => { t = clamp01(t); return t * t; };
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

// ---------- 精确二段 IK（手臂 + 腿部）----------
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

function applyBody(fr, {
  hipYaw = 0, hipDrop = 0, hipShiftZ = 0,
  footOffsetL = { x: 0, z: 0 }, footOffsetR = { x: 0, z: 0 },
  torsoYaw = 0, torsoPitch = 0, torsoRoll = 0,
  headKeepForward = 0.90, headPitch = 0
}) {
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
    v = rotAxis(v, { x: 1, y: 0, z: 0 }, headPitch - torsoPitch * 0.45);
    setJ(fr, l, add(curNeck, v));
  }
}

function applyArms(fr, WR, WL, poleR, poleL) {
  const SR = fr[IDX["RIGHT SHOULDER"]];
  const SL = fr[IDX["LEFT SHOULDER"]];
  const ikR = ik2(SR, WR, poleR, L_UP_R, L_FO_R);
  const ikL = ik2(SL, WL, poleL, L_UP_L, L_FO_L);
  setJ(fr, "RIGHT ELBOW", ikR.mid); setJ(fr, "RIGHT ARM", ikR.end);
  setJ(fr, "LEFT ELBOW", ikL.mid); setJ(fr, "LEFT ARM", ikL.end);
}

// ============================================================================
// 1) greatsword-heavy-cleave — 双手大剑重劈（28 帧）
// ============================================================================
function buildGreatswordCleave() {
  const F = 28;
  const frames = [];
  // 双手合握剑柄中心点轨迹（右手在上握柄，左手微偏下 0.04m 托柄）
  const pLift = { x: -0.09, y: 0.30, z: -0.04 };   // 过顶右后高举蓄力
  const pArc = { x: -0.01, y: 0.28, z: 0.28 };     // 重劈前方高弧
  const pSlam = { x: 0.04, y: -0.14, z: 0.24 };    // 劈落低位砸击

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));
    let stance = 0;
    if (f <= 5) stance = easeInOut(f / 5);
    else if (f <= 21) stance = 1;
    else stance = 1 - easeInOut((f - 21) / (F - 21));

    let torsoYaw = 0, torsoPitch = 0, hipDrop = -0.024 * stance, hipShiftZ = 0;
    let WR, WL, poleR, poleL;

    if (f <= 8) {
      // 沉重举剑过顶蓄力
      const k = easeInOut(f / 8);
      torsoYaw = lerp(0, -0.44, k);
      torsoPitch = lerp(0, -0.20, k);
      hipDrop = lerp(0, -0.022, k);
      hipShiftZ = lerp(0, -0.020, k);
      const grip = lerp3({ x: -0.05, y: -0.12, z: 0.08 }, pLift, k);
      WR = lerp3(REST_WR, { x: grip.x - 0.025, y: grip.y + 0.022, z: grip.z }, k);
      WL = lerp3(REST_WL, { x: grip.x + 0.025, y: grip.y - 0.022, z: grip.z + 0.015 }, k);
      poleR = norm(lerp3(REST_POLE_R, { x: -0.85, y: 0.25, z: 0.35 }, k));
      poleL = norm(lerp3(REST_POLE_L, { x: 0.85, y: 0.25, z: 0.35 }, k));
    } else if (f <= 11) {
      // 顶点蓄力悬停（突出大剑重量感）
      const k = (f - 8) / 3;
      torsoYaw = lerp(-0.44, -0.48, k);
      torsoPitch = lerp(-0.20, -0.24, k);
      hipDrop = -0.026;
      hipShiftZ = -0.024;
      WR = { x: pLift.x - 0.025, y: pLift.y + 0.026 + 0.008 * k, z: pLift.z - 0.015 * k };
      WL = { x: pLift.x + 0.025, y: pLift.y - 0.020 + 0.008 * k, z: pLift.z };
      poleR = norm({ x: -0.85, y: 0.28, z: 0.35 });
      poleL = norm({ x: 0.85, y: 0.28, z: 0.35 });
    } else if (f <= 16) {
      // 爆发纵劈斩下
      const k = easeInQuad((f - 11) / 5);
      torsoYaw = lerp(-0.48, 0.22, k);
      torsoPitch = lerp(-0.24, 0.34, k);
      hipDrop = lerp(-0.026, -0.058, k);
      hipShiftZ = lerp(-0.024, 0.036, k);
      const grip = quadBezier3(pLift, pArc, pSlam, k);
      WR = { x: grip.x - 0.022, y: grip.y + 0.018, z: grip.z };
      WL = { x: grip.x + 0.022, y: grip.y - 0.018, z: grip.z - 0.015 };
      poleR = norm(lerp3({ x: -0.85, y: 0.28, z: 0.35 }, { x: -0.85, y: -0.45, z: -0.25 }, k));
      poleL = norm(lerp3({ x: 0.85, y: 0.28, z: 0.35 }, { x: 0.85, y: -0.45, z: -0.25 }, k));
    } else if (f <= 21) {
      // 砸地卡肉停顿（带微弱反震）
      const shake = f === 17 ? 0.014 : 0;
      torsoYaw = 0.22;
      torsoPitch = 0.34 - shake * 1.5;
      hipDrop = -0.058 + shake * 0.5;
      hipShiftZ = 0.036;
      WR = { x: pSlam.x - 0.022, y: pSlam.y + 0.018 + shake, z: pSlam.z };
      WL = { x: pSlam.x + 0.022, y: pSlam.y - 0.018 + shake, z: pSlam.z - 0.015 };
      poleR = norm({ x: -0.85, y: -0.45, z: -0.25 });
      poleL = norm({ x: 0.85, y: -0.45, z: -0.25 });
    } else {
      // 沉稳收剑归位
      const k = easeInOut((f - 21) / (F - 21));
      torsoYaw = lerp(0.22, 0, k);
      torsoPitch = lerp(0.34, 0, k);
      hipDrop = lerp(-0.058, 0, k);
      hipShiftZ = lerp(0.036, 0, k);
      WR = lerp3({ x: pSlam.x - 0.022, y: pSlam.y + 0.018, z: pSlam.z }, REST_WR, k);
      WL = lerp3({ x: pSlam.x + 0.022, y: pSlam.y - 0.018, z: pSlam.z - 0.015 }, REST_WL, k);
      poleR = norm(lerp3({ x: -0.85, y: -0.45, z: -0.25 }, REST_POLE_R, k));
      poleL = norm(lerp3({ x: 0.85, y: -0.45, z: -0.25 }, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipYaw: torsoYaw * 0.45,
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.022 * stance, z: 0.050 * stance },
      footOffsetR: { x: -0.022 * stance, z: -0.045 * stance },
      torsoYaw,
      torsoPitch,
      headKeepForward: 0.90
    });
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 2) shield-block-counter — 盾牌格挡反击（26 帧）
// ============================================================================
function buildShieldBlockCounter() {
  const F = 26;
  const frames = [];

  const shieldGuardL = { x: 0.05, y: 0.075, z: 0.235 }; // 左手举盾护胸
  const swordReadyR = { x: -0.21, y: -0.01, z: -0.05 }; // 右手剑蓄势于侧后
  const shieldOpenL = { x: 0.22, y: 0.06, z: 0.14 };    // 反击时盾略向外展
  const swordThrustR = { x: -0.03, y: 0.085, z: 0.31 }; // 右手反击突刺

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));
    let stance = 0;
    if (f <= 4) stance = easeInOut(f / 4);
    else if (f <= 20) stance = 1;
    else stance = 1 - easeInOut((f - 20) / (F - 20));

    let torsoYaw = -0.35 * stance, torsoPitch = 0.08 * stance, hipDrop = -0.036 * stance, hipShiftZ = 0;
    let WR, WL, poleR, poleL;

    if (f <= 5) {
      // 举盾格挡架势
      const k = easeInOut(f / 5);
      WL = lerp3(REST_WL, shieldGuardL, k);
      WR = lerp3(REST_WR, swordReadyR, k);
      poleL = norm(lerp3(REST_POLE_L, { x: 0.82, y: -0.50, z: 0.20 }, k));
      poleR = norm(lerp3(REST_POLE_R, { x: -0.82, y: -0.45, z: -0.35 }, k));
    } else if (f <= 11) {
      // 格挡受击微震（f=7 命中受击向后卸力，随后稳住）
      const hit = f === 7 ? 1.0 : f === 8 ? 0.65 : f === 9 ? 0.25 : 0;
      torsoYaw = -0.35 + 0.18 * hit;
      torsoPitch = 0.08 - 0.14 * hit;
      hipDrop = -0.036 - 0.016 * hit;
      hipShiftZ = -0.032 * hit;
      WL = { x: shieldGuardL.x - 0.02 * hit, y: shieldGuardL.y + 0.02 * hit, z: shieldGuardL.z - 0.045 * hit };
      WR = { x: swordReadyR.x - 0.02 * hit, y: swordReadyR.y, z: swordReadyR.z - 0.025 * hit };
      poleL = norm({ x: 0.82, y: -0.50, z: 0.20 });
      poleR = norm({ x: -0.82, y: -0.45, z: -0.35 });
    } else if (f <= 16) {
      // 盾推开 + 右手迅猛反击突刺
      const k = easeOutCubic((f - 11) / 4);
      torsoYaw = lerp(-0.35, 0.42, k);
      torsoPitch = lerp(0.08, 0.18, k);
      hipDrop = -0.042;
      hipShiftZ = 0.034 * k;
      WL = lerp3(shieldGuardL, shieldOpenL, k);
      WR = lerp3(swordReadyR, swordThrustR, k);
      poleL = norm(lerp3({ x: 0.82, y: -0.50, z: 0.20 }, { x: 0.85, y: -0.45, z: -0.25 }, k));
      poleR = norm(lerp3({ x: -0.82, y: -0.45, z: -0.35 }, { x: -0.82, y: -0.20, z: -0.35 }, k));
    } else if (f <= 20) {
      // 反击收招回防
      const k = easeInOut((f - 16) / 4);
      torsoYaw = lerp(0.42, -0.25, k);
      torsoPitch = lerp(0.18, 0.08, k);
      hipDrop = -0.034;
      hipShiftZ = lerp(0.034, 0, k);
      WL = lerp3(shieldOpenL, shieldGuardL, k);
      WR = lerp3(swordThrustR, swordReadyR, k);
      poleL = norm({ x: 0.82, y: -0.50, z: 0.15 });
      poleR = norm({ x: -0.82, y: -0.40, z: -0.35 });
    } else {
      // 归位 rest
      const k = easeInOut((f - 20) / (F - 20));
      torsoYaw = lerp(-0.25, 0, k);
      torsoPitch = lerp(0.08, 0, k);
      WL = lerp3(shieldGuardL, REST_WL, k);
      WR = lerp3(swordReadyR, REST_WR, k);
      poleL = norm(lerp3({ x: 0.82, y: -0.50, z: 0.15 }, REST_POLE_L, k));
      poleR = norm(lerp3({ x: -0.82, y: -0.40, z: -0.35 }, REST_POLE_R, k));
    }

    applyBody(fr, {
      hipYaw: torsoYaw * 0.45,
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.020 * stance, z: 0.048 * stance },
      footOffsetR: { x: -0.022 * stance, z: -0.045 * stance },
      torsoYaw,
      torsoPitch,
      headKeepForward: 0.92
    });
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 3) rifle-burst-sweep — 步枪扫射（28 帧）
// ============================================================================
function buildRifleBurstSweep() {
  const F = 28;
  const frames = [];

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let aim = 0;
    if (f <= 5) aim = easeInOut(f / 5);
    else if (f <= 22) aim = 1;
    else aim = 1 - easeInOut((f - 22) / (F - 22));

    // 左右横扫角（[7, 19] 从左 +18° 扫射至右 -18°，[19, 22] 回正）
    let sweepYaw = 0;
    if (f >= 5 && f <= 7) sweepYaw = lerp(0, 0.30, easeInOut((f - 5) / 2));
    else if (f > 7 && f <= 19) sweepYaw = lerp(0.30, -0.30, easeInOut((f - 7) / 12));
    else if (f > 19 && f <= 22) sweepYaw = lerp(-0.30, 0, easeInOut((f - 19) / 3));

    // 高频连发后坐力脉冲（[7, 19] 每 2 帧一次枪口上跳）
    let recoil = 0;
    if (f >= 7 && f <= 19) {
      recoil = (f % 2 === 1) ? 1.0 : 0.25;
    }

    const baseYaw = -0.38 * aim + sweepYaw;
    applyBody(fr, {
      hipYaw: -0.24 * aim + sweepYaw * 0.45,
      hipDrop: -0.028 * aim,
      hipShiftZ: -0.010 * recoil,
      footOffsetL: { x: 0.018 * aim, z: 0.042 * aim },
      footOffsetR: { x: -0.020 * aim, z: -0.042 * aim },
      torsoYaw: baseYaw,
      torsoPitch: 0.10 * aim - 0.045 * recoil,
      headKeepForward: 0.85, // 头随扫射方向同步瞄准
      headPitch: 0.04 * aim
    });

    // 枪身沿扫射方向朝前：右手抵肩握把、左手前托护木
    const rotAim = p => rotAxis(p, { x: 0, y: 1, z: 0 }, sweepYaw);
    const gripR = rotAim({ x: -0.085, y: 0.095 + 0.018 * recoil, z: 0.135 - 0.020 * recoil });
    const gripL = rotAim({ x: 0.020, y: 0.108 + 0.028 * recoil, z: 0.285 - 0.018 * recoil });

    const WR = lerp3(REST_WR, gripR, aim);
    const WL = lerp3(REST_WL, gripL, aim);
    const poleR = norm(lerp3(REST_POLE_R, rotAim({ x: -0.82, y: -0.42, z: -0.38 }), aim));
    const poleL = norm(lerp3(REST_POLE_L, rotAim({ x: 0.65, y: -0.72, z: -0.20 }), aim));

    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 4) staff-spell-cast — 法杖施法（28 帧）
// ============================================================================
function buildStaffSpellCast() {
  const F = 28;
  const frames = [];

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let stance = 0;
    if (f <= 5) stance = easeInOut(f / 5);
    else if (f <= 22) stance = 1;
    else stance = 1 - easeInOut((f - 22) / (F - 22));

    let torsoYaw = 0, torsoPitch = 0, headPitch = 0, hipDrop = -0.018 * stance, hipShiftZ = 0;
    let WR, WL, poleR, poleL;

    if (f <= 6) {
      // 举杖聚能起势
      const k = easeInOut(f / 6);
      torsoYaw = lerp(0, -0.24, k);
      torsoPitch = lerp(0, -0.10, k);
      headPitch = lerp(0, -0.12, k);
      WR = lerp3(REST_WR, { x: -0.22, y: 0.26, z: 0.10 }, k);
      WL = lerp3(REST_WL, { x: 0.16, y: 0.18, z: 0.18 }, k);
      poleR = norm(lerp3(REST_POLE_R, { x: -0.85, y: -0.25, z: -0.45 }, k));
      poleL = norm(lerp3(REST_POLE_L, { x: 0.85, y: -0.25, z: -0.45 }, k));
    } else if (f <= 14) {
      // 魔力引导画圆蓄力（左手绕胸前画弧聚能，右手高举法杖微振）
      const t = (f - 6) / 8;
      const ang = t * Math.PI * 2;
      torsoYaw = -0.24 + 0.08 * Math.sin(ang);
      torsoPitch = -0.12 - 0.04 * Math.sin(t * Math.PI);
      headPitch = -0.15;
      hipDrop = -0.022;
      WR = { x: -0.22 + 0.015 * Math.cos(ang), y: 0.27 + 0.022 * Math.sin(ang), z: 0.10 };
      WL = { x: 0.13 + 0.075 * Math.cos(ang), y: 0.17 + 0.065 * Math.sin(ang), z: 0.20 + 0.03 * Math.sin(ang) };
      poleR = norm({ x: -0.85, y: -0.25, z: -0.45 });
      poleL = norm({ x: 0.85, y: -0.35, z: -0.35 });
    } else if (f <= 18) {
      // 法术释放：法杖前顿 + 左掌前推冲击波
      const k = easeOutCubic((f - 14) / 4);
      torsoYaw = lerp(-0.24, 0.22, k);
      torsoPitch = lerp(-0.12, 0.18, k);
      headPitch = lerp(-0.15, 0.02, k);
      hipDrop = lerp(-0.022, -0.040, k);
      hipShiftZ = 0.028 * k;
      WR = lerp3({ x: -0.22, y: 0.27, z: 0.10 }, { x: -0.14, y: 0.08, z: 0.26 }, k);
      WL = lerp3({ x: 0.20, y: 0.17, z: 0.20 }, { x: 0.08, y: 0.13, z: 0.31 }, k);
      poleR = norm(lerp3({ x: -0.85, y: -0.25, z: -0.45 }, { x: -0.82, y: -0.52, z: -0.25 }, k));
      poleL = norm(lerp3({ x: 0.85, y: -0.35, z: -0.35 }, { x: 0.82, y: -0.45, z: -0.25 }, k));
    } else if (f <= 22) {
      // 施法余势保持
      const k = (f - 18) / 4;
      torsoYaw = lerp(0.22, 0.16, k);
      torsoPitch = lerp(0.18, 0.12, k);
      hipDrop = -0.035;
      hipShiftZ = lerp(0.028, 0.018, k);
      WR = { x: -0.14, y: 0.08 + 0.01 * Math.sin(k * Math.PI), z: 0.26 };
      WL = { x: 0.08, y: 0.13 + 0.01 * Math.sin(k * Math.PI), z: 0.31 };
      poleR = norm({ x: -0.82, y: -0.52, z: -0.25 });
      poleL = norm({ x: 0.82, y: -0.45, z: -0.25 });
    } else {
      // 平滑收势归位
      const k = easeInOut((f - 22) / (F - 22));
      torsoYaw = lerp(0.16, 0, k);
      torsoPitch = lerp(0.12, 0, k);
      hipShiftZ = lerp(0.018, 0, k);
      WR = lerp3({ x: -0.14, y: 0.08, z: 0.26 }, REST_WR, k);
      WL = lerp3({ x: 0.08, y: 0.13, z: 0.31 }, REST_WL, k);
      poleR = norm(lerp3({ x: -0.82, y: -0.52, z: -0.25 }, REST_POLE_R, k));
      poleL = norm(lerp3({ x: 0.82, y: -0.45, z: -0.25 }, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipYaw: torsoYaw * 0.40,
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.015 * stance, z: 0.032 * stance },
      footOffsetR: { x: -0.015 * stance, z: -0.028 * stance },
      torsoYaw,
      torsoPitch,
      headKeepForward: 0.90,
      headPitch
    });
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 5) dual-dagger-flurry — 双匕首快速连斩（26 帧）
// ============================================================================
function buildDualDaggerFlurry() {
  const F = 26;
  const frames = [];

  const readyR = { x: -0.22, y: 0.04, z: 0.15 };
  const readyL = { x: 0.22, y: 0.04, z: 0.15 };
  const slashR_end = { x: 0.14, y: -0.02, z: 0.22 };
  const slashL_end = { x: -0.14, y: -0.02, z: 0.22 };
  const crossInR = { x: 0.10, y: 0.12, z: 0.22 };
  const crossInL = { x: -0.10, y: 0.12, z: 0.22 };
  const crossOutR = { x: -0.29, y: -0.04, z: 0.10 };
  const crossOutL = { x: 0.29, y: -0.04, z: 0.10 };

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let stance = 0;
    if (f <= 3) stance = easeInOut(f / 3);
    else if (f <= 21) stance = 1;
    else stance = 1 - easeInOut((f - 21) / (F - 21));

    let torsoYaw = 0, torsoPitch = 0.20 * stance, hipDrop = -0.046 * stance, hipShiftZ = 0.015 * stance;
    let WR, WL, poleR = norm({ x: -0.82, y: -0.45, z: -0.35 }), poleL = norm({ x: 0.82, y: -0.45, z: -0.35 });

    if (f <= 3) {
      const k = easeInOut(f / 3);
      torsoYaw = lerp(0, -0.30, k);
      WR = lerp3(REST_WR, readyR, k);
      WL = lerp3(REST_WL, readyL, k);
      poleR = norm(lerp3(REST_POLE_R, poleR, k));
      poleL = norm(lerp3(REST_POLE_L, poleL, k));
    } else if (f <= 7) {
      // 第一斩：右匕首斜内斩
      const k = easeOutCubic((f - 3) / 4);
      torsoYaw = lerp(-0.30, 0.45, k);
      WR = quadBezier3(readyR, { x: -0.02, y: 0.06, z: 0.30 }, slashR_end, k);
      WL = lerp3(readyL, { x: 0.26, y: 0.06, z: 0.02 }, k);
    } else if (f <= 11) {
      // 第二斩：左匕首斜内斩
      const k = easeOutCubic((f - 7) / 4);
      torsoYaw = lerp(0.45, -0.45, k);
      WL = quadBezier3({ x: 0.26, y: 0.06, z: 0.02 }, { x: 0.02, y: 0.06, z: 0.30 }, slashL_end, k);
      WR = lerp3(slashR_end, { x: -0.25, y: 0.08, z: 0.04 }, k);
    } else if (f <= 14) {
      // 双刃胸前交叉蓄势
      const k = easeInOut((f - 11) / 3);
      torsoYaw = lerp(-0.45, 0, k);
      torsoPitch = lerp(0.20, 0.14, k);
      hipDrop = -0.052;
      WR = lerp3({ x: -0.25, y: 0.08, z: 0.04 }, crossInR, k);
      WL = lerp3(slashL_end, crossInL, k);
    } else if (f <= 18) {
      // 第三斩：双刃 X 形爆发外斩
      const k = easeOutCubic((f - 14) / 4);
      torsoYaw = 0;
      torsoPitch = lerp(0.14, 0.26, k);
      hipDrop = -0.054;
      hipShiftZ = 0.032 * k;
      WR = quadBezier3(crossInR, { x: -0.10, y: 0.05, z: 0.30 }, crossOutR, k);
      WL = quadBezier3(crossInL, { x: 0.10, y: 0.05, z: 0.30 }, crossOutL, k);
    } else if (f <= 21) {
      // 余势微稳
      torsoPitch = 0.22;
      hipShiftZ = 0.022;
      WR = crossOutR;
      WL = crossOutL;
    } else {
      // 敏捷归位
      const k = easeInOut((f - 21) / (F - 21));
      torsoPitch = lerp(0.22, 0, k);
      hipShiftZ = lerp(0.022, 0, k);
      WR = lerp3(crossOutR, REST_WR, k);
      WL = lerp3(crossOutL, REST_WL, k);
      poleR = norm(lerp3(poleR, REST_POLE_R, k));
      poleL = norm(lerp3(poleL, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipYaw: torsoYaw * 0.42,
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.028 * stance, z: 0.040 * stance },
      footOffsetR: { x: -0.028 * stance, z: -0.036 * stance },
      torsoYaw,
      torsoPitch,
      headKeepForward: 0.94
    });
    applyArms(fr, WR, WL, poleR, poleL);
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
  ["greatsword-heavy-cleave", "Greatsword Heavy Cleave", buildGreatswordCleave()],
  ["shield-block-counter", "Shield Block Counter", buildShieldBlockCounter()],
  ["rifle-burst-sweep", "Rifle Burst Sweep", buildRifleBurstSweep()],
  ["staff-spell-cast", "Staff Spell Cast", buildStaffSpellCast()],
  ["dual-dagger-flurry", "Dual Dagger Flurry", buildDualDaggerFlurry()]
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
