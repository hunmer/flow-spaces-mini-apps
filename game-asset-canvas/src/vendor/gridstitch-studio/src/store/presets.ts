import {
  CellAlign,
  CellMode,
  CropUnit,
  CutoutConfig,
  CutoutMethod,
  CutoutOverride,
  DEFAULT_CUTOUT_CONFIG,
  DEFAULT_GRID_CONFIG,
  FlowDirection,
  GridConfig,
  LastRowFill,
  MergedCell,
  Preset,
  ThemeMode,
  UniformSizeSource,
} from '../types';

export const MAX_PRESETS = 50;

const STORAGE_KEYS = {
  presets: 'gridstitch.presets.v1',
  lastConfig: 'gridstitch.lastConfig.v1',
  theme: 'gridstitch.theme.v1',
} as const;

const VALID_DIRECTIONS: FlowDirection[] = ['ltr', 'rtl', 'snake'];
const VALID_CELL_MODES: CellMode[] = ['original', 'uniform', 'contain'];
const VALID_UNIFORM_SOURCES: UniformSizeSource[] = ['max', 'min', 'manual'];
const VALID_ALIGNS: CellAlign[] = ['center', 'top', 'bottom', 'left', 'right'];
const VALID_LAST_ROW: LastRowFill[] = ['left', 'right', 'center', 'justify'];
const VALID_CROP_UNITS: CropUnit[] = ['px', 'percent'];
const VALID_CUTOUT_METHODS: CutoutMethod[] = [
  'none',
  'alpha',
  'corner',
  'picked',
  'brightness',
];

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function cloneGridConfig(cfg: GridConfig): GridConfig {
  return {
    ...cfg,
    cellSize: { ...cfg.cellSize },
    uniformCrop: { ...cfg.uniformCrop },
    mergedCells: Array.isArray(cfg.mergedCells)
      ? cfg.mergedCells.map((m) => ({ ...m }))
      : [],
    minRows: typeof cfg.minRows === 'number' && Number.isFinite(cfg.minRows) ? cfg.minRows : 0,
    showGridLines: Boolean(cfg.showGridLines),
    gridLineColor:
      typeof cfg.gridLineColor === 'string' && cfg.gridLineColor.trim()
        ? cfg.gridLineColor.trim()
        : DEFAULT_GRID_CONFIG.gridLineColor,
    gridLineWidth:
      typeof cfg.gridLineWidth === 'number' && Number.isFinite(cfg.gridLineWidth)
        ? Math.round(clamp(cfg.gridLineWidth, 1, 32))
        : DEFAULT_GRID_CONFIG.gridLineWidth,
  };
}

export function cloneCutoutConfig(cfg: CutoutConfig): CutoutConfig {
  const overrides: Record<string, CutoutOverride> = {};
  for (const [k, v] of Object.entries(cfg.perFrameOverrides)) {
    overrides[k] = { ...v };
  }
  return {
    method: cfg.method,
    tolerance: cfg.tolerance,
    pickedColor: cfg.pickedColor,
    perFrameOverrides: overrides,
  };
}

