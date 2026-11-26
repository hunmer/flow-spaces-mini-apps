/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       10. SVG 矢量渲染引擎（组件、图形、手绘、钢笔与左上角标注）
       ====================================================================== */
    // 主文本字号自适应：组件高度对用户/默认字号做软约束——
    // 组件偏小时自动缩小防溢出，偏大时自动放大到可读比例（与 countbadge 的夹取模式一致）
    // 离屏 canvas 实测文本宽度，与 SVG text 同字体族
    let _measureCtx = null;
    function measureTextWidth(text, fs, weight) {
      const s = String(text ?? '');
      if (!s) return 0;
      if (!_measureCtx) {
        try { _measureCtx = document.createElement('canvas').getContext('2d'); } catch (e) { _measureCtx = null; }
      }
      if (!_measureCtx) return s.length * fs * (/[\u4e00-\u9fff]/.test(s) ? 1 : 0.6); // 兜底估算
      _measureCtx.font = `${weight || 500} ${fs}px "PingFang SC","Microsoft YaHei","Segoe UI",sans-serif`;
      return _measureCtx.measureText(s).width;
    }
    function fitMainFont(el, base) {
      const want = el.fontSize || base;
      const lo = Math.min(9, Math.round(el.h * 0.32));
      const hi = Math.max(Math.round(Math.min(el.h * 0.45, base * 2)), 11);
      let fs = clamp(Math.round(want), lo, hi);
      // 宽度约束：主文本实测超出容器（留 10px 边距）时按比例缩小，下限 7
      const text = String(el.text ?? '');
      if (text) {
        const maxW = Math.max(12, el.w - 10);
        const tw = measureTextWidth(text, fs, el.fontWeight);
        if (tw > maxW) fs = Math.max(7, Math.floor(fs * maxW / tw));
      }
      return fs;
    }
    // 按最大像素宽度逐字折行（对中文/英文混排均适用）
    function wrapTextLine(line, maxW, fs, weight) {
      const out = [];
      let cur = '';
      for (const ch of String(line)) {
        if (cur && measureTextWidth(cur + ch, fs, weight) > maxW) { out.push(cur); cur = ch; }
        else cur += ch;
      }
      out.push(cur);
      return out;
    }
    // 单行文本防溢出：超宽逐字裁断并追加省略号（配合 fitMainFont 的宽度缩字号，双重防线）
    function fitSingleLine(text, fs, weight, maxW) {
      let s = String(text ?? '');
      if (!s || measureTextWidth(s, fs, weight) <= maxW) return s;
      while (s.length > 1 && measureTextWidth(s + '…', fs, weight) > maxW) s = s.slice(0, -1);
      return s + '…';
    }
    // 组件主文本多行布局：宽度折行 + 按容器高度裁行（末行省略号）；maxLinesCap 可强制行数上限
    function layoutMainLines(el, base, maxW, maxLinesCap) {
      const fs = fitMainFont(el, base);
      const raw = String(el.text ?? '').split('\n');
      let lines = raw.flatMap(l => wrapTextLine(l, maxW, fs, el.fontWeight));
      const cap = Math.max(1, Math.floor(el.h / (fs * 1.4)));
      const maxLines = maxLinesCap ? Math.max(1, Math.min(cap, maxLinesCap)) : cap;
      if (lines.length > maxLines) {
        lines = lines.slice(0, maxLines);
        let last = lines[maxLines - 1];
        while (last && measureTextWidth(last + '…', fs, el.fontWeight) > maxW) last = last.slice(0, -1);
        lines[maxLines - 1] = (last || '') + '…';
      }
      return { lines, fs };
    }

    function renderElementToSvg(el) {
      if (!el.visible) return null;
      const g = createSvgEl('g', {
        'data-id': el.id,
        opacity: state.eraserMarkedIds.has(el.id) ? 0.25 : (el.opacity ?? 1)
      });

      const { x, y, w, h } = el;
      const fontFamily = '"Inter", "PingFang SC", "Microsoft YaHei", sans-serif';

      switch (el.type) {
        case 'button': {
          const variant = el.variant || 'primary';
          const fill = variant === 'outline' || variant === 'ghost' ? 'transparent' : (el.fill || '#2563EB');
          const stroke = variant === 'outline' ? (el.stroke && el.stroke !== 'transparent' ? el.stroke : '#2563EB') : (variant === 'ghost' ? 'none' : (el.strokeWidth > 0 ? el.stroke : 'none'));
          const sw = variant === 'outline' ? Math.max(1.5, el.strokeWidth || 1.5) : (el.strokeWidth || 0);
          const r = Math.min(el.radius ?? 8, h / 2);
          g.appendChild(createSvgEl('rect', { x, y, width: w, height: h, rx: r, fill, stroke, 'stroke-width': sw }));
          const bt = layoutMainLines(el, 14, w - 10);
          const txt = createSvgEl('text', {
            x: x + w / 2, y: y + h / 2 - (bt.lines.length * bt.fs * 1.4) / 2 + bt.fs * 1.05,
            'text-anchor': 'middle',
            fill: el.textColor || (variant === 'outline' || variant === 'ghost' ? '#2563EB' : '#FFFFFF'),
            'font-size': bt.fs, 'font-weight': '500', 'font-family': fontFamily
          });
          bt.lines.forEach((line, idx) => {
            const tsp = createSvgEl('tspan', { x: x + w / 2, dy: idx === 0 ? 0 : bt.fs * 1.4 });
            tsp.textContent = line || ' ';
            txt.appendChild(tsp);
          });
          g.appendChild(txt);
          break;
        }

        case 'card': {
          const r = Math.min(el.radius ?? 12, Math.min(w, h) / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#FFFFFF',
            stroke: el.stroke || '#CBD5E1',
            'stroke-width': el.strokeWidth ?? 1.5
          }));
          // 顶部卡片标题
          const pad = Math.min(18, w * 0.08);
          const titleY = y + Math.min(28, h * 0.22);
          const ct = layoutMainLines(el, 15, w - pad * 2, 2);
          const title = createSvgEl('text', {
            x: x + pad, y: titleY,
            fill: el.textColor || '#1E293B',
            'font-size': ct.fs, 'font-weight': '600', 'font-family': fontFamily
          });
          ct.lines.forEach((line, idx) => {
            const tsp = createSvgEl('tspan', { x: x + pad, dy: idx === 0 ? 0 : ct.fs * 1.4 });
            tsp.textContent = line || ' ';
            title.appendChild(tsp);
          });
          g.appendChild(title);

          // 分隔线
          if (h > 64) {
            g.appendChild(createSvgEl('line', {
              x1: x + pad, y1: titleY + 12, x2: x + w - pad, y2: titleY + 12,
              stroke: '#F1F5F9', 'stroke-width': 1.5
            }));
          }
          // 描述文字（按宽度自动折行）
          if (h > 80 && el.subtext) {
            const subFontSize = Math.max(11, (fitMainFont(el, 15)) - 2.5);
            const maxChars = Math.max(6, Math.floor((w - pad * 2) / (subFontSize * 0.85)));
            const lines = wrapTextLines(el.subtext, maxChars, Math.floor((h - 56) / (subFontSize * 1.6)));
            const subEl = createSvgEl('text', {
              x: x + pad, y: titleY + 32,
              fill: '#64748B', 'font-size': subFontSize, 'font-family': fontFamily
            });
            lines.forEach((line, idx) => {
              const tspan = createSvgEl('tspan', { x: x + pad, dy: idx === 0 ? 0 : subFontSize * 1.55 });
              tspan.textContent = line;
              subEl.appendChild(tspan);
            });
            g.appendChild(subEl);
          }
          // 若卡片较高，底部补一个线框操作占位条
          if (h >= 150) {
            g.appendChild(createSvgEl('rect', {
              x: x + pad, y: y + h - 34, width: Math.min(72, w * 0.3), height: 20, rx: 5,
              fill: '#EFF6FF', stroke: '#BFDBFE', 'stroke-width': 1
            }));
          }
          break;
        }

        case 'checkbox': {
          const boxSize = clamp(Math.min(20, h - 6), 14, 24);
          const bx = x + 2;
          const by = y + (h - boxSize) / 2;
          const checked = el.checked !== false;
          g.appendChild(createSvgEl('rect', {
            x: bx, y: by, width: boxSize, height: boxSize, rx: Math.min(el.radius ?? 5, boxSize / 2),
            fill: checked ? (el.fill || '#2563EB') : '#FFFFFF',
            stroke: checked ? (el.fill || '#2563EB') : (el.stroke || '#94A3B8'),
            'stroke-width': 1.6
          }));
          if (checked) {
            g.appendChild(createSvgEl('path', {
              d: `M ${bx + boxSize * 0.24} ${by + boxSize * 0.52} L ${bx + boxSize * 0.44} ${by + boxSize * 0.72} L ${bx + boxSize * 0.78} ${by + boxSize * 0.3}`,
              fill: 'none', stroke: '#FFFFFF', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
            }));
          }
          const cbt = layoutMainLines(el, 14, w - 30);
          const txt = createSvgEl('text', {
            x: bx + boxSize + 10, y: y + h / 2 - (cbt.lines.length * cbt.fs * 1.4) / 2 + cbt.fs * 1.05,
            fill: el.textColor || '#334155', 'font-size': cbt.fs, 'font-family': fontFamily
          });
          cbt.lines.forEach((line, idx) => {
            const tsp = createSvgEl('tspan', { x: bx + boxSize + 10, dy: idx === 0 ? 0 : cbt.fs * 1.4 });
            tsp.textContent = line || ' ';
            txt.appendChild(tsp);
          });
          g.appendChild(txt);
          break;
        }

        case 'avatar': {
          const size = Math.min(w, h);
          const cx = x + w / 2;
          const cy = y + h / 2;
          const isSquare = el.variant === 'rounded';
          if (isSquare) {
            g.appendChild(createSvgEl('rect', {
              x: cx - size / 2, y: cy - size / 2, width: size, height: size,
              rx: Math.min(el.radius || 12, size / 3),
              fill: el.fill || '#DBEAFE', stroke: el.stroke || '#93C5FD', 'stroke-width': el.strokeWidth ?? 1.5
            }));
          } else {
            g.appendChild(createSvgEl('circle', {
              cx, cy, r: size / 2,
              fill: el.fill || '#DBEAFE', stroke: el.stroke || '#93C5FD', 'stroke-width': el.strokeWidth ?? 1.5
            }));
          }
          if (el.text && el.text.trim()) {
            // 全部文本缩放填满头像内区（圆形按内接区 ~62%、方形 ~76% 宽度实测），不再截取前两字
            const label = el.text.trim();
            const usable = size * (isSquare ? 0.76 : 0.62);
            // 短文本放大填满内区（中文每字≈字号宽、纯英文按 1.7 倍校正），有副文本时主字号上限收窄
            const isLatin = /^[a-zA-Z0-9\s]+$/.test(label);
            const est = Math.floor(usable / Math.max(1, label.length) * (isLatin ? 1.7 : 1));
            const sub = String(el.subtext || '').trim();
            let afs = Math.min(Math.max(12, Math.round(size * 0.36), est), Math.max(12, Math.round(size * (sub ? 0.34 : 0.5))));
            while (afs > 8 && measureTextWidth(label, afs, '600') > usable) afs -= 1;
            if (sub) {
              // 两行布局：主文本偏上 + 副文本（灰色小字）偏下，整体在头像内垂直居中
              let sfs = clamp(Math.round(afs * 0.45), 9, Math.round(size * 0.16));
              while (sfs > 8 && measureTextWidth(sub, sfs, null) > usable) sfs -= 1;
              const lineH1 = afs * 1.25, lineH2 = sfs * 1.3;
              const top = cy - (lineH1 + lineH2) / 2;
              const txt = createSvgEl('text', {
                x: cx, y: top + afs * 1.0, 'text-anchor': 'middle',
                fill: el.textColor || '#1D4ED8', 'font-size': afs, 'font-weight': '600', 'font-family': fontFamily
              });
              txt.textContent = fitSingleLine(label, afs, '600', usable);
              g.appendChild(txt);
              const subEl = createSvgEl('text', {
                x: cx, y: top + lineH1 + sfs * 1.05, 'text-anchor': 'middle',
                fill: '#64748B', 'font-size': sfs, 'font-family': fontFamily
              });
              subEl.textContent = fitSingleLine(sub, sfs, null, usable);
              g.appendChild(subEl);
            } else {
              const txt = createSvgEl('text', {
                x: cx, y: cy, 'text-anchor': 'middle', 'dominant-baseline': 'central',
                fill: el.textColor || '#1D4ED8', 'font-size': afs, 'font-weight': '600', 'font-family': fontFamily
              });
              txt.textContent = fitSingleLine(label, afs, '600', usable);
              g.appendChild(txt);
            }
          } else {
            // 经典线框人物头像图标
            const iconColor = el.textColor || '#3B82F6';
            g.appendChild(createSvgEl('circle', { cx, cy: cy - size * 0.13, r: size * 0.17, fill: iconColor }));
            g.appendChild(createSvgEl('path', {
              d: `M ${cx - size * 0.28} ${cy + size * 0.29} C ${cx - size * 0.22} ${cy + size * 0.10}, ${cx + size * 0.22} ${cy + size * 0.10}, ${cx + size * 0.28} ${cy + size * 0.29} Z`,
              fill: iconColor
            }));
          }
          break;
        }

        case 'input': {
          const r = Math.min(el.radius ?? 8, h / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#FFFFFF', stroke: el.stroke || '#CBD5E1', 'stroke-width': el.strokeWidth ?? 1.5
          }));
          const txt = createSvgEl('text', {
            x: x + 12, y: y + h / 2, 'dominant-baseline': 'central',
            fill: el.textColor || '#94A3B8', 'font-size': el.fontSize || 13, 'font-family': fontFamily
          });
          txt.textContent = fitSingleLine(el.text || '请输入内容...', 13, null, w - 16);
          g.appendChild(txt);
          break;
        }

        case 'switch': {
          const trackH = clamp(Math.min(24, h - 4), 16, 30);
          const trackW = trackH * 1.85;
          const ty = y + (h - trackH) / 2;
          const checked = el.checked !== false;
          g.appendChild(createSvgEl('rect', {
            x, y: ty, width: trackW, height: trackH, rx: trackH / 2,
            fill: checked ? (el.fill || '#10B981') : '#CBD5E1'
          }));
          const knobR = trackH * 0.38;
          const knobCx = checked ? (x + trackW - trackH / 2) : (x + trackH / 2);
          g.appendChild(createSvgEl('circle', {
            cx: knobCx, cy: ty + trackH / 2, r: knobR, fill: '#FFFFFF'
          }));
          if (w > trackW + 24 && el.text) {
            const swt = layoutMainLines(el, 13, w - trackW - 24);
            const txt = createSvgEl('text', {
              x: x + trackW + 10, y: y + h / 2 - (swt.lines.length * swt.fs * 1.4) / 2 + swt.fs * 1.05,
              fill: el.textColor || '#334155', 'font-size': swt.fs, 'font-family': fontFamily
            });
            swt.lines.forEach((line, idx) => {
              const tsp = createSvgEl('tspan', { x: x + trackW + 10, dy: idx === 0 ? 0 : swt.fs * 1.4 });
              tsp.textContent = line || ' ';
              txt.appendChild(tsp);
            });
            g.appendChild(txt);
          }
          break;
        }

        case 'image': {
          const r = Math.min(el.radius ?? 10, Math.min(w, h) / 2);
          // 有真实图片地址（如导入的 AI UI 图）：直接贴图（圆角裁剪，cover 填充）
          if (el.src) {
            const clipId = `img-clip-${el.id}`;
            const clip = createSvgEl('clipPath', { id: clipId });
            clip.appendChild(createSvgEl('rect', { x, y, width: w, height: h, rx: r }));
            g.appendChild(clip);
            g.appendChild(createSvgEl('image', {
              x, y, width: w, height: h,
              href: el.src,
              preserveAspectRatio: 'xMidYMid slice',
              'clip-path': `url(#${clipId})`,
            }));
            break;
          }
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#F1F5F9', stroke: el.stroke || '#CBD5E1', 'stroke-width': el.strokeWidth ?? 1.5
          }));
          // 对角淡线 + 山峰太阳矢量图标
          g.appendChild(createSvgEl('line', { x1: x + 6, y1: y + 6, x2: x + w - 6, y2: y + h - 6, stroke: '#E2E8F0', 'stroke-width': 1 }));
          g.appendChild(createSvgEl('line', { x1: x + w - 6, y1: y + 6, x2: x + 6, y2: y + h - 6, stroke: '#E2E8F0', 'stroke-width': 1 }));
          const iconS = clamp(Math.min(w, h) * 0.32, 20, 56);
          const ix = x + (w - iconS) / 2;
          const iy = y + (h - iconS) / 2 - (h > 70 && el.text ? 8 : 0);
          g.appendChild(createSvgEl('rect', { x: ix, y: iy, width: iconS, height: iconS * 0.78, rx: 4, fill: '#E2E8F0', stroke: '#94A3B8', 'stroke-width': 1.4 }));
          g.appendChild(createSvgEl('circle', { cx: ix + iconS * 0.28, cy: iy + iconS * 0.26, r: iconS * 0.09, fill: '#94A3B8' }));
          g.appendChild(createSvgEl('path', {
            d: `M ${ix + 3} ${iy + iconS * 0.72} L ${ix + iconS * 0.36} ${iy + iconS * 0.42} L ${ix + iconS * 0.6} ${iy + iconS * 0.6} L ${ix + iconS * 0.76} ${iy + iconS * 0.46} L ${ix + iconS - 3} ${iy + iconS * 0.72} Z`,
            fill: '#94A3B8'
          }));
          if (h > 70 && el.text) {
            const imt = layoutMainLines(el, 12, w - 16, 2);
            const txt = createSvgEl('text', {
              x: x + w / 2, y: iy + iconS * 0.78 + 16, 'text-anchor': 'middle',
              fill: el.textColor || '#64748B', 'font-size': imt.fs, 'font-family': fontFamily
            });
            imt.lines.forEach((line, idx) => {
              const tsp = createSvgEl('tspan', { x: x + w / 2, dy: idx === 0 ? 0 : imt.fs * 1.4 });
              tsp.textContent = line || ' ';
              txt.appendChild(tsp);
            });
            g.appendChild(txt);
          }
          break;
        }

        case 'navbar': {
          const r = Math.min(el.radius ?? 0, h / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#FFFFFF', stroke: el.stroke || '#E2E8F0', 'stroke-width': el.strokeWidth ?? 1.5
          }));
          const cy = y + h / 2;
          // Logo 点 + 标题
          g.appendChild(createSvgEl('rect', { x: x + 16, y: cy - 10, width: 20, height: 20, rx: 5, fill: '#2563EB' }));
          const brt = layoutMainLines(el, 15, Math.max(60, w - 144), 1);
          const brand = createSvgEl('text', {
            x: x + 44, y: cy - (brt.lines.length * brt.fs * 1.4) / 2 + brt.fs * 1.05,
            fill: el.textColor || '#0F172A', 'font-size': brt.fs, 'font-weight': '600', 'font-family': fontFamily
          });
          brt.lines.forEach((line, idx) => {
            const tsp = createSvgEl('tspan', { x: x + 44, dy: idx === 0 ? 0 : brt.fs * 1.4 });
            tsp.textContent = line || ' ';
            brand.appendChild(tsp);
          });
          g.appendChild(brand);

          // 导航菜单项
          if (w >= 340) {
            const items = (el.subtext || '首页, 功能, 定价, 文档').split(/[,，|]/).map(s => s.trim()).filter(Boolean);
            let mx = x + 145;
            items.forEach((item, idx) => {
              if (mx > x + w - 100) return;
              const mTxt = createSvgEl('text', {
                x: mx, y: cy, 'dominant-baseline': 'central',
                fill: idx === 0 ? '#2563EB' : '#64748B', 'font-size': 13, 'font-weight': idx === 0 ? '600' : '400', 'font-family': fontFamily
              });
              mTxt.textContent = fitSingleLine(item, 13, null, Math.max(40, x + w - 100 - mx));
              g.appendChild(mTxt);
              mx += item.length * 14 + 28;
            });
          }
          // 右侧操作按钮/头像占位
          if (w >= 240) {
            g.appendChild(createSvgEl('circle', { cx: x + w - 26, cy, r: 12, fill: '#DBEAFE', stroke: '#93C5FD', 'stroke-width': 1.2 }));
          }
          break;
        }

        case 'badge': {
          const r = Math.min(el.radius ?? 999, h / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#EFF6FF', stroke: el.stroke || '#BFDBFE', 'stroke-width': el.strokeWidth ?? 1
          }));
          const bdt = layoutMainLines(el, 12, w - 12);
          const txt = createSvgEl('text', {
            x: x + w / 2, y: y + h / 2 - (bdt.lines.length * bdt.fs * 1.4) / 2 + bdt.fs * 1.05,
            'text-anchor': 'middle',
            fill: el.textColor || '#1D4ED8', 'font-size': bdt.fs, 'font-weight': '500', 'font-family': fontFamily
          });
          bdt.lines.forEach((line, idx) => {
            const tsp = createSvgEl('tspan', { x: x + w / 2, dy: idx === 0 ? 0 : bdt.fs * 1.4 });
            tsp.textContent = line || ' ';
            txt.appendChild(tsp);
          });
          g.appendChild(txt);
          break;
        }

        case 'listitem': {
          const r = Math.min(el.radius ?? 10, h / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#FFFFFF', stroke: el.stroke || '#E2E8F0', 'stroke-width': el.strokeWidth ?? 1.5
          }));
          const cy = y + h / 2;
          const avR = clamp(h * 0.28, 10, 18);
          g.appendChild(createSvgEl('circle', { cx: x + 16 + avR, cy, r: avR, fill: '#DBEAFE' }));
          const tx = x + 28 + avR * 2;
          const title = createSvgEl('text', {
            x: tx, y: el.subtext ? cy - 7 : cy, 'dominant-baseline': 'central',
            fill: el.textColor || '#1E293B', 'font-size': fitMainFont(el, 14), 'font-weight': '500', 'font-family': fontFamily
          });
          title.textContent = fitSingleLine(el.text || '列表主标题', fitMainFont(el, 14), el.fontWeight, Math.max(40, w - 44 - avR * 2));
          g.appendChild(title);
          if (el.subtext && h >= 44) {
            const sub = createSvgEl('text', {
              x: tx, y: cy + 11, 'dominant-baseline': 'central',
              fill: '#94A3B8', 'font-size': Math.max(11, (fitMainFont(el, 14)) - 2.5), 'font-family': fontFamily
            });
            sub.textContent = fitSingleLine(el.subtext, Math.max(11, (fitMainFont(el, 14)) - 2.5), null, Math.max(40, w - 44 - avR * 2));
            g.appendChild(sub);
          }
          // 右侧箭头 >
          g.appendChild(createSvgEl('path', {
            d: `M ${x + w - 20} ${cy - 5} L ${x + w - 15} ${cy} L ${x + w - 20} ${cy + 5}`,
            fill: 'none', stroke: '#94A3B8', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
          }));
          break;
        }

        case 'searchbar': {
          const r = Math.min(el.radius ?? 999, h / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#F8FAFC', stroke: el.stroke || '#CBD5E1', 'stroke-width': el.strokeWidth ?? 1.5
          }));
          const cy = y + h / 2;
          g.appendChild(createSvgEl('circle', { cx: x + 18, cy: cy - 1, r: 5.5, fill: 'none', stroke: '#64748B', 'stroke-width': 1.6 }));
          g.appendChild(createSvgEl('line', { x1: x + 22, y1: cy + 3, x2: x + 26, y2: cy + 7, stroke: '#64748B', 'stroke-width': 1.6, 'stroke-linecap': 'round' }));
          const txt = createSvgEl('text', {
            x: x + 34, y: cy, 'dominant-baseline': 'central',
            fill: el.textColor || '#94A3B8', 'font-size': el.fontSize || 13, 'font-family': fontFamily
          });
          txt.textContent = fitSingleLine(el.text || '搜索...', 13, null, w - 60);
          g.appendChild(txt);
          break;
        }

        case 'tabs': {
          g.appendChild(createSvgEl('rect', { x, y, width: w, height: h, fill: el.fill || '#FFFFFF' }));
          g.appendChild(createSvgEl('line', { x1: x, y1: y + h, x2: x + w, y2: y + h, stroke: el.stroke || '#E2E8F0', 'stroke-width': 1.5 }));
          const tabs = (el.text || '概览, 详情, 评论').split(/[,，|]/).map(s => s.trim()).filter(Boolean);
          const tabW = w / Math.max(1, tabs.length);
          tabs.forEach((label, idx) => {
            const tx = x + idx * tabW + tabW / 2;
            const active = idx === 0;
            const tEl = createSvgEl('text', {
              x: tx, y: y + h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central',
              fill: active ? (el.textColor || '#2563EB') : '#64748B',
              'font-size': fitMainFont(el, 13), 'font-weight': active ? '600' : '400', 'font-family': fontFamily
            });
            tEl.textContent = fitSingleLine(label, fitMainFont(el, 13), el.fontWeight, tabW - 8);
            g.appendChild(tEl);
            if (active) {
              g.appendChild(createSvgEl('line', {
                x1: x + idx * tabW + tabW * 0.18, y1: y + h - 1,
                x2: x + (idx + 1) * tabW - tabW * 0.18, y2: y + h - 1,
                stroke: el.textColor || '#2563EB', 'stroke-width': 2.5, 'stroke-linecap': 'round'
              }));
            }
          });
          break;
        }

        /* ---------------- 游戏向组件：血条/进度/滑块/单选/下拉/弹窗/道具格/标签栏/气泡 ---------------- */
        case 'hpbar': {
          const r = Math.min(el.radius ?? 6, h / 2);
          const pct = clamp(el.percent ?? 0.75, 0, 1);
          const pad = Math.max(2, el.strokeWidth ?? 2);
          // 深色血槽外框
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: '#0F172A', stroke: el.stroke || '#1E293B', 'stroke-width': el.strokeWidth ?? 2
          }));
          // 血量填充
          const innerW = (w - pad * 2) * pct;
          if (innerW > 2) {
            const ir = Math.max(0, r - pad);
            g.appendChild(createSvgEl('rect', {
              x: x + pad, y: y + pad, width: innerW, height: h - pad * 2,
              rx: Math.min(ir, innerW / 2), fill: el.fill || '#EF4444'
            }));
          }
          // 每 10% 分隔竖线（仅覆盖已填充区）
          for (let i = 1; i < 10; i++) {
            const sx = x + pad + (w - pad * 2) * (i / 10);
            if (sx < x + pad + innerW - 2) {
              g.appendChild(createSvgEl('line', {
                x1: sx, y1: y + pad, x2: sx, y2: y + h - pad,
                stroke: 'rgba(15,23,42,0.6)', 'stroke-width': 1.2
              }));
            }
          }
          // 数值文本（带描边，深浅背景均可读）
          if (el.text) {
            const txt = createSvgEl('text', {
              x: x + w / 2, y: y + h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central',
              fill: el.textColor || '#FFFFFF', 'font-size': fitMainFont(el, 12), 'font-weight': '700', 'font-family': fontFamily,
              'paint-order': 'stroke', stroke: 'rgba(0,0,0,0.45)', 'stroke-width': 2.5
            });
            txt.textContent = fitSingleLine(el.text, fitMainFont(el, 12), el.fontWeight, w - 16);
            g.appendChild(txt);
          }
          break;
        }

        case 'progressbar': {
          const r = Math.min(el.radius ?? 999, h / 2);
          const pct = clamp(el.percent ?? 0.65, 0, 1);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.stroke && el.stroke !== 'transparent' ? el.stroke : '#E2E8F0',
            stroke: '#E2E8F0', 'stroke-width': el.strokeWidth ?? 1.5
          }));
          const innerW = (w - 4) * pct;
          if (innerW > 2) {
            g.appendChild(createSvgEl('rect', {
              x: x + 2, y: y + 2, width: innerW, height: h - 4,
              rx: Math.min(r, innerW / 2), fill: el.fill || '#2563EB'
            }));
          }
          if (el.text) {
            const txt = createSvgEl('text', {
              x: x + w / 2, y: y + h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central',
              fill: el.textColor || '#334155', 'font-size': fitMainFont(el, 12), 'font-weight': '600', 'font-family': fontFamily,
              'paint-order': 'stroke', stroke: 'rgba(255,255,255,0.65)', 'stroke-width': 2.5
            });
            txt.textContent = fitSingleLine(el.text, fitMainFont(el, 12), el.fontWeight, w - 16);
            g.appendChild(txt);
          }
          break;
        }

        case 'slider': {
          const pct = clamp(el.percent ?? 0.5, 0, 1);
          const cy = y + h / 2;
          const trackH = clamp(h * 0.2, 4, 8);
          // 轨道 + 已填充段
          g.appendChild(createSvgEl('rect', { x, y: cy - trackH / 2, width: w, height: trackH, rx: trackH / 2, fill: el.stroke || '#CBD5E1' }));
          const fillW = Math.max(w * pct, trackH);
          g.appendChild(createSvgEl('rect', { x, y: cy - trackH / 2, width: fillW, height: trackH, rx: trackH / 2, fill: el.fill || '#2563EB' }));
          // 手柄圆
          const kR = clamp(h * 0.32, 7, 13);
          const kx = clamp(x + w * pct, x + kR, x + w - kR);
          g.appendChild(createSvgEl('circle', { cx: kx, cy, r: kR, fill: '#FFFFFF', stroke: el.fill || '#2563EB', 'stroke-width': 2.5 }));
          // 数值气泡（手柄上方）
          if (el.text) {
            const tx = clamp(kx, x + 20, x + w - 20);
            const txt = createSvgEl('text', {
              x: tx, y: y + 4, 'text-anchor': 'middle',
              fill: el.textColor || '#334155', 'font-size': fitMainFont(el, 12), 'font-weight': '600', 'font-family': fontFamily
            });
            txt.textContent = fitSingleLine(el.text, fitMainFont(el, 12), el.fontWeight, w - 16);
            g.appendChild(txt);
          }
          break;
        }

        case 'radio': {
          const items = (el.text || '选项A, 选项B').split(/[,，|]/).map(s => s.trim()).filter(Boolean);
          const sel = clamp(el.checkedIndex ?? 0, 0, Math.max(0, items.length - 1));
          const cy = y + h / 2;
          const dotR = clamp(Math.min(9, h * 0.3), 5, 9);
          const fs = fitMainFont(el, 13);
          let mx = x + dotR;
          items.forEach((item, idx) => {
            const active = idx === sel;
            g.appendChild(createSvgEl('circle', {
              cx: mx, cy, r: dotR, fill: '#FFFFFF',
              stroke: active ? (el.fill || '#2563EB') : (el.stroke || '#94A3B8'), 'stroke-width': active ? 2.2 : 1.5
            }));
            if (active) {
              g.appendChild(createSvgEl('circle', { cx: mx, cy, r: dotR * 0.48, fill: el.fill || '#2563EB' }));
            }
            const t = createSvgEl('text', {
              x: mx + dotR + 7, y: cy, 'dominant-baseline': 'central',
              fill: active ? (el.textColor || '#1E293B') : '#64748B',
              'font-size': fs, 'font-weight': active ? '600' : '400', 'font-family': fontFamily
            });
            t.textContent = fitSingleLine(item, fs, el.fontWeight, Math.max(24, x + w - mx - 8));
            g.appendChild(t);
            mx += dotR * 2 + 14 + item.length * fs * 0.95 + 20;
          });
          break;
        }

        case 'select': {
          const r = Math.min(el.radius ?? 8, h / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#1E293B', stroke: el.stroke || '#334155', 'stroke-width': el.strokeWidth ?? 1.5
          }));
          const cy = y + h / 2;
          const slt = layoutMainLines(el, 13, w - 34);
          const t = createSvgEl('text', {
            x: x + 14, y: cy - (slt.lines.length * slt.fs * 1.4) / 2 + slt.fs * 1.05,
            fill: el.textColor || '#F8FAFC', 'font-size': slt.fs, 'font-family': fontFamily
          });
          slt.lines.forEach((line, idx) => {
            const tsp = createSvgEl('tspan', { x: x + 14, dy: idx === 0 ? 0 : slt.fs * 1.4 });
            tsp.textContent = line || ' ';
            t.appendChild(tsp);
          });
          g.appendChild(t);
          // 右侧下拉箭头
          const ax = x + w - 16;
          g.appendChild(createSvgEl('path', {
            d: `M ${ax - 5} ${cy - 3} L ${ax} ${cy + 2} L ${ax + 5} ${cy - 3}`,
            fill: 'none', stroke: '#94A3B8', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
          }));
          break;
        }

        case 'dialog': {
          const r = Math.min(el.radius ?? 14, Math.min(w, h) / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#1E293B', stroke: el.stroke || '#475569', 'stroke-width': el.strokeWidth ?? 2
          }));
          // 标题
          const dlt = layoutMainLines(el, 16, w - 40, 2);
          const title = createSvgEl('text', {
            x: x + 20, y: y + Math.min(30, h * 0.16),
            fill: el.textColor || '#F8FAFC', 'font-size': dlt.fs, 'font-weight': '600', 'font-family': fontFamily
          });
          dlt.lines.forEach((line, idx) => {
            const tsp = createSvgEl('tspan', { x: x + 20, dy: idx === 0 ? 0 : dlt.fs * 1.4 });
            tsp.textContent = line || ' ';
            title.appendChild(tsp);
          });
          g.appendChild(title);
          // 正文折行
          if (el.subtext && h > 84) {
            const subFs = Math.max(11, (fitMainFont(el, 16)) - 3);
            const maxChars = Math.max(6, Math.floor((w - 44) / (subFs * 0.92)));
            const lines = wrapTextLines(el.subtext, maxChars, Math.max(1, Math.floor((h - 116) / (subFs * 1.65))));
            const sub = createSvgEl('text', {
              x: x + 20, y: y + Math.min(56, h * 0.3),
              fill: '#94A3B8', 'font-size': subFs, 'font-family': fontFamily
            });
            lines.forEach((line, idx) => {
              const tspan = createSvgEl('tspan', { x: x + 20, dy: idx === 0 ? 0 : subFs * 1.6 });
              tspan.textContent = line;
              sub.appendChild(tspan);
            });
            g.appendChild(sub);
          }
          // 底部按钮组（取消 / 确定）
          if (h >= 118 && w >= 180) {
            const bw = Math.min(88, w * 0.26), bh = 28, gap = 10;
            const by = y + h - bh - 14;
            const totalW = bw * 2 + gap;
            const bx1 = x + w - 20 - totalW, bx2 = bx1 + bw + gap;
            g.appendChild(createSvgEl('rect', { x: bx1, y: by, width: bw, height: bh, rx: 8, fill: '#334155' }));
            const c1 = createSvgEl('text', {
              x: bx1 + bw / 2, y: by + bh / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central',
              fill: '#CBD5E1', 'font-size': 12, 'font-family': fontFamily
            });
            c1.textContent = '取消';
            g.appendChild(c1);
            g.appendChild(createSvgEl('rect', { x: bx2, y: by, width: bw, height: bh, rx: 8, fill: '#2563EB' }));
            const c2 = createSvgEl('text', {
              x: bx2 + bw / 2, y: by + bh / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central',
              fill: '#FFFFFF', 'font-size': 12, 'font-weight': '600', 'font-family': fontFamily
            });
            c2.textContent = '确定';
            g.appendChild(c2);
          }
          break;
        }

        case 'itemslot': {
          const r = Math.min(el.radius ?? 10, Math.min(w, h) / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#1E293B', stroke: el.stroke || '#475569', 'stroke-width': el.strokeWidth ?? 2
          }));
          // 内衬微高光边
          g.appendChild(createSvgEl('rect', {
            x: x + 4, y: y + 4, width: w - 8, height: h - 8,
            rx: Math.max(0, r - 4), fill: 'none', stroke: 'rgba(148,163,184,0.25)', 'stroke-width': 1
          }));
          // 图标默认不展示：el.icon 为 emoji 时居中渲染，空则保持空格子
          const icon = String(el.icon || '').trim();
          if (icon) {
            const ifs = Math.round(Math.min(w, h) * 0.52);
            const iconEl = createSvgEl('text', {
              x: x + w / 2, y: y + h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central',
              'font-size': ifs, 'font-family': fontFamily
            });
            iconEl.textContent = icon;
            g.appendChild(iconEl);
          }
          break;
        }

        case 'tabbar': {
          const r = Math.min(el.radius ?? 18, h / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#0F172A', stroke: el.stroke || '#1E293B', 'stroke-width': el.strokeWidth ?? 1.5
          }));
          const items = (el.text || '首页, 发现, 我的').split(/[,，|]/).map(s => s.trim()).filter(Boolean);
          const n = Math.max(1, items.length);
          const iw = w / n;
          items.forEach((item, idx) => {
            const active = idx === 0;
            const cx = x + iw * idx + iw / 2;
            const color = active ? (el.textColor || '#F59E0B') : '#64748B';
            g.appendChild(createSvgEl('circle', { cx, cy: y + h * 0.34, r: clamp(h * 0.11, 3, 6), fill: color }));
            const t = createSvgEl('text', {
              x: cx, y: y + h * 0.66, 'text-anchor': 'middle', 'dominant-baseline': 'central',
              fill: color, 'font-size': fitMainFont(el, 11), 'font-weight': active ? '600' : '400', 'font-family': fontFamily
            });
            t.textContent = fitSingleLine(item, fitMainFont(el, 11), el.fontWeight, iw - 6);
            g.appendChild(t);
          });
          break;
        }

        case 'chatbubble': {
          const isRight = el.variant === 'right';
          const r = Math.min(el.radius ?? 14, Math.min(w, h - 10) / 2);
          const bodyH = Math.max(24, h - 10);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: bodyH, rx: r,
            fill: el.fill || '#334155', stroke: el.stroke || '#475569', 'stroke-width': el.strokeWidth ?? 1.5
          }));
          // 底部小尾巴
          const tailX = isRight ? x + w - 36 : x + 22;
          const dir = isRight ? 1 : -1;
          g.appendChild(createSvgEl('path', {
            d: `M ${tailX} ${y + bodyH - 1} L ${tailX + 12 * dir} ${y + h} L ${tailX + 16} ${y + bodyH - 1} Z`,
            fill: el.fill || '#334155', stroke: el.stroke || '#475569', 'stroke-width': 1.2
          }));
          // 气泡文本（自动折行）
          const fs = fitMainFont(el, 13);
          const pad = 14;
          const maxChars = Math.max(4, Math.floor((w - pad * 2) / (fs * 0.95)));
          const lines = wrapTextLines(el.text || '对话内容…', maxChars, Math.max(1, Math.floor((bodyH - 22) / (fs * 1.5))));
          const startY = bodyH > 40 ? y + 20 : y + bodyH / 2;
          const txtEl = createSvgEl('text', {
            x: x + pad, y: startY,
            fill: el.textColor || '#F1F5F9', 'font-size': fs, 'font-family': fontFamily,
            'dominant-baseline': bodyH > 40 ? 'alphabetic' : 'central'
          });
          lines.forEach((line, idx) => {
            const tspan = createSvgEl('tspan', { x: x + pad, dy: idx === 0 ? 0 : fs * 1.55 });
            tspan.textContent = line;
            txtEl.appendChild(tspan);
          });
          g.appendChild(txtEl);
          break;
        }

        case 'countbadge': {
          // 数量角标：实心胶囊 + 居中数量文本，字号/圆角随元素尺寸自适应
          const r = Math.min(el.radius ?? 999, Math.min(w, h) / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: r,
            fill: el.fill || '#DC2626',
            stroke: el.stroke && el.stroke !== 'none' ? el.stroke : 'none',
            'stroke-width': el.strokeWidth ?? 0
          }));
          const fs = clamp(el.fontSize ?? 12, Math.max(6, h * 0.3), Math.max(8, h * 0.62));
          const txt = createSvgEl('text', {
            x: x + w / 2, y: y + h / 2 + 0.5,
            'text-anchor': 'middle', 'dominant-baseline': 'central',
            fill: el.textColor || '#FFFFFF', 'font-size': fs, 'font-weight': '700',
            'font-family': fontFamily
          });
          // 数量角标只渲染纯数字，非数字（含旧数据/缺省）统一为空文本
          txt.textContent = /^\d+$/.test((el.text || '').trim()) ? el.text.trim() : '';
          g.appendChild(txt);
          break;
        }

        case 'container': {
          // 容器：半透明分区底 + 虚线描边 + 左上角区域标题（用于视觉分组，不裁剪子元素）
          const cr = Math.min(el.radius ?? 12, Math.min(w, h) / 2);
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: cr,
            fill: el.fill || 'rgba(148,163,184,0.08)',
            stroke: el.stroke || '#94A3B8', 'stroke-width': el.strokeWidth ?? 1.5,
            'stroke-dasharray': '6 4'
          }));
          if (el.text && String(el.text).trim()) {
            const cfs = clamp(el.fontSize || 12, 9, 20);
            const ct = createSvgEl('text', {
              x: x + 10, y: y + 12 + cfs * 0.8,
              fill: el.textColor || '#94A3B8', 'font-size': cfs, 'font-weight': '600', 'font-family': fontFamily
            });
            ct.textContent = fitSingleLine(String(el.text).trim(), cfs, '600', w - 20);
            g.appendChild(ct);
          }
          break;
        }

        /* ---------------- 预设几何图形、文本、画笔、钢笔 ---------------- */
        case 'rect': {
          g.appendChild(createSvgEl('rect', {
            x, y, width: w, height: h, rx: Math.min(el.radius || 0, Math.min(w, h) / 2),
            fill: el.fill || 'transparent', stroke: el.stroke || '#2563EB', 'stroke-width': el.strokeWidth ?? 2
          }));
          break;
        }

        case 'ellipse': {
          g.appendChild(createSvgEl('ellipse', {
            cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2,
            fill: el.fill || 'transparent', stroke: el.stroke || '#2563EB', 'stroke-width': el.strokeWidth ?? 2
          }));
          break;
        }

        case 'triangle': {
          const pts = `${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}`;
          g.appendChild(createSvgEl('polygon', {
            points: pts,
            fill: el.fill || 'transparent', stroke: el.stroke || '#2563EB', 'stroke-width': el.strokeWidth ?? 2, 'stroke-linejoin': 'round'
          }));
          break;
        }

        case 'star': {
          g.appendChild(createSvgEl('polygon', {
            points: buildStarPoints(x, y, w, h),
            fill: el.fill || 'transparent', stroke: el.stroke || '#2563EB', 'stroke-width': el.strokeWidth ?? 2, 'stroke-linejoin': 'round'
          }));
          break;
        }

        case 'polygon': {
          // 自由多边形：points 为相对包围盒左上角的偏移点 [[dx,dy],...]
          const rawPts = Array.isArray(el.points) ? el.points.filter(p => Array.isArray(p) && p.length >= 2 && isFinite(Number(p[0])) && isFinite(Number(p[1]))) : [];
          if (rawPts.length >= 3) {
            const ptsStr = rawPts.map(([px, py]) => `${x + Number(px)},${y + Number(py)}`).join(' ');
            g.appendChild(createSvgEl('polygon', {
              points: ptsStr,
              fill: el.fill || 'transparent', stroke: el.stroke || '#2563EB', 'stroke-width': el.strokeWidth ?? 2, 'stroke-linejoin': 'round'
            }));
          } else {
            // 无有效点集时退化为三角形，保证元素始终可见
            g.appendChild(createSvgEl('polygon', {
              points: `${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}`,
              fill: el.fill || 'transparent', stroke: el.stroke || '#2563EB', 'stroke-width': el.strokeWidth ?? 2, 'stroke-linejoin': 'round'
            }));
          }
          break;
        }

        case 'line':
        case 'arrow': {
          const x1 = x + (el.x1Rel ?? 0) * w;
          const y1 = y + (el.y1Rel ?? 0) * h;
          const x2 = x + (el.x2Rel ?? 1) * w;
          const y2 = y + (el.y2Rel ?? 1) * h;
          const strokeColor = el.stroke && el.stroke !== 'transparent' ? el.stroke : '#2563EB';
          const sw = Math.max(1, el.strokeWidth || 2);
          g.appendChild(createSvgEl('line', {
            x1, y1, x2, y2, stroke: strokeColor, 'stroke-width': sw, 'stroke-linecap': 'round'
          }));
          if (el.type === 'arrow') {
            const angle = Math.atan2(y2 - y1, x2 - x1);
            const headLen = Math.max(10, sw * 4.5);
            const a1 = angle - Math.PI / 6.5;
            const a2 = angle + Math.PI / 6.5;
            const p1x = x2 - headLen * Math.cos(a1);
            const p1y = y2 - headLen * Math.sin(a1);
            const p2x = x2 - headLen * Math.cos(a2);
            const p2y = y2 - headLen * Math.sin(a2);
            g.appendChild(createSvgEl('polygon', {
              points: `${x2},${y2} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`,
              fill: strokeColor
            }));
          }
          break;
        }

        case 'text': {
          const fs0 = el.fontSize || 16;
          const align = el.textAlign || 'left';
          const anchor = align === 'center' ? 'middle' : (align === 'right' ? 'end' : 'start');
          const common = {
            'text-anchor': anchor,
            fill: el.textColor || '#1E293B',
            'font-weight': el.fontWeight || '500', 'font-family': fontFamily
          };
          if (el.direction === 'v') {
            // 竖排：水平居中于元素框，逐字自上而下；超高时缩字号（下限 7），仍超高裁字加省略号
            const allChars = (el.text || '文本').replace(/\n/g, '').split('');
            let fs = fs0;
            while (allChars.length * fs * 1.25 > h && fs > 7) fs -= 1;
            const chH = fs * 1.25;
            let chars = allChars;
            const maxChars = Math.max(1, Math.floor(h / chH));
            if (chars.length > maxChars) chars = chars.slice(0, maxChars - 1).concat(['…']);
            const totalH = chars.length * chH;
            const vy = y + Math.max(fs * 0.9, (h - totalH) / 2 + fs * 0.9);
            const txtEl = createSvgEl('text', { ...common, x: x + w / 2, y: vy, 'text-anchor': 'middle', 'font-size': fs });
            chars.forEach((ch, idx) => {
              const tspan = createSvgEl('tspan', { x: x + w / 2, dy: idx === 0 ? 0 : chH });
              tspan.textContent = ch || ' ';
              txtEl.appendChild(tspan);
            });
            g.appendChild(txtEl);
          } else {
            // 横排：按容器宽度自动折行，多行整体垂直居中；行数放不下时缩字号（下限 7）
            const raw = (el.text || '文本').split('\n');
            const maxW = Math.max(12, w - 8);
            let fs = fs0;
            let lines = raw.flatMap(l => wrapTextLine(l, maxW, fs, el.fontWeight));
            while (lines.length * fs * 1.4 > h && fs > 7) {
              fs -= 1;
              lines = raw.flatMap(l => wrapTextLine(l, maxW, fs, el.fontWeight));
            }
            // 7px 下限仍放不下：裁掉超出行数，末行省略号收尾
            const maxLines = Math.max(1, Math.floor(h / (fs * 1.4)));
            if (lines.length > maxLines) {
              lines = lines.slice(0, maxLines);
              let last = lines[maxLines - 1];
              while (last && measureTextWidth(last + '…', fs, el.fontWeight) > maxW) last = last.slice(0, -1);
              lines[maxLines - 1] = (last || '') + '…';
            }
            const lineH = fs * 1.4;
            const totalH = lines.length * lineH;
            const tx = align === 'center' ? x + w / 2 : (align === 'right' ? x + w - 4 : x + 4);
            const txtEl = createSvgEl('text', { ...common, x: tx, y: y + (h - totalH) / 2 + fs * 1.05, 'font-size': fs });
            lines.forEach((line, idx) => {
              const tspan = createSvgEl('tspan', { x: tx, dy: idx === 0 ? 0 : lineH });
              tspan.textContent = line || ' ';
              txtEl.appendChild(tspan);
            });
            g.appendChild(txtEl);
          }
          break;
        }

        case 'brush': {
          const d = buildSmoothBrushPath(el.points, x, y, w, h);
          g.appendChild(createSvgEl('path', {
            d, fill: 'none',
            stroke: el.stroke || '#1E293B',
            'stroke-width': el.strokeWidth || 3,
            'stroke-linecap': 'round', 'stroke-linejoin': 'round'
          }));
          break;
        }

        case 'pen': {
          const d = buildPenPath(el.nodes, el.closed, x, y, w, h, true);
          g.appendChild(createSvgEl('path', {
            d,
            fill: el.closed ? (el.fill || 'rgba(37, 99, 235, 0.12)') : 'none',
            stroke: el.stroke || '#2563EB',
            'stroke-width': el.strokeWidth || 2,
            'stroke-linecap': 'round', 'stroke-linejoin': 'round'
          }));
          break;
        }
      }

      return g;
    }

    /** 按中文/英文宽度近似折行 */
