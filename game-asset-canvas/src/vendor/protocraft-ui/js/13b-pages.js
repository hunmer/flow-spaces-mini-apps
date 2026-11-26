/* ProtoCraft UI — 13b-pages.js：页面数据同步/页面管理/参考图识别（由 13-pages.js 拆分，先加载 13a） */
    /* ======================================================================
       13.1 页面数据同步
       ====================================================================== */
    function getActivePage() {
      return state.pages.find(p => p.id === state.activePageId) || null;
    }

    // 把 state 上的画布属性与 elements 引用回写到活动页（引用共享时 elements 无需拷贝）
    function syncActivePage() {
      const page = getActivePage();
      if (!page) return;
      page.elements = state.elements;
      page.canvasW = state.canvasW;
      page.canvasH = state.canvasH;
      page.canvasBg = state.canvasBg;
      page.ratioPreset = state.ratioPreset;
    }

    // 把指定页面的数据装载进 state（切换页面 / 恢复历史时使用）
    function loadPageIntoState(page) {
      state.activePageId = page.id;
      state.canvasW = page.canvasW;
      state.canvasH = page.canvasH;
      state.canvasBg = page.canvasBg || '#FFFFFF';
      state.ratioPreset = page.ratioPreset || 'custom';
      state.elements = page.elements;
      state.selectedIds = [];
      syncCanvasSizeInputs();
      applyCanvasTransform();
    }

    // 初始化页面结构：首次进入时用当前画布创建「页面 1」
    function initPages() {
      if (state.pages.length) {
        const page = getActivePage() || state.pages[0];
        loadPageIntoState(page);
        return;
      }
      const first = {
        id: uid(),
        name: '页面 1',
        canvasW: state.canvasW,
        canvasH: state.canvasH,
        canvasBg: state.canvasBg,
        ratioPreset: state.ratioPreset,
        elements: state.elements
      };
      state.pages = [first];
      state.activePageId = first.id;
      syncActivePage();
    }

    /* ======================================================================
       13.2 页面操作：切换 / 新增 / 删除 / 重命名
       ====================================================================== */
    function switchPage(pageId) {
      if (pageId === state.activePageId) return;
      const target = state.pages.find(p => p.id === pageId);
      if (!target) return;
      syncActivePage(); // 确保当前页最新
      // 若正在查看属于其他页面的 UI 图子页面，切页时自动退回画布编辑视图
      if (state.activeUiImageId) {
        const viewing = state.uiImages.find(m => m.id === state.activeUiImageId);
        if (!viewing || (viewing.pageId && viewing.pageId !== pageId)) {
          state.activeUiImageId = null;
          if (dom.uiImageViewer) dom.uiImageViewer.classList.add('hidden');
          if (dom.uiImageViewerImg) dom.uiImageViewerImg.src = '';
          hideUiCompare(true);
        }
      }
      state.interaction = null;
      loadPageIntoState(target);
      fitCanvasToScreen();
      pushHistory();
      renderAll();
      showToast(`已切换到「${target.name}」`);
    }

    function addPage(presetId, opts) {
      syncActivePage();
      const parent = opts && opts.parentId ? state.pages.find(p => p.id === opts.parentId) : null;
      if (opts && opts.parentId && !parent) return; // 父页不存在：防御
      const preset = presetId ? PAGE_PRESETS.find(p => p.id === presetId) : null;
      let name;
      if (parent) {
        const n = state.pages.filter(p => p.parentId === parent.id).length + 1;
        name = `${parent.name} · 子页 ${n}`;
      } else {
        name = preset ? `${preset.name}` : `页面 ${state.pages.length + 1}`;
      }
      const page = {
        id: uid(),
        name,
        parentId: parent ? parent.id : null,
        canvasW: preset ? preset.canvasW : state.canvasW,
        canvasH: preset ? preset.canvasH : state.canvasH,
        canvasBg: preset ? preset.canvasBg : state.canvasBg,
        ratioPreset: preset ? preset.ratio : state.ratioPreset,
        elements: preset && typeof preset.build === 'function' ? preset.build() : []
      };
      state.pages.push(page);
      loadPageIntoState(page);
      fitCanvasToScreen();
      if (!parent) {
        // 顶级页：切到页面面板；空白页进入重命名方便立即命名（预设页名字已定，不重命名）
        setActiveLeftTab('pages');
      }
      pushHistory();
      renderAll();
      if (!parent && !preset) startRenamePage(page.id); // 子页不进左侧行内重命名
      if (parent) showToast(`已在「${parent.name}」下新建子页面「${page.name}」`);
      else showToast(preset ? `已按「${preset.name}」预设新建页面` : `已新建「${page.name}」`);
    }

    // 在当前页面下新建空白子页面（顶部缩略图条「+」入口；不进左侧列表/重命名）
    function addChildPage() {
      const page = getActivePage();
      if (!page) { showToast('没有可用页面', 'error'); return; }
      addPage(null, { parentId: page.id });
    }

    /* —— 新建页面弹窗：新建空白 / 从参考图 / 游戏界面预设两列展示 —— */

    function renderPagePresetDialog() {
      const body = dom.newPageBody;
      if (!body) return;
      body.textContent = '';

      // 两个入口并排：新建空白 + 从参考图（AI 识别）
      const actions = document.createElement('div');
      actions.className = 'grid grid-cols-2 gap-2 mb-3';

      const blank = document.createElement('button');
      blank.type = 'button';
      blank.className = 'flex items-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-blue-300 text-blue-600 hover:bg-blue-50 text-xs font-medium transition';
      blank.innerHTML = `
        <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
        <span>新建空白页面</span>
        <span class="ml-auto text-[10px] text-gray-400 font-normal">沿用当前画布尺寸</span>
      `;
      blank.addEventListener('click', () => {
        closePagePresetDialog();
        addPage(null);
      });
      actions.appendChild(blank);

      const fromRef = document.createElement('button');
      fromRef.type = 'button';
      fromRef.className = 'flex items-center gap-2 px-3 py-2.5 rounded-xl border border-violet-300 text-violet-600 hover:bg-violet-50 text-xs font-medium transition';
      fromRef.innerHTML = `
        <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
        <span>从参考图新建</span>
        <span class="ml-auto text-[10px] text-gray-400 font-normal">AI 识别转组件</span>
      `;
      fromRef.addEventListener('click', () => {
        closePagePresetDialog();
        pickRefImageFile('new');
      });
      actions.appendChild(fromRef);
      body.appendChild(actions);

      const head = document.createElement('div');
      head.className = 'px-0.5 pb-1.5 text-[11px] font-semibold text-gray-400 uppercase tracking-wider';
      head.textContent = '游戏界面预设';
      body.appendChild(head);

      // 两列预设网格
      const grid = document.createElement('div');
      grid.className = 'grid grid-cols-2 gap-2';
      for (const preset of PAGE_PRESETS) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'group flex items-center gap-2.5 p-2 rounded-xl border border-gray-200 hover:border-blue-400 hover:bg-blue-50/60 transition text-left';
        cell.title = `${preset.name} · ${preset.desc}（${preset.canvasW}×${preset.canvasH}）`;
        cell.innerHTML = `
          <div class="w-16 h-10 shrink-0 rounded-lg border border-gray-200 bg-gray-50 group-hover:border-blue-300 overflow-hidden flex items-center justify-center px-1">${preset.icon}</div>
          <div class="min-w-0 flex flex-col">
            <span class="text-xs font-medium text-gray-700 group-hover:text-blue-700 leading-tight">${preset.name}</span>
            <span class="text-[10px] text-gray-400 leading-tight">${preset.desc}</span>
          </div>
        `;
        cell.addEventListener('click', () => {
          closePagePresetDialog();
          addPage(preset.id);
        });
        grid.appendChild(cell);
      }
      body.appendChild(grid);
    }

    function openPagePresetDialog() {
      const modal = dom.modalNewPage;
      if (!modal) return;
      renderPagePresetDialog();
      modal.classList.remove('hidden');
    }

    function closePagePresetDialog() {
      dom.modalNewPage?.classList.add('hidden');
    }

    /* —— 参考图转页面：上传 → AI 识别（宿主 BBox agent）→ 组件落画布 —— */

    // BBox 检测 type → 画布组件类型映射
    const BBOX_TYPE_MAP = {
      Panel: 'rect',
      Button: 'button',
      Image: 'image',
      Text: 'text',
      Icon: 'itemslot',
      HealthBar: 'hpbar',
      Character: 'avatar'
    };

    let refImageInput = null;
    // mode: 'new' 新建页面 | 'replace' 替换当前页参考图
    function pickRefImageFile(mode) {
      if (refImageInput) refImageInput.remove();
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.style.display = 'none';
      document.body.appendChild(input);
      refImageInput = input;
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        input.remove();
        if (refImageInput === input) refImageInput = null;
        if (file) handleRefImageFile(file, mode);
      });
      input.click();
    }

    function readFileAsDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
    }

    function measureImageSize(dataUrl) {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth || 1280, h: img.naturalHeight || 720 });
        img.onerror = () => resolve({ w: 1280, h: 720 });
        img.src = dataUrl;
      });
    }

    async function handleRefImageFile(file, mode) {
      let dataUrl;
      try {
        dataUrl = await readFileAsDataUrl(file);
      } catch (err) {
        showToast('读取图片失败，请重试', 'error');
        return;
      }
      const size = await measureImageSize(dataUrl);
      showToast('正在上传参考图…');
      const res = await requestRefImageUpload(dataUrl, file.name);
      if (!res.ok || !res.url) {
        showToast(res.error || '参考图上传失败', 'error');
        return;
      }
      const refImage = { url: res.url, name: file.name, w: size.w, h: size.h };
      if (mode === 'replace') {
        syncActivePage();
        const page = state.pages.find(p => p.id === state.activePageId);
        if (!page) return;
        page.refImage = refImage;
        pushHistory();
        renderAll();
        showToast('参考图已更新，可点击「重新识别」', 'success');
      } else {
        syncActivePage();
        const page = {
          id: uid(),
          name: (file.name.replace(/\.[^.]+$/, '').slice(0, 24) || '参考图页面'),
          canvasW: clamp(Math.round(size.w), 160, 4096),
          canvasH: clamp(Math.round(size.h), 160, 4096),
          canvasBg: '#E2E8F0',
          ratioPreset: 'custom',
          refImage,
          elements: []
        };
        state.pages.push(page);
        loadPageIntoState(page);
        fitCanvasToScreen();
        setActiveLeftTab('pages');
        pushHistory();
        renderAll();
        showToast('已从参考图新建页面，开始 AI 识别…', 'success');
        analyzeRefImage(page.id);
      }
    }

    async function analyzeRefImage(pageId) {
      syncActivePage();
      const page = state.pages.find(p => p.id === (pageId || state.activePageId));
      if (!page) return;
      if (!page.refImage || !page.refImage.url) {
        showToast('当前页面没有绑定参考图', 'error');
        return;
      }
      if (state.uiAnalysisPending) {
        showToast('正在识别中，请稍候…', 'error');
        return;
      }
      state.uiAnalysisPending = page.id;
      renderAll();
      let res;
      try {
        res = await requestUiAnalyze(page.id, page.refImage.url);
      } catch (err) {
        console.error('ui analyze failed:', err);
        res = { ok: false, error: 'AI 识别请求异常：' + (err?.message || err) };
      } finally {
        state.uiAnalysisPending = null;
      }
      if (!res.ok) {
        showToast(res.error || 'AI 识别失败，请稍后重试', 'error');
        renderAll();
        return;
      }
      applyUiAnalysisToPage(page.id, res.data);
    }

    function applyUiAnalysisToPage(pageId, data) {
      const page = state.pages.find(p => p.id === pageId);
      if (!page) return;
      const flat = [];
      const walk = (arr) => (arr || []).forEach(it => {
        flat.push(it);
        if (Array.isArray(it.children)) walk(it.children);
      });
      walk(Array.isArray(data && data.elements) ? data.elements : []);
      if (!flat.length) {
        showToast('AI 未识别出任何组件，请换一张更清晰的 UI 截图', 'error');
        renderAll();
        return;
      }
      // 坐标换算：检测坐标是原图像素，页面画布可能被缩放
      const imgW = (page.refImage && page.refImage.w) || page.canvasW;
      const imgH = (page.refImage && page.refImage.h) || page.canvasH;
      const scaleX = imgW > 0 ? page.canvasW / imgW : 1;
      const scaleY = imgH > 0 ? page.canvasH / imgH : 1;
      // 应用识别结果 = 替换当前页内容：清空旧元素，以 AI 识别结果重建（undo 可回退）
      page.elements = [];
      let count = 0;
      for (const det of flat) {
        if (!Array.isArray(det.coords) || det.coords.length < 4) continue;
        let cx = Math.round((Number(det.coords[0]) || 0) * scaleX);
        let cy = Math.round((Number(det.coords[1]) || 0) * scaleY);
        let cw = Math.max(8, Math.round((Number(det.coords[2]) || 0) * scaleX));
        let ch = Math.max(8, Math.round((Number(det.coords[3]) || 0) * scaleY));
        // 多边形顶点：AI 对非矩形形状返回 polygon [[x,y],...]（原图像素），换算到画布并取其包围盒
        let polyPts = null;
        if (Array.isArray(det.polygon)) {
          const pts = det.polygon
            .map(p => (Array.isArray(p) && p.length >= 2) ? [Number(p[0]) * scaleX, Number(p[1]) * scaleY] : null)
            .filter(p => p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
          if (pts.length >= 3) {
            polyPts = pts;
            const xs = pts.map(p => p[0]);
            const ys = pts.map(p => p[1]);
            const minX = Math.min(...xs), minY = Math.min(...ys);
            cx = Math.round(minX); cy = Math.round(minY);
            cw = Math.max(8, Math.round(Math.max(...xs) - minX));
            ch = Math.max(8, Math.round(Math.max(...ys) - minY));
          }
        }
        let compType = BBOX_TYPE_MAP[det.type] || 'rect';
        // 数量角标语义：label/type 命中关键词时直接落成 countbadge 组件（数量进组件文本，不用标注表达）
        const semText = `${det.type || ''} ${det.label || ''}`.toLowerCase();
        if (/badge|count|counter|number|quantity|notification|角标|数量|计数/.test(semText)) compType = 'countbadge';
        // 有有效多边形且无更具体组件语义时，落成 polygon 形状（保留形状轮廓）
        if (polyPts && compType === 'rect') compType = 'polygon';
        let el;
        if (compType === 'countbadge') {
          el = createComponentElement('countbadge', cx, cy, Math.max(28, cw), Math.max(18, ch));
          // 数量角标只接受纯数字：非数字清空，纯数字超 99 封顶显示 99
          const badgeVal = String(det.value || det.ocrText || det.label || '').trim();
          el.text = /^\d+$/.test(badgeVal) ? (Number(badgeVal) > 99 ? '99' : badgeVal) : '';
        } else if (compType === 'text' || compType === 'rect' || compType === 'polygon') {
          el = createShapeElement(compType, cx, cy, cw, ch);
          if (compType === 'polygon') {
            // points 存相对包围盒左上角的偏移点，渲染层用 x+dx / y+dy 还原
            el.points = polyPts
              ? polyPts.map(([px, py]) => [Math.round(px - cx), Math.round(py - cy)])
              : [[cw / 2, 0], [cw, ch], [0, ch]];
            el.fill = 'transparent';
            el.stroke = '#94A3B8';
            el.strokeWidth = 1;
          } else if (compType === 'text') {
            el.text = det.ocrText || det.label || '文本';
            el.fontSize = clamp(Math.round(ch * 0.45), 9, 48);
            el.textColor = '#1E293B';
            el.textAlign = 'left';
          } else {
            el.fill = 'transparent';
            el.stroke = '#94A3B8';
            el.strokeWidth = 1;
            el.radius = 4;
          }
        } else {
          el = createComponentElement(compType, cx, cy, Math.max(24, cw), Math.max(24, ch));
          if (compType === 'itemslot') {
            // 图标语义：从 label/OCR 推断 emoji（与面板预设列表同源，英文词边界匹配防误命中）
            const iconSem = `${semText} ${det.ocrText || ''}`;
            const hit = ITEM_SLOT_EMOJI_KEYS.find(([kw]) => /[a-z]/.test(kw)
              ? new RegExp(`\\b${kw}\\b`).test(iconSem)
              : iconSem.includes(kw));
            if (hit) el.icon = hit[1];
          }
          if (el.text !== undefined && compType !== 'itemslot' && (det.value || det.ocrText || det.label)) {
            el.text = String(det.value || det.ocrText || det.label).slice(0, 60);
          }
        }
        el.aiDetected = true;
        // 说明字段：AI 的组件语义描述（label + 语义角色），仅存数据不画在画布，inspector 可编辑
        el.description = [
          det.label || '',
          det.textRole === 'dynamic' ? '动态文本' : (det.textRole === 'decorative' ? '装饰性文本' : '')
        ].filter(Boolean).join(' · ');
        // UI 标注（annotation）不由 AI 写入，始终由人手动添加——识别结果只进
        // description（组件说明）与 el.text（组件文本），保持工厂默认空标注
        el.name = `${det.type} · ${det.label || '组件'}`.slice(0, 40);
        page.elements.push(el);
        count++;
      }
      if (data && data.title) page.aiTitle = String(data.title).slice(0, 60);
      state.selectedIds = [];
      state.showAnnotations = true; // 识别后立即展示 AI 元素边框
      pushHistory();
      renderAll();
      showToast(`AI 识别完成：生成 ${count} 个组件（已画边框，说明已写入组件字段）`, 'success');
    }

    function removeRefImage() {
      syncActivePage();
      const page = state.pages.find(p => p.id === state.activePageId);
      if (!page || !page.refImage) return;
      page.refImage = null;
      pushHistory();
      renderAll();
      showToast('已移除当前页面的参考图');
    }

    function deletePage(pageId) {
      // 级联收集：删顶级页时连同其全部后代子页一起删
      const doomed = new Set([pageId]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const p of state.pages) {
          if (p.parentId && doomed.has(p.parentId) && !doomed.has(p.id)) { doomed.add(p.id); grew = true; }
        }
      }
      const topLevel = state.pages.filter(p => !p.parentId);
      const deletingTop = state.pages.some(p => p.id === pageId && !p.parentId);
      if (deletingTop && topLevel.length <= 1) {
        showToast('至少保留一个页面', 'error');
        return;
      }
      const idx = state.pages.findIndex(p => p.id === pageId);
      if (idx < 0) return;
      const removedPages = state.pages.filter(p => doomed.has(p.id));
      state.pages = state.pages.filter(p => !doomed.has(p.id));
      // 正在识别的页被删：清掉 pending，避免残留态卡住后续识别/提示
      if (doomed.has(state.uiAnalysisPending)) state.uiAnalysisPending = null;
      // 文生 UI 占位子页被连带删除：清掉 pending，晚到结果自然丢弃
      if (state.textUiPending && doomed.has(state.textUiPending.childId)) state.textUiPending = null;
      if (doomed.has(state.activePageId)) {
        // 活动页被删：优先退回父页（删的是子页），否则退到首个顶级页
        const removedActive = removedPages.find(p => p.id === state.activePageId);
        const next = (removedActive && removedActive.parentId && state.pages.find(p => p.id === removedActive.parentId))
          || state.pages.find(p => !p.parentId) || state.pages[0];
        if (next) { loadPageIntoState(next); fitCanvasToScreen(); }
      }
      pushHistory();
      renderAll();
      const name = removedPages[0] ? removedPages[0].name : '';
      const extra = removedPages.length > 1 ? `（含 ${removedPages.length - 1} 个子页面）` : '';
      showToast(`已删除「${name}」${extra}`);
    }

    // 行内重命名：把页面行替换为输入框，回车/失焦确认，Esc 取消
    function startRenamePage(pageId) {
      const row = dom.pageList?.querySelector(`[data-page-row="${pageId}"]`);
      const page = state.pages.find(p => p.id === pageId);
      if (!row || !page) return;
      const nameSpan = row.querySelector('[data-page-name]');
      if (!nameSpan || row.querySelector('input[data-page-rename]')) return;
      const input = document.createElement('input');
      input.dataset.pageRename = '1';
      input.type = 'text';
      input.value = page.name;
      input.className = 'flex-1 min-w-0 px-1.5 py-0.5 border border-blue-300 rounded text-xs focus:outline-none focus:ring-2 focus:ring-blue-300 bg-white';
      nameSpan.replaceWith(input);
      input.focus();
      input.select();
      const commit = (ok) => {
        const val = input.value.trim();
        if (ok && val && val !== page.name) {
          page.name = val;
          pushHistory();
          renderAll();
        } else {
          renderPagesList();
        }
      };
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') commit(true);
        else if (e.key === 'Escape') commit(false);
      });
      input.addEventListener('blur', () => commit(true));
      input.addEventListener('pointerdown', (e) => e.stopPropagation());
    }

