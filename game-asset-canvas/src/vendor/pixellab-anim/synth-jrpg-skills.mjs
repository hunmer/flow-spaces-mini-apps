// synth-jrpg-skills.mjs — JRPG 战斗技能动作包（5 套）：
//   1) heal-pray（治疗祈祷，28 帧）
//   2) backstep-dodge（后撤闪避，20 帧）
//   3) limit-break-charge（极限蓄力爆发，28 帧）
//   4) sword-three-combo（单手剑三连斩，30 帧）
//   5) hammer-ground-slam（双手重锤砸地，28 帧）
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
  footOffsetL = { x: 0, y: 0, z: 0 }, footOffsetR = { x: 0, y: 0, z: 0 },
  torsoYaw = 0, torsoPitch = 0, torsoRoll = 0,
  headKeepForward = 0.90, headPitch = 0
}) {
  const hipR0 = rotAxis(sub(rest[IDX["RIGHT HIP"]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw);
  const hipL0 = rotAxis(sub(rest[IDX["LEFT HIP"]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw);
  const hipR = { x: HIP_C.x + hipR0.x, y: HIP_C.y + hipR0.y + hipDrop, z: HIP_C.z + hipR0.z + hipShiftZ };
  const hipL = { x: HIP_C.x + hipL0.x, y: HIP_C.y + hipL0.y + hipDrop, z: HIP_C.z + hipL0.z + hipShiftZ };
  setJ(fr, "RIGHT HIP", hipR);
  setJ(fr, "LEFT HIP", hipL);

  const footR = {
    x: REST_FOOT_R.x + (footOffsetR.x || 0),
    y: REST_FOOT_R.y + (footOffsetR.y || 0),
    z: REST_FOOT_R.z + (footOffsetR.z || 0)
  };
  const footL = {
    x: REST_FOOT_L.x + (footOffsetL.x || 0),
    y: REST_FOOT_L.y + (footOffsetL.y || 0),
    z: REST_FOOT_L.z + (footOffsetL.z || 0)
  };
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
// 1) heal-pray — 治疗祈祷（28 帧）
// ============================================================================
function buildHealPray() {
  const F = 28;
  const frames = [];

  const prayR = { x: -0.025, y: 0.045, z: 0.185 };
  const prayL = { x: 0.025, y: 0.045, z: 0.185 };
  const prayHighR = { x: -0.025, y: 0.072, z: 0.185 };
  const prayHighL = { x: 0.025, y: 0.072, z: 0.185 };
  const openR = { x: -0.28, y: 0.275, z: 0.085 };
  const openL = { x: 0.28, y: 0.275, z: 0.085 };
  const polePrayR = norm({ x: -0.78, y: -0.58, z: -0.22 });
  const polePrayL = norm({ x: 0.78, y: -0.58, z: -0.22 });
  const poleOpenR = norm({ x: -0.72, y: -0.48, z: -0.50 });
  const poleOpenL = norm({ x: 0.72, y: -0.48, z: -0.50 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let torsoPitch = 0, headPitch = 0, hipDrop = 0, hipShiftZ = 0;
    let WR, WL, poleR, poleL;

    if (f <= 5) {
      // 双手胸前合十 + 低头虔诚祈祷
      const k = easeInOut(f / 5);
      torsoPitch = lerp(0, 0.12, k);
      headPitch = lerp(0, 0.28, k);
      hipDrop = lerp(0, -0.020, k);
      WR = lerp3(REST_WR, prayR, k);
      WL = lerp3(REST_WL, prayL, k);
      poleR = norm(lerp3(REST_POLE_R, polePrayR, k));
      poleL = norm(lerp3(REST_POLE_L, polePrayL, k));
    } else if (f <= 11) {
      // 祈祷凝聚（双手轻抬、低头蓄势）
      const k = easeInOut((f - 5) / 6);
      torsoPitch = lerp(0.12, 0.08, k);
      headPitch = lerp(0.28, 0.30, k);
      hipDrop = lerp(-0.020, -0.024, k);
      WR = lerp3(prayR, prayHighR, k);
      WL = lerp3(prayL, prayHighL, k);
      poleR = polePrayR;
      poleL = polePrayL;
    } else if (f <= 18) {
      // 缓缓高举并张开双臂释放治愈光环（抬头仰望）
      const k = easeInOut((f - 11) / 7);
      torsoPitch = lerp(0.08, -0.14, k);
      headPitch = lerp(0.30, -0.30, k);
      hipDrop = lerp(-0.024, 0.0, k);
      hipShiftZ = lerp(0, 0.012, k);
      WR = quadBezier3(prayHighR, { x: -0.18, y: 0.19, z: 0.20 }, openR, k);
      WL = quadBezier3(prayHighL, { x: 0.18, y: 0.19, z: 0.20 }, openL, k);
      poleR = norm(lerp3(polePrayR, poleOpenR, k));
      poleL = norm(lerp3(polePrayL, poleOpenL, k));
    } else if (f <= 22) {
      // 治愈光环释放悬停（轻微悬浮呼吸感）
      const k = (f - 18) / 4;
      const pulse = Math.sin(k * Math.PI);
      torsoPitch = -0.14 - 0.02 * pulse;
      headPitch = -0.30 - 0.03 * pulse;
      hipDrop = 0.002 * pulse;
      hipShiftZ = 0.012;
      WR = { x: openR.x - 0.012 * pulse, y: openR.y + 0.014 * pulse, z: openR.z };
      WL = { x: openL.x + 0.012 * pulse, y: openL.y + 0.014 * pulse, z: openL.z };
      poleR = poleOpenR;
      poleL = poleOpenL;
    } else {
      // 优雅回归 rest
      const k = easeInOut((f - 22) / (F - 22));
      torsoPitch = lerp(-0.14, 0, k);
      headPitch = lerp(-0.30, 0, k);
      hipDrop = 0;
      hipShiftZ = lerp(0.012, 0, k);
      WR = lerp3(openR, REST_WR, k);
      WL = lerp3(openL, REST_WL, k);
      poleR = norm(lerp3(poleOpenR, REST_POLE_R, k));
      poleL = norm(lerp3(poleOpenL, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipDrop,
      hipShiftZ,
      torsoPitch,
      headPitch,
      headKeepForward: 0.90
    });
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 2) backstep-dodge — 后撤闪避（20 帧）
// ============================================================================
function buildBackstepDodge() {
  const F = 20;
  const frames = [];

  const guardR = { x: -0.17, y: 0.04, z: 0.15 };
  const guardL = { x: 0.14, y: 0.06, z: 0.18 };
  const airR = { x: -0.25, y: 0.06, z: 0.10 };
  const airL = { x: 0.24, y: 0.07, z: 0.12 };
  const poleGuardR = norm({ x: -0.82, y: -0.45, z: -0.35 });
  const poleGuardL = norm({ x: 0.82, y: -0.45, z: -0.35 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let hipDrop = 0, hipShiftZ = 0, torsoYaw = 0, torsoPitch = 0;
    let footOffsetL = { x: 0, y: 0, z: 0 };
    let footOffsetR = { x: 0, y: 0, z: 0 };
    let wrLocal, wlLocal, poleR, poleL;

    if (f <= 3) {
      // 快速下蹲蓄力起跳
      const k = easeInOut(f / 3);
      hipDrop = lerp(0, -0.055, k);
      hipShiftZ = lerp(0, 0.015, k);
      torsoYaw = lerp(0, -0.14, k);
      torsoPitch = lerp(0, 0.22, k);
      footOffsetL = { x: 0.018 * k, y: 0, z: 0.020 * k };
      footOffsetR = { x: -0.018 * k, y: 0, z: -0.018 * k };
      wrLocal = lerp3(REST_WR, guardR, k);
      wlLocal = lerp3(REST_WL, guardL, k);
      poleR = norm(lerp3(REST_POLE_R, poleGuardR, k));
      poleL = norm(lerp3(REST_POLE_L, poleGuardL, k));
    } else if (f <= 10) {
      // 轻盈后撤小跳（-z 位移 + 低空抛物弧 + 双臂防御平衡）
      const t = (f - 3) / 7;
      const arc = Math.sin(t * Math.PI);
      const easeZ = easeOutCubic(t);
      hipDrop = lerp(-0.055, -0.045, t) + 0.120 * arc;
      hipShiftZ = lerp(0.015, -0.135, easeZ);
      torsoYaw = lerp(-0.14, -0.22, t);
      torsoPitch = lerp(0.22, 0.16, t) - 0.08 * arc;
      footOffsetL = {
        x: 0.022,
        y: 0.095 * arc,
        z: lerp(0.020, -0.105, easeZ)
      };
      footOffsetR = {
        x: -0.022,
        y: 0.085 * arc,
        z: lerp(-0.018, -0.165, easeZ)
      };
      wrLocal = lerp3(guardR, airR, arc);
      wlLocal = lerp3(guardL, airL, arc);
      poleR = poleGuardR;
      poleL = poleGuardL;
    } else if (f <= 13) {
      // 干脆落地缓冲
      const t = (f - 10) / 3;
      const cushion = Math.sin(t * Math.PI);
      hipDrop = lerp(-0.045, -0.032, t) - 0.026 * cushion;
      hipShiftZ = -0.135;
      torsoYaw = lerp(-0.22, -0.18, t);
      torsoPitch = lerp(0.16, 0.14, t) + 0.08 * cushion;
      footOffsetL = { x: 0.022, y: 0, z: -0.105 };
      footOffsetR = { x: -0.022, y: 0, z: -0.165 };
      wrLocal = { x: guardR.x, y: guardR.y - 0.015 * cushion, z: guardR.z };
      wlLocal = { x: guardL.x, y: guardL.y - 0.015 * cushion, z: guardL.z };
      poleR = poleGuardR;
      poleL = poleGuardL;
    } else {
      // 平滑滑步归位 rest
      const k = easeInOut((f - 13) / (F - 13));
      hipDrop = lerp(-0.032, 0, k);
      hipShiftZ = lerp(-0.135, 0, k);
      torsoYaw = lerp(-0.18, 0, k);
      torsoPitch = lerp(0.14, 0, k);
      footOffsetL = { x: lerp(0.022, 0, k), y: 0, z: lerp(-0.105, 0, k) };
      footOffsetR = { x: lerp(-0.022, 0, k), y: 0, z: lerp(-0.165, 0, k) };
      wrLocal = lerp3(guardR, REST_WR, k);
      wlLocal = lerp3(guardL, REST_WL, k);
      poleR = norm(lerp3(poleGuardR, REST_POLE_R, k));
      poleL = norm(lerp3(poleGuardL, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipYaw: torsoYaw * 0.45,
      hipDrop,
      hipShiftZ,
      footOffsetL,
      footOffsetR,
      torsoYaw,
      torsoPitch,
      headKeepForward: 0.92
    });

    // 手腕随重心位移（hipShiftZ / hipDrop）联动，保证起跳与落地时手臂自然跟随躯干
    const bodyShift = { x: 0, y: hipDrop, z: hipShiftZ };
    const WR = add(wrLocal, bodyShift);
    const WL = add(wlLocal, bodyShift);
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 3) limit-break-charge — 极限蓄力爆发（28 帧）
// ============================================================================
function buildLimitBreakCharge() {
  const F = 28;
  const frames = [];

  const fistR = { x: -0.175, y: -0.055, z: 0.075 };
  const fistL = { x: 0.175, y: -0.055, z: 0.075 };
  const burstR = { x: -0.33, y: 0.045, z: -0.055 };
  const burstL = { x: 0.33, y: 0.045, z: -0.055 };
  const poleChargeR = norm({ x: -0.74, y: -0.16, z: -0.65 });
  const poleChargeL = norm({ x: 0.74, y: -0.16, z: -0.65 });
  const poleBurstR = norm({ x: -0.66, y: -0.54, z: -0.52 });
  const poleBurstL = norm({ x: 0.66, y: -0.54, z: -0.52 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let stance = 0;
    if (f <= 5) stance = easeInOut(f / 5);
    else if (f <= 22) stance = 1;
    else stance = 1 - easeInOut((f - 22) / (F - 22));

    let hipDrop = 0, hipShiftZ = 0, torsoPitch = 0, torsoRoll = 0, headPitch = 0;
    let WR, WL, poleR, poleL;

    if (f <= 5) {
      // 深蹲蓄力起势：双拳紧收腰侧
      const k = easeInOut(f / 5);
      hipDrop = lerp(0, -0.078, k);
      torsoPitch = lerp(0, 0.26, k);
      headPitch = lerp(0, 0.16, k);
      WR = lerp3(REST_WR, fistR, k);
      WL = lerp3(REST_WL, fistL, k);
      poleR = norm(lerp3(REST_POLE_R, poleChargeR, k));
      poleL = norm(lerp3(REST_POLE_L, poleChargeL, k));
    } else if (f <= 14) {
      // 能量高频震颤蓄力
      const t = (f - 5) / 9;
      const trem = (f % 2 === 0 ? 1 : -1) * (0.55 + 0.45 * t);
      hipDrop = lerp(-0.078, -0.090, t) + 0.004 * trem;
      torsoPitch = lerp(0.26, 0.31, t);
      torsoRoll = 0.032 * trem;
      headPitch = lerp(0.16, 0.20, t) + 0.025 * trem;
      WR = { x: fistR.x + 0.008 * trem, y: fistR.y - 0.008 * t + 0.007 * trem, z: fistR.z - 0.015 * t };
      WL = { x: fistL.x - 0.008 * trem, y: fistL.y - 0.008 * t - 0.007 * trem, z: fistL.z - 0.015 * t };
      poleR = poleChargeR;
      poleL = poleChargeL;
    } else if (f <= 18) {
      // 极限爆发！猛然直身挺胸、双臂大张、仰天怒吼
      const k = easeOutCubic((f - 14) / 4);
      hipDrop = lerp(-0.090, 0.004, k);
      hipShiftZ = lerp(0, 0.025, k);
      torsoPitch = lerp(0.31, -0.22, k);
      headPitch = lerp(0.20, -0.36, k);
      WR = quadBezier3({ x: fistR.x, y: fistR.y - 0.008, z: fistR.z - 0.015 }, { x: -0.28, y: 0.09, z: 0.12 }, burstR, k);
      WL = quadBezier3({ x: fistL.x, y: fistL.y - 0.008, z: fistL.z - 0.015 }, { x: 0.28, y: 0.09, z: 0.12 }, burstL, k);
      poleR = norm(lerp3(poleChargeR, poleBurstR, k));
      poleL = norm(lerp3(poleChargeL, poleBurstL, k));
    } else if (f <= 22) {
      // 爆发气浪余震保持
      const k = (f - 18) / 4;
      const shake = (f === 19 ? 1 : f === 20 ? -0.5 : 0);
      hipDrop = lerp(0.004, -0.010, k);
      hipShiftZ = lerp(0.025, 0.016, k);
      torsoPitch = lerp(-0.22, -0.16, k) - 0.02 * shake;
      headPitch = lerp(-0.36, -0.28, k);
      WR = { x: burstR.x - 0.008 * shake, y: burstR.y + 0.008 * shake, z: burstR.z };
      WL = { x: burstL.x + 0.008 * shake, y: burstL.y + 0.008 * shake, z: burstL.z };
      poleR = poleBurstR;
      poleL = poleBurstL;
    } else {
      // 沉稳收势归位 rest
      const k = easeInOut((f - 22) / (F - 22));
      hipDrop = lerp(-0.010, 0, k);
      hipShiftZ = lerp(0.016, 0, k);
      torsoPitch = lerp(-0.16, 0, k);
      headPitch = lerp(-0.28, 0, k);
      WR = lerp3(burstR, REST_WR, k);
      WL = lerp3(burstL, REST_WL, k);
      poleR = norm(lerp3(poleBurstR, REST_POLE_R, k));
      poleL = norm(lerp3(poleBurstL, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.042 * stance, y: 0, z: 0.024 * stance },
      footOffsetR: { x: -0.042 * stance, y: 0, z: -0.020 * stance },
      torsoPitch,
      torsoRoll,
      headPitch,
      headKeepForward: 0.90
    });
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 4) sword-three-combo — 单手剑三连斩（30 帧）
// ============================================================================
function buildSwordThreeCombo() {
  const F = 30;
  const frames = [];

  const wind1R = { x: -0.26, y: 0.22, z: -0.02 };   // 第一斩高右起手
  const end1R = { x: 0.18, y: -0.07, z: 0.17 };     // 第一斩斜劈落点（左下）
  const end2R = { x: -0.27, y: 0.16, z: 0.04 };     // 第二斩反手挑斩落点（右上）
  const high3R = { x: -0.04, y: 0.32, z: -0.02 };   // 第三斩过顶蓄力
  const fin3R = { x: 0.08, y: -0.12, z: 0.25 };     // 第三斩突刺纵劈终结

  const balFwdL = { x: 0.16, y: 0.05, z: 0.17 };
  const balBackL = { x: 0.24, y: 0.02, z: -0.08 };
  const balHighL = { x: 0.22, y: 0.11, z: 0.06 };
  const balFinL = { x: 0.26, y: 0.02, z: -0.11 };

  const poleSlashR = norm({ x: -0.84, y: -0.32, z: -0.44 });
  const poleHighR = norm({ x: -0.80, y: 0.26, z: 0.32 });
  const poleFinR = norm({ x: -0.84, y: -0.45, z: -0.28 });
  const poleBalL = norm({ x: 0.84, y: -0.42, z: -0.34 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let stance = 0;
    if (f <= 4) stance = easeInOut(f / 4);
    else if (f <= 24) stance = 1;
    else stance = 1 - easeInOut((f - 24) / (F - 24));

    let torsoYaw = 0, torsoPitch = 0, hipDrop = -0.036 * stance, hipShiftZ = 0;
    let WR, WL, poleR = poleSlashR, poleL = poleBalL;

    if (f <= 4) {
      // 起手引剑蓄势
      const k = easeInOut(f / 4);
      torsoYaw = lerp(0, -0.45, k);
      torsoPitch = lerp(0, 0.10, k);
      WR = lerp3(REST_WR, wind1R, k);
      WL = lerp3(REST_WL, balFwdL, k);
      poleR = norm(lerp3(REST_POLE_R, poleSlashR, k));
      poleL = norm(lerp3(REST_POLE_L, poleBalL, k));
    } else if (f <= 9) {
      // 第一斩：右上至左下斜斩
      const k = easeOutCubic((f - 4) / 5);
      torsoYaw = lerp(-0.45, 0.42, k);
      torsoPitch = lerp(0.10, 0.20, k);
      hipDrop = lerp(-0.036, -0.048, k);
      hipShiftZ = lerp(0, 0.030, k);
      WR = quadBezier3(wind1R, { x: -0.02, y: 0.13, z: 0.30 }, end1R, k);
      WL = lerp3(balFwdL, balBackL, k);
    } else if (f <= 14) {
      // 第二斩：左下反手横扫右上
      const k = easeOutCubic((f - 9) / 5);
      torsoYaw = lerp(0.42, -0.52, k);
      torsoPitch = lerp(0.20, 0.06, k);
      hipDrop = lerp(-0.048, -0.034, k);
      hipShiftZ = lerp(0.030, 0.015, k);
      WR = quadBezier3(end1R, { x: 0.03, y: 0.05, z: 0.31 }, end2R, k);
      WL = lerp3(balBackL, balFwdL, k);
    } else if (f <= 18) {
      // 第三斩蓄势：旋身提剑过顶
      const k = easeInOut((f - 14) / 4);
      torsoYaw = lerp(-0.52, -0.34, k);
      torsoPitch = lerp(0.06, -0.18, k);
      hipDrop = lerp(-0.034, -0.012, k);
      hipShiftZ = lerp(0.015, -0.015, k);
      WR = quadBezier3(end2R, { x: -0.20, y: 0.30, z: -0.06 }, high3R, k);
      WL = lerp3(balFwdL, balHighL, k);
      poleR = norm(lerp3(poleSlashR, poleHighR, k));
    } else if (f <= 22) {
      // 第三斩：前踏爆发纵劈终结
      const k = easeInQuad((f - 18) / 4);
      torsoYaw = lerp(-0.34, 0.36, k);
      torsoPitch = lerp(-0.18, 0.32, k);
      hipDrop = lerp(-0.012, -0.064, k);
      hipShiftZ = lerp(-0.015, 0.054, k);
      WR = quadBezier3(high3R, { x: 0.02, y: 0.23, z: 0.32 }, fin3R, k);
      WL = lerp3(balHighL, balFinL, k);
      poleR = norm(lerp3(poleHighR, poleFinR, k));
    } else if (f <= 24) {
      // 终结定格（微弱反震）
      const shake = f === 23 ? 0.012 : 0;
      torsoYaw = 0.36;
      torsoPitch = 0.32 - shake * 1.2;
      hipDrop = -0.064 + shake * 0.4;
      hipShiftZ = 0.054;
      WR = { x: fin3R.x, y: fin3R.y + shake, z: fin3R.z };
      WL = balFinL;
      poleR = poleFinR;
    } else {
      // 收剑平滑归位 rest
      const k = easeInOut((f - 24) / (F - 24));
      torsoYaw = lerp(0.36, 0, k);
      torsoPitch = lerp(0.32, 0, k);
      hipDrop = lerp(-0.064, 0, k);
      hipShiftZ = lerp(0.054, 0, k);
      WR = lerp3(fin3R, REST_WR, k);
      WL = lerp3(balFinL, REST_WL, k);
      poleR = norm(lerp3(poleFinR, REST_POLE_R, k));
      poleL = norm(lerp3(poleBalL, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipYaw: torsoYaw * 0.45,
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.024 * stance, y: 0, z: 0.052 * stance },
      footOffsetR: { x: -0.024 * stance, y: 0, z: -0.044 * stance },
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
// 5) hammer-ground-slam — 双手重锤砸地（28 帧）
// ============================================================================
function buildHammerGroundSlam() {
  const F = 28;
  const frames = [];

  const pTop = { x: -0.02, y: 0.32, z: -0.06 };
  const pArc = { x: 0.00, y: 0.25, z: 0.31 };
  const pSlam = { x: 0.01, y: -0.21, z: 0.24 };

  const poleHighR = norm({ x: -0.84, y: 0.28, z: 0.32 });
  const poleHighL = norm({ x: 0.84, y: 0.28, z: 0.32 });
  const poleSlamR = norm({ x: -0.86, y: -0.36, z: -0.30 });
  const poleSlamL = norm({ x: 0.86, y: -0.36, z: -0.30 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let stance = 0;
    if (f <= 5) stance = easeInOut(f / 5);
    else if (f <= 21) stance = 1;
    else stance = 1 - easeInOut((f - 21) / (F - 21));

    let torsoYaw = 0, torsoPitch = 0, hipDrop = 0, hipShiftZ = 0;
    let footY = 0;
    let WR, WL, poleR, poleL;

    if (f <= 7) {
      // 双手沉重举锤过顶蓄力
      const k = easeInOut(f / 7);
      torsoYaw = lerp(0, -0.18, k);
      torsoPitch = lerp(0, -0.24, k);
      hipDrop = lerp(0, -0.032, k);
      hipShiftZ = lerp(0, -0.026, k);
      const grip = lerp3({ x: 0, y: -0.12, z: 0.10 }, pTop, k);
      WR = lerp3(REST_WR, { x: grip.x - 0.024, y: grip.y + 0.022, z: grip.z }, k);
      WL = lerp3(REST_WL, { x: grip.x + 0.024, y: grip.y - 0.022, z: grip.z + 0.012 }, k);
      poleR = norm(lerp3(REST_POLE_R, poleHighR, k));
      poleL = norm(lerp3(REST_POLE_L, poleHighL, k));
    } else if (f <= 12) {
      // 小跳腾空后仰，将重锤高举至顶点
      const t = (f - 7) / 5;
      const hop = Math.sin(t * Math.PI);
      torsoYaw = -0.18;
      torsoPitch = -0.24 - 0.08 * hop;
      hipDrop = -0.032 + 0.085 * hop;
      hipShiftZ = lerp(-0.026, -0.010, t);
      footY = 0.056 * hop;
      const grip = { x: pTop.x, y: pTop.y + 0.065 * hop, z: pTop.z - 0.015 * hop };
      WR = { x: grip.x - 0.024, y: grip.y + 0.022, z: grip.z };
      WL = { x: grip.x + 0.024, y: grip.y - 0.022, z: grip.z + 0.012 };
      poleR = poleHighR;
      poleL = poleHighL;
    } else if (f <= 16) {
      // 雷霆万钧向下砸地 + 深蹲冲击
      const k = easeInQuad((f - 12) / 4);
      torsoYaw = lerp(-0.18, 0.08, k);
      torsoPitch = lerp(-0.24, 0.42, k);
      hipDrop = lerp(-0.032, -0.092, k);
      hipShiftZ = lerp(-0.010, 0.044, k);
      const grip = quadBezier3(pTop, pArc, pSlam, k);
      WR = { x: grip.x - 0.022, y: grip.y + 0.018, z: grip.z };
      WL = { x: grip.x + 0.022, y: grip.y - 0.018, z: grip.z - 0.012 };
      poleR = norm(lerp3(poleHighR, poleSlamR, k));
      poleL = norm(lerp3(poleHighL, poleSlamL, k));
    } else if (f <= 21) {
      // 深蹲砸地反震停顿
      const recoil = f === 17 ? 1.0 : f === 18 ? -0.45 : f === 19 ? 0.2 : 0;
      torsoYaw = 0.08;
      torsoPitch = 0.42 - 0.06 * recoil;
      hipDrop = -0.092 + 0.014 * recoil;
      hipShiftZ = 0.044;
      WR = { x: pSlam.x - 0.022, y: pSlam.y + 0.018 + 0.022 * recoil, z: pSlam.z };
      WL = { x: pSlam.x + 0.022, y: pSlam.y - 0.018 + 0.022 * recoil, z: pSlam.z - 0.012 };
      poleR = poleSlamR;
      poleL = poleSlamL;
    } else {
      // 沉重起身收锤归位 rest
      const k = easeInOut((f - 21) / (F - 21));
      torsoYaw = lerp(0.08, 0, k);
      torsoPitch = lerp(0.42, 0, k);
      hipDrop = lerp(-0.092, 0, k);
      hipShiftZ = lerp(0.044, 0, k);
      WR = lerp3({ x: pSlam.x - 0.022, y: pSlam.y + 0.018, z: pSlam.z }, REST_WR, k);
      WL = lerp3({ x: pSlam.x + 0.022, y: pSlam.y - 0.018, z: pSlam.z - 0.012 }, REST_WL, k);
      poleR = norm(lerp3(poleSlamR, REST_POLE_R, k));
      poleL = norm(lerp3(poleSlamL, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipYaw: torsoYaw * 0.40,
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.036 * stance, y: footY, z: 0.034 * stance },
      footOffsetR: { x: -0.036 * stance, y: footY, z: -0.030 * stance },
      torsoYaw,
      torsoPitch,
      headKeepForward: 0.90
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
  if (hasNaN || maxArmErr > 0.01 || maxLegErr > 0.01 || loopErr >= 0.25) {
    throw new Error(`Validation failed for ${id}`);
  }
}

const MOTIONS = [
  ["heal-pray", "Heal Pray", buildHealPray()],
  ["backstep-dodge", "Backstep Dodge", buildBackstepDodge()],
  ["limit-break-charge", "Limit Break Charge", buildLimitBreakCharge()],
  ["sword-three-combo", "Sword 3-Hit Combo", buildSwordThreeCombo()],
  ["hammer-ground-slam", "Hammer Ground Slam", buildHammerGroundSlam()]
];

for (const [id, _label, frames] of MOTIONS) {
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
}
console.log(`Generated ${MOTIONS.length} motions × ${DIRS.length} directions (${MOTIONS.length * DIRS.length} files).`);
