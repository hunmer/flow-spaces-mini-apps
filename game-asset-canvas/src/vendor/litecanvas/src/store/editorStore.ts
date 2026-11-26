import { create } from 'zustand';
import {
  BrushKind,
  CropAspectPreset,
  CropState,
  CutoutMode,
  DrawLayer,
  EditorDocument,
  EditorLayer,
  HistorySnapshot,
  ImageLayer,
  PaintLayer,
  PaintStroke,
  ShapeKind,
  ShapeLayer,
  ShapeStyleMode,
  TextLayer,
  TextPreset,
  ThemeMode,
  ToolType,
} from '../types/editor';
import {
  applyAspectRatioToCrop,
  applyCropToSnapshot,
  applyResizeToSnapshot,
  clampCropRect,
  clampZoom,
  flipSnapshot,
  parseAspectPreset,
  rotateSnapshot90,
} from '../utils/geometry';
import { TEXT_PRESETS } from '../utils/presets';

const THEME_STORAGE_KEY = 'lite-image-editor-theme';
const MAX_HISTORY = 50;

let idCounter = 1;
export function createId(prefix: string = 'id'): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

function cloneLayers(layers: EditorLayer[]): EditorLayer[] {
  return layers.map((layer) => {
    if (layer.type === 'draw') {
      return { ...layer, points: [...layer.points] };
    }
    if (layer.type === 'paint') {
      return {
        ...layer,
        strokes: layer.strokes.map((st) => ({ ...st, points: [...st.points] })),
      };
    }
    return { ...layer };
  });
}

function docPointToLayerLocal(
  x: number,
  y: number,
  layer: Pick<PaintLayer, 'x' | 'y' | 'rotation' | 'scaleX' | 'scaleY'>
): { x: number; y: number } {
  const dx = x - layer.x;
  const dy = y - layer.y;
  const rad = (-layer.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;
  return {
    x: rx / (layer.scaleX || 1),
    y: ry / (layer.scaleY || 1),
  };
}

function createSnapshotFromDoc(
  doc: Pick<EditorDocument, 'width' | 'height' | 'background' | 'cornerRadius' | 'layers'>
): HistorySnapshot {
  return {
    width: doc.width,
    height: doc.height,
    background: doc.background,
    cornerRadius: doc.cornerRadius,
    layers: cloneLayers(doc.layers),
  };
}

function pushSnapshotToDoc(doc: EditorDocument): EditorDocument {
  const truncated = doc.history.slice(0, doc.historyIndex + 1);
  const nextSnap = createSnapshotFromDoc(doc);
  const nextHistory = [...truncated, nextSnap];
  if (nextHistory.length > MAX_HISTORY) {
    nextHistory.shift();
  }
  return {
    ...doc,
    history: nextHistory,
    historyIndex: nextHistory.length - 1,
  };
}

function applySnapshotToDoc(doc: EditorDocument, snap: HistorySnapshot): EditorDocument {
  const cloned = cloneLayers(snap.layers);
  const selectedStillExists =
    doc.selectedLayerId && cloned.some((l) => l.id === doc.selectedLayerId);
  return {
    ...doc,
    width: snap.width,
    height: snap.height,
    background: snap.background,
    cornerRadius: snap.cornerRadius,
    layers: cloned,
    selectedLayerId: selectedStillExists ? doc.selectedLayerId : null,
  };
}

function loadInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function syncThemeClass(theme: ThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }
}

export interface EditorState {
  theme: ThemeMode;
  documents: EditorDocument[];
  activeDocId: string | null;

  activeTool: ToolType;
  isSpacePanning: boolean;
  leftDrawerOpen: boolean;
  rightPanelOpen: boolean;

  // Crop state for active document
  cropState: CropState;

  // Draw settings
  brushKind: BrushKind;
  brushColor: string;
  brushSize: number;

  // Shape settings
  shapeKind: ShapeKind;
  shapeStyleMode: ShapeStyleMode;
  shapeFill: string;
  shapeGradientStart: string;
  shapeGradientEnd: string;
  shapeStroke: string;
  shapeStrokeWidth: number;
  shapeCornerRadius: number;

  // Cutout settings
  cutoutMode: CutoutMode;
  cutoutKeyColor: string;
  isPickingCutoutColor: boolean;
  isRemovingBg: boolean;
  cutoutTolerance: number;
  cutoutFeather: number;
  cutoutError: string | null;

