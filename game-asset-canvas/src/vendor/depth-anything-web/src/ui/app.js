import {
  DEPTH_MODELS,
  DEFAULT_DEPTH_MODEL,
  createDepthClient,
  renderDepthMap,
  canvasToPngBlob,
} from '../engine/depthClient.js';
import {
  estimateVideoFrame,
  processVideo,
} from '../engine/videoProcessor.js';
import { createUpscaleView } from './upscaleView.js';
import { createCompressView } from './compressView.js';

const IMAGE_EXT = /\.(png|jpe?g|webp|bmp|gif|avif)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv|ogg)$/i;

const DEFAULTS = {
  imageMaxSize: 1024,
  videoMaxSize: 512,
  contrast: 1,
  gamma: 1,
  minClip: 0,
  maxClip: 100,
  blur: 0,
  invert: false,
};

const SIZE_OPTIONS = {
  image: [512, 768, 1024, 1536],
  video: [384, 512, 768],
};

function buildParamsBar(mode) {
  const defaultSize = mode === 'image' ? DEFAULTS.imageMaxSize : DEFAULTS.videoMaxSize;
  const optionsHtml = SIZE_OPTIONS[mode]
    .map((s) => `<option value="${s}"${s === defaultSize ? ' selected' : ''}>${s}</option>`)
    .join('');

  return `
    <div class="params-bar" data-el="${mode}ParamsBar">
      <label class="param-item param-item-select">
        <span class="param-label">尺寸</span>
        <select class="param-select" data-size-mode="${mode}">${optionsHtml}</select>
      </label>
      <label class="param-item param-item-range">
        <span class="param-label">对比度</span>
        <input class="param-slider" type="range" min="0.5" max="2.5" step="0.05" value="1" data-param="contrast" />
        <span class="param-val" data-param-val="contrast">1.00</span>
      </label>
      <label class="param-item param-item-range">
        <span class="param-label">伽马</span>
        <input class="param-slider" type="range" min="0.3" max="3.0" step="0.05" value="1" data-param="gamma" />
        <span class="param-val" data-param-val="gamma">1.00</span>
      </label>
      <label class="param-item param-item-range">
        <span class="param-label">下限</span>
        <input class="param-slider" type="range" min="0" max="95" step="1" value="0" data-param="minClip" />
        <span class="param-val" data-param-val="minClip">0%</span>
      </label>
      <label class="param-item param-item-range">
        <span class="param-label">上限</span>
        <input class="param-slider" type="range" min="5" max="100" step="1" value="100" data-param="maxClip" />
        <span class="param-val" data-param-val="maxClip">100%</span>
      </label>
      <label class="param-item param-item-range">
        <span class="param-label">平滑</span>
        <input class="param-slider" type="range" min="0" max="10" step="1" value="0" data-param="blur" />
        <span class="param-val" data-param-val="blur">0</span>
      </label>
      <button type="button" class="btn btn-compact" data-action="resetParams">重置</button>
    </div>
  `;
}

const ICONS = {
  brand: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 3 7.5 12 12l9-4.5L12 3Z"/><path d="M3 12l9 4.5 9-4.5"/><path d="M3 16.5 12 21l9-4.5"/></svg>`,
  upload: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  replace: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  download: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  play: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  stop: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="1"/></svg>`,
  slider: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 3 12 9 6"/><polyline points="15 6 21 12 15 18"/></svg>`,
};

