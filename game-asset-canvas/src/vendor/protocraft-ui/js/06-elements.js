/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       7. 创建元素工厂（UI 组件、预设形状、文本、手绘、钢笔）
       ====================================================================== */
    function createComponentElement(type, x, y, w, h) {
      const spec = UI_COMPONENTS.find(c => c.type === type);
      if (!spec) return null;
      return {
        id: uid(),
        type: spec.type,
        name: spec.name,
        x: Math.round(x),
        y: Math.round(y),
        w: Math.max(24, Math.round(w || spec.defaultW)),
        h: Math.max(20, Math.round(h || spec.defaultH)),
        opacity: 1,
        textAlign: 'left',
        direction: 'h',
        ...cloneDeep(spec.defaults),
        annotation: { text: '', index: '', color: '#EF4444' },
        description: '',
        visible: true,
        locked: false
      };
    }

    function createShapeElement(type, x, y, w, h, extra = {}) {
      const names = {
        rect: '矩形', ellipse: '圆形', line: '直线', arrow: '箭头',
        triangle: '三角形', star: '星形', text: '文本', polygon: '多边形'
      };
      const isLine = type === 'line' || type === 'arrow';
      const isText = type === 'text';
      return {
        id: uid(),
        type,
        name: names[type] || '图形',
        x: Math.round(x),
        y: Math.round(y),
        w: Math.max(isLine ? 4 : 12, Math.round(w)),
        h: Math.max(isLine ? 4 : 12, Math.round(h)),
        fill: isLine || isText ? 'transparent' : state.drawStyle.fill,
        stroke: isText ? 'transparent' : state.drawStyle.stroke,
        strokeWidth: isText ? 0 : state.drawStyle.strokeWidth,
        radius: type === 'rect' ? state.drawStyle.radius : 0,
        opacity: 1,
        text: isText ? '双击编辑文本' : '',
        fontSize: state.drawStyle.fontSize,
        textColor: state.drawStyle.textColor,
        textAlign: 'left',
        direction: 'h',
        annotation: { text: '', index: '', color: '#EF4444' },
        description: '',
        visible: true,
        locked: false,
        ...extra
      };
    }

    /* ======================================================================
       8. 几何辅助：包围框、碰撞检测、贝塞尔与手绘路径构造
       ====================================================================== */
    function getSelectionBBox(ids = state.selectedIds) {
      const els = state.elements.filter(e => ids.includes(e.id));
      if (!els.length) return null;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const el of els) {
        minX = Math.min(minX, el.x);
        minY = Math.min(minY, el.y);
        maxX = Math.max(maxX, el.x + el.w);
        maxY = Math.max(maxY, el.y + el.h);
      }
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }

    function rectsIntersect(a, b) {
      return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
    }

    function distToSegment(px, py, x1, y1, x2, y2) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      if (dx === 0 && dy === 0) return Math.hypot(px - x1, py - y1);
      const t = clamp(((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy), 0, 1);
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }

    function hitTestElement(el, cx, cy, tolerance = 6) {
      if (!el.visible) return false;
      const pad = Math.max(tolerance, (el.strokeWidth || 0) / 2 + 4);
      if (cx < el.x - pad || cx > el.x + el.w + pad || cy < el.y - pad || cy > el.y + el.h + pad) {
        return false;
      }
      if (el.type === 'line' || el.type === 'arrow') {
        const x1 = el.x + (el.x1Rel ?? 0) * el.w;
        const y1 = el.y + (el.y1Rel ?? 0) * el.h;
        const x2 = el.x + (el.x2Rel ?? 1) * el.w;
        const y2 = el.y + (el.y2Rel ?? 1) * el.h;
        return distToSegment(cx, cy, x1, y1, x2, y2) <= pad + 4;
      }
      if (el.type === 'brush' && el.points && el.points.length > 1) {
        for (let i = 0; i < el.points.length - 1; i++) {
          const p1 = el.points[i];
          const p2 = el.points[i + 1];
          const d = distToSegment(cx, cy, el.x + p1.x * el.w, el.y + p1.y * el.h, el.x + p2.x * el.w, el.y + p2.y * el.h);
          if (d <= pad + 4) return true;
        }
        return false;
      }
      return true;
    }

    function findTopElementAt(cx, cy, includeLocked = false) {
      for (let i = state.elements.length - 1; i >= 0; i--) {
        const el = state.elements[i];
        if (!el.visible) continue;
        if (!includeLocked && el.locked) continue;
        if (hitTestElement(el, cx, cy, 6 / state.zoom)) return el;
      }
      return null;
    }

    /** 根据归一化点集生成平滑手绘二次贝塞尔 SVG 路径 */
    function buildSmoothBrushPath(points, x, y, w, h) {
      if (!points || !points.length) return '';
      const abs = points.map(p => ({ x: x + p.x * w, y: y + p.y * h }));
      if (abs.length === 1) {
        return `M ${abs[0].x.toFixed(1)} ${abs[0].y.toFixed(1)} l 0.1 0.1`;
      }
      let d = `M ${abs[0].x.toFixed(1)} ${abs[0].y.toFixed(1)}`;
      for (let i = 1; i < abs.length - 1; i++) {
        const mx = (abs[i].x + abs[i + 1].x) / 2;
        const my = (abs[i].y + abs[i + 1].y) / 2;
        d += ` Q ${abs[i].x.toFixed(1)} ${abs[i].y.toFixed(1)}, ${mx.toFixed(1)} ${my.toFixed(1)}`;
      }
      const last = abs[abs.length - 1];
      d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
      return d;
    }

    /** 根据钢笔锚点生成三次贝塞尔 SVG 路径 */
    function buildPenPath(nodes, closed, x = 0, y = 0, w = 1, h = 1, isRelative = true) {
      if (!nodes || !nodes.length) return '';
      const mapX = v => isRelative ? x + v * w : v;
      const mapY = v => isRelative ? y + v * h : v;
      let d = `M ${mapX(nodes[0].x).toFixed(1)} ${mapY(nodes[0].y).toFixed(1)}`;
      for (let i = 1; i < nodes.length; i++) {
        const prev = nodes[i - 1];
        const curr = nodes[i];
        d += ` C ${mapX(prev.outX).toFixed(1)} ${mapY(prev.outY).toFixed(1)}, ${mapX(curr.inX).toFixed(1)} ${mapY(curr.inY).toFixed(1)}, ${mapX(curr.x).toFixed(1)} ${mapY(curr.y).toFixed(1)}`;
      }
      if (closed && nodes.length > 2) {
        const last = nodes[nodes.length - 1];
        const first = nodes[0];
        d += ` C ${mapX(last.outX).toFixed(1)} ${mapY(last.outY).toFixed(1)}, ${mapX(first.inX).toFixed(1)} ${mapY(first.inY).toFixed(1)}, ${mapX(first.x).toFixed(1)} ${mapY(first.y).toFixed(1)} Z`;
      }
      return d;
    }

    /** 计算钢笔三次贝塞尔曲线精确包围框（采样保证不裁切曲线） */
    function computePenBBox(nodes, closed) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const addPt = (px, py) => {
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
      };
      const sampleCubic = (p0, p1) => {
        for (let i = 0; i <= 20; i++) {
          const t = i / 20;
          const mt = 1 - t;
          const x = mt * mt * mt * p0.x + 3 * mt * mt * t * p0.outX + 3 * mt * t * t * p1.inX + t * t * t * p1.x;
          const y = mt * mt * mt * p0.y + 3 * mt * mt * t * p0.outY + 3 * mt * t * t * p1.inY + t * t * t * p1.y;
          addPt(x, y);
        }
      };
      for (const n of nodes) addPt(n.x, n.y);
      for (let i = 1; i < nodes.length; i++) sampleCubic(nodes[i - 1], nodes[i]);
      if (closed && nodes.length > 2) sampleCubic(nodes[nodes.length - 1], nodes[0]);
      return {
        x: minX,
        y: minY,
        w: Math.max(4, maxX - minX),
        h: Math.max(4, maxY - minY)
      };
    }

    /** 计算五角星顶点字符串 */
    function buildStarPoints(x, y, w, h) {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const rx = w / 2;
      const ry = h / 2;
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const rRatio = i % 2 === 0 ? 1 : 0.42;
        pts.push(`${(cx + Math.cos(angle) * rx * rRatio).toFixed(1)},${(cy + Math.sin(angle) * ry * rRatio).toFixed(1)}`);
      }
      return pts.join(' ');
    }


    /* ======================================================================
       9. 智能对齐（Smart Guides）核心算法
       ====================================================================== */
    function getSnapTargets(excludeIds) {
      const vTargets = [
        { pos: 0, start: 0, end: state.canvasH, isCenter: false },
        { pos: state.canvasW / 2, start: 0, end: state.canvasH, isCenter: true },
        { pos: state.canvasW, start: 0, end: state.canvasH, isCenter: false }
      ];
      const hTargets = [
        { pos: 0, start: 0, end: state.canvasW, isCenter: false },
        { pos: state.canvasH / 2, start: 0, end: state.canvasW, isCenter: true },
        { pos: state.canvasH, start: 0, end: state.canvasW, isCenter: false }
      ];

      for (const el of state.elements) {
        if (!el.visible || excludeIds.has(el.id)) continue;
        vTargets.push(
          { pos: el.x, start: el.y, end: el.y + el.h, isCenter: false },
          { pos: el.x + el.w / 2, start: el.y, end: el.y + el.h, isCenter: true },
          { pos: el.x + el.w, start: el.y, end: el.y + el.h, isCenter: false }
        );
        hTargets.push(
          { pos: el.y, start: el.x, end: el.x + el.w, isCenter: false },
          { pos: el.y + el.h / 2, start: el.x, end: el.x + el.w, isCenter: true },
          { pos: el.y + el.h, start: el.x, end: el.x + el.w, isCenter: false }
        );
      }
      return { vTargets, hTargets };
    }

    /** 移动时计算吸附偏移 dx/dy 与参考线 */
    function snapMoveBBox(bbox, excludeIds) {
      if (!state.smartGuidesEnabled) {
        state.smartGuides = [];
        return { dx: 0, dy: 0 };
      }
      const threshold = clamp(6 / state.zoom, 3, 10);
      const { vTargets, hTargets } = getSnapTargets(excludeIds);
      const guides = [];

      const xChecks = [bbox.x, bbox.x + bbox.w / 2, bbox.x + bbox.w];
      const yChecks = [bbox.y, bbox.y + bbox.h / 2, bbox.y + bbox.h];

      let bestDx = 0, minDxDist = threshold + 0.001, matchedV = null;
      for (const val of xChecks) {
        for (const t of vTargets) {
          const diff = t.pos - val;
          if (Math.abs(diff) < minDxDist) {
            minDxDist = Math.abs(diff);
            bestDx = diff;
            matchedV = t;
          }
        }
      }

      let bestDy = 0, minDyDist = threshold + 0.001, matchedH = null;
      for (const val of yChecks) {
        for (const t of hTargets) {
          const diff = t.pos - val;
          if (Math.abs(diff) < minDyDist) {
            minDyDist = Math.abs(diff);
            bestDy = diff;
            matchedH = t;
          }
        }
      }

      const snappedY = bbox.y + bestDy;
      const snappedX = bbox.x + bestDx;
      if (matchedV) {
        guides.push({
          type: 'v',
          pos: matchedV.pos,
          start: Math.min(matchedV.start, snappedY),
          end: Math.max(matchedV.end, snappedY + bbox.h),
          isCenter: matchedV.isCenter
        });
      }
      if (matchedH) {
        guides.push({
          type: 'h',
          pos: matchedH.pos,
          start: Math.min(matchedH.start, snappedX),
          end: Math.max(matchedH.end, snappedX + bbox.w),
          isCenter: matchedH.isCenter
        });
      }

      state.smartGuides = guides;
      return { dx: bestDx, dy: bestDy };
    }

    /** 缩放边缘时吸附单条边 */
    function snapResizeEdge(edgeVal, axis, spanStart, spanEnd, excludeIds) {
      if (!state.smartGuidesEnabled) return { val: edgeVal, guide: null };
      const threshold = clamp(6 / state.zoom, 3, 10);
      const { vTargets, hTargets } = getSnapTargets(excludeIds);
      const targets = axis === 'v' ? vTargets : hTargets;
      let best = null, minDist = threshold + 0.001;
      for (const t of targets) {
        const d = Math.abs(t.pos - edgeVal);
        if (d < minDist) {
          minDist = d;
          best = t;
        }
      }
      if (!best) return { val: edgeVal, guide: null };
      return {
        val: best.pos,
        guide: {
          type: axis,
          pos: best.pos,
          start: Math.min(best.start, spanStart),
          end: Math.max(best.end, spanEnd),
          isCenter: best.isCenter
        }
      };
    }

