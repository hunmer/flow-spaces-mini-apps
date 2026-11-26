/* ===== app/07-ui-constants.js · UI 常量（分类/方向/关节表） · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  // ---------- UI ----------
  var ui = { slider: null, frameLabel: null, playBtn: null };
  var CATEGORIES = ["Movement", "Combat", "Interactions", "Custom"];
  var CAT_TABS = ["All", "Favorites", "Movement", "Combat", "Interactions", "Custom"];
  var DIRECTIONS = [
    ["south", "South"], ["south-east", "South-East"], ["east", "East"], ["north-east", "North-East"],
    ["north", "North"], ["north-west", "North-West"], ["west", "West"], ["south-west", "South-West"]
  ];
  var activeCat = "All";
  var expanded = {}; // group → bool
  var RATIO_KEY = "pixellab-anim-ratio"; // 舞台比例持久化键（localStorage）
  var JOINTS = [
    { id: "headYaw" }, { id: "shoulderL" }, { id: "elbowL" }, { id: "hipL" }, { id: "kneeL" },
    { id: "shoulderR" }, { id: "elbowR" }, { id: "hipR" }, { id: "kneeR" }
  ];
  var JOINT_POINTS = {
    shoulderL: ["NECK", "LEFT SHOULDER", "LEFT ELBOW"],
    elbowL: ["LEFT SHOULDER", "LEFT ELBOW", "LEFT ARM"],
    hipL: ["TORSO", "LEFT HIP", "LEFT KNEE"],
    kneeL: ["LEFT HIP", "LEFT KNEE", "LEFT LEG"],
    shoulderR: ["NECK", "RIGHT SHOULDER", "RIGHT ELBOW"],
    elbowR: ["RIGHT SHOULDER", "RIGHT ELBOW", "RIGHT ARM"],
    hipR: ["TORSO", "RIGHT HIP", "RIGHT KNEE"],
    kneeR: ["RIGHT HIP", "RIGHT KNEE", "RIGHT LEG"]
  };

