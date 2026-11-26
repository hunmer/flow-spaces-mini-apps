// synth-jrpg-battle.mjs — JRPG 战斗状态动作包（6 套）：
//   1) guard-hold   （Guard Hold，20 帧，无缝循环）
//   2) spell-chant  （Spell Chant，24 帧，无缝循环）
//   3) low-hp-idle  （Low-HP Idle，24 帧，无缝循环）
//   4) status-dizzy （Dizzy Stunned，24 帧，无缝循环）
//   5) use-item     （Use Item，24 帧，无缝循环）
//   6) defeat-kneel （Defeat Kneel，24 帧，无缝循环）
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
  hipYaw = 0, hipDrop = 0, hipShiftX = 0, hipShiftZ = 0,
  footOffsetL = { x: 0, z: 0 }, footOffsetR = { x: 0, z: 0 },
  torsoYaw = 0, torsoPitch = 0, torsoRoll = 0,
  headKeepForward = 0.90, headPitch = 0, headRoll = 0, headYaw = 0
}) {
  const hipR0 = rotAxis(sub(rest[IDX["RIGHT HIP"]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw);
  const hipL0 = rotAxis(sub(rest[IDX["LEFT HIP"]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw);
  const hipR = { x: HIP_C.x + hipR0.x + hipShiftX, y: HIP_C.y + hipR0.y + hipDrop, z: HIP_C.z + hipR0.z + hipShiftZ };
  const hipL = { x: HIP_C.x + hipL0.x + hipShiftX, y: HIP_C.y + hipL0.y + hipDrop, z: HIP_C.z + hipL0.z + hipShiftZ };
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
    v = rotAxis(v, { x: 0, y: 1, z: 0 }, -torsoYaw * headKeepForward + headYaw);
    v = rotAxis(v, { x: 1, y: 0, z: 0 }, headPitch - torsoPitch * 0.45);
    if (headRoll !== 0) v = rotAxis(v, { x: 0, y: 0, z: 1 }, headRoll);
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
// 1) guard-hold — 防御架势（20 帧，无缝循环）
// ============================================================================
function buildGuardHold() {
  const F = 20;
  const frames = [];
  const poleR = norm({ x: -0.78, y: -0.58, z: 0.22 });
  const poleL = norm({ x: 0.78, y: -0.58, z: 0.22 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));
    const ph = (f / F) * Math.PI * 2;
    const breath = Math.sin(ph);
    const tension = Math.cos(ph);

    applyBody(fr, {
      hipYaw: -0.18,
      hipDrop: -0.058 + 0.005 * breath,
      hipShiftZ: -0.016 + 0.003 * breath,
      footOffsetL: { x: 0.032, z: 0.048 },
      footOffsetR: { x: -0.032, z: -0.045 },
      torsoYaw: -0.26 + 0.018 * breath,
      torsoPitch: 0.20 + 0.018 * breath,
      torsoRoll: 0.012 * tension,
      headKeepForward: 0.92,
      headPitch: 0.06 - 0.012 * breath
    });

    // 双臂胸前交叉高举格挡（带克制呼吸起伏与绷紧感）
    const WR = {
      x: 0.050 + 0.004 * breath,
      y: 0.132 + 0.008 * breath,
      z: 0.205 + 0.005 * tension
    };
    const WL = {
      x: -0.052 - 0.004 * breath,
      y: 0.102 + 0.008 * breath,
      z: 0.225 + 0.005 * tension
    };
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 2) spell-chant — 咏唱蓄能（24 帧，无缝循环）
// ============================================================================
function buildSpellChant() {
  const F = 24;
  const frames = [];
  const poleR = norm({ x: -0.82, y: -0.52, z: -0.18 });
  const poleL = norm({ x: 0.82, y: -0.52, z: -0.18 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));
    const ph = (f / F) * Math.PI * 2;
    const sway = Math.sin(ph);
    const pulse = Math.sin(ph * 2);
    const pulseC = Math.cos(ph * 2);

    applyBody(fr, {
      hipYaw: 0.03 * sway,
      hipDrop: -0.018 + 0.006 * pulseC,
      hipShiftX: 0.012 * sway,
      hipShiftZ: -0.005 + 0.004 * Math.cos(ph),
      footOffsetL: { x: 0.014, z: 0.018 },
      footOffsetR: { x: -0.014, z: -0.018 },
      torsoYaw: 0.055 * sway,
      torsoPitch: -0.06 + 0.020 * pulse,
      torsoRoll: 0.042 * sway,
      headKeepForward: 0.85,
      headPitch: -0.14 - 0.025 * pulse,
      headRoll: -0.025 * sway
    });

    // 双手胸前合拢/托球咏唱，随魔力律动轻幅起伏
    const cx = 0.015 * sway;
    const cy = 0.058 + 0.012 * pulse;
    const cz = 0.195 + 0.008 * pulseC;
    const WR = { x: cx - 0.028, y: cy + 0.006, z: cz };
    const WL = { x: cx + 0.028, y: cy - 0.006, z: cz + 0.005 };
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 3) low-hp-idle — 残血喘息（24 帧，无缝循环）
// ============================================================================
function buildLowHpIdle() {
  const F = 24;
  const frames = [];
  const poleR = norm({ x: -0.80, y: -0.22, z: -0.55 });
  const poleL = norm({ x: 0.80, y: -0.22, z: -0.55 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));
    const ph = (f / F) * Math.PI * 2;
    const breath = Math.sin(ph);
    const pant = Math.sin(ph - 0.4);

    applyBody(fr, {
      hipYaw: 0.02 * Math.cos(ph),
      hipDrop: -0.078 + 0.010 * breath,
      hipShiftZ: -0.025 + 0.005 * breath,
      footOffsetL: { x: 0.026, z: 0.020 },
      footOffsetR: { x: -0.026, z: -0.016 },
      torsoYaw: 0.03 * Math.cos(ph),
      torsoPitch: 0.42 - 0.060 * breath,
      torsoRoll: 0.028 * Math.sin(ph),
      headKeepForward: 0.88,
      headPitch: 0.22 - 0.045 * pant
    });

    // 双手扶在膝盖/大腿附近支撑，随沉重喘息轻微上下起伏
    const WR = { x: -0.142, y: -0.232 + 0.009 * breath, z: 0.115 + 0.006 * breath };
    const WL = { x: 0.142, y: -0.232 + 0.009 * breath, z: 0.115 + 0.006 * breath };
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 4) status-dizzy — 眩晕晃动（24 帧，无缝循环）
// ============================================================================
function buildStatusDizzy() {
  const F = 24;
  const frames = [];
  const poleR = norm({ x: -0.82, y: -0.35, z: 0.45 });
  const poleL = norm({ x: 0.72, y: -0.55, z: -0.42 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));
    const ph = (f / F) * Math.PI * 2;

    applyBody(fr, {
      hipYaw: 0.06 * Math.sin(ph),
      hipDrop: -0.038 + 0.008 * Math.sin(ph * 2),
      hipShiftX: 0.028 * Math.sin(ph),
      hipShiftZ: 0.022 * Math.cos(ph),
      footOffsetL: { x: 0.028, z: 0.016 },
      footOffsetR: { x: -0.028, z: -0.016 },
      torsoYaw: 0.09 * Math.sin(ph + 0.5),
      torsoPitch: 0.11 + 0.08 * Math.cos(ph - 0.35),
      torsoRoll: 0.12 * Math.sin(ph - 0.35),
      headKeepForward: 0.60,
      headPitch: 0.08 + 0.10 * Math.sin(ph - 0.8),
      headRoll: 0.14 * Math.cos(ph - 0.6),
      headYaw: 0.12 * Math.sin(ph + 0.3)
    });

    // 右手抬起抚额/太阳穴，左手下垂微晃维持平衡
    const temple = fr[IDX["RIGHT EYE"]];
    const WR = {
      x: temple.x - 0.052,
      y: temple.y - 0.008,
      z: temple.z + 0.026
    };
    const WL = {
      x: 0.25 + 0.032 * Math.sin(ph - 0.8),
      y: -0.14 + 0.018 * Math.cos(ph),
      z: 0.055 + 0.028 * Math.cos(ph - 0.8)
    };
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 5) use-item — 使用道具（24 帧，无缝循环）
// ============================================================================
function buildUseItem() {
  const F = 24;
  const frames = [];

  const pPouchR = { x: -0.175, y: -0.145, z: 0.065 };  // 伸手摸腰包
  const pRaiseR = { x: -0.110, y: 0.260, z: 0.140 };   // 高举药水/道具
  const pPresentR = { x: -0.040, y: 0.155, z: 0.295 }; // 向前抛举/展示
  const pLeftSteady = { x: 0.205, y: -0.055, z: 0.095 };
  const pLeftOpen = { x: 0.235, y: -0.015, z: 0.075 };

  const polePouchR = norm({ x: -0.82, y: -0.30, z: -0.48 });
  const poleRaiseR = norm({ x: -0.78, y: -0.35, z: 0.52 });
  const polePresentR = norm({ x: -0.80, y: -0.45, z: -0.35 });
  const poleSteadyL = norm({ x: 0.72, y: -0.58, z: -0.38 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let stance = 0;
    if (f <= 4) stance = easeInOut(f / 4);
    else if (f <= 18) stance = 1;
    else stance = 1 - easeInOut((f - 18) / (F - 18));

    let torsoYaw = 0, torsoPitch = 0, headPitch = 0, hipDrop = -0.020 * stance, hipShiftZ = 0;
    let WR, WL, poleR, poleL;

    if (f <= 5) {
      // 伸手探向右侧腰包取道具
      const k = easeInOut(f / 5);
      torsoYaw = lerp(0, -0.24, k);
      torsoPitch = lerp(0, 0.12, k);
      headPitch = lerp(0, 0.10, k);
      hipDrop = lerp(0, -0.024, k);
      WR = lerp3(REST_WR, pPouchR, k);
      WL = lerp3(REST_WL, pLeftSteady, k);
      poleR = norm(lerp3(REST_POLE_R, polePouchR, k));
      poleL = norm(lerp3(REST_POLE_L, poleSteadyL, k));
    } else if (f <= 11) {
      // 右手顺势高举药水/道具
      const k = easeInOut((f - 5) / 6);
      torsoYaw = lerp(-0.24, 0.06, k);
      torsoPitch = lerp(0.12, -0.08, k);
      headPitch = lerp(0.10, -0.12, k);
      hipDrop = lerp(-0.024, -0.012, k);
      WR = quadBezier3(pPouchR, { x: -0.22, y: 0.08, z: 0.13 }, pRaiseR, k);
      WL = lerp3(pLeftSteady, pLeftOpen, k);
      poleR = norm(lerp3(polePouchR, poleRaiseR, k));
      poleL = poleSteadyL;
    } else if (f <= 15) {
      // 向前干脆抛举/展示使用
      const k = easeOutCubic((f - 11) / 4);
      torsoYaw = lerp(0.06, 0.20, k);
      torsoPitch = lerp(-0.08, 0.12, k);
      headPitch = lerp(-0.12, 0.02, k);
      hipDrop = lerp(-0.012, -0.032, k);
      hipShiftZ = lerp(0, 0.024, k);
      WR = quadBezier3(pRaiseR, { x: -0.07, y: 0.28, z: 0.25 }, pPresentR, k);
      WL = pLeftOpen;
      poleR = norm(lerp3(poleRaiseR, polePresentR, k));
      poleL = poleSteadyL;
    } else if (f <= 18) {
      // 短暂展示余势
      const k = (f - 15) / 3;
      torsoYaw = lerp(0.20, 0.14, k);
      torsoPitch = lerp(0.12, 0.08, k);
      headPitch = 0.02;
      hipDrop = lerp(-0.032, -0.024, k);
      hipShiftZ = lerp(0.024, 0.016, k);
      WR = { x: pPresentR.x, y: pPresentR.y + 0.008 * Math.sin(k * Math.PI), z: pPresentR.z };
      WL = pLeftOpen;
      poleR = polePresentR;
      poleL = poleSteadyL;
    } else {
      // 平滑回落至 rest
      const k = easeInOut((f - 18) / (F - 18));
      torsoYaw = lerp(0.14, 0, k);
      torsoPitch = lerp(0.08, 0, k);
      headPitch = lerp(0.02, 0, k);
      hipDrop = lerp(-0.024, 0, k);
      hipShiftZ = lerp(0.016, 0, k);
      WR = lerp3(pPresentR, REST_WR, k);
      WL = lerp3(pLeftOpen, REST_WL, k);
      poleR = norm(lerp3(polePresentR, REST_POLE_R, k));
      poleL = norm(lerp3(poleSteadyL, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipYaw: torsoYaw * 0.40,
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.016 * stance, z: 0.030 * stance },
      footOffsetR: { x: -0.016 * stance, z: -0.025 * stance },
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
// 6) defeat-kneel — 战败跪地（24 帧，无缝循环）
// ============================================================================
function buildDefeatKneel() {
  const F = 24;
  const frames = [];

  const stagR = { x: -0.29, y: -0.04, z: 0.08 };
  const stagL = { x: 0.28, y: -0.06, z: 0.06 };
  const kneelR = { x: -0.155, y: -0.325, z: 0.145 };
  const kneelL = { x: 0.155, y: -0.325, z: 0.145 };

  const poleStagR = norm({ x: -0.82, y: -0.42, z: -0.38 });
  const poleStagL = norm({ x: 0.82, y: -0.42, z: -0.38 });
  const poleKneelR = norm({ x: -0.80, y: -0.25, z: -0.55 });
  const poleKneelL = norm({ x: 0.80, y: -0.25, z: -0.55 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let stance = 0;
    if (f <= 4) stance = easeInOut(f / 4);
    else if (f <= 16) stance = 1;
    else stance = 1 - easeInOut((f - 16) / (F - 16));

    let hipDrop = 0, hipShiftX = 0, hipShiftZ = 0;
    let torsoYaw = 0, torsoPitch = 0, torsoRoll = 0, headPitch = 0;
    let WR, WL, poleR, poleL;

    if (f <= 4) {
      // 受创踉跄后仰失衡
      const k = easeInOut(f / 4);
      hipDrop = lerp(0, -0.028, k);
      hipShiftX = lerp(0, -0.018, k);
      hipShiftZ = lerp(0, -0.032, k);
      torsoYaw = lerp(0, -0.12, k);
      torsoPitch = lerp(0, -0.09, k);
      torsoRoll = lerp(0, -0.08, k);
      headPitch = lerp(0, -0.06, k);
      WR = lerp3(REST_WR, stagR, k);
      WL = lerp3(REST_WL, stagL, k);
      poleR = norm(lerp3(REST_POLE_R, poleStagR, k));
      poleL = norm(lerp3(REST_POLE_L, poleStagL, k));
    } else if (f <= 11) {
      // 无力跪倒/深蹲低头，双臂垂落
      const k = easeInOut((f - 4) / 7);
      hipDrop = lerp(-0.028, -0.145, k);
      hipShiftX = lerp(-0.018, 0, k);
      hipShiftZ = lerp(-0.032, -0.012, k);
      torsoYaw = lerp(-0.12, 0.04, k);
      torsoPitch = lerp(-0.09, 0.44, k);
      torsoRoll = lerp(-0.08, 0.03, k);
      headPitch = lerp(-0.06, 0.32, k);
      WR = lerp3(stagR, kneelR, k);
      WL = lerp3(stagL, kneelL, k);
      poleR = norm(lerp3(poleStagR, poleKneelR, k));
      poleL = norm(lerp3(poleStagL, poleKneelL, k));
    } else if (f <= 16) {
      // 战败跪姿短暂停留（带微弱脱力沉肩呼吸）
      const k = (f - 11) / 5;
      const slump = Math.sin(k * Math.PI);
      hipDrop = -0.145 - 0.006 * slump;
      hipShiftZ = -0.012;
      torsoYaw = 0.04;
      torsoPitch = 0.44 + 0.03 * slump;
      torsoRoll = 0.03;
      headPitch = 0.32 + 0.03 * slump;
      WR = { x: kneelR.x, y: kneelR.y - 0.005 * slump, z: kneelR.z };
      WL = { x: kneelL.x, y: kneelL.y - 0.005 * slump, z: kneelL.z };
      poleR = poleKneelR;
      poleL = poleKneelL;
    } else {
      // 平滑起身恢复至 rest
      const k = easeInOut((f - 16) / (F - 16));
      hipDrop = lerp(-0.145, 0, k);
      hipShiftZ = lerp(-0.012, 0, k);
      torsoYaw = lerp(0.04, 0, k);
      torsoPitch = lerp(0.44, 0, k);
      torsoRoll = lerp(0.03, 0, k);
      headPitch = lerp(0.32, 0, k);
      WR = lerp3(kneelR, REST_WR, k);
      WL = lerp3(kneelL, REST_WL, k);
      poleR = norm(lerp3(poleKneelR, REST_POLE_R, k));
      poleL = norm(lerp3(poleKneelL, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipYaw: torsoYaw * 0.40,
      hipDrop,
      hipShiftX,
      hipShiftZ,
      footOffsetL: { x: 0.026 * stance, z: 0.042 * stance },
      footOffsetR: { x: -0.026 * stance, z: -0.052 * stance },
      torsoYaw,
      torsoPitch,
      torsoRoll,
      headKeepForward: 0.85,
      headPitch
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
  ["guard-hold", "Guard Hold", buildGuardHold()],
  ["spell-chant", "Spell Chant", buildSpellChant()],
  ["low-hp-idle", "Low-HP Idle", buildLowHpIdle()],
  ["status-dizzy", "Dizzy Stunned", buildStatusDizzy()],
  ["use-item", "Use Item", buildUseItem()],
  ["defeat-kneel", "Defeat Kneel", buildDefeatKneel()]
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

console.log(`Generated ${MOTIONS.length} JRPG battle-state motions x ${DIRS.length} dirs (${MOTIONS.length * DIRS.length} files).`);
