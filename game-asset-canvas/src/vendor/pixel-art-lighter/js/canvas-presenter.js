// Pixel Art Lighter v3.6.1 — createCanvasPresenter
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 4240-4712（MIT License, (c) 2026 Red Hat Sprite）
// 拆分仅做两处机械变换：加 export 前缀、统一 LF 行尾；逻辑未改动。

export function createCanvasPresenter({
      appState,
      uiControls,
      processor,
      fileAccess,
      compatibleTexture,
      drawHintOverlay,
      editingHints,
      getSelectionRevision,
      previewGeneration,
      saveHintUndo,
      sliderNumber,
      updateHandCursor,
      updateHintControls,
      updatePanHint,
    }) {
      const { element: $ } = uiControls;
      const canvas = $("canvas"), ctx = canvas.getContext("2d");
      const viewport = $("canvas-viewport");
      let queued = false;
      function updateTextureButtons() {
        const busy = !!appState.edit.session;
        $("export-canvas").disabled = busy || !appState.textures.albedo;
        for (const kind of ["albedo", "normal", "mask"]) {
          $("open-" + kind).disabled = busy;
          $("clear-" + kind).disabled = busy || !appState.textures[kind];
        }
        for (const kind of ["normal", "mask"]) {
          $("generate-" + kind).disabled = busy || !appState.textures.albedo;
          $("modify-" + kind).disabled = busy || !appState.textures[kind] || !appState.textures.albedo;
          $("export-" + kind).disabled = busy || fileAccess.saving.has(kind) || !appState.textures[kind];
        }
      }
      function requestDraw() {
        updateTextureButtons();
        updatePanHint();
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          draw();
        });
      }

      function updateMapStatus() {
        const node = $("loaded-status");
        if (!node.querySelector("[data-map-status]")) {
          for (const [kind, label] of [
            ["albedo", "Albedo"],
            ["normal", "Normal Map"],
            ["mask", "Light Mask"],
          ]) {
            const item = document.createElement("span");
            item.dataset.mapStatus = kind;
            item.textContent = label;
            node.appendChild(item);
          }
        }
        for (const item of node.querySelectorAll("[data-map-status]")) {
          const loaded = !!appState.textures[item.dataset.mapStatus];
          item.classList.toggle("missing", !loaded);
          item.setAttribute(
            "aria-label",
            item.textContent + (loaded ? " available" : " not loaded"),
          );
        }
      }
      function draw() {
        document.querySelectorAll(".reset").forEach((button) => {
          const id = button.dataset.slider,
            atDefault = Math.abs(sliderNumber(id) - Number($(id).defaultValue)) < 0.000001;
          button.classList.toggle("at-default", atDefault);
          button.disabled = atDefault;
        });
        for (const [id, label, suffix] of [
          ["height", "height-value", " px"],
          ["falloff", "falloff-value", " px"],
          ["power", "power-value", ""],
          ["ambient", "ambient-value", "%"],
          ["mask-strength", "mask-value", "%"],
        ])
          if (!$(label).querySelector("input"))
            $(label).textContent =
              (id === "power"
                ? Number(sliderNumber(id).toFixed(1))
                : Math.trunc(sliderNumber(id))) + suffix;
        $("resolution").textContent = appState.textures.albedo ? appState.width + " × " + appState.height : "";
        updateMapStatus();
        const a = appState.textures.albedo;
        if (!a) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          drawScrollbarUnderlay();
          return;
        }
        ctx.putImageData(
          renderPixels(
            ctx,
            appState.edit.session &&
              $(appState.edit.session.mode === "modify" ? "modifier-show-texture" : "generator-show-texture")
                .checked
              ? appState.edit.session.kind
              : $("view").value,
          ),
          0,
          0,
        );
        drawOverlays();
      }

      let overlayQueued = false;
      function requestOverlayDraw() {
        if (overlayQueued) return;
        overlayQueued = true;
        requestAnimationFrame(() => {
          overlayQueued = false;
          if (!queued) drawOverlays();
        });
      }
      const normalSphereFaces = [];
      let normalSphereSummary = null,
        normalSphereHighlight = null;
      function buildNormalSphere() {
        const svg = $("normal-direction-sphere"),
          ns = "http://www.w3.org/2000/svg",
          radius = 56;
        const point = (tilt, angle) => [
          64 + radius * Math.sin(tilt) * Math.cos(angle),
          64 - radius * Math.sin(tilt) * Math.sin(angle),
        ];
        function face(points, vector) {
          const polygon = document.createElementNS(ns, "polygon");
          polygon.setAttribute("points", points.map((p) => p.join(",")).join(" "));
          polygon.setAttribute("stroke", "#626c78");
          polygon.setAttribute("stroke-width", ".6");
          svg.appendChild(polygon);
          const shade = Math.round(
              62 + 60 * Math.max(0, vector[0] * -0.35 + vector[1] * 0.45 + vector[2] * 0.8),
            ),
            base = "rgb(" + shade + "," + (shade + 5) + "," + (shade + 11) + ")";
          normalSphereFaces.push({ polygon, vector, base });
          polygon.setAttribute("role", "button");
          polygon.setAttribute("tabindex", "-1");
          const tilt = (Math.acos(Math.max(-1, Math.min(1, vector[2]))) * 180) / Math.PI;
          polygon.setAttribute(
            "aria-label",
            "Apply facet direction, " + Math.round(tilt) + " degrees tilt",
          );
          const apply = () => applySphereFacet(vector);
          polygon.addEventListener("click", apply);
          polygon.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              apply();
            }
          });
        }
        const bands = [0, 12, 28, 45, 65, 90].map((v) => (v * Math.PI) / 180),
          sectors = 12;
        face(
          Array.from({ length: sectors }, (_, i) =>
            point(bands[1], ((i - 0.5) * Math.PI * 2) / sectors),
          ),
          [0, 0, 1],
        );
        for (let ring = 1; ring < bands.length - 1; ring++)
          for (let i = 0; i < sectors; i++) {
            const a0 = ((i - 0.5) * Math.PI * 2) / sectors,
              a1 = ((i + 0.5) * Math.PI * 2) / sectors,
              t0 = bands[ring],
              t1 = bands[ring + 1],
              t = (t0 + t1) / 2,
              a = (a0 + a1) / 2;
            face(
              [point(t0, a0), point(t1, a0), point(t1, a1), point(t0, a1)],
              [Math.sin(t) * Math.cos(a), Math.sin(t) * Math.sin(a), Math.cos(t)],
            );
          }
      }
      function applySphereFacet(vector) {
        if (!editingHints() || appState.edit.session.kind !== "normal" || !appState.edit.hints.surfaces.some((v) => v))
          return;
        saveHintUndo();
        const group = appState.edit.hints.groups[0];
        group.direction = "facet";
        group.average = vector.slice();
        group.tilt = (Math.acos(Math.max(-1, Math.min(1, vector[2]))) * 180) / Math.PI;
        updateHintControls(false);
        previewGeneration();
        requestDraw();
      }
      function normalFaceIndex(vector) {
        let best = -1,
          score = -Infinity;
        for (let i = 0; i < normalSphereFaces.length; i++) {
          const dot = normalSphereFaces[i].vector.reduce((sum, v, c) => sum + v * vector[c], 0);
          if (dot > score) {
            score = dot;
            best = i;
          }
        }
        return best;
      }
      function updateNormalSphere() {
        if (!editingHints() || appState.edit.session.kind !== "normal") return;
        if (!normalSphereFaces.length) buildNormalSphere();
        const texture = appState.textures.normal,
          selection = appState.edit.hints.surfaces,
          color = appState.edit.hints.selectionColor || "#6d99c5";
        if (
          normalSphereSummary &&
          normalSphereSummary.texture === texture &&
          normalSphereSummary.selection === selection &&
          normalSphereSummary.revision === getSelectionRevision() &&
          normalSphereSummary.color === color
        )
          return;
        const sum = [0, 0, 0],
          votes = new Uint32Array(normalSphereFaces.length);
        let count = 0;
        if (texture && texture.w === appState.width && texture.h === appState.height)
          for (let p = 0; p < appState.width * appState.height; p++) {
            if (!selection[p] || !texture.data[p * 4 + 3]) continue;
            const vector = [0, 1, 2].map((c) => (texture.data[p * 4 + c] / 255) * 2 - 1),
              len = Math.hypot(...vector) || 1;
            for (let c = 0; c < 3; c++) {
              vector[c] /= len;
              sum[c] += vector[c];
            }
            if (vector[2] >= 0) votes[normalFaceIndex(vector)]++;
            count++;
          }
        const length = Math.hypot(...sum),
          coherence = count ? length / count : 0,
          mixed = count > 0 && (coherence < 0.95 || votes.filter((v) => v > 0).length > 1),
          mean = length > 1e-6 ? sum.map((v) => v / length) : null,
          best = mean && mean[2] >= 0 ? normalFaceIndex(mean) : -1;
        $("normal-direction-sphere").classList.toggle("has-selection", count > 0);
        normalSphereFaces.forEach((face, i) => {
          face.polygon.setAttribute("aria-disabled", String(!count));
          face.polygon.setAttribute("tabindex", count ? "0" : "-1");
          const active = count && !mixed && i === best,
            secondary = mixed && votes[i] > 0;
          face.polygon.setAttribute("fill", active || secondary ? color : face.base);
          face.polygon.setAttribute("fill-opacity", secondary && !active ? ".55" : "1");
          face.polygon.setAttribute("stroke", "#626c78");
          face.polygon.setAttribute("stroke-width", ".6");
        });
        if (!normalSphereHighlight) {
          normalSphereHighlight = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "polygon",
          );
          normalSphereHighlight.setAttribute("fill", "none");
          normalSphereHighlight.setAttribute("pointer-events", "none");
          normalSphereHighlight.setAttribute("stroke-linejoin", "round");
          $("normal-direction-sphere").appendChild(normalSphereHighlight);
        }
        normalSphereHighlight.setAttribute(
          "points",
          best >= 0 && count && !mixed
            ? normalSphereFaces[best].polygon.getAttribute("points")
            : "",
        );
        normalSphereHighlight.setAttribute("stroke", color);
        normalSphereHighlight.setAttribute("stroke-width", "1.5");
        let text = "";
        if (count) {
          if (mixed || !mean) text = "Mixed directions";
          else {
            const tilt = Math.round(
                (Math.acos(Math.max(-1, Math.min(1, mean[2]))) * 180) / Math.PI,
              ),
              angle = Math.atan2(mean[1], mean[0]),
              names = [
                "Right",
                "Upper right",
                "Up",
                "Upper left",
                "Left",
                "Lower left",
                "Down",
                "Lower right",
              ],
              direction =
                tilt < 8
                  ? "Front"
                  : mean[2] < 0
                    ? "Back-facing"
                    : names[(Math.round(angle / (Math.PI / 4)) + 8) % 8];
            text = (mixed ? "Mixed · " : "") + direction + " · " + tilt + "°";
          }
        }
        $("normal-direction-readout").textContent = text;
        $("normal-direction-sphere").setAttribute("aria-label", text);
        normalSphereSummary = { texture, selection, revision: getSelectionRevision(), color };
      }

      function drawScrollbarUnderlay() {
        const viewport = $("canvas-viewport"),
          layer = $("scrollbar-underlay"),
          context = layer.getContext("2d"),
          rect = viewport.getBoundingClientRect(),
          ratio = window.devicePixelRatio || 1;
        const width = Math.max(1, Math.round(rect.width * ratio)),
          height = Math.max(1, Math.round(rect.height * ratio));
        if (layer.width !== width) layer.width = width;
        if (layer.height !== height) layer.height = height;
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.clearRect(0, 0, rect.width, rect.height);
        const right = viewport.clientLeft + viewport.clientWidth,
          bottom = viewport.clientTop + viewport.clientHeight;
        if (!appState.textures.albedo || (right >= rect.width && bottom >= rect.height)) return;
        context.save();
        context.beginPath();
        context.rect(right, 0, rect.width - right, rect.height);
        context.rect(0, bottom, right, rect.height - bottom);
        context.clip();
        context.imageSmoothingEnabled = false;
        const image = canvas.getBoundingClientRect();
        context.drawImage(
          canvas,
          image.left - rect.left,
          image.top - rect.top,
          image.width,
          image.height,
        );
        drawHintOverlay(context, image, rect, ratio);
        context.restore();
      }
      function drawOverlays() {
        drawScrollbarUnderlay();
        updateNormalSphere();
        const overlay = $("cursor-overlay"),
          overlayCtx = overlay.getContext("2d"),
          hintOverlay = $("hint-cursor-overlay"),
          hintCtx = hintOverlay.getContext("2d"),
          overlayViewport = $("canvas-viewport"),
          viewportBounds = overlayViewport.getBoundingClientRect(),
          viewportRect = {
            left: viewportBounds.left + overlayViewport.clientLeft,
            top: viewportBounds.top + overlayViewport.clientTop,
            width: overlayViewport.clientWidth,
            height: overlayViewport.clientHeight,
          },
          pixelRatio = window.devicePixelRatio || 1,
          width = Math.max(1, Math.round(viewportRect.width * pixelRatio)),
          height = Math.max(1, Math.round(viewportRect.height * pixelRatio));
        for (const layer of [overlay, hintOverlay]) {
          layer.style.left = overlayViewport.clientLeft + "px";
          layer.style.top = overlayViewport.clientTop + "px";
          layer.style.width = viewportRect.width + "px";
          layer.style.height = viewportRect.height + "px";
          if (layer.width !== width) layer.width = width;
          if (layer.height !== height) layer.height = height;
          const context = layer.getContext("2d");
          context.setTransform(1, 0, 0, 1, 0, 0);
          context.clearRect(0, 0, width, height);
        }
        updateHandCursor();
        if (!appState.textures.albedo) return;
        const view =
            appState.edit.session &&
            $(appState.edit.session.mode === "modify" ? "modifier-show-texture" : "generator-show-texture")
              .checked
              ? appState.edit.session.kind
              : $("view").value,
          z = sliderNumber("height"),
          radius = sliderNumber("falloff"),
          power = sliderNumber("power");
        drawHintOverlay(overlayCtx, canvas.getBoundingClientRect(), viewportRect, pixelRatio);
        if ($("show-marker").value !== "off" && view === "lit") {
          const ctx = overlayCtx,
            imageRect = canvas.getBoundingClientRect(),
            scale = imageRect.width / appState.width;
          ctx.setTransform(
            pixelRatio * scale,
            0,
            0,
            pixelRatio * scale,
            (imageRect.left - viewportRect.left) * pixelRatio,
            (imageRect.top - viewportRect.top) * pixelRatio,
          );

          const stem = Math.round((55 * Math.log1p(Math.max(0, z - 1) / 100)) / Math.log(6)),
            cx = Math.round(appState.light.x),
            cy = Math.round(appState.light.y),
            by = cy - stem;
          ctx.save();
          ctx.fillStyle = $("light-color").value;
          const cursorOpacity = Math.max(0, Math.min(1, power)),
            cursorGrowth = -Math.expm1(-Math.max(0, power) / 6),
            cursorHaloRadius = Math.round(2 + 9 * cursorGrowth),
            cursorCoreRadius =
              power >= 0.75
                ? Math.max(3, Math.round(1 + 5 * cursorGrowth))
                : Math.round(1 + 5 * cursorGrowth);
          function dot(x, y, alpha = 1) {
            ctx.globalAlpha = alpha * cursorOpacity;
            ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
          }
          function ring(x, y, r, alpha, dashed = false) {
            r = Math.max(1, Math.round(r));
            let a = r,
              b = 0,
              err = 1 - r;
            while (a >= b) {
              if (!dashed || Math.floor(b / 4) % 2 === 0)
                for (const [dx, dy] of [
                  [a, b],
                  [b, a],
                  [-b, a],
                  [-a, b],
                  [-a, -b],
                  [-b, -a],
                  [b, -a],
                  [a, -b],
                ])
                  dot(x + dx, y + dy, alpha);
              b++;
              if (err < 0) err += 2 * b + 1;
              else {
                a--;
                err += 2 * (b - a) + 1;
              }
            }
          }

          function disk(x, y, r, alpha) {
            r = Math.max(1, Math.round(r));
            const edge = r - 0.5;
            ctx.globalAlpha = alpha * cursorOpacity;
            for (let dy = -(r - 1); dy < r; dy++) {
              const span = Math.floor(Math.sqrt(edge * edge - dy * dy));
              ctx.fillRect(x - span, y + dy, span * 2 + 1, 1);
            }
          }
          if ($("show-marker").value === "simple") {
            disk(cx, cy, cursorHaloRadius, 0.12 + Math.min(1, power / 6) * 0.2);
            disk(cx, cy, cursorCoreRadius, 1);
          } else {
            ring(
              cx,
              by,
              Math.min(radius, Math.ceil(Math.hypot(appState.width, appState.height) + Math.abs(stem)) + 1),
              0.3 + Math.min(1, power / 6) * 0.3,
              true,
            );
            for (let y = Math.max(0, by); y <= cy; y++) dot(cx, y, 0.35);
            disk(cx, cy, 1, 0.8);
            disk(cx, by, cursorHaloRadius, 0.12 + Math.min(1, power / 6) * 0.2);
            disk(cx, by, cursorCoreRadius, 1);
          }
          ctx.restore();
        }
      }

      function renderPixels(target, view) {
        const settings = uiControls.readLighting(sliderNumber);
        appState.lighting.settings = settings;
        return processor.renderPixels(target.createImageData(appState.width, appState.height), {
          width: appState.width,
          height: appState.height,
          albedo: appState.textures.albedo,
          normal: compatibleTexture("normal"),
          mask: compatibleTexture("mask"),
          normals: appState.render.normals,
          albedoLinear: appState.render.albedoLinear,
          lightX: appState.light.x,
          lightY: appState.light.y,
        }, { ...settings, view });
      }
      return Object.freeze({ renderPixels, requestDraw, requestOverlayDraw, updateTextureButtons });
    }
