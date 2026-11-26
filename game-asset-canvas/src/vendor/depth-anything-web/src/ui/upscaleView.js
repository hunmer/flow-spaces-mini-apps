import {
  UPSCALE_MODELS,
  DEFAULT_UPSCALE_MODELS,
  createUpscaleClient,
  renderUpscaleResult,
} from '../engine/upscaleClient.js';
import { canvasToPngBlob } from '../engine/depthClient.js';

const IMAGE_EXT = /\.(png|jpe?g|webp|bmp|gif|avif)$/i;

const DEFAULTS = {
  scale: 2,
  sharpen: 0,
  tileSize: 128,
};

function findModelById(modelId) {
  return UPSCALE_MODELS.find((m) => m.id === modelId) || null;
}

function getDefaultModelForScale(scale) {
  const preferred = DEFAULT_UPSCALE_MODELS?.[scale];
  if (preferred && findModelById(preferred)) return preferred;
  return UPSCALE_MODELS.find((m) => m.scale === scale)?.id || UPSCALE_MODELS[0]?.id || '';
}

const ICONS = {
  upload: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  replace: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  download: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  play: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  stop: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="1"/></svg>`,
  slider: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 3 12 9 6"/><polyline points="15 6 21 12 15 18"/></svg>`,
};

function isImageFile(file) {
  if (!file) return false;
  if (file.type?.startsWith('image/')) return true;
  return IMAGE_EXT.test(file.name || '');
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms)} ms`;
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

export function createUpscaleView(container, { showToast, onStatusChange, onModelChange }) {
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
          <div class="segmented" role="group">
            <button type="button" class="seg-btn is-active" data-scale="2">2×</button>
            <button type="button" class="seg-btn" data-scale="4">4×</button>
          </div>
        </div>
        <div class="toolbar-group">
          <span class="metric-pill hidden" data-el="metricPill"></span>
          <button type="button" class="btn" data-el="runBtn" disabled>${ICONS.play}<span>开始放大</span></button>
          <button type="button" class="btn btn-primary" data-el="downloadBtn" disabled>${ICONS.download}<span>下载 PNG</span></button>
        </div>
      </div>

      <div class="params-bar">
        <label class="param-item param-item-range">
          <span class="param-label">锐化</span>
          <input class="param-slider" type="range" min="0" max="100" step="1" value="0" data-el="sharpenInput" />
          <span class="param-val" data-el="sharpenVal">0%</span>
        </label>
        <label class="param-item param-item-select">
          <span class="param-label">分块</span>
          <select class="param-select" data-el="tileSelect">
            <option value="128" selected>128</option>
            <option value="192">192</option>
            <option value="256">256</option>
          </select>
        </label>
        <button type="button" class="btn btn-compact" data-action="resetParams">重置</button>
      </div>

      <div class="video-progress hidden" data-el="progressBar">
        <div class="progress-track">
          <div class="progress-fill" data-el="progressFill"></div>
        </div>
        <span class="progress-meta" data-el="progressText">0%</span>
      </div>

      <div class="viewport">
        <div class="split-grid" data-el="splitView">
          <div class="media-card">
            <div class="media-card-head">
              <span>原图</span>
              <span class="media-dim" data-el="srcDim"></span>
            </div>
            <div class="media-card-body">
              <img class="media-el" data-el="srcImg" alt="" />
            </div>
          </div>
          <div class="media-card">
            <div class="media-card-head">
              <span>放大结果</span>
              <span class="media-dim" data-el="outDim"></span>
            </div>
            <div class="media-card-body">
              <canvas class="media-el" data-el="outCanvas"></canvas>
              <div class="busy-overlay hidden" data-el="busyOverlay">
                <div class="busy-pill"><span class="spinner"></span><span data-el="busyText">放大中...</span></div>
              </div>
            </div>
          </div>
        </div>

        <div class="compare-card hidden" data-el="compareView">
          <div class="compare-stage" data-el="compareStage">
            <img class="compare-img" data-el="compareImg" alt="" />
            <canvas class="compare-canvas" data-el="compareCanvas"></canvas>
            <div class="compare-divider">
              <div class="compare-handle">${ICONS.slider}</div>
            </div>
            <span class="compare-tag compare-tag-left">原图</span>
            <span class="compare-tag compare-tag-right">放大结果</span>
          </div>
          <div class="busy-overlay hidden" data-el="compareBusy">
            <div class="busy-pill"><span class="spinner"></span><span data-el="compareBusyText">放大中...</span></div>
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
    metricPill: el('metricPill'),
    runBtn: el('runBtn'),
    downloadBtn: el('downloadBtn'),
    sharpenInput: el('sharpenInput'),
    sharpenVal: el('sharpenVal'),
    tileSelect: el('tileSelect'),
    progressBar: el('progressBar'),
    progressFill: el('progressFill'),
    progressText: el('progressText'),
    splitView: el('splitView'),
    compareView: el('compareView'),
    srcDim: el('srcDim'),
    outDim: el('outDim'),
    srcImg: el('srcImg'),
    outCanvas: el('outCanvas'),
    busyOverlay: el('busyOverlay'),
    busyText: el('busyText'),
    compareStage: el('compareStage'),
    compareImg: el('compareImg'),
    compareCanvas: el('compareCanvas'),
    compareBusy: el('compareBusy'),
    compareBusyText: el('compareBusyText'),
  };

  const upscaleClient = createUpscaleClient();

  const initialModelId = getDefaultModelForScale(DEFAULTS.scale);
  const initialScale = findModelById(initialModelId)?.scale || DEFAULTS.scale;

  const state = {
    hasImage: false,
    objectUrl: null,
    fileName: '',
    viewMode: 'split',
    scale: initialScale,
    modelId: initialModelId,
    lastModelByScale: {
      2: getDefaultModelForScale(2),
      4: getDefaultModelForScale(4),
    },
    loadedModelId: null,
    sharpen: DEFAULTS.sharpen,
    tileSize: DEFAULTS.tileSize,
    splitPercent: 50,
    processing: false,
    abortController: null,
    requestToken: 0,
    result: null,
    modelStatus: 'idle',
    modelProgress: 0,
    modelDevice: null,
  };

  function getStatus() {
    if (state.modelStatus === 'loading') {
      const pct = Math.max(0, Math.min(100, Math.round(state.modelProgress)));
      return {
        status: 'loading',
        text: pct > 0 ? `加载中 ${pct}%` : '加载中...',
        progress: pct,
        showProgress: true,
      };
    }
    if (state.modelStatus === 'ready') {
      const label = state.modelDevice === 'webgpu' ? 'WebGPU' : 'WASM';
      return {
        status: 'ready',
        text: `${label} · 就绪`,
        progress: 100,
        showProgress: false,
      };
    }
    if (state.modelStatus === 'error') {
      return {
        status: 'error',
        text: '加载失败',
        progress: 0,
        showProgress: false,
      };
    }
    return {
      status: 'idle',
      text: '待加载',
      progress: 0,
      showProgress: false,
    };
  }

  function emitStatus() {
    onStatusChange?.(getStatus());
  }

  function emitModelChange() {
    onModelChange?.();
  }

  function clearCanvas(canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }

  function setBusy(busy, text = '放大中...') {
    refs.busyText.textContent = text;
    refs.compareBusyText.textContent = text;
    refs.busyOverlay.classList.toggle('hidden', !busy);
    refs.compareBusy.classList.toggle('hidden', !busy);
  }

  function syncControls() {
    container.querySelectorAll('[data-view-mode]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.viewMode === state.viewMode);
    });
    container.querySelectorAll('[data-scale]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.scale) === state.scale);
      btn.disabled = state.processing;
    });
    refs.sharpenInput.value = String(state.sharpen);
    refs.sharpenInput.style.setProperty('--pct', `${state.sharpen}%`);
    refs.sharpenInput.disabled = state.processing;
    refs.sharpenVal.textContent = `${state.sharpen}%`;
    refs.tileSelect.value = String(state.tileSize);
    refs.tileSelect.disabled = state.processing;
    container.querySelectorAll('[data-action="resetParams"]').forEach((btn) => {
      btn.disabled = state.processing;
    });
    refs.runBtn.disabled = !state.hasImage;
    refs.runBtn.classList.toggle('btn-stop', state.processing);
    refs.runBtn.innerHTML = state.processing
      ? `${ICONS.stop}<span>停止</span>`
      : `${ICONS.play}<span>开始放大</span>`;
    refs.downloadBtn.disabled = !state.result || state.processing;
  }

  function fitCompareStage() {
    if (!state.hasImage || state.viewMode !== 'compare') return;
    const natW = state.result?.width || refs.compareImg.naturalWidth || refs.srcImg.naturalWidth;
    const natH = state.result?.height || refs.compareImg.naturalHeight || refs.srcImg.naturalHeight;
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

  function renderCachedResult() {
    if (!state.result) return;
    const sharpen = state.sharpen / 100;
    renderUpscaleResult(state.result, refs.outCanvas, { sharpen });
    renderUpscaleResult(state.result, refs.compareCanvas, { sharpen });
    refs.outDim.textContent = `${state.result.width} × ${state.result.height}`;
    refs.downloadBtn.disabled = state.processing;
  }

  function handleEngineProgress(info, expectedModelId) {
    if (!info) return;
    if (info.modelId && expectedModelId && info.modelId !== expectedModelId) return;
    if (info.status === 'loading') {
      state.modelStatus = 'loading';
      state.modelProgress = Number.isFinite(info.progress) ? info.progress : state.modelProgress;
      if (info.device) state.modelDevice = info.device;
      emitStatus();
      const pct = Math.max(0, Math.min(100, Math.round(state.modelProgress)));
      refs.progressBar.classList.remove('hidden');
      refs.progressFill.style.width = `${pct}%`;
      refs.progressText.textContent = pct > 0 ? `加载模型 ${pct}%` : '加载模型...';
      setBusy(true, pct > 0 ? `加载模型 ${pct}%` : '加载模型...');
    } else if (info.status === 'ready') {
      state.modelStatus = 'ready';
      state.loadedModelId = info.modelId || expectedModelId || state.modelId;
      state.modelProgress = 100;
      state.modelDevice = info.device || state.modelDevice || 'wasm';
      emitStatus();
    } else if (info.status === 'processing') {
      if (info.device) {
        state.modelStatus = 'ready';
        state.loadedModelId = info.modelId || expectedModelId || state.modelId;
        state.modelDevice = info.device;
        emitStatus();
      }
      const pct = Math.max(0, Math.min(100, Math.round(info.progress ?? 0)));
      const completed = info.completedTiles ?? 0;
      const total = info.totalTiles ?? 0;
      refs.progressBar.classList.remove('hidden');
      refs.progressFill.style.width = `${pct}%`;
      refs.progressText.textContent = total > 0
        ? `分块 ${completed} / ${total} · ${pct}%`
        : `${pct}%`;
      setBusy(true, total > 0 ? `分块 ${completed} / ${total}` : '放大中...');
    } else if (info.status === 'error') {
      state.modelStatus = 'error';
      emitStatus();
    }
  }

  async function runUpscale() {
    if (!state.hasImage || !refs.srcImg.naturalWidth) return;
    if (state.processing) {
      state.abortController?.abort();
      return;
    }

    state.requestToken += 1;
    const token = state.requestToken;
    const modelId = state.modelId;
    const scale = state.scale;
    const isModelReady = state.modelStatus === 'ready' && state.loadedModelId === modelId;
    const controller = new AbortController();
    state.abortController = controller;
    state.processing = true;
    refs.progressBar.classList.remove('hidden');
    refs.progressFill.style.width = '0%';
    refs.progressText.textContent = isModelReady ? '准备中...' : '加载模型...';
    setBusy(true, isModelReady ? '放大中...' : '加载模型...');
    syncControls();
    emitModelChange();

    try {
      const result = await upscaleClient.upscale(refs.srcImg, {
        modelId,
        scale,
        tileSize: state.tileSize,
        signal: controller.signal,
        onProgress: (info) => {
          if (token !== state.requestToken || controller.signal.aborted) return;
          handleEngineProgress(info, modelId);
        },
      });
      if (token !== state.requestToken || controller.signal.aborted || !result) return;

      state.modelStatus = 'ready';
      state.loadedModelId = result.modelId || modelId;
      state.modelDevice = result.device || state.modelDevice || 'wasm';
      emitStatus();

      state.result = result;
      renderCachedResult();
      refs.metricPill.textContent = formatDuration(result.durationMs);
      refs.metricPill.classList.remove('hidden');
      if (state.viewMode === 'compare') {
        requestAnimationFrame(fitCompareStage);
      }
    } catch (err) {
      if (token === state.requestToken && !controller.signal.aborted && err?.name !== 'AbortError') {
        if (state.modelStatus === 'loading') {
          state.modelStatus = 'error';
          emitStatus();
        }
        showToast('图片放大失败');
      }
    } finally {
      if (token === state.requestToken) {
        if (state.modelStatus === 'loading' && controller.signal.aborted) {
          state.modelStatus = state.loadedModelId === state.modelId && state.modelDevice ? 'ready' : 'idle';
          emitStatus();
        }
        state.processing = false;
        state.abortController = null;
        refs.progressBar.classList.add('hidden');
        setBusy(false);
        syncControls();
        emitModelChange();
      }
    }
  }

  function resetMedia() {
    state.requestToken += 1;
    if (state.abortController) {
      state.abortController.abort();
      state.abortController = null;
    }
    state.processing = false;
    state.hasImage = false;
    state.result = null;
    state.fileName = '';

    if (state.objectUrl) {
      URL.revokeObjectURL(state.objectUrl);
      state.objectUrl = null;
    }

    refs.srcImg.onload = null;
    refs.srcImg.onerror = null;
    refs.srcImg.removeAttribute('src');
    refs.compareImg.removeAttribute('src');
    clearCanvas(refs.outCanvas);
    clearCanvas(refs.compareCanvas);
    refs.srcDim.textContent = '';
    refs.outDim.textContent = '';
    refs.metricPill.classList.add('hidden');
    refs.progressBar.classList.add('hidden');
    refs.progressFill.style.width = '0%';
    setBusy(false);
    syncControls();
    emitModelChange();
  }

  function loadImageFile(file) {
    resetMedia();
    state.fileName = file.name || 'image';
    refs.emptyState.classList.add('hidden');
    refs.workspace.classList.remove('hidden');
    const token = state.requestToken;
    const url = URL.createObjectURL(file);
    state.objectUrl = url;

    refs.srcImg.onload = () => {
      if (token !== state.requestToken) return;
      state.hasImage = true;
      refs.srcDim.textContent = `${refs.srcImg.naturalWidth} × ${refs.srcImg.naturalHeight}`;
      syncControls();
      if (state.viewMode === 'compare') {
        requestAnimationFrame(fitCompareStage);
      }
      runUpscale();
    };
    refs.srcImg.onerror = () => {
      if (token !== state.requestToken) return;
      showToast('图片加载失败');
    };
    refs.srcImg.src = url;
    refs.compareImg.src = url;
  }

  function handleFile(file) {
    if (!isImageFile(file)) {
      showToast('请选择图片文件');
      return;
    }
    loadImageFile(file);
  }

  async function retryLoad() {
    if (state.modelStatus !== 'error' || state.processing) return;
    const modelId = state.modelId;
    const scale = state.scale;
    state.modelStatus = 'loading';
    state.modelProgress = 0;
    emitStatus();
    try {
      const res = await upscaleClient.load({ modelId, scale }, (info) => {
        if (!info || modelId !== state.modelId) return;
        if (info.modelId && info.modelId !== modelId) return;
        if (info.status === 'loading') {
          state.modelStatus = 'loading';
          state.modelProgress = Number.isFinite(info.progress) ? info.progress : state.modelProgress;
          emitStatus();
        } else if (info.status === 'ready') {
          state.modelStatus = 'ready';
          state.loadedModelId = info.modelId || modelId;
          state.modelDevice = info.device || state.modelDevice || 'wasm';
          emitStatus();
        } else if (info.status === 'error') {
          state.modelStatus = 'error';
          emitStatus();
        }
      });
      if (modelId !== state.modelId) return;
      state.modelStatus = 'ready';
      state.loadedModelId = res?.modelId || modelId;
      state.modelDevice = res?.device || state.modelDevice || 'wasm';
      emitStatus();
    } catch {
      if (modelId !== state.modelId) return;
      state.modelStatus = 'error';
      emitStatus();
      showToast('模型加载失败');
    }
  }

  function setModelId(nextModelId) {
    if (state.processing || !nextModelId) return;
    const model = findModelById(nextModelId);
    if (!model) return;
    if (model.id === state.modelId && model.scale === state.scale) return;
    state.modelId = model.id;
    state.scale = model.scale;
    state.lastModelByScale[model.scale] = model.id;
    if (!state.hasImage) {
      state.modelStatus = state.loadedModelId === model.id && state.modelDevice ? 'ready' : 'idle';
      state.modelProgress = state.modelStatus === 'ready' ? 100 : 0;
      emitStatus();
    }
    syncControls();
    emitModelChange();
    if (state.hasImage) {
      runUpscale();
    }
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

  container.querySelectorAll('[data-scale]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.processing) return;
      const nextScale = Number(btn.dataset.scale);
      const nextModelId = state.lastModelByScale[nextScale] || getDefaultModelForScale(nextScale);
      if (nextScale === state.scale && nextModelId === state.modelId && state.result) return;
      state.scale = nextScale;
      state.modelId = nextModelId;
      state.lastModelByScale[nextScale] = nextModelId;
      if (!state.hasImage) {
        state.modelStatus = state.loadedModelId === nextModelId && state.modelDevice ? 'ready' : 'idle';
        state.modelProgress = state.modelStatus === 'ready' ? 100 : 0;
        emitStatus();
      }
      syncControls();
      emitModelChange();
      if (state.hasImage) {
        runUpscale();
      }
    });
  });

  refs.runBtn.addEventListener('click', () => {
    runUpscale();
  });

  refs.sharpenInput.addEventListener('input', () => {
    if (state.processing) return;
    state.sharpen = Math.min(100, Math.max(0, Math.round(Number(refs.sharpenInput.value) || 0)));
    syncControls();
    renderCachedResult();
  });

  refs.tileSelect.addEventListener('change', () => {
    if (state.processing) return;
    state.tileSize = Number(refs.tileSelect.value) || DEFAULTS.tileSize;
    syncControls();
  });

  container.querySelectorAll('[data-action="resetParams"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.processing) return;
      state.sharpen = DEFAULTS.sharpen;
      state.tileSize = DEFAULTS.tileSize;
      syncControls();
      renderCachedResult();
    });
  });

  refs.downloadBtn.addEventListener('click', async () => {
    if (!state.result || state.processing) return;
    try {
      const blob = await canvasToPngBlob(refs.outCanvas);
      const base = state.fileName.replace(/\.[^.]+$/, '') || 'image';
      triggerDownload(blob, `${base}-${state.scale}x.png`);
    } catch {
      showToast('导出失败');
    }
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

  syncControls();

  return {
    handleFile,
    getStatus,
    // 宿主编辑器桥导出：当前结果（含 sharpen 渲染）→ PNG Blob；无结果返回 null
    async exportBlob() {
      if (!state.result) return null;
      const canvas = document.createElement('canvas');
      renderUpscaleResult(state.result, canvas, { sharpen: state.sharpen });
      return canvasToPngBlob(canvas);
    },
    retryLoad,
    getModelOptions() {
      return UPSCALE_MODELS;
    },
    getModelId() {
      return state.modelId;
    },
    setModelId,
    isModelLocked() {
      return state.processing;
    },
    setDragOver(active) {
      if (!state.hasImage) {
        refs.dropzone.classList.toggle('is-dragover', active);
      }
    },
    isEmpty() {
      return !state.hasImage;
    },
    onActivate() {
      emitStatus();
      emitModelChange();
      if (state.viewMode === 'compare') {
        requestAnimationFrame(fitCompareStage);
      }
    },
    dispose() {
      resizeObserver.disconnect();
      resetMedia();
      upscaleClient.dispose();
    },
  };
}
