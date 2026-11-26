import type {
  AssetMode,
  AutoDetectParams,
  EditorAction,
  FileTab,
  GridParams,
  HistorySnapshot,
  Rect,
  Slice,
  ViewportState,
} from '../types/editor';
import { createGridParams } from '../detect/gridSplit';
import { normalizeSlices } from '../slices/sliceOps';

// EditorAction 类型联合移至 types/editor.ts（本文件行数预算），此处 re-export 保持既有导入路径兼容。
export type { EditorAction };

export const MAX_HISTORY_STEPS = 100;
export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;

export interface EditorState {
  tabs: FileTab[];
  activeTabId: string | null;
}

export const initialEditorState: EditorState = {
  tabs: [],
  activeTabId: null,
};

export function createDefaultDetectParams(): AutoDetectParams {
  return {
    method: 'alpha',
    tolerance: 20,
    minArea: 36,
    padding: 0,
    outline: false,
    removeNested: true,
    referenceColor: [255, 255, 255],
  };
}

export function makeSnapshot(tab: FileTab): HistorySnapshot {
  return {
    // 浅拷贝切片时对多边形顶点做防御性深拷贝，避免快照与活动切片共享 points 数组。
    slices: tab.slices.map((s) => (s.points ? { ...s, points: s.points.map((p) => ({ ...p })) } : { ...s })),
    imageId: tab.imageId,
    width: tab.width,
    height: tab.height,
    gridParams: {
      ...tab.gridParams,
      rowGuides: [...tab.gridParams.rowGuides],
      colGuides: [...tab.gridParams.colGuides],
    },
  };
}

export function pushTabHistory(tab: FileTab): Pick<FileTab, 'undoStack' | 'redoStack' | 'dirty'> {
  const nextUndo = [...tab.undoStack, makeSnapshot(tab)];
  if (nextUndo.length > MAX_HISTORY_STEPS) {
    nextUndo.splice(0, nextUndo.length - MAX_HISTORY_STEPS);
  }
  return {
    undoStack: nextUndo,
    redoStack: [],
    dirty: true,
  };
}

export function createFileTab(params: {
  id: string;
  fileName: string;
  mimeType: string;
  imageId: string;
  width: number;
  height: number;
  thumbnailUrl: string;
  viewport: ViewportState;
  assetMode?: AssetMode;
  initialSlices?: Slice[];
}): FileTab {
  return {
    id: params.id,
    fileName: params.fileName,
    mimeType: params.mimeType,
    imageId: params.imageId,
    width: params.width,
    height: params.height,
    thumbnailUrl: params.thumbnailUrl,
    slices: params.initialSlices ? normalizeSlices(params.initialSlices) : [],
    selectedIds: [],
    hoveredId: null,
    viewport: params.viewport,
    assetMode: params.assetMode ?? 'ui',
    tool: 'select',
    detectParams: createDefaultDetectParams(),
    gridParams: createGridParams(params.width, params.height, 2, 2, 8),
    cropRect: null,
    typeFilter: 'all',
    searchQuery: '',
    dirty: false,
    undoStack: [],
    redoStack: [],
  };
}

