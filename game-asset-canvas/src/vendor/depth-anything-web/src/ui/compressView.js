import {
  createCompressClient,
  getSupportedFormats,
} from '../engine/compressClient.js';

const IMAGE_EXT = /\.(png|jpe?g|webp|bmp|gif|avif)$/i;

const DEFAULTS = {
  format: 'webp',
  quality: 80,
  scale: 100,
  maxDimension: 0,
  effort: 3,
};

const ICONS = {
  upload: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  replace: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  download: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  slider: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 3 12 9 6"/><polyline points="15 6 21 12 15 18"/></svg>`,
};

function isImageFile(file) {
  if (!file) return false;
  if (file.type?.startsWith('image/')) return true;
  return IMAGE_EXT.test(file.name || '');
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatSavings(origBytes, outBytes) {
  if (!origBytes || origBytes <= 0) return formatBytes(outBytes);
  const pct = ((outBytes - origBytes) / origBytes) * 100;
  const sign = pct <= 0 ? `-${Math.abs(pct).toFixed(1)}%` : `+${pct.toFixed(1)}%`;
  return `${formatBytes(origBytes)} → ${formatBytes(outBytes)} · ${sign}`;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function createCompressView(container, { showToast, onStatusChange }) {
  container.innerHTML = `
    <input class="hidden" type="file" accept="image/*" data-el="fileInput" />

    <section class="dropzone-wrap" data-el="emptyState">
      <button type="button" class="dropzone" data-el="dropzone">
        <span class="dropzone-icon">${ICONS.upload}</span>
        <span class="dropzone-label">选择或拖入图片</span>
      </button>
    </section>

    <section class="workspace hidden" data-el="workspace">
      <div class="toolbar">
        <div class="toolbar-group">
          <button type="button" class="btn" data-action="pickFile">${ICONS.replace}<span>更换文件</span></button>
          <div class="segmented" role="group">
            <button type="button" class="seg-btn is-active" data-view-mode="split">并排</button>
            <button type="button" class="seg-btn" data-view-mode="compare">对比</button>
          </div>
          <div class="segmented" role="group" data-el="formatGroup">
            <button type="button" class="seg-btn is-active" data-format="webp">WebP</button>
            <button type="button" class="seg-btn" data-format="jpeg">JPEG</button>
            <button type="button" class="seg-btn" data-format="png">PNG</button>
            <button type="button" class="seg-btn hidden" data-format="avif" data-el="avifBtn">AVIF</button>
          </div>
        </div>
        <div class="toolbar-group">
          <span class="metric-pill hidden" data-el="savingsPill"></span>
          <button type="button" class="btn btn-primary" data-el="downloadBtn" disabled>${ICONS.download}<span>下载</span></button>
        </div>
      </div>

      <div class="params-bar">
        <label class="param-item param-item-range">
          <span class="param-label">质量</span>
          <input class="param-slider" type="range" min="1" max="100" step="1" value="80" data-cparam="quality" />
          <span class="param-val" data-cparam-val="quality">80</span>
        </label>
        <label class="param-item param-item-range">
          <span class="param-label">缩放</span>
          <input class="param-slider" type="range" min="10" max="100" step="1" value="100" data-cparam="scale" />
          <span class="param-val" data-cparam-val="scale">100%</span>
        </label>
        <label class="param-item param-item-select">
          <span class="param-label">最大边</span>
          <select class="param-select" data-el="maxDimSelect">
            <option value="0" selected>原尺寸</option>
            <option value="1920">1920</option>
            <option value="1280">1280</option>
            <option value="800">800</option>
          </select>
        </label>
        <label class="param-item param-item-range">
          <span class="param-label">强度</span>
          <input class="param-slider" type="range" min="1" max="6" step="1" value="3" data-cparam="effort" />
          <span class="param-val" data-cparam-val="effort">3</span>
        </label>
        <button type="button" class="btn btn-compact" data-action="resetParams">重置</button>
      </div>

      <div class="viewport">
        <div class="split-grid" data-el="splitView">
          <div class="media-card">
            <div class="media-card-head">
              <span>原图</span>
              <span class="media-dim" data-el="srcMeta"></span>
            </div>
            <div class="media-card-body">
              <img class="media-el" data-el="srcImg" alt="" />
            </div>
          </div>
          <div class="media-card">
            <div class="media-card-head">
              <span>压缩结果</span>
              <span class="media-dim" data-el="outMeta"></span>
            </div>
            <div class="media-card-body">
              <img class="media-el hidden" data-el="outImg" alt="" />
              <div class="busy-overlay hidden" data-el="busyOverlay">
                <div class="busy-pill"><span class="spinner"></span><span>压缩中...</span></div>
              </div>
            </div>
          </div>
        </div>

        <div class="compare-card hidden" data-el="compareView">
          <div class="compare-stage" data-el="compareStage">
            <img class="compare-img" data-el="compareOrigImg" alt="" />
            <img class="compare-canvas" data-el="compareOutImg" alt="" />
            <div class="compare-divider">
              <div class="compare-handle">${ICONS.slider}</div>
            </div>
            <span class="compare-tag compare-tag-left">原图</span>
            <span class="compare-tag compare-tag-right">压缩结果</span>
          </div>
          <div class="busy-overlay hidden" data-el="compareBusy">
            <div class="busy-pill"><span class="spinner"></span><span>压缩中...</span></div>
          </div>
        </div>
      </div>
    </section>
  `;

  const el = (name) => container.querySelector(`[data-el="${name}"]`);

  const refs = {
    fileInput: el('fileInput'),
    emptyState: el('emptyState'),
    dropzone: el('dropzone'),
    workspace: el('workspace'),
    avifBtn: el('avifBtn'),
    savingsPill: el('savingsPill'),
    downloadBtn: el('downloadBtn'),
    maxDimSelect: el('maxDimSelect'),
    splitView: el('splitView'),
    compareView: el('compareView'),
    srcMeta: el('srcMeta'),
    outMeta: el('outMeta'),
    srcImg: el('srcImg'),
    outImg: el('outImg'),
    busyOverlay: el('busyOverlay'),
    compareStage: el('compareStage'),
    compareOrigImg: el('compareOrigImg'),
    compareOutImg: el('compareOutImg'),
    compareBusy: el('compareBusy'),
  };

  const compressClient = createCompressClient();

  const state = {
    sourceFile: null,
    srcUrl: null,
    outUrl: null,
    viewMode: 'split',
    format: DEFAULTS.format,
    quality: DEFAULTS.quality,
    scale: DEFAULTS.scale,
    maxDimension: DEFAULTS.maxDimension,
    effort: DEFAULTS.effort,
    splitPercent: 50,
    result: null,
    requestToken: 0,
    abortController: null,
    debounceTimer: null,
  };

  function getStatus() {
    return {
      status: 'ready',
      text: '本地 · 就绪',
      progress: 100,
      showProgress: false,
    };
  }

  function setBusy(busy) {
    refs.busyOverlay.classList.toggle('hidden', !busy);
    refs.compareBusy.classList.toggle('hidden', !busy);
  }

  function formatParamVal(key, val) {
    if (key === 'scale') return `${val}%`;
    return String(val);
  }

  function syncControls() {
    container.querySelectorAll('[data-view-mode]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.viewMode === state.viewMode);
    });
    container.querySelectorAll('[data-format]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.format === state.format);
    });
    container.querySelectorAll('[data-cparam]').forEach((input) => {
      const key = input.dataset.cparam;
      const val = state[key];
      input.value = String(val);
      const min = Number(input.min);
      const max = Number(input.max);
      const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
      input.style.setProperty('--pct', `${pct}%`);
    });
    container.querySelectorAll('[data-cparam-val]').forEach((span) => {
      const key = span.dataset.cparamVal;
      span.textContent = formatParamVal(key, state[key]);
    });
    refs.maxDimSelect.value = String(state.maxDimension);
    refs.downloadBtn.disabled = !state.result?.blob;
  }

  function fitCompareStage() {
    if (!state.sourceFile || state.viewMode !== 'compare') return;
    const natW = refs.compareOrigImg.naturalWidth || refs.srcImg.naturalWidth;
    const natH = refs.compareOrigImg.naturalHeight || refs.srcImg.naturalHeight;
    if (!natW || !natH) return;
    const cardRect = refs.compareView.getBoundingClientRect();
    if (!cardRect.width || !cardRect.height) return;
    const maxW = Math.max(120, cardRect.width - 32);
    const maxH = Math.max(120, cardRect.height - 32);
    const scale = Math.min(maxW / natW, maxH / natH, 1);
    refs.compareStage.style.width = `${Math.round(natW * scale)}px`;
    refs.compareStage.style.height = `${Math.round(natH * scale)}px`;
  }

  function setViewMode(mode) {
    state.viewMode = mode;
    refs.splitView.classList.toggle('hidden', mode !== 'split');
    refs.compareView.classList.toggle('hidden', mode !== 'compare');
    syncControls();
    if (mode === 'compare') {
      requestAnimationFrame(fitCompareStage);
    }
  }

  async function runCompression() {
    if (!state.sourceFile) return;
    clearTimeout(state.debounceTimer);
    state.requestToken += 1;
    const token = state.requestToken;

    if (state.abortController) {
      state.abortController.abort();
    }
    const controller = new AbortController();
    state.abortController = controller;
    setBusy(true);

    try {
      const result = await compressClient.compress(state.sourceFile, {
        format: state.format,
        quality: state.quality,
        scale: state.scale,
        maxDimension: state.maxDimension,
        effort: state.effort,
        signal: controller.signal,
      });

      if (token !== state.requestToken || controller.signal.aborted || !result?.blob) return;

      if (state.outUrl) {
        URL.revokeObjectURL(state.outUrl);
      }
      const nextUrl = URL.createObjectURL(result.blob);
      state.outUrl = nextUrl;
      state.result = result;

      refs.outImg.src = nextUrl;
      refs.outImg.classList.remove('hidden');
      refs.compareOutImg.src = nextUrl;
      refs.outMeta.textContent = `${result.width} × ${result.height} · ${formatBytes(result.size)}`;
      refs.savingsPill.textContent = formatSavings(state.sourceFile.size, result.size);
      refs.savingsPill.classList.remove('hidden');
      refs.downloadBtn.disabled = false;
      if (state.viewMode === 'compare') {
        requestAnimationFrame(fitCompareStage);
      }
    } catch (err) {
      if (token === state.requestToken && !controller.signal.aborted && err?.name !== 'AbortError') {
        showToast('图片压缩失败');
      }
    } finally {
      if (token === state.requestToken) {
        state.abortController = null;
        setBusy(false);
      }
    }
  }

  function scheduleCompression() {
    clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => {
      runCompression();
    }, 150);
  }

  function resetMedia() {
    clearTimeout(state.debounceTimer);
    state.requestToken += 1;
    if (state.abortController) {
      state.abortController.abort();
      state.abortController = null;
    }
    state.sourceFile = null;
    state.result = null;

    if (state.srcUrl) {
      URL.revokeObjectURL(state.srcUrl);
      state.srcUrl = null;
    }
    if (state.outUrl) {
      URL.revokeObjectURL(state.outUrl);
      state.outUrl = null;
    }

    refs.srcImg.onload = null;
    refs.srcImg.onerror = null;
    refs.srcImg.removeAttribute('src');
    refs.outImg.removeAttribute('src');
    refs.outImg.classList.add('hidden');
    refs.compareOrigImg.removeAttribute('src');
    refs.compareOutImg.removeAttribute('src');
    refs.srcMeta.textContent = '';
    refs.outMeta.textContent = '';
    refs.savingsPill.classList.add('hidden');
    refs.downloadBtn.disabled = true;
    setBusy(false);
  }

  function loadImageFile(file) {
    resetMedia();
    state.sourceFile = file;
    refs.emptyState.classList.add('hidden');
    refs.workspace.classList.remove('hidden');
    const token = state.requestToken;
    const url = URL.createObjectURL(file);
    state.srcUrl = url;

    refs.srcImg.onload = () => {
      if (token !== state.requestToken) return;
      refs.srcMeta.textContent = `${refs.srcImg.naturalWidth} × ${refs.srcImg.naturalHeight} · ${formatBytes(file.size)}`;
      if (state.viewMode === 'compare') {
        requestAnimationFrame(fitCompareStage);
      }
      runCompression();
    };
    refs.srcImg.onerror = () => {
      if (token !== state.requestToken) return;
      showToast('图片加载失败');
    };
    refs.srcImg.src = url;
    refs.compareOrigImg.src = url;
  }

  function handleFile(file) {
    if (!isImageFile(file)) {
      showToast('请选择图片文件');
      return;
    }
    loadImageFile(file);
  }

  refs.dropzone.addEventListener('click', () => refs.fileInput.click());

  container.querySelectorAll('[data-action="pickFile"]').forEach((btn) => {
    btn.addEventListener('click', () => refs.fileInput.click());
  });

  refs.fileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    refs.fileInput.value = '';
    if (file) handleFile(file);
  });

  container.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => setViewMode(btn.dataset.viewMode));
  });

  container.querySelectorAll('[data-format]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.format = btn.dataset.format;
      syncControls();
      runCompression();
    });
  });

  container.querySelectorAll('[data-cparam]').forEach((input) => {
    input.addEventListener('input', () => {
      const key = input.dataset.cparam;
      const raw = Math.round(Number(input.value) || 0);
      if (key === 'quality') {
        state.quality = Math.min(100, Math.max(1, raw));
      } else if (key === 'scale') {
        state.scale = Math.min(100, Math.max(10, raw));
      } else if (key === 'effort') {
        state.effort = Math.min(6, Math.max(1, raw));
      }
      syncControls();
      scheduleCompression();
    });
  });

  refs.maxDimSelect.addEventListener('change', () => {
    state.maxDimension = Number(refs.maxDimSelect.value) || 0;
    syncControls();
    runCompression();
  });

  container.querySelectorAll('[data-action="resetParams"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.quality = DEFAULTS.quality;
      state.scale = DEFAULTS.scale;
      state.maxDimension = DEFAULTS.maxDimension;
      state.effort = DEFAULTS.effort;
      syncControls();
      runCompression();
    });
  });

  refs.downloadBtn.addEventListener('click', () => {
    if (!state.result?.blob) return;
    const base = (state.sourceFile?.name || 'image').replace(/\.[^.]+$/, '') || 'image';
    const ext = state.result.ext || (state.format === 'jpeg' ? 'jpg' : state.format);
    triggerDownload(state.result.blob, `${base}-compressed.${ext}`);
  });

  let draggingSplit = false;
  function updateSplitFromClientX(clientX) {
    const rect = refs.compareStage.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    state.splitPercent = ratio * 100;
    refs.compareStage.style.setProperty('--split', `${state.splitPercent}%`);
  }

  refs.compareStage.addEventListener('pointerdown', (e) => {
    draggingSplit = true;
    refs.compareStage.setPointerCapture(e.pointerId);
    updateSplitFromClientX(e.clientX);
  });

  refs.compareStage.addEventListener('pointermove', (e) => {
    if (!draggingSplit) return;
    updateSplitFromClientX(e.clientX);
  });

  const endSplitDrag = () => {
    draggingSplit = false;
  };
  refs.compareStage.addEventListener('pointerup', endSplitDrag);
  refs.compareStage.addEventListener('pointercancel', endSplitDrag);

  const resizeObserver = new ResizeObserver(() => {
    fitCompareStage();
  });
  resizeObserver.observe(refs.compareView);

  getSupportedFormats()
    .then((formats) => {
      if (Array.isArray(formats) && formats.includes('avif')) {
        refs.avifBtn.classList.remove('hidden');
      }
    })
    .catch(() => {});

  syncControls();

  return {
    handleFile,
    getStatus,
    // 宿主编辑器桥导出：当前压缩结果 Blob；无结果返回 null
    exportBlob() {
      return state.result?.blob || null;
    },
    retryLoad() {},
    setDragOver(active) {
      if (!state.sourceFile) {
        refs.dropzone.classList.toggle('is-dragover', active);
      }
    },
    isEmpty() {
      return !state.sourceFile;
    },
    onActivate() {
      onStatusChange?.(getStatus());
      if (state.viewMode === 'compare') {
        requestAnimationFrame(fitCompareStage);
      }
    },
    dispose() {
      resizeObserver.disconnect();
      resetMedia();
      compressClient.dispose();
    },
  };
}
