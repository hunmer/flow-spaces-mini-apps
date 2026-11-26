// synth-motions.mjs — 程序化编写第二批自制动作（bow / cheer-jump / taichi-cloud-hands / head-shake）
// 数据约定与 synth-wave.mjs 相同：18 关节，原点≈髋中心，y 向上，x 向右（观察者），south 视图角色面向 +z。
// 方向机制（实测）：8 方向 = 帧与 rest 绕 y 轴旋转 {SE:45,E:90,NE:135,N:180,NW:225,W:270,SW:315}°。
import fs from "fs";
import path from "path";

const ROOT = "F:/test/pixellab-anim";
const base = JSON.parse(fs.readFileSync(path.join(ROOT, "data/walking.json"), "utf8"));
const rest = base.rest.map(j => ({ ...j }));
const IDX = Object.fromEntries(rest.map((j, i) => [j.label, i]));

// ---------- 向量工具 ----------
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const mul = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const len = a => Math.hypot(a.x, a.y, a.z);
const norm = a => mul(a, 1 / len(a));
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
function rotAxis(v, k, rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  const kxv = cross(k, v), kdv = mul(k, dot(k, v) * (1 - c));
  return { x: v.x * c + kxv.x * s + kdv.x, y: v.y * c + kxv.y * s + kdv.y, z: v.z * c + kxv.z * s + kdv.z };
}
const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const lerp = (a, b, t) => a + (b - a) * t;

const HEAD = ["NOSE", "RIGHT EYE", "LEFT EYE", "RIGHT EAR", "LEFT EAR"];
const UPPER = ["NECK", "RIGHT SHOULDER", "LEFT SHOULDER", "RIGHT ELBOW", "LEFT ELBOW", "RIGHT ARM", "LEFT ARM", ...HEAD];
const HIP_C = mul(add(rest[IDX["RIGHT HIP"]], rest[IDX["LEFT HIP"]]), 0.5);
const NECK_P = rest[IDX["NECK"]];

// 帧构造器：mk(N, fn) → frames；fn(fr, f) 原地修改关节
function mk(N, fn) {
  const frames = [];
  for (let f = 0; f < N; f++) {
    const fr = rest.map(j => ({ ...j }));
    fn(fr, f);
    frames.push(fr);
  }
  return frames;
}
const setJ = (fr, label, p) => { fr[IDX[label]] = { ...p, label }; };

// ---------- 1) head-shake 摇头（16 帧）----------
const headShake = mk(16, (fr, f) => {
  const t = f / 15;
  const env = Math.min(1, Math.min(t, 1 - t) * 4);
  const ang = 0.384 /*≈22°*/ * Math.sin(t * Math.PI * 2 * 2.5) * env;
  for (const l of HEAD) {
    const p = fr[IDX[l]];
    setJ(fr, l, add(NECK_P, rotAxis(sub(p, NECK_P), { x: 0, y: 1, z: 0 }, ang)));
  }
});

// ---------- 2) bow 鞠躬（28 帧）----------
function bowBend2(f) {
  if (f <= 8) return easeInOut(f / 8);
  if (f <= 10) return 1;
  if (f <= 16) return 1 - easeInOut((f - 10) / 6);
  if (f <= 18) return 0;
  if (f <= 21) return 0.5 * easeInOut((f - 18) / 3);
  if (f <= 22) return 0.5;
  return 0.5 * (1 - easeInOut((f - 22) / 5));
}
const bow = mk(28, (fr, f) => {
  const b = bowBend2(f);
  if (b <= 0) return;
  const trunk = 0.698 /*40°*/ * b; // 躯干前倾（+x 轴旋转把 y 转向 +z）
  for (const l of UPPER) {
    const p = fr[IDX[l]];
    setJ(fr, l, add(HIP_C, rotAxis(sub(p, HIP_C), { x: 1, y: 0, z: 0 }, trunk)));
  }
  const nod = 0.21 /*12°*/ * b; // 头额外微低
  for (const l of HEAD) {
    const p = fr[IDX[l]];
    setJ(fr, l, add(NECK_P, rotAxis(sub(p, NECK_P), { x: 1, y: 0, z: 0 }, nod)));
  }
});

