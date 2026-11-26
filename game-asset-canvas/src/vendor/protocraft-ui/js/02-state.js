/* ProtoCraft UI 原型绘制工坊 — 由 protocraft_ui.html 拆分。经典 script 共享全局作用域，按编号顺序加载。 */
    /* ======================================================================
       2. 应用全局状态
       ====================================================================== */
    const state = {
      canvasW: 1280,
      canvasH: 720,
      canvasBg: '#FFFFFF',
      ratioPreset: '16:9',
      zoom: 0.72,
      panX: 60,
      panY: 40,

      tool: 'select',
      placingComponentType: null, // 当点击左侧组件进入绘制填充模式时使用
      showAnnotations: true,
      smartGuidesEnabled: true,

      // 默认绘图样式（用于画笔、钢笔、预设形状）
      drawStyle: {
        fill: '#EFF6FF',
        stroke: '#2563EB',
        strokeWidth: 2,
        radius: 8,
        fontSize: 16,
        textColor: '#1E293B',
        brushColor: '#1E293B',
        brushWidth: 3
      },

      elements: [],
      selectedIds: [],
      clipboard: [],

      // 多页面：每个页面独立保存画布尺寸/背景与元素；state.elements 始终是当前页 elements 数组的引用
      pages: [],
      activePageId: null,
      // 宿主 AI 生成 UI 图（来自节点 uiImages，[{id,url,label}]），与页面并列展示在顶部缩略图条
      uiImages: [],

      // 当前页面参考图 AI 识别状态：null | pageId
      uiAnalysisPending: null,

      // 文生 UI 占位状态（运行态，不入历史/序列化）：
      // null | { parentId, childId, text, startedAt, error? }——childId 指向占位子页面
      textUiPending: null,
      // 宿主生成任务进行中标记（{prompt,startedAt} | null），缩略图条显示生成中占位
      uiGenPending: null,
      // 当前以查看模式展示的 UI 图 id（null = 编辑画布模式）
      activeUiImageId: null,

      // 历史记录栈
      history: [],
      historyIndex: -1,

      // 实时交互状态
      spacePressed: false,
      altPressed: false,
      interaction: null, // 当前拖拽/缩放/框选/绘图/橡皮擦状态
      penDraft: null,    // { nodes: [{x,y,inX,inY,outX,outY}], cursor: {x,y}, draggingHandle: bool }
      smartGuides: [],   // [{ type:'v'|'h', pos, start, end, isCenter }]
      eraserTrail: [],
      eraserMarkedIds: new Set(),

      activeLeftTab: 'components'
    };

    /* ======================================================================
       3. DOM 引用
       ====================================================================== */
    const dom = {
      viewport: document.getElementById('viewport'),
      artboardWrapper: document.getElementById('artboard-wrapper'),
      artboard: document.getElementById('artboard'),
      artboardSvg: document.getElementById('artboard-svg'),
      layerElements: document.getElementById('layer-elements'),
      layerAnnotations: document.getElementById('layer-annotations'),
      overlaySvg: document.getElementById('overlay-svg'),
      selectionToolbar: document.getElementById('selection-toolbar'),
      stripItems: document.getElementById('strip-items'),
      uiImageViewer: document.getElementById('ui-image-viewer'),
      uiImageViewerImg: document.getElementById('ui-image-viewer-img'),
      uiImageViewerClose: document.getElementById('ui-image-viewer-close'),
      uiImageViewerDownload: document.getElementById('ui-image-viewer-download'),
      uiImageViewerImport: document.getElementById('ui-image-viewer-import'),
      uiImageViewerEdit: document.getElementById('ui-image-viewer-edit'),
      uiImageViewerCompare: document.getElementById('ui-image-viewer-compare'),
      uiImageViewerDelete: document.getElementById('ui-image-viewer-delete'),
      compareViewer: document.getElementById('ui-compare-viewer'),
      compareStage: document.getElementById('compare-stage'),
      compareFrame: document.getElementById('compare-frame'),
      compareBeforeImg: document.getElementById('compare-before-img'),
      compareAfterImg: document.getElementById('compare-after-img'),
      compareDivider: document.getElementById('compare-divider'),
      compareClose: document.getElementById('ui-compare-close'),
      compareOpen: document.getElementById('ui-compare-open'),
      modalCancelGen: document.getElementById('modal-cancel-gen'),
      cancelGenDismiss: document.getElementById('cancel-gen-dismiss'),
      cancelGenConfirm: document.getElementById('cancel-gen-confirm'),
      inlineEditor: document.getElementById('inline-editor'),

      ratioPreset: document.getElementById('ratio-preset'),
      canvasWInput: document.getElementById('canvas-w-input'),
      canvasHInput: document.getElementById('canvas-h-input'),

      btnUndo: document.getElementById('btn-undo'),
      btnRedo: document.getElementById('btn-redo'),
      btnZoomOut: document.getElementById('btn-zoom-out'),
      btnZoomIn: document.getElementById('btn-zoom-in'),
      btnZoomReset: document.getElementById('btn-zoom-reset'),
      btnZoomFit: document.getElementById('btn-zoom-fit'),

      btnThemeToggle: document.getElementById('btn-theme-toggle'),
      btnExportPng: document.getElementById('btn-export-png'),
      btnClearCanvas: document.getElementById('btn-clear-canvas'),

      tabComponents: document.getElementById('tab-components'),
      tabLayers: document.getElementById('tab-layers'),
      tabPages: document.getElementById('tab-pages'),
      panelComponents: document.getElementById('panel-components'),
      panelLayers: document.getElementById('panel-layers'),
      panelPages: document.getElementById('panel-pages'),
      componentGrid: document.getElementById('component-grid'),
      layerList: document.getElementById('layer-list'),
      layerCount: document.getElementById('layer-count'),
      pageList: document.getElementById('page-list'),
      pageCount: document.getElementById('page-count'),
      btnAddPage: document.getElementById('btn-add-page'),
      modalNewPage: document.getElementById('modal-new-page'),
      newPageBody: document.getElementById('new-page-body'),
      closeNewPageModal: document.getElementById('close-new-page-modal'),

      modalGenOpts: document.getElementById('modal-gen-opts'),
      genOptsAnnotations: document.getElementById('gen-opts-annotations'),
      genOptsLayout: document.getElementById('gen-opts-layout'),
      genOptsConfirm: document.getElementById('gen-opts-confirm'),
      genOptsCancel: document.getElementById('gen-opts-cancel'),
      genOptsCancelX: document.getElementById('gen-opts-cancel-x'),

      btnAiGen: document.getElementById('btn-ai-gen'),
      aiGenMenu: document.getElementById('ai-gen-menu'),
      modalTextUi: document.getElementById('modal-text-ui'),
      textUiInput: document.getElementById('text-ui-input'),
      textUiConfirm: document.getElementById('text-ui-confirm'),
      textUiCancel: document.getElementById('text-ui-cancel'),
      textUiCancelX: document.getElementById('text-ui-cancel-x'),

      btnExportNode: document.getElementById('btn-export-node'),
      modalExportNode: document.getElementById('modal-export-node'),
      cancelExportNode: document.getElementById('cancel-export-node'),
      confirmExportNode: document.getElementById('confirm-export-node'),
      nodeExportIncludeAnnotations: document.getElementById('node-export-include-annotations'),
      nodeExportScale: document.getElementById('node-export-scale'),

      inspectorContent: document.getElementById('inspector-content'),
      statusModeBadge: document.getElementById('status-mode-badge'),
      btnExitMode: document.getElementById('btn-exit-mode'),

      modalExportPng: document.getElementById('modal-export-png'),
      closeExportModal: document.getElementById('close-export-modal'),
      cancelExportPng: document.getElementById('cancel-export-png'),
      confirmExportPng: document.getElementById('confirm-export-png'),
      exportIncludeAnnotations: document.getElementById('export-include-annotations'),
      exportScale: document.getElementById('export-scale'),

      modalClear: document.getElementById('modal-clear'),
      cancelClear: document.getElementById('cancel-clear'),
      confirmClear: document.getElementById('confirm-clear'),

      toastContainer: document.getElementById('toast-container')
    };
