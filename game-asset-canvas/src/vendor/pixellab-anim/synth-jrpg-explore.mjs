// synth-jrpg-explore.mjs — JRPG 探索与城镇生活动作包（5 套）：
//   1) open-chest（开宝箱，28 帧）
//   2) climb-ladder（爬梯子，24 帧无缝循环）
//   3) pull-lever（拉机关拉杆，24 帧）
//   4) sit-rest（坐下休息，24 帧无缝循环）
//   5) mining-gather（挖矿采集，24 帧无缝循环）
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
  hipYaw = 0, hipDrop = 0, hipShiftX = 0, hipShiftZ = 0,
  footOffsetL = { x: 0, y: 0, z: 0 }, footOffsetR = { x: 0, y: 0, z: 0 },
  torsoYaw = 0, torsoPitch = 0, torsoRoll = 0,
  headKeepForward = 0.90, headPitch = 0, headYaw = 0,
  legPoleY = 0.08
}) {
  const hipR0 = rotAxis(sub(rest[IDX["RIGHT HIP"]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw);
  const hipL0 = rotAxis(sub(rest[IDX["LEFT HIP"]], HIP_C), { x: 0, y: 1, z: 0 }, hipYaw);
  const hipR = { x: HIP_C.x + hipR0.x + hipShiftX, y: HIP_C.y + hipR0.y + hipDrop, z: HIP_C.z + hipR0.z + hipShiftZ };
  const hipL = { x: HIP_C.x + hipL0.x + hipShiftX, y: HIP_C.y + hipL0.y + hipDrop, z: HIP_C.z + hipL0.z + hipShiftZ };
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
  const poleLegR = rotAxis(norm({ x: -0.22, y: legPoleY, z: 1 }), { x: 0, y: 1, z: 0 }, hipYaw * 0.6);
  const poleLegL = rotAxis(norm({ x: 0.22, y: legPoleY, z: 1 }), { x: 0, y: 1, z: 0 }, hipYaw * 0.6);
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
// 1) open-chest — 开宝箱（28 帧）
// ============================================================================
function buildOpenChest() {
  const F = 28;
  const frames = [];

  const reachR = { x: -0.11, y: -0.14, z: 0.24 };
  const reachL = { x: 0.11, y: -0.14, z: 0.24 };
  const liftMidR = { x: -0.13, y: 0.04, z: 0.28 };
  const liftMidL = { x: 0.13, y: 0.04, z: 0.28 };
  const lidOpenR = { x: -0.15, y: 0.15, z: 0.21 };
  const lidOpenL = { x: 0.15, y: 0.15, z: 0.21 };
  const surpriseR = { x: -0.21, y: 0.13, z: 0.15 };
  const surpriseL = { x: 0.21, y: 0.13, z: 0.15 };
  const presentR = { x: -0.14, y: 0.34, z: 0.13 };
  const presentL = { x: 0.14, y: 0.34, z: 0.13 };

  const poleDownR = norm({ x: -0.78, y: -0.35, z: -0.50 });
  const poleDownL = norm({ x: 0.78, y: -0.35, z: -0.50 });
  const poleUpR = norm({ x: -0.82, y: 0.15, z: 0.25 });
  const poleUpL = norm({ x: 0.82, y: 0.15, z: 0.25 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let stance = 0;
    if (f <= 5) stance = easeInOut(f / 5);
    else if (f <= 21) stance = 1;
    else stance = 1 - easeInOut((f - 21) / (F - 21));

    let hipDrop = 0, hipShiftZ = 0, torsoPitch = 0, headPitch = 0;
    let WR, WL, poleR, poleL;

    if (f <= 5) {
      // 弯腰微屈膝，双手伸向宝箱盖
      const k = easeInOut(f / 5);
      hipDrop = lerp(0, -0.072, k);
      hipShiftZ = lerp(0, 0.024, k);
      torsoPitch = lerp(0, 0.40, k);
      headPitch = lerp(0, 0.18, k);
      WR = lerp3(REST_WR, reachR, k);
      WL = lerp3(REST_WL, reachL, k);
      poleR = norm(lerp3(REST_POLE_R, poleDownR, k));
      poleL = norm(lerp3(REST_POLE_L, poleDownL, k));
    } else if (f <= 10) {
      // 双手掀开箱盖向上抬起
      const k = easeOutCubic((f - 5) / 5);
      hipDrop = lerp(-0.072, -0.032, k);
      hipShiftZ = lerp(0.024, -0.010, k);
      torsoPitch = lerp(0.40, 0.04, k);
      headPitch = lerp(0.18, -0.04, k);
      WR = quadBezier3(reachR, liftMidR, lidOpenR, k);
      WL = quadBezier3(reachL, liftMidL, lidOpenL, k);
      poleR = norm(lerp3(poleDownR, { x: -0.82, y: -0.42, z: -0.35 }, k));
      poleL = norm(lerp3(poleDownL, { x: 0.82, y: -0.42, z: -0.35 }, k));
    } else if (f <= 14) {
      // 惊喜停顿（微后仰，双手微张）
      const k = easeInOut((f - 10) / 4);
      hipDrop = lerp(-0.032, -0.022, k);
      hipShiftZ = lerp(-0.010, -0.022, k);
      torsoPitch = lerp(0.04, -0.10, k);
      headPitch = lerp(-0.04, -0.12, k);
      WR = lerp3(lidOpenR, surpriseR, k);
      WL = lerp3(lidOpenL, surpriseL, k);
      poleR = norm({ x: -0.82, y: -0.42, z: -0.35 });
      poleL = norm({ x: 0.82, y: -0.42, z: -0.35 });
    } else if (f <= 18) {
      // 欢呼高举双手展示宝物
      const k = easeOutCubic((f - 14) / 4);
      hipDrop = lerp(-0.022, -0.004, k);
      hipShiftZ = lerp(-0.022, 0.008, k);
      torsoPitch = lerp(-0.10, -0.12, k);
      headPitch = lerp(-0.12, -0.16, k);
      WR = quadBezier3(surpriseR, { x: -0.19, y: 0.26, z: 0.16 }, presentR, k);
      WL = quadBezier3(surpriseL, { x: 0.19, y: 0.26, z: 0.16 }, presentL, k);
      poleR = norm(lerp3({ x: -0.82, y: -0.42, z: -0.35 }, poleUpR, k));
      poleL = norm(lerp3({ x: 0.82, y: -0.42, z: -0.35 }, poleUpL, k));
    } else if (f <= 21) {
      // 高举展示保持（带轻快喜悦微振）
      const k = (f - 18) / 3;
      const joy = Math.sin(k * Math.PI);
      hipDrop = -0.004 + 0.006 * joy;
      hipShiftZ = 0.008;
      torsoPitch = -0.12 - 0.02 * joy;
      headPitch = -0.16;
      WR = { x: presentR.x, y: presentR.y + 0.014 * joy, z: presentR.z };
      WL = { x: presentL.x, y: presentL.y + 0.014 * joy, z: presentL.z };
      poleR = poleUpR;
      poleL = poleUpL;
    } else {
      // 平滑归位 rest
      const k = easeInOut((f - 21) / (F - 21));
      hipDrop = lerp(-0.004, 0, k);
      hipShiftZ = lerp(0.008, 0, k);
      torsoPitch = lerp(-0.12, 0, k);
      headPitch = lerp(-0.16, 0, k);
      WR = lerp3(presentR, REST_WR, k);
      WL = lerp3(presentL, REST_WL, k);
      poleR = norm(lerp3(poleUpR, REST_POLE_R, k));
      poleL = norm(lerp3(poleUpL, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.020 * stance, z: 0.026 * stance },
      footOffsetR: { x: -0.020 * stance, z: -0.022 * stance },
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
// 2) climb-ladder — 爬梯子（24 帧无缝循环）
// ============================================================================
function buildClimbLadder() {
  const F = 24;
  const frames = [];

  const poleR = norm({ x: -0.72, y: -0.55, z: -0.42 });
  const poleL = norm({ x: 0.72, y: -0.55, z: -0.42 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));
    // 相位偏移 π/2 使首尾帧处于换手顶点（速度趋近 0），保证循环接缝平滑
    const theta = (f / F) * Math.PI * 2 + Math.PI / 2;
    const phaseL = theta;
    const phaseR = theta + Math.PI;

    // 左手与右脚同相、右手与左脚同相（对侧交替攀爬）
    const handLY = 0.135 + 0.125 * Math.sin(phaseL);
    const handLZ = 0.185 - 0.025 * Math.cos(phaseL);
    const handRY = 0.135 + 0.125 * Math.sin(phaseR);
    const handRZ = 0.185 - 0.025 * Math.cos(phaseR);

    // 脚部踩踏横档（对侧抬脚：phaseL 对应右脚，phaseR 对应左脚）
    const footRY = 0.048 * (1 + Math.sin(phaseL));
    const footRZ = 0.042 + 0.042 * Math.sin(phaseL);
    const footLY = 0.048 * (1 + Math.sin(phaseR));
    const footLZ = 0.042 + 0.042 * Math.sin(phaseR);

    // 躯干保持直立，带轻微左右重心摆动与双频发力起伏
    const hipShiftX = 0.020 * Math.sin(theta);
    const hipDrop = -0.022 + 0.010 * Math.sin(theta * 2);
    const torsoRoll = -0.055 * Math.sin(theta);
    const torsoYaw = 0.065 * Math.sin(theta);

    applyBody(fr, {
      hipYaw: torsoYaw * 0.40,
      hipDrop,
      hipShiftX,
      hipShiftZ: 0.008,
      footOffsetR: { x: -0.005, y: footRY, z: footRZ },
      footOffsetL: { x: 0.005, y: footLY, z: footLZ },
      torsoYaw,
      torsoPitch: 0.05,
      torsoRoll,
      headKeepForward: 0.90,
      headPitch: -0.10,
      legPoleY: 0.22
    });

    const WR = { x: -0.165 + hipShiftX * 0.4, y: handRY, z: handRZ };
    const WL = { x: 0.165 + hipShiftX * 0.4, y: handLY, z: handLZ };
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 3) pull-lever — 拉机关拉杆（24 帧）
// ============================================================================
function buildPullLever() {
  const F = 24;
  const frames = [];

  const leverTop = { x: 0, y: 0.245, z: 0.225 };
  const leverMid = { x: 0, y: 0.055, z: 0.285 };
  const leverBot = { x: 0, y: -0.145, z: 0.205 };

  const poleHighR = norm({ x: -0.78, y: -0.15, z: -0.45 });
  const poleHighL = norm({ x: 0.78, y: -0.15, z: -0.45 });
  const poleLowR = norm({ x: -0.82, y: -0.48, z: -0.32 });
  const poleLowL = norm({ x: 0.82, y: -0.48, z: -0.32 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let stance = 0;
    if (f <= 5) stance = easeInOut(f / 5);
    else if (f <= 16) stance = 1;
    else stance = 1 - easeInOut((f - 16) / (F - 16));

    let hipDrop = 0, hipShiftZ = 0, torsoPitch = 0, headPitch = 0;
    let WR, WL, poleR, poleL;

    if (f <= 5) {
      // 跨步向前，双手高举握住拉杆
      const k = easeInOut(f / 5);
      hipDrop = lerp(0, -0.014, k);
      hipShiftZ = lerp(0, 0.024, k);
      torsoPitch = lerp(0, -0.10, k);
      headPitch = lerp(0, -0.12, k);
      WR = lerp3(REST_WR, { x: leverTop.x - 0.032, y: leverTop.y + 0.006, z: leverTop.z }, k);
      WL = lerp3(REST_WL, { x: leverTop.x + 0.032, y: leverTop.y - 0.006, z: leverTop.z }, k);
      poleR = norm(lerp3(REST_POLE_R, poleHighR, k));
      poleL = norm(lerp3(REST_POLE_L, poleHighL, k));
    } else if (f <= 12) {
      // 借助躯干重心与屈膝用力下拉
      const k = easeInOut((f - 5) / 7);
      hipDrop = lerp(-0.014, -0.078, k);
      hipShiftZ = lerp(0.024, -0.026, k);
      torsoPitch = lerp(-0.10, 0.28, k);
      headPitch = lerp(-0.12, 0.10, k);
      const grip = quadBezier3(leverTop, leverMid, leverBot, k);
      WR = { x: grip.x - 0.032, y: grip.y + 0.006, z: grip.z };
      WL = { x: grip.x + 0.032, y: grip.y - 0.006, z: grip.z };
      poleR = norm(lerp3(poleHighR, poleLowR, k));
      poleL = norm(lerp3(poleHighL, poleLowL, k));
    } else if (f <= 16) {
      // 拉到底部卡位停顿
      const snap = f === 13 ? -0.008 : 0;
      hipDrop = -0.078 + snap;
      hipShiftZ = -0.026;
      torsoPitch = 0.28 - snap * 1.2;
      headPitch = 0.10;
      WR = { x: leverBot.x - 0.032, y: leverBot.y + 0.006 + snap, z: leverBot.z };
      WL = { x: leverBot.x + 0.032, y: leverBot.y - 0.006 + snap, z: leverBot.z };
      poleR = poleLowR;
      poleL = poleLowL;
    } else {
      // 松手平滑归位
      const k = easeInOut((f - 16) / (F - 16));
      hipDrop = lerp(-0.078, 0, k);
      hipShiftZ = lerp(-0.026, 0, k);
      torsoPitch = lerp(0.28, 0, k);
      headPitch = lerp(0.10, 0, k);
      WR = lerp3({ x: leverBot.x - 0.032, y: leverBot.y + 0.006, z: leverBot.z }, REST_WR, k);
      WL = lerp3({ x: leverBot.x + 0.032, y: leverBot.y - 0.006, z: leverBot.z }, REST_WL, k);
      poleR = norm(lerp3(poleLowR, REST_POLE_R, k));
      poleL = norm(lerp3(poleLowL, REST_POLE_L, k));
    }

    applyBody(fr, {
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.020 * stance, z: 0.052 * stance },
      footOffsetR: { x: -0.020 * stance, z: -0.044 * stance },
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
// 4) sit-rest — 坐下休息（24 帧无缝循环）
// ============================================================================
function buildSitRest() {
  const F = 24;
  const frames = [];

  const poleR = norm({ x: -0.75, y: -0.45, z: -0.48 });
  const poleL = norm({ x: 0.75, y: -0.45, z: -0.48 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));
    const theta = (f / F) * Math.PI * 2;
    const breath = Math.sin(theta);

    const hipDrop = -0.108 + 0.003 * breath;
    const torsoPitch = 0.07 - 0.024 * breath;
    const torsoRoll = 0.015 * Math.sin(theta);
    const headYaw = 0.22 * Math.sin(theta);
    const headPitch = 0.04 - 0.028 * Math.cos(theta);

    applyBody(fr, {
      hipDrop,
      hipShiftZ: -0.030,
      footOffsetR: { x: -0.022, y: 0, z: 0.105 },
      footOffsetL: { x: 0.022, y: 0, z: 0.105 },
      torsoPitch,
      torsoRoll,
      headKeepForward: 0.90,
      headPitch,
      headYaw,
      legPoleY: 0.35
    });

    // 双手放松搭在膝上/腿侧，随呼吸微动
    const WR = { x: -0.145, y: -0.232 + 0.005 * breath, z: 0.112 };
    const WL = { x: 0.145, y: -0.232 + 0.005 * breath, z: 0.112 };
    applyArms(fr, WR, WL, poleR, poleL);
    frames.push(fr);
  }
  return frames;
}

// ============================================================================
// 5) mining-gather — 挖矿采集（24 帧无缝循环）
// ============================================================================
function buildMiningGather() {
  const F = 24;
  const frames = [];

  const gripStart = { x: -0.015, y: -0.055, z: 0.205 };
  const gripLiftMid = { x: -0.035, y: 0.16, z: 0.16 };
  const gripHigh = { x: -0.040, y: 0.310, z: -0.015 };
  const gripArc = { x: 0.0, y: 0.255, z: 0.275 };
  const gripHit = { x: 0.020, y: -0.165, z: 0.235 };

  const poleMidR = norm({ x: -0.82, y: -0.42, z: -0.32 });
  const poleMidL = norm({ x: 0.82, y: -0.42, z: -0.32 });
  const poleHighR = norm({ x: -0.84, y: 0.24, z: 0.32 });
  const poleHighL = norm({ x: 0.84, y: 0.24, z: 0.32 });
  const poleLowR = norm({ x: -0.84, y: -0.48, z: -0.25 });
  const poleLowL = norm({ x: 0.84, y: -0.48, z: -0.25 });

  for (let f = 0; f < F; f++) {
    const fr = rest.map(j => ({ ...j }));

    let hipDrop = -0.032, hipShiftZ = 0.010, torsoYaw = 0.06, torsoPitch = 0.14, headPitch = 0.08;
    let grip, poleR, poleL;

    if (f <= 9) {
      // 双手举镐过顶蓄力
      const k = easeInOut(f / 9);
      hipDrop = lerp(-0.032, -0.016, k);
      hipShiftZ = lerp(0.010, -0.024, k);
      torsoYaw = lerp(0.06, -0.22, k);
      torsoPitch = lerp(0.14, -0.22, k);
      headPitch = lerp(0.08, -0.12, k);
      grip = quadBezier3(gripStart, gripLiftMid, gripHigh, k);
      poleR = norm(lerp3(poleMidR, poleHighR, k));
      poleL = norm(lerp3(poleMidL, poleHighL, k));
    } else if (f <= 11) {
      // 顶点短暂蓄势悬停
      const k = (f - 9) / 2;
      hipDrop = -0.016;
      hipShiftZ = -0.026;
      torsoYaw = lerp(-0.22, -0.24, k);
      torsoPitch = lerp(-0.22, -0.24, k);
      headPitch = -0.12;
      grip = { x: gripHigh.x, y: gripHigh.y + 0.008 * k, z: gripHigh.z - 0.008 * k };
      poleR = poleHighR;
      poleL = poleHighL;
    } else if (f <= 15) {
      // 爆发向下挥镐砸击矿石
      const k = easeInQuad((f - 11) / 4);
      hipDrop = lerp(-0.016, -0.064, k);
      hipShiftZ = lerp(-0.026, 0.032, k);
      torsoYaw = lerp(-0.24, 0.16, k);
      torsoPitch = lerp(-0.24, 0.36, k);
      headPitch = lerp(-0.12, 0.18, k);
      grip = quadBezier3(gripHigh, gripArc, gripHit, k);
      poleR = norm(lerp3(poleHighR, poleLowR, k));
      poleL = norm(lerp3(poleHighL, poleLowL, k));
    } else if (f <= 18) {
      // 击中矿石的干脆反震回弹
      const recoil = f === 16 ? 1.0 : f === 17 ? 0.35 : 0.12;
      hipDrop = -0.064 + 0.014 * recoil;
      hipShiftZ = 0.032 - 0.008 * recoil;
      torsoYaw = 0.16 - 0.03 * recoil;
      torsoPitch = 0.36 - 0.09 * recoil;
      headPitch = 0.18 - 0.05 * recoil;
      grip = { x: gripHit.x, y: gripHit.y + 0.034 * recoil, z: gripHit.z - 0.010 * recoil };
      poleR = poleLowR;
      poleL = poleLowL;
    } else {
      // 提镐回位无缝衔接下一轮挥镐
      const k = easeInOut((f - 18) / (F - 18));
      hipDrop = lerp(-0.062, -0.032, k);
      hipShiftZ = lerp(0.031, 0.010, k);
      torsoYaw = lerp(0.156, 0.06, k);
      torsoPitch = lerp(0.35, 0.14, k);
      headPitch = lerp(0.174, 0.08, k);
      grip = lerp3(gripHit, gripStart, k);
      poleR = norm(lerp3(poleLowR, poleMidR, k));
      poleL = norm(lerp3(poleLowL, poleMidL, k));
    }

    applyBody(fr, {
      hipYaw: torsoYaw * 0.42,
      hipDrop,
      hipShiftZ,
      footOffsetL: { x: 0.024, z: 0.044 },
      footOffsetR: { x: -0.024, z: -0.040 },
      torsoYaw,
      torsoPitch,
      headKeepForward: 0.90,
      headPitch
    });

    const WR = { x: grip.x - 0.022, y: grip.y + 0.020, z: grip.z };
    const WL = { x: grip.x + 0.022, y: grip.y - 0.020, z: grip.z + 0.012 };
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
  ["open-chest", "Open Chest", buildOpenChest()],
  ["climb-ladder", "Climb Ladder", buildClimbLadder()],
  ["pull-lever", "Pull Lever", buildPullLever()],
  ["sit-rest", "Sit Rest", buildSitRest()],
  ["mining-gather", "Mining Gather", buildMiningGather()]
];

for (const [id, , frames] of MOTIONS) {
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

console.log(`Generated ${MOTIONS.length} motions × ${DIRS.length} directions = ${MOTIONS.length * DIRS.length} files.`);
