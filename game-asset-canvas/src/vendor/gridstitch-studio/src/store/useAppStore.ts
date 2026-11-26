import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CropRect,
  CutoutConfig,
  CutoutOverride,
  Frame,
  FrameTransforms,
  FrameTransformsPatch,
  GridConfig,
  GridPos,
  LayoutTemplate,
  MergedCell,
  Preset,
  SortMode,
  ThemeMode,
  ToastItem,
  VideoPlaybackState,
} from '../types';
import {
  cloneCutoutConfig,
  cloneGridConfig,
  createPresetRecord,
  getInitialSessionConfig,
  loadPresets,
  loadTheme,
  MAX_PRESETS,
  parseImportedPresets,
  saveLastConfig,
  savePresets,
  saveTheme,
  serializePresets,
} from './presets';

const MAX_HISTORY = 50;
const MAX_FRAMES = 512;

export function naturalCompare(a: string, b: string): number {
  const re = /(\d+)|(\D+)/g;
  const partsA = a.match(re) ?? [];
  const partsB = b.match(re) ?? [];
  const len = Math.min(partsA.length, partsB.length);

  for (let i = 0; i < len; i++) {
    const pa = partsA[i];
    const pb = partsB[i];
    if (pa === pb) continue;
    const isNumA = /^\d+$/.test(pa);
    const isNumB = /^\d+$/.test(pb);
    if (isNumA && isNumB) {
      const diff = Number(pa) - Number(pb);
      if (diff !== 0) return diff;
      if (pa.length !== pb.length) return pa.length - pb.length;
    } else {
      const cmp = pa.localeCompare(pb, undefined, { sensitivity: 'base' });
      if (cmp !== 0) return cmp;
    }
  }
  return partsA.length - partsB.length;
}

interface HistorySnapshot {
  frames: Frame[];
  gridConfig: GridConfig;
  cutoutConfig: CutoutConfig;
}

export interface ModalsState {
  export: boolean;
  videoFile: File | null;
  shortcuts: boolean;
  savePreset: boolean;
  pendingPresetApply: Preset | null;
}

export interface SelectableSlotInfo {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  frameId: string | null;
}

export interface OccupiedSlotInfo {
  frameId: string;
  row: number;
  col: number;
}

export interface MergeableCellRect {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}

interface AppContextValue {
  // Core document state
  frames: Frame[];
  gridConfig: GridConfig;
  cutoutConfig: CutoutConfig;
  selectedIds: string[];
  selectedSlots: GridPos[];
  checkerboard: boolean;
  eyedropperActive: boolean;
  eyedropperTargetFrameId: string | null;
  croppingFrameId: string | null;
  theme: ThemeMode;
  presets: Preset[];
  activePresetId: string | null;
  activePresetName: string;
  isDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  modals: ModalsState;
  toasts: ToastItem[];
  nextUploadIndex: number;
  videoPlayback: VideoPlaybackState;
  customGridMode: boolean;

  // Frame actions
  addFrames: (newFrames: Frame[], replaceAll?: boolean) => void;
  addFrameAtSlot: (
    newFrame: Frame,
    targetPos: GridPos,
    occupiedSlots: OccupiedSlotInfo[]
  ) => void;
  replaceFrame: (frameId: string, newFrame: Frame, inheritProps?: boolean) => void;
  reorderFrames: (fromIndex: number, toIndex: number) => void;
  moveFrameByDelta: (frameId: string, delta: number | 'home' | 'end') => void;
  moveFrameToSlot: (
    frameId: string,
    targetPos: GridPos,
    occupiedSlots: OccupiedSlotInfo[]
  ) => void;
  sortFrames: (mode: SortMode) => void;
  toggleExclude: (ids: string[], excluded?: boolean) => void;
  deleteFrames: (ids: string[]) => void;
  updateFrameCrop: (frameId: string, crop: CropRect | undefined) => void;
  updateFrameTransforms: (
    ids: string[],
    patch: FrameTransformsPatch,
    recordHistory?: boolean
  ) => void;

  // Config & Grid Layout actions
  updateGridConfig: (patch: Partial<GridConfig>, recordHistory?: boolean) => void;
  updateCutoutConfig: (patch: Partial<CutoutConfig>, recordHistory?: boolean) => void;
  setFrameCutoutOverride: (
    frameId: string,
    override: CutoutOverride | null,
    recordHistory?: boolean
  ) => void;
  mergeSelectedCells: (
    cells: MergeableCellRect[],
    occupiedSlots: OccupiedSlotInfo[]
  ) => void;
  unmergeCell: (row: number, col: number) => void;
  clearMergedCells: () => void;
  applyLayoutTemplate: (template: LayoutTemplate) => void;
  adjustMinRows: (delta: number, currentRows: number) => void;
  setCustomGridMode: (enabled: boolean) => void;
  enterCustomGridMode: (currentRows?: number) => void;

  // Selection & view actions
  selectFrame: (id: string, opts?: { shift?: boolean; ctrl?: boolean }) => void;
  selectSlot: (
    pos: GridPos,
    frameId: string | null,
    opts?: { shift?: boolean; ctrl?: boolean; slots?: SelectableSlotInfo[] }
  ) => void;
  setSelectedSlots: (slots: GridPos[], frameIds: string[]) => void;
  clearSelection: () => void;
  setCheckerboard: (v: boolean) => void;
  setEyedropperActive: (v: boolean, targetFrameId?: string | null) => void;
  setCroppingFrameId: (id: string | null) => void;
  toggleTheme: () => void;

  // History actions
  undo: () => void;
  redo: () => void;

  // Multi-video playback actions
  setVideoPlaying: (playing: boolean) => void;
  toggleVideoPlaying: () => void;
  seekAllVideos: (time: number) => void;
  reportVideoTime: (time: number) => void;
  setVideoMuted: (muted: boolean) => void;
  setVideoLoop: (loop: boolean) => void;
  setVideoRate: (rate: number) => void;

  // Preset actions
  savePreset: (name: string, includeCutout: boolean, isDefault: boolean) => Preset | null;
  requestApplyPreset: (preset: Preset) => void;
  applyPresetNow: (preset: Preset) => void;
  renamePreset: (id: string, name: string) => void;
  deletePreset: (id: string) => void;
  setDefaultPreset: (id: string) => void;
  importPresetsJSON: (jsonText: string) => { imported: number; error?: string };
  exportPresetsJSON: () => string;

