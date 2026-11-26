/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       14. 批量编辑、复制粘贴、对齐与分布、层级调整
       ====================================================================== */
    function deleteSelected() {
      if (!state.selectedIds.length) return;
      // 合并组成员一并删除（选区已扩展，但框选路径可能未扩展，这里兜底）
      expandSelectionToGroups();
      const delSet = new Set(state.selectedIds);
      const before = state.elements.length;
      state.elements = state.elements.filter(e => !(delSet.has(e.id) && !e.locked));
      if (state.elements.length !== before) {
        state.selectedIds = [];
        syncActivePage();
        pushHistory();
        renderAll();
        showToast('已删除选中对象');
      }
    }

    function copySelected() {
      const els = state.elements.filter(e => state.selectedIds.includes(e.id));
      if (!els.length) return;
      state.clipboard = cloneDeep(els);
      showToast(`已复制 ${els.length} 个对象`);
    }

    function pasteClipboard(offset = 18) {
      if (!state.clipboard.length) return;
      const clones = state.clipboard.map(item => {
        const c = cloneDeep(item);
        c.id = uid();
        c.x += offset;
        c.y += offset;
        c.locked = false;
        return c;
      });
      state.elements.push(...clones);
      state.selectedIds = clones.map(c => c.id);
      // 递增剪贴板偏移，连续粘贴错开
      state.clipboard = cloneDeep(clones);
      pushHistory();
      renderAll();
    }

    function duplicateSelected() {
      const els = state.elements.filter(e => state.selectedIds.includes(e.id));
      if (!els.length) return;
      const clones = els.map(item => {
        const c = cloneDeep(item);
        c.id = uid();
        c.x += 18;
        c.y += 18;
        c.locked = false;
        return c;
      });
      state.elements.push(...clones);
      state.selectedIds = clones.map(c => c.id);
      pushHistory();
      renderAll();
      showToast('已创建副本');
    }

    function selectAll() {
      state.selectedIds = state.elements.filter(e => e.visible && !e.locked).map(e => e.id);
      renderAll();
    }

    function reorderElement(id, action) {
      const idx = state.elements.findIndex(e => e.id === id);
      if (idx === -1) return;
      const [item] = state.elements.splice(idx, 1);
      if (action === 'top') state.elements.push(item);
      else if (action === 'bottom') state.elements.unshift(item);
      else if (action === 'up') state.elements.splice(Math.min(state.elements.length, idx + 1), 0, item);
      else if (action === 'down') state.elements.splice(Math.max(0, idx - 1), 0, item);
      pushHistory();
      renderAll();
    }

    function alignSelectedElements(mode) {
      const els = state.elements.filter(e => state.selectedIds.includes(e.id) && !e.locked);
      if (els.length < 2) return;
      const bbox = getSelectionBBox(els.map(e => e.id));

      if (mode === 'left') {
        els.forEach(e => { e.x = bbox.x; });
      } else if (mode === 'centerH') {
        const cx = bbox.x + bbox.w / 2;
        els.forEach(e => { e.x = Math.round(cx - e.w / 2); });
      } else if (mode === 'right') {
        const rx = bbox.x + bbox.w;
        els.forEach(e => { e.x = Math.round(rx - e.w); });
      } else if (mode === 'top') {
        els.forEach(e => { e.y = bbox.y; });
      } else if (mode === 'centerV') {
        const cy = bbox.y + bbox.h / 2;
        els.forEach(e => { e.y = Math.round(cy - e.h / 2); });
      } else if (mode === 'bottom') {
        const by = bbox.y + bbox.h;
        els.forEach(e => { e.y = Math.round(by - e.h); });
      } else if (mode === 'distH') {
        if (els.length < 3) {
          showToast('等距分布需要至少选中 3 个对象', 'warn');
          return;
        }
        const sorted = [...els].sort((a, b) => a.x - b.x);
        const totalW = sorted.reduce((s, e) => s + e.w, 0);
        const span = (sorted[sorted.length - 1].x + sorted[sorted.length - 1].w) - sorted[0].x;
        const gap = (span - totalW) / (sorted.length - 1);
        let cursor = sorted[0].x;
        sorted.forEach(e => {
          e.x = Math.round(cursor);
          cursor += e.w + gap;
        });
      } else if (mode === 'distV') {
        if (els.length < 3) {
          showToast('等距分布需要至少选中 3 个对象', 'warn');
          return;
        }
        const sorted = [...els].sort((a, b) => a.y - b.y);
        const totalH = sorted.reduce((s, e) => s + e.h, 0);
        const span = (sorted[sorted.length - 1].y + sorted[sorted.length - 1].h) - sorted[0].y;
        const gap = (span - totalH) / (sorted.length - 1);
        let cursor = sorted[0].y;
        sorted.forEach(e => {
          e.y = Math.round(cursor);
          cursor += e.h + gap;
        });
      }

      pushHistory();
      renderAll();
    }


    /* ======================================================================
       15. 工具切换与状态栏同步
       ====================================================================== */
    function setTool(toolName) {
      // 如果离开钢笔工具且存在未完成草稿，自动提交或取消
      if (state.tool === 'pen' && toolName !== 'pen' && state.penDraft) {
        if (state.penDraft.nodes.length >= 2) commitPenDraft(false);
        else state.penDraft = null;
      }
      state.tool = toolName;
      if (toolName !== 'placeComponent') {
        state.placingComponentType = null;
      }
      updateToolUI();
      renderComponentLibrary();
      renderOverlay();
    }

    function updateToolUI() {
      document.querySelectorAll('button[data-tool]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tool === state.tool);
      });

      const info = TOOL_LABELS[state.tool] || TOOL_LABELS.select;
      let modeText = info.name;
      if (state.tool === 'placeComponent' && state.placingComponentType) {
        const spec = UI_COMPONENTS.find(c => c.type === state.placingComponentType);
        modeText = `绘制填充 · ${spec ? spec.name : ''}`;
      }
      dom.statusModeBadge.innerHTML = `<span class="w-2 h-2 rounded-full ${state.tool === 'eraser' ? 'bg-red-500' : 'bg-blue-500'}"></span><span>${modeText}</span>`;

      const showExit = state.tool === 'placeComponent' || (state.tool === 'pen' && state.penDraft);
      dom.btnExitMode.classList.toggle('hidden', !showExit);

      // 更新视口光标
      if (state.spacePressed || state.tool === 'hand') {
        dom.viewport.style.cursor = 'grab';
      } else if (['rect', 'ellipse', 'line', 'arrow', 'triangle', 'star', 'brush', 'pen', 'placeComponent'].includes(state.tool)) {
        dom.viewport.style.cursor = 'crosshair';
      } else if (state.tool === 'text') {
        dom.viewport.style.cursor = 'text';
      } else if (state.tool === 'eraser') {
        dom.viewport.style.cursor = 'cell';
      } else {
        dom.viewport.style.cursor = 'default';
      }
    }


    /* ======================================================================
       16. 钢笔工具提交与取消
       ====================================================================== */
    function commitPenDraft(closed = false) {
      if (!state.penDraft || state.penDraft.nodes.length < 2) {
        state.penDraft = null;
        updateToolUI();
        renderOverlay();
        return;
      }
      const nodes = state.penDraft.nodes;
      const bbox = computePenBBox(nodes, closed);
      const relNodes = nodes.map(n => ({
        x: (n.x - bbox.x) / bbox.w,
        y: (n.y - bbox.y) / bbox.h,
        inX: (n.inX - bbox.x) / bbox.w,
        inY: (n.inY - bbox.y) / bbox.h,
        outX: (n.outX - bbox.x) / bbox.w,
        outY: (n.outY - bbox.y) / bbox.h
      }));

      const el = {
        id: uid(),
        type: 'pen',
        name: closed ? '矢量闭合图形' : '矢量路径',
        x: Math.round(bbox.x),
        y: Math.round(bbox.y),
        w: Math.max(4, Math.round(bbox.w)),
        h: Math.max(4, Math.round(bbox.h)),
        fill: closed ? state.drawStyle.fill : 'transparent',
        stroke: state.drawStyle.stroke,
        strokeWidth: state.drawStyle.strokeWidth,
        opacity: 1,
        closed,
        nodes: relNodes,
        annotation: { text: '', index: '', color: '#EF4444' },
        visible: true,
        locked: false
      };
      state.elements.push(el);
      state.selectedIds = [el.id];
      state.penDraft = null;
      pushHistory();
      setTool('select');
      renderAll();
      showToast(closed ? '已生成闭合钢笔图形' : '已完成钢笔路径绘制', 'success');
    }


    /* ======================================================================
       17. 双击原地编辑文本或标注
       ====================================================================== */
    function openInlineEditor(el, isAnnotation = false) {
      if (!el || el.locked) return;
      const ed = dom.inlineEditor;
      const rect = dom.viewport.getBoundingClientRect();

      if (isAnnotation) {
        const pos = canvasToViewport(el.x, Math.max(0, el.y - 26));
        ed.style.left = `${rect.left + pos.x}px`;
        ed.style.top = `${rect.top + pos.y}px`;
        ed.style.width = '180px';
        ed.style.height = '32px';
        ed.style.fontSize = '12px';
        ed.value = el.annotation?.text || '';
      } else {
        const tl = canvasToViewport(el.x, el.y);
        ed.style.left = `${rect.left + tl.x}px`;
        ed.style.top = `${rect.top + tl.y}px`;
        ed.style.width = `${Math.max(120, el.w * state.zoom)}px`;
        ed.style.height = `${Math.max(36, el.h * state.zoom)}px`;
        ed.style.fontSize = `${Math.max(12, (el.fontSize || 14) * state.zoom)}px`;
        ed.value = el.text || '';
      }

      ed.classList.remove('hidden');
      ed.focus();
      ed.select();

      const commit = () => {
        ed.classList.add('hidden');
        ed.onblur = null;
        ed.onkeydown = null;
        if (isAnnotation) {
          if (!el.annotation) el.annotation = { text: '', index: '', color: '#EF4444' };
          el.annotation.text = ed.value.trim();
        } else {
          el.text = ed.value;
        }
        pushHistory();
        renderAll();
      };

      ed.onblur = commit;
      ed.onkeydown = (e) => {
        if (e.key === 'Escape') {
          ed.onblur = null;
          ed.classList.add('hidden');
        } else if (e.key === 'Enter' && (isAnnotation || el.type !== 'text' || !e.shiftKey)) {
          e.preventDefault();
          commit();
        }
      };
    }

