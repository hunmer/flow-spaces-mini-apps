/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       4. 工具函数：ID 生成、坐标转换、SVG 构建、Toast 提示
       ====================================================================== */
    function uid() {
      return 'el_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
    }

    function cloneDeep(obj) {
      return JSON.parse(JSON.stringify(obj));
    }

    function clamp(val, min, max) {
      return Math.max(min, Math.min(max, val));
    }

    function escapeXml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function createSvgEl(tag, attrs = {}) {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) el.setAttribute(k, String(v));
      }
      return el;
    }

    function clientToCanvas(clientX, clientY) {
      const rect = dom.viewport.getBoundingClientRect();
      return {
        x: (clientX - rect.left - state.panX) / state.zoom,
        y: (clientY - rect.top - state.panY) / state.zoom
      };
    }

    function canvasToViewport(cx, cy) {
      return {
        x: cx * state.zoom + state.panX,
        y: cy * state.zoom + state.panY
      };
    }

    function isInputFocused() {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    }

    function showToast(message, type = 'info') {
      const colors = {
        info: 'bg-slate-800 text-white',
        success: 'bg-emerald-600 text-white',
        warn: 'bg-amber-600 text-white',
        error: 'bg-red-600 text-white'
      };
      const toast = document.createElement('div');
      toast.className = `toast-anim px-3.5 py-1.5 rounded-full text-xs font-medium shadow-lg ${colors[type] || colors.info}`;
      toast.textContent = message;
      dom.toastContainer.appendChild(toast);
      setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.25s ease';
        setTimeout(() => toast.remove(), 260);
      }, 2000);
    }
