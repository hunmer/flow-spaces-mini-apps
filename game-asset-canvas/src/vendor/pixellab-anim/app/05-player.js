/* ===== app/05-player.js · 状态机与播放循环（照搬 ez 预览组件：125ms/帧） · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  // ---------- 状态与播放（照搬 ez 预览组件：125ms/帧）----------
  var state = {
    animId: null, dir: "south", rotation: 0, cameraHeight: 0,
    frame: 0, playing: true, standing: false, timer: null, speed: 1, stageRatio: 1,
    editJoints: null, draggingJoint: null,
    anim: null // 当前动画数据 {t, r, f}
  };
  function animKey(id, dir) { return id + "|" + dir; }
  function loadAnim(id, dir) {
    state.editJoints = null; // 换动画丢弃未保存的姿势编辑
    var animDir = dir;
    if (!DATA.anims[animKey(id, animDir)]) { // 该方向缺失时回退任意可用方向（如导入动画仅 south）
      for (var i = 0; i < DIRECTIONS.length; i++) {
        if (DATA.anims[animKey(id, DIRECTIONS[i][0])]) { animDir = DIRECTIONS[i][0]; break; }
      }
      if (!DATA.anims[animKey(id, animDir)]) return false;
    }
    var key = animKey(id, animDir);
    var a = DATA.anims[key];
    if (!a) return false;
    state.animId = id; state.dir = dir; state.anim = a;
    state.frame = 0;
    frameCamera(a);
    renderFrame();
    restartTimer();
    return true;
  }
  function renderFrame() {
    if (!state.anim || !rig) return;
    var joints = state.editJoints || toMap(state.standing ? state.anim.r : state.anim.f[state.frame]);
    rig.group.rotation.y = 0;
    rig.group.updateMatrixWorld(true);
    applyPose(rig, joints, toMap(state.anim.r));
    updateJointPanel(joints);
    rig.group.rotation.y = THREE.MathUtils.degToRad(state.rotation || 0); // 附加旋转：任何方向下生效
    rig.group.updateMatrixWorld(true);
    renderer.render(scene, camera);
    if (ui.slider) {
      if (ui.slider.max !== String(state.anim.f.length)) ui.slider.max = String(state.anim.f.length);
      ui.slider.value = String(state.frame + 1);
    }
    if (ui.frameLabel) ui.frameLabel.textContent = (state.frame + 1) + " / " + state.anim.f.length;
  }
  function restartTimer() {
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
    if (state.playing && !state.standing && state.anim) {
      state.timer = setInterval(function () {
        if (!state.anim) return;
        state.frame = (state.frame + 1) % state.anim.f.length;
        renderFrame();
      }, 125 / (state.speed || 1));
    }
  }
  function resize() {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    if (state.anim) frameCamera(state.anim);
    renderFrame();
  }
  // 舞台比例：在 stage-box 可用空间内按 state.stageRatio 给 canvas 显式宽高（居中、不溢出）
  function applyStageRatio() {
    var box = document.getElementById("stage-box");
    if (!box) { resize(); return; }
    var bw = box.clientWidth, bh = Math.max(box.clientHeight, 1);
    if (!bw) { resize(); return; }
    var p = state.stageRatio || 1;
    var w = Math.min(bw, bh * p);
    var h = w / p;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    resize();
  }
  window.addEventListener("resize", applyStageRatio);

