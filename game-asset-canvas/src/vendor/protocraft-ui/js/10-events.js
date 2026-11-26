/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       18. 核心指针交互引擎（选择、框选、移动、Alt拖拽复制、8向缩放、画笔、钢笔、橡皮擦、平移）
       ====================================================================== */
    function bindViewportEvents() {
      // 拖拽放置左侧组件到画布
      dom.viewport.addEventListener('dragover', (e) => {
        if (e.dataTransfer.types.includes('text/ui-component')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      });

      dom.viewport.addEventListener('drop', (e) => {
        const compType = e.dataTransfer.getData('text/ui-component');
        if (!compType) return;
        e.preventDefault();
        const pt = clientToCanvas(e.clientX, e.clientY);
        const spec = UI_COMPONENTS.find(c => c.type === compType);
        if (!spec) return;
        const el = createComponentElement(compType, pt.x - spec.defaultW / 2, pt.y - spec.defaultH / 2, spec.defaultW, spec.defaultH);
        // 放置时应用一次智能对齐吸附
        const snap = snapMoveBBox({ x: el.x, y: el.y, w: el.w, h: el.h }, new Set());
        el.x = Math.round(el.x + snap.dx);
        el.y = Math.round(el.y + snap.dy);
        state.smartGuides = [];
        state.elements.push(el);
        state.selectedIds = [el.id];
        setTool('select');
        pushHistory();
        renderAll();
        showToast(`已添加组件：${spec.name}`, 'success');
      });

      // 滚轮缩放与平移
      dom.viewport.addEventListener('wheel', (e) => {
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) {
          const factor = e.deltaY < 0 ? 1.1 : 0.9;
          zoomAtPoint(state.zoom * factor, e.clientX, e.clientY);
        } else {
          state.panX -= e.deltaX;
          state.panY -= e.deltaY;
          applyCanvasTransform();
        }
      }, { passive: false });

      // 双击：钢笔结束 / 标注编辑 / 文本组件编辑
      dom.viewport.addEventListener('dblclick', (e) => {
        if (state.tool === 'pen' && state.penDraft) {
          commitPenDraft(false);
          return;
        }
        // 检查是否双击了标注徽章
        const annGroup = e.target.closest('[data-annotation-for]');
        if (annGroup) {
          const el = state.elements.find(item => item.id === annGroup.getAttribute('data-annotation-for'));
          if (el) openInlineEditor(el, true);
          return;
        }
        // 双击 polygon 顶点手柄：删除该顶点（保底 3 点）
        const pvDel = hitTestPolygonVertexHandle(e.clientX, e.clientY);
        if (pvDel && pvDel.kind === 'vertex') {
          const pe = state.elements.find(it => it.id === pvDel.elId);
          if (pe && Array.isArray(pe.points) && pe.points.length > 3) {
            pe.points.splice(pvDel.idx, 1);
            recomputePolygonBBox(pe);
            pushHistory();
            renderAll();
          } else {
            showToast('多边形至少保留 3 个顶点');
          }
          return;
        }
        const pt = clientToCanvas(e.clientX, e.clientY);
        const hit = findTopElementAt(pt.x, pt.y);
        if (hit && ['text', 'button', 'card', 'checkbox', 'input', 'switch', 'badge', 'navbar', 'listitem', 'searchbar', 'tabs', 'image', 'container'].includes(hit.type)) {
          openInlineEditor(hit, false);
        }
      });

      // 指针按下
      dom.viewport.addEventListener('pointerdown', (e) => {
        if (e.button === 1 || state.spacePressed || state.tool === 'hand') {
          // 平移画布
          dom.viewport.setPointerCapture(e.pointerId);
          dom.viewport.style.cursor = 'grabbing';
          state.interaction = {
            type: 'pan',
            startClientX: e.clientX,
            startClientY: e.clientY,
            origPanX: state.panX,
            origPanY: state.panY
          };
          return;
        }
        if (e.button !== 0) return;

        const pt = clientToCanvas(e.clientX, e.clientY);

        // 1) 钢笔工具
        if (state.tool === 'pen') {
          dom.viewport.setPointerCapture(e.pointerId);
          if (!state.penDraft) {
            state.penDraft = {
              nodes: [{ x: pt.x, y: pt.y, inX: pt.x, inY: pt.y, outX: pt.x, outY: pt.y }],
              cursor: pt,
              draggingHandle: true
            };
          } else {
            // 检查是否点击了起点闭合
            const first = state.penDraft.nodes[0];
            if (state.penDraft.nodes.length >= 2 && Math.hypot(pt.x - first.x, pt.y - first.y) * state.zoom <= 11) {
              commitPenDraft(true);
              return;
            }
            state.penDraft.nodes.push({ x: pt.x, y: pt.y, inX: pt.x, inY: pt.y, outX: pt.x, outY: pt.y });
            state.penDraft.draggingHandle = true;
          }
          updateToolUI();
          renderOverlay();
          return;
        }

        // 2) 自由画笔
        if (state.tool === 'brush') {
          dom.viewport.setPointerCapture(e.pointerId);
          state.interaction = { type: 'brush', points: [pt] };
          renderOverlay();
          return;
        }

        // 3) 橡皮擦
        if (state.tool === 'eraser') {
          dom.viewport.setPointerCapture(e.pointerId);
          state.eraserTrail = [pt];
          state.eraserMarkedIds.clear();
          markEraserHit(pt.x, pt.y);
          state.interaction = { type: 'eraser' };
          renderCanvas();
          renderOverlay();
          return;
        }

        // 4) 绘制创建（预设形状、文本、左侧组件绘制填充模式）
        if (['rect', 'ellipse', 'line', 'arrow', 'triangle', 'star', 'text', 'placeComponent'].includes(state.tool)) {
          dom.viewport.setPointerCapture(e.pointerId);
          state.interaction = {
            type: 'drawCreate',
            tool: state.tool,
            compType: state.placingComponentType,
            startX: pt.x,
            startY: pt.y,
            currX: pt.x,
            currY: pt.y
          };
          renderOverlay();
          return;
        }

        // 5) 选择工具：优先检测 polygon 顶点/边中点手柄，再检测缩放控制点
        const pvHandle = hitTestPolygonVertexHandle(e.clientX, e.clientY);
        if (pvHandle) {
          dom.viewport.setPointerCapture(e.pointerId);
          const pe = state.elements.find(it => it.id === pvHandle.elId);
          let vIdx = pvHandle.idx;
          let inserted = false;
          if (pvHandle.kind === 'mid') {
            // 点击边中点：在该边插入新顶点（落在点击位置），随即进入拖拽
            pe.points.splice(pvHandle.idx + 1, 0, [Math.round(pt.x - pe.x), Math.round(pt.y - pe.y)]);
            vIdx = pvHandle.idx + 1;
            inserted = true;
          }
          state.interaction = {
            type: 'polyVertex',
            elId: pe.id,
            vertexIdx: vIdx,
            startX: pt.x,
            startY: pt.y,
            moved: false,
            inserted,
            origPoints: pe.points.map(p => [(Number(p[0]) || 0), (Number(p[1]) || 0)])
          };
          renderCanvas();
          renderOverlay();
          return;
        }
        const handle = hitTestResizeHandle(e.clientX, e.clientY);
        if (handle) {
          dom.viewport.setPointerCapture(e.pointerId);
          const selectedEls = state.elements.filter(el => state.selectedIds.includes(el.id) && !el.locked);
          const startBBox = getSelectionBBox(selectedEls.map(el => el.id));
          state.interaction = {
            type: 'resize',
            handleId: handle.id,
            startX: pt.x,
            startY: pt.y,
            startBBox,
            origItems: selectedEls.map(el => ({
              id: el.id, x: el.x, y: el.y, w: el.w, h: el.h,
              points: (el.type === 'polygon' && Array.isArray(el.points)) ? el.points.map(p => [(Number(p[0]) || 0), (Number(p[1]) || 0)]) : null
            }))
          };
          return;
        }

        // 检测是否点击了标注徽章 -> 选中对应对象
        let hit = null;
        const annGroup = e.target.closest('[data-annotation-for]');
        if (annGroup) {
          hit = state.elements.find(item => item.id === annGroup.getAttribute('data-annotation-for') && !item.locked);
        }
        if (!hit) {
          hit = findTopElementAt(pt.x, pt.y);
        }

        if (hit) {
          dom.viewport.setPointerCapture(e.pointerId);
          if (e.shiftKey) {
            if (state.selectedIds.includes(hit.id)) {
              state.selectedIds = state.selectedIds.filter(id => id !== hit.id);
              renderAll();
              return;
            } else {
              state.selectedIds.push(hit.id);
            }
          } else if (!state.selectedIds.includes(hit.id)) {
            state.selectedIds = [hit.id];
          }

          // 合并组：点选/加选任一成员时，把整组一并纳入选区（随多选一起移动）
          expandSelectionToGroups();

          // Alt/Option 拖拽复制支持！
          let duplicatedOnDrag = false;
          if (e.altKey) {
            const origSelected = state.elements.filter(el => state.selectedIds.includes(el.id) && !el.locked);
            if (origSelected.length) {
              const clones = origSelected.map(item => {
                const c = cloneDeep(item);
                c.id = uid();
                return c;
              });
              state.elements.push(...clones);
              state.selectedIds = clones.map(c => c.id);
              duplicatedOnDrag = true;
              dom.viewport.style.cursor = 'copy';
            }
          }

          const movingEls = state.elements.filter(el => state.selectedIds.includes(el.id) && !el.locked);
          const startBBox = getSelectionBBox(movingEls.map(el => el.id));
          state.interaction = {
            type: 'move',
            startX: pt.x,
            startY: pt.y,
            startBBox,
            moved: false,
            duplicatedOnDrag,
            origPositions: movingEls.map(el => ({ id: el.id, x: el.x, y: el.y }))
          };
          renderAll();
        } else {
          // 空白处按下 -> 框选多个对象
          dom.viewport.setPointerCapture(e.pointerId);
          if (!e.shiftKey) state.selectedIds = [];
          state.interaction = {
            type: 'marquee',
            startX: pt.x,
            startY: pt.y,
            currX: pt.x,
            currY: pt.y,
            shiftKey: e.shiftKey,
            baseSelected: [...state.selectedIds]
          };
          renderAll();
        }
      });

      // 指针移动
      dom.viewport.addEventListener('pointermove', (e) => {
        const pt = clientToCanvas(e.clientX, e.clientY);

        // 钢笔工具悬停与拖拽控制柄
        if (state.tool === 'pen' && state.penDraft) {
          state.penDraft.cursor = pt;
          if (state.penDraft.draggingHandle) {
            const node = state.penDraft.nodes[state.penDraft.nodes.length - 1];
            node.outX = pt.x;
            node.outY = pt.y;
            node.inX = node.x * 2 - pt.x;
            node.inY = node.y * 2 - pt.y;
          }
          renderOverlay();
          return;
        }

        // 无交互时更新悬停光标（polygon 顶点、缩放控制点、Alt 复制提示）
        if (!state.interaction) {
          if (state.tool === 'select' && !state.spacePressed) {
            const pvHover = hitTestPolygonVertexHandle(e.clientX, e.clientY);
            const h = pvHover ? null : hitTestResizeHandle(e.clientX, e.clientY);
            if (pvHover) {
              dom.viewport.style.cursor = 'crosshair';
            } else if (h) {
              dom.viewport.style.cursor = h.cursor;
            } else {
              const hoverEl = findTopElementAt(pt.x, pt.y);
              dom.viewport.style.cursor = hoverEl ? (e.altKey ? 'copy' : 'move') : 'default';
            }
          }
          return;
        }

        const inter = state.interaction;

        if (inter.type === 'pan') {
          state.panX = inter.origPanX + (e.clientX - inter.startClientX);
          state.panY = inter.origPanY + (e.clientY - inter.startClientY);
          applyCanvasTransform();
          return;
        }

        if (inter.type === 'move') {
          let rawDx = pt.x - inter.startX;
          let rawDy = pt.y - inter.startY;
          if (Math.abs(rawDx) > 1 || Math.abs(rawDy) > 1) inter.moved = true;
          if (e.shiftKey) {
            if (Math.abs(rawDx) > Math.abs(rawDy)) rawDy = 0;
            else rawDx = 0;
          }
          const exclude = new Set(inter.origPositions.map(o => o.id));
          const testBBox = {
            x: inter.startBBox.x + rawDx,
            y: inter.startBBox.y + rawDy,
            w: inter.startBBox.w,
            h: inter.startBBox.h
          };
          const snap = snapMoveBBox(testBBox, exclude);
          const finalDx = rawDx + snap.dx;
          const finalDy = rawDy + snap.dy;

          for (const orig of inter.origPositions) {
            const el = state.elements.find(item => item.id === orig.id);
            if (el) {
              el.x = Math.round(orig.x + finalDx);
              el.y = Math.round(orig.y + finalDy);
            }
          }
          renderCanvas();
          renderOverlay();
          return;
        }

        if (inter.type === 'resize') {
          const sb = inter.startBBox;
          let left = sb.x, top = sb.y, right = sb.x + sb.w, bottom = sb.y + sb.h;
          const dx = pt.x - inter.startX;
          const dy = pt.y - inter.startY;
          const hId = inter.handleId;
          const exclude = new Set(inter.origItems.map(o => o.id));
          const guides = [];

          if (hId.includes('w')) {
            const res = snapResizeEdge(Math.min(right - 8, sb.x + dx), 'v', top, bottom, exclude);
            left = Math.min(right - 8, res.val);
            if (res.guide) guides.push(res.guide);
          }
          if (hId.includes('e')) {
            const res = snapResizeEdge(Math.max(left + 8, sb.x + sb.w + dx), 'v', top, bottom, exclude);
            right = Math.max(left + 8, res.val);
            if (res.guide) guides.push(res.guide);
          }
          if (hId.includes('n')) {
            const res = snapResizeEdge(Math.min(bottom - 8, sb.y + dy), 'h', left, right, exclude);
            top = Math.min(bottom - 8, res.val);
            if (res.guide) guides.push(res.guide);
          }
          if (hId.includes('s')) {
            const res = snapResizeEdge(Math.max(top + 8, sb.y + sb.h + dy), 'h', left, right, exclude);
            bottom = Math.max(top + 8, res.val);
            if (res.guide) guides.push(res.guide);
          }

          // 按住 Shift 保持纵横比
          if (e.shiftKey && sb.w > 0 && sb.h > 0 && hId.length === 2) {
            const ratio = sb.w / sb.h;
            let nw = right - left;
            let nh = bottom - top;
            if (nw / nh > ratio) nw = nh * ratio;
            else nh = nw / ratio;
            if (hId.includes('w')) left = right - nw; else right = left + nw;
            if (hId.includes('n')) top = bottom - nh; else bottom = top + nh;
          }

          state.smartGuides = guides;
          const newW = Math.max(8, right - left);
          const newH = Math.max(8, bottom - top);
          const scaleX = sb.w > 0 ? newW / sb.w : 1;
          const scaleY = sb.h > 0 ? newH / sb.h : 1;

          for (const orig of inter.origItems) {
            const el = state.elements.find(item => item.id === orig.id);
            if (el) {
              el.x = Math.round(left + (orig.x - sb.x) * scaleX);
              el.y = Math.round(top + (orig.y - sb.y) * scaleY);
              el.w = Math.max(4, Math.round(orig.w * scaleX));
              el.h = Math.max(4, Math.round(orig.h * scaleY));
              // polygon 顶点随包围盒缩放同步缩放，保持形状
              if (el.type === 'polygon' && Array.isArray(orig.points)) {
                el.points = orig.points.map(([px, py]) => [px * scaleX, py * scaleY]);
              }
            }
          }
          renderCanvas();
          renderOverlay();
          return;
        }

        if (inter.type === 'polyVertex') {
          const pe = state.elements.find(it => it.id === inter.elId);
          if (pe && Array.isArray(pe.points) && inter.vertexIdx < pe.points.length) {
            if (Math.abs(pt.x - inter.startX) > 1 || Math.abs(pt.y - inter.startY) > 1) inter.moved = true;
            pe.points[inter.vertexIdx] = [Math.round(pt.x - pe.x), Math.round(pt.y - pe.y)];
            renderCanvas();
            renderOverlay();
          }
          return;
        }

        if (inter.type === 'marquee') {
          inter.currX = pt.x;
          inter.currY = pt.y;
          const mRect = {
            x: Math.min(inter.startX, inter.currX),
            y: Math.min(inter.startY, inter.currY),
            w: Math.abs(inter.currX - inter.startX),
            h: Math.abs(inter.currY - inter.startY)
          };
          const matched = state.elements
            .filter(el => el.visible && !el.locked && rectsIntersect(mRect, el))
            .map(el => el.id);
          state.selectedIds = inter.shiftKey
            ? Array.from(new Set([...inter.baseSelected, ...matched]))
            : matched;
          renderOverlay();
          return;
        }

        if (inter.type === 'drawCreate') {
          let cx = pt.x, cy = pt.y;
          if (e.shiftKey && ['rect', 'ellipse', 'triangle', 'star'].includes(inter.tool)) {
            const dx = cx - inter.startX;
            const dy = cy - inter.startY;
            const side = Math.max(Math.abs(dx), Math.abs(dy));
            cx = inter.startX + Math.sign(dx || 1) * side;
            cy = inter.startY + Math.sign(dy || 1) * side;
          }
          inter.currX = cx;
          inter.currY = cy;
          renderOverlay();
          return;
        }

        if (inter.type === 'brush') {
          const last = inter.points[inter.points.length - 1];
          if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 2.2) {
            inter.points.push(pt);
            renderOverlay();
          }
          return;
        }

        if (inter.type === 'eraser') {
          state.eraserTrail.push(pt);
          if (state.eraserTrail.length > 24) state.eraserTrail.shift();
          markEraserHit(pt.x, pt.y);
          renderCanvas();
          renderOverlay();
        }
      });

      // 指针松开
      dom.viewport.addEventListener('pointerup', (e) => {
        if (state.tool === 'pen' && state.penDraft && state.penDraft.draggingHandle) {
          state.penDraft.draggingHandle = false;
          renderOverlay();
          return;
        }

        if (!state.interaction) return;
        const inter = state.interaction;
        state.interaction = null;
        state.smartGuides = [];

        if (inter.type === 'pan') {
          updateToolUI();
          return;
        }

        if (inter.type === 'move') {
          if (inter.moved || inter.duplicatedOnDrag) {
            pushHistory();
            if (inter.duplicatedOnDrag) showToast('已通过 Alt 拖拽复制对象');
          }
          updateToolUI();
          renderAll();
          return;
        }

        if (inter.type === 'resize') {
          pushHistory();
          renderAll();
          return;
        }

        if (inter.type === 'polyVertex') {
          const pe = state.elements.find(it => it.id === inter.elId);
          if (pe) recomputePolygonBBox(pe);
          if (inter.moved || inter.inserted) pushHistory();
          updateToolUI();
          renderAll();
          return;
        }

        if (inter.type === 'marquee') {
          renderAll();
          return;
        }

        if (inter.type === 'brush') {
          if (inter.points.length >= 2) {
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const p of inter.points) {
              minX = Math.min(minX, p.x);
              minY = Math.min(minY, p.y);
              maxX = Math.max(maxX, p.x);
              maxY = Math.max(maxY, p.y);
            }
            const bw = Math.max(4, maxX - minX);
            const bh = Math.max(4, maxY - minY);
            const el = {
              id: uid(),
              type: 'brush',
              name: '手绘笔迹',
              x: Math.round(minX),
              y: Math.round(minY),
              w: Math.round(bw),
              h: Math.round(bh),
              fill: 'transparent',
              stroke: state.drawStyle.brushColor,
              strokeWidth: state.drawStyle.brushWidth,
              opacity: 1,
              points: inter.points.map(p => ({ x: (p.x - minX) / bw, y: (p.y - minY) / bh })),
              annotation: { text: '', index: '', color: '#EF4444' },
              visible: true,
              locked: false
            };
            state.elements.push(el);
            pushHistory();
          }
          renderAll();
          return;
        }

        if (inter.type === 'eraser') {
          state.eraserTrail = [];
          if (state.eraserMarkedIds.size > 0) {
            state.elements = state.elements.filter(el => !state.eraserMarkedIds.has(el.id));
            state.selectedIds = state.selectedIds.filter(id => !state.eraserMarkedIds.has(id));
            const cnt = state.eraserMarkedIds.size;
            state.eraserMarkedIds.clear();
            syncActivePage();
            pushHistory();
            showToast(`已擦除 ${cnt} 个对象`);
          }
          renderAll();
          return;
        }

        if (inter.type === 'drawCreate') {
          const x1 = inter.startX, y1 = inter.startY;
          const x2 = inter.currX, y2 = inter.currY;
          const rx = Math.min(x1, x2), ry = Math.min(y1, y2);
          const rw = Math.abs(x2 - x1), rh = Math.abs(y2 - y1);
          const isClick = rw < 8 && rh < 8;

          let newEl = null;

          if (inter.tool === 'placeComponent' && inter.compType) {
            const spec = UI_COMPONENTS.find(c => c.type === inter.compType);
            if (spec) {
              newEl = isClick
                ? createComponentElement(spec.type, x1 - spec.defaultW / 2, y1 - spec.defaultH / 2, spec.defaultW, spec.defaultH)
                : createComponentElement(spec.type, rx, ry, rw, rh);
            }
          } else if (inter.tool === 'line' || inter.tool === 'arrow') {
            const w = Math.max(4, isClick ? 120 : rw);
            const h = Math.max(4, isClick ? 4 : rh);
            const x = isClick ? x1 : rx;
            const y = isClick ? y1 : ry;
            newEl = createShapeElement(inter.tool, x, y, w, h, {
              x1Rel: isClick ? 0 : (x1 - x) / w,
              y1Rel: isClick ? 0.5 : (y1 - y) / h,
              x2Rel: isClick ? 1 : (x2 - x) / w,
              y2Rel: isClick ? 0.5 : (y2 - y) / h
            });
          } else if (inter.tool === 'text') {
            newEl = createShapeElement('text', isClick ? x1 : rx, isClick ? y1 - 12 : ry, isClick ? 160 : Math.max(80, rw), isClick ? 36 : Math.max(30, rh));
          } else {
            newEl = createShapeElement(inter.tool, isClick ? x1 - 60 : rx, isClick ? y1 - 45 : ry, isClick ? 120 : rw, isClick ? 90 : rh);
          }

          if (newEl) {
            state.elements.push(newEl);
            state.selectedIds = [newEl.id];
            pushHistory();
            // 若非连续组件填充，切回选择工具；若为文本工具，立刻进入原地编辑
            if (inter.tool === 'text') {
              setTool('select');
              renderAll();
              openInlineEditor(newEl, false);
              return;
            }
            if (inter.tool !== 'placeComponent') {
              setTool('select');
            }
            renderAll();
          }
        }
      });
    }

    function markEraserHit(cx, cy) {
      for (const el of state.elements) {
        if (el.locked || !el.visible) continue;
        if (hitTestElement(el, cx, cy, 10 / state.zoom)) {
          state.eraserMarkedIds.add(el.id);
        }
      }
    }


    /* ======================================================================
       19. 键盘快捷键监听（严格隔离输入框聚焦状态）
       ====================================================================== */
    function bindKeyboardEvents() {
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Alt') {
          state.altPressed = true;
        }

        // 大图查看/对比模式覆盖画布时，忽略除 Escape 外的全部快捷键（Escape 用于退出查看）
        const viewerActive = (dom.uiImageViewer && !dom.uiImageViewer.classList.contains('hidden'))
          || (dom.compareViewer && !dom.compareViewer.classList.contains('hidden'));
        if (viewerActive) {
          if (e.key === 'Escape') {
            if (dom.uiImageViewer && !dom.uiImageViewer.classList.contains('hidden')) hideUiImage();
            else hideUiCompare();
          }
          return;
        }

        // 若当前正在编辑输入框/文本域，仅响应 Escape 失焦，不拦截其他快捷键
        if (isInputFocused()) {
          if (e.key === 'Escape') document.activeElement.blur();
          return;
        }

        const ctrl = e.ctrlKey || e.metaKey;
        const key = e.key.toLowerCase();

        // Space 临时抓手平移
        if (e.code === 'Space' && !state.spacePressed) {
          e.preventDefault();
          state.spacePressed = true;
          updateToolUI();
          return;
        }

        // 钢笔工具专用按键：Enter 结束开放路径 / Esc 取消
        if (state.tool === 'pen' && state.penDraft) {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitPenDraft(false);
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            state.penDraft = null;
            updateToolUI();
            renderOverlay();
            showToast('已取消钢笔绘制');
            return;
          }
        }

        // Esc 退出当前模式或取消选中
        if (e.key === 'Escape') {
          if (state.tool !== 'select') {
            setTool('select');
          } else {
            state.selectedIds = [];
            renderAll();
          }
          return;
        }

        // 撤销与重做
        if (ctrl && key === 'z' && !e.shiftKey) {
          e.preventDefault();
          undo();
          return;
        }
        if ((ctrl && key === 'z' && e.shiftKey) || (ctrl && key === 'y')) {
          e.preventDefault();
          redo();
          return;
        }

        // 复制 / 粘贴 / 副本 / 全选
        if (ctrl && key === 'c') { e.preventDefault(); copySelected(); return; }
        if (ctrl && key === 'v') { e.preventDefault(); pasteClipboard(); return; }
        if (ctrl && key === 'd') { e.preventDefault(); duplicateSelected(); return; }
        if (ctrl && key === 'a') { e.preventDefault(); selectAll(); return; }

        // 缩放快捷键
        if (ctrl && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoomAtPoint(state.zoom * 1.15); return; }
        if (ctrl && e.key === '-') { e.preventDefault(); zoomAtPoint(state.zoom / 1.15); return; }
        if (ctrl && e.key === '0') { e.preventDefault(); fitCanvasToScreen(); return; }

        // 删除选中
        if (e.key === 'Delete' || e.key === 'Backspace') {
          if (state.selectedIds.length) {
            e.preventDefault();
            deleteSelected();
          }
          return;
        }

        // 方向键微调选中对象（Shift 步进 10px）
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && state.selectedIds.length) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const dx = e.key === 'ArrowLeft' ? -step : (e.key === 'ArrowRight' ? step : 0);
          const dy = e.key === 'ArrowUp' ? -step : (e.key === 'ArrowDown' ? step : 0);
          state.elements.forEach(el => {
            if (state.selectedIds.includes(el.id) && !el.locked) {
              el.x += dx;
              el.y += dy;
            }
          });
          pushHistory();
          renderAll();
          return;
        }

        // 单键工具切换
        if (!ctrl && !e.altKey) {
          const toolMap = {
            v: 'select', h: 'hand', b: 'brush', p: 'pen', e: 'eraser',
            t: 'text', r: 'rect', o: 'ellipse', l: 'line', a: 'arrow'
          };
          if (toolMap[key]) {
            e.preventDefault();
            setTool(toolMap[key]);
          }
        }
      });

      window.addEventListener('keyup', (e) => {
        if (e.key === 'Alt') state.altPressed = false;
        if (e.code === 'Space') {
          state.spacePressed = false;
          updateToolUI();
        }
      });
    }

