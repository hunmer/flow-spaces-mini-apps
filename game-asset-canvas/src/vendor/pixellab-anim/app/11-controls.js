/* ===== app/11-controls.js · 播放控制条事件绑定 · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  // 双击数值原地编辑：Enter/失焦提交（clamp 到 min~max 并取整），Esc 或空值取消恢复
  function makeNumEditable(el, opts) {
    if (!el || el.dataset.numEditable) return;
    el.dataset.numEditable = "1";
    el.style.cursor = "text";
    el.addEventListener("dblclick", function () {
      if (el.querySelector("input")) return;
      var cur = parseFloat(el.textContent);
      if (isNaN(cur)) cur = 0;
      var input = document.createElement("input");
      input.type = "number";
      input.min = String(opts.min); input.max = String(opts.max); input.step = "1";
      input.value = String(cur);
      input.className = "num-edit";
      el.textContent = "";
      el.appendChild(input);
      input.focus();
      input.select();
      var done = false;
      function finish(commit) {
        if (done) return;
        done = true;
        var v = parseFloat(input.value);
        el.textContent = "";
        if (commit && !isNaN(v)) {
          v = Math.max(opts.min, Math.min(opts.max, Math.round(v)));
          el.textContent = v + (opts.suffix || "°");
          opts.apply(v);
        } else {
          el.textContent = cur + (opts.suffix || "°");
        }
      }
      input.addEventListener("keydown", function (e) {
        e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); finish(true); }
        else if (e.key === "Escape") { e.preventDefault(); finish(false); }
      });
      input.addEventListener("blur", function () { finish(true); });
    });
  }
  function buildControls() {
    ui.playBtn = document.getElementById("play-btn");
    ui.slider = document.getElementById("frame-slider");
    ui.frameLabel = document.getElementById("frame-label");
    var colorsToggle = document.getElementById("body-colors-toggle");
    if (colorsToggle) colorsToggle.addEventListener("change", function () { setBodyPartColors(colorsToggle.checked); });
    ui.rotationSlider = document.getElementById("free-rotation-slider");
    if (ui.rotationSlider) ui.rotationSlider.addEventListener("input", function () {
      state.rotation = parseInt(ui.rotationSlider.value, 10);
      var angle = document.getElementById("free-rotation-angle");
      if (angle) angle.textContent = state.rotation + "°";
      renderFrame();
    });
    makeNumEditable(document.getElementById("free-rotation-angle"), {
      min: 0, max: 359,
      apply: function (v) { state.rotation = v; ui.rotationSlider.value = String(v); renderFrame(); }
    });
    ui.cameraHeightSlider = document.getElementById("camera-height-slider");
    if (ui.cameraHeightSlider) ui.cameraHeightSlider.addEventListener("input", function () {
      state.cameraHeight = parseInt(ui.cameraHeightSlider.value, 10);
      var v = document.getElementById("camera-height-value");
      if (v) v.textContent = state.cameraHeight + "°";
      if (state.anim) frameCamera(state.anim);
      renderFrame();
    });
    makeNumEditable(document.getElementById("camera-height-value"), {
      min: -45, max: 45,
      apply: function (v) { state.cameraHeight = v; ui.cameraHeightSlider.value = String(v); if (state.anim) frameCamera(state.anim); renderFrame(); }
    });
    var lightSlider = document.getElementById("light-slider");
    if (lightSlider) lightSlider.addEventListener("input", function () {
      var pct = parseInt(lightSlider.value, 10) / 100;
      hemiLight.intensity = 1.6 * pct;
      dirLight.intensity = 2.2 * pct;
      var lightValue = document.getElementById("light-value");
      if (lightValue) lightValue.textContent = lightSlider.value + "%";
      renderFrame(); // 无动画循环（手动渲染），灯光变化需立即重绘
    });
    makeNumEditable(document.getElementById("light-value"), {
      min: 0, max: 100, suffix: "%",
      apply: function (v) {
        var pct = v / 100;
        hemiLight.intensity = 1.6 * pct;
        dirLight.intensity = 2.2 * pct;
        lightSlider.value = String(v);
        renderFrame();
      }
    });
    var ratioSelect = document.getElementById("ratio-select");
    if (ratioSelect) ratioSelect.addEventListener("change", function () {
      var v = parseFloat(ratioSelect.value);
      state.stageRatio = isNaN(v) ? 1 : v;
      try { localStorage.setItem(RATIO_KEY, ratioSelect.value); } catch (e) {}
      applyStageRatio();
    });
    var speedSelect = document.getElementById("speed-select");
    if (speedSelect) speedSelect.addEventListener("change", function () {
      state.speed = parseFloat(speedSelect.value) || 1;
      restartTimer(); // 播放中变速立即生效；暂停时仅更新 state，恢复播放时生效
    });
    ui.playBtn.addEventListener("click", function () {
      state.playing = !state.playing;
      if (state.playing) { state.standing = false; state.editJoints = null; }
      ui.playBtn.classList.toggle("paused", !state.playing);
      restartTimer();
      renderFrame();
    });
    ui.standBtn = document.getElementById("stand-btn");
    if (ui.standBtn) ui.standBtn.addEventListener("click", function () {
      state.standing = true;
      state.playing = false;
      ui.playBtn.classList.add("paused");
      restartTimer();
      renderFrame();
    });
    ui.slider.addEventListener("input", function () {
      if (!state.anim) return;
      state.standing = false;
      state.editJoints = null; // 换帧丢弃未保存的编辑
      state.frame = Math.max(0, Math.min(state.anim.f.length - 1, parseInt(ui.slider.value, 10) - 1));
      renderFrame();
    });
    var resetEditBtn = document.getElementById("reset-edit-btn");
    if (resetEditBtn) resetEditBtn.addEventListener("click", resetEdit);
    var importBtn = document.getElementById("import-btn");
    var importFile = document.getElementById("import-file");
    if (importBtn && importFile) {
      importBtn.addEventListener("click", function () { importFile.value = ""; importFile.click(); });
      importFile.addEventListener("change", function () {
        if (importFile.files && importFile.files[0]) importMotionFile(importFile.files[0]);
      });
    }
  }

