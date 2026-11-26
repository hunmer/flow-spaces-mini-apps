/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       6. 画布尺寸、缩放与平移控制
       ====================================================================== */
    function syncCanvasSizeInputs() {
      dom.canvasWInput.value = Math.round(state.canvasW);
      dom.canvasHInput.value = Math.round(state.canvasH);
      dom.ratioPreset.value = state.ratioPreset;
    }

    function applyCanvasTransform() {
      dom.artboard.style.width = `${state.canvasW}px`;
      dom.artboard.style.height = `${state.canvasH}px`;
      dom.artboard.style.backgroundColor = state.canvasBg;
      dom.artboardSvg.setAttribute('viewBox', `0 0 ${state.canvasW} ${state.canvasH}`);
      dom.artboardSvg.setAttribute('width', state.canvasW);
      dom.artboardSvg.setAttribute('height', state.canvasH);

      dom.artboardWrapper.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
      dom.btnZoomReset.textContent = `${Math.round(state.zoom * 100)}%`;
      renderOverlay();
    }

    function fitCanvasToScreen() {
      const rect = dom.viewport.getBoundingClientRect();
      const padX = 72;
      const padY = 88;
      const availW = Math.max(120, rect.width - padX);
      const availH = Math.max(120, rect.height - padY);
      const scale = Math.min(availW / state.canvasW, availH / state.canvasH, 1.25);
      state.zoom = clamp(Number(scale.toFixed(3)), 0.15, 3);
      state.panX = Math.round((rect.width - state.canvasW * state.zoom) / 2);
      state.panY = Math.round((rect.height - state.canvasH * state.zoom) / 2) - 8;
      applyCanvasTransform();
    }

    function zoomAtPoint(newZoom, clientX, clientY) {
      const clamped = clamp(newZoom, 0.15, 4);
      const rect = dom.viewport.getBoundingClientRect();
      const mx = clientX !== undefined ? clientX - rect.left : rect.width / 2;
      const my = clientY !== undefined ? clientY - rect.top : rect.height / 2;
      const cx = (mx - state.panX) / state.zoom;
      const cy = (my - state.panY) / state.zoom;
      state.zoom = clamped;
      state.panX = mx - cx * state.zoom;
      state.panY = my - cy * state.zoom;
      applyCanvasTransform();
    }

    function setCanvasSize(w, h, presetKey = 'custom', shouldFit = true) {
      state.canvasW = clamp(Math.round(w) || 1280, 160, 4096);
      state.canvasH = clamp(Math.round(h) || 720, 160, 4096);
      state.ratioPreset = presetKey;
      syncCanvasSizeInputs();
      if (shouldFit) fitCanvasToScreen();
      else applyCanvasTransform();
      pushHistory();
    }