// ---------- 3) cheer-jump 欢呼跳（32 帧，2 个跳周期）----------
const V_DIR_R = norm({ x: -0.72, y: 0.62, z: 0.31 });
const V_DIR_L = norm({ x: 0.72, y: 0.62, z: 0.31 });
function vQuats() { // 抬臂旋转（肩→垂下方向 到 V 位）
  const down = { x: 0, y: -1, z: 0 };
  return {
    r: { axis: norm(cross(down, V_DIR_R)), ang: Math.acos(Math.max(-1, Math.min(1, dot(down, V_DIR_R)))) },
    l: { axis: norm(cross(down, V_DIR_L)), ang: Math.acos(Math.max(-1, Math.min(1, dot(down, V_DIR_L)))) }
  };
}
const VQ = vQuats();
const cheer = mk(32, (fr, f) => {
  const t = (f % 16) / 16;
  const crouch = t < 0.2 ? t / 0.2 : (t > 0.78 && t < 0.93) ? (0.93 - t) / 0.15 : 0; // 落地缓冲在周期末归零 → 循环无缝
  const jump = t >= 0.25 && t <= 0.75 ? Math.sin(Math.PI * (t - 0.25) / 0.5) : 0;
  const armT = Math.min(1, crouch * 0.6 + jump * 1.1);
  const yJump = 0.12 * jump;
  // 腿：下蹲时髋降多/膝降少+外撇/踝不动（真弯腿）；跳起时整体升
  const hips = ["RIGHT HIP", "LEFT HIP"], knees = ["RIGHT KNEE", "LEFT KNEE"], legs = ["RIGHT LEG", "LEFT LEG"];
  hips.forEach(l => { const p = fr[IDX[l]]; setJ(fr, l, { x: p.x, y: p.y - 0.055 * crouch + yJump, z: p.z }); });
  knees.forEach((l, i) => {
    const p = fr[IDX[l]], s = i === 0 ? -1 : 1;
    setJ(fr, l, { x: p.x + s * 0.014 * crouch, y: p.y - 0.028 * crouch + yJump, z: p.z });
  });
  legs.forEach(l => { const p = fr[IDX[l]]; setJ(fr, l, { x: p.x, y: p.y + yJump, z: p.z }); });
  // 上身：跟随髋部升降
  UPPER.forEach(l => { const p = fr[IDX[l]]; setJ(fr, l, { x: p.x, y: p.y - 0.055 * crouch + yJump, z: p.z }); });
  // 双臂举 V
  if (armT > 0) {
    const SR = fr[IDX["RIGHT SHOULDER"]], SL = fr[IDX["LEFT SHOULDER"]];
    for (const [lab, S, q] of [["RIGHT ELBOW", SR, VQ.r], ["RIGHT ARM", SR, VQ.r], ["LEFT ELBOW", SL, VQ.l], ["LEFT ARM", SL, VQ.l]]) {
      const p = rest[IDX[lab]];
      const src = { x: p.x, y: p.y - 0.055 * crouch + yJump, z: p.z }; // 与上身同步的基础位置
      setJ(fr, lab, add(S, rotAxis(sub(src, S), q.axis, q.ang * armT)));
    }
  }
  // 头部跳起微仰
  if (armT > 0) {
    for (const l of HEAD) {
      const p = fr[IDX[l]];
      setJ(fr, l, add(NECK_P, rotAxis(sub(p, NECK_P), { x: 1, y: 0, z: 0 }, -0.10 * armT)));
    }
  }
});

