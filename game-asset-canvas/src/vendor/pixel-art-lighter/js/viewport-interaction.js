// Pixel Art Lighter v3.6.1 — createViewportInteraction
// 源自单文件 Pixel-Art-Lighter-v3.6.1.html 原始行 6301-6772（MIT License, (c) 2026 Red Hat Sprite）
// 拆分仅做两处机械变换：加 export 前缀、统一 LF 行尾；逻辑未改动。

export function createViewportInteraction({
      appState,
      uiControls,
      clearModifierSelection,
      currentSelectionCursor,
      editingHints,
      markHints,
      requestDraw,
      requestOverlayDraw,
      selectingHints,
      setSelectionCursor,
      setSliderValue,
      sliderNumber,
    }) {
      const {
        element: $,
        setRangeValue,
        shortcutContextBlocked,
        onShortcut,
        renderShortcutText,
      } = uiControls;
      const canvas = $("canvas");
      let zoom = 100,
        zoomInitialized = false;
      const viewport = $("canvas-viewport");
      function canPan() {
        return (
          viewport.scrollWidth > viewport.clientWidth ||
          viewport.scrollHeight > viewport.clientHeight
        );
      }
      function updatePanHint() {
        const hint = document.querySelector(".pan-hint"),
          parts = [];
        if (canPan()) parts.push("Hold Space to Pan");
        if (
          appState.edit.session &&
          !$(appState.edit.session.mode === "modify" ? "modifier-show-texture" : "generator-show-texture")
            .checked
        )
          parts.push(
            $("follow-mouse").checked
              ? "Ctrl+Click to Lock Light"
              : "Ctrl+Click to Set Light Position",
          );
        const text = parts.length ? parts[parts.length - 1] : "";
        if (hint.textContent !== text) renderShortcutText(hint, text);
        hint.hidden = !parts.length;
      }
      new ResizeObserver(updatePanHint).observe(viewport);
      function positionToolPopup(popup) {
        if (!popup.dataset.dragged) {
          const rect = viewport.getBoundingClientRect();
          if (popup.id === "modifier" || popup.id === "generator") {
            popup.style.right = "auto";
            popup.style.left = Math.max(12, Math.min(window.innerWidth - popup.offsetWidth - 12, rect.right - rect.width * 0.15)) + "px";
            popup.style.maxHeight = Math.max(80, window.innerHeight - 64) + "px";
            const height = popup.getBoundingClientRect().height;
            popup.style.top =
              Math.max(
                12,
                Math.min(
                  Math.max(12, window.innerHeight - height - 12),
                  rect.top + rect.height / 2 - height / 2,
                ),
              ) + "px";
          } else
            popup.style.top =
              Math.max(12, Math.min(window.innerHeight - 48, rect.top + 12)) + "px";
        }
        popup.style.maxHeight =
          Math.max(80, window.innerHeight - parseFloat(popup.style.top) - 24) + "px";
      }
      for (const id of ["generator", "modifier"]) {
        const popup = $(id),
          heading = popup.querySelector(".generator-heading");
        let drag = null;
        heading.addEventListener("pointerdown", (e) => {
          if (e.button !== 0 || e.target.closest("button,input,select")) return;
          const rect = popup.getBoundingClientRect();
          drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: rect.left, top: rect.top };
          e.preventDefault();
          heading.setPointerCapture(e.pointerId);
          heading.classList.add("dragging");
        });
        heading.addEventListener("pointermove", (e) => {
          if (!drag || e.pointerId !== drag.id) return;
          const left = Math.max(
            8,
            Math.min(
              Math.max(8, window.innerWidth - popup.offsetWidth - 8),
              drag.left + e.clientX - drag.x,
            ),
          );
          const top = Math.max(
            8,
            Math.min(window.innerHeight - 48, drag.top + e.clientY - drag.y),
          );
          popup.style.left = left + "px";
          popup.style.right = "auto";
          popup.style.top = top + "px";
          popup.dataset.dragged = "true";
          positionToolPopup(popup);
        });
        function endDrag(e) {
          if (!drag || e.pointerId !== drag.id) return;
          drag = null;
          heading.classList.remove("dragging");
          if (heading.hasPointerCapture(e.pointerId)) heading.releasePointerCapture(e.pointerId);
        }
        for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
          heading.addEventListener(type, endDrag);
      }

      function fitScale() {
        return Math.min((viewport.clientWidth - 2) / appState.width, (viewport.clientHeight - 2) / appState.height) * 100;
      }
      function sizeViewport() {
        viewport.style.overflow = "hidden";
        const top = viewport.getBoundingClientRect().top + window.scrollY,
          footer = document.querySelector(".zoom-controls").getBoundingClientRect().height,
          bottom = parseFloat(getComputedStyle(document.body).paddingBottom) || 0,
          available = window.innerHeight - top - footer - bottom - 3;
        viewport.style.height =
          Math.max(
            Math.min(114, Math.max(1, available)),
            Math.min(available, Math.max(190, (appState.height * viewport.clientWidth) / appState.width)),
          ) + "px";
      }
      function zoomCanvas(value, anchor = null) {
        const before = canvas.getBoundingClientRect();
        const viewRect = viewport.getBoundingClientRect();
        const point = anchor || { clientX: viewRect.left + viewport.clientWidth / 2, clientY: viewRect.top + viewport.clientHeight / 2 };
        const imageX = (point.clientX - before.left) / before.width;
        const imageY = (point.clientY - before.top) / before.height;
        const n = Number(value);
        if (!Number.isFinite(n) || n <= 0) return;
        viewport.style.overflow = "hidden";
        const minimum = fitScale();
        zoom = n;
        const width = (appState.width * zoom) / 100,
          height = (appState.height * zoom) / 100,
          content = $("canvas-content");
        canvas.style.width = width + "px";
        canvas.style.height = height + "px";
        content.style.width = Math.max(viewport.clientWidth, width) + "px";
        content.style.height = Math.max(viewport.clientHeight, height) + "px";
        const fitted = zoom <= minimum + 0.001;
        viewport.style.overflow = fitted ? "hidden" : "auto";
        updatePanHint();
        $("zoom-slider").min = String(Math.min(zoom, minimum * 0.5));
        $("zoom-slider").max = String(Math.max(1600, minimum, zoom));
        setRangeValue("zoom-slider", String(zoom));
        $("zoom-value").value = String(Math.trunc(zoom));
        const after = canvas.getBoundingClientRect();
        viewport.scrollLeft += after.left + imageX * after.width - point.clientX;
        viewport.scrollTop += after.top + imageY * after.height - point.clientY;
        requestDraw();
      }
      function fitCanvas() {
        sizeViewport();
        zoomCanvas(fitScale());
        zoomInitialized = true;
      }
      $("zoom-slider").addEventListener("input", (e) => zoomCanvas(e.target.value));
      $("zoom-value").addEventListener("change", (e) => zoomCanvas(e.target.value));
      $("zoom-value").addEventListener("keydown", (e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          zoomCanvas(
            Number(e.target.value) + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1),
          );
        }
        if (e.key === "Enter") {
          zoomCanvas(e.target.value);
          e.target.blur();
        }
      });
      $("zoom-plus").addEventListener("click", () => zoomCanvas(zoom * 1.25));
      $("zoom-minus").addEventListener("click", () => zoomCanvas(zoom / 1.25));
      $("zoom-fit").addEventListener("click", fitCanvas);
      viewport.addEventListener("scroll", requestOverlayDraw);
      viewport.addEventListener(
        "wheel",
        (e) => {
          if (!e.ctrlKey) return;
          e.preventDefault();
          const delta =
            e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewport.clientHeight : 1);
          zoomCanvas(zoom * Math.exp(-delta * 0.001), e);
        },
        { passive: false },
      );
      window.addEventListener("resize", () => {
        const wasFit = Math.abs(zoom - fitScale()) < 1;
        sizeViewport();
        if (wasFit) fitCanvas();
        else zoomCanvas(zoom);
      });


      let dragging = false;
      let spaceHeld = false,
        canvasHover = false,
        panGesture = null;
      function updateHandCursor() {
        const cursor = panGesture
          ? "grabbing"
          : spaceHeld && canvasHover
            ? "grab"
            : selectingHints()
              ? currentSelectionCursor()
              : "crosshair";
        canvas.style.cursor = cursor;
        viewport.style.cursor = panGesture
          ? "grabbing"
          : spaceHeld
          ? "grab"
          : selectingHints()
            ? currentSelectionCursor()
            : "default";
      }
      viewport.addEventListener("auxclick", (e) => { if (e.button === 1) e.preventDefault(); });
      viewport.addEventListener("lostpointercapture", () => { if (panGesture) stopPan(); });
      function stopPan() {
        lightAdjustment = null;
        if (panGesture) {
          const id = panGesture.id;
          panGesture = null;
          if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
        }
        dragging = false;
        updateHandCursor();
        requestDraw();
      }
      viewport.addEventListener("pointerenter", () => {
        canvasHover = true;
        updateHandCursor();
      });
      viewport.addEventListener("pointerleave", () => {
        canvasHover = false;
        if (!spaceHeld && !panGesture && !lightAdjustment) {
          dragging = false;
          if ($("follow-mouse").checked) restoreFollowOrigin();
        }
        updateHandCursor();
      });
      window.addEventListener("keydown", (e) => {
        if (
          e.code !== "Space" ||
          e.defaultPrevented ||
          shortcutContextBlocked(e.target)
        )
          return;
        spaceHeld = true;
        if (canvasHover) e.preventDefault();
        updateHandCursor();
        requestDraw();
      });
      window.addEventListener("keyup", (e) => {
        if (e.code === "Space") {
          spaceHeld = false;
          if (panGesture?.button !== 1) stopPan();
          else updateHandCursor();
        }
      });
      window.addEventListener("blur", () => {
        spaceHeld = false;
        canvasHover = false;
        stopPan();
      });
      viewport.addEventListener(
        "pointerdown",
        (e) => {
          if (!(spaceHeld && e.button === 0) && e.button !== 1) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          dragging = false;
          setSelectionCursor(null);
          panGesture = {
            id: e.pointerId,
            button: e.button,
            x: e.clientX,
            y: e.clientY,
            left: viewport.scrollLeft,
            top: viewport.scrollTop,
          };
          viewport.setPointerCapture(e.pointerId);
          updateHandCursor();
          requestDraw();
        },
        true,
      );
      viewport.addEventListener(
        "pointermove",
        (e) => {
          if (!spaceHeld && !panGesture) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          if (panGesture) {
            viewport.scrollLeft = panGesture.left - (e.clientX - panGesture.x);
            viewport.scrollTop = panGesture.top - (e.clientY - panGesture.y);
          }
          updateHandCursor();
          requestDraw();
        },
        true,
      );
      for (const type of ["pointerup", "pointercancel"])
        viewport.addEventListener(
          type,
          (e) => {
            if (!panGesture) return;
            e.stopImmediatePropagation();
            stopPan();
          },
          true,
        );

      let lightAdjustment = null;
      function beginLightAdjustment(e) {
        if (appState.edit.session || $("view").value !== "lit" || !(e.shiftKey || e.ctrlKey || e.altKey))
          return false;
        const id = e.altKey ? "height" : e.shiftKey ? "power" : "falloff",
          slider = $(id);
        lightAdjustment = {
          pointerId: e.pointerId,
          id,
          start: sliderNumber(id),
          startY: e.clientY,
          min: Number(slider.min),
          max: Number(slider.max),
          step: Number(slider.step) || 1,
        };
        dragging = false;
        e.preventDefault();
        viewport.setPointerCapture(e.pointerId);
        return true;
      }
      function adjustLight(e) {
        const g = lightAdjustment;
        if (!g || g.pointerId !== e.pointerId) return;
        const delta = ((g.startY - e.clientY) * (g.max - g.min)) / 160,
          value = Math.max(g.min, Math.min(g.max, g.start + delta)),
          snapped = g.min + Math.round((value - g.min) / g.step) * g.step;
        setSliderValue(g.id, Number(Math.max(g.min, Math.min(g.max, snapped)).toFixed(6)));
        e.preventDefault();
      }
      function position(e) {
        const r = canvas.getBoundingClientRect();
        appState.light.x = ((e.clientX - r.left) * appState.width) / r.width;
        appState.light.y = ((e.clientY - r.top) * appState.height) / r.height;
        requestDraw();
      }
      function restoreFollowOrigin() {
        appState.light.x = appState.width / 2;
        appState.light.y = appState.height / 2;
        requestDraw();
      }
      $("follow-mouse").addEventListener("change", () => {
        requestDraw();
      });
      onShortcut((e) => {
        if (
          e.defaultPrevented ||
          e.repeat ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          shortcutContextBlocked(e.target)
        )
          return;
        const key = e.key.toLowerCase(),
          id =
            key === "f"
              ? "follow-mouse"
              : key === "c" && editingHints()
                ? "hint-contiguous"
                : null;
        if (!id) return;
        const checkbox = $(id);
        if (checkbox.disabled) return;
        e.preventDefault();
        checkbox.checked = !checkbox.checked;
        checkbox.dispatchEvent(new Event("change", { bubbles: true }));
      });
      canvas.addEventListener("pointerleave", () => {
        if (spaceHeld || panGesture) return;
        setSelectionCursor(null);
        requestDraw();
      });
      viewport.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        if (beginLightAdjustment(e)) return;
        if (appState.edit.session && e.ctrlKey) {
          e.preventDefault();
          dragging = false;
          setSelectionCursor(null);
          position(e);
          $("follow-mouse").checked = false;
          requestDraw();
          return;
        }
        if (selectingHints()) {
          if (e.target === canvas) {
            setSelectionCursor({ x: e.clientX, y: e.clientY });
            canvas.setPointerCapture(e.pointerId);
            markHints(e, true);
          } else if (!e.altKey) clearModifierSelection();
          return;
        }
        if (appState.edit.session) return;
        dragging = true;
        viewport.setPointerCapture(e.pointerId);
        position(e);
      });
      viewport.addEventListener("pointermove", (e) => {
        if (lightAdjustment) {
          adjustLight(e);
          return;
        }
        const bounds = viewport.getBoundingClientRect();
        if (
          e.clientX < bounds.left ||
          e.clientX >= bounds.right ||
          e.clientY < bounds.top ||
          e.clientY >= bounds.bottom
        ) {
          dragging = false;
          setSelectionCursor(null);
          if ($("follow-mouse").checked) restoreFollowOrigin();
          return;
        }
        if (selectingHints()) {
          setSelectionCursor(e.target === canvas ? { x: e.clientX, y: e.clientY } : null);
          if ($("follow-mouse").checked) position(e);
          else requestOverlayDraw();
          return;
        }
        if (appState.edit.session) {
          if ($("follow-mouse").checked) position(e);
          return;
        }
        if ($("follow-mouse").checked) {
          position(e);
        } else if (dragging) position(e);
      });
      for (const type of ["pointerup", "pointercancel"])
        viewport.addEventListener(type, (e) => {
          lightAdjustment = null;
          dragging = false;
          if (viewport.hasPointerCapture(e.pointerId))
            viewport.releasePointerCapture(e.pointerId);
        });


      function isZoomInitialized() {
        return zoomInitialized;
      }
      function isSpaceHeld() {
        return spaceHeld;
      }
      return Object.freeze({
        fitCanvas,
        isSpaceHeld,
        isZoomInitialized,
        position,
        positionToolPopup,
        updateHandCursor,
        updatePanHint,
      });
    }
