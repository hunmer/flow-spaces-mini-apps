// synth-jrpg-emotes.mjs — JRPG 剧情对话表情动作包（5 套 × 8 方向）：
//   1) nod-yes（点头肯定，16 帧）
//   2) shock-surprised（震惊后仰，22 帧）
//   3) shrug-helpless（无奈耸肩摊手，24 帧）
//   4) clap-applause（鼓掌喝彩，24 帧）
//   5) point-forward（自信前指，24 帧）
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
const pulse = (f, start, end) => {
  if (f <= start || f >= end) return 0;
  return 0.5 * (1 - Math.cos((2 * Math.PI * (f - start)) / (end - start)));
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
  footLiftL = 0, footLiftR = 0,
  torsoYaw = 0, torsoPitch = 0, torsoRoll = 0,
  shoulderLift = 0,
  headKeepForward = 0.90, headPitch = 0, headRoll = 0
}) {
  const hipR0 = rotAxis(sub(rest[IDX["RIGHT HIP"]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw);
  const hipL0 = rotAxis(sub(rest[IDX["LEFT HIP"]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw);
  const hipR = { x: HIP_C.x + hipR0.x, y: HIP_C.y + hipR0.y + hipDrop, z: HIP_C.z + hipR0.z + hipShiftZ };
  const hipL = { x: HIP_C.x + hipL0.x, y: HIP_C.y + hipL0.y + hipDrop, z: HIP_C.z + hipL0.z + hipShiftZ };
  setJ(fr, "RIGHT HIP", hipR);
  setJ(fr, "LEFT HIP", hipL);

  const footR = { x: REST_FOOT_R.x + footOffsetR.x, y: REST_FOOT_R.y + footLiftR, z: REST_FOOT_R.z + footOffsetR.z };
  const footL = { x: REST_FOOT_L.x + footOffsetL.x, y: REST_FOOT_L.y + footLiftL, z: REST_FOOT_L.z + footOffsetL.z };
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
    const p = add(curHipC, v);
    if (shoulderLift !== 0 && (l === "RIGHT SHOULDER" || l === "LEFT SHOULDER")) {
      p.y += shoulderLift;
    }
    setJ(fr, l, p);
  }
  const curNeck = fr[IDX["NECK"]];
  for (const l of HEAD) {
    let v = sub(fr[IDX[l]], curNeck);
    v = rotAxis(v, { x: 0, y: 1, z: 0 }, -torsoYaw * headKeepForward);
    v = rotAxis(v, { x: 1, y: 0, z: 0 }, headPitch - torsoPitch * 0.45);
    if (headRoll !== 0) {
      v = rotAxis(v, { x: 0, y: 0, z: 1 }, headRoll);
    }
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
// 1) nod-yes — 点头肯定（16 帧）
// ============================================================================
function buildNodYes() {
  const F = 16;
  const frames = [];

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));
    // 两次清晰肯定点头（绕颈部 X 轴）+ 柔和友好躯干联动，首尾归 rest
    const nod1 = pulse(f, 0, 7);
    const nod2 = pulse(f, 7, 15);
    const nodTotal = nod1 * 1.0 + nod2 * 0.92;

    const torsoPitch = 0.065 * nodTotal;
    const headPitch = 0.46 * nodTotal;
    const hipDrop = -0.008 * nodTotal;
    const hipShiftZ = 0.005 * nodTotal;

    applyBody(fr, {
      hipDrop,
      hipShiftZ,
      torsoPitch,
      headPitch
    });

    // 双臂随躯干轻微自然摆动，不抢头部主动作
    const WR = {
      x: REST_WR.x + 0.012 * nodTotal,
      y: REST_WR.y + 0.010 * nodTotal,
      z: REST_WR.z + 0.022 * nodTotal
    };
    const WL = {
      x: REST_WL.x - 0.012 * nodTotal,
      y: REST_WL.y + 0.010 * nodTotal,
      z: REST_WL.z + 0.022 * nodTotal
    };
    applyArms(fr, WR, WL, REST_POLE_R, REST_POLE_L);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 2) shock-surprised — 震惊后仰（22 帧）
// ============================================================================
function buildShockSurprised() {
  const F = 22;
  const frames = [];

  const shockWR = { x: -0.105, y: 0.145, z: 0.155 };
  const shockWL = { x: 0.105, y: 0.145, z: 0.155 };
  const shockPoleR = norm({ x: -0.76, y: -0.58, z: -0.22 });
  const shockPoleL = norm({ x: 0.76, y: -0.58, z: -0.22 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let recoil = 0;
    let hop = 0;
    let landBounce = 0;
    let shiver = 0;

    if (f <= 4) {
      // 突发惊吓：瞬间后仰 + 小跳离地 + 双手飞起护胸/掩面
      recoil = easeOutCubic(f / 4);
      hop = Math.sin((f / 5) * Math.PI);
    } else if (f <= 14) {
      // 落地微蹲稳住并保持惊愕姿态（带轻微颤抖）
      recoil = 1;
      if (f === 5) hop = Math.sin((5 / 5) * Math.PI); // 0
      if (f >= 5 && f <= 8) {
        landBounce = Math.sin(((f - 5) / 3) * Math.PI);
      }
      if (f >= 7 && f <= 13) {
        shiver = Math.sin((f - 7) * Math.PI) * 0.5;
      }
    } else {
      // 平滑回落至 rest
      recoil = 1 - easeInOut((f - 14) / (F - 1 - 14));
    }

    const hipDrop = 0.036 * hop - 0.022 * recoil * (1 - hop) - 0.014 * landBounce;
    const hipShiftZ = -0.042 * recoil;
    const torsoPitch = -0.21 * recoil + 0.025 * landBounce;
    const headPitch = -0.11 * recoil;
    const footLiftL = 0.042 * hop;
    const footLiftR = 0.048 * hop;

    applyBody(fr, {
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.024 * recoil, z: -0.032 * recoil },
      footOffsetR: { x: -0.024 * recoil, z: -0.052 * recoil },
      footLiftL,
      footLiftR,
      torsoPitch,
      headPitch
    });

    const targetWR = {
      x: shockWR.x - 0.006 * shiver,
      y: shockWR.y + 0.016 * hop + 0.007 * shiver,
      z: shockWR.z - 0.010 * landBounce
    };
    const targetWL = {
      x: shockWL.x + 0.006 * shiver,
      y: shockWL.y + 0.016 * hop - 0.007 * shiver,
      z: shockWL.z - 0.010 * landBounce
    };

    const WR = lerp3(REST_WR, targetWR, recoil);
    const WL = lerp3(REST_WL, targetWL, recoil);
    const poleR = norm(lerp3(REST_POLE_R, shockPoleR, recoil));
    const poleL = norm(lerp3(REST_POLE_L, shockPoleL, recoil));

    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 3) shrug-helpless — 无奈耸肩摊手（24 帧）
// ============================================================================
function buildShrugHelpless() {
  const F = 24;
  const frames = [];

  const shrugWR = { x: -0.34, y: 0.045, z: 0.13 };
  const shrugWL = { x: 0.34, y: 0.045, z: 0.13 };
  const shrugPoleR = norm({ x: -0.22, y: -0.92, z: -0.30 });
  const shrugPoleL = norm({ x: 0.22, y: -0.92, z: -0.30 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let shrug = 0;
    let holdWave = 0;

    if (f <= 6) {
      shrug = easeOutCubic(f / 6);
    } else if (f <= 16) {
      shrug = 1;
      holdWave = Math.sin(((f - 6) / 10) * Math.PI);
    } else {
      shrug = 1 - easeInOut((f - 16) / (F - 1 - 16));
    }

    const shoulderLift = 0.042 * shrug + 0.005 * holdWave;
    const headRoll = 0.24 * shrug + 0.03 * holdWave;
    const headPitch = -0.06 * shrug;
    const torsoRoll = 0.04 * shrug;
    const torsoPitch = -0.035 * shrug;
    const hipDrop = -0.012 * shrug;

    applyBody(fr, {
      hipDrop,
      torsoPitch,
      torsoRoll,
      shoulderLift,
      headPitch,
      headRoll
    });

    const targetWR = {
      x: shrugWR.x - 0.010 * holdWave,
      y: shrugWR.y + 0.014 * holdWave,
      z: shrugWR.z + 0.008 * holdWave
    };
    const targetWL = {
      x: shrugWL.x + 0.010 * holdWave,
      y: shrugWL.y + 0.014 * holdWave,
      z: shrugWL.z + 0.008 * holdWave
    };

    const WR = lerp3(REST_WR, targetWR, shrug);
    const WL = lerp3(REST_WL, targetWL, shrug);
    const poleR = norm(lerp3(REST_POLE_R, shrugPoleR, shrug));
    const poleL = norm(lerp3(REST_POLE_L, shrugPoleL, shrug));

    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 4) clap-applause — 鼓掌喝彩（24 帧）
// ============================================================================
function buildClapApplause() {
  const F = 24;
  const frames = [];

  const clapOpenR = { x: -0.115, y: 0.055, z: 0.195 };
  const clapOpenL = { x: 0.115, y: 0.055, z: 0.195 };
  const clapHitR = { x: -0.018, y: 0.075, z: 0.215 };
  const clapHitL = { x: 0.018, y: 0.065, z: 0.215 };
  const clapPoleR = norm({ x: -0.78, y: -0.58, z: -0.22 });
  const clapPoleL = norm({ x: 0.78, y: -0.58, z: -0.22 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let raise = 0;
    let clap = 0;

    if (f <= 4) {
      raise = easeInOut(f / 4);
    } else if (f <= 20) {
      raise = 1;
      // 16 帧内节奏感拍手 4 次（f=6, 10, 14, 18 合掌）
      const phase = ((f - 4) / 4) * Math.PI * 2;
      clap = Math.pow(0.5 * (1 - Math.cos(phase)), 0.85);
    } else {
      raise = 1 - easeInOut((f - 20) / (F - 1 - 20));
    }

    const hipDrop = -0.008 * raise - 0.015 * clap;
    const torsoPitch = 0.05 * raise + 0.035 * clap;
    const headPitch = 0.045 * clap;

    applyBody(fr, {
      hipDrop,
      torsoPitch,
      headPitch
    });

    const curClapR = lerp3(clapOpenR, clapHitR, clap);
    const curClapL = lerp3(clapOpenL, clapHitL, clap);
    const WR = lerp3(REST_WR, curClapR, raise);
    const WL = lerp3(REST_WL, curClapL, raise);
    const poleR = norm(lerp3(REST_POLE_R, clapPoleR, raise));
    const poleL = norm(lerp3(REST_POLE_L, clapPoleL, raise));

    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 5) point-forward — 自信前指（24 帧）
// ============================================================================
function buildPointForward() {
  const F = 24;
  const frames = [];

  const pointWR = { x: -0.135, y: 0.118, z: 0.355 }; // 右臂直指 +z 前方
  const hipWL = { x: 0.155, y: -0.135, z: 0.015 };   // 左手叉腰稳放左髋侧
  const pointPoleR = norm({ x: -0.60, y: -0.78, z: -0.15 });
  const hipPoleL = norm({ x: 0.92, y: -0.20, z: -0.32 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let pose = 0;
    let emphasis = 0;

    if (f <= 5) {
      pose = easeOutCubic(f / 5);
    } else if (f <= 17) {
      pose = 1;
      // 保持指认时的自信微幅强调
      emphasis = Math.sin(((f - 5) / 12) * Math.PI);
    } else {
      pose = 1 - easeInOut((f - 17) / (F - 1 - 17));
    }

    const torsoYaw = 0.22 * pose; // 正 yaw 使右肩自然前送
    const torsoPitch = 0.12 * pose + 0.02 * emphasis;
    const hipDrop = -0.018 * pose - 0.005 * emphasis;
    const hipShiftZ = 0.024 * pose + 0.005 * emphasis;

    applyBody(fr, {
      hipYaw: torsoYaw * 0.45,
      hipDrop,
      hipShiftZ,
      footOffsetR: { x: -0.015 * pose, z: 0.038 * pose },
      footOffsetL: { x: 0.018 * pose, z: -0.030 * pose },
      torsoYaw,
      torsoPitch,
      headKeepForward: 0.92,
      headPitch: 0.02 * pose
    });

    const targetWR = {
      x: pointWR.x,
      y: pointWR.y + 0.010 * emphasis,
      z: pointWR.z + 0.012 * emphasis
    };
    const WR = lerp3(REST_WR, targetWR, pose);
    const WL = lerp3(REST_WL, hipWL, pose);
    const poleR = norm(lerp3(REST_POLE_R, pointPoleR, pose));
    const poleL = norm(lerp3(REST_POLE_L, hipPoleL, pose));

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
  ["nod-yes", "Nod Yes", buildNodYes()],
  ["shock-surprised", "Shock Surprised", buildShockSurprised()],
  ["shrug-helpless", "Shrug Helpless", buildShrugHelpless()],
  ["clap-applause", "Clap Applause", buildClapApplause()],
  ["point-forward", "Point Forward", buildPointForward()]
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
