// build.js: 拼装单文件 HTML（数据 reshape + fbx base64 + vendor 库内嵌）
const fs = require("fs");
const path = require("path");
const ROOT = __dirname;

// 1. 收集数据
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, "motions-meta.json"), "utf8"));
const dataDir = path.join(ROOT, "data");
const files = fs.readdirSync(dataDir).filter(f => f.endsWith(".json"));

let labels = null;
function flatJoints(arr) { // [{x,y,z,label}...] → [x,y,z,...]（按 labels 顺序）
  const byLabel = Object.fromEntries(arr.map(j => [j.label, j]));
  const out = [];
  for (const l of labels) {
    const j = byLabel[l];
    if (!j) throw new Error("missing joint " + l);
    out.push(Math.round(j.x * 1e4) / 1e4, Math.round(j.y * 1e4) / 1e4, Math.round(j.z * 1e4) / 1e4);
  }
  return out;
}

const anims = {};
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"));
  if (j.__error) continue;
  if (!labels) labels = j.rest.map(r => r.label);
  // 校验 label 顺序一致性
  const lab = j.rest.map(r => r.label).join(",");
  if (lab !== labels.join(",")) throw new Error("label mismatch in " + f);
  const m = f.replace(/\.json$/, "").match(/^(.+)\.(south|south-east|east|north-east|north|north-west|west|south-west)$/);
  const id = m ? m[1] : f.replace(/\.json$/, "");
  const dir = m ? m[2] : "south";
  anims[`${id}|${dir}`] = {
    t: j.camera_tilt,
    r: flatJoints(j.rest),
    f: j.frames.map(fr => flatJoints(fr.joints))
  };
}
console.log("anims:", Object.keys(anims).length, "labels:", labels.length);

// 2. 读取组件
const tpl = fs.readFileSync(path.join(ROOT, "template.html"), "utf8");
const three = fs.readFileSync(path.join(ROOT, "vendor/three.min.js"), "utf8");
const fflate = fs.readFileSync(path.join(ROOT, "vendor/fflate.js"), "utf8");
const fbxLoader = fs.readFileSync(path.join(ROOT, "vendor/FBXLoader.js"), "utf8");
// app/ 目录：原 app.js 按功能拆分的拼接片段（00-context … 14-boot），
// 按文件名顺序拼回单一 IIFE；片段不可独立运行，见各文件头部 banner。
const appDir = path.join(ROOT, "app");
const app = fs.readdirSync(appDir)
  .filter(f => f.endsWith(".js"))
  .sort()
  .map(f => fs.readFileSync(path.join(appDir, f), "utf8"))
  .join("");
const fbxB64 = fs.readFileSync(path.join(ROOT, "mannequin.fbx")).toString("base64");

// 3. 拼装
const dataScript = "window.__ANIM_DATA=" + JSON.stringify({ labels, meta, anims }) + ";";
const fbxScript = "window.__FBX_B64=" + JSON.stringify(fbxB64) + ";";

let html = tpl
  .replace("/*__DATA__*/", () => dataScript)
  .replace("/*__FBX__*/", () => fbxScript)
  .replace("/*__THREE__*/", () => three)
  .replace("/*__FFLATE__*/", () => fflate)
  .replace("/*__FBXLOADER__*/", () => fbxLoader)
  .replace("/*__APP__*/", () => app);

const out = path.join(ROOT, "pixellab-anim-preview.html");
fs.writeFileSync(out, html, "utf8");
console.log("written", out, Math.round(html.length / 1024) + " KB");
