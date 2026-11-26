export type FlowDirection = 'ltr' | 'rtl' | 'snake';
export type CellMode = 'original' | 'uniform' | 'contain';
export type UniformSizeSource = 'max' | 'min' | 'manual';
export type CellAlign = 'center' | 'top' | 'bottom' | 'left' | 'right';
export type LastRowFill = 'left' | 'right' | 'center' | 'justify';
export type CropUnit = 'px' | 'percent';
export type CutoutMethod = 'none' | 'alpha' | 'corner' | 'picked' | 'brightness';
export type ExportFormat = 'png' | 'jpeg' | 'webp';
export type ThemeMode = 'light' | 'dark';

export type SortMode =
  | 'natural'
  | 'reverse'
  | 'upload'
  | 'width-asc'
  | 'width-desc'
  | 'height-asc'
  | 'height-desc'
  | 'area-asc'
  | 'area-desc';

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FrameTransforms {
  flipH: boolean;
  flipV: boolean;
  /** 0..100 */
  opacity: number;
  /** Pixel offset inside cell (default 0) */
  offsetX?: number;
  offsetY?: number;
}

export type FrameTransformsPatch = Partial<FrameTransforms> & {
  deltaX?: number;
  deltaY?: number;
};

export interface FrameSource {
  type: 'image' | 'video';
  fileName: string;
  videoUrl?: string;
  videoTime?: number;
  duration?: number;
}

export interface VideoPlaybackState {
  playing: boolean;
  currentTime: number;
  muted: boolean;
  loop: boolean;
  rate: number;
  seekVersion: number;
}

export interface GridPos {
  row: number;
  col: number;
}

export interface MergedCell {
  id: string;
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}

export interface LayoutTemplate {
  id: string;
  name: string;
  columns: number;
  rows: number;
  spacing?: number;
  mergedCells: Omit<MergedCell, 'id'>[];
}

export interface Frame {
  id: string;
  uploadIndex: number;
  source: FrameSource;
  imageData: ImageData;
  width: number;
  height: number;
  crop?: CropRect;
  excluded: boolean;
  transforms: FrameTransforms;
  cacheKey: string;
  gridPos?: GridPos;
}

export interface UniformCrop {
  top: number;
  right: number;
  bottom: number;
  left: number;
  unit: CropUnit;
}

export interface GridConfig {
  columns: number;
  spacing: number;
  background: string;
  direction: FlowDirection;
  cellMode: CellMode;
  uniformSource: UniformSizeSource;
  cellSize: { width: number; height: number };
  align: CellAlign;
  lastRowFill: LastRowFill;
  trim: boolean;
  uniformCrop: UniformCrop;
  mergedCells: MergedCell[];
  minRows: number;
  showGridLines: boolean;
  gridLineColor: string;
  gridLineWidth: number;
}

export interface CutoutOverride {
  method?: CutoutMethod;
  tolerance?: number;
  pickedColor?: string | null;
}

export interface CutoutConfig {
  method: CutoutMethod;
  tolerance: number;
  pickedColor: string | null;
  perFrameOverrides: Record<string, CutoutOverride>;
}

export interface Preset {
  id: string;
  name: string;
  gridConfig: GridConfig;
  cutoutConfig?: CutoutConfig;
  isDefault: boolean;
  createdAt: number;
}

export interface VideoExtractConfig {
  startTime: number;
  endTime: number;
  mode: 'fps' | 'interval' | 'count';
  fps: number;
  intervalSeconds: number;
  count: number;
  maxFrames: number;
}

export interface ToastItem {
  id: string;
  message: string;
  kind: 'info' | 'warn' | 'error';
}

export interface AtlasFrameEntry {
  index: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  duration?: number;
}

export interface AtlasJSON {
  image: string;
  size: { width: number; height: number };
  grid: { columns: number; rows: number; spacing: number };
  frames: AtlasFrameEntry[];
}

export const DEFAULT_GRID_CONFIG: GridConfig = {
  columns: 4,
  spacing: 0,
  background: 'transparent',
  direction: 'ltr',
  cellMode: 'original',
  uniformSource: 'max',
  cellSize: { width: 256, height: 256 },
  align: 'center',
  lastRowFill: 'left',
  trim: false,
  uniformCrop: { top: 0, right: 0, bottom: 0, left: 0, unit: 'px' },
  mergedCells: [],
  minRows: 0,
  showGridLines: false,
  gridLineColor: '#2563EB',
  gridLineWidth: 2,
};

export const BUILT_IN_LAYOUT_TEMPLATES: LayoutTemplate[] = [
  { id: 'one-col', name: '一列', columns: 1, rows: 3, mergedCells: [] },
  { id: 'two-col', name: '两列', columns: 2, rows: 2, mergedCells: [] },
  { id: 'three-col', name: '三列', columns: 3, rows: 2, mergedCells: [] },
  { id: 'four-col', name: '四列', columns: 4, rows: 2, mergedCells: [] },
  { id: 'grid-3x3', name: '九宫格', columns: 3, rows: 3, spacing: 4, mergedCells: [] },
  {
    id: 'hero-left-2',
    name: '1大+2小',
    columns: 3,
    rows: 2,
    mergedCells: [{ row: 0, col: 0, rowSpan: 2, colSpan: 2 }],
  },
  {
    id: 'hero-right-2',
    name: '2小+1大',
    columns: 3,
    rows: 2,
    mergedCells: [{ row: 0, col: 1, rowSpan: 2, colSpan: 2 }],
  },
  {
    id: 'hero-top-3',
    name: '上大下3小',
    columns: 3,
    rows: 3,
    mergedCells: [{ row: 0, col: 0, rowSpan: 2, colSpan: 3 }],
  },
  {
    id: 'hero-left-4',
    name: '1大+4小',
    columns: 4,
    rows: 2,
    mergedCells: [{ row: 0, col: 0, rowSpan: 2, colSpan: 2 }],
  },
  {
    id: 'tall-left-2',
    name: '左竖+2横',
    columns: 3,
    rows: 2,
    mergedCells: [
      { row: 0, col: 0, rowSpan: 2, colSpan: 1 },
      { row: 0, col: 1, rowSpan: 1, colSpan: 2 },
      { row: 1, col: 1, rowSpan: 1, colSpan: 2 },
    ],
  },
  {
    id: 'hero-center',
    name: '中心大格',
    columns: 4,
    rows: 3,
    mergedCells: [{ row: 0, col: 1, rowSpan: 2, colSpan: 2 }],
  },
  {
    id: 'dual-hero',
    name: '双大拼图',
    columns: 4,
    rows: 2,
    mergedCells: [
      { row: 0, col: 0, rowSpan: 2, colSpan: 2 },
      { row: 0, col: 2, rowSpan: 2, colSpan: 2 },
    ],
  },
];

export const DEFAULT_CUTOUT_CONFIG: CutoutConfig = {
  method: 'none',
  tolerance: 40,
  pickedColor: null,
  perFrameOverrides: {},
};