export function sanitizeGridConfig(raw: unknown): GridConfig {
  const d = cloneGridConfig(DEFAULT_GRID_CONFIG);
  if (!raw || typeof raw !== 'object') return d;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.columns === 'number') {
    d.columns = Math.round(clamp(obj.columns, 1, 32));
  }
  if (typeof obj.spacing === 'number') {
    d.spacing = Math.round(clamp(obj.spacing, 0, 64));
  }
  if (typeof obj.background === 'string' && obj.background.trim()) {
    d.background = obj.background.trim();
  }
  if (VALID_DIRECTIONS.includes(obj.direction as FlowDirection)) {
    d.direction = obj.direction as FlowDirection;
  }
  if (VALID_CELL_MODES.includes(obj.cellMode as CellMode)) {
    d.cellMode = obj.cellMode as CellMode;
  }
  if (VALID_UNIFORM_SOURCES.includes(obj.uniformSource as UniformSizeSource)) {
    d.uniformSource = obj.uniformSource as UniformSizeSource;
  }
  if (obj.cellSize && typeof obj.cellSize === 'object') {
    const cs = obj.cellSize as Record<string, unknown>;
    if (typeof cs.width === 'number') {
      d.cellSize.width = Math.round(clamp(cs.width, 1, 8192));
    }
    if (typeof cs.height === 'number') {
      d.cellSize.height = Math.round(clamp(cs.height, 1, 8192));
    }
  }
  if (VALID_ALIGNS.includes(obj.align as CellAlign)) {
    d.align = obj.align as CellAlign;
  }
  if (VALID_LAST_ROW.includes(obj.lastRowFill as LastRowFill)) {
    d.lastRowFill = obj.lastRowFill as LastRowFill;
  }
  if (typeof obj.trim === 'boolean') {
    d.trim = obj.trim;
  }
  if (obj.uniformCrop && typeof obj.uniformCrop === 'object') {
    const uc = obj.uniformCrop as Record<string, unknown>;
    const unit: CropUnit = VALID_CROP_UNITS.includes(uc.unit as CropUnit)
      ? (uc.unit as CropUnit)
      : 'px';
    const maxVal = unit === 'percent' ? 50 : 2000;
    d.uniformCrop = {
      unit,
      top: typeof uc.top === 'number' ? clamp(uc.top, 0, maxVal) : 0,
      right: typeof uc.right === 'number' ? clamp(uc.right, 0, maxVal) : 0,
      bottom: typeof uc.bottom === 'number' ? clamp(uc.bottom, 0, maxVal) : 0,
      left: typeof uc.left === 'number' ? clamp(uc.left, 0, maxVal) : 0,
    };
  }
  if (typeof obj.minRows === 'number') {
    d.minRows = Math.round(clamp(obj.minRows, 0, 128));
  }
  if (typeof obj.showGridLines === 'boolean') {
    d.showGridLines = obj.showGridLines;
  }
  if (typeof obj.gridLineColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(obj.gridLineColor.trim())) {
    d.gridLineColor = obj.gridLineColor.trim().toUpperCase();
  }
  if (typeof obj.gridLineWidth === 'number') {
    d.gridLineWidth = Math.round(clamp(obj.gridLineWidth, 1, 32));
  }
  if (Array.isArray(obj.mergedCells)) {
    const validMerged: MergedCell[] = [];
    for (const item of obj.mergedCells) {
      if (!item || typeof item !== 'object') continue;
      const m = item as Record<string, unknown>;
      if (
        typeof m.row !== 'number' ||
        typeof m.col !== 'number' ||
        typeof m.rowSpan !== 'number' ||
        typeof m.colSpan !== 'number'
      ) {
        continue;
      }
      const row = Math.max(0, Math.round(m.row));
      const col = Math.max(0, Math.round(m.col));
      if (col >= d.columns) continue;
      const rowSpan = Math.max(1, Math.min(64, Math.round(m.rowSpan)));
      const colSpan = Math.max(1, Math.min(d.columns - col, Math.round(m.colSpan)));
      if (rowSpan * colSpan <= 1) continue;
      validMerged.push({
        id:
          typeof m.id === 'string' && m.id.trim()
            ? m.id.trim()
            : generateId('merge'),
        row,
        col,
        rowSpan,
        colSpan,
      });
    }
    d.mergedCells = validMerged;
  } else {
    d.mergedCells = [];
  }
  return d;
}

export function sanitizeCutoutConfig(raw: unknown): CutoutConfig {
  const d = cloneCutoutConfig(DEFAULT_CUTOUT_CONFIG);
  if (!raw || typeof raw !== 'object') return d;
  const obj = raw as Record<string, unknown>;

  if (VALID_CUTOUT_METHODS.includes(obj.method as CutoutMethod)) {
    d.method = obj.method as CutoutMethod;
  }
  if (typeof obj.tolerance === 'number') {
    d.tolerance = Math.round(clamp(obj.tolerance, 0, 765));
  }
  if (typeof obj.pickedColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.pickedColor)) {
    d.pickedColor = obj.pickedColor.toUpperCase();
  } else if (obj.pickedColor === null) {
    d.pickedColor = null;
  }
  // Per-frame overrides are tied to ephemeral frame IDs; do not persist stale IDs across sessions.
  d.perFrameOverrides = {};
  return d;
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizePreset(raw: unknown): Preset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
  if (!obj.gridConfig || typeof obj.gridConfig !== 'object') return null;

  const preset: Preset = {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : generateId('preset'),
    name: obj.name.trim().slice(0, 64),
    gridConfig: sanitizeGridConfig(obj.gridConfig),
    isDefault: Boolean(obj.isDefault),
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : Date.now(),
  };

  if (obj.cutoutConfig && typeof obj.cutoutConfig === 'object') {
    preset.cutoutConfig = sanitizeCutoutConfig(obj.cutoutConfig);
  }
  return preset;
}