function detectMediaKind(file) {
  if (!file) return null;
  if (file.type?.startsWith('image/')) return 'image';
  if (file.type?.startsWith('video/')) return 'video';
  if (IMAGE_EXT.test(file.name || '')) return 'image';
  if (VIDEO_EXT.test(file.name || '')) return 'video';
  return null;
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

export function mountApp(root) {
  root.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <div class="brand">
          <span class="brand-mark">${ICONS.brand}</span>
          <span>Depth Anything</span>
        </div>
        <nav class="segmented mode-tabs" role="tablist">
          <button type="button" class="seg-btn mode-tab-btn is-active" role="tab" data-tab="depth">深度提取</button>
          <button type="button" class="seg-btn mode-tab-btn" role="tab" data-tab="upscale">图片放大</button>
          <button type="button" class="seg-btn mode-tab-btn" role="tab" data-tab="compress">图片压缩</button>
        </nav>
        <div class="status-area">
          <select class="topbar-model-select" data-el="modelSelect" aria-label="模型"></select>
          <div class="model-progress" data-el="modelProgress">
            <div class="model-progress-fill" data-el="modelProgressFill"></div>
          </div>
          <div class="status-pill is-loading" data-el="statusPill">
            <span class="status-dot"></span>
            <span data-el="statusText">加载中...</span>
          </div>
        </div>
      </header>

      <main class="main-stage">
        <div class="tab-panel" data-panel="depth">
          <input class="hidden" type="file" accept="image/*,video/*" data-el="fileInput" />

        <section class="dropzone-wrap" data-el="emptyState">
          <button type="button" class="dropzone" data-el="dropzone">
            <span class="dropzone-icon">${ICONS.upload}</span>
            <span class="dropzone-label">选择或拖入图片 / 视频</span>
          </button>
        </section>

        <section class="workspace hidden" data-el="imageWorkspace">
          <div class="toolbar">
            <div class="toolbar-group">
              <button type="button" class="btn" data-action="pickFile">${ICONS.replace}<span>更换文件</span></button>
              <div class="segmented" role="group">
                <button type="button" class="seg-btn is-active" data-img-mode="split">并排</button>
                <button type="button" class="seg-btn" data-img-mode="compare">对比</button>
              </div>
              <div class="segmented" role="group">
                <button type="button" class="seg-btn is-active" data-colormap="gray">灰度</button>
                <button type="button" class="seg-btn" data-colormap="heat">热力</button>
              </div>
              <button type="button" class="btn" data-action="toggleInvert">反色</button>
              <button type="button" class="btn is-active" data-action="toggleParams">参数</button>
            </div>
            <div class="toolbar-group">
              <span class="metric-pill hidden" data-el="imageMetric"></span>
              <button type="button" class="btn btn-primary" data-el="downloadPngBtn" disabled>${ICONS.download}<span>下载 PNG</span></button>
            </div>
          </div>

          ${buildParamsBar('image')}

          <div class="viewport">
            <div class="split-grid" data-el="imageSplitView">
              <div class="media-card">
                <div class="media-card-head">
                  <span>原图</span>
                  <span class="media-dim" data-el="imageSrcDim"></span>
                </div>
                <div class="media-card-body">
                  <img class="media-el" data-el="imagePreview" alt="" />
                </div>
              </div>
              <div class="media-card">
                <div class="media-card-head">
                  <span>深度图</span>
                  <span class="media-dim" data-el="imageDepthDim"></span>
                </div>
                <div class="media-card-body">
                  <canvas class="media-el" data-el="imageDepthCanvas"></canvas>
                  <div class="busy-overlay hidden" data-el="imageBusy">
                    <div class="busy-pill"><span class="spinner"></span><span data-el="imageBusyText">计算中...</span></div>
                  </div>
                </div>
              </div>
            </div>

            <div class="compare-card hidden" data-el="imageCompareView">
              <div class="compare-stage" data-el="compareStage">
                <img class="compare-img" data-el="compareImg" alt="" />
                <canvas class="compare-canvas" data-el="compareCanvas"></canvas>
                <div class="compare-divider">
                  <div class="compare-handle">${ICONS.slider}</div>
                </div>
                <span class="compare-tag compare-tag-left">原图</span>
                <span class="compare-tag compare-tag-right">深度图</span>
              </div>
              <div class="busy-overlay hidden" data-el="compareBusy">
                <div class="busy-pill"><span class="spinner"></span><span data-el="compareBusyText">计算中...</span></div>
              </div>
            </div>
          </div>
        </section>

        <section class="workspace hidden" data-el="videoWorkspace">
          <div class="toolbar">
            <div class="toolbar-group">
              <button type="button" class="btn" data-action="pickFile">${ICONS.replace}<span>更换文件</span></button>
              <div class="segmented" role="group">
                <button type="button" class="seg-btn" data-fps="6">6 fps</button>
                <button type="button" class="seg-btn is-active" data-fps="12">12 fps</button>
                <button type="button" class="seg-btn" data-fps="24">24 fps</button>
              </div>
              <div class="segmented" role="group">
                <button type="button" class="seg-btn is-active" data-colormap="gray">灰度</button>
                <button type="button" class="seg-btn" data-colormap="heat">热力</button>
              </div>
              <button type="button" class="btn" data-action="toggleInvert">反色</button>
              <button type="button" class="btn is-active" data-action="toggleParams">参数</button>
            </div>
            <div class="toolbar-group">
              <span class="metric-pill hidden" data-el="videoMetric"></span>
              <button type="button" class="btn" data-el="extractVideoBtn" disabled>${ICONS.play}<span>提取全部帧</span></button>
              <button type="button" class="btn" data-el="downloadFrameBtn" disabled>${ICONS.download}<span>下载当前帧</span></button>
              <button type="button" class="btn btn-primary" data-el="downloadVideoBtn" disabled>${ICONS.download}<span>下载视频</span></button>
            </div>
          </div>

          ${buildParamsBar('video')}

          <div class="video-progress hidden" data-el="videoProgress">
            <div class="progress-track">
              <div class="progress-fill" data-el="videoProgressFill"></div>
            </div>
            <span class="progress-meta" data-el="videoProgressText">0 / 0</span>
          </div>

          <div class="viewport">
            <div class="split-grid">
              <div class="media-card">
                <div class="media-card-head">
                  <span>原视频</span>
                  <span class="media-dim" data-el="videoSrcDim"></span>
                </div>
                <div class="media-card-body">
                  <video class="media-el" data-el="videoPreview" controls muted playsinline preload="auto"></video>
                </div>
              </div>
              <div class="media-card">
                <div class="media-card-head">
                  <span>深度视频</span>
                  <span class="media-dim" data-el="videoDepthDim"></span>
                </div>
                <div class="media-card-body">
                  <canvas class="media-el" data-el="videoDepthCanvas"></canvas>
                  <div class="busy-overlay hidden" data-el="videoBusy">
                    <div class="busy-pill"><span class="spinner"></span><span data-el="videoBusyText">计算中...</span></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
        </div>

        <div class="tab-panel hidden" data-panel="upscale"></div>
        <div class="tab-panel hidden" data-panel="compress"></div>
      </main>

      <div class="drop-overlay hidden" data-el="dropOverlay">
        <div class="drop-overlay-pill" data-el="dropOverlayText">松开以上传图片 / 视频</div>
      </div>

      <div class="toast hidden" data-el="toast"></div>
    </div>
  `;

  const depthPanel = root.querySelector('[data-panel="depth"]');
  const upscalePanel = root.querySelector('[data-panel="upscale"]');
  const compressPanel = root.querySelector('[data-panel="compress"]');
  const el = (name) => root.querySelector(`[data-el="${name}"]`);
  const depthEl = (name) => depthPanel.querySelector(`[data-el="${name}"]`);

  const refs = {
    modelSelect: el('modelSelect'),
    modelProgress: el('modelProgress'),
    modelProgressFill: el('modelProgressFill'),
    statusPill: el('statusPill'),
    statusText: el('statusText'),
    dropOverlay: el('dropOverlay'),
    dropOverlayText: el('dropOverlayText'),
    toast: el('toast'),
    fileInput: depthEl('fileInput'),
    emptyState: depthEl('emptyState'),
    dropzone: depthEl('dropzone'),
    imageWorkspace: depthEl('imageWorkspace'),
    imageParamsBar: depthEl('imageParamsBar'),
    imageMetric: depthEl('imageMetric'),
    downloadPngBtn: depthEl('downloadPngBtn'),
    imageSplitView: depthEl('imageSplitView'),
    imageCompareView: depthEl('imageCompareView'),
    imageSrcDim: depthEl('imageSrcDim'),
    imageDepthDim: depthEl('imageDepthDim'),
    imagePreview: depthEl('imagePreview'),
    imageDepthCanvas: depthEl('imageDepthCanvas'),
    imageBusy: depthEl('imageBusy'),
    imageBusyText: depthEl('imageBusyText'),
    compareStage: depthEl('compareStage'),
    compareImg: depthEl('compareImg'),
    compareCanvas: depthEl('compareCanvas'),
    compareBusy: depthEl('compareBusy'),
    compareBusyText: depthEl('compareBusyText'),
    videoWorkspace: depthEl('videoWorkspace'),
    videoParamsBar: depthEl('videoParamsBar'),
    videoMetric: depthEl('videoMetric'),
    extractVideoBtn: depthEl('extractVideoBtn'),
    downloadFrameBtn: depthEl('downloadFrameBtn'),
    downloadVideoBtn: depthEl('downloadVideoBtn'),
    videoProgress: depthEl('videoProgress'),
    videoProgressFill: depthEl('videoProgressFill'),
    videoProgressText: depthEl('videoProgressText'),
    videoSrcDim: depthEl('videoSrcDim'),
    videoDepthDim: depthEl('videoDepthDim'),
    videoPreview: depthEl('videoPreview'),
    videoDepthCanvas: depthEl('videoDepthCanvas'),
    videoBusy: depthEl('videoBusy'),
    videoBusyText: depthEl('videoBusyText'),
  };

  const depthClient = createDepthClient();

  const state = {
    activeTab: 'depth',
    mode: 'empty',
    depthModelId: DEFAULT_DEPTH_MODEL || DEPTH_MODELS[0]?.id || '',
    loadedDepthModelId: null,
    loadModelId: null,
    modelLoadToken: 0,
    modelStatus: 'loading',
    modelProgress: 0,
    modelDevice: null,
    loadPromise: null,
    objectUrl: null,
    requestToken: 0,
    colormap: 'gray',
    invert: DEFAULTS.invert,
    paramsOpen: true,
    imageMaxSize: DEFAULTS.imageMaxSize,
    videoMaxSize: DEFAULTS.videoMaxSize,
    contrast: DEFAULTS.contrast,
    gamma: DEFAULTS.gamma,
    minClip: DEFAULTS.minClip,
    maxClip: DEFAULTS.maxClip,
    blur: DEFAULTS.blur,
    imageMode: 'split',
    splitPercent: 50,
    imageResult: null,
    videoFps: 12,
    videoReady: false,
    videoFrameResult: null,
    videoProcessing: false,
    videoAbort: null,
    videoBlob: null,
    videoMimeType: '',
    seekTimer: null,
    toastTimer: null,
    dragDepth: 0,
  };

  function showToast(message) {
    clearTimeout(state.toastTimer);
    refs.toast.textContent = message;
    refs.toast.classList.remove('hidden');
    state.toastTimer = setTimeout(() => {
      refs.toast.classList.add('hidden');
    }, 4500);
  }

  function applyTopbarStatus({ status, text, progress = 0, showProgress = false }) {
    refs.statusPill.classList.remove('is-idle', 'is-loading', 'is-ready', 'is-error');
    if (status === 'loading') {
      refs.statusPill.classList.add('is-loading');
    } else if (status === 'ready') {
      refs.statusPill.classList.add('is-ready');
    } else if (status === 'error') {
      refs.statusPill.classList.add('is-error');
    } else {
      refs.statusPill.classList.add('is-idle');
    }
    refs.statusText.textContent = text;
    refs.modelProgress.classList.toggle('hidden', !showProgress);
    const pct = Number.isFinite(progress) ? Math.max(0, Math.min(100, Math.round(progress))) : 0;
    refs.modelProgressFill.style.width = `${pct}%`;
  }

  function getDepthStatusPayload() {
    if (state.modelStatus === 'loading') {
      const pct = Number.isFinite(state.modelProgress)
        ? Math.max(0, Math.min(100, Math.round(state.modelProgress)))
        : 0;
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
    return {
      status: 'error',
      text: '加载失败',
      progress: 0,
      showProgress: false,
    };
  }

  function updateStatusUI({ status, progress, device }) {
    state.modelStatus = status;
    if (Number.isFinite(progress)) state.modelProgress = progress;
    if (device !== undefined) state.modelDevice = device;
    if (state.activeTab === 'depth') {
      applyTopbarStatus(getDepthStatusPayload());
    }
  }

  const upscaleView = createUpscaleView(upscalePanel, {
    showToast,
    onStatusChange(payload) {
      if (state.activeTab === 'upscale') {
        applyTopbarStatus(payload);
      }
    },
    onModelChange() {
      if (state.activeTab === 'upscale') {
        syncModelSelect();
      }
    },
  });

  const compressView = createCompressView(compressPanel, {
    showToast,
    onStatusChange(payload) {
      if (state.activeTab === 'compress') {
        applyTopbarStatus(payload);
      }
    },
  });

  function syncModelSelect() {
    const select = refs.modelSelect;
    if (state.activeTab === 'compress') {
      select.classList.add('hidden');
      return;
    }
    select.classList.remove('hidden');

    const options = state.activeTab === 'depth'
      ? DEPTH_MODELS
      : upscaleView.getModelOptions();
    const currentId = state.activeTab === 'depth'
      ? state.depthModelId
      : upscaleView.getModelId();
    const locked = state.activeTab === 'depth'
      ? state.videoProcessing
      : upscaleView.isModelLocked();

    const key = options.map((m) => `${m.id}:${m.label}`).join('|');
    if (select.dataset.optionsKey !== key) {
      select.innerHTML = '';
      for (const model of options) {
        const opt = document.createElement('option');
        opt.value = model.id;
        opt.textContent = model.label;
        select.appendChild(opt);
      }
      select.dataset.optionsKey = key;
    }

    if (select.value !== currentId) {
      select.value = currentId;
    }
    select.disabled = locked;
  }

  function setActiveTab(tab) {
    if (!tab || tab === state.activeTab) return;
    state.activeTab = tab;
    root.querySelectorAll('[data-tab]').forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    depthPanel.classList.toggle('hidden', tab !== 'depth');
    upscalePanel.classList.toggle('hidden', tab !== 'upscale');
    compressPanel.classList.toggle('hidden', tab !== 'compress');

    syncModelSelect();

    if (tab === 'depth') {
      applyTopbarStatus(getDepthStatusPayload());
      if (state.mode === 'image' && state.imageMode === 'compare') {
        requestAnimationFrame(fitCompareStage);
      }
    } else if (tab === 'upscale') {
      upscaleView.onActivate();
    } else if (tab === 'compress') {
      compressView.onActivate();
    }
  }

  function ensureModelLoaded(targetModelId = state.depthModelId) {
    const modelId = targetModelId || state.depthModelId;
    if (
      state.modelStatus === 'ready' &&
      state.loadedDepthModelId === modelId &&
      state.loadPromise &&
      state.loadModelId === modelId
    ) {
      return state.loadPromise;
    }
    if (
      state.loadPromise &&
      state.modelStatus === 'loading' &&
      state.loadModelId === modelId
    ) {
      return state.loadPromise;
    }

    state.modelLoadToken += 1;
    const loadToken = state.modelLoadToken;
    state.loadModelId = modelId;
    if (state.loadedDepthModelId !== modelId) {
      state.loadedDepthModelId = null;
    }
    state.modelStatus = 'loading';
    state.modelProgress = 0;
    updateStatusUI({ status: 'loading', progress: 0, device: null });

    const promise = depthClient
      .load({ modelId }, (info) => {
        if (!info || loadToken !== state.modelLoadToken || modelId !== state.depthModelId) return;
        if (info.modelId && info.modelId !== modelId) return;
        if (info.status === 'ready') {
          state.modelStatus = 'ready';
          state.loadedDepthModelId = info.modelId || modelId;
          state.modelDevice = info.device || state.modelDevice;
          updateStatusUI({ status: 'ready', progress: 100, device: state.modelDevice });
        } else if (info.status === 'error') {
          state.modelStatus = 'error';
          updateStatusUI({ status: 'error', progress: 0, device: null });
        } else {
          state.modelStatus = 'loading';
          updateStatusUI({ status: 'loading', progress: info.progress ?? 0, device: info.device });
        }
      })
      .then((res) => {
        if (loadToken !== state.modelLoadToken || modelId !== state.depthModelId) {
          return res;
        }
        state.modelStatus = 'ready';
        state.loadedDepthModelId = res?.modelId || modelId;
        state.modelDevice = res?.device || state.modelDevice || 'wasm';
        updateStatusUI({ status: 'ready', progress: 100, device: state.modelDevice });
        return res;
      })
      .catch((err) => {
        if (loadToken === state.modelLoadToken && modelId === state.depthModelId) {
          state.modelStatus = 'error';
          state.loadPromise = null;
          state.loadModelId = null;
          updateStatusUI({ status: 'error', progress: 0, device: null });
          showToast('模型加载失败');
        }
        throw err;
      });

    state.loadPromise = promise;
    return promise;
  }

  function setDepthModel(nextModelId) {
    if (!nextModelId || nextModelId === state.depthModelId || state.videoProcessing) return;
    if (!DEPTH_MODELS.some((m) => m.id === nextModelId)) return;
    state.depthModelId = nextModelId;
    state.loadedDepthModelId = null;
    state.loadPromise = null;
    state.loadModelId = null;
    syncModelSelect();

    if (state.mode === 'image' && refs.imagePreview.naturalWidth > 0) {
      state.requestToken += 1;
      runImageEstimation(state.requestToken);
    } else if (state.mode === 'video' && state.videoReady && !state.videoProcessing) {
      state.requestToken += 1;
      runVideoFrameEstimation(state.requestToken);
    } else {
      ensureModelLoaded(nextModelId).catch(() => {});
    }
  }

  function getRenderOptions() {
    return {
      invert: state.invert,
      colormap: state.colormap,
      minClip: state.minClip,
      maxClip: state.maxClip,
      contrast: state.contrast,
      gamma: state.gamma,
      blur: state.blur,
    };
  }

  function formatParamValue(key, val) {
    if (key === 'contrast' || key === 'gamma') return val.toFixed(2);
    if (key === 'minClip' || key === 'maxClip') return `${val}%`;
    return String(val);
  }

  function syncParamControls() {
    refs.imageParamsBar.classList.toggle('hidden', !state.paramsOpen);
    refs.videoParamsBar.classList.toggle('hidden', !state.paramsOpen);

    depthPanel.querySelectorAll('[data-size-mode]').forEach((select) => {
      select.value = String(select.dataset.sizeMode === 'image' ? state.imageMaxSize : state.videoMaxSize);
      select.disabled = state.videoProcessing;
    });

    depthPanel.querySelectorAll('[data-param]').forEach((input) => {
      const key = input.dataset.param;
      const val = state[key];
      input.value = String(val);
      const min = Number(input.min);
      const max = Number(input.max);
      const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
      input.style.setProperty('--pct', `${pct}%`);
      input.disabled = state.videoProcessing;
    });

    depthPanel.querySelectorAll('[data-param-val]').forEach((span) => {
      const key = span.dataset.paramVal;
      span.textContent = formatParamValue(key, state[key]);
    });

    depthPanel.querySelectorAll('[data-action="resetParams"]').forEach((btn) => {
      btn.disabled = state.videoProcessing;
    });
  }

  function syncToolbarControls() {
    depthPanel.querySelectorAll('[data-colormap]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.colormap === state.colormap);
      btn.disabled = state.videoProcessing;
    });
    depthPanel.querySelectorAll('[data-action="toggleInvert"]').forEach((btn) => {
      btn.classList.toggle('is-active', state.invert);
      btn.disabled = state.videoProcessing;
    });
    depthPanel.querySelectorAll('[data-action="toggleParams"]').forEach((btn) => {
      btn.classList.toggle('is-active', state.paramsOpen);
    });
    depthPanel.querySelectorAll('[data-img-mode]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.imgMode === state.imageMode);
    });
    depthPanel.querySelectorAll('[data-fps]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.fps) === state.videoFps);
      btn.disabled = state.videoProcessing;
    });
    syncParamControls();
    if (state.activeTab === 'depth') {
      syncModelSelect();
    }
  }

  function setImageBusy(busy, text = '计算中...') {
    refs.imageBusyText.textContent = text;
    refs.compareBusyText.textContent = text;
    refs.imageBusy.classList.toggle('hidden', !busy);
    refs.compareBusy.classList.toggle('hidden', !busy);
  }

  function setVideoBusy(busy, text = '计算中...') {
    refs.videoBusyText.textContent = text;
    refs.videoBusy.classList.toggle('hidden', !busy);
  }

  function fitCompareStage() {
    if (state.mode !== 'image' || state.imageMode !== 'compare') return;
    const natW = refs.compareImg.naturalWidth || refs.imagePreview.naturalWidth;
    const natH = refs.compareImg.naturalHeight || refs.imagePreview.naturalHeight;
    if (!natW || !natH) return;
    const cardRect = refs.imageCompareView.getBoundingClientRect();
    const maxW = Math.max(120, cardRect.width - 32);
    const maxH = Math.max(120, cardRect.height - 32);
    const scale = Math.min(maxW / natW, maxH / natH, 1);
    refs.compareStage.style.width = `${Math.round(natW * scale)}px`;
    refs.compareStage.style.height = `${Math.round(natH * scale)}px`;
  }

  function renderCachedImageDepth() {
    if (!state.imageResult) return;
    const opts = getRenderOptions();
    renderDepthMap(state.imageResult, refs.imageDepthCanvas, opts);
    renderDepthMap(state.imageResult, refs.compareCanvas, opts);
    refs.imageDepthDim.textContent = `${state.imageResult.width} × ${state.imageResult.height}`;
    refs.downloadPngBtn.disabled = false;
  }

  function renderCachedVideoDepth() {
    if (!state.videoFrameResult) return;
    renderDepthMap(state.videoFrameResult, refs.videoDepthCanvas, getRenderOptions());
    refs.videoDepthDim.textContent = `${state.videoFrameResult.width} × ${state.videoFrameResult.height}`;
    refs.downloadFrameBtn.disabled = false;
  }

  function rerenderActiveDepth() {
    if (state.mode === 'image') {
      renderCachedImageDepth();
    } else if (state.mode === 'video') {
      if (state.videoFrameResult) {
        renderCachedVideoDepth();
      } else if (state.videoReady && !state.videoProcessing) {
        state.requestToken += 1;
        runVideoFrameEstimation(state.requestToken);
      }
    }
  }

  function setImageViewMode(mode) {
    state.imageMode = mode;
    refs.imageSplitView.classList.toggle('hidden', mode !== 'split');
    refs.imageCompareView.classList.toggle('hidden', mode !== 'compare');
    syncToolbarControls();
    if (mode === 'compare') {
      requestAnimationFrame(fitCompareStage);
    }
  }

  function clearCanvas(canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }

  function resetCurrentMedia() {
    state.requestToken += 1;
    clearTimeout(state.seekTimer);
    if (state.videoAbort) {
      state.videoAbort.abort();
      state.videoAbort = null;
    }
    state.videoProcessing = false;
    state.videoReady = false;
    state.imageResult = null;
    state.videoFrameResult = null;
    state.videoBlob = null;
    state.videoMimeType = '';

    if (state.objectUrl) {
      URL.revokeObjectURL(state.objectUrl);
      state.objectUrl = null;
    }

    refs.videoPreview.oncanplay = null;
    refs.videoPreview.onerror = null;
    refs.videoPreview.pause();
    refs.videoPreview.removeAttribute('src');
    refs.videoPreview.load();
    refs.imagePreview.removeAttribute('src');
    refs.compareImg.removeAttribute('src');

    clearCanvas(refs.imageDepthCanvas);
    clearCanvas(refs.compareCanvas);
    clearCanvas(refs.videoDepthCanvas);

    refs.imageMetric.classList.add('hidden');
    refs.videoMetric.classList.add('hidden');
    refs.imageSrcDim.textContent = '';
    refs.imageDepthDim.textContent = '';
    refs.videoSrcDim.textContent = '';
    refs.videoDepthDim.textContent = '';
    refs.downloadPngBtn.disabled = true;
    refs.downloadFrameBtn.disabled = true;
    refs.downloadVideoBtn.disabled = true;
    refs.extractVideoBtn.disabled = true;
    refs.extractVideoBtn.classList.remove('btn-stop');
    refs.extractVideoBtn.innerHTML = `${ICONS.play}<span>提取全部帧</span>`;
    refs.videoProgress.classList.add('hidden');
    refs.videoProgressFill.style.width = '0%';
    setImageBusy(false);
    setVideoBusy(false);
    syncToolbarControls();
  }

  function showWorkspace(mode) {
    state.mode = mode;
    refs.emptyState.classList.toggle('hidden', mode !== 'empty');
    refs.imageWorkspace.classList.toggle('hidden', mode !== 'image');
    refs.videoWorkspace.classList.toggle('hidden', mode !== 'video');
  }

  async function runImageEstimation(token) {
    const modelId = state.depthModelId;
    try {
      const ready = state.modelStatus === 'ready' && state.loadedDepthModelId === modelId;
      setImageBusy(true, ready ? '计算中...' : '加载模型中...');
      await ensureModelLoaded(modelId);
      if (token !== state.requestToken || modelId !== state.depthModelId) return;
      setImageBusy(true, '计算中...');
      const result = await depthClient.estimate(refs.imagePreview, {
        maxSize: state.imageMaxSize,
        modelId,
      });
      if (token !== state.requestToken || modelId !== state.depthModelId) return;
      state.imageResult = result;
      renderCachedImageDepth();
      refs.imageMetric.textContent = `${Math.round(result.durationMs)} ms`;
      refs.imageMetric.classList.remove('hidden');
      if (state.imageMode === 'compare') {
        requestAnimationFrame(fitCompareStage);
      }
    } catch {
      if (token === state.requestToken && modelId === state.depthModelId && state.modelStatus !== 'error') {
        showToast('深度估算失败');
      }
    } finally {
      if (token === state.requestToken && modelId === state.depthModelId) {
        setImageBusy(false);
      }
    }
  }

  function loadImageFile(file) {
    resetCurrentMedia();
    showWorkspace('image');
    const token = state.requestToken;
    const url = URL.createObjectURL(file);
    state.objectUrl = url;

    refs.imagePreview.onload = () => {
      if (token !== state.requestToken) return;
      refs.imageSrcDim.textContent = `${refs.imagePreview.naturalWidth} × ${refs.imagePreview.naturalHeight}`;
      if (state.imageMode === 'compare') {
        requestAnimationFrame(fitCompareStage);
      }
      runImageEstimation(token);
    };
    refs.imagePreview.onerror = () => {
      if (token !== state.requestToken) return;
      showToast('图片加载失败');
    };
    refs.imagePreview.src = url;
    refs.compareImg.src = url;
  }

  async function runVideoFrameEstimation(token) {
    if (!state.videoReady || state.videoProcessing) return;
    const modelId = state.depthModelId;
    try {
      const ready = state.modelStatus === 'ready' && state.loadedDepthModelId === modelId;
      setVideoBusy(true, ready ? '计算中...' : '加载模型中...');
      await ensureModelLoaded(modelId);
      if (token !== state.requestToken || modelId !== state.depthModelId || state.videoProcessing) return;
      setVideoBusy(true, '计算中...');
      const { result, durationMs } = await estimateVideoFrame(
        refs.videoPreview,
        refs.videoDepthCanvas,
        depthClient,
        {
          maxSize: state.videoMaxSize,
          ...getRenderOptions(),
        }
      );
      if (token !== state.requestToken || modelId !== state.depthModelId || state.videoProcessing) return;
      state.videoFrameResult = result;
      refs.videoDepthDim.textContent = `${result.width} × ${result.height}`;
      refs.videoMetric.textContent = `${Math.round(durationMs)} ms`;
      refs.videoMetric.classList.remove('hidden');
      refs.downloadFrameBtn.disabled = false;
    } catch {
      if (
        token === state.requestToken &&
        modelId === state.depthModelId &&
        !state.videoProcessing &&
        state.modelStatus !== 'error'
      ) {
        showToast('深度估算失败');
      }
    } finally {
      if (token === state.requestToken && modelId === state.depthModelId && !state.videoProcessing) {
        setVideoBusy(false);
      }
    }
  }

  function loadVideoFile(file) {
    resetCurrentMedia();
    showWorkspace('video');
    const token = state.requestToken;
    const url = URL.createObjectURL(file);
    state.objectUrl = url;

    let initialEstimated = false;
    refs.videoPreview.oncanplay = () => {
      if (token !== state.requestToken || initialEstimated) return;
      initialEstimated = true;
      state.videoReady = true;
      refs.videoSrcDim.textContent = `${refs.videoPreview.videoWidth} × ${refs.videoPreview.videoHeight}`;
      refs.extractVideoBtn.disabled = false;
      requestAnimationFrame(() => {
        if (token === state.requestToken && !state.videoProcessing) {
          runVideoFrameEstimation(token);
        }
      });
    };
    refs.videoPreview.onerror = () => {
      if (token !== state.requestToken) return;
      showToast('视频加载失败');
    };
    refs.videoPreview.src = url;
    refs.videoPreview.load();
  }

  async function toggleVideoExtraction() {
    if (state.videoProcessing) {
      if (state.videoAbort) {
        state.videoAbort.abort();
      }
      return;
    }
    if (!state.videoReady) return;

    const token = state.requestToken;
    const controller = new AbortController();
    state.videoAbort = controller;
    state.videoProcessing = true;
    state.videoFrameResult = null;
    state.videoBlob = null;
    state.videoMimeType = '';
    clearTimeout(state.seekTimer);
    refs.videoPreview.pause();

    refs.downloadVideoBtn.disabled = true;
    refs.downloadFrameBtn.disabled = true;
    refs.extractVideoBtn.classList.add('btn-stop');
    refs.extractVideoBtn.innerHTML = `${ICONS.stop}<span>停止</span>`;
    refs.videoProgress.classList.remove('hidden');
    refs.videoProgressFill.style.width = '0%';
    refs.videoProgressText.textContent = '0 / 0';
    syncToolbarControls();

    const startTime = performance.now();
    const modelId = state.depthModelId;

    try {
      if (state.modelStatus !== 'ready' || state.loadedDepthModelId !== modelId) {
        setVideoBusy(true, '加载模型中...');
        await ensureModelLoaded(modelId);
        setVideoBusy(false);
      }
      if (controller.signal.aborted || token !== state.requestToken) return;

      const output = await processVideo(
        refs.videoPreview,
        refs.videoDepthCanvas,
        depthClient,
        {
          fps: state.videoFps,
          maxSize: state.videoMaxSize,
          ...getRenderOptions(),
          record: true,
          signal: controller.signal,
          onProgress: ({ frame, totalFrames, durationMs }) => {
            if (token !== state.requestToken) return;
            const total = Math.max(1, totalFrames || 1);
            const pct = Math.min(100, Math.round((frame / total) * 100));
            const elapsed = ((performance.now() - startTime) / 1000).toFixed(1);
            refs.videoProgressFill.style.width = `${pct}%`;
            refs.videoProgressText.textContent = `${frame} / ${total} · ${elapsed}s`;
            if (Number.isFinite(durationMs)) {
              refs.videoMetric.textContent = `${Math.round(durationMs)} ms`;
              refs.videoMetric.classList.remove('hidden');
            }
            if (refs.videoDepthCanvas.width && refs.videoDepthCanvas.height) {
              refs.videoDepthDim.textContent = `${refs.videoDepthCanvas.width} × ${refs.videoDepthCanvas.height}`;
            }
          },
        }
      );

      if (controller.signal.aborted || token !== state.requestToken) return;

      if (output?.blob && output.blob.size > 0) {
        state.videoBlob = output.blob;
        state.videoMimeType = output.mimeType || 'video/webm';
        refs.downloadVideoBtn.disabled = false;
      } else {
        showToast('未生成视频数据');
      }
      refs.downloadFrameBtn.disabled = !(refs.videoDepthCanvas.width > 0);
    } catch (err) {
      if (!controller.signal.aborted && err?.name !== 'AbortError' && token === state.requestToken) {
        showToast('视频提取失败');
      }
    } finally {
      if (token === state.requestToken) {
        state.videoProcessing = false;
        state.videoAbort = null;
        setVideoBusy(false);
        refs.extractVideoBtn.classList.remove('btn-stop');
        refs.extractVideoBtn.innerHTML = `${ICONS.play}<span>提取全部帧</span>`;
        refs.downloadFrameBtn.disabled = !(refs.videoDepthCanvas.width > 0);
        syncToolbarControls();
      }
    }
  }

  function handleFile(file) {
    const kind = detectMediaKind(file);
    if (kind === 'image') {
      loadImageFile(file);
    } else if (kind === 'video') {
      loadVideoFile(file);
    } else {
      showToast('不支持的文件格式');
    }
  }

  root.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setActiveTab(btn.dataset.tab);
    });
  });

  refs.modelSelect.addEventListener('change', () => {
    const nextId = refs.modelSelect.value;
    if (state.activeTab === 'depth') {
      setDepthModel(nextId);
    } else if (state.activeTab === 'upscale') {
      upscaleView.setModelId(nextId);
    }
  });

  refs.statusPill.addEventListener('click', () => {
    if (state.activeTab === 'depth' && state.modelStatus === 'error') {
      ensureModelLoaded(state.depthModelId).catch(() => {});
    } else if (state.activeTab === 'upscale') {
      upscaleView.retryLoad();
    }
  });

  refs.dropzone.addEventListener('click', () => refs.fileInput.click());

  depthPanel.querySelectorAll('[data-action="pickFile"]').forEach((btn) => {
    btn.addEventListener('click', () => refs.fileInput.click());
  });

  refs.fileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    refs.fileInput.value = '';
    if (file) handleFile(file);
  });

  depthPanel.querySelectorAll('[data-img-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setImageViewMode(btn.dataset.imgMode);
    });
  });

  depthPanel.querySelectorAll('[data-colormap]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.videoProcessing) return;
      state.colormap = btn.dataset.colormap;
      syncToolbarControls();
      rerenderActiveDepth();
    });
  });

  depthPanel.querySelectorAll('[data-action="toggleInvert"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.videoProcessing) return;
      state.invert = !state.invert;
      syncToolbarControls();
      rerenderActiveDepth();
    });
  });

  depthPanel.querySelectorAll('[data-action="toggleParams"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.paramsOpen = !state.paramsOpen;
      syncToolbarControls();
      if (state.mode === 'image' && state.imageMode === 'compare') {
        requestAnimationFrame(fitCompareStage);
      }
    });
  });

  depthPanel.querySelectorAll('[data-size-mode]').forEach((select) => {
    select.addEventListener('change', () => {
      if (state.videoProcessing) return;
      const nextSize = Number(select.value);
      if (select.dataset.sizeMode === 'image') {
        state.imageMaxSize = nextSize;
        syncParamControls();
        if (state.mode === 'image' && refs.imagePreview.naturalWidth > 0) {
          state.requestToken += 1;
          runImageEstimation(state.requestToken);
        }
      } else {
        state.videoMaxSize = nextSize;
        syncParamControls();
        if (state.mode === 'video' && state.videoReady) {
          state.requestToken += 1;
          runVideoFrameEstimation(state.requestToken);
        }
      }
    });
  });

  depthPanel.querySelectorAll('[data-param]').forEach((input) => {
    input.addEventListener('input', () => {
      if (state.videoProcessing) return;
      const key = input.dataset.param;
      const raw = Number(input.value);
      if (!Number.isFinite(raw)) return;

      if (key === 'minClip') {
        state.minClip = Math.min(Math.min(95, Math.max(0, Math.round(raw))), state.maxClip - 1);
      } else if (key === 'maxClip') {
        state.maxClip = Math.max(Math.min(100, Math.max(5, Math.round(raw))), state.minClip + 1);
      } else if (key === 'blur') {
        state.blur = Math.min(10, Math.max(0, Math.round(raw)));
      } else if (key === 'contrast') {
        state.contrast = Math.min(2.5, Math.max(0.5, Number(raw.toFixed(2))));
      } else if (key === 'gamma') {
        state.gamma = Math.min(3, Math.max(0.3, Number(raw.toFixed(2))));
      }

      syncParamControls();
      rerenderActiveDepth();
    });
  });

  depthPanel.querySelectorAll('[data-action="resetParams"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.videoProcessing) return;
      const sizeChanged = state.mode === 'image'
        ? state.imageMaxSize !== DEFAULTS.imageMaxSize
        : state.mode === 'video'
          ? state.videoMaxSize !== DEFAULTS.videoMaxSize
          : false;

      state.contrast = DEFAULTS.contrast;
      state.gamma = DEFAULTS.gamma;
      state.minClip = DEFAULTS.minClip;
      state.maxClip = DEFAULTS.maxClip;
      state.blur = DEFAULTS.blur;
      state.invert = DEFAULTS.invert;
      if (state.mode === 'image') {
        state.imageMaxSize = DEFAULTS.imageMaxSize;
      } else if (state.mode === 'video') {
        state.videoMaxSize = DEFAULTS.videoMaxSize;
      }

      syncToolbarControls();

      if (sizeChanged) {
        if (state.mode === 'image' && refs.imagePreview.naturalWidth > 0) {
          state.requestToken += 1;
          runImageEstimation(state.requestToken);
        } else if (state.mode === 'video' && state.videoReady) {
          state.requestToken += 1;
          runVideoFrameEstimation(state.requestToken);
        }
      } else {
        rerenderActiveDepth();
      }
    });
  });

  depthPanel.querySelectorAll('[data-fps]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (state.videoProcessing) return;
      state.videoFps = Number(btn.dataset.fps);
      syncToolbarControls();
    });
  });

  refs.downloadPngBtn.addEventListener('click', async () => {
    if (!state.imageResult) return;
    try {
      const blob = await canvasToPngBlob(refs.imageDepthCanvas);
      triggerDownload(blob, 'depth.png');
    } catch {
      showToast('导出失败');
    }
  });

  refs.extractVideoBtn.addEventListener('click', toggleVideoExtraction);

  refs.downloadFrameBtn.addEventListener('click', async () => {
    if (!refs.videoDepthCanvas.width) return;
    try {
      const blob = await canvasToPngBlob(refs.videoDepthCanvas);
      triggerDownload(blob, 'depth-frame.png');
    } catch {
      showToast('导出失败');
    }
  });

  refs.downloadVideoBtn.addEventListener('click', () => {
    if (!state.videoBlob) return;
    const ext = state.videoMimeType.includes('mp4') ? 'mp4' : 'webm';
    triggerDownload(state.videoBlob, `depth-video.${ext}`);
  });

  refs.videoPreview.addEventListener('seeked', () => {
    if (!state.videoReady || state.videoProcessing || !refs.videoPreview.paused) return;
    const token = state.requestToken;
    clearTimeout(state.seekTimer);
    state.seekTimer = setTimeout(() => {
      runVideoFrameEstimation(token);
    }, 180);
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
  resizeObserver.observe(refs.imageCompareView);

  function routeActiveFile(file) {
    if (state.activeTab === 'upscale') {
      upscaleView.handleFile(file);
    } else if (state.activeTab === 'compress') {
      compressView.handleFile(file);
    } else {
      handleFile(file);
    }
  }

  function clearDragFeedback() {
    refs.dropzone.classList.remove('is-dragover');
    upscaleView.setDragOver(false);
    compressView.setDragOver(false);
    refs.dropOverlay.classList.add('hidden');
  }

  window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    state.dragDepth += 1;
    if (state.activeTab === 'depth') {
      if (state.mode === 'empty') {
        refs.dropzone.classList.add('is-dragover');
      } else {
        refs.dropOverlayText.textContent = '松开以上传图片 / 视频';
        refs.dropOverlay.classList.remove('hidden');
      }
    } else if (state.activeTab === 'upscale') {
      if (upscaleView.isEmpty()) {
        upscaleView.setDragOver(true);
      } else {
        refs.dropOverlayText.textContent = '松开以上传图片';
        refs.dropOverlay.classList.remove('hidden');
      }
    } else if (state.activeTab === 'compress') {
      if (compressView.isEmpty()) {
        compressView.setDragOver(true);
      } else {
        refs.dropOverlayText.textContent = '松开以上传图片';
        refs.dropOverlay.classList.remove('hidden');
      }
    }
  });

  window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  });

  window.addEventListener('dragleave', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    state.dragDepth = Math.max(0, state.dragDepth - 1);
    if (state.dragDepth === 0) {
      clearDragFeedback();
    }
  });

  window.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    state.dragDepth = 0;
    clearDragFeedback();
    routeActiveFile(e.dataTransfer.files[0]);
  });

  window.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          routeActiveFile(file);
          break;
        }
      }
    }
  });

  refs.toast.addEventListener('click', () => {
    refs.toast.classList.add('hidden');
  });

  window.addEventListener('beforeunload', () => {
    resetCurrentMedia();
    depthClient.dispose();
    upscaleView.dispose();
    compressView.dispose();
  });

  syncModelSelect();
  syncToolbarControls();
  ensureModelLoaded(state.depthModelId).catch(() => {});

  // 宿主编辑器桥 API（host-bridge.js 的 daw:load-images / daw:export-request 消费，
  // main.js 挂到 window.__DAW_APP__；独立打开时无人调用，无副作用）
  return {
    setActiveTab,
    loadFile: routeActiveFile,
    async exportBlob() {
      if (state.activeTab === 'upscale') {
        return (await upscaleView.exportBlob?.()) || null;
      }
      if (state.activeTab === 'compress') {
        return compressView.exportBlob?.() || null;
      }
      if (!state.imageResult) return null;
      const canvas = document.createElement('canvas');
      renderDepthMap(state.imageResult, canvas, getRenderOptions());
      return canvasToPngBlob(canvas);
    },
  };
}
