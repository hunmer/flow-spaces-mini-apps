/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       21. 顶部栏与弹窗控件事件绑定
       ====================================================================== */
    function bindToolbarEvents() {
      // 工具按钮
      document.querySelectorAll('button[data-tool]').forEach(btn => {
        btn.addEventListener('click', () => setTool(btn.dataset.tool));
      });

      dom.btnExitMode.addEventListener('click', () => {
        if (state.tool === 'pen' && state.penDraft) commitPenDraft(false);
        else setTool('select');
      });

      // 撤销 / 重做
      dom.btnUndo.addEventListener('click', undo);
      dom.btnRedo.addEventListener('click', redo);

      // 画布比例预设
      dom.ratioPreset.addEventListener('change', (e) => {
        const val = e.target.value;
        if (RATIO_PRESETS[val]) {
          const p = RATIO_PRESETS[val];
          setCanvasSize(p.w, p.h, val, true);
          showToast(`画布已切换为 ${p.label} (${p.w}×${p.h})`);
        } else {
          state.ratioPreset = 'custom';
        }
      });

      // 自定义像素宽高
      const applyCustomSize = () => {
        const w = parseInt(dom.canvasWInput.value, 10) || state.canvasW;
        const h = parseInt(dom.canvasHInput.value, 10) || state.canvasH;
        let matchedPreset = 'custom';
        for (const [k, p] of Object.entries(RATIO_PRESETS)) {
          if (p.w === w && p.h === h) matchedPreset = k;
        }
        setCanvasSize(w, h, matchedPreset, false);
      };
      dom.canvasWInput.addEventListener('change', applyCustomSize);
      dom.canvasHInput.addEventListener('change', applyCustomSize);

      // 缩放控制
      dom.btnZoomOut.addEventListener('click', () => zoomAtPoint(state.zoom / 1.15));
      dom.btnZoomIn.addEventListener('click', () => zoomAtPoint(state.zoom * 1.15));
      dom.btnZoomReset.addEventListener('click', () => zoomAtPoint(1));
      dom.btnZoomFit.addEventListener('click', fitCanvasToScreen);

      // 左侧面板 Tab 切换（组件库/图层/页面，统一入口在 13c-pages.js）
      dom.tabComponents.addEventListener('click', () => setActiveLeftTab('components'));
      dom.tabLayers.addEventListener('click', () => setActiveLeftTab('layers'));

      // 亮 / 暗主题切换（初始恢复在 index.html 内联脚本）
      if (dom.btnThemeToggle) {
        dom.btnThemeToggle.addEventListener('click', () => {
          const dark = document.documentElement.classList.toggle('dark');
          try { localStorage.setItem('protocraft-theme', dark ? 'dark' : 'light'); } catch (e) { /* ignore */ }
          showToast(dark ? '已切换到暗色主题' : '已切换到亮色主题');
        });
      }

      // PNG 导出弹窗
      dom.btnExportPng.addEventListener('click', () => dom.modalExportPng.classList.remove('hidden'));
      const closePngModal = () => dom.modalExportPng.classList.add('hidden');
      dom.closeExportModal.addEventListener('click', closePngModal);
      dom.cancelExportPng.addEventListener('click', closePngModal);
      dom.confirmExportPng.addEventListener('click', () => {
        closePngModal();
        exportCanvasToPng(dom.exportIncludeAnnotations.checked, Number(dom.exportScale.value) || 2);
      });

      // 清空画布弹窗
      dom.btnClearCanvas.addEventListener('click', () => dom.modalClear.classList.remove('hidden'));
      dom.cancelClear.addEventListener('click', () => dom.modalClear.classList.add('hidden'));
      dom.confirmClear.addEventListener('click', () => {
        dom.modalClear.classList.add('hidden');
        state.elements = [];
        state.selectedIds = [];
        syncActivePage();
        pushHistory();
        renderAll();
        showToast('画布已清空');
      });

      // AI 生成入口（自缩略图条加号移入）：图标弹出 图生ui / 文生ui 菜单
      // （openGenOptsDialog / openTextUiDialog 定义在 13c-pages.js，经典 script 共享全局作用域）
      if (dom.btnAiGen && dom.aiGenMenu) {
        dom.btnAiGen.addEventListener('click', (e) => {
          e.stopPropagation();
          dom.aiGenMenu.classList.toggle('hidden');
        });
        dom.aiGenMenu.addEventListener('click', (e) => {
          const item = e.target.closest('button[data-ai-gen]');
          if (!item) return;
          dom.aiGenMenu.classList.add('hidden');
          if (item.dataset.aiGen === 'image') openGenOptsDialog();
          else if (item.dataset.aiGen === 'text') openTextUiDialog();
        });
        document.addEventListener('click', (e) => {
          if (!e.target.closest('#ai-gen-wrap')) dom.aiGenMenu.classList.add('hidden');
        });
      }

      // 窗口尺寸变化时刷新覆盖层
      window.addEventListener('resize', () => renderOverlay());
    }
