/* ===== app/13-export.js · 导出（视频/序列帧/精灵图/方向图）与导出对话框 · 拼接片段：由 build.cjs 按文件名顺序拼入同一 IIFE，不可独立运行 ===== */
  // ---------- 导出 ----------
  var exporting = false;
  function downloadBlob(blob, name) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  function modalEl() { return document.getElementById("export-modal"); }
  function showProgress(txt) {
    var p = document.getElementById("export-progress");
    p.classList.add("show");
    document.getElementById("export-progress-txt").textContent = txt;
  }
  function setProgress(txt) { document.getElementById("export-progress-txt").textContent = txt; }
  function hideProgress() { document.getElementById("export-progress").classList.remove("show"); }
  function pauseForExport() {
    if (state.timer) { clearInterval(state.timer); state.timer = null; }
    var was = state.playing;
    state.playing = false;
    if (ui.playBtn) ui.playBtn.classList.toggle("paused", true);
    return was;
  }
  function resumeAfterExport(was) {
    if (was) {
      state.playing = true;
      if (ui.playBtn) ui.playBtn.classList.toggle("paused", false);
      restartTimer();
    }
  }
  function currentLabel() {
    var m = DATA.meta.filter(function (x) { return x.value === state.animId; })[0];
    return (m ? m.label : state.animId) + " · " + tDir(state.dir) + (state.rotation ? " " + state.rotation + "°" : "");
  }
  function openExport() {
    if (!state.anim || exporting) return;
    document.getElementById("dlg-sub").textContent = currentLabel();
    hideProgress();
    modalEl().classList.add("show");
  }
  function closeExport() { if (!exporting) modalEl().classList.remove("show"); }

  function finishExport(was) {
    state.frame = 0; renderFrame();
    exporting = false;
    hideProgress();
    modalEl().classList.remove("show");
    resumeAfterExport(was);
  }
  function downloadDataUrl(dataUrl, name) {
    var a = document.createElement("a");
    a.href = dataUrl;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  function blobToDataUrl(blob, cb) {
    var fr = new FileReader();
    fr.onload = function () { cb(fr.result); };
    fr.readAsDataURL(blob);
  }
  function postExport(kind, files, extra) {
    var payload = {
      kind: kind,
      animId: state.animId, dir: state.dir, label: currentLabel(),
      rotationDegrees: state.rotation || null,
      cameraHeightDegrees: state.cameraHeight,
      files: files
    };
    if (extra) for (var k in extra) payload[k] = extra[k];
    parent.postMessage({ type: "pixellab-anim:export", payload: payload }, "*");
  }

  function exportVideo(mode) {
    if (exporting || !state.anim) return;
    var mimes = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
    var mime = window.MediaRecorder && mimes.filter(function (m) { return MediaRecorder.isTypeSupported(m); })[0];
    if (!mime) { alert(T().errNoRecorder); return; }
    exporting = true;
    var was = pauseForExport();
    var stream = renderer.domElement.captureStream(60);
    var rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8000000 });
    var chunks = [];
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = function () {
      var blob = new Blob(chunks, { type: "video/webm" });
      var name = state.animId + "." + state.dir + ".webm";
      if (mode === "import") {
        blobToDataUrl(blob, function (dataUrl) {
          postExport("video", [{ name: name, dataUrl: dataUrl, mime: "video/webm" }]);
          finishExport(was);
        });
      } else {
        downloadBlob(blob, name);
        finishExport(was);
      }
    };
    var frames = state.anim.f, loops = 2, total = frames.length * loops, i = 0;
    showProgress(T().exporting + " 0%");
    rec.start();
    (function tick() {
      state.frame = i % frames.length;
      renderFrame();
      i++;
      setProgress(T().exporting + " " + Math.min(100, Math.round(100 * i / total)) + "%");
      if (i <= total) setTimeout(tick, 125);
      else setTimeout(function () { rec.stop(); stream.getTracks().forEach(function (tr) { tr.stop(); }); }, 250);
    })();
  }

  function exportFrames(mode) {
    if (exporting || !state.anim) return;
    exporting = true;
    var was = pauseForExport();
    var frames = state.anim.f, files = [], i = 0;
    var prefix = state.animId + "." + state.dir;
    showProgress(T().exporting + " 0 / " + frames.length);
    (function step() {
      var end = Math.min(i + 4, frames.length);
      for (; i < end; i++) {
        state.frame = i;
        renderFrame();
        var dataUrl = renderer.domElement.toDataURL("image/png");
        files.push({ name: prefix + ".frame_" + String(i + 1).padStart(3, "0") + ".png", dataUrl: dataUrl, mime: "image/png" });
      }
      setProgress(T().exporting + " " + i + " / " + frames.length);
      if (i < frames.length) { setTimeout(step, 0); return; }
      if (mode === "import") {
        postExport("frames", files, { frameCount: frames.length });
      } else {
        // 逐张下载（不打包 zip）：间隔触发，避免浏览器拦截多文件下载
        (function dl(j) {
          if (j >= files.length) { finishExport(was); return; }
          downloadDataUrl(files[j].dataUrl, files[j].name);
          setTimeout(function () { dl(j + 1); }, 120);
        })(0);
        return;
      }
      finishExport(was);
    })();
  }

  function exportSpriteSheet(mode) {
    if (exporting || !state.anim) return;
    exporting = true;
    var was = pauseForExport();
    var frames = state.anim.f;
    var cols = Math.min(8, frames.length);
    var rows = Math.ceil(frames.length / cols);
    var src = renderer.domElement;
    var W = src.width, H = src.height;
    var sheet = document.createElement("canvas");
    sheet.width = W * cols; sheet.height = H * rows;
    var ctx = sheet.getContext("2d");
    var meta = {
      animation: state.animId, direction: state.dir,
      frames: frames.length, fps: 8,
      columns: cols, rows: rows,
      frameWidth: W, frameHeight: H,
      framesList: []
    };
    var i = 0;
    showProgress(T().exporting + " 0 / " + frames.length);
    (function step() {
      var end = Math.min(i + 2, frames.length);
      for (; i < end; i++) {
        state.frame = i;
        renderFrame();
        var col = i % cols, row = Math.floor(i / cols);
        ctx.drawImage(src, col * W, row * H);
        meta.framesList.push({ name: "frame_" + String(i + 1).padStart(3, "0"), x: col * W, y: row * H, w: W, h: H });
      }
      setProgress(T().exporting + " " + i + " / " + frames.length);
      if (i < frames.length) { setTimeout(step, 0); return; }
      var prefix = state.animId + "." + state.dir;
      var pngUrl = sheet.toDataURL("image/png");
      var jsonUrl = "data:application/json;base64," + btoa(unescape(encodeURIComponent(JSON.stringify(meta, null, 2))));
      if (mode === "import") {
        var grid = { columns: cols, rows: rows, frameWidth: W, frameHeight: H, frames: frames.length, fps: 8 };
        postExport("sheet", [
          { name: prefix + ".spritesheet.png", dataUrl: pngUrl, mime: "image/png" },
          { name: prefix + ".spritesheet.json", dataUrl: jsonUrl, mime: "application/json" }
        ], { grid: grid, meta: meta });
      } else {
        downloadDataUrl(pngUrl, prefix + ".spritesheet.png");
        setTimeout(function () { downloadDataUrl(jsonUrl, prefix + ".spritesheet.json"); }, 200);
      }
      finishExport(was);
    })();
  }

  function exportDirectionSheet(count, mode) {
    if (exporting || !state.anim) return;
    var dirs = count === 4 ? ["south", "east", "north", "west"] :
      ["north-west", "north", "north-east", "west", "east", "south-west", "south", "south-east"];
    var missing = dirs.filter(function (dir) { return !DATA.anims[animKey(state.animId, dir)]; });
    if (missing.length) { alert(T().missingDirections + missing.map(tDir).join(", ")); return; }
    var saved = { anim: state.anim, dir: state.dir, frame: state.frame, rotation: state.rotation };
    state.rotation = 0; // 方向图取标准朝向，附加旋转导出后恢复
    var savedCamera = camera.clone();
    var size = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio();
    var was = pauseForExport();
    exporting = true;
    try {
      var cell = 512, columns = count === 4 ? 2 : 3;
      var sheet = document.createElement("canvas");
      sheet.width = sheet.height = columns * cell;
      var ctx = sheet.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D unavailable");
      renderer.setPixelRatio(1);
      renderer.setSize(cell, cell, false);
      // 所有方向共用取景范围，避免逐格缩放导致角色大小跳变。
      var allFrames = [];
      dirs.forEach(function (dir) { allFrames = allFrames.concat(DATA.anims[animKey(state.animId, dir)].f); });
      frameCamera({ t: saved.anim.t, f: allFrames }, 1);
      var meta = { animation: state.animId, frame: saved.frame + 1, directions: dirs,
        cameraHeightDegrees: state.cameraHeight, columns: columns, rows: columns,
        frameWidth: cell, frameHeight: cell, frames: count, framesList: [] };
      dirs.forEach(function (dir, i) {
        state.anim = DATA.anims[animKey(state.animId, dir)];
        state.dir = dir;
        state.frame = Math.min(saved.frame, state.anim.f.length - 1);
        renderFrame();
        var slot = count === 8 && i >= 4 ? i + 1 : i;
        var x = (slot % columns) * cell, y = Math.floor(slot / columns) * cell;
        ctx.drawImage(renderer.domElement, x, y);
        meta.framesList.push({ direction: dir, frame: state.frame + 1, x: x, y: y, w: cell, h: cell });
      });
      var prefix = state.animId + "." + count + "-directions.frame_" + (saved.frame + 1);
      var png = sheet.toDataURL("image/png");
      var json = "data:application/json;base64," + btoa(unescape(encodeURIComponent(JSON.stringify(meta, null, 2))));
      if (mode === "import") {
        // 复用 kind "sheet"：画布端同样取 png 建 image 产出；grid 附带网格信息。
        postExport("sheet", [
          { name: prefix + ".png", dataUrl: png, mime: "image/png" },
          { name: prefix + ".json", dataUrl: json, mime: "application/json" }
        ], { grid: { columns: columns, rows: columns, frameWidth: cell, frameHeight: cell, frames: count, directions: count } });
      } else {
        downloadDataUrl(png, prefix + ".png");
        setTimeout(function () { downloadDataUrl(json, prefix + ".json"); }, 200);
      }
      modalEl().classList.remove("show");
    } catch (e) {
      console.error("[PixellabDirectionExport]", e);
      alert(T().exportError + e.message);
    } finally {
      state.anim = saved.anim; state.dir = saved.dir; state.frame = saved.frame; state.rotation = saved.rotation;
      renderer.setPixelRatio(ratio);
      renderer.setSize(size.x, size.y, false);
      camera.copy(savedCamera);
      renderFrame();
      exporting = false;
      resumeAfterExport(was);
    }
  }

  function buildHeader() {
    document.getElementById("lang-btn").addEventListener("click", function () {
      lang = lang === "zh" ? "en" : "zh";
      applyLang();
    });
    document.getElementById("export-btn").addEventListener("click", openExport);
    document.getElementById("dlg-close").addEventListener("click", closeExport);
    modalEl().addEventListener("click", function (e) { if (e.target === modalEl()) closeExport(); });
    // 非嵌入环境（独立打开）隐藏「导入到画布」按钮
    var embedded = window.parent && window.parent !== window;
    ["video", "frames", "sheet", "four", "eight"].forEach(function (k) {
      var imBtn = document.getElementById("opt-" + k + "-im");
      if (imBtn && !embedded) imBtn.style.display = "none";
    });
    // 整行点击 = 下载（保留原交互）；行内按钮各自处理
    document.getElementById("opt-video").addEventListener("click", function () { exportVideo("download"); });
    document.getElementById("opt-frames").addEventListener("click", function () { exportFrames("download"); });
    document.getElementById("opt-sheet").addEventListener("click", function () { exportSpriteSheet("download"); });
    document.getElementById("opt-four").addEventListener("click", function () { exportDirectionSheet(4, "download"); });
    document.getElementById("opt-eight").addEventListener("click", function () { exportDirectionSheet(8, "download"); });
    ["video", "frames", "sheet"].forEach(function (k) {
      var dl = document.getElementById("opt-" + k + "-dl");
      var im = document.getElementById("opt-" + k + "-im");
      if (dl) dl.addEventListener("click", function (e) { e.stopPropagation(); doExport(k, "download"); });
      if (im) im.addEventListener("click", function (e) { e.stopPropagation(); doExport(k, "import"); });
    });
    [["four", 4], ["eight", 8]].forEach(function (pair) {
      var dl = document.getElementById("opt-" + pair[0] + "-dl");
      var im = document.getElementById("opt-" + pair[0] + "-im");
      if (dl) dl.addEventListener("click", function (e) { e.stopPropagation(); exportDirectionSheet(pair[1], "download"); });
      if (im) im.addEventListener("click", function (e) { e.stopPropagation(); exportDirectionSheet(pair[1], "import"); });
    });
    function doExport(k, mode) {
      if (k === "video") exportVideo(mode);
      else if (k === "frames") exportFrames(mode);
      else exportSpriteSheet(mode);
    }
  }

