/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       20. 导出 PNG（JSON 工程导入/导出按钮已移除；工程数据仍经
           15-host-bridge.js 的 exportProjectData/importProjectData 持久化）
       ====================================================================== */
    function exportCanvasToPng(includeAnnotations, scale = 2) {
      try {
        const cloneSvg = dom.artboardSvg.cloneNode(true);
        cloneSvg.setAttribute('xmlns', SVG_NS);
        cloneSvg.setAttribute('width', state.canvasW);
        cloneSvg.setAttribute('height', state.canvasH);
        cloneSvg.setAttribute('viewBox', `0 0 ${state.canvasW} ${state.canvasH}`);

        // 背景矩形插入最底层
        const bgRect = createSvgEl('rect', {
          x: 0, y: 0, width: state.canvasW, height: state.canvasH, fill: state.canvasBg
        });
        cloneSvg.insertBefore(bgRect, cloneSvg.firstChild);

        if (!includeAnnotations) {
          const annLayer = cloneSvg.querySelector('#layer-annotations');
          if (annLayer) annLayer.remove();
        }

        const serializer = new XMLSerializer();
        const svgStr = serializer.serializeToString(cloneSvg);
        const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);

        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = state.canvasW * scale;
          canvas.height = state.canvasH * scale;
          const ctx = canvas.getContext('2d');
          ctx.scale(scale, scale);
          ctx.fillStyle = state.canvasBg;
          ctx.fillRect(0, 0, state.canvasW, state.canvasH);
          ctx.drawImage(img, 0, 0, state.canvasW, state.canvasH);
          URL.revokeObjectURL(url);

          const link = document.createElement('a');
          link.download = `ui-prototype-${state.canvasW}x${state.canvasH}.png`;
          link.href = canvas.toDataURL('image/png');
          link.click();
          showToast('PNG 图片已开始下载', 'success');
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          showToast('导出 PNG 失败，请重试', 'error');
        };
        img.src = url;
      } catch (err) {
        console.error(err);
        showToast('导出 PNG 出现异常', 'error');
      }
    }