export function loadPresets(): Preset[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEYS.presets);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: Preset[] = [];
    let defaultSeen = false;
    for (const item of parsed) {
      const p = sanitizePreset(item);
      if (!p) continue;
      if (p.isDefault) {
        if (defaultSeen) p.isDefault = false;
        defaultSeen = true;
      }
      result.push(p);
      if (result.length >= MAX_PRESETS) break;
    }
    return result;
  } catch {
    return [];
  }
}

export function savePresets(presets: Preset[]): boolean {
  const storage = getStorage();
  if (!storage) return false;
  try {
    const trimmed = presets.slice(0, MAX_PRESETS);
    storage.setItem(STORAGE_KEYS.presets, JSON.stringify(trimmed));
    return true;
  } catch {
    return false;
  }
}

export function loadLastConfig(): {
  gridConfig: GridConfig;
  cutoutConfig: CutoutConfig;
} | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEYS.lastConfig);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      gridConfig: sanitizeGridConfig((parsed as Record<string, unknown>).gridConfig),
      cutoutConfig: sanitizeCutoutConfig((parsed as Record<string, unknown>).cutoutConfig),
    };
  } catch {
    return null;
  }
}

export function saveLastConfig(
  gridConfig: GridConfig,
  cutoutConfig: CutoutConfig
): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(
      STORAGE_KEYS.lastConfig,
      JSON.stringify({
        gridConfig: cloneGridConfig(gridConfig),
        cutoutConfig: sanitizeCutoutConfig(cutoutConfig),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getInitialSessionConfig(presets: Preset[]): {
  gridConfig: GridConfig;
  cutoutConfig: CutoutConfig;
  activePresetId: string | null;
} {
  const defaultPreset = presets.find((p) => p.isDefault);
  if (defaultPreset) {
    return {
      gridConfig: cloneGridConfig(defaultPreset.gridConfig),
      cutoutConfig: defaultPreset.cutoutConfig
        ? cloneCutoutConfig(defaultPreset.cutoutConfig)
        : cloneCutoutConfig(DEFAULT_CUTOUT_CONFIG),
      activePresetId: defaultPreset.id,
    };
  }
  const last = loadLastConfig();
  if (last) {
    return {
      gridConfig: last.gridConfig,
      cutoutConfig: last.cutoutConfig,
      activePresetId: null,
    };
  }
  return {
    gridConfig: cloneGridConfig(DEFAULT_GRID_CONFIG),
    cutoutConfig: cloneCutoutConfig(DEFAULT_CUTOUT_CONFIG),
    activePresetId: null,
  };
}

export function loadTheme(): ThemeMode {
  const storage = getStorage();
  if (!storage) return 'light';
  try {
    const val = storage.getItem(STORAGE_KEYS.theme);
    return val === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function saveTheme(theme: ThemeMode): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEYS.theme, theme);
  } catch {
    // Ignore storage errors
  }
}

export function createPresetRecord(
  name: string,
  gridConfig: GridConfig,
  cutoutConfig: CutoutConfig | undefined,
  isDefault: boolean
): Preset {
  return {
    id: generateId('preset'),
    name: name.trim().slice(0, 64),
    gridConfig: cloneGridConfig(gridConfig),
    cutoutConfig: cutoutConfig ? sanitizeCutoutConfig(cutoutConfig) : undefined,
    isDefault,
    createdAt: Date.now(),
  };
}

export function serializePresets(presets: Preset[]): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      presets,
    },
    null,
    2
  );
}

export function parseImportedPresets(jsonText: string): {
  presets: Preset[];
  error?: string;
} {
  try {
    const parsed = JSON.parse(jsonText);
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).presets)
        ? ((parsed as Record<string, unknown>).presets as unknown[])
        : null;

    if (!list) {
      return { presets: [], error: '预设 JSON 格式无效' };
    }

    const valid: Preset[] = [];
    for (const item of list) {
      const p = sanitizePreset(item);
      if (p) {
        // Assign fresh ID on import to avoid colliding with existing presets
        p.id = generateId('preset');
        p.isDefault = false;
        valid.push(p);
      }
    }

    if (valid.length === 0) {
      return { presets: [], error: '未找到有效的预设条目' };
    }

    return { presets: valid };
  } catch {
    return { presets: [], error: 'JSON 解析失败，请检查文件格式' };
  }
}
