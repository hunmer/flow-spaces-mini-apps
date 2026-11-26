/* ===== app/08-joint-edit.js · 关节角度计算与姿势编辑（轻量内置 IK） · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  function angleAt(a, vertex, c) {
    var v1 = { x: a.x - vertex.x, y: a.y - vertex.y, z: a.z - vertex.z };
    var v2 = { x: c.x - vertex.x, y: c.y - vertex.y, z: c.z - vertex.z };
    var dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z;
    var n1 = Math.sqrt(v1.x * v1.x + v1.y * v1.y + v1.z * v1.z);
    var n2 = Math.sqrt(v2.x * v2.x + v2.y * v2.y + v2.z * v2.z);
    if (!n1 || !n2) return 0;
    var cos = Math.min(1, Math.max(-1, dot / (n1 * n2)));
    return Math.round(Math.acos(cos) * 180 / Math.PI);
  }

  function headYaw(joints) {
    var eyeDir = { x: joints["RIGHT EYE"].x - joints["LEFT EYE"].x, z: joints["RIGHT EYE"].z - joints["LEFT EYE"].z };
    var shoulderDir = { x: joints["RIGHT SHOULDER"].x - joints["LEFT SHOULDER"].x, z: joints["RIGHT SHOULDER"].z - joints["LEFT SHOULDER"].z };
    var yaw = Math.atan2(eyeDir.x, eyeDir.z) * 180 / Math.PI - Math.atan2(shoulderDir.x, shoulderDir.z) * 180 / Math.PI;
    return Math.round(Math.max(-90, Math.min(90, yaw)));
  }

  function jointAngles(joints) {
    var hipCenter = {
      x: (joints["LEFT HIP"].x + joints["RIGHT HIP"].x) / 2,
      y: (joints["LEFT HIP"].y + joints["RIGHT HIP"].y) / 2,
      z: (joints["LEFT HIP"].z + joints["RIGHT HIP"].z) / 2
    };
    joints = Object.assign({}, joints, { TORSO: {
      x: (joints.NECK.x + hipCenter.x) / 2,
      y: (joints.NECK.y + hipCenter.y) / 2,
      z: (joints.NECK.z + hipCenter.z) / 2
    } });
    var out = { headYaw: headYaw(joints) };
    JOINTS.forEach(function (j) {
      var pts = JOINT_POINTS[j.id];
      if (!pts) return;
      out[j.id] = angleAt(joints[pts[0]], joints[pts[1]], joints[pts[2]]);
    });
    return out;
  }

  // ---------- 关节编辑（轻量内置 IK）----------
  // 每个可调关节的子链：调整夹角时，vertex 下游关节点绕同一轴整体联动。
  var CHILD_CHAIN = {
    shoulderL: ["LEFT ELBOW", "LEFT ARM"], elbowL: ["LEFT ARM"],
    hipL: ["LEFT KNEE", "LEFT LEG"], kneeL: ["LEFT LEG"],
    shoulderR: ["RIGHT ELBOW", "RIGHT ARM"], elbowR: ["RIGHT ARM"],
    hipR: ["RIGHT KNEE", "RIGHT LEG"], kneeR: ["RIGHT LEG"],
    headYaw: ["NOSE", "LEFT EYE", "RIGHT EYE", "LEFT EAR", "RIGHT EAR"]
  };

  function mapToFlat(m) { // {label: Vector3} → 54 长扁平（按 LABELS 顺序）
    var out = [];
    LABELS.forEach(function (l) {
      var p = m[l] || new THREE.Vector3();
      out.push(p.x, p.y, p.z);
    });
    return out;
  }

  function beginEdit() { // 进入编辑：冻结播放，抓取当前姿势副本
    if (state.editJoints || !state.anim) return;
    var src = state.standing ? state.anim.r : state.anim.f[state.frame];
    state.editJoints = toMap(src);
    state.playing = false; state.standing = false;
    var playBtn = document.getElementById("play-btn");
    if (playBtn) playBtn.classList.add("paused");
    restartTimer();
  }

  function applyJointEdit(id, target) { // 拖动滑条：把该关节夹角旋转到目标值（子链联动）
    if (!state.anim) return;
    beginEdit();
    var J = state.editJoints;
    var axis, delta;
    if (id === "headYaw") {
      var neck = J.NECK.clone();
      var hipC = J["LEFT HIP"].clone().add(J["RIGHT HIP"]).multiplyScalar(0.5);
      axis = neck.clone().sub(hipC).normalize();
      delta = THREE.MathUtils.degToRad(target - headYaw(J));
      CHILD_CHAIN.headYaw.forEach(function (name) {
        if (!J[name]) return;
        var v = J[name].clone().sub(neck).applyAxisAngle(axis, delta);
        J[name] = neck.clone().add(v);
      });
    } else {
      var pts = JOINT_POINTS[id];
      var A = J[pts[0]], V = J[pts[1]], C = J[pts[2]];
      var va = A.clone().sub(V), vc = C.clone().sub(V);
      axis = va.clone().cross(vc);
      if (axis.lengthSq() < 1e-8) axis.set(0, 1, 0); // 共线退化：用世界竖直轴
      axis.normalize();
      delta = THREE.MathUtils.degToRad(target - angleAt(A, V, C));
      CHILD_CHAIN[id].forEach(function (name) {
        if (!J[name]) return;
        var v = J[name].clone().sub(V).applyAxisAngle(axis, delta);
        J[name] = V.clone().add(v);
      });
    }
    renderFrame();
  }

  // 编辑纯临时：不写回帧、不导出 JSON，换帧/换动画/播放自动丢弃；导出视频/图直接采用当前编辑姿势
  function resetEdit() {
    state.editJoints = null;
    renderFrame();
    setEditStatus(T().editReset);
  }

  var editStatusTimer = null;
  function setEditStatus(msg) {
    var el = document.getElementById("edit-status");
    if (!el) return;
    el.textContent = msg || "";
    if (editStatusTimer) clearTimeout(editStatusTimer);
    editStatusTimer = setTimeout(function () { el.textContent = ""; }, 2500);
  }

  function buildJointPanel() {
    var list = document.getElementById("joint-list");
    if (!list) return;
    var parts = JOINTS.map(function (j) {
      var isHead = j.id === "headYaw";
      return '<div class="joint-row" data-joint="' + j.id + '">' +
        '<div class="joint-row-head"><span>' + T().joints[j.id] + '</span><span class="joint-row-value" data-joint-value="' + j.id + '">–</span></div>' +
        '<input type="range" min="' + (isHead ? -90 : 0) + '" max="' + (isHead ? 90 : 180) + '" value="0" step="1" data-joint-slider="' + j.id + '">' +
        '</div>';
    });
    list.innerHTML = parts.join("");
    list.querySelectorAll("[data-joint-slider]").forEach(function (s) {
      var id = s.getAttribute("data-joint-slider");
      s.addEventListener("input", function () { applyJointEdit(id, parseInt(s.value, 10)); });
      s.addEventListener("pointerdown", function () { state.draggingJoint = id; });
      s.addEventListener("pointerup", function () { state.draggingJoint = null; });
    });
    list.querySelectorAll("[data-joint-value]").forEach(function (valEl) {
      var jid = valEl.getAttribute("data-joint-value");
      var js = list.querySelector('[data-joint-slider="' + jid + '"]');
      if (!js) return;
      makeNumEditable(valEl, {
        min: parseInt(js.min, 10), max: parseInt(js.max, 10),
        apply: function (target) { applyJointEdit(jid, target); }
      });
    });
  }

  function updateJointPanel(joints) {
    var angles = jointAngles(joints);
    JOINTS.forEach(function (j) {
      var value = document.querySelector('[data-joint-value="' + j.id + '"]');
      var slider = document.querySelector('[data-joint-slider="' + j.id + '"]');
      if (!value || !slider) return;
      if (value.querySelector("input")) return; // 双击编辑中：跳过重写，避免覆盖输入框
      var v = angles[j.id] || 0;
      value.textContent = v + "°";
      if (state.draggingJoint !== j.id) slider.value = String(v);
    });
  }

