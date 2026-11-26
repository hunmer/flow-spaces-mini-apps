export type AssetStage = 'extract' | 'organize';

export type FrameMarker = 'jump' | 'duplicate' | 'loop' | null;

export interface CurvePoint {
  x: number;
  y: number;
}

export interface FrameEditParams {
  brightness: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
  hue: number; // -180..180
  lightness: number; // -100..100
  levelsBlack: number; // 0..254
  levelsWhite: number; // 1..255
  levelsGamma: number; // 0.2..3.0
  levelsOutBlack: number; // 0..255
  levelsOutWhite: number; // 0..255
  sharpenAmount: number; // 0..100
  sharpenRadius: number; // 1..3
  sharpenThreshold: number; // 0..50
  rotation: number; // 0, 90, 180, 270
  flipH: boolean;
  flipV: boolean;
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  chromaEnabled: boolean;
  chromaColor: string;
  chromaTolerance: number; // 0..100
  chromaSpill: number; // 0..100
  chromaFeather: number; // 0..10
  chromaAlphaLow: number; // 0..255
  chromaAlphaHigh: number; // 0..255
  curvePoints: CurvePoint[];
}

export interface GlobalLayerConfig {
  backgroundEnabled: boolean;
  backgroundColor: string;
  canvasWidth: number | null;
  canvasHeight: number | null;
}

export interface FrameItem {
  uid: string;
  originalIndex: number;
  timestamp: number;
  width: number;
  height: number;
  originalBlob: Blob;
  originalUrl: string;
  originalThumbUrl: string;
  editedBlob: Blob | null;
  editedUrl: string | null;
  editedThumbUrl: string | null;
  selected: boolean;
  marker: FrameMarker;
  grayscaleSig: Uint8Array;
  fileSize: number;
  editParams?: FrameEditParams;
  /** Persisted brush mask (PNG dataURL) from the last applied edit, so the
   *  eraser strokes survive frame switches inside the editor. */
  editBrushMaskUrl?: string | null;
}

export interface VideoSourceMeta {
  name: string;
  size: number;
  mimeType: string;
  width: number;
  height: number;
  duration: number;
  url: string;
}

export interface ExtractionStats {
  path: 'webcodecs' | 'seek' | 'import';
  durationMs: number;
  frameCount: number;
  skippedFrames: number;
}

export interface WorkspaceAsset {
  id: string;
  name: string;
  kind: 'video' | 'images' | 'zip';
  thumbUrl: string | null;
  source: VideoSourceMeta | null;
  stage: AssetStage;
  fps: number;
  frames: FrameItem[];
  extractStats: ExtractionStats | null;
  globalLayer: GlobalLayerConfig;
  exportConfig: ExportConfig;
}

export type ExportFormat = 'png-zip' | 'gif' | 'spritesheet' | 'apng' | 'webm' | 'mp4';

export interface ExportConfig {
  format: ExportFormat;
  scope: 'all' | 'selected';
  prefix: string;
  fps: number;
  scaleX: number;
  scaleY: number;
  lockAspect: boolean;
  columns: number;
  padding: number;
  alphaThreshold: number;
}

export const DEFAULT_EDIT_PARAMS: FrameEditParams = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  lightness: 0,
  levelsBlack: 0,
  levelsWhite: 255,
  levelsGamma: 1,
  levelsOutBlack: 0,
  levelsOutWhite: 255,
  sharpenAmount: 0,
  sharpenRadius: 1,
  sharpenThreshold: 0,
  rotation: 0,
  flipH: false,
  flipV: false,
  offsetX: 0,
  offsetY: 0,
  scaleX: 1,
  scaleY: 1,
  chromaEnabled: false,
  chromaColor: '#10b981',
  chromaTolerance: 10,
  chromaSpill: 40,
  chromaFeather: 2,
  chromaAlphaLow: 20,
  chromaAlphaHigh: 235,
  curvePoints: [
    { x: 0, y: 0 },
    { x: 0.5, y: 0.5 },
    { x: 1, y: 1 },
  ],
};

export const DEFAULT_GLOBAL_LAYER: GlobalLayerConfig = {
  backgroundEnabled: false,
  backgroundColor: '#FFFFFF',
  canvasWidth: null,
  canvasHeight: null,
};

export const DEFAULT_EXPORT_CONFIG: ExportConfig = {
  format: 'png-zip',
  scope: 'all',
  prefix: 'frame',
  fps: 20,
  scaleX: 1,
  scaleY: 1,
  lockAspect: true,
  columns: 6,
  padding: 2,
  alphaThreshold: 128,
};