function mapTab(state: EditorState, tabId: string, updater: (t: FileTab) => FileTab): EditorState {
  return {
    ...state,
    tabs: state.tabs.map((t) => (t.id === tabId ? updater(t) : t)),
  };
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'RESTORE_SESSION':
      // 统一路径模型：会话恢复时为无 points 的旧矩形切片补全 4 角隐式路径。
      return {
        tabs: action.tabs.map((t) => ({ ...t, slices: normalizeSlices(t.slices) })),
        activeTabId: action.activeTabId,
      };

    case 'ADD_TABS': {
      if (action.tabs.length === 0) return state;
      const merged = [...state.tabs, ...action.tabs.map((t) => ({ ...t, slices: normalizeSlices(t.slices) }))];
      return {
        tabs: merged,
        activeTabId: action.tabs[action.tabs.length - 1].id,
      };
    }

    case 'SET_ACTIVE_TAB':
      if (!state.tabs.some((t) => t.id === action.tabId)) return state;
      return { ...state, activeTabId: action.tabId };

    case 'CLOSE_TAB': {
      const idx = state.tabs.findIndex((t) => t.id === action.tabId);
      if (idx === -1) return state;
      const nextTabs = state.tabs.filter((t) => t.id !== action.tabId);
      let nextActive = state.activeTabId;
      if (state.activeTabId === action.tabId) {
        nextActive = nextTabs.length === 0 ? null : nextTabs[Math.min(idx, nextTabs.length - 1)].id;
      }
      return { tabs: nextTabs, activeTabId: nextActive };
    }

    case 'SET_VIEWPORT':
      return mapTab(state, action.tabId, (t) => ({ ...t, viewport: action.viewport }));

    case 'SET_ASSET_MODE':
      return mapTab(state, action.tabId, (t) => ({
        ...t,
        assetMode: action.assetMode,
        tool: action.assetMode === 'ui' && t.tool === 'grid' ? 'select' : t.tool,
      }));

    case 'SET_TOOL':
      return mapTab(state, action.tabId, (t) => ({
        ...t,
        tool: t.assetMode === 'ui' && action.tool === 'grid' ? t.tool : action.tool,
        cropRect: null,
      }));

    case 'SET_SELECTED':
      return mapTab(state, action.tabId, (t) => ({ ...t, selectedIds: action.selectedIds }));

    case 'SET_HOVERED':
      return mapTab(state, action.tabId, (t) => ({ ...t, hoveredId: action.hoveredId }));

    case 'SET_FILTER':
      return mapTab(state, action.tabId, (t) => ({
        ...t,
        typeFilter: action.typeFilter ?? t.typeFilter,
        searchQuery: action.searchQuery ?? t.searchQuery,
      }));

    case 'SET_CROP_RECT':
      return mapTab(state, action.tabId, (t) => ({ ...t, cropRect: action.cropRect }));

    case 'SET_DETECT_PARAMS':
      return mapTab(state, action.tabId, (t) => ({
        ...t,
        detectParams: { ...t.detectParams, ...action.params },
      }));

    case 'PREVIEW_SLICES':
      return mapTab(state, action.tabId, (t) => ({
        ...t,
        slices: action.slices,
        gridParams: action.gridParams ?? t.gridParams,
      }));

    case 'COMMIT_SLICES':
      return mapTab(state, action.tabId, (t) => ({
        ...t,
        ...pushTabHistory(t),
        imageId: action.newImageId ?? t.imageId,
        thumbnailUrl: action.thumbnailUrl ?? t.thumbnailUrl,
        slices: action.slices,
        selectedIds: action.selectedIds ?? t.selectedIds.filter((id) => action.slices.some((s) => s.id === id)),
        gridParams: action.gridParams ?? t.gridParams,
      }));

    case 'UPDATE_SLICE_PROP':
      return mapTab(state, action.tabId, (t) => {
        const hist = action.recordHistory ? pushTabHistory(t) : { dirty: true };
        return {
          ...t,
          ...hist,
          slices: t.slices.map((s) => (s.id === action.sliceId ? { ...s, ...action.patch } : s)),
        };
      });

    case 'COMMIT_CROP':
      return mapTab(state, action.tabId, (t) => ({
        ...t,
        ...pushTabHistory(t),
        imageId: action.newImageId,
        width: action.width,
        height: action.height,
        thumbnailUrl: action.thumbnailUrl,
        slices: action.slices,
        gridParams: action.gridParams,
        viewport: action.viewport,
        cropRect: null,
        selectedIds: [],
        tool: 'select',
      }));

    case 'UNDO':
      return mapTab(state, action.tabId, (t) => {
        if (t.undoStack.length === 0) return t;
        const prev = t.undoStack[t.undoStack.length - 1];
        const nextRedo = [...t.redoStack, makeSnapshot(t)].slice(-MAX_HISTORY_STEPS);
        return {
          ...t,
          // 归一化：旧会话快照可能保存的是无 points 的矩形切片。
          slices: normalizeSlices(prev.slices.map((s) => ({ ...s }))),
          imageId: prev.imageId,
          width: prev.width,
          height: prev.height,
          gridParams: prev.gridParams,
          selectedIds: [],
          cropRect: null,
          undoStack: t.undoStack.slice(0, -1),
          redoStack: nextRedo,
          dirty: t.undoStack.length > 1,
        };
      });

    case 'REDO':
      return mapTab(state, action.tabId, (t) => {
        if (t.redoStack.length === 0) return t;
        const next = t.redoStack[t.redoStack.length - 1];
        const nextUndo = [...t.undoStack, makeSnapshot(t)].slice(-MAX_HISTORY_STEPS);
        return {
          ...t,
          // 归一化：与 UNDO 相同，恢复快照时补全隐式四角路径。
          slices: normalizeSlices(next.slices.map((s) => ({ ...s }))),
          imageId: next.imageId,
          width: next.width,
          height: next.height,
          gridParams: next.gridParams,
          selectedIds: [],
          cropRect: null,
          undoStack: nextUndo,
          redoStack: t.redoStack.slice(0, -1),
          dirty: true,
        };
      });

    case 'MARK_SAVED':
      return mapTab(state, action.tabId, (t) => ({ ...t, dirty: false }));

    default:
      return state;
  }
}
