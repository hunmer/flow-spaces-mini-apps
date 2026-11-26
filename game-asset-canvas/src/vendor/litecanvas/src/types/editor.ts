export type ThemeMode = 'light' | 'dark';

export type ToolType =
  | 'select'
  | 'hand'
  | 'crop'
  | 'resize'
  | 'draw'
  | 'shape'
  | 'text'
  | 'cutout'
  | 'innerStroke';

export type CutoutMode = 'color' | 'auto';

export type LayerType = 'image' | 'draw' | 'paint' | 'shape' | 'text';

export interface BaseLayer {
  id: string;
  name: string;
  type: LayerType;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
}

export interface ImageLayer extends BaseLayer {
  type: 'image';
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  cornerRadius?: number;
}

export type BrushKind = 'pencil' | 'marker' | 'soft' | 'eraser';

export interface DrawLayer extends BaseLayer {
  type: 'draw';
  points: number[];
  stroke: string;
  strokeWidth: number;
  brushKind: BrushKind;
  tension: number;
}

export interface PaintStroke {
  id: string;
  points: number[];
  stroke: string;
  strokeWidth: number;
  brushKind: BrushKind;
  tension: number;
  opacity: number;
}

export interface PaintLayer extends BaseLayer {
  type: 'paint';
  strokes: PaintStroke[];
}

export type ShapeKind =
  | 'rect'
  | 'circle'
  | 'triangle'
  | 'ellipse'
  | 'star'
  | 'polygon'
  | 'diamond'
  | 'arrow';

export type ShapeStyleMode = 'filled' | 'outline' | 'gradient';

export interface ShapeLayer extends BaseLayer {
  type: 'shape';
  shapeKind: ShapeKind;
  styleMode: ShapeStyleMode;
  fill: string;
  gradientStart: string;
  gradientEnd: string;
  stroke: string;
  strokeWidth: number;
  cornerRadius: number;
}

export type TextPreset =
  | 'heading'
  | 'subheading'
  | 'marker'
  | 'script'
  | 'bubble'
  | 'meme'
  | 'outline';

export type TextAlign = 'left' | 'center' | 'right';

export interface TextLayer extends BaseLayer {
  type: 'text';
  text: string;
  preset: TextPreset;
  fontFamily: string;
  fontSize: number;
  fontStyle: 'normal' | 'bold' | 'italic' | 'bold italic';
  fill: string;
  stroke: string;
  strokeWidth: number;
  align: TextAlign;
  letterSpacing: number;
}

export type EditorLayer =
  | ImageLayer
  | DrawLayer
  | PaintLayer
  | ShapeLayer
  | TextLayer;

export type CropAspectPreset =
  | 'free'
  | '1:1'
  | '4:3'
  | '3:2'
  | '16:9'
  | '9:16'
  | '3:4';

export interface CropState {
  left: number;
  top: number;
  width: number;
  height: number;
  aspectPreset: CropAspectPreset;
  straighten: number; // -45 to +45 degrees
  cornerRadius: number; // 0 to 200 px
}

export interface HistorySnapshot {
  width: number;
  height: number;
  background: string; // 'transparent' or hex color
  cornerRadius: number;
  layers: EditorLayer[];
}

export interface EditorDocument {
  id: string;
  name: string;
  width: number;
  height: number;
  background: string; // 'transparent' or hex
  cornerRadius: number;
  layers: EditorLayer[];
  selectedLayerId: string | null;
  history: HistorySnapshot[];
  historyIndex: number;
  zoom: number;
  panX: number;
  panY: number;
}

export type ExportFormat = 'png' | 'jpg' | 'webp';

export interface ExportOptions {
  format: ExportFormat;
  quality: number; // 0.1 - 1.0
  scale: number; // 1 or 2
}