  // Clipboard
  clipboard: EditorLayer | null;

  // Inline text editing layer ID
  editingTextLayerId: string | null;

  // Actions
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;

  createBlankDocument: (
    name?: string,
    width?: number,
    height?: number,
    background?: string
  ) => string;
  openImageAsDocument: (
    name: string,
    src: string,
    naturalWidth: number,
    naturalHeight: number
  ) => string;
  addImageLayerToActiveDoc: (
    name: string,
    src: string,
    naturalWidth: number,
    naturalHeight: number
  ) => void;
  setActiveDoc: (docId: string) => void;
  closeDocument: (docId: string) => void;
  renameDocument: (docId: string, name: string) => void;

  setActiveTool: (tool: ToolType) => void;
  setSpacePanning: (panning: boolean) => void;
  setLeftDrawerOpen: (open: boolean) => void;
  setRightPanelOpen: (open: boolean) => void;
  setEditingTextLayerId: (id: string | null) => void;

  // Crop & Resize & Transform
  updateCropState: (partial: Partial<CropState>) => void;
  setCropAspectPreset: (preset: CropAspectPreset) => void;
  resetCropState: () => void;
  applyCrop: () => void;
  rotateDocument: (direction: 'cw' | 'ccw') => void;
  flipDocument: (axis: 'horizontal' | 'vertical') => void;
  resizeDocument: (
    targetWidth: number,
    targetHeight: number,
    scaleContent?: boolean
  ) => void;

  // Tool settings
  setBrushSettings: (
    partial: Partial<{
      brushKind: BrushKind;
      brushColor: string;
      brushSize: number;
    }>
  ) => void;
  setShapeSettings: (
    partial: Partial<{
      shapeKind: ShapeKind;
      shapeStyleMode: ShapeStyleMode;
      shapeFill: string;
      shapeGradientStart: string;
      shapeGradientEnd: string;
      shapeStroke: string;
      shapeStrokeWidth: number;
      shapeCornerRadius: number;
    }>
  ) => void;
  setCutoutSettings: (
    partial: Partial<{
      cutoutMode: CutoutMode;
      cutoutKeyColor: string;
      isPickingCutoutColor: boolean;
      isRemovingBg: boolean;
      cutoutTolerance: number;
      cutoutFeather: number;
      cutoutError: string | null;
    }>
  ) => void;

  // Layer creation & manipulation
  addBlankLayer: (name?: string) => string | null;
  clearPaintLayer: (layerId: string) => void;
  startDrawStroke: (x: number, y: number) => string | null;
  appendDrawStrokePoint: (layerId: string, x: number, y: number) => void;
  finishDrawStroke: () => void;

  addShapeLayer: (kind?: ShapeKind) => string | null;
  addTextLayer: (preset: TextPreset) => string | null;

  selectLayer: (layerId: string | null) => void;
  updateLayer: (
    layerId: string,
    partial: Partial<EditorLayer>,
    recordHistory?: boolean
  ) => void;
  commitHistory: () => void;
  deleteLayer: (layerId?: string) => void;
  duplicateLayer: (layerId?: string) => void;
  toggleLayerVisibility: (layerId: string) => void;
  toggleLayerLock: (layerId: string) => void;
  renameLayer: (layerId: string, name: string) => void;
  reorderLayers: (fromIndex: number, toIndex: number) => void;
  moveLayerStep: (layerId: string, direction: 'up' | 'down') => void;
  setDocumentBackground: (background: string) => void;
  applyCutoutToLayer: (layerId: string, transparentDataUrl: string) => void;
  applyStrokeToLayer: (layerId: string, strokedDataUrl: string) => void;

  // Clipboard
  copySelectedLayer: () => void;
  cutSelectedLayer: () => void;
  pasteLayer: () => void;

  // Undo / Redo
  undo: () => void;
  redo: () => void;

  // Viewport
  setViewport: (zoom: number, panX: number, panY: number) => void;
  zoomStep: (deltaFactor: number, viewportW?: number, viewportH?: number) => void;
}

function makeDefaultCrop(width: number, height: number, cornerRadius: number = 0): CropState {
  return {
    left: 0,
    top: 0,
    width,
    height,
    aspectPreset: 'free',
    straighten: 0,
    cornerRadius,
  };
}

