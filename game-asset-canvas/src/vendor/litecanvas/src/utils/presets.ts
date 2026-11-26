import { TextLayer, TextPreset } from '../types/editor';

export interface TextPresetMeta {
  id: TextPreset;
  label: string;
  category: 'basic' | 'handwriting' | 'effect';
  sampleText: string;
  defaults: Pick<
    TextLayer,
    | 'fontFamily'
    | 'fontSize'
    | 'fontStyle'
    | 'fill'
    | 'stroke'
    | 'strokeWidth'
    | 'letterSpacing'
  >;
}

export const TEXT_PRESETS: TextPresetMeta[] = [
  {
    id: 'heading',
    label: 'Heading',
    category: 'basic',
    sampleText: '主标题文本',
    defaults: {
      fontFamily: '"Plus Jakarta Sans", "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: 44,
      fontStyle: 'bold',
      fill: '#0F172A',
      stroke: '#0F172A',
      strokeWidth: 0,
      letterSpacing: -0.5,
    },
  },
  {
    id: 'subheading',
    label: 'Subheading',
    category: 'basic',
    sampleText: '副标题描述内容',
    defaults: {
      fontFamily: '"Plus Jakarta Sans", "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: 26,
      fontStyle: 'normal',
      fill: '#334155',
      stroke: '#334155',
      strokeWidth: 0,
      letterSpacing: 0,
    },
  },
  {
    id: 'marker',
    label: 'Marker',
    category: 'handwriting',
    sampleText: '手写马克笔标注',
    defaults: {
      fontFamily: '"Marker Felt", "Comic Sans MS", "Chalkboard SE", "Kaiti SC", cursive',
      fontSize: 34,
      fontStyle: 'bold italic',
      fill: '#2563EB',
      stroke: '#1D4ED8',
      strokeWidth: 1,
      letterSpacing: 0.5,
    },
  },
  {
    id: 'script',
    label: 'Script',
    category: 'handwriting',
    sampleText: 'Signature Script',
    defaults: {
      fontFamily: '"Snell Roundhand", "Brush Script MT", "Segoe Script", Georgia, serif',
      fontSize: 40,
      fontStyle: 'italic',
      fill: '#1E293B',
      stroke: '#1E293B',
      strokeWidth: 0,
      letterSpacing: 1,
    },
  },
  {
    id: 'bubble',
    label: 'Bubble',
    category: 'handwriting',
    sampleText: '圆润气泡文字',
    defaults: {
      fontFamily: '"Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", "YouYuan", sans-serif',
      fontSize: 38,
      fontStyle: 'bold',
      fill: '#60A5FA',
      stroke: '#1E3A8A',
      strokeWidth: 5,
      letterSpacing: 1,
    },
  },
  {
    id: 'meme',
    label: 'Meme',
    category: 'effect',
    sampleText: 'IMPACT MEME',
    defaults: {
      fontFamily: 'Impact, "Arial Black", "Heiti SC", sans-serif',
      fontSize: 48,
      fontStyle: 'bold',
      fill: '#FFFFFF',
      stroke: '#0F172A',
      strokeWidth: 6,
      letterSpacing: 1.5,
    },
  },
  {
    id: 'outline',
    label: 'Outline',
    category: 'effect',
    sampleText: '空心描边字',
    defaults: {
      fontFamily: '"Plus Jakarta Sans", "PingFang SC", sans-serif',
      fontSize: 44,
      fontStyle: 'bold',
      fill: 'transparent',
      stroke: '#2563EB',
      strokeWidth: 2.5,
      letterSpacing: 1,
    },
  },
];

export const COLOR_SWATCHES = [
  '#0F172A',
  '#475569',
  '#FFFFFF',
  '#2563EB',
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#EC4899',
  '#8B5CF6',
];
