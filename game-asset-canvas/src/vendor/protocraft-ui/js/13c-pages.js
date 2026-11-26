/* ProtoCraft UI — 13c-pages.js：页面列表/缩略图条/UI 图操作/生成选项（由 13-pages.js 拆分，先加载 13b） */
    /* ======================================================================
       13.3 页面列表渲染（左侧「页面」选项卡）
       ====================================================================== */
    function renderPagesList() {
      if (!dom.pageList) return;
      // 左侧列表只显示顶级页；子页面在顶部缩略图条内管理
      const topPages = state.pages.filter(p => !p.parentId);
      dom.pageCount.textContent = topPages.length;
      dom.pageList.innerHTML = '';
      topPages.forEach((page, idx) => {
        const childCount = state.pages.filter(p => p.parentId === page.id).length;
        const isActive = page.id === state.activePageId;
        const row = document.createElement('div');
        row.dataset.pageRow = page.id;
        row.className = `group flex items-center gap-1.5 px-2 py-1.5 rounded-lg cursor-pointer text-xs transition-colors ${isActive ? 'bg-blue-50 text-blue-700 font-medium border border-blue-200' : 'text-gray-700 hover:bg-gray-50 border border-transparent'}`;
        row.innerHTML = `
          <span class="w-4 h-4 rounded bg-gray-100 text-gray-500 text-[10px] flex items-center justify-center shrink-0">${idx + 1}</span>
          <span data-page-name class="flex-1 min-w-0 truncate">${escapeXml(page.name)}${childCount ? ` <span class="text-[10px] text-gray-400">+${childCount}子页</span>` : ''}</span>
          <span class="text-[10px] text-gray-400 shrink-0">${page.elements.length} 元素</span>
          <div class="flex items-center gap-0.5 shrink-0">
            <button data-page-act="rename" class="w-5 h-5 rounded hover:bg-gray-200/70 flex items-center justify-center text-gray-400 opacity-0 group-hover:opacity-100" title="重命名">✏️</button>
            <button data-page-act="delete" class="w-5 h-5 rounded hover:bg-red-100 flex items-center justify-center text-gray-400 hover:text-red-500 opacity-0 group-hover:opacity-100" title="删除页面">🗑️</button>
          </div>
        `;
        row.addEventListener('click', (e) => {
          const btn = e.target.closest('button[data-page-act]');
          if (btn) {
            e.stopPropagation();
            if (btn.dataset.pageAct === 'rename') startRenamePage(page.id);
            else if (btn.dataset.pageAct === 'delete') deletePage(page.id);
            return;
          }
          switchPage(page.id);
        });
        row.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          startRenamePage(page.id);
        });
        dom.pageList.appendChild(row);
      });
    }

    // 统一的左侧 Tab 激活（供三个 tab 与页面新增使用）
    function setActiveLeftTab(tab) {
      state.activeLeftTab = tab;
      const activeCls = 'flex-1 pb-2 text-xs font-semibold text-blue-600 border-b-2 border-blue-600 transition-colors';
      const idleCls = 'flex-1 pb-2 text-xs font-medium text-gray-500 border-b-2 border-transparent hover:text-gray-800 transition-colors';
      dom.tabComponents.className = tab === 'components' ? activeCls : idleCls;
      dom.tabLayers.className = tab === 'layers' ? activeCls : idleCls;
      dom.tabPages.className = tab === 'pages' ? activeCls : idleCls;
      dom.panelComponents.classList.toggle('hidden', tab !== 'components');
      dom.panelLayers.classList.toggle('hidden', tab !== 'layers');
      dom.panelPages.classList.toggle('hidden', tab !== 'pages');
      if (tab === 'layers') renderLayersList();
      if (tab === 'pages') renderPagesList();
    }

    function bindPagesEvents() {
      dom.tabPages.addEventListener('click', () => setActiveLeftTab('pages'));
      // 新建页面：点击弹出独立弹窗（空白 / 参考图 / 预设两列）
      dom.btnAddPage.addEventListener('click', () => {
        openPagePresetDialog();
      });
      // 弹窗关闭：✕ 按钮 / 点遮罩 / Esc
      dom.closeNewPageModal?.addEventListener('click', closePagePresetDialog);
      dom.modalNewPage?.addEventListener('pointerdown', (e) => {
        if (e.target === dom.modalNewPage) closePagePresetDialog();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closePagePresetDialog();
      });
    }

    // —— 顶部缩略图条：页面缩略图 + AI 生成 UI 图 + 生成中占位 + 新增子页面 ——

    function stripBuildSvgThumb(page) {
      const holder = document.createElement('div');
      try {
        holder.innerHTML = buildPageSvgString(page, false);
        const svgEl = holder.querySelector('svg');
        if (svgEl) {
          svgEl.removeAttribute('width');
          svgEl.removeAttribute('height');
          svgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
          svgEl.style.width = '100%';
          svgEl.style.height = '100%';
          svgEl.style.display = 'block';
        }
        return holder.firstChild;
      } catch (e) {
        console.error('strip thumb render failed:', e);
        return document.createTextNode('🖼');
      }
    }

    function renderPagesStrip() {
      const wrap = dom.stripItems;
      if (!wrap) return;
      wrap.textContent = '';
      const activePage = getActivePage();
      if (!activePage) return;

      // 0) 父页返回卡：活动页是子页面时，最左提供返回父页面入口
      if (activePage.parentId) {
        const parent = state.pages.find(p => p.id === activePage.parentId);
        if (parent) {
          const back = document.createElement('button');
          back.type = 'button';
          back.dataset.action = 'back-parent';
          back.dataset.parentId = parent.id;
          back.title = `返回父页面「${parent.name}」`;
          back.className = 'group w-20 shrink-0 flex flex-col items-center gap-0.5 focus:outline-none';
          const bth = document.createElement('div');
          bth.className = 'w-full h-12 rounded-md border border-gray-200 bg-gray-50 flex items-center justify-center transition group-hover:border-blue-300';
          bth.innerHTML = '<svg class="w-4 h-4 text-gray-400 group-hover:text-blue-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><polyline points="12 19 5 12 12 5"/></svg>';
          const bnm = document.createElement('div');
          bnm.className = 'w-full text-[10px] leading-tight text-center truncate text-gray-400 group-hover:text-blue-500';
          bnm.textContent = parent.name;
          back.appendChild(bth);
          back.appendChild(bnm);
          wrap.appendChild(back);
        }
      }

      // 1) 「原型」子页面：当前页的画布编辑视图（点击返回画布并退出图片查看模式）
      const protoActive = !state.activeUiImageId;
      const protoBtn = document.createElement('button');
      protoBtn.type = 'button';
      protoBtn.dataset.action = 'proto';
      protoBtn.title = `${activePage.name} · 原型画布（点击返回编辑）`;
      protoBtn.className = 'group relative w-24 shrink-0 flex flex-col items-center gap-0.5 focus:outline-none';
      const protoThumb = document.createElement('div');
      protoThumb.className = `w-full h-12 rounded-md border overflow-hidden bg-white transition ${protoActive ? 'border-blue-500 ring-2 ring-blue-500/30' : 'border-gray-200 group-hover:border-blue-300'}`;
      const protoInner = stripBuildSvgThumb(activePage);
      if (protoInner) protoThumb.appendChild(protoInner);
      const protoBadge = document.createElement('span');
      protoBadge.className = 'absolute top-0.5 left-0.5 px-1 rounded bg-blue-600/90 text-white text-[8px] leading-4 pointer-events-none';
      protoBadge.textContent = '原型';
      protoThumb.appendChild(protoBadge);
      const protoName = document.createElement('div');
      protoName.className = `w-full text-[10px] leading-tight text-center truncate ${protoActive ? 'text-blue-600 font-medium' : 'text-gray-500'}`;
      protoName.textContent = `${activePage.name} · ${(activePage.elements || []).length}件`;
      protoBtn.appendChild(protoThumb);
      protoBtn.appendChild(protoName);
      wrap.appendChild(protoBtn);

      // 1.5) 可编辑子页面卡：parentId 挂在当前页下的页面（文生 UI 结果落在这里）
      for (const child of state.pages) {
        if (child.parentId !== activePage.id) continue;
        const tpend = state.textUiPending && state.textUiPending.childId === child.id ? state.textUiPending : null;
        if (tpend && !tpend.error) {
          // 生成中占位子页面：点击取消（软取消，晚到结果丢弃）
          const boxT = document.createElement('button');
          boxT.type = 'button';
          boxT.dataset.action = 'cancel-text-ui';
          boxT.title = '文生 UI 生成中，点击取消';
          boxT.className = 'group w-24 shrink-0 flex flex-col items-center gap-0.5 focus:outline-none';
          const thT = document.createElement('div');
          thT.className = 'relative w-full h-12 rounded-md border-2 border-dashed border-fuchsia-300 bg-fuchsia-50/60 group-hover:border-red-300 group-hover:bg-red-50/60 flex items-center justify-center transition';
          thT.innerHTML = '<svg class="w-4 h-4 text-fuchsia-500 animate-spin group-hover:opacity-30" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" stroke-opacity="0.25"/><path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>' +
            '<svg class="absolute w-3.5 h-3.5 text-red-500 opacity-0 group-hover:opacity-100" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>';
          const nmT = document.createElement('div');
          nmT.className = 'w-full text-[10px] text-center truncate text-fuchsia-500 group-hover:text-red-500';
          nmT.textContent = '文生 UI 中…';
          boxT.appendChild(thT);
          boxT.appendChild(nmT);
          wrap.appendChild(boxT);
        } else if (tpend && tpend.error) {
          // 失败占位子页面：点击用原描述重试；✕ 移除（连同子页面）
          const wrapT = document.createElement('div');
          wrapT.className = 'relative w-24 shrink-0 flex flex-col items-center gap-0.5';
          const retryT = document.createElement('button');
          retryT.type = 'button';
          retryT.dataset.action = 'retry-text-ui';
          retryT.title = `${tpend.error}，点击用原描述重试`;
          retryT.className = 'group w-full';
          const tth = document.createElement('div');
          tth.className = 'w-full h-12 rounded-md border-2 border-dashed border-red-300 bg-red-50/70 group-hover:border-red-400 flex items-center justify-center transition';
          tth.innerHTML = '<svg class="w-4 h-4 text-red-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>';
          const tnm = document.createElement('div');
          tnm.className = 'w-full text-[10px] text-center truncate text-red-500 group-hover:text-red-600';
          tnm.textContent = '文生失败 · 点击重试';
          retryT.appendChild(tth);
          retryT.appendChild(tnm);
          wrapT.appendChild(retryT);
          const rmT = document.createElement('button');
          rmT.type = 'button';
          rmT.dataset.action = 'dismiss-text-ui';
          rmT.title = '移除该失败子页面';
          rmT.className = 'absolute -top-1 -right-1 w-4 h-4 rounded-full bg-white border border-red-300 text-red-500 text-[9px] leading-none flex items-center justify-center hover:bg-red-500 hover:text-white shadow-sm';
          rmT.textContent = '✕';
          wrapT.appendChild(rmT);
          wrap.appendChild(wrapT);
        } else {
          // 常规子页面卡：点击进入编辑；✕ 删除该子页（deletePage 级联删其后代）
          const wrapC = document.createElement('div');
          wrapC.className = 'relative w-24 shrink-0 flex flex-col items-center gap-0.5';
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.dataset.action = 'enter-child';
          btn.dataset.childId = child.id;
          btn.title = `${child.name} · 子页面（点击进入编辑）`;
          btn.className = 'group w-full flex flex-col items-center gap-0.5 focus:outline-none';
          const thumb = document.createElement('div');
          thumb.className = 'relative w-full h-12 rounded-md border overflow-hidden bg-white transition border-emerald-200 group-hover:border-emerald-400';
          const inner = stripBuildSvgThumb(child);
          if (inner) thumb.appendChild(inner);
          const badge = document.createElement('span');
          badge.className = 'absolute top-0.5 left-0.5 px-1 rounded bg-emerald-600/90 text-white text-[8px] leading-4 pointer-events-none';
          badge.textContent = '子页';
          thumb.appendChild(badge);
          const name = document.createElement('div');
          name.className = 'w-full text-[10px] leading-tight text-center truncate text-gray-500 group-hover:text-emerald-600';
          name.textContent = `${child.name} · ${(child.elements || []).length}件`;
          btn.appendChild(thumb);
          btn.appendChild(name);
          wrapC.appendChild(btn);
          const rmC = document.createElement('button');
          rmC.type = 'button';
          rmC.dataset.action = 'delete-child';
          rmC.dataset.childId = child.id;
          rmC.title = '删除该子页面（含其下后代）';
          rmC.className = 'absolute -top-1 -right-1 w-4 h-4 rounded-full bg-white border border-gray-300 text-gray-400 text-[9px] leading-none flex items-center justify-center hover:bg-red-500 hover:text-white shadow-sm';
          rmC.textContent = '✕';
          wrapC.appendChild(rmC);
          wrap.appendChild(wrapC);
        }
      }

      // 2) AI 生成 UI 图子页面：仅显示挂在当前页下的图（无 pageId 的旧图兼容显示）
      for (const img of state.uiImages) {
        if (img.pageId && img.pageId !== state.activePageId) continue;
        const isActive = img.id === state.activeUiImageId;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.uiImageId = img.id;
        btn.title = img.label || 'AI 生成 UI 图';
        btn.className = 'group relative w-24 shrink-0 flex flex-col items-center gap-0.5 focus:outline-none';
        const thumb = document.createElement('div');
        thumb.className = `relative w-full h-12 rounded-md border overflow-hidden bg-white transition ${isActive ? 'border-violet-500 ring-2 ring-violet-500/30' : 'border-gray-200 group-hover:border-violet-300'}`;
        const im = document.createElement('img');
        im.src = img.url;
        im.alt = img.label || 'UI 图';
        im.draggable = false;
        im.className = 'w-full h-full object-cover pointer-events-none';
        im.loading = 'lazy';
        thumb.appendChild(im);
        const badge = document.createElement('span');
        badge.className = 'absolute top-0.5 left-0.5 px-1 rounded bg-violet-600/90 text-white text-[8px] leading-4 pointer-events-none';
        badge.textContent = 'AI';
        thumb.appendChild(badge);
        // 右上角刷新图标：用原提示词+源图快速重新生成
        if (img.sourceUrl) {
          const cmp = document.createElement('button');
          cmp.type = 'button';
          cmp.dataset.refresh = img.id;
          cmp.title = '重新生成（原提示词 + 源原型图）';
          cmp.className = 'absolute top-0.5 right-0.5 w-4 h-4 rounded flex items-center justify-center bg-black/55 text-white hover:bg-violet-600 transition';
          cmp.innerHTML = '<svg class="w-2.5 h-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
          thumb.appendChild(cmp);
        }
        const name = document.createElement('div');
        name.className = `w-full text-[10px] leading-tight text-center truncate ${isActive ? 'text-violet-600 font-medium' : 'text-gray-500'}`;
        name.textContent = img.label || 'UI 图';
        btn.appendChild(thumb);
        btn.appendChild(name);
        wrap.appendChild(btn);
      }

      // 3) 生成中占位（宿主任务进行时）：仅在任务所属页面（或旧任务无页面标记）显示
      const pending = state.uiGenPending;
      if (pending && pending.error && (!pending.pageId || pending.pageId === state.activePageId)) {
        // 失败占位：保留卡片供用户重试（生成失败不清占位），✕ 可移除
        const wrap2 = document.createElement('div');
        wrap2.className = 'relative w-24 shrink-0 flex flex-col items-center gap-0.5';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.dataset.action = 'retry-gen';
        retry.title = `${pending.error}，点击重试`;
        retry.className = 'group w-full';
        const rth = document.createElement('div');
        rth.className = 'w-full h-12 rounded-md border-2 border-dashed border-red-300 bg-red-50/70 group-hover:border-red-400 flex items-center justify-center transition';
        rth.innerHTML = '<svg class="w-4 h-4 text-red-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>';
        const rnm = document.createElement('div');
        rnm.className = 'w-full text-[10px] text-center truncate text-red-500 group-hover:text-red-600';
        rnm.textContent = '生成失败 · 点击重试';
        retry.appendChild(rth);
        retry.appendChild(rnm);
        wrap2.appendChild(retry);
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.dataset.action = 'dismiss-gen';
        rm.title = '移除失败占位';
        rm.className = 'absolute -top-1 -right-1 w-4 h-4 rounded-full bg-white border border-red-300 text-red-500 text-[9px] leading-none flex items-center justify-center hover:bg-red-500 hover:text-white shadow-sm';
        rm.textContent = '✕';
        wrap2.appendChild(rm);
        wrap.appendChild(wrap2);
      } else if (pending && (!pending.pageId || pending.pageId === state.activePageId)) {
        const box = document.createElement('button');
        box.type = 'button';
        box.dataset.action = 'cancel';
        box.title = '点击取消生成';
        box.className = 'group w-24 shrink-0 flex flex-col items-center gap-0.5 focus:outline-none';
        const th = document.createElement('div');
        th.className = 'relative w-full h-12 rounded-md border-2 border-dashed border-violet-300 bg-violet-50/60 group-hover:border-red-300 group-hover:bg-red-50/60 flex items-center justify-center transition';
        th.innerHTML = '<svg class="w-4 h-4 text-violet-500 animate-spin group-hover:opacity-30" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" stroke-opacity="0.25"/><path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>' +
          '<svg class="absolute w-3.5 h-3.5 text-red-500 opacity-0 group-hover:opacity-100" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>';
        const nm = document.createElement('div');
        nm.className = 'w-full text-[10px] text-center truncate text-violet-500 group-hover:text-red-500';
        nm.textContent = '生成中…';
        box.appendChild(th);
        box.appendChild(nm);
        wrap.appendChild(box);
      }

      // 4) 加号占位（最右侧）：新增空白子页面（AI 生成入口已移至底部工具栏）
      const add = document.createElement('button');
      add.type = 'button';
      add.dataset.action = 'add';
      add.title = '新增子页面（空白，沿用当前画布尺寸）';
      add.className = 'group w-24 shrink-0 flex flex-col items-center gap-0.5 focus:outline-none';
      const addTh = document.createElement('div');
      addTh.className = 'w-full h-12 rounded-md border-2 border-dashed border-gray-300 bg-gray-50/60 group-hover:border-blue-400 flex items-center justify-center transition';
      addTh.innerHTML = '<svg class="w-4 h-4 text-gray-400 group-hover:text-blue-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
      const addNm = document.createElement('div');
      addNm.className = 'w-full text-[10px] text-center truncate text-gray-400 group-hover:text-blue-500';
      addNm.textContent = '新增子页面';
      add.appendChild(addTh);
      add.appendChild(addNm);
      wrap.appendChild(add);
    }

    // —— UI 图查看模式：画布切换为图片展示 ——

    function showUiImage(img) {
      if (!img || !dom.uiImageViewer) return;
      state.activeUiImageId = img.id;
      hideUiCompare(true); // 互斥：关掉对比模式
      dom.uiImageViewerImg.src = img.url;
      dom.uiImageViewer.classList.remove('hidden');
      renderPagesStrip();
    }

    function hideUiImage() {
      if (!state.activeUiImageId) return;
      state.activeUiImageId = null;
      if (dom.uiImageViewer) dom.uiImageViewer.classList.add('hidden');
      if (dom.uiImageViewerImg) dom.uiImageViewerImg.src = '';
      hideUiCompare(true);
      renderPagesStrip();
    }

    function getActiveUiImage() {
      return state.uiImages.find((m) => m.id === state.activeUiImageId) || null;
    }

    // —— 大图查看器操作：下载 / 导入画布 / 编辑 / 对比 / 删除 ——

    function downloadActiveUiImage() {
      const img = getActiveUiImage();
      if (!img) return;
      const a = document.createElement('a');
      a.href = img.url;
      const safe = String(img.label || 'ui-image').replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 40);
      a.download = `${safe || 'ui-image'}${img.url && img.url.match(/\.(png|jpe?g|webp)$/i) ? '' : '.png'}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast('已开始下载', 'success');
    }

    function importActiveUiImage() {
      const img = getActiveUiImage();
      if (!img) return;
      const page = getActivePage();
      if (!page) return;
      // 作为图片组件插入当前页面（画布中心，按图片宽高比给默认尺寸）
      const el = createComponentElement('image');
      el.src = img.url;
      el.name = img.label ? `导入：${img.label}`.slice(0, 30) : '导入 UI 图';
      const w = 320;
      const ratio = img.ratio && img.ratio > 0 ? img.ratio : (page.canvasW / page.canvasH);
      el.x = Math.round((page.canvasW - w) / 2);
      el.y = Math.round((page.canvasH - w / ratio) / 2);
      el.w = w;
      el.h = Math.round(w / ratio);
      state.elements.push(el);
      syncActivePage();
      pushHistory();
      hideUiImage();
      renderAll();
      showToast('已作为图片组件导入当前页面', 'success');
    }

    function editActiveUiImage() {
      const img = getActiveUiImage();
      if (!img) return;
      if (window.parent === window) { showToast('需在画布节点对话框内使用', 'error'); return; }
      postToHost('protocraft:request-image-edit', {
        image: img.url, // http URL：父端直接作为表单初始图
        pageId: state.activePageId,
        pageName: img.label || 'UI 图',
        w: 0,
        h: 0,
      });
      hideUiImage();
    }

    function deleteActiveUiImage() {
      const img = getActiveUiImage();
      if (!img) return;
      // 本地乐观删除；父端更新 data.uiImages 后会推回同步
      state.uiImages = state.uiImages.filter((m) => m.id !== img.id);
      hideUiImage();
      renderPagesStrip();
      postToHost('protocraft:delete-ui-image', { id: img.id });
      showToast('已删除', 'success');
    }

    // 缩略图角标刷新：有原提示词 → 请求父端直接重跑；否则退化打开编辑表单
    function regenerateUiImage(id) {
      const img = state.uiImages.find((m) => m.id === id);
      if (!img) return;
      if (window.parent === window) { showToast('需在画布节点对话框内使用', 'error'); return; }
      if (state.uiGenPending && !state.uiGenPending.error) { showToast('已有生成任务进行中', 'error'); return; }
      if (img.prompt) {
        postToHost('protocraft:request-regenerate-ui-image', { id: img.id });
        showToast('正在重新生成…', 'info');
      } else {
        postToHost('protocraft:request-image-edit', {
          image: img.sourceUrl || img.url,
          pageId: state.activePageId,
          pageName: img.label || 'UI 图',
          w: 0,
          h: 0,
        });
      }
    }

    // —— 渲染前后对比滑条（CSS clip-path 分割，拖动分界线） ——

    function setCompareRatio(pct) {
      if (!dom.compareAfterImg || !dom.compareDivider) return;
      const p = clamp(pct, 0.02, 0.98);
      dom.compareDivider.style.left = `${p * 100}%`;
      dom.compareAfterImg.style.clipPath = `inset(0 ${100 - p * 100}% 0 0)`;
    }

    function fitCompareFrame(img) {
      if (!dom.compareFrame || !dom.compareStage) return;
      const stageRect = dom.compareStage.getBoundingClientRect();
      const availW = Math.max(120, stageRect.width - 24);
      const availH = Math.max(90, stageRect.height - 24);
      // 以两张图中较大的宽高为基准，等比缩进舞台（保持内容完整可见）
      const ratio = img.ratio || 16 / 9;
      let w = availW;
      let h = w / ratio;
      if (h > availH) { h = availH; w = h * ratio; }
      dom.compareFrame.style.width = `${Math.round(w)}px`;
      dom.compareFrame.style.height = `${Math.round(h)}px`;
    }

    function showUiCompare(img) {
      if (!img || !dom.compareViewer) return;
      if (!img.sourceUrl) { showToast('该图没有记录源原型图', 'error'); return; }
      state.activeUiImageId = img.id;
      // 互斥：关掉普通查看模式
      if (dom.uiImageViewer) dom.uiImageViewer.classList.add('hidden');
      if (dom.uiImageViewerImg) dom.uiImageViewerImg.src = '';
      const applySizes = () => {
        const natW = dom.compareBeforeImg.naturalWidth || 16;
        const natH = dom.compareBeforeImg.naturalHeight || 9;
        fitCompareFrame({ ratio: natW / natH });
        setCompareRatio(0.5);
      };
      dom.compareBeforeImg.addEventListener('load', applySizes, { once: true });
      dom.compareBeforeImg.src = img.sourceUrl;
      dom.compareAfterImg.src = img.url;
      if (dom.compareOpen) dom.compareOpen.href = img.url;
      dom.compareViewer.classList.remove('hidden');
      renderPagesStrip();
    }

    function hideUiCompare(skipStrip) {
      if (!dom.compareViewer) return;
      dom.compareViewer.classList.add('hidden');
      if (dom.compareBeforeImg) dom.compareBeforeImg.src = '';
      if (dom.compareAfterImg) dom.compareAfterImg.src = '';
      if (!skipStrip) renderPagesStrip();
    }

    function bindCompareEvents() {
      if (!dom.compareStage || !dom.compareFrame) return;
      let dragging = false;
      const applyPointer = (e) => {
        const rect = dom.compareFrame.getBoundingClientRect();
        if (!rect.width) return;
        setCompareRatio((e.clientX - rect.left) / rect.width);
      };
      dom.compareStage.addEventListener('pointerdown', (e) => {
        dragging = true;
        dom.compareStage.setPointerCapture(e.pointerId);
        applyPointer(e);
      });
      dom.compareStage.addEventListener('pointermove', (e) => {
        if (dragging) applyPointer(e);
      });
      const stop = () => { dragging = false; };
      dom.compareStage.addEventListener('pointerup', stop);
      dom.compareStage.addEventListener('pointercancel', stop);
      if (dom.compareClose) dom.compareClose.addEventListener('click', () => hideUiCompare());
    }

    // —— 加号：导出当前活动页原型图 → 请求宿主打开图片编辑表单 ——

    // 简化压缩当前页面 JSON，作为生成 UI 图的默认提示词骨架
    // （元素只留 类型/坐标/尺寸/文本/说明/填充色，短键名 + 紧凑序列化，超长逐个裁元素）
    function buildPageJsonPrompt(page) {
      const simplifyEl = (el) => {
        const o = { t: el.type, x: Math.round(el.x), y: Math.round(el.y), w: Math.round(el.w), h: Math.round(el.h) };
        if (el.text) o.txt = String(el.text).slice(0, 30);
        if (el.description) o.desc = String(el.description).slice(0, 40);
        if (typeof el.fill === 'string' && el.fill.startsWith('#') && el.fill !== 'transparent') o.fill = el.fill;
        if (el.type === 'polygon' && Array.isArray(el.points)) o.pts = el.points.length;
        return o;
      };
      const data = {
        page: String(page.name || '').slice(0, 30),
        canvas: [page.canvasW, page.canvasH],
        elements: (page.elements || []).filter(el => el.visible !== false).map(simplifyEl)
      };
      let json = JSON.stringify(data);
      while (json.length > 3000 && data.elements.length > 10) {
        data.elements.pop();
        json = JSON.stringify(data);
      }
      if (json.length > 3000) json = json.slice(0, 3000) + '…';
      // '<' 会被表单富文本按 HTML 解析，替换为近似字符
      json = json.replace(/</g, '‹');
      return `当前 UI 原型页面结构（JSON：t=类型 txt=文本 desc=说明，坐标为像素）：\n${json}\n请参考此原型布局与元素语义，生成高质量的 UI 设计图。`;
    }

    // —— 生成 UI 图选项弹窗：是否带 UI 标注 / 是否导入详细布局信息 ——
    function openGenOptsDialog() {
      if (!dom.modalGenOpts) { requestImageEdit(); return; }
      if (dom.genOptsAnnotations) dom.genOptsAnnotations.checked = !!state.showAnnotations;
      if (dom.genOptsLayout) dom.genOptsLayout.checked = localStorage.getItem('protocraft.uiGenPromptJson') !== '0';
      dom.modalGenOpts.classList.remove('hidden');
    }

    function closeGenOptsDialog() {
      dom.modalGenOpts?.classList.add('hidden');
    }

    function confirmGenOpts() {
      const opts = {
        includeAnnotations: !!(dom.genOptsAnnotations && dom.genOptsAnnotations.checked),
        useLayout: !!(dom.genOptsLayout && dom.genOptsLayout.checked)
      };
      // 布局选择持久记忆，下次打开默认沿用
      localStorage.setItem('protocraft.uiGenPromptJson', opts.useLayout ? '1' : '0');
      closeGenOptsDialog();
      requestImageEdit(opts);
    }

    function requestImageEdit(opts) {
      const page = getActivePage();
      if (!page) { showToast('没有可用页面', 'error'); return; }
      if (window.parent === window) { showToast('需在画布节点对话框内使用', 'error'); return; }
      showToast('正在准备当前页面原型图…', 'info');
      const includeAnnotations = opts?.includeAnnotations ?? !!state.showAnnotations;
      const useLayout = opts?.useLayout ?? (localStorage.getItem('protocraft.uiGenPromptJson') !== '0');
      // 快照是否携带 UI 标注徽章：弹窗选择 > 画布当前显示设置兜底，
      // 与用户所见一致：开着标注时生成图也带徽章，关掉则出干净线框
      renderPageToDataUrl(page, 2, includeAnnotations).then((dataUrl) => {
        postToHost('protocraft:request-image-edit', {
          image: dataUrl,
          pageId: page.id,
          pageName: page.name,
          w: page.canvasW,
          h: page.canvasH,
          prompt: useLayout ? buildPageJsonPrompt(page) : ''
        });
      }).catch((e) => {
        console.error('export prototype failed:', e);
        showToast('原型图导出失败：' + (e?.message || e), 'error');
      });
    }

    /* ======================================================================
       13.4 文生 UI：需求描述 → 宿主文生UI agent → 布局 JSON 应用到当前页
       （结果 schema 与参考图 AI 识别同款，复用 applyUiAnalysisToPage 落组件；
        入口在底部工具栏「AI 生成」菜单，绑定在 12-toolbar.js；
        生成期间缩略图条显示占位子页面：点击取消（软取消，晚到结果丢弃），
        失败保留占位可重试（用原描述重跑）或 ✕ 移除，见 renderPagesStrip 3.5 段）
       ====================================================================== */

    function openTextUiDialog() {
      if (!dom.modalTextUi) { showToast('文生 UI 入口不可用', 'error'); return; }
      dom.modalTextUi.classList.remove('hidden');
      setTimeout(() => dom.textUiInput?.focus(), 0);
    }

    function closeTextUiDialog() {
      dom.modalTextUi?.classList.add('hidden');
    }

    function confirmTextUi() {
      const text = (dom.textUiInput?.value || '').trim();
      if (!text) { showToast('请先输入界面需求描述', 'error'); dom.textUiInput?.focus(); return; }
      closeTextUiDialog();
      runTextToUi(text);
    }

    // 移除文生 UI 占位子页面（取消 / dismiss 时用）：连同 pending 状态一起清掉
    function removeTextUiChildPage() {
      const p = state.textUiPending;
      if (!p) return;
      if (p.childId) {
        const i = state.pages.findIndex(pg => pg.id === p.childId);
        if (i >= 0) {
          const removed = state.pages.splice(i, 1)[0];
          // 防御：万一当前就停在该占位子页上（理论上不会），退回父页
          if (removed && removed.id === state.activePageId) {
            const parent = state.pages.find(pg => pg.id === removed.parentId) || state.pages[0];
            if (parent) { loadPageIntoState(parent); fitCanvasToScreen(); }
          }
        }
      }
      state.textUiPending = null;
      renderPagesStrip();
    }

    async function runTextToUi(text) {
      const page = getActivePage();
      if (!page) { showToast('没有可用页面', 'error'); return; }
      if (window.parent === window) { showToast('需在画布节点对话框内使用', 'error'); return; }
      if (state.textUiPending && !state.textUiPending.error) { showToast('文生 UI 生成中，请稍候…', 'error'); return; }
      syncActivePage();
      // 创建（或失败重试时复用）占位子页面：AI 结果写入该子页面，不覆盖当前页内容
      let child = null;
      if (state.textUiPending && state.textUiPending.error) {
        child = state.pages.find(p => p.id === state.textUiPending.childId);
      }
      if (!child) {
        child = {
          id: uid(),
          name: '文生 UI 中…',
          parentId: page.id,
          canvasW: page.canvasW,
          canvasH: page.canvasH,
          canvasBg: page.canvasBg,
          ratioPreset: page.ratioPreset,
          elements: []
        };
        state.pages.push(child);
      } else {
        child.name = '文生 UI 中…';
      }
      const pending = { parentId: page.id, childId: child.id, text, startedAt: Date.now() };
      state.textUiPending = pending;
      renderPagesStrip(); // 缩略图条立即出现「文生 UI 中…」占位子页面卡
      showToast('AI 正在生成子页面布局…', 'info');
      let res;
      try {
        res = await requestTextToUi(page.id, text, page.canvasW, page.canvasH);
      } catch (err) {
        console.error('text to ui failed:', err);
        res = { ok: false, error: '文生 UI 请求异常：' + (err?.message || err) };
      }
      if (state.textUiPending !== pending) return; // 占位已被取消或被新任务替代：丢弃晚到结果
      if (!res.ok) {
        state.textUiPending = { ...pending, error: res.error || '文生 UI 失败' };
        child.name = '文生失败';
        renderPagesStrip(); // 占位卡转失败态，供重试/移除
        showToast(res.error || '文生 UI 失败，请稍后重试', 'error');
        return;
      }
      state.textUiPending = null;
      const title = res.data && res.data.title ? String(res.data.title).trim().slice(0, 24) : '';
      child.name = title || '文生页面';
      // AI 布局 JSON 落成子页面组件（当前页内容不动；pushHistory 可撤销；
      // 无参考图时坐标按画布像素 1:1 直用）
      applyUiAnalysisToPage(child.id, res.data);
      renderPagesStrip();
      // 直接进入新子页面查看成果（strip 左端会出现「← 父页」返回卡）
      switchPage(child.id);
    }

    function bindStripEvents() {
      if (dom.stripItems) {
        dom.stripItems.addEventListener('click', (e) => {
          // 刷新图标（嵌在 AI 图缩略图按钮内，优先拦截，避免触发查看模式）
          const refreshBtn = e.target.closest('button[data-refresh]');
          if (refreshBtn) {
            e.stopPropagation();
            regenerateUiImage(refreshBtn.dataset.refresh);
            return;
          }
          const btn = e.target.closest('button');
          if (!btn) return;
          if (btn.dataset.action === 'add') { addChildPage(); return; }
          if (btn.dataset.action === 'proto') {
            // 原型子页面：回到当前页画布编辑视图（退出 UI 图查看/对比模式）
            hideUiImage();
            return;
          }
          if (btn.dataset.action === 'enter-child') {
            // 进入子页面编辑（子页面即普通页面，parentId 挂在当前页下）
            switchPage(btn.dataset.childId);
            return;
          }
          if (btn.dataset.action === 'delete-child') {
            // 删除子页面（deletePage 级联删除其后代；活动页被删自动退回父页）
            deletePage(btn.dataset.childId);
            return;
          }
          if (btn.dataset.action === 'back-parent') {
            // 返回父页面
            switchPage(btn.dataset.parentId);
            return;
          }
          if (btn.dataset.action === 'cancel') {
            if (dom.modalCancelGen) dom.modalCancelGen.classList.remove('hidden');
            return;
          }
          if (btn.dataset.action === 'retry-gen') {
            // 失败占位重试：跳过生成选项弹窗，直接请求宿主弹出图生图表单
            // （预填上次提交的参考图与提示词，确认后提交重跑）
            postToHost('protocraft:retry-gen-pending');
            return;
          }
          if (btn.dataset.action === 'dismiss-gen') {
            postToHost('protocraft:dismiss-gen-pending');
            return;
          }
          if (btn.dataset.action === 'cancel-text-ui') {
            // 文生 UI 软取消：连同占位子页面一起移除，晚到的 agent 结果直接丢弃（无宿主中断句柄）
            if (state.textUiPending && !state.textUiPending.error) {
              removeTextUiChildPage();
              showToast('已取消文生 UI 生成', 'info');
            }
            return;
          }
          if (btn.dataset.action === 'retry-text-ui') {
            // 失败重试：用上次输入的需求描述直接重跑（复用同一占位子页面），不再弹输入框
            if (state.textUiPending && state.textUiPending.error) runTextToUi(state.textUiPending.text);
            return;
          }
          if (btn.dataset.action === 'dismiss-text-ui') {
            removeTextUiChildPage();
            return;
          }
          const uiId = btn.dataset.uiImageId;
          if (uiId) {
            const img = state.uiImages.find((m) => m.id === uiId);
            if (img) showUiImage(img);
            return;
          }
        });
      }
      // 大图查看器操作按钮
      if (dom.uiImageViewerClose) dom.uiImageViewerClose.addEventListener('click', hideUiImage);
      if (dom.uiImageViewerDownload) dom.uiImageViewerDownload.addEventListener('click', downloadActiveUiImage);
      if (dom.uiImageViewerImport) dom.uiImageViewerImport.addEventListener('click', importActiveUiImage);
      // 生成选项弹窗：确认 / 取消 / ✕ / 遮罩 / Esc
      if (dom.genOptsConfirm) dom.genOptsConfirm.addEventListener('click', confirmGenOpts);
      if (dom.genOptsCancel) dom.genOptsCancel.addEventListener('click', closeGenOptsDialog);
      if (dom.genOptsCancelX) dom.genOptsCancelX.addEventListener('click', closeGenOptsDialog);
      if (dom.modalGenOpts) {
        dom.modalGenOpts.addEventListener('pointerdown', (e) => {
          if (e.target === dom.modalGenOpts) closeGenOptsDialog();
        });
      }
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          if (dom.modalGenOpts && !dom.modalGenOpts.classList.contains('hidden')) closeGenOptsDialog();
          if (dom.modalTextUi && !dom.modalTextUi.classList.contains('hidden')) closeTextUiDialog();
        }
      });
      // 文生 UI 弹窗：确认 / 取消 / ✕ / 遮罩 / Ctrl+Enter 提交
      if (dom.textUiConfirm) dom.textUiConfirm.addEventListener('click', confirmTextUi);
      if (dom.textUiCancel) dom.textUiCancel.addEventListener('click', closeTextUiDialog);
      if (dom.textUiCancelX) dom.textUiCancelX.addEventListener('click', closeTextUiDialog);
      if (dom.modalTextUi) {
        dom.modalTextUi.addEventListener('pointerdown', (e) => {
          if (e.target === dom.modalTextUi) closeTextUiDialog();
        });
      }
      if (dom.textUiInput) {
        dom.textUiInput.addEventListener('keydown', (e) => {
          e.stopPropagation(); // 阻断穿透到画布全局快捷键（10-events.js 无输入框守卫）
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) confirmTextUi();
          else if (e.key === 'Escape') closeTextUiDialog(); // 已 stopPropagation，需自行关闭
        });
      }
      if (dom.uiImageViewerEdit) dom.uiImageViewerEdit.addEventListener('click', editActiveUiImage);
      if (dom.uiImageViewerDelete) dom.uiImageViewerDelete.addEventListener('click', deleteActiveUiImage);
      if (dom.uiImageViewerCompare) {
        dom.uiImageViewerCompare.addEventListener('click', () => {
          const img = getActiveUiImage();
          if (img) showUiCompare(img);
        });
      }
      // 查看器/对比层覆盖画布时，阻断 pointer/click/dblclick/wheel 冒泡到 #viewport（避免误选组件/缩放画布）
      [dom.uiImageViewer, dom.compareViewer].forEach((layer) => {
        if (!layer) return;
        ['pointerdown', 'pointermove', 'pointerup', 'click', 'dblclick', 'wheel', 'contextmenu'].forEach((ev) => {
          layer.addEventListener(ev, (e) => e.stopPropagation());
        });
      });
      // 取消生成确认弹窗
      if (dom.cancelGenDismiss) {
        dom.cancelGenDismiss.addEventListener('click', () => {
          dom.modalCancelGen.classList.add('hidden');
        });
      }
      if (dom.cancelGenConfirm) {
        dom.cancelGenConfirm.addEventListener('click', () => {
          dom.modalCancelGen.classList.add('hidden');
          postToHost('protocraft:request-cancel-generate');
          showToast('已请求取消生成', 'info');
        });
      }
      bindCompareEvents();
    }