  // Modal & toast actions
  openExportModal: (open: boolean) => void;
  openVideoModal: (file: File | null) => void;
  openShortcutsModal: (open: boolean) => void;
  openSavePresetModal: (open: boolean) => void;
  clearPendingPresetApply: () => void;
  pushToast: (message: string, kind?: ToastItem['kind']) => void;
  dismissToast: (id: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function generateMergeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `merge_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `merge_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function samePos(a: GridPos, b: GridPos): boolean {
  return a.row === b.row && a.col === b.col;
}

function rectsOverlap(
  a: { row: number; col: number; rowSpan: number; colSpan: number },
  b: { row: number; col: number; rowSpan: number; colSpan: number }
): boolean {
  const aMaxR = a.row + Math.max(1, a.rowSpan) - 1;
  const aMaxC = a.col + Math.max(1, a.colSpan) - 1;
  const bMaxR = b.row + Math.max(1, b.rowSpan) - 1;
  const bMaxC = b.col + Math.max(1, b.colSpan) - 1;
  return !(aMaxR < b.row || a.row > bMaxR || aMaxC < b.col || a.col > bMaxC);
}

function pruneMergedCellsForColumns(
  mergedCells: MergedCell[],
  columns: number
): MergedCell[] {
  const result: MergedCell[] = [];
  for (const m of mergedCells) {
    if (m.col >= columns) continue;
    const colSpan = Math.min(m.colSpan, columns - m.col);
    if (m.rowSpan * colSpan <= 1) continue;
    result.push({ ...m, colSpan });
  }
  return result;
}

function pruneMergedCellsForRows(
  mergedCells: MergedCell[],
  maxRows: number
): MergedCell[] {
  const result: MergedCell[] = [];
  for (const m of mergedCells) {
    if (m.row >= maxRows) continue;
    const rowSpan = Math.min(m.rowSpan, maxRows - m.row);
    if (rowSpan * m.colSpan <= 1) continue;
    result.push({ ...m, rowSpan });
  }
  return result;
}

function cloneFramesMeta(frames: Frame[]): Frame[] {
  return frames.map((f) => ({
    ...f,
    source: { ...f.source },
    crop: f.crop ? { ...f.crop } : undefined,
    transforms: { ...f.transforms },
    gridPos: f.gridPos ? { ...f.gridPos } : undefined,
  }));
}

function makeSnapshot(
  frames: Frame[],
  gridConfig: GridConfig,
  cutoutConfig: CutoutConfig
): HistorySnapshot {
  return {
    frames: cloneFramesMeta(frames),
    gridConfig: cloneGridConfig(gridConfig),
    cutoutConfig: cloneCutoutConfig(cutoutConfig),
  };
}

function configSignature(gridConfig: GridConfig, cutoutConfig: CutoutConfig): string {
  return JSON.stringify({
    gridConfig,
    cutout: {
      method: cutoutConfig.method,
      tolerance: cutoutConfig.tolerance,
      pickedColor: cutoutConfig.pickedColor,
    },
  });
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialPresets = useMemo(() => loadPresets(), []);
  const initialSession = useMemo(
    () => getInitialSessionConfig(initialPresets),
    [initialPresets]
  );

  const [frames, setFrames] = useState<Frame[]>([]);
  const [gridConfig, setGridConfig] = useState<GridConfig>(initialSession.gridConfig);
  const [cutoutConfig, setCutoutConfig] = useState<CutoutConfig>(
    initialSession.cutoutConfig
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const [selectedSlots, setSelectedSlotsState] = useState<GridPos[]>([]);
  const [checkerboard, setCheckerboard] = useState<boolean>(true);
  const [eyedropperActive, setEyedropperActiveState] = useState<boolean>(false);
  const [eyedropperTargetFrameId, setEyedropperTargetFrameId] = useState<string | null>(
    null
  );
  const [croppingFrameId, setCroppingFrameId] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [presets, setPresets] = useState<Preset[]>(initialPresets);
  const [activePresetId, setActivePresetId] = useState<string | null>(
    initialSession.activePresetId
  );
  const [baselineSig, setBaselineSig] = useState<string>(() =>
    configSignature(initialSession.gridConfig, initialSession.cutoutConfig)
  );
  const [modals, setModals] = useState<ModalsState>({
    export: false,
    videoFile: null,
    shortcuts: false,
    savePreset: false,
    pendingPresetApply: null,
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [videoPlayback, setVideoPlayback] = useState<VideoPlaybackState>({
    playing: true,
    currentTime: 0,
    muted: true,
    loop: true,
    rate: 1,
    seekVersion: 0,
  });
  const [customGridMode, setCustomGridMode] = useState<boolean>(false);

  // Undo / Redo stacks held in refs + mirror counts for re-render
  const undoStackRef = useRef<HistorySnapshot[]>([]);
  const redoStackRef = useRef<HistorySnapshot[]>([]);
  const [historyVersion, setHistoryVersion] = useState(0);

  // Latest state refs so callbacks remain stable and atomic
  const framesRef = useRef(frames);
  const gridRef = useRef(gridConfig);
  const cutoutRef = useRef(cutoutConfig);
  const presetsRef = useRef(presets);
  const selectedIdsRef = useRef(selectedIds);
  const selectedSlotsRef = useRef(selectedSlots);
  const lastSelectedSlotRef = useRef<GridPos | null>(null);
  const isDirtyRef = useRef(false);
  const uploadCounterRef = useRef(0);

  framesRef.current = frames;
  gridRef.current = gridConfig;
  cutoutRef.current = cutoutConfig;
  presetsRef.current = presets;
  selectedIdsRef.current = selectedIds;
  selectedSlotsRef.current = selectedSlots;

  const isDirty = useMemo(
    () => configSignature(gridConfig, cutoutConfig) !== baselineSig,
    [gridConfig, cutoutConfig, baselineSig]
  );
  isDirtyRef.current = isDirty;

  // Sync theme attribute on <html>
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
    saveTheme(theme);
  }, [theme]);

  // Persist last config whenever grid or cutout changes
  useEffect(() => {
    saveLastConfig(gridConfig, cutoutConfig);
  }, [gridConfig, cutoutConfig]);

  // Persist presets whenever presets list changes
  useEffect(() => {
    savePresets(presets);
  }, [presets]);

  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, kind: ToastItem['kind'] = 'info') => {
      const id = `toast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
      const duration = kind === 'info' ? 3200 : 4500;
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  const pushHistory = useCallback(() => {
    const snap = makeSnapshot(framesRef.current, gridRef.current, cutoutRef.current);
    const next = [...undoStackRef.current, snap];
    if (next.length > MAX_HISTORY) {
      next.shift();
    }
    undoStackRef.current = next;
    redoStackRef.current = [];
    setHistoryVersion((v) => v + 1);
  }, []);

  const undo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const currentSnap = makeSnapshot(
      framesRef.current,
      gridRef.current,
      cutoutRef.current
    );
    const prevSnap = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current, currentSnap].slice(-MAX_HISTORY);

    setFrames(prevSnap.frames);
    setGridConfig(prevSnap.gridConfig);
    setCutoutConfig(prevSnap.cutoutConfig);
    setSelectedIds((ids) => {
      const valid = new Set(prevSnap.frames.map((f) => f.id));
      return ids.filter((id) => valid.has(id));
    });
    setSelectedSlotsState([]);
    lastSelectedSlotRef.current = null;
    setHistoryVersion((v) => v + 1);
  }, []);

  const redo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const currentSnap = makeSnapshot(
      framesRef.current,
      gridRef.current,
      cutoutRef.current
    );
    const nextSnap = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current, currentSnap].slice(-MAX_HISTORY);

    setFrames(nextSnap.frames);
    setGridConfig(nextSnap.gridConfig);
    setCutoutConfig(nextSnap.cutoutConfig);
    setSelectedIds((ids) => {
      const valid = new Set(nextSnap.frames.map((f) => f.id));
      return ids.filter((id) => valid.has(id));
    });
    setSelectedSlotsState([]);
    lastSelectedSlotRef.current = null;
    setHistoryVersion((v) => v + 1);
  }, []);

  const addFrames = useCallback(
    (newFrames: Frame[], replaceAll = false) => {
      if (newFrames.length === 0 && !replaceAll) return;
      const existing = replaceAll ? [] : framesRef.current;
      const available = MAX_FRAMES - existing.length;
      if (available <= 0) {
        pushToast(`帧数已达上限 ${MAX_FRAMES}，请拆批处理`, 'warn');
        return;
      }

      let toAdd = newFrames;
      if (toAdd.length > available) {
        toAdd = toAdd.slice(0, available);
        pushToast(`超出上限 ${MAX_FRAMES} 帧，仅导入前 ${available} 帧`, 'warn');
      }

      if (replaceAll) {
        uploadCounterRef.current = 0;
        toAdd = [...toAdd].sort((a, b) =>
          naturalCompare(a.source.fileName, b.source.fileName)
        );
      }

      const normalized = toAdd.map((f) => {
        const idx = uploadCounterRef.current++;
        return { ...f, uploadIndex: idx };
      });

      pushHistory();
      setFrames([...existing, ...normalized]);
      if (replaceAll) {
        setSelectedIds([]);
        setLastSelectedId(null);
        setSelectedSlotsState([]);
        lastSelectedSlotRef.current = null;
        setCroppingFrameId(null);
      }
    },
    [pushHistory, pushToast]
  );

  const addFrameAtSlot = useCallback(
    (newFrame: Frame, targetPos: GridPos, occupiedSlots: OccupiedSlotInfo[]) => {
      const existing = framesRef.current;
      if (existing.length >= MAX_FRAMES) {
        pushToast(`帧数已达上限 ${MAX_FRAMES}，请拆批处理`, 'warn');
        return;
      }

      const posMap = new Map<string, GridPos>();
      for (const s of occupiedSlots) {
        posMap.set(s.frameId, { row: s.row, col: s.col });
      }

      const targetGridPos: GridPos = {
        row: Math.max(0, Math.round(targetPos.row)),
        col: clamp(Math.round(targetPos.col), 0, gridRef.current.columns - 1),
      };

      pushHistory();

      // Materialize existing active frames' gridPos so no other frame shifts
      const materialized = existing.map((f) => {
        const currentPos = posMap.get(f.id);
        if (currentPos) {
          return { ...f, gridPos: { ...currentPos } };
        }
        return f;
      });

      const placedNewFrame: Frame = {
        ...newFrame,
        uploadIndex: uploadCounterRef.current++,
        gridPos: targetGridPos,
      };

      setFrames([...materialized, placedNewFrame]);
      setSelectedSlotsState([targetGridPos]);
      lastSelectedSlotRef.current = targetGridPos;
      setSelectedIds([placedNewFrame.id]);
      setLastSelectedId(placedNewFrame.id);
    },
    [pushHistory, pushToast]
  );

  const replaceFrame = useCallback(
    (frameId: string, newFrame: Frame, inheritProps = true) => {
      const list = framesRef.current;
      const idx = list.findIndex((f) => f.id === frameId);
      if (idx === -1) return;

      pushHistory();
      const old = list[idx];
      const merged: Frame = {
        ...newFrame,
        id: old.id,
        uploadIndex: old.uploadIndex,
        excluded: inheritProps ? old.excluded : false,
        gridPos: old.gridPos ? { ...old.gridPos } : undefined,
        transforms: inheritProps
          ? { ...old.transforms }
          : { flipH: false, flipV: false, opacity: 100 },
        crop:
          inheritProps && old.crop
            ? {
                x: clamp(old.crop.x, 0, Math.max(0, newFrame.width - 1)),
                y: clamp(old.crop.y, 0, Math.max(0, newFrame.height - 1)),
                width: clamp(
                  old.crop.width,
                  1,
                  Math.max(1, newFrame.width - clamp(old.crop.x, 0, newFrame.width - 1))
                ),
                height: clamp(
                  old.crop.height,
                  1,
                  Math.max(1, newFrame.height - clamp(old.crop.y, 0, newFrame.height - 1))
                ),
              }
            : undefined,
        cacheKey: `${old.id}_${Date.now().toString(36)}`,
      };

      const next = [...list];
      next[idx] = merged;
      setFrames(next);
    },
    [pushHistory]
  );

  const reorderFrames = useCallback(
    (fromIndex: number, toIndex: number) => {
      const list = framesRef.current;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= list.length ||
        toIndex >= list.length
      ) {
        return;
      }
      pushHistory();
      const next = [...list];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      setFrames(next);
    },
    [pushHistory]
  );

  const moveFrameByDelta = useCallback(
    (frameId: string, delta: number | 'home' | 'end') => {
      const list = framesRef.current;
      const fromIndex = list.findIndex((f) => f.id === frameId);
      if (fromIndex === -1) return;
      let toIndex: number;
      if (delta === 'home') {
        toIndex = 0;
      } else if (delta === 'end') {
        toIndex = list.length - 1;
      } else {
        toIndex = clamp(fromIndex + delta, 0, list.length - 1);
      }
      if (toIndex !== fromIndex) {
        reorderFrames(fromIndex, toIndex);
      }
    },
    [reorderFrames]
  );

  const moveFrameToSlot = useCallback(
    (frameId: string, targetPos: GridPos, occupiedSlots: OccupiedSlotInfo[]) => {
      const list = framesRef.current;
      const movingIdx = list.findIndex((f) => f.id === frameId);
      if (movingIdx === -1) return;

      const posMap = new Map<string, GridPos>();
      for (const s of occupiedSlots) {
        posMap.set(s.frameId, { row: s.row, col: s.col });
      }

      const sourcePos = posMap.get(frameId) ?? list[movingIdx].gridPos;
      const occupant = occupiedSlots.find(
        (s) => s.row === targetPos.row && s.col === targetPos.col
      );
      if (occupant && occupant.frameId === frameId) return;

      pushHistory();

      // Materialize every active frame's gridPos from occupiedSlots
      const next = list.map((f) => {
        const currentPos = posMap.get(f.id);
        if (currentPos) {
          return { ...f, gridPos: { ...currentPos } };
        }
        return f;
      });

      const targetGridPos: GridPos = {
        row: Math.max(0, Math.round(targetPos.row)),
        col: clamp(Math.round(targetPos.col), 0, gridRef.current.columns - 1),
      };

      if (occupant) {
        const occIdx = next.findIndex((f) => f.id === occupant.frameId);
        next[movingIdx] = { ...next[movingIdx], gridPos: targetGridPos };
        if (occIdx !== -1) {
          next[occIdx] = {
            ...next[occIdx],
            gridPos: sourcePos ? { ...sourcePos } : undefined,
          };
          // Swap array positions so list order & undo remain intuitive
          const tmp = next[movingIdx];
          next[movingIdx] = next[occIdx];
          next[occIdx] = tmp;
        }
      } else {
        next[movingIdx] = { ...next[movingIdx], gridPos: targetGridPos };
      }

      setFrames(next);
      setSelectedSlotsState([targetGridPos]);
      lastSelectedSlotRef.current = targetGridPos;
      setSelectedIds([frameId]);
      setLastSelectedId(frameId);
    },
    [pushHistory]
  );

  const sortFrames = useCallback(
    (mode: SortMode) => {
      const list = framesRef.current;
      if (list.length <= 1) return;
      pushHistory();
      const next = list.map((f) => (f.gridPos ? { ...f, gridPos: undefined } : f));
      switch (mode) {
        case 'natural':
          next.sort((a, b) => naturalCompare(a.source.fileName, b.source.fileName));
          break;
        case 'reverse':
          next.reverse();
          break;
        case 'upload':
          next.sort((a, b) => a.uploadIndex - b.uploadIndex);
          break;
        case 'width-asc':
          next.sort((a, b) => a.width - b.width);
          break;
        case 'width-desc':
          next.sort((a, b) => b.width - a.width);
          break;
        case 'height-asc':
          next.sort((a, b) => a.height - b.height);
          break;
        case 'height-desc':
          next.sort((a, b) => b.height - a.height);
          break;
        case 'area-asc':
          next.sort((a, b) => a.width * a.height - b.width * b.height);
          break;
        case 'area-desc':
          next.sort((a, b) => b.width * b.height - a.width * a.height);
          break;
      }
      setFrames(next);
    },
    [pushHistory]
  );

  const toggleExclude = useCallback(
    (ids: string[], excluded?: boolean) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const list = framesRef.current;
      const targets = list.filter((f) => idSet.has(f.id));
      if (targets.length === 0) return;

      const nextExcluded =
        excluded !== undefined ? excluded : targets.some((f) => !f.excluded);

      pushHistory();
      setFrames(
        list.map((f) => (idSet.has(f.id) ? { ...f, excluded: nextExcluded } : f))
      );
    },
    [pushHistory]
  );

  const deleteFrames = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const list = framesRef.current;
      const remaining = list.filter((f) => !idSet.has(f.id));
      if (remaining.length === list.length) return;

      pushHistory();
      setFrames(remaining);
      setSelectedIds((prev) => prev.filter((id) => !idSet.has(id)));
      setLastSelectedId((prev) => (prev && idSet.has(prev) ? null : prev));
      setCroppingFrameId((prev) => (prev && idSet.has(prev) ? null : prev));

      // Clean up per-frame cutout overrides for deleted frames
      const currentOverrides = cutoutRef.current.perFrameOverrides;
      let removedOverride = false;
      const nextOverrides: Record<string, CutoutOverride> = {};
      for (const [k, v] of Object.entries(currentOverrides)) {
        if (idSet.has(k)) {
          removedOverride = true;
        } else {
          nextOverrides[k] = v;
        }
      }
      if (removedOverride) {
        setCutoutConfig((prev) => ({ ...prev, perFrameOverrides: nextOverrides }));
      }
    },
    [pushHistory]
  );

  const updateFrameCrop = useCallback(
    (frameId: string, crop: CropRect | undefined) => {
      const list = framesRef.current;
      if (!list.some((f) => f.id === frameId)) return;
      pushHistory();
      setFrames(
        list.map((f) =>
          f.id === frameId
            ? {
                ...f,
                crop: crop ? { ...crop } : undefined,
                cacheKey: `${f.id}_crop_${Date.now().toString(36)}`,
              }
            : f
        )
      );
    },
    [pushHistory]
  );

  const updateFrameTransforms = useCallback(
    (ids: string[], patch: FrameTransformsPatch, recordHistory = true) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const list = framesRef.current;
      if (!list.some((f) => idSet.has(f.id))) return;

      if (recordHistory) {
        pushHistory();
      }
      const affectsPixels =
        patch.flipH !== undefined ||
        patch.flipV !== undefined ||
        patch.opacity !== undefined;

      setFrames(
        list.map((f) => {
          if (!idSet.has(f.id)) return f;
          const prevOffsetX = f.transforms.offsetX ?? 0;
          const prevOffsetY = f.transforms.offsetY ?? 0;
          const nextOffsetX =
            patch.offsetX !== undefined && Number.isFinite(patch.offsetX)
              ? Math.round(clamp(patch.offsetX, -4096, 4096))
              : patch.deltaX !== undefined && Number.isFinite(patch.deltaX)
                ? Math.round(clamp(prevOffsetX + patch.deltaX, -4096, 4096))
                : prevOffsetX;
          const nextOffsetY =
            patch.offsetY !== undefined && Number.isFinite(patch.offsetY)
              ? Math.round(clamp(patch.offsetY, -4096, 4096))
              : patch.deltaY !== undefined && Number.isFinite(patch.deltaY)
                ? Math.round(clamp(prevOffsetY + patch.deltaY, -4096, 4096))
                : prevOffsetY;

          const nextTransforms: FrameTransforms = {
            flipH: patch.flipH !== undefined ? patch.flipH : f.transforms.flipH,
            flipV: patch.flipV !== undefined ? patch.flipV : f.transforms.flipV,
            opacity:
              patch.opacity !== undefined
                ? clamp(Math.round(patch.opacity), 0, 100)
                : f.transforms.opacity,
            offsetX: nextOffsetX,
            offsetY: nextOffsetY,
          };
          return {
            ...f,
            transforms: nextTransforms,
            cacheKey: affectsPixels
              ? `${f.id}_tr_${Date.now().toString(36)}`
              : f.cacheKey,
          };
        })
      );
    },
    [pushHistory]
  );

  const updateGridConfig = useCallback(
    (patch: Partial<GridConfig>, recordHistory = true) => {
      if (recordHistory) {
        pushHistory();
      }
      const prevCols = gridRef.current.columns;
      const nextCols =
        patch.columns !== undefined
          ? Math.round(clamp(patch.columns, 1, 32))
          : prevCols;

      setGridConfig((prev) => {
        const next: GridConfig = {
          ...prev,
          ...patch,
          cellSize: patch.cellSize
            ? {
                width: Math.round(clamp(patch.cellSize.width, 1, 8192)),
                height: Math.round(clamp(patch.cellSize.height, 1, 8192)),
              }
            : prev.cellSize,
          uniformCrop: patch.uniformCrop
            ? {
                ...prev.uniformCrop,
                ...patch.uniformCrop,
              }
            : prev.uniformCrop,
          mergedCells:
            patch.mergedCells !== undefined
              ? patch.mergedCells.map((m) => ({ ...m }))
              : prev.mergedCells,
          minRows:
            patch.minRows !== undefined
              ? Math.round(clamp(patch.minRows, 0, 32))
              : prev.minRows,
        };
        next.columns = Math.round(clamp(next.columns, 1, 32));
        next.spacing = Math.round(clamp(next.spacing, 0, 64));
        next.gridLineWidth = Math.round(clamp(next.gridLineWidth, 1, 32));
        if (next.columns < prev.columns) {
          next.mergedCells = pruneMergedCellsForColumns(next.mergedCells, next.columns);
        }
        if (patch.minRows !== undefined && next.minRows > 0 && next.minRows < prev.minRows) {
          next.mergedCells = pruneMergedCellsForRows(next.mergedCells, next.minRows);
        }
        const maxCrop = next.uniformCrop.unit === 'percent' ? 50 : 2000;
        next.uniformCrop = {
          unit: next.uniformCrop.unit,
          top: clamp(next.uniformCrop.top, 0, maxCrop),
          right: clamp(next.uniformCrop.right, 0, maxCrop),
          bottom: clamp(next.uniformCrop.bottom, 0, maxCrop),
          left: clamp(next.uniformCrop.left, 0, maxCrop),
        };
        return next;
      });

      if (nextCols < prevCols) {
        const hasOutOfBounds = framesRef.current.some(
          (f) => f.gridPos && f.gridPos.col >= nextCols
        );
        if (hasOutOfBounds) {
          setFrames((prev) =>
            prev.map((f) =>
              f.gridPos && f.gridPos.col >= nextCols ? { ...f, gridPos: undefined } : f
            )
          );
        }
      }
    },
    [pushHistory]
  );

  const updateCutoutConfig = useCallback(
    (patch: Partial<CutoutConfig>, recordHistory = true) => {
      if (recordHistory) {
        pushHistory();
      }
      setCutoutConfig((prev) => {
        const next: CutoutConfig = {
          ...prev,
          ...patch,
          perFrameOverrides:
            patch.perFrameOverrides !== undefined
              ? { ...patch.perFrameOverrides }
              : prev.perFrameOverrides,
        };
        next.tolerance = Math.round(clamp(next.tolerance, 0, 765));
        return next;
      });
    },
    [pushHistory]
  );

  const setFrameCutoutOverride = useCallback(
    (frameId: string, override: CutoutOverride | null, recordHistory = true) => {
      if (recordHistory) {
        pushHistory();
      }
      setCutoutConfig((prev) => {
        const nextOverrides = { ...prev.perFrameOverrides };
        if (override === null) {
          delete nextOverrides[frameId];
        } else {
          const merged: CutoutOverride = {
            ...(nextOverrides[frameId] ?? {}),
            ...override,
          };
          if (merged.tolerance !== undefined) {
            merged.tolerance = Math.round(clamp(merged.tolerance, 0, 765));
          }
          nextOverrides[frameId] = merged;
        }
        return {
          ...prev,
          perFrameOverrides: nextOverrides,
        };
      });
    },
    [pushHistory]
  );

  const mergeSelectedCells = useCallback(
    (cells: MergeableCellRect[], occupiedSlots: OccupiedSlotInfo[]) => {
      if (cells.length === 0) return;

      const maxColBound = Math.max(0, gridRef.current.columns - 1);
      const minRow = Math.max(0, Math.min(...cells.map((c) => Math.round(c.row))));
      const minCol = clamp(
        Math.min(...cells.map((c) => Math.round(c.col))),
        0,
        maxColBound
      );
      const maxRow = Math.max(
        minRow,
        ...cells.map((c) => Math.round(c.row) + Math.max(1, Math.round(c.rowSpan)) - 1)
      );
      const maxCol = clamp(
        Math.max(
          minCol,
          ...cells.map((c) => Math.round(c.col) + Math.max(1, Math.round(c.colSpan)) - 1)
        ),
        minCol,
        maxColBound
      );

      const rowSpan = maxRow - minRow + 1;
      const colSpan = maxCol - minCol + 1;
      if (rowSpan * colSpan <= 1) return;

      pushHistory();

      const mergeRect = { row: minRow, col: minCol, rowSpan, colSpan };

      // Materialize active frames' gridPos from occupiedSlots
      const posMap = new Map<string, GridPos>();
      for (const s of occupiedSlots) {
        posMap.set(s.frameId, { row: s.row, col: s.col });
      }

      // Find frames currently inside the merged bounding rect, sorted by (row, col)
      const insideFrames = occupiedSlots
        .filter(
          (s) =>
            s.row >= minRow && s.row <= maxRow && s.col >= minCol && s.col <= maxCol
        )
        .sort((a, b) => a.row - b.row || a.col - b.col);

      const keptFrameId = insideFrames.length > 0 ? insideFrames[0].frameId : null;
      const displacedIds = new Set(insideFrames.slice(1).map((s) => s.frameId));

      const nextFrames = framesRef.current.map((f) => {
        if (f.id === keptFrameId) {
          return { ...f, gridPos: { row: minRow, col: minCol } };
        }
        if (displacedIds.has(f.id)) {
          return { ...f, gridPos: undefined };
        }
        const currentPos = posMap.get(f.id);
        if (currentPos) {
          return { ...f, gridPos: { ...currentPos } };
        }
        return f;
      });

      const newMerged: MergedCell = {
        id: generateMergeId(),
        row: minRow,
        col: minCol,
        rowSpan,
        colSpan,
      };

      setFrames(nextFrames);
      setGridConfig((prev) => ({
        ...prev,
        mergedCells: [
          ...prev.mergedCells.filter((m) => !rectsOverlap(m, mergeRect)),
          newMerged,
        ],
      }));

      const anchorPos: GridPos = { row: minRow, col: minCol };
      setSelectedSlotsState([anchorPos]);
      lastSelectedSlotRef.current = anchorPos;
      setSelectedIds(keptFrameId ? [keptFrameId] : []);
      setLastSelectedId(keptFrameId);
    },
    [pushHistory]
  );

  const unmergeCell = useCallback(
    (row: number, col: number) => {
      const current = gridRef.current.mergedCells;
      const match = current.find(
        (m) =>
          (m.row === row && m.col === col) ||
          (row >= m.row &&
            row < m.row + m.rowSpan &&
            col >= m.col &&
            col < m.col + m.colSpan)
      );
      if (!match) return;

      pushHistory();
      setGridConfig((prev) => ({
        ...prev,
        mergedCells: prev.mergedCells.filter((m) => m.id !== match.id),
      }));
    },
    [pushHistory]
  );

  const clearMergedCells = useCallback(() => {
    if (gridRef.current.mergedCells.length === 0) return;
    pushHistory();
    setGridConfig((prev) => ({
      ...prev,
      mergedCells: [],
    }));
  }, [pushHistory]);

  const applyLayoutTemplate = useCallback(
    (template: LayoutTemplate) => {
      pushHistory();
      const freshMerged: MergedCell[] = template.mergedCells.map((m) => ({
        id: generateMergeId(),
        row: m.row,
        col: m.col,
        rowSpan: m.rowSpan,
        colSpan: m.colSpan,
      }));

      setGridConfig((prev) => ({
        ...prev,
        columns: Math.round(clamp(template.columns, 1, 32)),
        minRows: Math.round(clamp(template.rows, 0, 128)),
        spacing:
          template.spacing !== undefined
            ? Math.round(clamp(template.spacing, 0, 64))
            : prev.spacing,
        mergedCells: freshMerged,
      }));

      setFrames((prev) =>
        prev.map((f) => (f.gridPos ? { ...f, gridPos: undefined } : f))
      );
      setActivePresetId(null);
      setCustomGridMode(false);
      setSelectedSlotsState([]);
      lastSelectedSlotRef.current = null;
      pushToast(`已应用布局模板「${template.name}」`, 'info');
    },
    [pushHistory, pushToast]
  );

  const adjustMinRows = useCallback(
    (delta: number, currentRows: number) => {
      const nextMinRows = Math.round(clamp(currentRows + delta, 0, 32));
      if (nextMinRows === gridRef.current.minRows) return;
      pushHistory();
      setGridConfig((prev) => ({
        ...prev,
        minRows: nextMinRows,
      }));
    },
    [pushHistory]
  );

  const enterCustomGridMode = useCallback(
    (currentRows?: number) => {
      setCustomGridMode(true);
      if (gridRef.current.minRows < 1) {
        const targetMinRows = Math.round(clamp(Math.max(3, currentRows ?? 3), 1, 32));
        if (targetMinRows !== gridRef.current.minRows) {
          pushHistory();
          setGridConfig((prev) => ({
            ...prev,
            minRows: targetMinRows,
          }));
        }
      }
    },
    [pushHistory]
  );

  const selectFrame = useCallback(
    (id: string, opts?: { shift?: boolean; ctrl?: boolean }) => {
      const list = framesRef.current;
      if (!list.some((f) => f.id === id)) return;

      if (opts?.shift && lastSelectedId) {
        const a = list.findIndex((f) => f.id === lastSelectedId);
        const b = list.findIndex((f) => f.id === id);
        if (a !== -1 && b !== -1) {
          const start = Math.min(a, b);
          const end = Math.max(a, b);
          const rangeIds = list.slice(start, end + 1).map((f) => f.id);
          setSelectedIds((prev) => {
            if (opts.ctrl) {
              const merged = new Set([...prev, ...rangeIds]);
              return Array.from(merged);
            }
            return rangeIds;
          });
          setSelectedSlotsState([]);
          lastSelectedSlotRef.current = null;
          return;
        }
      }

      if (opts?.ctrl) {
        setSelectedIds((prev) =>
          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
        setLastSelectedId(id);
        setSelectedSlotsState([]);
        lastSelectedSlotRef.current = null;
        return;
      }

      setSelectedIds([id]);
      setLastSelectedId(id);
      const targetFrame = list.find((f) => f.id === id);
      if (targetFrame?.gridPos) {
        const pos = { ...targetFrame.gridPos };
        setSelectedSlotsState([pos]);
        lastSelectedSlotRef.current = pos;
      } else {
        setSelectedSlotsState([]);
        lastSelectedSlotRef.current = null;
      }
    },
    [lastSelectedId]
  );

  const selectSlot = useCallback(
    (
      pos: GridPos,
      frameId: string | null,
      opts?: { shift?: boolean; ctrl?: boolean; slots?: SelectableSlotInfo[] }
    ) => {
      const clickedPos: GridPos = { row: pos.row, col: pos.col };

      if (opts?.shift && lastSelectedSlotRef.current && opts.slots && opts.slots.length > 0) {
        const anchor = lastSelectedSlotRef.current;
        const anchorSlot = opts.slots.find((s) => samePos(s, anchor)) ?? {
          row: anchor.row,
          col: anchor.col,
          rowSpan: 1,
          colSpan: 1,
          frameId: null,
        };
        const targetSlot = opts.slots.find((s) => samePos(s, clickedPos)) ?? {
          row: clickedPos.row,
          col: clickedPos.col,
          rowSpan: 1,
          colSpan: 1,
          frameId,
        };

        const minRow = Math.min(anchorSlot.row, targetSlot.row);
        const minCol = Math.min(anchorSlot.col, targetSlot.col);
        const maxRow = Math.max(
          anchorSlot.row + Math.max(1, anchorSlot.rowSpan) - 1,
          targetSlot.row + Math.max(1, targetSlot.rowSpan) - 1
        );
        const maxCol = Math.max(
          anchorSlot.col + Math.max(1, anchorSlot.colSpan) - 1,
          targetSlot.col + Math.max(1, targetSlot.colSpan) - 1
        );
        const bbox = {
          row: minRow,
          col: minCol,
          rowSpan: maxRow - minRow + 1,
          colSpan: maxCol - minCol + 1,
        };

        const matchedSlots = opts.slots.filter((s) => rectsOverlap(s, bbox));
        const matchedPositions: GridPos[] = matchedSlots.map((s) => ({
          row: s.row,
          col: s.col,
        }));
        const matchedFrameIds = matchedSlots
          .map((s) => s.frameId)
          .filter((id): id is string => Boolean(id));

        if (opts.ctrl) {
          const combinedSlots = [...selectedSlotsRef.current];
          for (const p of matchedPositions) {
            if (!combinedSlots.some((x) => samePos(x, p))) {
              combinedSlots.push(p);
            }
          }
          const combinedIds = Array.from(
            new Set([...selectedIdsRef.current, ...matchedFrameIds])
          );
          setSelectedSlotsState(combinedSlots);
          setSelectedIds(combinedIds);
        } else {
          setSelectedSlotsState(matchedPositions);
          setSelectedIds(matchedFrameIds);
        }
        return;
      }

      if (opts?.ctrl) {
        const exists = selectedSlotsRef.current.some((s) => samePos(s, clickedPos));
        if (exists) {
          setSelectedSlotsState((prev) => prev.filter((s) => !samePos(s, clickedPos)));
          if (frameId) {
            setSelectedIds((prev) => prev.filter((id) => id !== frameId));
          }
        } else {
          setSelectedSlotsState((prev) => [...prev, clickedPos]);
          if (frameId) {
            setSelectedIds((prev) =>
              prev.includes(frameId) ? prev : [...prev, frameId]
            );
          }
        }
        lastSelectedSlotRef.current = clickedPos;
        if (frameId) {
          setLastSelectedId(frameId);
        }
        return;
      }

      setSelectedSlotsState([clickedPos]);
      lastSelectedSlotRef.current = clickedPos;
      setSelectedIds(frameId ? [frameId] : []);
      setLastSelectedId(frameId);
    },
    []
  );

  const setSelectedSlots = useCallback((slots: GridPos[], frameIds: string[]) => {
    const cloned = slots.map((s) => ({ row: s.row, col: s.col }));
    const uniqueFrameIds = Array.from(new Set(frameIds));
    setSelectedSlotsState(cloned);
    lastSelectedSlotRef.current = cloned.length > 0 ? cloned[cloned.length - 1] : null;
    setSelectedIds(uniqueFrameIds);
    setLastSelectedId(
      uniqueFrameIds.length > 0 ? uniqueFrameIds[uniqueFrameIds.length - 1] : null
    );
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds([]);
    setLastSelectedId(null);
    setSelectedSlotsState([]);
    lastSelectedSlotRef.current = null;
  }, []);

  const setEyedropperActive = useCallback(
    (v: boolean, targetFrameId: string | null = null) => {
      setEyedropperActiveState(v);
      setEyedropperTargetFrameId(v ? targetFrameId : null);
    },
    []
  );

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  // Multi-video playback actions
  const setVideoPlaying = useCallback((playing: boolean) => {
    setVideoPlayback((prev) => (prev.playing === playing ? prev : { ...prev, playing }));
  }, []);

  const toggleVideoPlaying = useCallback(() => {
    setVideoPlayback((prev) => ({ ...prev, playing: !prev.playing }));
  }, []);

  const seekAllVideos = useCallback((time: number) => {
    const safeTime = Number.isFinite(time) ? Math.max(0, time) : 0;
    setVideoPlayback((prev) => ({
      ...prev,
      currentTime: safeTime,
      seekVersion: prev.seekVersion + 1,
    }));
  }, []);

  const reportVideoTime = useCallback((time: number) => {
    const safeTime = Number.isFinite(time) ? Math.max(0, time) : 0;
    setVideoPlayback((prev) =>
      Math.abs(prev.currentTime - safeTime) < 0.02
        ? prev
        : { ...prev, currentTime: safeTime }
    );
  }, []);

  const setVideoMuted = useCallback((muted: boolean) => {
    setVideoPlayback((prev) => (prev.muted === muted ? prev : { ...prev, muted }));
  }, []);

  const setVideoLoop = useCallback((loop: boolean) => {
    setVideoPlayback((prev) => (prev.loop === loop ? prev : { ...prev, loop }));
  }, []);

  const setVideoRate = useCallback((rate: number) => {
    const safeRate = clamp(Number.isFinite(rate) ? rate : 1, 0.25, 4);
    setVideoPlayback((prev) => (prev.rate === safeRate ? prev : { ...prev, rate: safeRate }));
  }, []);

  // Presets
  const savePreset = useCallback(
    (name: string, includeCutout: boolean, isDefault: boolean): Preset | null => {
      const trimmed = name.trim();
      if (!trimmed) {
        pushToast('请输入预设名称', 'warn');
        return null;
      }
      if (presetsRef.current.length >= MAX_PRESETS) {
        pushToast(`预设数量已达上限（${MAX_PRESETS}），请先清理旧预设`, 'warn');
        return null;
      }

      const record = createPresetRecord(
        trimmed,
        gridRef.current,
        includeCutout ? cutoutRef.current : undefined,
        isDefault
      );

      setPresets((prev) => {
        const base = isDefault ? prev.map((p) => ({ ...p, isDefault: false })) : prev;
        return [record, ...base];
      });
      setActivePresetId(record.id);
      setBaselineSig(configSignature(gridRef.current, cutoutRef.current));
      pushToast(`已保存预设「${record.name}」`, 'info');
      return record;
    },
    [pushToast]
  );

  const applyPresetNow = useCallback(
    (preset: Preset) => {
      pushHistory();
      const nextGrid = cloneGridConfig(preset.gridConfig);
      const nextCutout = preset.cutoutConfig
        ? cloneCutoutConfig(preset.cutoutConfig)
        : cutoutRef.current;

      setGridConfig(nextGrid);
      if (preset.cutoutConfig) {
        setCutoutConfig(nextCutout);
      }
      // Clear out-of-bounds gridPos if columns decreased
      if (framesRef.current.some((f) => f.gridPos && f.gridPos.col >= nextGrid.columns)) {
        setFrames((prev) =>
          prev.map((f) =>
            f.gridPos && f.gridPos.col >= nextGrid.columns
              ? { ...f, gridPos: undefined }
              : f
          )
        );
      }
      setSelectedSlotsState([]);
      lastSelectedSlotRef.current = null;
      setCustomGridMode(false);
      setActivePresetId(preset.id);
      setBaselineSig(configSignature(nextGrid, nextCutout));
      setModals((m) => ({ ...m, pendingPresetApply: null }));
      pushToast(`已应用预设「${preset.name}」`, 'info');
    },
    [pushHistory, pushToast]
  );

  const requestApplyPreset = useCallback(
    (preset: Preset) => {
      if (isDirtyRef.current) {
        setModals((m) => ({ ...m, pendingPresetApply: preset }));
      } else {
        applyPresetNow(preset);
      }
    },
    [applyPresetNow]
  );

  const renamePreset = useCallback((id: string, name: string) => {
    const trimmed = name.trim().slice(0, 64);
    if (!trimmed) return;
    setPresets((prev) => prev.map((p) => (p.id === id ? { ...p, name: trimmed } : p)));
  }, []);

  const deletePreset = useCallback((id: string) => {
    setPresets((prev) => prev.filter((p) => p.id !== id));
    setActivePresetId((curr) => (curr === id ? null : curr));
  }, []);

  const setDefaultPreset = useCallback((id: string) => {
    setPresets((prev) => {
      const target = prev.find((p) => p.id === id);
      const nextVal = target ? !target.isDefault : false;
      return prev.map((p) => ({
        ...p,
        isDefault: p.id === id ? nextVal : false,
      }));
    });
  }, []);

  const importPresetsJSON = useCallback(
    (jsonText: string): { imported: number; error?: string } => {
      const parsed = parseImportedPresets(jsonText);
      if (parsed.error) {
        pushToast(parsed.error, 'error');
        return { imported: 0, error: parsed.error };
      }
      const remainingSlots = MAX_PRESETS - presetsRef.current.length;
      if (remainingSlots <= 0) {
        const msg = `预设已满（上限 ${MAX_PRESETS}），请清理后再导入`;
        pushToast(msg, 'warn');
        return { imported: 0, error: msg };
      }
      const toImport = parsed.presets.slice(0, remainingSlots);
      setPresets((prev) => [...toImport, ...prev]);
      if (toImport.length < parsed.presets.length) {
        pushToast(
          `已导入 ${toImport.length} 个预设（达到上限 ${MAX_PRESETS}）`,
          'warn'
        );
      } else {
        pushToast(`已导入 ${toImport.length} 个预设`, 'info');
      }
      return { imported: toImport.length };
    },
    [pushToast]
  );

  const exportPresetsJSON = useCallback(() => {
    return serializePresets(presetsRef.current);
  }, []);

  // Modals
  const openExportModal = useCallback((open: boolean) => {
    setModals((m) => ({ ...m, export: open }));
  }, []);

  const openVideoModal = useCallback((file: File | null) => {
    setModals((m) => ({ ...m, videoFile: file }));
  }, []);

  const openShortcutsModal = useCallback((open: boolean) => {
    setModals((m) => ({ ...m, shortcuts: open }));
  }, []);

  const openSavePresetModal = useCallback((open: boolean) => {
    setModals((m) => ({ ...m, savePreset: open }));
  }, []);

  const clearPendingPresetApply = useCallback(() => {
    setModals((m) => ({ ...m, pendingPresetApply: null }));
  }, []);

  const activePresetName = useMemo(() => {
    const found = presets.find((p) => p.id === activePresetId);
    return found ? found.name : 'sheet';
  }, [presets, activePresetId]);

  // Derived undo/redo availability triggered via historyVersion
  const canUndo = historyVersion >= 0 && undoStackRef.current.length > 0;
  const canRedo = historyVersion >= 0 && redoStackRef.current.length > 0;

  const value = useMemo<AppContextValue>(
    () => ({
      frames,
      gridConfig,
      cutoutConfig,
      selectedIds,
      selectedSlots,
      checkerboard,
      eyedropperActive,
      eyedropperTargetFrameId,
      croppingFrameId,
      theme,
      presets,
      activePresetId,
      activePresetName,
      isDirty,
      canUndo,
      canRedo,
      modals,
      toasts,
      nextUploadIndex: uploadCounterRef.current,
      videoPlayback,
      customGridMode,

      addFrames,
      addFrameAtSlot,
      replaceFrame,
      reorderFrames,
      moveFrameByDelta,
      moveFrameToSlot,
      sortFrames,
      toggleExclude,
      deleteFrames,
      updateFrameCrop,
      updateFrameTransforms,
      updateGridConfig,
      updateCutoutConfig,
      setFrameCutoutOverride,
      mergeSelectedCells,
      unmergeCell,
      clearMergedCells,
      applyLayoutTemplate,
      adjustMinRows,
      setCustomGridMode,
      enterCustomGridMode,
      selectFrame,
      selectSlot,
      setSelectedSlots,
      clearSelection,
      setCheckerboard,
      setEyedropperActive,
      setCroppingFrameId,
      toggleTheme,
      undo,
      redo,
      setVideoPlaying,
      toggleVideoPlaying,
      seekAllVideos,
      reportVideoTime,
      setVideoMuted,
      setVideoLoop,
      setVideoRate,
      savePreset,
      requestApplyPreset,
      applyPresetNow,
      renamePreset,
      deletePreset,
      setDefaultPreset,
      importPresetsJSON,
      exportPresetsJSON,
      openExportModal,
      openVideoModal,
      openShortcutsModal,
      openSavePresetModal,
      clearPendingPresetApply,
      pushToast,
      dismissToast,
    }),
    [
      frames,
      gridConfig,
      cutoutConfig,
      selectedIds,
      selectedSlots,
      checkerboard,
      eyedropperActive,
      eyedropperTargetFrameId,
      croppingFrameId,
      theme,
      presets,
      activePresetId,
      activePresetName,
      isDirty,
      canUndo,
      canRedo,
      modals,
      toasts,
      videoPlayback,
      customGridMode,
      addFrames,
      addFrameAtSlot,
      replaceFrame,
      reorderFrames,
      moveFrameByDelta,
      moveFrameToSlot,
      sortFrames,
      toggleExclude,
      deleteFrames,
      updateFrameCrop,
      updateFrameTransforms,
      updateGridConfig,
      updateCutoutConfig,
      setFrameCutoutOverride,
      mergeSelectedCells,
      unmergeCell,
      clearMergedCells,
      applyLayoutTemplate,
      adjustMinRows,
      setCustomGridMode,
      enterCustomGridMode,
      selectFrame,
      selectSlot,
      setSelectedSlots,
      clearSelection,
      setCheckerboard,
      setEyedropperActive,
      setCroppingFrameId,
      toggleTheme,
      undo,
      redo,
      setVideoPlaying,
      toggleVideoPlaying,
      seekAllVideos,
      reportVideoTime,
      setVideoMuted,
      setVideoLoop,
      setVideoRate,
      savePreset,
      requestApplyPreset,
      applyPresetNow,
      renamePreset,
      deletePreset,
      setDefaultPreset,
      importPresetsJSON,
      exportPresetsJSON,
      openExportModal,
      openVideoModal,
      openShortcutsModal,
      openSavePresetModal,
      clearPendingPresetApply,
      pushToast,
      dismissToast,
    ]
  );

  return React.createElement(AppContext.Provider, { value }, children);
};

export function useAppStore(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppStore must be used within AppProvider');
  }
  return ctx;
}
