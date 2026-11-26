/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       12. 左侧组件库与图层列表渲染
       ====================================================================== */
    function renderComponentLibrary() {
      dom.componentGrid.innerHTML = '';
      for (const comp of UI_COMPONENTS) {
        const isActive = state.tool === 'placeComponent' && state.placingComponentType === comp.type;
        const card = document.createElement('div');
        card.className = `comp-card cursor-grab active:cursor-grabbing rounded-xl border border-gray-200 bg-white p-2 flex flex-col items-center gap-1.5 ${isActive ? 'active-place' : ''}`;
        card.draggable = true;
        card.dataset.compType = comp.type;
        card.title = `拖拽到画布，或单击后在画布框选区域填充【${comp.name}】`;
        card.innerHTML = `
          <div class="w-full flex items-center justify-center pointer-events-none">${comp.icon}</div>
          <span class="text-[11px] font-medium text-gray-700 pointer-events-none">${comp.name}</span>
        `;

        // 单击进入绘制填充模式
        card.addEventListener('click', () => {
          if (state.tool === 'placeComponent' && state.placingComponentType === comp.type) {
            setTool('select');
          } else {
            state.placingComponentType = comp.type;
            setTool('placeComponent');
          }
        });

        // 原生拖拽到画布
        card.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('text/ui-component', comp.type);
          e.dataTransfer.effectAllowed = 'copy';
        });

        dom.componentGrid.appendChild(card);
      }
    }

    function renderLayersList() {
      dom.layerCount.textContent = state.elements.length;
      dom.layerList.innerHTML = '';
      if (!state.elements.length) {
        dom.layerList.innerHTML = `<div class="text-center text-gray-400 py-8 text-xs">画布暂无元素</div>`;
        return;
      }
      // 逆序显示，顶部图层在最上方
      for (let i = state.elements.length - 1; i >= 0; i--) {
        const el = state.elements[i];
        const isSel = state.selectedIds.includes(el.id);
        const hasAnn = el.annotation && el.annotation.text;
        const row = document.createElement('div');
        row.className = `group flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg cursor-pointer text-xs transition-colors ${isSel ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700 hover:bg-gray-50'}`;
        row.innerHTML = `
          <div class="flex items-center gap-1.5 min-w-0 flex-1">
            <span class="w-2 h-2 rounded-full shrink-0" style="background:${hasAnn ? (el.annotation.color || '#EF4444') : (isSel ? '#2563EB' : '#CBD5E1')}"></span>
            ${el.groupId ? '<span title="属于合并组" class="shrink-0 text-[10px] leading-none">🧩</span>' : ''}
            <span class="truncate">${escapeXml(el.name)}${el.text ? ` · ${escapeXml(el.text.slice(0, 10))}` : ''}</span>
          </div>
          <div class="flex items-center gap-0.5 shrink-0">
            <button data-act="vis" class="w-5 h-5 rounded hover:bg-gray-200/70 flex items-center justify-center text-gray-500" title="${el.visible ? '隐藏' : '显示'}">
              ${el.visible ? '👁' : '🚫'}
            </button>
            <button data-act="lock" class="w-5 h-5 rounded hover:bg-gray-200/70 flex items-center justify-center text-gray-500" title="${el.locked ? '解锁' : '锁定'}">
              ${el.locked ? '🔒' : '🔓'}
            </button>
          </div>
        `;
        row.addEventListener('click', (e) => {
          const btn = e.target.closest('button[data-act]');
          if (btn) {
            e.stopPropagation();
            const act = btn.dataset.act;
            if (act === 'vis') el.visible = !el.visible;
            if (act === 'lock') el.locked = !el.locked;
            pushHistory();
            renderAll();
            return;
          }
          if (e.shiftKey) {
            if (state.selectedIds.includes(el.id)) {
              state.selectedIds = state.selectedIds.filter(id => id !== el.id);
            } else {
              state.selectedIds.push(el.id);
            }
          } else {
            state.selectedIds = [el.id];
          }
          // 合并组：点选成员即选中整组
          expandSelectionToGroups();
          renderAll();
        });
        // 悬停提示：优先展示组件说明（画布外字段）
        row.title = el.description ? `${el.name} — ${el.description}` : el.name;
        dom.layerList.appendChild(row);
      }
    }


    /* ======================================================================
       13. 右侧属性、UI 标注与多选对齐面板渲染
       ====================================================================== */
    function renderInspector() {
      const container = dom.inspectorContent;
      const selectedEls = state.elements.filter(e => state.selectedIds.includes(e.id));

      // 情况 A：未选中对象 -> 显示画布设置 & 当前工具默认样式
      if (!selectedEls.length) {
        const activePage = state.pages.find(p => p.id === state.activePageId);
        const ref = activePage && activePage.refImage;
        // 仅当「识别中」属于当前页才显示提示（uiAnalysisPending 存发起识别的 pageId）
        const analyzing = !!state.uiAnalysisPending && activePage != null && state.uiAnalysisPending === activePage.id;
        const escRef = (s) => escapeXml(s || '');
        // 参考图卡（当前页绑定了参考图或识别中时显示）
        const refCardHtml = (ref || analyzing) ? `
          <div class="border border-violet-200 rounded-xl p-2.5 bg-violet-50/50">
            <div class="flex items-center justify-between mb-2">
              <h4 class="text-[11px] font-semibold uppercase tracking-wider text-violet-500">参考图（AI 识别源）</h4>
              ${activePage && activePage.aiTitle ? `<span class="text-[10px] text-violet-400 truncate max-w-[110px]" title="${escRef(activePage.aiTitle)}">${escRef(activePage.aiTitle)}</span>` : ''}
            </div>
            ${ref ? `
              <img src="${escRef(ref.url)}" alt="参考图" class="w-full max-h-44 object-contain rounded-lg border border-violet-200 bg-white bg-[linear-gradient(45deg,#f8fafc_25%,transparent_25%,transparent_75%,#f8fafc_75%),linear-gradient(45deg,#f8fafc_25%,transparent_25%,transparent_75%,#f8fafc_75%)] bg-[length:12px_12px] bg-[position:0_0,6px_6px]" />
              <div class="mt-1.5 flex items-center justify-between text-[10px] text-gray-400">
                <span class="truncate max-w-[150px]" title="${escRef(ref.name)}">${escRef(ref.name)}</span>
                <span class="font-mono">${ref.w}×${ref.h}</span>
              </div>
            ` : `
              <div class="text-xs text-gray-400 py-4 text-center">尚未上传参考图</div>
            `}
            ${analyzing ? `
              <div class="mt-2 flex items-center gap-2 px-2.5 py-2 rounded-lg bg-violet-100 text-violet-600 text-[11px] font-medium">
                <svg class="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                AI 正在识别 UI 组件…
              </div>
            ` : `
              <div class="mt-2 grid grid-cols-3 gap-1.5">
                <button id="insp-ref-reupload" class="px-1 py-1.5 rounded-lg border border-violet-300 text-violet-600 text-[11px] font-medium hover:bg-violet-100 transition">重新上传</button>
                <button id="insp-ref-analyze" ${ref ? '' : 'disabled'} class="px-1 py-1.5 rounded-lg bg-violet-600 text-white text-[11px] font-medium hover:bg-violet-700 transition disabled:opacity-40 disabled:cursor-not-allowed">重新识别</button>
                <button id="insp-ref-remove" ${ref ? '' : 'disabled'} class="px-1 py-1.5 rounded-lg border border-gray-300 text-gray-500 text-[11px] font-medium hover:bg-gray-100 transition disabled:opacity-40 disabled:cursor-not-allowed">移除</button>
              </div>
              ${ref ? '' : `
                <button id="insp-ref-upload-new" class="mt-1.5 w-full px-2 py-1.5 rounded-lg border border-dashed border-violet-300 text-violet-600 text-[11px] font-medium hover:bg-violet-50 transition">上传参考图</button>
              `}
            `}
          </div>
        ` : '';
        container.innerHTML = `
          ${refCardHtml}
          <div>
            <h4 class="text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-2.5">画布与辅助设置</h4>
            <div class="space-y-2.5">
              <div class="flex items-center justify-between">
                <span class="text-gray-600">画布背景色</span>
                <div class="flex items-center gap-1.5">
                  <input id="insp-canvas-bg" type="color" value="${state.canvasBg}" class="w-6 h-6" />
                  <span class="text-[11px] font-mono text-gray-500 uppercase">${state.canvasBg}</span>
                </div>
              </div>
              <label class="flex items-center justify-between cursor-pointer">
                <span class="text-gray-600">智能对齐参考线</span>
                <input id="insp-smart-guides" type="checkbox" ${state.smartGuidesEnabled ? 'checked' : ''} class="w-4 h-4 accent-blue-600 rounded" />
              </label>
              <label class="flex items-center justify-between cursor-pointer">
                <span class="text-gray-600">显示 UI 标注徽章</span>
                <input id="insp-show-ann" type="checkbox" ${state.showAnnotations ? 'checked' : ''} class="w-4 h-4 accent-blue-600 rounded" />
              </label>
            </div>
          </div>

          <div class="border-t border-gray-100 pt-3">
            <h4 class="text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-2.5">默认绘图样式</h4>
            <div class="space-y-2.5">
              <div class="flex items-center justify-between">
                <span class="text-gray-600">形状填充色</span>
                <input id="def-fill" type="color" value="${state.drawStyle.fill}" class="w-6 h-6" />
              </div>
              <div class="flex items-center justify-between">
                <span class="text-gray-600">形状/钢笔描边色</span>
                <input id="def-stroke" type="color" value="${state.drawStyle.stroke}" class="w-6 h-6" />
              </div>
              <div class="flex items-center justify-between">
                <span class="text-gray-600">自由画笔颜色</span>
                <input id="def-brush-color" type="color" value="${state.drawStyle.brushColor}" class="w-6 h-6" />
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-gray-600">画笔线宽 (${state.drawStyle.brushWidth}px)</span>
                <input id="def-brush-width" type="range" min="1" max="18" value="${state.drawStyle.brushWidth}" class="w-24 accent-blue-600" />
              </div>
            </div>
          </div>

          <div class="border-t border-gray-100 pt-3">
            <h4 class="text-[11px] font-semibold uppercase tracking-wider text-gray-400 mb-2">快捷键速查</h4>
            <div class="grid grid-cols-2 gap-y-1.5 gap-x-2 text-[11px] text-gray-500">
              <div><kbd class="px-1 py-0.5 bg-gray-100 rounded text-gray-700 font-mono">V</kbd> 选择/框选</div>
              <div><kbd class="px-1 py-0.5 bg-gray-100 rounded text-gray-700 font-mono">B</kbd> 自由画笔</div>
              <div><kbd class="px-1 py-0.5 bg-gray-100 rounded text-gray-700 font-mono">P</kbd> 钢笔工具</div>
              <div><kbd class="px-1 py-0.5 bg-gray-100 rounded text-gray-700 font-mono">E</kbd> 橡皮擦</div>
              <div><kbd class="px-1 py-0.5 bg-gray-100 rounded text-gray-700 font-mono">R / O</kbd> 矩形/圆</div>
              <div><kbd class="px-1 py-0.5 bg-gray-100 rounded text-gray-700 font-mono">L / A</kbd> 直线/箭头</div>
              <div><kbd class="px-1 py-0.5 bg-gray-100 rounded text-gray-700 font-mono">T</kbd> 文本工具</div>
              <div><kbd class="px-1 py-0.5 bg-gray-100 rounded text-gray-700 font-mono">Space</kbd> 拖拽画布</div>
              <div class="col-span-2"><kbd class="px-1 py-0.5 bg-gray-100 rounded text-gray-700 font-mono">Alt + 拖拽</kbd> 快速拖拽复制对象</div>
              <div class="col-span-2"><kbd class="px-1 py-0.5 bg-gray-100 rounded text-gray-700 font-mono">Ctrl+Z / Shift+Z</kbd> 撤销 / 重做</div>
              <div class="col-span-2"><kbd class="px-1 py-0.5 bg-gray-100 rounded text-gray-700 font-mono">Ctrl+C / V / D</kbd> 复制 / 粘贴 / 副本</div>
            </div>
          </div>
        `;

        // 参考图卡按钮
        const btnReupload = container.querySelector('#insp-ref-reupload');
        const btnAnalyze = container.querySelector('#insp-ref-analyze');
        const btnRemove = container.querySelector('#insp-ref-remove');
        const btnUploadNew = container.querySelector('#insp-ref-upload-new');
        if (btnReupload) btnReupload.addEventListener('click', () => pickRefImageFile('replace'));
        if (btnAnalyze) btnAnalyze.addEventListener('click', () => analyzeRefImage(state.activePageId));
        if (btnRemove) btnRemove.addEventListener('click', () => removeRefImage());
        if (btnUploadNew) btnUploadNew.addEventListener('click', () => pickRefImageFile('replace'));

        container.querySelector('#insp-canvas-bg').addEventListener('input', (e) => {
          state.canvasBg = e.target.value;
          applyCanvasTransform();
          renderInspector();
        });
        container.querySelector('#insp-canvas-bg').addEventListener('change', () => pushHistory());
        container.querySelector('#insp-smart-guides').addEventListener('change', (e) => {
          state.smartGuidesEnabled = e.target.checked;
        });
        container.querySelector('#insp-show-ann').addEventListener('change', (e) => {
          state.showAnnotations = e.target.checked;
          renderCanvas();
        });
        container.querySelector('#def-fill').addEventListener('input', (e) => state.drawStyle.fill = e.target.value);
        container.querySelector('#def-stroke').addEventListener('input', (e) => state.drawStyle.stroke = e.target.value);
        container.querySelector('#def-brush-color').addEventListener('input', (e) => state.drawStyle.brushColor = e.target.value);
        container.querySelector('#def-brush-width').addEventListener('input', (e) => {
          state.drawStyle.brushWidth = Number(e.target.value);
          renderInspector();
        });
        return;
      }

      // 情况 B：多选对象 -> 显示批量对齐、等距分布与批量操作
      if (selectedEls.length > 1) {
        const bbox = getSelectionBBox();
        container.innerHTML = `
          <div>
            <div class="flex items-center justify-between mb-2">
              <h4 class="text-xs font-semibold text-gray-800">已选中 ${selectedEls.length} 个对象</h4>
              <span class="text-[11px] text-gray-400">${Math.round(bbox.w)} × ${Math.round(bbox.h)}</span>
            </div>

            <!-- 对齐与等距分布按钮栏 -->
            <div class="mb-3">
              <div class="text-[11px] font-medium text-gray-500 mb-1.5">对齐方式</div>
              <div class="grid grid-cols-6 gap-1 bg-gray-100 p-1 rounded-xl">
                <button data-align="left" class="h-7 rounded-lg hover:bg-white flex items-center justify-center text-gray-700" title="左对齐">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="3" x2="4" y2="21"/><rect x="7" y="6" width="12" height="4" rx="1"/><rect x="7" y="14" width="8" height="4" rx="1"/></svg>
                </button>
                <button data-align="centerH" class="h-7 rounded-lg hover:bg-white flex items-center justify-center text-gray-700" title="水平居中对齐">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="3" x2="12" y2="21"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="7" y="14" width="10" height="4" rx="1"/></svg>
                </button>
                <button data-align="right" class="h-7 rounded-lg hover:bg-white flex items-center justify-center text-gray-700" title="右对齐">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="20" y1="3" x2="20" y2="21"/><rect x="5" y="6" width="12" height="4" rx="1"/><rect x="9" y="14" width="8" height="4" rx="1"/></svg>
                </button>
                <button data-align="top" class="h-7 rounded-lg hover:bg-white flex items-center justify-center text-gray-700" title="顶对齐">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="4" x2="21" y2="4"/><rect x="6" y="7" width="4" height="12" rx="1"/><rect x="14" y="7" width="4" height="8" rx="1"/></svg>
                </button>
                <button data-align="centerV" class="h-7 rounded-lg hover:bg-white flex items-center justify-center text-gray-700" title="垂直居中对齐">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="12" x2="21" y2="12"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="7" width="4" height="10" rx="1"/></svg>
                </button>
                <button data-align="bottom" class="h-7 rounded-lg hover:bg-white flex items-center justify-center text-gray-700" title="底对齐">
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="20" x2="21" y2="20"/><rect x="6" y="5" width="4" height="12" rx="1"/><rect x="14" y="9" width="4" height="8" rx="1"/></svg>
                </button>
              </div>
            </div>

            <div class="mb-3">
              <div class="text-[11px] font-medium text-gray-500 mb-1.5">等距分布（需 3 个及以上对象）</div>
              <div class="grid grid-cols-2 gap-1.5">
                <button data-align="distH" class="py-1.5 px-2 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700 font-medium flex items-center justify-center gap-1">水平等距分布</button>
                <button data-align="distV" class="py-1.5 px-2 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700 font-medium flex items-center justify-center gap-1">垂直等距分布</button>
              </div>
            </div>

            <div class="border-t border-gray-100 pt-3 space-y-2">
              <div class="text-[11px] font-medium text-gray-500">批量操作</div>
              <div class="grid grid-cols-2 gap-1.5">
                <button id="batch-dup" class="py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-medium">创建副本 (Ctrl+D)</button>
                <button id="batch-del" class="py-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 font-medium">批量删除 (Del)</button>
              </div>
              <div class="grid grid-cols-2 gap-1.5">
                <button id="batch-merge" class="py-1.5 rounded-lg bg-violet-50 text-violet-700 hover:bg-violet-100 font-medium" title="把选中对象合并成组，一起移动">🧩 合并成组</button>
                <button id="batch-unmerge" class="py-1.5 rounded-lg bg-violet-50 text-violet-700 hover:bg-violet-100 font-medium ${selectionHasGroup() ? '' : 'opacity-40 cursor-not-allowed'}" title="解除选中对象的合并">解除合并</button>
              </div>
              <div class="flex items-center justify-between pt-2">
                <span class="text-gray-600">统一填充色</span>
                <input id="batch-fill" type="color" value="#2563EB" class="w-6 h-6" />
              </div>
              <div class="flex items-center justify-between">
                <span class="text-gray-600">统一描边色</span>
                <input id="batch-stroke" type="color" value="#2563EB" class="w-6 h-6" />
              </div>
            </div>
          </div>
        `;

        container.querySelectorAll('button[data-align]').forEach(btn => {
          btn.addEventListener('click', () => alignSelectedElements(btn.dataset.align));
        });
        container.querySelector('#batch-dup').addEventListener('click', duplicateSelected);
        container.querySelector('#batch-del').addEventListener('click', deleteSelected);
        container.querySelector('#batch-merge').addEventListener('click', mergeSelected);
        container.querySelector('#batch-unmerge').addEventListener('click', () => {
          if (selectionHasGroup()) unmergeSelected();
        });
        container.querySelector('#batch-fill').addEventListener('input', (e) => {
          selectedEls.forEach(el => { if (!el.locked) el.fill = e.target.value; });
          renderCanvas();
        });
        container.querySelector('#batch-fill').addEventListener('change', () => pushHistory());
        container.querySelector('#batch-stroke').addEventListener('input', (e) => {
          selectedEls.forEach(el => { if (!el.locked) el.stroke = e.target.value; });
          renderCanvas();
        });
        container.querySelector('#batch-stroke').addEventListener('change', () => pushHistory());
        return;
      }

      // 情况 C：单个对象选中 -> 显示几何、UI 标注、组件属性、外观样式
      const el = selectedEls[0];
      const GAME_TEXT_TYPES = ['hpbar', 'progressbar', 'slider', 'radio', 'select', 'dialog', 'itemslot', 'tabbar', 'chatbubble', 'countbadge', 'container'];
      const hasText = ['button', 'card', 'checkbox', 'avatar', 'input', 'switch', 'image', 'navbar', 'badge', 'listitem', 'searchbar', 'tabs', 'text', ...GAME_TEXT_TYPES.filter(t => t !== 'countbadge' && t !== 'itemslot')].includes(el.type);
      const hasSubtext = ['card', 'navbar', 'listitem', 'dialog', 'avatar'].includes(el.type);
      const hasChecked = ['checkbox', 'switch'].includes(el.type);
      const hasRadius = ['button', 'card', 'checkbox', 'avatar', 'input', 'image', 'navbar', 'badge', 'listitem', 'searchbar', 'rect', 'hpbar', 'progressbar', 'slider', 'select', 'dialog', 'itemslot', 'tabbar', 'chatbubble', 'countbadge', 'container'].includes(el.type);
      const hasPercent = ['hpbar', 'progressbar', 'slider'].includes(el.type);
      const isCommaList = ['tabs', 'radio', 'tabbar'].includes(el.type);
      const ann = el.annotation || { text: '', index: '', color: '#EF4444' };

      container.innerHTML = `
        <!-- 标题与快捷操作 -->
        <div class="flex items-center justify-between pb-2 border-b border-gray-100">
          <div class="font-semibold text-gray-800 text-xs flex items-center gap-1.5">
            <span class="w-2 h-2 rounded-full bg-blue-600"></span>
            <span>${escapeXml(el.name)}</span>
          </div>
          <div class="flex items-center gap-1">
            <button id="insp-dup" class="w-6 h-6 rounded-md hover:bg-gray-100 text-gray-600 flex items-center justify-center" title="复制副本 (Ctrl+D)">⧉</button>
            <button id="insp-lock" class="w-6 h-6 rounded-md hover:bg-gray-100 text-gray-600 flex items-center justify-center" title="${el.locked ? '解锁' : '锁定'}">${el.locked ? '🔒' : '🔓'}</button>
            <button id="insp-del" class="w-6 h-6 rounded-md hover:bg-red-50 text-red-500 flex items-center justify-center" title="删除 (Delete)">✕</button>
          </div>
        </div>

        <!-- 切换组件类型：保留主文本/标注/说明/位置尺寸/配色等通用属性 -->
        <div class="pb-2 border-b border-gray-100 flex items-center gap-2">
          <span class="text-[11px] text-gray-500 shrink-0">切换为</span>
          <select id="prop-type" class="flex-1 min-w-0 bg-gray-50 border border-gray-200 rounded-lg px-1.5 py-1 text-xs focus:outline-none focus:border-blue-500">
            <optgroup label="组件">
              ${UI_COMPONENTS.map(c => `<option value="${c.type}"${el.type === c.type ? ' selected' : ''}>${c.name}</option>`).join('')}
            </optgroup>
            <optgroup label="形状">
              ${[['text', '文本'], ['rect', '矩形'], ['ellipse', '圆形'], ['triangle', '三角形'], ['star', '星形'], ['polygon', '多边形'], ['line', '直线'], ['arrow', '箭头']].map(([t, n]) => `<option value="${t}"${el.type === t ? ' selected' : ''}>${n}</option>`).join('')}
            </optgroup>
          </select>
        </div>

        <!-- UI 标注区域（突出展示；编号已移除，数量类信息请使用「数量角标」组件） -->
        <div class="bg-amber-50/70 border border-amber-200/80 rounded-xl p-2.5 space-y-2">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-semibold text-amber-900 flex items-center gap-1">
              <span>🏷️</span> UI 标注（左上角展示）
            </span>
          </div>
          <input id="ann-text" type="text" placeholder="输入标注说明文字..." value="${escapeXml(ann.text || '')}" class="w-full bg-white border border-amber-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-blue-500" />
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-1.5">
              ${ANNOTATION_COLORS.map(c => `
                <button data-ann-color="${c.value}" class="w-4 h-4 rounded-full border-2 ${ann.color === c.value ? 'border-gray-900 scale-110' : 'border-white'} shadow-sm transition-transform" style="background:${c.value}" title="${c.name}"></button>
              `).join('')}
            </div>
            ${ann.text ? `<button id="ann-clear" class="text-[10px] text-gray-500 hover:text-red-600">清除标注</button>` : ''}
          </div>
        </div>

        <!-- 组件说明（仅存数据，不展示在画布；AI 反推的语义描述写在此字段） -->
        <div class="border-t border-gray-100 pt-3">
          <div class="text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">组件说明（画布外）</div>
          <textarea id="prop-description" rows="2" placeholder="组件用途/语义说明，不会绘制在画布上…" class="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-blue-500">${escapeXml(el.description || '')}</textarea>
        </div>

        <!-- 位置与尺寸 -->
        <div>
          <div class="text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">位置与尺寸</div>
          <div class="grid grid-cols-2 gap-1.5">
            <label class="flex items-center bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 gap-1.5">
              <span class="text-gray-400 text-[10px]">X</span>
              <input id="prop-x" type="number" value="${Math.round(el.x)}" class="w-full bg-transparent text-xs text-gray-800 focus:outline-none" />
            </label>
            <label class="flex items-center bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 gap-1.5">
              <span class="text-gray-400 text-[10px]">Y</span>
              <input id="prop-y" type="number" value="${Math.round(el.y)}" class="w-full bg-transparent text-xs text-gray-800 focus:outline-none" />
            </label>
            <label class="flex items-center bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 gap-1.5">
              <span class="text-gray-400 text-[10px]">W</span>
              <input id="prop-w" type="number" min="4" value="${Math.round(el.w)}" class="w-full bg-transparent text-xs text-gray-800 focus:outline-none" />
            </label>
            <label class="flex items-center bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 gap-1.5">
              <span class="text-gray-400 text-[10px]">H</span>
              <input id="prop-h" type="number" min="4" value="${Math.round(el.h)}" class="w-full bg-transparent text-xs text-gray-800 focus:outline-none" />
            </label>
          </div>
          <!-- 层级顺序 -->
          <div class="grid grid-cols-4 gap-1 mt-1.5">
            <button data-z="top" class="py-1 rounded-md border border-gray-200 hover:bg-gray-50 text-[10px] text-gray-600">置顶</button>
            <button data-z="up" class="py-1 rounded-md border border-gray-200 hover:bg-gray-50 text-[10px] text-gray-600">上移</button>
            <button data-z="down" class="py-1 rounded-md border border-gray-200 hover:bg-gray-50 text-[10px] text-gray-600">下移</button>
            <button data-z="bottom" class="py-1 rounded-md border border-gray-200 hover:bg-gray-50 text-[10px] text-gray-600">置底</button>
          </div>
        </div>

        <!-- 内容与组件状态 -->
        ${(hasText || hasChecked || hasPercent || el.type === 'button' || el.type === 'avatar' || el.type === 'radio' || el.type === 'countbadge' || el.type === 'itemslot') ? `
        <div class="border-t border-gray-100 pt-3 space-y-2">
          <div class="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">组件内容与状态</div>
          ${el.type === 'countbadge' ? `
            <div>
              <div class="text-[11px] text-gray-500 mb-1">数量（仅数字）</div>
              <input id="prop-badge-num" type="text" inputmode="numeric" value="${escapeXml(/^\d+$/.test(el.text) ? el.text : '')}" placeholder="如 3 / 99" class="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-blue-500" />
            </div>
          ` : ''}
          ${el.type === 'itemslot' ? `
            <div>
              <div class="text-[11px] text-gray-500 mb-1">预设图标（emoji）</div>
              <div id="prop-icon-grid" class="grid grid-cols-8 gap-1">
                ${ITEM_SLOT_EMOJIS.map(em => `<button type="button" data-icon="${em}" title="${em}" class="h-7 rounded-md border text-sm leading-none flex items-center justify-center transition-colors ${String(el.icon || '') === em ? 'border-blue-500 bg-blue-50' : 'border-gray-200 bg-white hover:border-blue-300'}">${em}</button>`).join('')}
                <button type="button" data-icon="" title="清除图标" class="h-7 rounded-md border border-dashed border-gray-300 text-[10px] text-gray-400 flex items-center justify-center hover:border-red-300 hover:text-red-400">无</button>
              </div>
            </div>
          ` : ''}
          ${hasText ? `
            <div>
              <div class="text-[11px] text-gray-500 mb-1">${isCommaList ? '选项（逗号分隔）' : '主文本'}</div>
              ${el.type === 'text' || el.type === 'dialog' || el.type === 'chatbubble' ? `<textarea id="prop-text" rows="2" class="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-blue-500">${escapeXml(el.text || '')}</textarea>`
              : `<input id="prop-text" type="text" value="${escapeXml(el.text || '')}" class="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-blue-500" />`}
            </div>
          ` : ''}
          ${el.type === 'text' ? `
            <div class="grid grid-cols-2 gap-1.5">
              <div>
                <div class="text-[11px] text-gray-500 mb-1">显示方向</div>
                <select id="prop-direction" class="w-full bg-gray-50 border border-gray-200 rounded-lg px-1 py-1 text-xs focus:outline-none focus:border-blue-500">
                  <option value="h"${el.direction !== 'v' ? ' selected' : ''}>水平</option>
                  <option value="v"${el.direction === 'v' ? ' selected' : ''}>垂直</option>
                </select>
              </div>
              <div>
                <div class="text-[11px] text-gray-500 mb-1">对齐方式</div>
                <select id="prop-text-align" class="w-full bg-gray-50 border border-gray-200 rounded-lg px-1 py-1 text-xs focus:outline-none focus:border-blue-500">
                  <option value="left"${(el.textAlign || 'left') === 'left' ? ' selected' : ''}>左对齐</option>
                  <option value="center"${el.textAlign === 'center' ? ' selected' : ''}>居中</option>
                  <option value="right"${el.textAlign === 'right' ? ' selected' : ''}>右对齐</option>
                </select>
              </div>
            </div>
          ` : ''}
          ${hasSubtext ? `
            <div>
              <div class="text-[11px] text-gray-500 mb-1">${el.type === 'navbar' ? '菜单项（逗号分隔）' : '副文本/描述'}</div>
              <input id="prop-subtext" type="text" value="${escapeXml(el.subtext || '')}" class="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-blue-500" />
            </div>
          ` : ''}
          ${hasPercent ? `
            <div class="flex items-center justify-between">
              <span class="text-gray-600">数值/进度 (${Math.round(clamp(el.percent ?? 0.5, 0, 1) * 100)}%)</span>
              <input id="prop-percent" type="range" min="0" max="100" value="${Math.round(clamp(el.percent ?? 0.5, 0, 1) * 100)}" class="w-24 accent-blue-600" />
            </div>
          ` : ''}
          ${el.type === 'radio' ? `
            <div class="flex items-center justify-between">
              <span class="text-gray-600">选中第几项（从 1 起）</span>
              <input id="prop-checked-index" type="number" min="1" value="${(el.checkedIndex ?? 0) + 1}" class="w-16 bg-gray-50 border border-gray-200 rounded-lg px-2 py-0.5 text-xs text-center focus:outline-none focus:border-blue-500" />
            </div>
          ` : ''}
          ${hasChecked ? `
            <label class="flex items-center justify-between cursor-pointer pt-0.5">
              <span class="text-gray-600">选中 / 开启状态</span>
              <input id="prop-checked" type="checkbox" ${el.checked !== false ? 'checked' : ''} class="w-4 h-4 accent-blue-600 rounded" />
            </label>
          ` : ''}
          ${el.type === 'button' ? `
            <div class="flex items-center justify-between">
              <span class="text-gray-600">按钮样式</span>
              <select id="prop-variant" class="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs">
                <option value="primary" ${el.variant === 'primary' ? 'selected' : ''}>填充主要</option>
                <option value="outline" ${el.variant === 'outline' ? 'selected' : ''}>线框描边</option>
                <option value="ghost" ${el.variant === 'ghost' ? 'selected' : ''}>幽灵透明</option>
              </select>
            </div>
          ` : ''}
          ${el.type === 'avatar' ? `
            <div class="flex items-center justify-between">
              <span class="text-gray-600">头像形状</span>
              <select id="prop-variant" class="bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs">
                <option value="circle" ${el.variant !== 'rounded' ? 'selected' : ''}>圆形</option>
                <option value="rounded" ${el.variant === 'rounded' ? 'selected' : ''}>圆角方形</option>
              </select>
            </div>
          ` : ''}
        </div>
        ` : ''}

        <!-- 外观样式 -->
        <div class="border-t border-gray-100 pt-3 space-y-2">
          <div class="text-[11px] font-semibold text-gray-400 uppercase tracking-wider">外观样式</div>

          ${el.type !== 'line' && el.type !== 'arrow' && el.type !== 'brush' && el.type !== 'text' ? `
          <div class="flex items-center justify-between">
            <span class="text-gray-600">填充色</span>
            <div class="flex items-center gap-1.5">
              <button id="prop-fill-none" class="px-1.5 py-0.5 text-[10px] rounded border ${el.fill === 'transparent' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-500'}">无</button>
              <input id="prop-fill" type="color" value="${el.fill && el.fill.startsWith('#') ? el.fill : '#FFFFFF'}" class="w-6 h-6" />
            </div>
          </div>
          ` : ''}

          ${el.type !== 'text' ? `
          <div class="flex items-center justify-between">
            <span class="text-gray-600">描边/线条色</span>
            <input id="prop-stroke" type="color" value="${el.stroke && el.stroke.startsWith('#') ? el.stroke : '#2563EB'}" class="w-6 h-6" />
          </div>
          <div class="flex items-center justify-between">
            <span class="text-gray-600">线宽 (${el.strokeWidth ?? 1.5}px)</span>
            <input id="prop-sw" type="range" min="0" max="16" step="0.5" value="${el.strokeWidth ?? 1.5}" class="w-24 accent-blue-600" />
          </div>
          ` : ''}

          ${hasText ? `
          <div class="flex items-center justify-between">
            <span class="text-gray-600">文字颜色</span>
            <input id="prop-text-color" type="color" value="${el.textColor && el.textColor.startsWith('#') ? el.textColor : '#1E293B'}" class="w-6 h-6" />
          </div>
          <div class="flex items-center justify-between">
            <span class="text-gray-600">字号 (${el.fontSize || 14}px)</span>
            <input id="prop-fs" type="number" min="10" max="72" value="${el.fontSize || 14}" class="w-16 bg-gray-50 border border-gray-200 rounded-lg px-2 py-0.5 text-xs text-center" />
          </div>
          ` : ''}

          ${hasRadius ? `
          <div class="flex items-center justify-between">
            <span class="text-gray-600">圆角 (${Math.min(el.radius ?? 0, 99)}px)</span>
            <input id="prop-radius" type="range" min="0" max="48" value="${Math.min(el.radius ?? 0, 48)}" class="w-24 accent-blue-600" />
          </div>
          ` : ''}

          <div class="flex items-center justify-between">
            <span class="text-gray-600">不透明度 (${Math.round((el.opacity ?? 1) * 100)}%)</span>
            <input id="prop-opacity" type="range" min="10" max="100" value="${Math.round((el.opacity ?? 1) * 100)}" class="w-24 accent-blue-600" />
          </div>
        </div>
      `;

      // 绑定单选属性事件
      const bindLive = (selector, handler, commitOnChange = true) => {
        const node = container.querySelector(selector);
        if (!node) return;
        node.addEventListener('input', (e) => {
          handler(e);
          renderCanvas();
          renderOverlay();
        });
        if (commitOnChange) {
          node.addEventListener('change', () => {
            pushHistory();
            renderLayersList();
          });
        }
      };

      container.querySelector('#insp-dup')?.addEventListener('click', duplicateSelected);
      container.querySelector('#insp-del')?.addEventListener('click', deleteSelected);
      container.querySelector('#insp-lock')?.addEventListener('click', () => {
        el.locked = !el.locked;
        pushHistory();
        renderAll();
      });

      // UI 标注绑定（仅文本与颜色；编号字段已废弃，数量类信息改用 countbadge 组件）
      const ensureAnn = () => {
        if (!el.annotation) el.annotation = { text: '', index: '', color: '#EF4444' };
        return el.annotation;
      };
      bindLive('#ann-text', (e) => { ensureAnn().text = e.target.value; });
      container.querySelectorAll('button[data-ann-color]').forEach(btn => {
        btn.addEventListener('click', () => {
          ensureAnn().color = btn.dataset.annColor;
          pushHistory();
          renderAll();
        });
      });
      container.querySelector('#ann-clear')?.addEventListener('click', () => {
        el.annotation = { text: '', index: '', color: '#EF4444' };
        pushHistory();
        renderAll();
      });

      // 几何属性
      bindLive('#prop-x', (e) => { el.x = Number(e.target.value) || 0; });
      bindLive('#prop-y', (e) => { el.y = Number(e.target.value) || 0; });
      bindLive('#prop-w', (e) => { el.w = Math.max(4, Number(e.target.value) || 4); });
      bindLive('#prop-h', (e) => { el.h = Math.max(4, Number(e.target.value) || 4); });

      // 层级顺序
      container.querySelectorAll('button[data-z]').forEach(btn => {
        btn.addEventListener('click', () => reorderElement(el.id, btn.dataset.z));
      });

      // 内容与状态
      bindLive('#prop-description', (e) => { el.description = e.target.value; });
      bindLive('#prop-text', (e) => { el.text = e.target.value; });
      bindLive('#prop-direction', (e) => { el.direction = e.target.value; });
      bindLive('#prop-text-align', (e) => { el.textAlign = e.target.value; });
      bindLive('#prop-badge-num', (e) => {
        // 数量角标只允许纯数字，非数字一律清洗为空
        const num = (e.target.value || '').replace(/\D/g, '');
        if (e.target.value !== num) e.target.value = num;
        el.text = num;
      });
      bindLive('#prop-subtext', (e) => { el.subtext = e.target.value; });
      container.querySelector('#prop-type')?.addEventListener('change', (e) => {
        const newType = e.target.value;
        if (!newType || newType === el.type) return;
        convertElementType(el, newType);
        pushHistory();
        renderCanvas();
        renderInspector();
      });
      container.querySelectorAll('#prop-icon-grid [data-icon]').forEach((btn) => {
        btn.addEventListener('click', () => {
          el.icon = btn.getAttribute('data-icon') || '';
          pushHistory();
          renderCanvas();
          renderInspector();
        });
      });
      container.querySelector('#prop-checked')?.addEventListener('change', (e) => {
        el.checked = e.target.checked;
        pushHistory();
        renderCanvas();
      });
      container.querySelector('#prop-variant')?.addEventListener('change', (e) => {
        el.variant = e.target.value;
        pushHistory();
        renderCanvas();
      });
      bindLive('#prop-percent', (e) => { el.percent = clamp(Number(e.target.value) / 100, 0, 1); });
      container.querySelector('#prop-checked-index')?.addEventListener('input', (e) => {
        el.checkedIndex = Math.max(0, (parseInt(e.target.value, 10) || 1) - 1);
        renderCanvas();
        renderOverlay();
      });
      container.querySelector('#prop-checked-index')?.addEventListener('change', () => {
        pushHistory();
      });

      // 外观样式
      container.querySelector('#prop-fill-none')?.addEventListener('click', () => {
        el.fill = 'transparent';
        pushHistory();
        renderAll();
      });
      bindLive('#prop-fill', (e) => { el.fill = e.target.value; });
      bindLive('#prop-stroke', (e) => { el.stroke = e.target.value; });
      bindLive('#prop-sw', (e) => { el.strokeWidth = Number(e.target.value); });
      bindLive('#prop-text-color', (e) => { el.textColor = e.target.value; });
      bindLive('#prop-fs', (e) => { el.fontSize = clamp(Number(e.target.value) || 14, 10, 72); });
      bindLive('#prop-radius', (e) => { el.radius = Number(e.target.value); });
      bindLive('#prop-opacity', (e) => { el.opacity = Number(e.target.value) / 100; });
    }

    /* 切换组件类型：以新类型默认值为基底，保留通用属性（文本/标注/说明/配色/位置尺寸） */
    function convertElementType(el, newType) {
      const KEEP_FIELDS = ['x', 'y', 'w', 'h', 'opacity', 'visible', 'locked',
        'text', 'subtext', 'description', 'annotation', 'aiDetected',
        'fill', 'stroke', 'strokeWidth', 'radius', 'textColor', 'fontSize', 'icon'];
      const isComp = UI_COMPONENTS.some(c => c.type === newType);
      const fresh = isComp
        ? createComponentElement(newType, el.x, el.y, el.w, el.h)
        : createShapeElement(newType, el.x, el.y, el.w, el.h);
      const merged = { ...fresh };
      KEEP_FIELDS.forEach(k => {
        if (el[k] !== undefined && el[k] !== null && el[k] !== '') merged[k] = el[k];
      });
      merged.id = el.id; // 保留元素引用
      const page = state.pages.find(pg => pg.id === state.activePageId) || state.pages[0];
      const idx = page.elements.findIndex(it => it.id === el.id);
      if (idx >= 0) page.elements[idx] = merged;
      return merged;
    }
