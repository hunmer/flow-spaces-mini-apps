/* ProtoCraft UI 原型绘制工坊 — 15. 宿主桥接（嵌入画布节点 iframe 时启用）
   postMessage 协议：
   iframe -> 父窗口:
     { type:'protocraft:ready' }                              初始化完成
     { type:'protocraft:state', payload:{project} }           工程数据自动保存（防抖）
     { type:'protocraft:exports', payload:{images:[{fileName,label,dataUrl}]} }  多页 PNG 导出完成
     { type:'protocraft:export-failed', payload:{message} }   导出失败
   父窗口 -> iframe:
     { type:'protocraft:init', project }                       打开对话框时回传已保存工程
     { type:'protocraft:request-export' }                      父窗口（节点按钮）请求导出到节点 */
    /* ======================================================================
       15.1 工程数据序列化 / 反序列化（pages 版，兼容旧单画布 JSON）
       ====================================================================== */
    function exportProjectData() {
      syncActivePage();
      return {
        app: 'ProtoCraft',
        version: 2,
        pages: state.pages.map(p => ({
          id: p.id,
          name: p.name,
          parentId: p.parentId || null,
          canvasW: p.canvasW,
          canvasH: p.canvasH,
          canvasBg: p.canvasBg,
          ratioPreset: p.ratioPreset,
          refImage: p.refImage || null,
          elements: p.elements
        })),
        activePageId: state.activePageId
      };
    }

    function importProjectData(data) {
      if (!data || typeof data !== 'object') return false;
      try {
        if (Array.isArray(data.pages) && data.pages.length) {
          state.pages = data.pages.map(p => ({
            id: p.id || uid(),
            name: p.name || '未命名页面',
            parentId: p.parentId || null,
            canvasW: clamp(Number(p.canvasW) || 1280, 160, 4096),
            canvasH: clamp(Number(p.canvasH) || 720, 160, 4096),
            canvasBg: p.canvasBg || '#FFFFFF',
            ratioPreset: p.ratioPreset || 'custom',
            refImage: (p.refImage && typeof p.refImage === 'object') ? {
              url: String(p.refImage.url || ''),
              name: String(p.refImage.name || ''),
              w: Number(p.refImage.w) || 0,
              h: Number(p.refImage.h) || 0
            } : null,
            elements: Array.isArray(p.elements) ? p.elements : []
          }));
          const active = state.pages.find(p => p.id === data.activePageId) || state.pages[0];
          loadPageIntoState(active);
        } else if (Array.isArray(data.elements)) {
          // 兼容 v1 单画布工程
          state.pages = [{
            id: uid(),
            name: data.pageName || '页面 1',
            canvasW: clamp(Number(data.canvasW) || 1280, 160, 4096),
            canvasH: clamp(Number(data.canvasH) || 720, 160, 4096),
            canvasBg: data.canvasBg || '#FFFFFF',
            ratioPreset: data.ratioPreset || 'custom',
            elements: data.elements
          }];
          loadPageIntoState(state.pages[0]);
        } else {
          return false;
        }
        state.selectedIds = [];
        fitCanvasToScreen();
        pushHistory();
        renderAll();
        return true;
      } catch (err) {
        console.error('导入工程数据失败:', err);
        return false;
      }
    }

    /* ======================================================================
       15.2 任意页面 -> PNG dataUrl（离屏 SVG 渲染，不依赖当前画布 DOM）
       ====================================================================== */
    function buildPageSvgString(page, includeAnnotations) {
      const svg = createSvgEl('svg', {
        xmlns: SVG_NS,
        width: page.canvasW,
        height: page.canvasH,
        viewBox: `0 0 ${page.canvasW} ${page.canvasH}`
      });
      const bgRect = createSvgEl('rect', {
        x: 0, y: 0, width: page.canvasW, height: page.canvasH, fill: page.canvasBg || '#FFFFFF'
      });
      svg.appendChild(bgRect);
      const gEls = createSvgEl('g', { id: 'layer-elements' });
      for (const el of page.elements) {
        const node = renderElementToSvg(el);
        if (node) gEls.appendChild(node);
      }
      svg.appendChild(gEls);
      if (includeAnnotations) {
        const gAnn = createSvgEl('g', { id: 'layer-annotations' });
        for (const el of page.elements) {
          const ann = renderAnnotationToSvg(el);
          if (ann) gAnn.appendChild(ann);
        }
        svg.appendChild(gAnn);
      }
      return new XMLSerializer().serializeToString(svg);
    }

    function renderPageToDataUrl(page, scale, includeAnnotations) {
      return new Promise((resolve, reject) => {
        try {
          const svgStr = buildPageSvgString(page, includeAnnotations);
          const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const img = new Image();
          img.onload = () => {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = Math.max(1, Math.round(page.canvasW * scale));
              canvas.height = Math.max(1, Math.round(page.canvasH * scale));
              const ctx = canvas.getContext('2d');
              ctx.scale(scale, scale);
              ctx.fillStyle = page.canvasBg || '#FFFFFF';
              ctx.fillRect(0, 0, page.canvasW, page.canvasH);
              ctx.drawImage(img, 0, 0, page.canvasW, page.canvasH);
              URL.revokeObjectURL(url);
              resolve(canvas.toDataURL('image/png'));
            } catch (err) {
              URL.revokeObjectURL(url);
              reject(err);
            }
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('SVG 图像加载失败'));
          };
          img.src = url;
        } catch (err) {
          reject(err);
        }
      });
    }

    async function exportPagesToDataUrls(scale, includeAnnotations) {
      syncActivePage();
      const results = [];
      for (let i = 0; i < state.pages.length; i++) {
        const page = state.pages[i];
        const dataUrl = await renderPageToDataUrl(page, scale, includeAnnotations);
        const safeName = (page.name || `page-${i + 1}`).replace(/[\\/:*?"<>|\s]+/g, '_');
        results.push({
          fileName: `ui-prototype-${i + 1}-${safeName}-${page.canvasW}x${page.canvasH}.png`,
          label: page.name || `页面 ${i + 1}`,
          dataUrl
        });
      }
      return results;
    }

    /* ======================================================================
       15.3 宿主通信与事件绑定
       ====================================================================== */
    const HOST_TARGET = (window.parent !== window) ? window.parent : null;

    function postToHost(type, payload = {}) {
      if (HOST_TARGET) HOST_TARGET.postMessage({ type, payload }, '*');
    }

    // 工程数据自动保存（防抖 500ms；由 pushHistory 触发）
    let stateNotifyTimer = null;
    function notifyStateChange() {
      if (!HOST_TARGET) return;
      if (stateNotifyTimer) clearTimeout(stateNotifyTimer);
      stateNotifyTimer = setTimeout(() => {
        stateNotifyTimer = null;
        postToHost('protocraft:state', { project: exportProjectData() });
      }, 500);
    }

    let exportingToNode = false;
    async function runExportToNode() {
      if (exportingToNode) return;
      const scale = Number(dom.nodeExportScale.value) || 2;
      const includeAnnotations = !!dom.nodeExportIncludeAnnotations.checked;
      exportingToNode = true;
      showToast(`正在导出 ${state.pages.length} 个页面…`);
      try {
        const images = await exportPagesToDataUrls(scale, includeAnnotations);
        postToHost('protocraft:exports', { images, scale, includeAnnotations });
        showToast(`已导出 ${images.length} 张图片到节点`, 'success');
      } catch (err) {
        console.error('导出到节点失败:', err);
        postToHost('protocraft:export-failed', { message: String(err && err.message || err) });
        showToast('导出到节点失败，请重试', 'error');
      } finally {
        exportingToNode = false;
      }
    }

    function openExportNodeModal() {
      if (!HOST_TARGET) {
        showToast('当前未嵌入画布节点，无法导出到节点', 'error');
        return;
      }
      dom.modalExportNode.classList.remove('hidden');
    }

    /* ======================================================================
       15.2 参考图链路：上传走宿主（存到节点资产），AI 识别走宿主 BBox agent；
            文生 UI 链路：需求描述走宿主文生UI agent，返回同款布局 JSON
       iframe → 父: protocraft:request-ref-image-upload {requestId, dataUrl, fileName}
                 protocraft:request-ui-analyze {requestId, pageId, imageUrl}
                 protocraft:request-text-to-ui {requestId, pageId, text, canvasW, canvasH}
       父 → iframe: protocraft:ref-image-uploaded {requestId, ok, url|error}
                   protocraft:ui-analysis {requestId, pageId, ok, data|error}
                   protocraft:text-ui-result {requestId, pageId, ok, data|error}
       ====================================================================== */
    const hostRequestPending = new Map(); // requestId → { resolve, timer }
    let hostRequestSeq = 0;

    function waitForHostReply(requestId, timeoutMs, failMsg) {
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (hostRequestPending.has(requestId)) {
            hostRequestPending.delete(requestId);
            resolve({ ok: false, error: failMsg });
          }
        }, timeoutMs);
        hostRequestPending.set(requestId, { resolve, timer });
      });
    }

    function settleHostReply(requestId, payload) {
      const entry = hostRequestPending.get(requestId);
      if (!entry) return false;
      clearTimeout(entry.timer);
      hostRequestPending.delete(requestId);
      entry.resolve(payload || { ok: false, error: '宿主返回了空结果' });
      return true;
    }

    /* 上传参考图到宿主资产，返回 { ok, url } */
    function requestRefImageUpload(dataUrl, fileName) {
      if (!HOST_TARGET) return Promise.resolve({ ok: false, error: '当前未嵌入画布节点，无法上传参考图' });
      const requestId = `refup-${++hostRequestSeq}-${Date.now()}`;
      postToHost('protocraft:request-ref-image-upload', { requestId, dataUrl, fileName });
      return waitForHostReply(requestId, 90000, '上传参考图超时，请重试');
    }

    /* 请求宿主用 BBox agent 识别参考图，返回 { ok, data }（data = {title, elements[]}） */
    function requestUiAnalyze(pageId, imageUrl) {
      if (!HOST_TARGET) return Promise.resolve({ ok: false, error: '当前未嵌入画布节点，无法调用 AI 识别' });
      const requestId = `uian-${++hostRequestSeq}-${Date.now()}`;
      postToHost('protocraft:request-ui-analyze', { requestId, pageId, imageUrl });
      return waitForHostReply(requestId, 300000, 'AI 识别超时，请稍后重试');
    }

    /* 请求宿主用文生UI agent 生成布局，返回 { ok, data }（data = {title, elements[]}，schema 同 ui-analyze） */
    function requestTextToUi(pageId, text, canvasW, canvasH) {
      if (!HOST_TARGET) return Promise.resolve({ ok: false, error: '当前未嵌入画布节点，无法调用文生 UI' });
      const requestId = `uitu-${++hostRequestSeq}-${Date.now()}`;
      postToHost('protocraft:request-text-to-ui', { requestId, pageId, text, canvasW, canvasH });
      return waitForHostReply(requestId, 300000, '文生 UI 超时，请稍后重试');
    }

    function bindHostBridgeEvents() {
      // 导出弹窗按钮
      if (dom.btnExportNode) dom.btnExportNode.addEventListener('click', openExportNodeModal);
      if (dom.cancelExportNode) dom.cancelExportNode.addEventListener('click', () => dom.modalExportNode.classList.add('hidden'));
      if (dom.confirmExportNode) dom.confirmExportNode.addEventListener('click', () => {
        dom.modalExportNode.classList.add('hidden');
        runExportToNode();
      });

      // 接收父窗口消息（信封格式 { type, payload }）
      window.addEventListener('message', (e) => {
        const msg = e.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'protocraft:init') {
          const project = msg.payload?.project;
          // 宿主同步 AI UI 图列表 + 生成任务状态（缩略图条展示）
          state.uiImages = Array.isArray(msg.payload?.uiImages) ? msg.payload.uiImages : [];
          state.uiGenPending = msg.payload?.pending || null;
          renderPagesStrip();
          if (project && importProjectData(project)) {
            showToast('已恢复上次编辑的原型工程', 'success');
          }
        } else if (msg.type === 'protocraft:ui-images') {
          // 宿主侧 uiImages / 生成任务状态变化（生成完成时追加新图）
          state.uiImages = Array.isArray(msg.payload?.images) ? msg.payload.images : state.uiImages;
          state.uiGenPending = msg.payload?.pending || null;
          renderPagesStrip();
          if (!state.uiGenPending && msg.payload?.justFinished) {
            showToast('UI 图生成完成，点击缩略图查看', 'success');
          }
        } else if (msg.type === 'protocraft:request-export') {
          openExportNodeModal();
        } else if (msg.type === 'protocraft:ref-image-uploaded') {
          settleHostReply(msg.payload?.requestId, msg.payload ? { ok: !!msg.payload.ok, url: msg.payload.url, error: msg.payload.error } : null);
        } else if (msg.type === 'protocraft:ui-analysis') {
          const handled = settleHostReply(msg.payload?.requestId, msg.payload ? { ok: !!msg.payload.ok, data: msg.payload.data, error: msg.payload.error } : null);
          if (!handled && typeof window.__protoCraftUiAnalysisFallback === 'function') {
            window.__protoCraftUiAnalysisFallback(msg.payload); // 未走 Promise 通道时的兜底路由
          }
        } else if (msg.type === 'protocraft:text-ui-result') {
          settleHostReply(msg.payload?.requestId, msg.payload ? { ok: !!msg.payload.ok, data: msg.payload.data, error: msg.payload.error } : null);
        }
      });
    }

    function notifyReady() {
      postToHost('protocraft:ready');
    }