const initialTheme = loadInitialTheme();
syncThemeClass(initialTheme);

export const useEditorStore = create<EditorState>((set, get) => ({
  theme: initialTheme,
  documents: [],
  activeDocId: null,

  activeTool: 'select',
  isSpacePanning: false,
  leftDrawerOpen: false,
  rightPanelOpen: true,

  cropState: makeDefaultCrop(960, 640, 0),

  brushKind: 'pencil',
  brushColor: '#2563EB',
  brushSize: 6,

  shapeKind: 'rect',
  shapeStyleMode: 'filled',
  shapeFill: '#2563EB',
  shapeGradientStart: '#2563EB',
  shapeGradientEnd: '#06B6D4',
  shapeStroke: '#0F172A',
  shapeStrokeWidth: 3,
  shapeCornerRadius: 12,

  cutoutMode: 'color',
  cutoutKeyColor: '#00FF00',
  isPickingCutoutColor: false,
  isRemovingBg: false,
  cutoutTolerance: 42,
  cutoutFeather: 2,
  cutoutError: null,

  clipboard: null,
  editingTextLayerId: null,

  setTheme: (theme) => {
    syncThemeClass(theme);
    set({ theme });
  },

  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'light' ? 'dark' : 'light';
    syncThemeClass(next);
    set({ theme: next });
  },

  createBlankDocument: (
    name = '未命名画布.png',
    width = 1080,
    height = 720,
    background = '#FFFFFF'
  ) => {
    const id = createId('doc');
    const initialSnap: HistorySnapshot = {
      width,
      height,
      background,
      cornerRadius: 0,
      layers: [],
    };
    const doc: EditorDocument = {
      id,
      name,
      width,
      height,
      background,
      cornerRadius: 0,
      layers: [],
      selectedLayerId: null,
      history: [initialSnap],
      historyIndex: 0,
      zoom: 0.85,
      panX: 60,
      panY: 48,
    };
    set((state) => ({
      documents: [...state.documents, doc],
      activeDocId: id,
      cropState: makeDefaultCrop(width, height, 0),
      editingTextLayerId: null,
    }));
    return id;
  },

  openImageAsDocument: (name, src, naturalWidth, naturalHeight) => {
    const id = createId('doc');
    const layerId = createId('img');
    const safeW = Math.max(32, Math.round(naturalWidth));
    const safeH = Math.max(32, Math.round(naturalHeight));
    const imageLayer: ImageLayer = {
      id: layerId,
      name: '背景图片',
      type: 'image',
      src,
      naturalWidth: safeW,
      naturalHeight: safeH,
      x: 0,
      y: 0,
      width: safeW,
      height: safeH,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      visible: true,
      locked: false,
    };
    const initialSnap: HistorySnapshot = {
      width: safeW,
      height: safeH,
      background: 'transparent',
      cornerRadius: 0,
      layers: cloneLayers([imageLayer]),
    };
    const doc: EditorDocument = {
      id,
      name,
      width: safeW,
      height: safeH,
      background: 'transparent',
      cornerRadius: 0,
      layers: [imageLayer],
      selectedLayerId: layerId,
      history: [initialSnap],
      historyIndex: 0,
      zoom: 0.85,
      panX: 60,
      panY: 48,
    };
    set((state) => ({
      documents: [...state.documents, doc],
      activeDocId: id,
      cropState: makeDefaultCrop(safeW, safeH, 0),
      editingTextLayerId: null,
    }));
    return id;
  },

  addImageLayerToActiveDoc: (name, src, naturalWidth, naturalHeight) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) {
      get().openImageAsDocument(name, src, naturalWidth, naturalHeight);
      return;
    }

    const maxDim = Math.min(doc.width * 0.8, doc.height * 0.8);
    const scale = Math.min(
      1,
      maxDim / Math.max(1, naturalWidth),
      maxDim / Math.max(1, naturalHeight)
    );
    const w = Math.max(24, Math.round(naturalWidth * scale));
    const h = Math.max(24, Math.round(naturalHeight * scale));
    const layerId = createId('img');
    const newLayer: ImageLayer = {
      id: layerId,
      name: name.replace(/\.[^.]+$/, '') || '图片图层',
      type: 'image',
      src,
      naturalWidth,
      naturalHeight,
      x: Math.round((doc.width - w) / 2),
      y: Math.round((doc.height - h) / 2),
      width: w,
      height: h,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      visible: true,
      locked: false,
    };

    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          layers: [...d.layers, newLayer],
          selectedLayerId: layerId,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  setActiveDoc: (docId) => {
    const target = get().documents.find((d) => d.id === docId);
    if (!target) return;
    set({
      activeDocId: docId,
      cropState: makeDefaultCrop(target.width, target.height, target.cornerRadius),
      editingTextLayerId: null,
      cutoutError: null,
      isPickingCutoutColor: false,
    });
  },

  closeDocument: (docId) => {
    set((state) => {
      const idx = state.documents.findIndex((d) => d.id === docId);
      if (idx === -1) return state;
      const remaining = state.documents.filter((d) => d.id !== docId);
      let nextActiveId = state.activeDocId;
      if (state.activeDocId === docId) {
        const fallback = remaining[idx] || remaining[idx - 1] || null;
        nextActiveId = fallback ? fallback.id : null;
      }
      const nextActiveDoc = remaining.find((d) => d.id === nextActiveId);
      return {
        documents: remaining,
        activeDocId: nextActiveId,
        cropState: nextActiveDoc
          ? makeDefaultCrop(
              nextActiveDoc.width,
              nextActiveDoc.height,
              nextActiveDoc.cornerRadius
            )
          : state.cropState,
        editingTextLayerId: null,
      };
    });
  },

  renameDocument: (docId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((state) => ({
      documents: state.documents.map((d) =>
        d.id === docId ? { ...d, name: trimmed } : d
      ),
    }));
  },

  setActiveTool: (tool) => {
    const state = get();
    const activeDoc = state.documents.find((d) => d.id === state.activeDocId);
    const drawerTools: ToolType[] = ['crop', 'resize', 'draw', 'shape', 'text', 'cutout', 'innerStroke'];
    const shouldOpenDrawer = drawerTools.includes(tool);

    set({
      activeTool: tool,
      leftDrawerOpen: shouldOpenDrawer,
      editingTextLayerId: null,
      cutoutError: null,
      isPickingCutoutColor: tool === 'cutout' ? state.isPickingCutoutColor : false,
      cropState:
        tool === 'crop' && activeDoc
          ? makeDefaultCrop(activeDoc.width, activeDoc.height, activeDoc.cornerRadius)
          : state.cropState,
    });
  },

  setSpacePanning: (panning) => set({ isSpacePanning: panning }),
  setLeftDrawerOpen: (open) => set({ leftDrawerOpen: open }),
  setRightPanelOpen: (open) => set({ rightPanelOpen: open }),
  setEditingTextLayerId: (id) => set({ editingTextLayerId: id }),

  updateCropState: (partial) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return;

    const merged = { ...state.cropState, ...partial };
    const ratio = parseAspectPreset(merged.aspectPreset);
    const clamped = clampCropRect(merged, doc.width, doc.height, ratio);
    const maxRadius = Math.floor(Math.min(clamped.width, clamped.height) / 2);

    set({
      cropState: {
        ...merged,
        ...clamped,
        straighten: Math.max(-45, Math.min(45, merged.straighten)),
        cornerRadius: Math.max(0, Math.min(maxRadius, Math.round(merged.cornerRadius))),
      },
    });
  },

  setCropAspectPreset: (preset) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return;
    set({
      cropState: applyAspectRatioToCrop(state.cropState, preset, doc.width, doc.height),
    });
  },

  resetCropState: () => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return;
    set({
      cropState: makeDefaultCrop(doc.width, doc.height, doc.cornerRadius),
    });
  },

  applyCrop: () => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return;

    const currentSnap = createSnapshotFromDoc(doc);
    const nextSnap = applyCropToSnapshot(currentSnap, state.cropState);

    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const applied = applySnapshotToDoc(d, nextSnap);
        return pushSnapshotToDoc(applied);
      }),
      cropState: makeDefaultCrop(nextSnap.width, nextSnap.height, nextSnap.cornerRadius),
      activeTool: 'select',
      leftDrawerOpen: false,
    }));
  },

  rotateDocument: (direction) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return;

    const currentSnap = createSnapshotFromDoc(doc);
    const nextSnap = rotateSnapshot90(currentSnap, direction);

    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const applied = applySnapshotToDoc(d, nextSnap);
        return pushSnapshotToDoc(applied);
      }),
      cropState: makeDefaultCrop(nextSnap.width, nextSnap.height, nextSnap.cornerRadius),
    }));
  },

  flipDocument: (axis) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return;

    const currentSnap = createSnapshotFromDoc(doc);
    const nextSnap = flipSnapshot(currentSnap, axis);

    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const applied = applySnapshotToDoc(d, nextSnap);
        return pushSnapshotToDoc(applied);
      }),
    }));
  },

  resizeDocument: (targetWidth, targetHeight, scaleContent = true) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return;

    const currentSnap = createSnapshotFromDoc(doc);
    const nextSnap = applyResizeToSnapshot(
      currentSnap,
      targetWidth,
      targetHeight,
      scaleContent
    );

    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const applied = applySnapshotToDoc(d, nextSnap);
        return pushSnapshotToDoc(applied);
      }),
      cropState: makeDefaultCrop(nextSnap.width, nextSnap.height, nextSnap.cornerRadius),
    }));
  },

  setBrushSettings: (partial) => set((s) => ({ ...s, ...partial })),
  setShapeSettings: (partial) => set((s) => ({ ...s, ...partial })),
  setCutoutSettings: (partial) => set((s) => ({ ...s, ...partial })),

  addBlankLayer: (customName) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return null;

    const blankCount = doc.layers.filter((l) => l.type === 'paint').length + 1;
    const layerId = createId('paint');
    const newBlank: PaintLayer = {
      id: layerId,
      name: customName?.trim() || `空白图层 ${blankCount}`,
      type: 'paint',
      x: 0,
      y: 0,
      width: doc.width,
      height: doc.height,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      visible: true,
      locked: false,
      strokes: [],
    };

    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          layers: [...d.layers, newBlank],
          selectedLayerId: layerId,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
    return layerId;
  },

  clearPaintLayer: (layerId) => {
    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          layers: d.layers.map((l) =>
            l.id === layerId && l.type === 'paint' ? { ...l, strokes: [] } : l
          ),
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  startDrawStroke: (x, y) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return null;

    // If a visible, unlocked blank PaintLayer is selected, draw/erase inside it
    const selected = doc.selectedLayerId
      ? doc.layers.find((l) => l.id === doc.selectedLayerId)
      : null;

    if (selected && selected.type === 'paint' && selected.visible && !selected.locked) {
      const strokeId = createId('stroke');
      const localPt = docPointToLayerLocal(x, y, selected);
      const newPaintStroke: PaintStroke = {
        id: strokeId,
        points: [localPt.x, localPt.y, localPt.x + 0.1, localPt.y + 0.1],
        stroke: state.brushColor,
        strokeWidth: state.brushSize,
        brushKind: state.brushKind,
        tension: 0.45,
        opacity: state.brushKind === 'marker' ? 0.45 : 1,
      };

      set((s) => ({
        documents: s.documents.map((d) =>
          d.id === s.activeDocId
            ? {
                ...d,
                layers: d.layers.map((l) =>
                  l.id === selected.id && l.type === 'paint'
                    ? { ...l, strokes: [...l.strokes, newPaintStroke] }
                    : l
                ),
              }
            : d
        ),
      }));
      return `paint:${selected.id}:${strokeId}`;
    }

    const layerId = createId('draw');
    const kindLabels: Record<BrushKind, string> = {
      pencil: '铅笔笔触',
      marker: '马克笔笔触',
      soft: '柔边画笔',
      eraser: '橡皮擦除',
    };

    const newStroke: DrawLayer = {
      id: layerId,
      name: kindLabels[state.brushKind],
      type: 'draw',
      x: 0,
      y: 0,
      width: doc.width,
      height: doc.height,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: state.brushKind === 'marker' ? 0.45 : 1,
      visible: true,
      locked: false,
      points: [x, y, x + 0.1, y + 0.1],
      stroke: state.brushColor,
      strokeWidth: state.brushSize,
      brushKind: state.brushKind,
      tension: 0.45,
    };

    set((s) => ({
      documents: s.documents.map((d) =>
        d.id === s.activeDocId
          ? {
              ...d,
              layers: [...d.layers, newStroke],
              selectedLayerId: null,
            }
          : d
      ),
    }));
    return layerId;
  },

  appendDrawStrokePoint: (layerId, x, y) => {
    if (layerId.startsWith('paint:')) {
      const [, paintLayerId, strokeId] = layerId.split(':');
      set((s) => ({
        documents: s.documents.map((d) => {
          if (d.id !== s.activeDocId) return d;
          return {
            ...d,
            layers: d.layers.map((l) => {
              if (l.id !== paintLayerId || l.type !== 'paint') return l;
              const localPt = docPointToLayerLocal(x, y, l);
              return {
                ...l,
                strokes: l.strokes.map((st) =>
                  st.id === strokeId
                    ? { ...st, points: [...st.points, localPt.x, localPt.y] }
                    : st
                ),
              };
            }),
          };
        }),
      }));
      return;
    }

    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        return {
          ...d,
          layers: d.layers.map((l) =>
            l.id === layerId && l.type === 'draw'
              ? { ...l, points: [...l.points, x, y] }
              : l
          ),
        };
      }),
    }));
  },

  finishDrawStroke: () => {
    get().commitHistory();
  },

  addShapeLayer: (kindOverride) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return null;

    const kind = kindOverride || state.shapeKind;
    const shapeNames: Record<ShapeKind, string> = {
      rect: '矩形',
      circle: '圆形',
      triangle: '三角形',
      ellipse: '椭圆',
      star: '五角星',
      polygon: '六边形',
      diamond: '菱形',
      arrow: '箭头',
    };

    const baseSize = Math.round(Math.min(doc.width, doc.height) * 0.26);
    const width = kind === 'ellipse' || kind === 'arrow' ? Math.round(baseSize * 1.45) : baseSize;
    const height = kind === 'arrow' ? Math.round(baseSize * 0.5) : baseSize;
    const layerId = createId('shape');

    const newShape: ShapeLayer = {
      id: layerId,
      name: shapeNames[kind],
      type: 'shape',
      shapeKind: kind,
      styleMode: state.shapeStyleMode,
      fill: state.shapeFill,
      gradientStart: state.shapeGradientStart,
      gradientEnd: state.shapeGradientEnd,
      stroke:
        state.shapeStyleMode === 'outline' ? state.shapeFill : state.shapeStroke,
      strokeWidth:
        state.shapeStyleMode === 'outline'
          ? Math.max(3, state.shapeStrokeWidth)
          : state.shapeStrokeWidth,
      cornerRadius: kind === 'rect' ? state.shapeCornerRadius : 0,
      x: Math.round((doc.width - width) / 2),
      y: Math.round((doc.height - height) / 2),
      width,
      height,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      visible: true,
      locked: false,
    };

    set((s) => ({
      activeTool: 'select',
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          layers: [...d.layers, newShape],
          selectedLayerId: layerId,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
    return layerId;
  },

  addTextLayer: (preset) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return null;

    const meta = TEXT_PRESETS.find((p) => p.id === preset) || TEXT_PRESETS[0];
    const layerId = createId('text');
    const width = Math.min(doc.width - 40, Math.max(240, meta.defaults.fontSize * 7));
    const height = Math.round(meta.defaults.fontSize * 1.45);

    const newText: TextLayer = {
      id: layerId,
      name: `文本 (${meta.label})`,
      type: 'text',
      text: meta.sampleText,
      preset: meta.id,
      fontFamily: meta.defaults.fontFamily,
      fontSize: meta.defaults.fontSize,
      fontStyle: meta.defaults.fontStyle,
      fill: meta.defaults.fill,
      stroke: meta.defaults.stroke,
      strokeWidth: meta.defaults.strokeWidth,
      letterSpacing: meta.defaults.letterSpacing,
      align: 'center',
      x: Math.round((doc.width - width) / 2),
      y: Math.round((doc.height - height) / 2),
      width,
      height,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      visible: true,
      locked: false,
    };

    set((s) => ({
      activeTool: 'select',
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          layers: [...d.layers, newText],
          selectedLayerId: layerId,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
    return layerId;
  },

  selectLayer: (layerId) => {
    set((s) => ({
      editingTextLayerId:
        s.editingTextLayerId && s.editingTextLayerId !== layerId
          ? null
          : s.editingTextLayerId,
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        if (layerId) {
          const target = d.layers.find((l) => l.id === layerId);
          if (target?.locked) return d;
        }
        return { ...d, selectedLayerId: layerId };
      }),
    }));
  },

  updateLayer: (layerId, partial, recordHistory = true) => {
    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          layers: d.layers.map((l) =>
            l.id === layerId ? ({ ...l, ...partial } as EditorLayer) : l
          ),
        };
        return recordHistory ? pushSnapshotToDoc(updated) : updated;
      }),
    }));
  },

  commitHistory: () => {
    set((s) => ({
      documents: s.documents.map((d) =>
        d.id === s.activeDocId ? pushSnapshotToDoc(d) : d
      ),
    }));
  },

  deleteLayer: (targetLayerId) => {
    set((s) => ({
      editingTextLayerId: null,
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const idToRemove = targetLayerId ?? d.selectedLayerId;
        if (!idToRemove) return d;
        const target = d.layers.find((l) => l.id === idToRemove);
        if (!target || (target.locked && !targetLayerId)) return d;
        const updated: EditorDocument = {
          ...d,
          layers: d.layers.filter((l) => l.id !== idToRemove),
          selectedLayerId:
            d.selectedLayerId === idToRemove ? null : d.selectedLayerId,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  duplicateLayer: (targetLayerId) => {
    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const idToCopy = targetLayerId ?? d.selectedLayerId;
        if (!idToCopy) return d;
        const orig = d.layers.find((l) => l.id === idToCopy);
        if (!orig) return d;
        const copyId = createId(orig.type);
        const cloned: EditorLayer =
          orig.type === 'draw'
            ? {
                ...orig,
                id: copyId,
                name: `${orig.name} 副本`,
                x: orig.x + 18,
                y: orig.y + 18,
                locked: false,
                points: [...orig.points],
              }
            : orig.type === 'paint'
            ? {
                ...orig,
                id: copyId,
                name: `${orig.name} 副本`,
                x: orig.x + 18,
                y: orig.y + 18,
                locked: false,
                strokes: orig.strokes.map((st) => ({
                  ...st,
                  points: [...st.points],
                })),
              }
            : {
                ...orig,
                id: copyId,
                name: `${orig.name} 副本`,
                x: orig.x + 18,
                y: orig.y + 18,
                locked: false,
              };
        const updated: EditorDocument = {
          ...d,
          layers: [...d.layers, cloned],
          selectedLayerId: copyId,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  toggleLayerVisibility: (layerId) => {
    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          layers: d.layers.map((l) =>
            l.id === layerId ? { ...l, visible: !l.visible } : l
          ),
          selectedLayerId:
            d.selectedLayerId === layerId ? null : d.selectedLayerId,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  toggleLayerLock: (layerId) => {
    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const target = d.layers.find((l) => l.id === layerId);
        const willLock = target ? !target.locked : false;
        const updated: EditorDocument = {
          ...d,
          layers: d.layers.map((l) =>
            l.id === layerId ? { ...l, locked: willLock } : l
          ),
          selectedLayerId:
            willLock && d.selectedLayerId === layerId ? null : d.selectedLayerId,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  renameLayer: (layerId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          layers: d.layers.map((l) =>
            l.id === layerId ? { ...l, name: trimmed } : l
          ),
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  reorderLayers: (fromIndex, toIndex) => {
    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        if (
          fromIndex < 0 ||
          fromIndex >= d.layers.length ||
          toIndex < 0 ||
          toIndex >= d.layers.length ||
          fromIndex === toIndex
        ) {
          return d;
        }
        const nextLayers = [...d.layers];
        const [moved] = nextLayers.splice(fromIndex, 1);
        nextLayers.splice(toIndex, 0, moved);
        const updated: EditorDocument = {
          ...d,
          layers: nextLayers,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  moveLayerStep: (layerId, direction) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return;
    const idx = doc.layers.findIndex((l) => l.id === layerId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
    if (targetIdx < 0 || targetIdx >= doc.layers.length) return;
    get().reorderLayers(idx, targetIdx);
  },

  setDocumentBackground: (background) => {
    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          background,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  applyCutoutToLayer: (layerId, transparentDataUrl) => {
    set((s) => ({
      isRemovingBg: false,
      cutoutError: null,
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          background: 'transparent',
          layers: d.layers.map((l) =>
            l.id === layerId && l.type === 'image'
              ? {
                  ...l,
                  src: transparentDataUrl,
                  name: l.name.includes('抠图') ? l.name : `${l.name} (透明抠图)`,
                }
              : l
          ),
          selectedLayerId: layerId,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  applyStrokeToLayer: (layerId, strokedDataUrl) => {
    set((s) => ({
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          layers: d.layers.map((l) =>
            l.id === layerId && l.type === 'image'
              ? {
                  ...l,
                  src: strokedDataUrl,
                  name: l.name.includes('内描边')
                    ? l.name
                    : `${l.name} (内描边)`,
                }
              : l
          ),
          selectedLayerId: layerId,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  copySelectedLayer: () => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc || !doc.selectedLayerId) return;
    const layer = doc.layers.find((l) => l.id === doc.selectedLayerId);
    if (!layer) return;
    const cloned = cloneLayers([layer])[0];
    set({ clipboard: cloned });
  },

  cutSelectedLayer: () => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc || !doc.selectedLayerId) return;
    const layer = doc.layers.find((l) => l.id === doc.selectedLayerId);
    if (!layer || layer.locked) return;
    const cloned = cloneLayers([layer])[0];
    set({ clipboard: cloned });
    get().deleteLayer(layer.id);
  },

  pasteLayer: () => {
    const state = get();
    const clip = state.clipboard;
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!clip || !doc) return;

    const newId = createId(clip.type);
    const pasted: EditorLayer =
      clip.type === 'draw'
        ? {
            ...clip,
            id: newId,
            name: `${clip.name} 粘贴`,
            x: clip.x + 20,
            y: clip.y + 20,
            locked: false,
            visible: true,
            points: [...clip.points],
          }
        : clip.type === 'paint'
        ? {
            ...clip,
            id: newId,
            name: `${clip.name} 粘贴`,
            x: clip.x + 20,
            y: clip.y + 20,
            locked: false,
            visible: true,
            strokes: clip.strokes.map((st) => ({
              ...st,
              points: [...st.points],
            })),
          }
        : {
            ...clip,
            id: newId,
            name: `${clip.name} 粘贴`,
            x: clip.x + 20,
            y: clip.y + 20,
            locked: false,
            visible: true,
          };

    set((s) => ({
      clipboard: pasted,
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        const updated: EditorDocument = {
          ...d,
          layers: [...d.layers, pasted],
          selectedLayerId: newId,
        };
        return pushSnapshotToDoc(updated);
      }),
    }));
  },

  undo: () => {
    set((s) => ({
      editingTextLayerId: null,
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        if (d.historyIndex <= 0) return d;
        const prevIdx = d.historyIndex - 1;
        const snap = d.history[prevIdx];
        const restored = applySnapshotToDoc(d, snap);
        return {
          ...restored,
          historyIndex: prevIdx,
        };
      }),
    }));
  },

  redo: () => {
    set((s) => ({
      editingTextLayerId: null,
      documents: s.documents.map((d) => {
        if (d.id !== s.activeDocId) return d;
        if (d.historyIndex >= d.history.length - 1) return d;
        const nextIdx = d.historyIndex + 1;
        const snap = d.history[nextIdx];
        const restored = applySnapshotToDoc(d, snap);
        return {
          ...restored,
          historyIndex: nextIdx,
        };
      }),
    }));
  },

  setViewport: (zoom, panX, panY) => {
    const safeZoom = clampZoom(zoom);
    set((s) => ({
      documents: s.documents.map((d) =>
        d.id === s.activeDocId
          ? { ...d, zoom: safeZoom, panX: Math.round(panX), panY: Math.round(panY) }
          : d
      ),
    }));
  },

  zoomStep: (deltaFactor, viewportW = 960, viewportH = 680) => {
    const state = get();
    const doc = state.documents.find((d) => d.id === state.activeDocId);
    if (!doc) return;

    const oldZoom = doc.zoom;
    const newZoom = clampZoom(oldZoom * deltaFactor);
    const centerX = viewportW / 2;
    const centerY = viewportH / 2;
    const mousePointTo = {
      x: (centerX - doc.panX) / oldZoom,
      y: (centerY - doc.panY) / oldZoom,
    };
    const nextPanX = centerX - mousePointTo.x * newZoom;
    const nextPanY = centerY - mousePointTo.y * newZoom;
    get().setViewport(newZoom, nextPanX, nextPanY);
  },
}));
