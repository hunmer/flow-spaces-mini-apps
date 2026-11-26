/* ===== app/14-boot.js · 启动流程与调试钩子 · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  // ---------- 启动 ----------
  function start() {
    try {
      rig = buildRig();
      scene.add(rig.group);
    } catch (e) {
      document.getElementById("boot-err").textContent = "FBX load error: " + e.message;
      throw e;
    }
    buildTabs(); buildDirs(); buildList(); buildControls(); buildHeader(); applyLang();
    // 恢复持久化的舞台比例（选项存在才生效，默认 1:1）
    var savedRatio = "";
    try { savedRatio = localStorage.getItem(RATIO_KEY) || ""; } catch (e) {}
    var ratioSelect = document.getElementById("ratio-select");
    if (savedRatio && ratioSelect) {
      var hasOpt = Array.prototype.some.call(ratioSelect.options, function (o) { return o.value === savedRatio; });
      if (hasOpt) { ratioSelect.value = savedRatio; state.stageRatio = parseFloat(savedRatio) || 1; }
    }
    var first = DATA.meta[0];
    loadAnim(first.value, "south");
    document.querySelector(".motion-btn[data-testid='anim-type-" + first.value + "']").classList.add("active");
    applyStageRatio();
    requestAnimationFrame(applyStageRatio); // 布局稳定后二次校正
    // 调试钩子：外部验证用
    window.__appState = state;
    window.__rig = rig;
    window.__renderer = renderer; window.__scene = scene; window.__appCamera = camera;
    window.__checkPose = function () {
      var j = toMap(state.anim.f[state.frame]);
      var hipErr = worldPos(rig.bones.rootx).distanceTo(mid(j["LEFT HIP"], j["RIGHT HIP"]));
      var headErr = worldPos(rig.bones.neckx).distanceTo(j.NECK);
      var kneeLErr = worldPos(rig.bones.thigh_stretchl).distanceTo(j["LEFT HIP"]);
      return { frame: state.frame, hipErr: hipErr, headErr: headErr, kneeLErr: kneeLErr, frames: state.anim.f.length };
    };
    window.__switchAnim = function (id, dir) { return loadAnim(id, dir || state.dir); };
  }
  start();
})();
