/* ProtoCraft UI 原型绘制工坊 — 14. 组件合并 / 解除合并（成组移动）
   数据模型：元素可选 groupId 字段；同 groupId 的元素视为一个「合并组」：
   - 点选/加选任一成员时自动把整组纳入选区（随多选逻辑一起移动/删除/复制）
   - overlay 用紫色虚线框标出每组边界 */
    /* ======================================================================
       14.1 选区扩展
       ====================================================================== */
    // 把当前选区扩展为「完整合并组」：选中任一成员 => 同组全部进入选区
    function expandSelectionToGroups() {
      if (!state.selectedIds.length) return false;
      const selected = new Set(state.selectedIds);
      const groupIds = new Set();
      for (const el of state.elements) {
        if (selected.has(el.id) && el.groupId) groupIds.add(el.groupId);
      }
      if (!groupIds.size) return false;
      let changed = false;
      for (const el of state.elements) {
        if (el.groupId && groupIds.has(el.groupId) && !selected.has(el.id)) {
          selected.add(el.id);
          changed = true;
        }
      }
      if (changed) state.selectedIds = [...selected];
      return changed;
    }

    // 当前选区是否覆盖了某些合并组（用于 inspector 按钮显示）
    function selectionHasGroup() {
      const selected = new Set(state.selectedIds);
      return state.elements.some(el => el.groupId && selected.has(el.id));
    }

    // 统计当前画布上的合并组数量（同 groupId 计 1 组）
    function countGroups() {
      const ids = new Set();
      for (const el of state.elements) {
        if (el.groupId) ids.add(el.groupId);
      }
      return ids.size;
    }

    /* ======================================================================
       14.2 合并 / 解除合并操作
       ====================================================================== */
    function mergeSelected() {
      const targets = state.elements.filter(el => state.selectedIds.includes(el.id) && !el.locked);
      if (targets.length < 2) {
        showToast('请先选中至少 2 个对象再合并', 'error');
        return;
      }
      const gid = `grp-${uid()}`;
      targets.forEach(el => { el.groupId = gid; });
      pushHistory();
      renderAll();
      showToast(`已合并 ${targets.length} 个对象（可整体拖动）`, 'success');
    }

    function unmergeSelected() {
      expandSelectionToGroups();
      const targets = state.elements.filter(el => state.selectedIds.includes(el.id) && el.groupId);
      if (!targets.length) {
        showToast('选中对象不包含合并组', 'error');
        return;
      }
      targets.forEach(el => { delete el.groupId; });
      pushHistory();
      renderAll();
      showToast(`已解除 ${targets.length} 个对象的合并`, 'success');
    }

    /* ======================================================================
       14.3 合并组边框渲染（overlay 紫色虚线 + 角标）
       ====================================================================== */
    function renderGroupOutlines(g) {
      const byGroup = new Map();
      for (const el of state.elements) {
        if (!el.groupId || el.visible === false) continue;
        if (!byGroup.has(el.groupId)) byGroup.set(el.groupId, []);
        byGroup.get(el.groupId).push(el);
      }
      let groupIndex = 0;
      for (const [gid, els] of byGroup) {
        groupIndex++;
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const el of els) {
          x1 = Math.min(x1, el.x);
          y1 = Math.min(y1, el.y);
          x2 = Math.max(x2, el.x + (el.w || 0));
          y2 = Math.max(y2, el.y + (el.h || 0));
        }
        if (!isFinite(x1)) continue;
        const tl = canvasToViewport(x1, y1);
        const br = canvasToViewport(x2, y2);
        const pad = 6;
        const rect = createSvgEl('rect', {
          x: tl.x - pad, y: tl.y - pad,
          width: br.x - tl.x + pad * 2, height: br.y - tl.y + pad * 2,
          rx: 6,
          fill: 'none',
          stroke: '#8B5CF6',
          'stroke-width': 1.5,
          'stroke-dasharray': '6 4'
        });
        g.appendChild(rect);
        // 角标：合并 N
        const label = createSvgEl('text', {
          x: tl.x - pad, y: tl.y - pad - 6,
          fill: '#8B5CF6',
          'font-size': '11',
          'font-weight': '600',
          'font-family': 'Inter, system-ui, sans-serif'
        });
        label.textContent = `合并组 ${groupIndex} · ${els.length} 件`;
        g.appendChild(label);
      }
    }