// ---------- 4) taichi-cloud-hands 太极云手（40 帧）----------
const A_UP = 0.177, A_FORE = 0.132; // 上臂/前臂长（rest 实测）
function ikElbow(S, W, pole) { // 二段 IK：返回 {E, W}（W 为 clamp 后腕位，保证两段骨长精确）
  let d = sub(W, S), dl = len(d);
  if (dl > A_UP + A_FORE - 0.01) { d = mul(d, (A_UP + A_FORE - 0.01) / dl); W = add(S, d); dl = A_UP + A_FORE - 0.01; }
  const dir = mul(d, 1 / dl);
  const x = (A_UP * A_UP - A_FORE * A_FORE + dl * dl) / (2 * dl);
  const r = Math.sqrt(Math.max(0, A_UP * A_UP - x * x));
  const C = add(S, mul(dir, x));
  let pv = sub(pole, mul(dir, dot(pole, dir))); // pole 投影到垂直平面
  const pl = len(pv);
  if (pl < 1e-6) pv = { x: 0, y: -1, z: 0 }; else pv = mul(pv, 1 / pl);
  return { E: add(C, mul(pv, r)), W };
}
const taichi = mk(40, (fr, f) => {
  const t = f / 40, w = t * Math.PI * 2 * 2; // 2 周期
  const shiftX = 0.026 * Math.sin(w);
  // 全身重心平移（腿脚一起平移避免"悬浮"）
  for (let i = 0; i < fr.length; i++) fr[i].x += shiftX;
  const SR = fr[IDX["RIGHT SHOULDER"]], SL = fr[IDX["LEFT SHOULDER"]];
  // 双腕体前画斜圆（反相）
  const wrist = (cx, phase) => ({
    x: cx + 0.13 * Math.cos(phase),
    y: 0.10 + 0.09 * Math.sin(phase),
    z: 0.26 + 0.05 * Math.sin(phase)
  });
  const WR = wrist(-0.07, w), WL = wrist(0.07, w + Math.PI);
  // 肘 IK：极向量取外侧偏下
  const ikR = ikElbow(SR, WR, norm({ x: -0.8, y: -0.5, z: 0.2 }));
  const ikL = ikElbow(SL, WL, norm({ x: 0.8, y: -0.5, z: 0.2 }));
  setJ(fr, "RIGHT ELBOW", ikR.E); setJ(fr, "RIGHT ARM", ikR.W);
  setJ(fr, "LEFT ELBOW", ikL.E); setJ(fr, "LEFT ARM", ikL.W);
  // 躯干随重心微倾 + 头部滞后（生动感）
  const lean = 0.035 /*≈2°*/ * Math.sin(w);
  for (const l of UPPER) {
    if (l === "RIGHT ELBOW" || l === "RIGHT ARM" || l === "LEFT ELBOW" || l === "LEFT ARM") continue;
    const p = fr[IDX[l]];
    setJ(fr, l, add(HIP_C, rotAxis(sub(p, HIP_C), { x: 0, y: 0, z: 1 }, lean)));
  }
  for (const l of HEAD) {
    const p = fr[IDX[l]];
    setJ(fr, l, { x: p.x - shiftX * 0.4, y: p.y, z: p.z }); // 头少移一点 = 滞后
  }
});

// ---------- 方向展开 + 落盘 ----------
const DIRS = [["south", 0], ["south-east", 45], ["east", 90], ["north-east", 135], ["north", 180], ["north-west", 225], ["west", 270], ["south-west", 315]];
function rotY(p, deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c + p.z * s, y: p.y, z: -p.x * s + p.z * c, label: p.label };
}
const NEW = [
  ["head-shake", "Head Shake", "Custom", headShake],
  ["bow", "Bow", "Custom", bow],
  ["cheer-jump", "Cheer Jump", "Custom", cheer],
  ["taichi-cloud-hands", "Taichi Cloud Hands", "Custom", taichi]
];
for (const [id, label, cat, frames] of NEW) {
  for (const [dir, deg] of DIRS) {
    const out = {
      character_id: base.character_id, template: "mannequin", animation: id,
      view: base.view, direction: dir, camera_tilt: base.camera_tilt,
      rest: deg === 0 ? rest : rest.map(p => rotY(p, deg)),
      frame_count: frames.length,
      frames: frames.map((fr, i) => ({ frame_index: i, joints: deg === 0 ? fr : fr.map(p => rotY(p, deg)) }))
    };
    fs.writeFileSync(path.join(ROOT, "data", dir === "south" ? id + ".json" : `${id}.${dir}.json`), JSON.stringify(out));
  }
  console.log("written", id, frames.length, "frames ×8 dirs");
}

// ---------- meta：新动作 + wave-hello 归入 Custom 组 ----------
const metaPath = path.join(ROOT, "motions-meta.json");
const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
const w = meta.find(m => m.value === "wave-hello");
if (w) w.group = "Custom";
for (const [id, label, cat] of NEW) {
  if (!meta.some(m => m.value === id)) meta.push({ value: id, label, category: cat, group: "Custom" });
}
fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
console.log("meta:", meta.length, "motions (Custom group:", meta.filter(m => m.group === "Custom").length + ")");
