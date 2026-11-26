// synth-wave.mjs — 程序化编写一个源站没有的动作：wave-hello（右臂举高挥手）
// 数据约定：18 关节 {x,y,z,label}，原点≈髋中心，y 向上，x 向右（观察者），south 视图角色面向 +z。
// 方向机制（已实测验证）：direction = south 绕 y 轴旋转 {SE:45,E:90,NE:135,N:180,NW:225,W:270,SW:315}°，帧与 rest 同规则。
import fs from "fs";
import path from "path";

const ROOT = "F:/test/pixellab-anim";
const base = JSON.parse(fs.readFileSync(path.join(ROOT, "data/walking.json"), "utf8"));
const rest = base.rest.map(j => ({ ...j })); // 深拷贝 rest（south）
const idx = Object.fromEntries(rest.map((j, i) => [j.label, i]));
const N = rest.length;

// ---------- 向量工具 ----------
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const mul = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const len = a => Math.hypot(a.x, a.y, a.z);
const norm = a => mul(a, 1 / len(a));
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
// Rodrigues 旋转：v 绕单位轴 k 旋转 rad
function rotAxis(v, k, rad) {
  const c = Math.cos(rad), s = Math.sin(rad);
  const kxv = cross(k, v), kdv = mul(k, dot(k, v) * (1 - c));
  return { x: v.x * c + kxv.x * s + kdv.x, y: v.y * c + kxv.y * s + kdv.y, z: v.z * c + kxv.z * s + kdv.z };
}
const easeInOut = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const clamp01 = t => Math.max(0, Math.min(1, t));

// ---------- 挥手姿势 ----------
// 抬臂目标方向（肩→肘）：右上举，略向前
const RAISE_DIR = norm({ x: -0.78, y: 0.55, z: 0.30 });
const SHO = rest[idx["RIGHT SHOULDER"]];
const ARM_DOWN = norm({ x: 0, y: -1, z: 0 }); // rest 手臂自然下垂方向
// 抬臂旋转轴（垂直于起止方向所在平面）
const RAISE_AXIS = norm(cross(ARM_DOWN, RAISE_DIR));
const RAISE_ANGLE = Math.acos(Math.max(-1, Math.min(1, dot(ARM_DOWN, RAISE_DIR))));
// 弯肘轴：垂直于举起平面 → 前臂在平面内从"顺上臂"折向"过头"
const BEND_AXIS = norm(cross(RAISE_DIR, RAISE_AXIS));
const BEND_ANGLE = 0.96; // ≈55°：前臂与上臂夹角，挥手雨刷的关键

const HEAD = ["NOSE", "RIGHT EYE", "LEFT EYE", "RIGHT EAR", "LEFT EAR"];
const UPPER = ["NECK", "RIGHT SHOULDER", "LEFT SHOULDER", "RIGHT ELBOW", "LEFT ELBOW", "RIGHT ARM", "LEFT ARM", ...HEAD];
const HIP_C = mul(add(rest[idx["RIGHT HIP"]], rest[idx["LEFT HIP"]]), 0.5);

const F = 24; // 24 帧 = 3s @8fps
const SWING_START = 6, SWING_END = 18; // 摆手阶段 [6,18)
const frames = [];

for (let f = 0; f < F; f++) {
  const fr = rest.map(j => ({ ...j }));
  const j = i => fr[i];
  const set = (label, p) => { fr[idx[label]] = { ...p, label }; };

  // 阶段权重
  const liftT = f < SWING_START ? easeInOut(f / SWING_START)
    : f >= SWING_END ? 1 - easeInOut((f - SWING_END + 1) / (F - SWING_END)) : 1;
  const swingPhase = f >= SWING_START && f < SWING_END ? (f - SWING_START) / (SWING_END - SWING_START) : null;

  // 1) 整臂抬起：右臂（ELBOW/ARM）绕肩点旋转 liftT·RAISE_ANGLE
  if (liftT > 0) {
    for (const lab of ["RIGHT ELBOW", "RIGHT ARM"]) {
      const p = j(idx[lab]);
      set(lab, add(SHO, rotAxis(sub(p, SHO), RAISE_AXIS, RAISE_ANGLE * liftT)));
    }
  }
  // 2) 弯肘 + 摆手：腕(ARM) 先绕弯肘轴折 55°（随 liftT 渐入），
  //    摆手阶段再绕当前上臂方向轴 ±38° 正弦 3 周期（前臂与轴成 55°，摆幅有效）
  if (liftT > 0) {
    const E = j(idx["RIGHT ELBOW"]);
    let v = rotAxis(sub(j(idx["RIGHT ARM"]), E), BEND_AXIS, BEND_ANGLE * liftT);
    if (swingPhase !== null) {
      const env = Math.min(1, Math.min(swingPhase, 1 - swingPhase) * 6); // 0→1→0 包络
      const ang = 0.56 * Math.sin(swingPhase * Math.PI * 2 * 3) * env; // ±32°
      v = rotAxis(v, norm(sub(E, SHO)), ang); // 绕上臂轴摆
    }
    set("RIGHT ARM", add(E, v));
  }
  // 3) 躯干反相微摆：上半身绕髋中心 z 轴 ±0.9°（仅肩/头轻微联动，保持上臂视觉稳定）
  if (swingPhase !== null) {
    const env = Math.min(1, Math.min(swingPhase, 1 - swingPhase) * 6);
    const lean = 0.0157 /*≈0.9°rad*/ * Math.sin(swingPhase * Math.PI * 2 * 3 + Math.PI) * env;
    for (const lab of UPPER) {
      if (lab === "RIGHT ARM") continue; // 已单独处理
      const p2 = j(idx[lab]);
      set(lab, add(HIP_C, rotAxis(sub(p2, HIP_C), { x: 0, y: 0, z: 1 }, lean)));
    }
  }
  // 4) 头部向挥手臂侧微偏（随抬臂渐入渐出）
  const hx = -0.018 * liftT;
  for (const lab of HEAD) { const p = j(idx[lab]); set(lab, { x: p.x + hx, y: p.y, z: p.z }); }
  frames.push(fr);
}

// ---------- 方向展开 ----------
const DIRS = [["south", 0], ["south-east", 45], ["east", 90], ["north-east", 135], ["north", 180], ["north-west", 225], ["west", 270], ["south-west", 315]];
function rotY(p, deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c + p.z * s, y: p.y, z: -p.x * s + p.z * c, label: p.label };
}
for (const [dir, deg] of DIRS) {
  const out = {
    character_id: base.character_id, template: "mannequin", animation: "wave-hello",
    view: base.view, direction: dir, camera_tilt: base.camera_tilt,
    rest: deg === 0 ? rest : rest.map(p => rotY(p, deg)),
    frame_count: F,
    frames: frames.map((fr, i) => ({ frame_index: i, joints: deg === 0 ? fr : fr.map(p => rotY(p, deg)) }))
  };
  const name = dir === "south" ? "wave-hello.json" : `wave-hello.${dir}.json`;
  fs.writeFileSync(path.join(ROOT, "data", name), JSON.stringify(out));
  console.log("written", name, F, "frames");
}

// ---------- meta 注入 ----------
const metaPath = path.join(ROOT, "motions-meta.json");
const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
if (!meta.some(m => m.value === "wave-hello")) {
  meta.push({ value: "wave-hello", label: "Wave Hello", category: "Interactions", group: null });
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
  console.log("meta: added wave-hello (Interactions)");
}
