/* ProtoCraft UI — 07b-render.js：标注渲染/画布重绘/overlay/选择与缩放手柄（由 07-render.js 拆分，先加载 07a） */
    function wrapTextLines(str, maxChars, maxLines = 4) {
      const result = [];
      let line = '';
      for (const ch of String(str)) {
        if (ch === '\n') {
          result.push(line);
          line = '';
          continue;
        }
        line += ch;
        if (line.length >= maxChars) {
          result.push(line);
          line = '';
          if (result.length >= maxLines) break;
        }
      }
      if (line && result.length < maxLines) result.push(line);
      return result;
    }

    /** 渲染单个元素的左上角 UI 标注胶囊标签（尺寸随元素大小自适应，不显示编号） */
    function renderAnnotationToSvg(el) {
      if (!el.visible || !el.annotation) return null;
      const text = (el.annotation.text || '').trim();
      if (!text) return null;

      const color = el.annotation.color || '#EF4444';
      const labelStr = text;

      // 尺寸随元素高度自适应：大元素配大胶囊，小元素缩到可读下限
      const badgeH = clamp(Math.round(el.h * 0.16), 16, 34);
      const fs = clamp(Math.round(badgeH * 0.52), 9, 15);
      const charScale = fs / 11;

      // 估算中英文字符宽度以便自适应胶囊宽度
      let estWidth = 9 * charScale;
      for (const ch of labelStr) {
        estWidth += (ch.charCodeAt(0) > 255 ? 11.5 : 6.8) * charScale;
      }
      const badgeW = Math.max(Math.ceil(fs * 2.4), Math.ceil(estWidth));
      const rx = badgeH / 2;

      // 固定展示在对应对象区域的左上角（若对象紧贴画布顶部则自动下移到区域内部左上角，防止导出裁切）
      const bx = el.x;
      const by = el.y >= badgeH + 4 ? el.y - badgeH - 4 : el.y + 4;

      const g = createSvgEl('g', {
        'data-annotation-for': el.id,
        class: 'annotation-badge'
      });

      // 胶囊背景
      g.appendChild(createSvgEl('rect', {
        x: bx, y: by, width: badgeW, height: badgeH, rx,
        fill: color, stroke: '#FFFFFF', 'stroke-width': 1.5
      }));

      // 标注文字
      const txt = createSvgEl('text', {
        x: bx + badgeW / 2, y: by + badgeH / 2 + 0.5,
        'text-anchor': 'middle', 'dominant-baseline': 'central',
        fill: '#FFFFFF', 'font-size': fs, 'font-weight': '600',
        'font-family': '"Inter", "PingFang SC", "Microsoft YaHei", sans-serif'
      });
      txt.textContent = labelStr;
      g.appendChild(txt);

      return g;
    }

    function renderCanvas() {
      dom.layerElements.innerHTML = '';
      dom.layerAnnotations.innerHTML = '';

      for (const el of state.elements) {
        const node = renderElementToSvg(el);
        if (node) dom.layerElements.appendChild(node);
      }

      if (state.showAnnotations) {
        for (const el of state.elements) {
          const ann = renderAnnotationToSvg(el);
          if (ann) dom.layerAnnotations.appendChild(ann);
        }
      }
    }


    /* ======================================================================
       11. 屏幕空间交互覆盖层渲染（选中框、8控制点、智能对齐线、钢笔草稿、框选）
       ====================================================================== */
    function renderOverlay() {
      const ov = dom.overlaySvg;
      ov.innerHTML = '';

      // 0) 合并组边界（紫色虚线框，最底层）
      if (state.tool === 'select' || state.tool === 'hand') {
        renderGroupOutlines(ov);
      }

      // 1) 智能对齐参考线（洋红/珊瑚红）
      if (state.smartGuides.length) {
        for (const g of state.smartGuides) {
          const p1 = g.type === 'v' ? canvasToViewport(g.pos, g.start) : canvasToViewport(g.start, g.pos);
          const p2 = g.type === 'v' ? canvasToViewport(g.pos, g.end) : canvasToViewport(g.end, g.pos);
          ov.appendChild(createSvgEl('line', {
            x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y,
            stroke: '#EC4899', 'stroke-width': 1.2,
            'stroke-dasharray': g.isCenter ? '4 3' : 'none'
          }));
          // 端点小叉标记
          for (const pt of [p1, p2]) {
            ov.appendChild(createSvgEl('path', {
              d: `M ${pt.x - 3} ${pt.y - 3} L ${pt.x + 3} ${pt.y + 3} M ${pt.x + 3} ${pt.y - 3} L ${pt.x - 3} ${pt.y + 3}`,
              stroke: '#EC4899', 'stroke-width': 1.2
            }));
          }
        }
      }

      // 2) 选中对象高亮框与 8 个缩放控制点
      const selectedEls = state.elements.filter(e => state.selectedIds.includes(e.id) && e.visible);
      if (selectedEls.length) {
        // 多选时先绘制每个独立元素的浅蓝细框
        if (selectedEls.length > 1) {
          for (const el of selectedEls) {
            const tl = canvasToViewport(el.x, el.y);
            const br = canvasToViewport(el.x + el.w, el.y + el.h);
            ov.appendChild(createSvgEl('rect', {
              x: tl.x, y: tl.y, width: Math.max(1, br.x - tl.x), height: Math.max(1, br.y - tl.y),
              fill: 'none', stroke: '#60A5FA', 'stroke-width': 1, 'stroke-dasharray': '3 2'
            }));
          }
        }

        const bbox = getSelectionBBox();
        if (bbox) {
          const tl = canvasToViewport(bbox.x, bbox.y);
          const br = canvasToViewport(bbox.x + bbox.w, bbox.y + bbox.h);
          const bw = Math.max(1, br.x - tl.x);
          const bh = Math.max(1, br.y - tl.y);
          const allLocked = selectedEls.every(e => e.locked);

          ov.appendChild(createSvgEl('rect', {
            x: tl.x, y: tl.y, width: bw, height: bh,
            fill: 'none', stroke: allLocked ? '#94A3B8' : '#2563EB', 'stroke-width': 1.5
          }));

          // 尺寸小标签
          const dimLabel = `${Math.round(bbox.w)} × ${Math.round(bbox.h)}`;
          const pillW = dimLabel.length * 6.5 + 12;
          ov.appendChild(createSvgEl('rect', {
            x: tl.x + bw / 2 - pillW / 2, y: br.y + 8, width: pillW, height: 18, rx: 5,
            fill: '#2563EB'
          }));
          const dimTxt = createSvgEl('text', {
            x: tl.x + bw / 2, y: br.y + 17.5, 'text-anchor': 'middle', 'dominant-baseline': 'central',
            fill: '#FFFFFF', 'font-size': 10, 'font-weight': '600'
          });
          dimTxt.textContent = dimLabel;
          ov.appendChild(dimTxt);

          // 若未锁定，绘制 8 个缩放控制点
          if (!allLocked) {
            const handles = getResizeHandlesScreen(tl.x, tl.y, bw, bh);
            for (const h of handles) {
              ov.appendChild(createSvgEl('rect', {
                x: h.x - 4, y: h.y - 4, width: 8, height: 8, rx: 2,
                fill: '#FFFFFF', stroke: '#2563EB', 'stroke-width': 1.6
              }));
            }
          }
        }
      }

      // 2.5) 单选 polygon：绘制边中点（虚线小圆，点击插点）与顶点手柄（拖拽移动/双击删除）
      if (state.tool === 'select' && state.selectedIds.length === 1) {
        const pe = state.elements.find(it => it.id === state.selectedIds[0]);
        if (pe && pe.type === 'polygon' && !pe.locked && Array.isArray(pe.points) && pe.points.length >= 3) {
          const scr = pe.points.map(([dx, dy]) => canvasToViewport(pe.x + Number(dx), pe.y + Number(dy)));
          for (let i = 0; i < scr.length; i++) {
            const a = scr[i], b = scr[(i + 1) % scr.length];
            ov.appendChild(createSvgEl('circle', {
              cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, r: 3.2,
              fill: 'rgba(255,255,255,0.9)', stroke: '#60A5FA', 'stroke-width': 1, 'stroke-dasharray': '2 1.5'
            }));
          }
          for (const s of scr) {
            ov.appendChild(createSvgEl('circle', {
              cx: s.x, cy: s.y, r: 4.5, fill: '#FFFFFF', stroke: '#2563EB', 'stroke-width': 1.8
            }));
          }
        }
      }

      // 3) 框选虚线矩形
      if (state.interaction && state.interaction.type === 'marquee') {
        const m = state.interaction;
        const x1 = Math.min(m.startX, m.currX);
        const y1 = Math.min(m.startY, m.currY);
        const x2 = Math.max(m.startX, m.currX);
        const y2 = Math.max(m.startY, m.currY);
        const tl = canvasToViewport(x1, y1);
        const br = canvasToViewport(x2, y2);
        ov.appendChild(createSvgEl('rect', {
          x: tl.x, y: tl.y, width: br.x - tl.x, height: br.y - tl.y,
          fill: 'rgba(37, 99, 235, 0.08)', stroke: '#2563EB', 'stroke-width': 1.2, 'stroke-dasharray': '4 3'
        }));
      }

      // 4) 组件绘制填充预览框
      if (state.interaction && state.interaction.type === 'drawCreate') {
        const d = state.interaction;
        const rx = Math.min(d.startX, d.currX);
        const ry = Math.min(d.startY, d.currY);
        const rw = Math.abs(d.currX - d.startX);
        const rh = Math.abs(d.currY - d.startY);
        const tl = canvasToViewport(rx, ry);
        const br = canvasToViewport(rx + rw, ry + rh);
        ov.appendChild(createSvgEl('rect', {
          x: tl.x, y: tl.y, width: Math.max(1, br.x - tl.x), height: Math.max(1, br.y - tl.y),
          fill: 'rgba(37, 99, 235, 0.09)', stroke: '#2563EB', 'stroke-width': 1.5, 'stroke-dasharray': '5 3'
        }));
        const label = `${Math.round(rw)} × ${Math.round(rh)}`;
        const badge = createSvgEl('text', {
          x: br.x + 6, y: br.y + 12, fill: '#2563EB', 'font-size': 11, 'font-weight': '600'
        });
        badge.textContent = label;
        ov.appendChild(badge);
      }

      // 5) 自由画笔实时预览
      if (state.interaction && state.interaction.type === 'brush' && state.interaction.points.length > 1) {
        const pts = state.interaction.points.map(p => canvasToViewport(p.x, p.y));
        let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
        for (let i = 1; i < pts.length; i++) {
          d += ` L ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}`;
        }
        ov.appendChild(createSvgEl('path', {
          d, fill: 'none',
          stroke: state.drawStyle.brushColor,
          'stroke-width': state.drawStyle.brushWidth * state.zoom,
          'stroke-linecap': 'round', 'stroke-linejoin': 'round'
        }));
      }

      // 6) 钢笔工具实时锚点、贝塞尔控制柄与预览曲线
      if (state.penDraft && state.penDraft.nodes.length) {
        const nodes = state.penDraft.nodes;
        const screenNodes = nodes.map(n => ({
          ...canvasToViewport(n.x, n.y),
          inPt: canvasToViewport(n.inX, n.inY),
          outPt: canvasToViewport(n.outX, n.outY)
        }));

        // 已放置路径
        let d = `M ${screenNodes[0].x.toFixed(1)} ${screenNodes[0].y.toFixed(1)}`;
        for (let i = 1; i < screenNodes.length; i++) {
          const prev = screenNodes[i - 1];
          const curr = screenNodes[i];
          d += ` C ${prev.outPt.x.toFixed(1)} ${prev.outPt.y.toFixed(1)}, ${curr.inPt.x.toFixed(1)} ${curr.inPt.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
        }
        ov.appendChild(createSvgEl('path', {
          d, fill: 'none', stroke: state.drawStyle.stroke || '#2563EB', 'stroke-width': 2
        }));

        // 鼠标橡皮筋预览线
        if (state.penDraft.cursor && !state.penDraft.draggingHandle) {
          const last = screenNodes[screenNodes.length - 1];
          const cur = canvasToViewport(state.penDraft.cursor.x, state.penDraft.cursor.y);
          const previewD = `M ${last.x.toFixed(1)} ${last.y.toFixed(1)} C ${last.outPt.x.toFixed(1)} ${last.outPt.y.toFixed(1)}, ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}, ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}`;
          ov.appendChild(createSvgEl('path', {
            d: previewD, fill: 'none', stroke: '#60A5FA', 'stroke-width': 1.5, 'stroke-dasharray': '4 3'
          }));
        }

        // 控制柄与锚点
        const nearFirst = state.penDraft.cursor && nodes.length >= 2 &&
          Math.hypot(state.penDraft.cursor.x - nodes[0].x, state.penDraft.cursor.y - nodes[0].y) * state.zoom <= 11;

        screenNodes.forEach((sn, idx) => {
          // 绘制控制柄连线与小圆点
          if (Math.hypot(sn.inPt.x - sn.x, sn.inPt.y - sn.y) > 2) {
            ov.appendChild(createSvgEl('line', { x1: sn.x, y1: sn.y, x2: sn.inPt.x, y2: sn.inPt.y, stroke: '#93C5FD', 'stroke-width': 1.2 }));
            ov.appendChild(createSvgEl('circle', { cx: sn.inPt.x, cy: sn.inPt.y, r: 3.5, fill: '#FFFFFF', stroke: '#2563EB', 'stroke-width': 1.4 }));
          }
          if (Math.hypot(sn.outPt.x - sn.x, sn.outPt.y - sn.y) > 2) {
            ov.appendChild(createSvgEl('line', { x1: sn.x, y1: sn.y, x2: sn.outPt.x, y2: sn.outPt.y, stroke: '#93C5FD', 'stroke-width': 1.2 }));
            ov.appendChild(createSvgEl('circle', { cx: sn.outPt.x, cy: sn.outPt.y, r: 3.5, fill: '#FFFFFF', stroke: '#2563EB', 'stroke-width': 1.4 }));
          }
          // 锚点本体
          const isFirstClose = idx === 0 && nearFirst;
          ov.appendChild(createSvgEl('circle', {
            cx: sn.x, cy: sn.y, r: isFirstClose ? 6.5 : 4.5,
            fill: isFirstClose ? '#10B981' : '#FFFFFF',
            stroke: isFirstClose ? '#059669' : '#2563EB', 'stroke-width': 2
          }));
        });
      }

      // 7) 橡皮擦轨迹指示
      if (state.eraserTrail.length > 1) {
        const pts = state.eraserTrail.map(p => canvasToViewport(p.x, p.y));
        let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
        for (let i = 1; i < pts.length; i++) d += ` L ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}`;
        ov.appendChild(createSvgEl('path', {
          d, fill: 'none', stroke: 'rgba(239, 68, 68, 0.45)', 'stroke-width': 12, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
        }));
      }

      // 最后：同步跟随选区的浮动工具栏
      updateSelectionToolbar();
    }

    // —— 选中对象浮动工具栏（跟随选区上方，含删除按钮） ——
    function ensureSelectionToolbar() {
      const tbar = dom.selectionToolbar;
      if (!tbar || tbar.dataset.built) return;
      tbar.dataset.built = '1';
      tbar.innerHTML = `
        <span data-sel-count class="px-1.5 text-[10px] font-medium text-gray-500 tabular-nums"></span>
        <button data-sel-del type="button" title="删除选中对象 (Delete)" class="w-6 h-6 rounded-md flex items-center justify-center text-gray-500 hover:text-red-500 hover:bg-red-50 transition-colors">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 6h18"></path>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"></path>
            <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
            <line x1="10" y1="11" x2="10" y2="17"></line>
            <line x1="14" y1="11" x2="14" y2="17"></line>
          </svg>
        </button>`;
      const delBtn = tbar.querySelector('[data-sel-del]');
      delBtn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
      });
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteSelected();
      });
    }

    function updateSelectionToolbar() {
      const tbar = dom.selectionToolbar;
      if (!tbar) return;
      ensureSelectionToolbar();
      const sel = state.elements.filter(el => state.selectedIds.includes(el.id) && el.visible !== false);
      const interaction = state.interaction;
      const busy = interaction && interaction.type !== 'move' && interaction.type !== 'pan';
      if (!sel.length || state.tool === 'eraser' || busy) {
        tbar.classList.add('hidden');
        return;
      }
      const bb = getSelectionBBox();
      if (!bb) {
        tbar.classList.add('hidden');
        return;
      }
      const tl = canvasToViewport(bb.x, bb.y);
      const tr = canvasToViewport(bb.x + bb.w, bb.y);
      const cx = (tl.x + tr.x) / 2;
      const top = Math.max(tl.y - 38, 4);
      tbar.style.left = `${Math.round(cx)}px`;
      tbar.style.top = `${Math.round(top)}px`;
      const countEl = tbar.querySelector('[data-sel-count]');
      if (countEl) countEl.textContent = sel.length > 1 ? `×${sel.length}` : '';
      tbar.classList.remove('hidden');
    }

    function getResizeHandlesScreen(x, y, w, h) {
      return [
        { id: 'nw', x, y, cursor: 'nwse-resize' },
        { id: 'n', x: x + w / 2, y, cursor: 'ns-resize' },
        { id: 'ne', x: x + w, y, cursor: 'nesw-resize' },
        { id: 'e', x: x + w, y: y + h / 2, cursor: 'ew-resize' },
        { id: 'se', x: x + w, y: y + h, cursor: 'nwse-resize' },
        { id: 's', x: x + w / 2, y: y + h, cursor: 'ns-resize' },
        { id: 'sw', x, y: y + h, cursor: 'nesw-resize' },
        { id: 'w', x, y: y + h / 2, cursor: 'ew-resize' }
      ];
    }

    function hitTestResizeHandle(clientX, clientY) {
      const selectedEls = state.elements.filter(e => state.selectedIds.includes(e.id) && e.visible && !e.locked);
      if (!selectedEls.length) return null;
      const bbox = getSelectionBBox(selectedEls.map(e => e.id));
      if (!bbox) return null;
      const rect = dom.viewport.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const tl = canvasToViewport(bbox.x, bbox.y);
      const br = canvasToViewport(bbox.x + bbox.w, bbox.y + bbox.h);
      const handles = getResizeHandlesScreen(tl.x, tl.y, Math.max(1, br.x - tl.x), Math.max(1, br.y - tl.y));
      for (const h of handles) {
        if (Math.abs(sx - h.x) <= 7 && Math.abs(sy - h.y) <= 7) {
          return h;
        }
      }
      return null;
    }

    // polygon 顶点/边中点手柄命中测试（仅单选未锁定 polygon 时）；返回 {kind:'vertex'|'mid', idx, elId}
    function hitTestPolygonVertexHandle(clientX, clientY) {
      if (state.tool !== 'select' || state.selectedIds.length !== 1) return null;
      const el = state.elements.find(it => it.id === state.selectedIds[0]);
      if (!el || el.type !== 'polygon' || el.locked || el.hidden || el.visible === false) return null;
      if (!Array.isArray(el.points) || el.points.length < 3) return null;
      const rect = dom.viewport.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const scr = el.points.map(([dx, dy]) => canvasToViewport(el.x + Number(dx), el.y + Number(dy)));
      for (let i = 0; i < scr.length; i++) {
        if (Math.hypot(sx - scr[i].x, sy - scr[i].y) <= 9) {
          return { kind: 'vertex', idx: i, elId: el.id };
        }
      }
      for (let i = 0; i < scr.length; i++) {
        const a = scr[i], b = scr[(i + 1) % scr.length];
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (Math.hypot(sx - mx, sy - my) <= 8) {
          return { kind: 'mid', idx: i, elId: el.id };
        }
      }
      return null;
    }

    // 顶点编辑后重算 polygon 包围盒：x/y/w/h 收敛到顶点范围，points 归一化为相对左上角偏移
    function recomputePolygonBBox(el) {
      const pts = (Array.isArray(el.points) ? el.points : [])
        .map(p => (Array.isArray(p) && p.length >= 2) ? [(Number(p[0]) || 0), (Number(p[1]) || 0)] : null)
        .filter(Boolean);
      if (pts.length < 3) return;
      const xs = pts.map(p => p[0]);
      const ys = pts.map(p => p[1]);
      const minX = Math.min(...xs), minY = Math.min(...ys);
      const maxX = Math.max(...xs), maxY = Math.max(...ys);
      el.x = el.x + Math.round(minX);
      el.y = el.y + Math.round(minY);
      el.w = Math.max(4, Math.round(maxX - minX));
      el.h = Math.max(4, Math.round(maxY - minY));
      el.points = pts.map(([px, py]) => [Math.round(px - minX), Math.round(py - minY)]);
    }

