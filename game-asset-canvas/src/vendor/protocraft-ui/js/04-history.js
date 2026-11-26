/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       5. 历史记录管理（Undo / Redo）
       ====================================================================== */
    function pushHistory() {
      syncActivePage();
      const snapshot = JSON.stringify({
        pages: state.pages,
        activePageId: state.activePageId
      });
      // 避免重复推入完全相同的快照
      if (state.historyIndex >= 0 && state.history[state.historyIndex] === snapshot) {
        updateHistoryButtons();
        return;
      }
      state.history = state.history.slice(0, state.historyIndex + 1);
      state.history.push(snapshot);
      if (state.history.length > 80) {
        state.history.shift();
      }
      state.historyIndex = state.history.length - 1;
      updateHistoryButtons();
      // 同步工程数据到宿主（防抖；未嵌入 iframe 时为空操作）
      notifyStateChange();
    }

    function undo() {
      if (state.historyIndex <= 0) return;
      state.historyIndex--;
      restoreHistorySnapshot(state.history[state.historyIndex]);
      showToast('已撤销');
    }

    function redo() {
      if (state.historyIndex >= state.history.length - 1) return;
      state.historyIndex++;
      restoreHistorySnapshot(state.history[state.historyIndex]);
      showToast('已重做');
    }

    function restoreHistorySnapshot(jsonStr) {
      try {
        const data = JSON.parse(jsonStr);
        if (Array.isArray(data.pages) && data.pages.length) {
          // v2 快照：多页面结构，恢复并装载活动页
          state.pages = data.pages;
          const active = state.pages.find(p => p.id === data.activePageId) || state.pages[0];
          loadPageIntoState(active);
        } else {
          // 兼容旧版单画布快照
          state.canvasW = data.canvasW;
          state.canvasH = data.canvasH;
          state.canvasBg = data.canvasBg || '#FFFFFF';
          state.ratioPreset = data.ratioPreset || 'custom';
          state.elements = data.elements || [];
          syncActivePage();
          syncCanvasSizeInputs();
        }
        // 过滤不存在的选中 ID
        const validIds = new Set(state.elements.map(e => e.id));
        state.selectedIds = state.selectedIds.filter(id => validIds.has(id));
        updateHistoryButtons();
        renderAll();
      } catch (err) {
        console.error('恢复历史记录失败:', err);
      }
    }

    function updateHistoryButtons() {
      dom.btnUndo.disabled = state.historyIndex <= 0;
      dom.btnRedo.disabled = state.historyIndex >= state.history.length - 1;
    }
