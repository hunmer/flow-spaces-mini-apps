// Pixel Art Lighter v3.6.1 — createSelectionEditor
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 5141-6299（MIT License, (c) 2026 Red Hat Sprite）
// 拆分仅做两处机械变换：加 export 前缀、统一 LF 行尾；逻辑未改动。

export function createSelectionEditor({
      appState,
      uiControls,
      processor,
      isSpaceHeld,
      modifiedTexture,
      position,
      previewGeneration,
      requestDraw,
      requestOverlayDraw,
      updateHandCursor,
    }) {
      const {
        element: $,
        setRangeValue,
        shortcutContextBlocked,
        onShortcut,
        renderShortcutText,
      } = uiControls;
      const { rgb, copyHints } = processor;
      const canvas = $("canvas");
      const viewport = $("canvas-viewport");
      let hintCursor = null;
      let sharedHintColor = "#6d99c5";
      try {
        const saved = localStorage.getItem("pixel-art-lighter-hint-color");
        if (/^#(?:a2dda9|65baff)$/i.test(saved || "")) {
          localStorage.setItem("pixel-art-lighter-hint-color", sharedHintColor);
        } else if (/^#[0-9a-f]{6}$/i.test(saved || "")) {
          sharedHintColor = saved;
        }
      } catch {}

      function ensureHints() {
        if (!appState.edit.hints || appState.edit.hints.w !== appState.width || appState.edit.hints.h !== appState.height) appState.edit.hints = freshHints();
      }

      function captureHintState() {
        return {
          hints: copyHints(appState.edit.hints),
          working: appState.edit.session?.working?.slice(),
          mapStrength: appState.edit.session?.mapStrength,
          source: $("hint-selection-source").value,
          contiguous: $("hint-contiguous").checked,
        };
      }
      function saveHintUndo() {
        appState.edit.redo = [];
        appState.edit.undo.push(captureHintState());
        if (appState.edit.undo.length > 20) appState.edit.undo.shift();
      }
      function restoreHintState(entry) {
        appState.edit.hints = copyHints(entry.hints);
        if (entry.working) appState.edit.session.working = entry.working.slice();
        if (entry.mapStrength !== undefined) {
          appState.edit.session.mapStrength = entry.mapStrength;
          setRangeValue("modifier-normal-strength", entry.mapStrength);
          $("modifier-normal-strength-value").textContent = entry.mapStrength + "%";
        }
        if (entry.source) $("hint-selection-source").value = entry.source;
        if (entry.contiguous !== undefined) $("hint-contiguous").checked = entry.contiguous;
        updateHintControls();
        previewGeneration();
        requestDraw();
      }
      function undoHintEdit() {
        if (!editingHints() || !appState.edit.undo.length) return;
        appState.edit.redo.push(captureHintState());
        restoreHintState(appState.edit.undo.pop());
      }
      function redoHintEdit() {
        if (!editingHints() || !appState.edit.redo.length) return;
        appState.edit.undo.push(captureHintState());
        restoreHintState(appState.edit.redo.pop());
      }

      function editingHints() {
        return appState.edit.session && appState.edit.session.mode === "modify";
      }
      function selectingHints() {
        return editingHints();
      }

      let selectionBoundaryRevision = 0,
        selectionBoundaryCache = null;
      function updateHintControls(selectionChanged = true) {
        if (selectionChanged) selectionBoundaryRevision++;
        ensureHints();
        appState.edit.hints.selectionColor = sharedHintColor;
        for (const option of $("hint-selection-source").options) {
          const texture =
            option.value === appState.edit.session?.kind && appState.edit.session?.working
              ? { w: appState.width, h: appState.height }
              : appState.textures[option.value];
          option.disabled = !texture || texture.w !== appState.width || texture.h !== appState.height;
        }
        const group = appState.edit.hints.groups[0];
        $("hint-color").value = appState.edit.hints.selectionColor || "#6d99c5";
        const hasNormalSelection = appState.edit.hints.surfaces.some((v) => v),
          hasMixedNormals = hasNormalSelection && selectionHasMixedNormals();
        $("hint-direction").value = group.direction;
        document.querySelectorAll("[data-direction]").forEach((button) => {
          const active = button.dataset.direction === group.direction;
          button.disabled =
            !hasNormalSelection || (button.dataset.direction === "auto" && !hasMixedNormals);
          button.classList.toggle("selected", active);
          button.setAttribute("aria-pressed", String(active));
        });
        $("hint-tilt").max = Math.max(85, Math.ceil(group.tilt));
        setRangeValue("hint-tilt", group.tilt);
        $("hint-tilt-value").textContent = Number(group.tilt.toFixed(1)) + "°";
        $("hint-tilt").disabled = !hasNormalSelection;
        $("hint-tilt-label").classList.toggle("disabled", !hasNormalSelection);
        const hasLightSelection = appState.edit.hints.light.some((value) => value !== 0);
        $("hint-brightness").disabled = !hasLightSelection;
        $("hint-brightness").closest("label").classList.toggle("disabled", !hasLightSelection);
        $("hint-brightness-label").textContent = "Brightness";
        $("hint-relative").value = appState.edit.hints.relativeBrightness ? "relative" : "fixed";
        $("hint-brightness").min = appState.edit.hints.relativeBrightness ? -100 : 0;
        setRangeValue("hint-brightness", appState.edit.hints.brightness ?? 100);
        $("hint-brightness-value").textContent =
          (appState.edit.hints.relativeBrightness && appState.edit.hints.brightness > 0 ? "+" : "") +
          Math.round(appState.edit.hints.brightness ?? 100) +
          "%";
        $("hint-undo").disabled = !appState.edit.undo.length;
        $("hint-redo").disabled = !appState.edit.redo.length;
        $("hint-fill-holes").disabled = !findSelectionHoles().length;
      }
      function selectionSourceTexture() {
        const kind = $("hint-selection-source").value;
        if (editingHints() && kind === appState.edit.session.kind) {
          if (
            !appState.edit.session.selectionTexture ||
            appState.edit.session.selectionTexture.data !== appState.edit.session.working
          )
            appState.edit.session.selectionTexture = { w: appState.width, h: appState.height, data: appState.edit.session.working };
          return appState.edit.session.selectionTexture;
        }
        return appState.textures[kind];
      }
      $("hint-selection-source").addEventListener("change", () => {
        if (!editingHints()) return;
        saveHintUndo();
        commitSelectionEdit();
        appState.edit.hints.surfaces.fill(0);
        appState.edit.hints.light.fill(0);
        appState.edit.hints.mergedOutline = null;
        colorClusterCache = null;
        updateHintControls();
        previewGeneration();
        requestDraw();
      });
      let colorClusterCache = null;
      function cachedColorClusters() {
        const a = selectionSourceTexture(),
          albedo = appState.textures.albedo,
          bg = $("bg-color").value,
          hide = $("hide-bg").checked;
        if (
          colorClusterCache &&
          colorClusterCache.source === a &&
          colorClusterCache.albedo === albedo &&
          colorClusterCache.bg === bg &&
          colorClusterCache.hide === hide
        )
          return colorClusterCache;
        const N = appState.width * appState.height,
          labels = new Int32Array(N),
          colors = new Map(),
          clusters = [],
          background = rgb(bg);
        labels.fill(-1);
        const valid = (p) =>
          a &&
          a.w === appState.width &&
          a.h === appState.height &&
          a.data[p * 4 + 3] > 0 &&
          albedo.data[p * 4 + 3] > 0 &&
          !(
            hide &&
            albedo.data[p * 4] === background[0] &&
            albedo.data[p * 4 + 1] === background[1] &&
            albedo.data[p * 4 + 2] === background[2]
          );
        const key = (p) => (a.data[p * 4] << 16) | (a.data[p * 4 + 1] << 8) | a.data[p * 4 + 2];
        for (let p = 0; p < N; p++) {
          if (!valid(p)) continue;
          const k = key(p);
          if (!colors.has(k)) colors.set(k, []);
          colors.get(k).push(p);
        }
        for (let start = 0; start < N; start++) {
          if (labels[start] >= 0 || !valid(start)) continue;
          const id = clusters.length,
            pixels = [start],
            color = key(start);
          labels[start] = id;
          for (let i = 0; i < pixels.length; i++) {
            const p = pixels[i],
              x = p % appState.width,
              y = (p / appState.width) | 0,
              neighbors = [];
            if (x) neighbors.push(p - 1);
            if (x < appState.width - 1) neighbors.push(p + 1);
            if (y) neighbors.push(p - appState.width);
            if (y < appState.height - 1) neighbors.push(p + appState.width);
            for (const q of neighbors)
              if (labels[q] < 0 && valid(q) && key(q) === color) {
                labels[q] = id;
                pixels.push(q);
              }
          }
          clusters.push(pixels);
        }
        colorClusterCache = { source: a, albedo, bg, hide, labels, colors, clusters };
        return colorClusterCache;
      }
      function hintPixels(e) {
        const r = canvas.getBoundingClientRect(),
          x = Math.floor(((e.clientX - r.left) * appState.width) / r.width),
          y = Math.floor(((e.clientY - r.top) * appState.height) / r.height);
        if (x < 0 || x >= appState.width || y < 0 || y >= appState.height) return [];
        const cache = cachedColorClusters(),
          p = y * appState.width + x,
          id = cache.labels[p];
        if (id < 0) return [];
        const a = cache.source,
          key = (a.data[p * 4] << 16) | (a.data[p * 4 + 1] << 8) | a.data[p * 4 + 2];
        return $("hint-contiguous").checked ? cache.clusters[id] : cache.colors.get(key);
      }
      function commitSelectionEdit() {
        if (!editingHints()) return;
        const token = appState.edit.session,
          strength = token.mapStrength;
        token.mapStrength = 100;
        token.working = modifiedTexture(token).data;
        token.mapStrength = strength;
        appState.edit.hints.groups = [{ id: 1, direction: "none", tilt: 45 }];
        appState.edit.hints.brightness = appState.edit.hints.relativeBrightness ? 0 : 100;
      }
      function selectionOriginalTilt() {
        let sum = 0,
          count = 0;
        const data = appState.edit.session.working;
        for (let p = 0; p < appState.width * appState.height; p++)
          if (appState.edit.hints.surfaces[p]) {
            const v = [0, 1, 2].map((c) => (data[p * 4 + c] / 255) * 2 - 1),
              len = Math.hypot(...v) || 1;
            sum += (Math.acos(Math.max(-1, Math.min(1, v[2] / len))) * 180) / Math.PI;
            count++;
          }
        return count ? sum / count : 45;
      }
      function selectionHasMixedNormals() {
        if (!editingHints() || appState.edit.session.kind !== "normal") return false;
        const data = appState.edit.session.working;
        let first = null;
        for (let p = 0; p < appState.width * appState.height; p++) {
          if (!appState.edit.hints.surfaces[p]) continue;
          const v = [data[p * 4], data[p * 4 + 1], data[p * 4 + 2]];
          if (!first) first = v;
          else if (v.some((value, c) => value !== first[c])) return true;
        }
        return false;
      }
      function averageSelectionDirection() {
        const sum = [0, 0, 0],
          data = appState.edit.session.working;
        for (let p = 0; p < appState.width * appState.height; p++)
          if (appState.edit.hints.surfaces[p]) {
            const v = [0, 1, 2].map((c) => (data[p * 4 + c] / 255) * 2 - 1),
              len = Math.hypot(...v) || 1;
            for (let c = 0; c < 3; c++) sum[c] += v[c] / len;
          }
        const len = Math.hypot(...sum) || 1;
        return sum.map((v) => v / len);
      }
      function markHints(e, first = false) {
        const pixels = hintPixels(e);
        if (!pixels.length) {
          if (!e.altKey) clearModifierSelection();
          return;
        }
        if (e.altKey) {
          const selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light;
          if (!pixels.some((p) => selection[p])) return;
          saveHintUndo();
          commitSelectionEdit();
          for (const p of pixels) {
            selection[p] = 0;
            if (appState.edit.hints.mergedOutline) appState.edit.hints.mergedOutline[p] = 0;
          }
          if (appState.edit.session.kind === "normal") {
            const tilt = selectionOriginalTilt();
            appState.edit.hints.groups[0].tilt = tilt;
            appState.edit.hints.groups[0].baseTilt = tilt;
          }
          updateHintControls();
          previewGeneration();
          requestDraw();
          return;
        }
        if (first) saveHintUndo();
        const selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light,
          removing = pixels.every((p) => selection[p] === 1);
        if (removing || !e.shiftKey) commitSelectionEdit();
        if (appState.edit.hints.mergedOutline) for (const p of pixels) appState.edit.hints.mergedOutline[p] = 0;
        if (appState.edit.session.kind === "normal") {
          const id = 1,
            toggle = pixels.every((p) => appState.edit.hints.surfaces[p] === id);
          if (!toggle && !e.shiftKey) appState.edit.hints.surfaces.fill(0);
          for (const p of pixels) appState.edit.hints.surfaces[p] = toggle ? 0 : id;
        } else {
          const toggle = pixels.every((p) => appState.edit.hints.light[p] === 1),
            adding = !toggle;
          if (adding && !e.shiftKey) appState.edit.hints.light.fill(0);
          const hadSelection = appState.edit.hints.light.some((value) => value === 1);
          if (adding && !hadSelection && !appState.edit.hints.relativeBrightness) {
            const source = appState.edit.session.working;
            let sum = 0;
            for (const p of pixels)
              sum +=
                0.2126 * source[p * 4] + 0.7152 * source[p * 4 + 1] + 0.0722 * source[p * 4 + 2];
            appState.edit.hints.brightness = Number(((sum / pixels.length / 255) * 100).toFixed(4));
          }
          for (const p of pixels) appState.edit.hints.light[p] = adding ? 1 : 0;
        }
        if (appState.edit.session.kind === "normal" && appState.edit.hints.groups[0].direction === "none") {
          const tilt = selectionOriginalTilt();
          appState.edit.hints.groups[0].tilt = tilt;
          appState.edit.hints.groups[0].baseTilt = tilt;
        }
        updateHintControls();
        previewGeneration();
        requestDraw();
      }

      function drawHintOverlay(ctx, rect, viewportRect, pixelRatio) {
        if (!editingHints() || !appState.edit.hints) return;
        const scale = rect.width / appState.width;
        ctx.save();
        ctx.setTransform(
          pixelRatio * scale,
          0,
          0,
          pixelRatio * scale,
          (rect.left - viewportRect.left) * pixelRatio,
          (rect.top - viewportRect.top) * pixelRatio,
        );
        const selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light;
        if (
          !selectionBoundaryCache ||
          selectionBoundaryCache.selection !== selection ||
          selectionBoundaryCache.revision !== selectionBoundaryRevision ||
          selectionBoundaryCache.w !== appState.width ||
          selectionBoundaryCache.h !== appState.height
        ) {
          const boundary = new Path2D();
          for (let p = 0; p < appState.width * appState.height; p++) {
            if (!selection[p]) continue;
            const x = p % appState.width,
              y = (p / appState.width) | 0;
            if (y === 0 || !selection[p - appState.width]) {
              boundary.moveTo(x, y);
              boundary.lineTo(x + 1, y);
            }
            if (x === appState.width - 1 || !selection[p + 1]) {
              boundary.moveTo(x + 1, y);
              boundary.lineTo(x + 1, y + 1);
            }
            if (y === appState.height - 1 || !selection[p + appState.width]) {
              boundary.moveTo(x + 1, y + 1);
              boundary.lineTo(x, y + 1);
            }
            if (x === 0 || !selection[p - 1]) {
              boundary.moveTo(x, y + 1);
              boundary.lineTo(x, y);
            }
          }

          selectionBoundaryCache = {
            selection,
            revision: selectionBoundaryRevision,
            w: appState.width,
            h: appState.height,
            path: boundary,
          };
        }
        const boundary = selectionBoundaryCache.path;
        ctx.lineWidth = 1 / scale;
        ctx.setLineDash([4 / scale, 4 / scale]);
        const phase = (Date.now() / 100) % 8;
        ctx.lineDashOffset = -phase / scale;
        ctx.strokeStyle = appState.edit.hints.selectionColor || "#6d99c5";
        ctx.stroke(boundary);
        ctx.lineDashOffset = (4 - phase) / scale;
        ctx.strokeStyle = "#101318";
        ctx.stroke(boundary);

        ctx.restore();
      }
      setInterval(() => {
        if (editingHints()) requestOverlayDraw();
      }, 100);
      $("hint-color").addEventListener("input", () => {
        sharedHintColor = $("hint-color").value;
        appState.edit.hints.selectionColor = sharedHintColor;
        try {
          localStorage.setItem("pixel-art-lighter-hint-color", sharedHintColor);
        } catch {}
        requestOverlayDraw();
      });
      document.querySelectorAll("[data-direction]").forEach((button) =>
        button.addEventListener("click", () => {
          ensureHints();
          if (!appState.edit.hints.surfaces.some((v) => v)) return;
          saveHintUndo();
          const group = appState.edit.hints.groups[0];
          group.direction = button.dataset.direction;
          if (group.direction === "auto") {
            group.average = averageSelectionDirection();
            group.tilt = (Math.acos(Math.max(-1, Math.min(1, group.average[2]))) * 180) / Math.PI;
          }
          updateHintControls(false);
          previewGeneration();
        }),
      );
      for (const id of ["hint-direction", "hint-tilt"])
        $(id).addEventListener("input", () => {
          ensureHints();
          saveHintUndo();
          const group = appState.edit.hints.groups[0];
          if (group) {
            if (id === "hint-tilt" && group.direction === "none") {
              group.direction = "existing";
              group.baseTilt = selectionOriginalTilt();
            } else if (id === "hint-direction") group.direction = $("hint-direction").value;
            group.tilt = Number($("hint-tilt").value);
          }
          $("hint-tilt-value").textContent = $("hint-tilt").value + "°";
          updateHintControls(false);
          previewGeneration();
        });
      $("hint-relative").addEventListener("change", () => {
        ensureHints();
        saveHintUndo();
        const relative = $("hint-relative").value === "relative";
        let brightness = 0;
        if (!relative) {
          const data = modifiedTexture(appState.edit.session).data;
          let sum = 0,
            count = 0;
          for (let p = 0; p < appState.width * appState.height; p++)
            if (appState.edit.hints.light[p]) {
              sum += 0.2126 * data[p * 4] + 0.7152 * data[p * 4 + 1] + 0.0722 * data[p * 4 + 2];
              count++;
            }
          brightness = count ? Number(((sum / count / 255) * 100).toFixed(4)) : 100;
        }
        appState.edit.hints.relativeBrightness = relative;
        appState.edit.hints.brightness = brightness;
        updateHintControls(false);
        previewGeneration();
      });
      $("hint-brightness").addEventListener("input", () => {
        saveHintUndo();
        appState.edit.hints.brightness = Number($("hint-brightness").value);
        $("hint-brightness-value").textContent = appState.edit.hints.brightness + "%";
        updateHintControls(false);
        previewGeneration();
      });
      onShortcut((e) => {
        if (
          !editingHints() ||
          e.defaultPrevented ||
          !(e.ctrlKey || e.metaKey) ||
          e.altKey ||
          e.key.toLowerCase() !== "z"
        )
          return;
        if (
          shortcutContextBlocked(e.target)
        )
          return;
        e.preventDefault();
        const button = $(e.shiftKey ? "hint-redo" : "hint-undo");
        if (!button.disabled) {
          button.click();
          button.animate(
            [
              { backgroundColor: "#355574", color: "#fff", borderColor: "#c8d7e8" },
              { backgroundColor: "#272d36", color: "#a8b7c8", borderColor: "#596373" },
            ],
            { duration: 350, easing: "ease-out" },
          );
        }
      });
      $("hint-undo").addEventListener("click", undoHintEdit);
      $("hint-redo").addEventListener("click", redoHintEdit);
      let selectionHoleCache = null;
      function findSelectionHoles() {
        if (!editingHints()) return [];
        const selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light,
          source = selectionSourceTexture(),
          albedo = appState.textures.albedo,
          bg = $("bg-color").value,
          hide = $("hide-bg").checked;
        if (
          selectionHoleCache &&
          selectionHoleCache.selection === selection &&
          selectionHoleCache.revision === selectionBoundaryRevision &&
          selectionHoleCache.source === source &&
          selectionHoleCache.albedo === albedo &&
          selectionHoleCache.bg === bg &&
          selectionHoleCache.hide === hide
        )
          return selectionHoleCache.pixels;
        const pixels = computeSelectionHoles();
        selectionHoleCache = {
          selection,
          revision: selectionBoundaryRevision,
          source,
          albedo,
          bg,
          hide,
          pixels,
        };
        return pixels;
      }
      function computeSelectionHoles() {
        if (!editingHints()) return [];
        const selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light,
          a = appState.textures.albedo,
          N = appState.width * appState.height,
          seen = new Uint8Array(N),
          added = [],
          bg = rgb($("bg-color").value),
          hide = $("hide-bg").checked;
        const clusters = cachedColorClusters(),
          selectedClusters = new Set();
        for (let p = 0; p < N; p++)
          if (selection[p] && clusters.labels[p] >= 0) {
            selectedClusters.add(clusters.labels[p]);
            if (selectedClusters.size > 1) break;
          }
        if (selectedClusters.size < 2) return [];
        const valid = (p) =>
          a.data[p * 4 + 3] > 0 &&
          !(
            hide &&
            a.data[p * 4] === bg[0] &&
            a.data[p * 4 + 1] === bg[1] &&
            a.data[p * 4 + 2] === bg[2]
          );
        for (let start = 0; start < N; start++) {
          if (seen[start] || selection[start] || !valid(start)) continue;
          const pixels = [start];
          seen[start] = 1;
          let enclosed = true;
          for (let i = 0; i < pixels.length; i++) {
            const p = pixels[i],
              x = p % appState.width,
              y = (p / appState.width) | 0;
            if (!x || x === appState.width - 1 || !y || y === appState.height - 1) enclosed = false;
            const neighbors = [];
            if (x) neighbors.push(p - 1);
            if (x < appState.width - 1) neighbors.push(p + 1);
            if (y) neighbors.push(p - appState.width);
            if (y < appState.height - 1) neighbors.push(p + appState.width);
            for (const q of neighbors) {
              if (!valid(q)) {
                enclosed = false;
                continue;
              }
              if (!selection[q] && !seen[q]) {
                seen[q] = 1;
                pixels.push(q);
              }
            }
          }
          if (enclosed && pixels.length <= 4) added.push(...pixels);
        }
        return added;
      }
      function fillSelectionHoles() {
        const added = findSelectionHoles();
        if (!added.length) return;
        const selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light;
        saveHintUndo();
        for (const p of added) {
          selection[p] = 1;
          if (appState.edit.hints.mergedOutline) appState.edit.hints.mergedOutline[p] = 0;
        }
        updateHintControls();
        previewGeneration();
        requestDraw();
      }
      $("hint-fill-holes").addEventListener("click", fillSelectionHoles);
      function mergeSelectedOutlines() {
        if (!editingHints()) return;
        const a = appState.textures.albedo,
          selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light,
          bg = rgb($("bg-color").value),
          added = [],
          seen = new Uint8Array(appState.width * appState.height),
          merged = appState.edit.hints.mergedOutline || new Uint8Array(appState.width * appState.height);
        const valid = (p) =>
          p >= 0 &&
          p < appState.width * appState.height &&
          a.data[p * 4 + 3] > 0 &&
          !(
            $("hide-bg").checked &&
            a.data[p * 4] === bg[0] &&
            a.data[p * 4 + 1] === bg[1] &&
            a.data[p * 4 + 2] === bg[2]
          );
        const same = (p, q) =>
          valid(q) &&
          a.data[p * 4] === a.data[q * 4] &&
          a.data[p * 4 + 1] === a.data[q * 4 + 1] &&
          a.data[p * 4 + 2] === a.data[q * 4 + 2];
        const brightness = (p) =>
          0.2126 * a.data[p * 4] + 0.7152 * a.data[p * 4 + 1] + 0.0722 * a.data[p * 4 + 2];
        const neighbors = (p) => {
          const x = p % appState.width,
            y = (p / appState.width) | 0,
            n = [];
          if (x) n.push(p - 1);
          if (x < appState.width - 1) n.push(p + 1);
          if (y) n.push(p - appState.width);
          if (y < appState.height - 1) n.push(p + appState.width);
          return n;
        };
        for (let start = 0; start < appState.width * appState.height; start++) {
          if (seen[start] || !valid(start)) continue;
          const cluster = [start];
          seen[start] = 1;
          let thick = false;
          for (let i = 0; i < cluster.length; i++) {
            const p = cluster[i],
              x = p % appState.width,
              y = (p / appState.width) | 0;
            for (const q of neighbors(p))
              if (!seen[q] && same(start, q)) {
                seen[q] = 1;
                cluster.push(q);
              }
            if (
              x < appState.width - 1 &&
              y < appState.height - 1 &&
              same(start, p + 1) &&
              same(start, p + appState.width) &&
              same(start, p + appState.width + 1)
            )
              thick = true;
          }
          if (thick) continue;
          for (const p of cluster)
            if (
              !selection[p] &&
              neighbors(p).some(
                (q) => selection[q] && !merged[q] && brightness(p) + 6 < brightness(q) * 0.8,
              )
            )
              added.push(p);
        }
        if (!added.length) return;
        saveHintUndo();
        appState.edit.hints.mergedOutline = merged;
        for (const p of added) {
          selection[p] = 1;
          merged[p] = 1;
        }
        updateHintControls();
        previewGeneration();
        requestDraw();
      }
      $("hint-merge-outlines").addEventListener("click", mergeSelectedOutlines);
      function clearModifierSelection() {
        if (!editingHints()) return;
        const selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light;
        if (!selection.some((v) => v)) return;
        saveHintUndo();
        commitSelectionEdit();
        appState.edit.hints.mergedOutline = null;
        if (appState.edit.session.kind === "normal") {
          appState.edit.hints.surfaces.fill(0);
          appState.edit.hints.groups = [{ id: 1, direction: "none", tilt: 45 }];
        } else appState.edit.hints.light.fill(0);
        updateHintControls();
        previewGeneration();
        requestDraw();
      }
      $("hint-clear").addEventListener("click", clearModifierSelection);
      onShortcut((e) => {
        if (
          !editingHints() ||
          e.defaultPrevented ||
          !e.ctrlKey ||
          e.shiftKey ||
          e.altKey ||
          e.metaKey ||
          shortcutContextBlocked(e.target)
        )
          return;
        const id = { d: "hint-clear", f: "hint-fill-holes", m: "hint-merge-outlines" }[
          e.key.toLowerCase()
        ];
        if (!id) return;
        e.preventDefault();
        const button = $(id);
        if (!button.disabled) button.click();
      });

      let selectionTool = "wand",
        selectionGesture = null;
      try {
        const saved = localStorage.getItem("pixel-art-lighter-selection-tool");
        if (["wand", "pencil", "marquee"].includes(saved)) selectionTool = saved;
      } catch {}
      function updateSelectionTools() {
        document.querySelectorAll("[data-selection-tool]").forEach((button) => {
          const active = button.dataset.selectionTool === selectionTool;
          button.classList.toggle("selected", active);
          button.setAttribute("aria-pressed", String(active));
        });
        $("hint-selection-source").disabled = selectionTool !== "wand";
        $("hint-contiguous").disabled = selectionTool !== "wand";
        $("hint-contiguous")
          .closest("label")
          .classList.toggle("contiguous-disabled", selectionTool !== "wand");
        const lines =
          selectionTool === "wand"
            ? [
                "Click - Select/deselect pixel cluster",
                "Drag - Select multiple pixel clusters",
                "Shift+Click or Drag - Add to selection",
                "Alt+Click or Drag - Remove from selection",
              ]
            : selectionTool === "pencil"
              ? [
                  "Click or Drag - Draw pixel selection",
                  "Shift+Drag - Add to selection",
                  "Alt+Drag - Remove from selection",
                ]
              : [
                  "Drag - Select a rectangle",
                  "Shift+Drag - Add to selection",
                  "Alt+Drag - Remove from selection",
                ];
        const help = $("hint-help");
        help.replaceChildren();
        for (const text of lines) {
          const li = document.createElement("li");
          renderShortcutText(li, text);
          help.appendChild(li);
        }
      }
      onShortcut((e) => {
        if (
          !editingHints() ||
          e.defaultPrevented ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          shortcutContextBlocked(e.target)
        )
          return;
        const tool = { w: "wand", b: "pencil", m: "marquee" }[e.key.toLowerCase()];
        if (tool) {
          e.preventDefault();
          document.querySelector('[data-selection-tool="' + tool + '"]').click();
        }
      });
      document.querySelectorAll("[data-selection-tool]").forEach((button) =>
        button.addEventListener("click", () => {
          selectionTool = button.dataset.selectionTool;
          try {
            localStorage.setItem("pixel-art-lighter-selection-tool", selectionTool);
          } catch {}
          updateSelectionTools();
          updateHandCursor();
        }),
      );
      updateSelectionTools();
      function selectionPoint(e) {
        const rect = canvas.getBoundingClientRect();
        return {
          x: Math.floor(((e.clientX - rect.left) * appState.width) / rect.width),
          y: Math.floor(((e.clientY - rect.top) * appState.height) / rect.height),
        };
      }
      function selectablePixel(x, y) {
        if (x < 0 || x >= appState.width || y < 0 || y >= appState.height) return false;
        const data = appState.textures.albedo.data,
          p = (y * appState.width + x) * 4,
          bg = rgb($("bg-color").value);
        return (
          data[p + 3] > 0 &&
          !(
            $("hide-bg").checked &&
            data[p] === bg[0] &&
            data[p + 1] === bg[1] &&
            data[p + 2] === bg[2]
          )
        );
      }
      function applySelectionPixel(x, y, subtract) {
        if (!selectablePixel(x, y)) return;
        const p = y * appState.width + x,
          selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light;
        selection[p] = subtract ? 0 : 1;
        if (appState.edit.hints.mergedOutline) appState.edit.hints.mergedOutline[p] = 0;
      }
      function selectionLine(from, to, subtract) {
        let x = from.x,
          y = from.y;
        const dx = Math.abs(to.x - x),
          sx = x < to.x ? 1 : -1,
          dy = -Math.abs(to.y - y),
          sy = y < to.y ? 1 : -1;
        let err = dx + dy;
        for (;;) {
          applySelectionPixel(x, y, subtract);
          if (x === to.x && y === to.y) break;
          const e = 2 * err;
          if (e >= dy) {
            err += dy;
            x += sx;
          }
          if (e <= dx) {
            err += dx;
            y += sy;
          }
        }
      }
      function refreshDrawnSelection() {
        if (appState.edit.session.kind === "normal" && appState.edit.hints.groups[0].direction === "none") {
          const tilt = selectionOriginalTilt();
          appState.edit.hints.groups[0].tilt = tilt;
          appState.edit.hints.groups[0].baseTilt = tilt;
        }
        updateHintControls();
        previewGeneration();
        requestDraw();
      }
      const marqueePreview = document.createElement("div");
      marqueePreview.className = "selection-marquee-preview";
      marqueePreview.hidden = true;
      viewport.parentElement.appendChild(marqueePreview);
      function updateMarqueePreview() {
        const g = selectionGesture,
          rect = canvas.getBoundingClientRect(),
          shell = viewport.parentElement.getBoundingClientRect(),
          left = Math.max(0, Math.min(g.start.x, g.last.x)),
          top = Math.max(0, Math.min(g.start.y, g.last.y)),
          right = Math.min(appState.width - 1, Math.max(g.start.x, g.last.x)),
          bottom = Math.min(appState.height - 1, Math.max(g.start.y, g.last.y));
        marqueePreview.hidden = right < left || bottom < top;
        marqueePreview.style.left = rect.left - shell.left + (left * rect.width) / appState.width + "px";
        marqueePreview.style.top = rect.top - shell.top + (top * rect.height) / appState.height + "px";
        marqueePreview.style.width = ((right - left + 1) * rect.width) / appState.width + "px";
        marqueePreview.style.height = ((bottom - top + 1) * rect.height) / appState.height + "px";
      }
      function wandStrokePixel(g, x, y) {
        if (x < 0 || x >= appState.width || y < 0 || y >= appState.height) return false;
        const p = y * appState.width + x,
          id = g.cache.labels[p];
        if (id < 0) return false;
        const data = g.cache.source.data,
          key = g.contiguous
            ? id
            : (data[p * 4] << 16) | (data[p * 4 + 1] << 8) | data[p * 4 + 2];
        if (g.visited.has(key)) return false;
        g.visited.add(key);
        const pixels = g.contiguous ? g.cache.clusters[id] : g.cache.colors.get(key),
          selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light;
        if (!g.undoSaved) {
          saveHintUndo();
          g.undoSaved = true;
        }
        let changed = false;
        for (const pixel of pixels) {
          const value = g.subtract ? 0 : 1;
          if (selection[pixel] !== value) {
            selection[pixel] = value;
            changed = true;
          }
          if (appState.edit.hints.mergedOutline) appState.edit.hints.mergedOutline[pixel] = 0;
        }
        return changed;
      }
      function wandStrokeLine(g, from, to) {
        let x = Math.max(-1, Math.min(appState.width, from.x)),
          y = Math.max(-1, Math.min(appState.height, from.y));
        const tx = Math.max(-1, Math.min(appState.width, to.x)),
          ty = Math.max(-1, Math.min(appState.height, to.y)),
          dx = Math.abs(tx - x),
          sx = x < tx ? 1 : -1,
          dy = -Math.abs(ty - y),
          sy = y < ty ? 1 : -1;
        let err = dx + dy,
          changed = false;
        for (;;) {
          changed = wandStrokePixel(g, x, y) || changed;
          if (x === tx && y === ty) break;
          const e = 2 * err;
          if (e >= dy) {
            err += dy;
            x += sx;
          }
          if (e <= dx) {
            err += dx;
            y += sy;
          }
        }
        return changed;
      }
      viewport.addEventListener(
        "pointerdown",
        (e) => {
          if (
            !selectingHints() ||
            selectionTool !== "wand" ||
            isSpaceHeld() ||
            e.ctrlKey ||
            e.button !== 0 ||
            e.target !== canvas
          )
            return;
          const pixels = hintPixels(e);
          if (!pixels.length) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          const selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light,
            undoSaved = !e.altKey || pixels.some((p) => selection[p]);
          const point = selectionPoint(e),
            cache = cachedColorClusters();
          markHints(e, true);
          selectionGesture = {
            id: e.pointerId,
            tool: "wand",
            subtract: e.altKey,
            start: point,
            last: point,
            clientX: e.clientX,
            clientY: e.clientY,
            cache,
            contiguous: $("hint-contiguous").checked,
            visited: new Set(),
            dragged: false,
            undoSaved,
          };
          hintCursor = { x: e.clientX, y: e.clientY };
          viewport.setPointerCapture(e.pointerId);
        },
        true,
      );
      viewport.addEventListener(
        "pointermove",
        (e) => {
          const g = selectionGesture;
          if (!g || g.tool !== "wand" || g.id !== e.pointerId) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          const point = selectionPoint(e);
          let changed = false;
          if (!g.dragged && Math.hypot(e.clientX - g.clientX, e.clientY - g.clientY) >= 3) {
            g.dragged = true;
            changed = wandStrokePixel(g, g.start.x, g.start.y);
          }
          if (g.dragged) {
            changed = wandStrokeLine(g, g.last, point) || changed;
            g.last = point;
            if (changed) refreshDrawnSelection();
          }
          hintCursor = { x: e.clientX, y: e.clientY };
          if ($("follow-mouse").checked) position(e);
          else requestOverlayDraw();
        },
        true,
      );

      viewport.addEventListener(
        "pointerdown",
        (e) => {
          if (
            !selectingHints() ||
            selectionTool === "wand" ||
            isSpaceHeld() ||
            e.ctrlKey ||
            e.button !== 0
          )
            return;
          e.preventDefault();
          e.stopImmediatePropagation();
          saveHintUndo();
          const subtract = e.altKey,
            add = e.shiftKey && !subtract;
          if (!add) commitSelectionEdit();
          const selection = appState.edit.session.kind === "normal" ? appState.edit.hints.surfaces : appState.edit.hints.light;
          if (!add && !subtract) {
            selection.fill(0);
            appState.edit.hints.mergedOutline = null;
          }
          const point = selectionPoint(e);
          selectionGesture = {
            id: e.pointerId,
            tool: selectionTool,
            subtract,
            start: point,
            last: point,
          };
          viewport.setPointerCapture(e.pointerId);
          if (selectionTool === "pencil") {
            applySelectionPixel(point.x, point.y, subtract);
            refreshDrawnSelection();
          } else updateMarqueePreview();
        },
        true,
      );
      viewport.addEventListener(
        "pointermove",
        (e) => {
          const g = selectionGesture;
          if (!g || g.id !== e.pointerId) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          const point = selectionPoint(e);
          if (g.tool === "pencil") {
            selectionLine(g.last, point, g.subtract);
            g.last = point;
            refreshDrawnSelection();
          } else {
            g.last = point;
            updateMarqueePreview();
          }
          if ($("follow-mouse").checked) position(e);
        },
        true,
      );
      function endSelectionGesture(e) {
        const g = selectionGesture;
        if (!g || g.id !== e.pointerId) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (g.tool === "marquee" && e.type !== "pointercancel") {
          g.last = selectionPoint(e);
          const left = Math.max(0, Math.min(g.start.x, g.last.x)),
            right = Math.min(appState.width - 1, Math.max(g.start.x, g.last.x)),
            top = Math.max(0, Math.min(g.start.y, g.last.y)),
            bottom = Math.min(appState.height - 1, Math.max(g.start.y, g.last.y));
          for (let y = top; y <= bottom; y++)
            for (let x = left; x <= right; x++) applySelectionPixel(x, y, g.subtract);
        }
        selectionGesture = null;
        marqueePreview.hidden = true;
        if (viewport.hasPointerCapture(e.pointerId)) viewport.releasePointerCapture(e.pointerId);
        refreshDrawnSelection();
      }
      for (const type of ["pointerup", "pointercancel"])
        viewport.addEventListener(type, endSelectionGesture, true);

      let selectionShiftHeld = false,
        selectionAltHeld = false;
      const selectionCursorSet = {};
      for (const tool of ["wand", "pencil", "marquee"])
        for (const mode of ["normal", "add", "subtract"]) {
          const icon =
              tool === "wand"
                ? '<g transform="translate(.5 1.5) scale(.9)"><path d="m5 8 12 12 3-3L8 5zM7 2v4M5 4h4M11 9l-2 2"/></g>'
                : tool === "pencil"
                  ? '<g transform="translate(1 2) scale(.75)"><path d="m4 16-1 5 5-1L20 8l-5-5zM13 5l5 5M4 16l4 4"/></g>'
                  : '<path d="M10 4v5M10 15v5M2 12h5M13 12h5"/>',
            badge =
              mode === "add"
                ? '<path d="M23 4v6M20 7h6"/>'
                : mode === "subtract"
                  ? '<path d="M20 7h6"/>'
                  : "";
          const adjustedBadge =
            tool === "marquee" ? '<g transform="translate(0 -2)">' + badge + "</g>" : badge;
          const svg =
              '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><g fill="none" stroke="#111820" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
              icon +
              adjustedBadge +
              '</g><g fill="none" stroke="#f2f5f8" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">' +
              icon +
              adjustedBadge +
              "</g></svg>",
            hotspot = tool === "pencil" ? "3 18" : tool === "wand" ? "6 6" : "10 12";
          selectionCursorSet[tool + "-" + mode] =
            'url("data:image/svg+xml,' +
            encodeURIComponent(svg) +
            '") ' +
            hotspot +
            ", crosshair";
        }

      window.addEventListener("keydown", (e) => {
        if (e.key === "Shift") selectionShiftHeld = true;
        if (e.key === "Alt") {
          selectionAltHeld = true;
          if (selectingHints()) e.preventDefault();
        }
        updateHandCursor();
      });
      window.addEventListener("keyup", (e) => {
        if (e.key === "Shift") selectionShiftHeld = false;
        if (e.key === "Alt") selectionAltHeld = false;
        updateHandCursor();
      });
      window.addEventListener("blur", () => {
        selectionShiftHeld = false;
        selectionAltHeld = false;
        updateHandCursor();
      });
      function currentSelectionCursor() {
        return selectionCursorSet[
          selectionTool +
            "-" +
            (selectionAltHeld ? "subtract" : selectionShiftHeld ? "add" : "normal")
        ];
      }
      function freshHints() {
        return processor.createHints(appState.width, appState.height, sharedHintColor);
      }

      function setSelectionCursor(cursor) {
        hintCursor = cursor;
      }
      function cancelSelectionGesture() {
        selectionGesture = null;
        marqueePreview.hidden = true;
        hintCursor = null;
      }
      function getSelectionColor() {
        return sharedHintColor;
      }
      function getSelectionRevision() {
        return selectionBoundaryRevision;
      }
      return Object.freeze({
        cancelSelectionGesture,
        clearModifierSelection,
        currentSelectionCursor,
        drawHintOverlay,
        editingHints,
        ensureHints,
        freshHints,
        getSelectionColor,
        getSelectionRevision,
        markHints,
        saveHintUndo,
        selectingHints,
        setSelectionCursor,
        updateHintControls,
      });
    }
