export type ToolMode = 'select' | 'pan' | 'detect' | 'grid' | 'crop' | 'pen';

export type AssetMode = 'ui' | 'sprite';

export type ThemeMode = 'light' | 'dark' | 'system';

export type CanvasBgMode = 'checker' | 'solid';

export interface CanvasBgSettings {
  mode: CanvasBgMode;
  color: string;
}

export type DetectMethod = 'alpha' | 'color' | 'eyedropper' | 'workflow';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// 多边形切片顶点：图像自然像素坐标（与 Rect 同一坐标系）。
export interface PolyPoint {
  x: number;
  y: number;
}

export interface Slice extends Rect {
  id: string;
  name: string;
  type: string;
  included: boolean;
  // 切片顶点序列（统一路径模型）：矩形切片 = 4 角锚点的闭合路径，多边形切片为
  // 任意 ≥3 点路径。x/y/w/h 始终保存顶点包围盒（bbox），保证既有排序/命中/导出/
  // 持久化按矩形逻辑照常工作；旧数据无 points 时消费者按矩形四角隐式处理。
  points?: PolyPoint[];
  // 用户分组（类 PS 图层组）：缺省表示未分组。分组定义冗余存在每个成员上，
  // 这样编组/改名/移动/解散都是普通的切片提交，撤销与持久化无需额外处理。
  groupId?: string;
  groupName?: string;
  // 「矩形转钢笔」标志：矩形切片经右键菜单转为自由编辑后为 true——此后拖角
  // 走顶点移动（自由变形）而非 bbox resize 语义；形状仍存 4 角 points。
  freeform?: boolean;
}

export interface ViewportState {
  scale: number;
  panX: number;
  panY: number;
}

// 钢笔工具绘制草稿：已放置顶点 + 鼠标位置（橡皮筋端点）。
// canClose 表示光标已进入首点闭合范围（屏幕 10px），渲染层据此高亮闭合提示。
export interface PenDraftState {
  points: PolyPoint[];
  cursor: PolyPoint | null;
  canClose: boolean;
}

export type DragState =
  | { kind: 'pan'; startScreenX: number; startScreenY: number; initialViewport: ViewportState }
  | { kind: 'create_slice'; startImgX: number; startImgY: number }
  | { kind: 'marquee'; startImgX: number; startImgY: number; additive: boolean }
  | { kind: 'move_slices'; startImgX: number; startImgY: number; initialSlices: Slice[]; selectedSet: Set<string> }
  // 统一路径模型：resize 记录完整初始切片，提交时把顶点按旧→新 bbox 比例映射。
  | { kind: 'resize_slice'; sliceId: string; handle: ResizeHandle; startImgX: number; startImgY: number; initialRect: Rect; initialSlice: Slice; baseSlices: Slice[] }
  | { kind: 'move_vertex'; sliceId: string; vertexIndex: number; startImgX: number; startImgY: number; initialSlice: Slice; baseSlices: Slice[] }
  // 修饰键点击锚点：down 时挂起，位移≤2px 的 up 执行增删锚点；位移超阈值升级为
  // resize（矩形角）或 move_vertex（多边形顶点）；边命中不可升级（拖动即取消）。
  // startScreenX/Y 用于屏幕位移阈值判定，startImgX/Y 是升级为拖拽态后的起点。
  | { kind: 'click_anchor'; sliceId: string; mode: 'vertex' | 'edge'; vertexIndex: number; edgeIndex: number; edgePoint: PolyPoint; startScreenX: number; startScreenY: number; startImgX: number; startImgY: number; initialSlice: Slice; baseSlices: Slice[]; upgrade: { kind: 'resize'; handle: ResizeHandle } | { kind: 'move_vertex' } | null }
  | { kind: 'drag_guide'; axis: 'row' | 'col'; index: number; baseGrid: GridParams; initialSlices: Slice[] }
  | { kind: 'crop_box'; startImgX: number; startImgY: number };

export interface AutoDetectParams {
  method: DetectMethod;
  tolerance: number;
  minArea: number;
  /** 外扩边距：矩形模式扩四边；outline 模式沿轮廓向外扩充。 */
  padding: number;
  /** 描边框选：true 时沿对象轮廓生成多边形选区（padding 沿轮廓扩充）。 */
  outline?: boolean;
  removeNested?: boolean;
  referenceColor: [number, number, number];
}

export interface GridParams {
  rows: number;
  cols: number;
  rowGuides: number[];
  colGuides: number[];
  fps: number;
}

export interface HistorySnapshot {
  slices: Slice[];
  imageId: string;
  width: number;
  height: number;
  gridParams: GridParams;
}

export interface FileTab {
  id: string;
  fileName: string;
  mimeType: string;
  imageId: string;
  width: number;
  height: number;
  thumbnailUrl: string;
  slices: Slice[];
  selectedIds: string[];
  hoveredId: string | null;
  viewport: ViewportState;
  assetMode: AssetMode;
  tool: ToolMode;
  detectParams: AutoDetectParams;
  gridParams: GridParams;
  cropRect: Rect | null;
  typeFilter: string;
  searchQuery: string;
  dirty: boolean;
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
}

export type ExportScope = 'all' | 'included' | 'filtered';
export type ExportFormat = 'zip' | 'png';
export type ExportTarget = 'current' | 'all_tabs';

export interface ExportOptions {
  scope: ExportScope;
  format: ExportFormat;
  target: ExportTarget;
}

export interface ExportProgress {
  completed: number;
  total: number;
  running: boolean;
}

export type DetectScopeMode = 'whole' | 'batch' | 'single';

export type BatchCutoutTarget = 'all' | 'selected';

export interface CutoutConfig {
  scopeMode: DetectScopeMode;
  batchTarget: BatchCutoutTarget;
  targetSliceId: string | null;
  removeBg: boolean;
  tightenBounds: boolean;
  splitSubSlices: boolean;
}

export interface CutoutControllerProps {
  config: CutoutConfig;
  popoverVersion: number;
  onConfigChange: (patch: Partial<CutoutConfig>) => void;
  onRunSecondaryCutout: () => void;
}

// 编辑器 reducer 的动作类型联合（自 fileModel.ts 移入以控制该文件规模）。
export type EditorAction =
  | { type: 'RESTORE_SESSION'; tabs: FileTab[]; activeTabId: string | null }
  | { type: 'ADD_TABS'; tabs: FileTab[] }
  | { type: 'SET_ACTIVE_TAB'; tabId: string }
  | { type: 'CLOSE_TAB'; tabId: string }
  | { type: 'SET_VIEWPORT'; tabId: string; viewport: ViewportState }
  | { type: 'SET_ASSET_MODE'; tabId: string; assetMode: AssetMode }
  | { type: 'SET_TOOL'; tabId: string; tool: ToolMode }
  | { type: 'SET_SELECTED'; tabId: string; selectedIds: string[] }
  | { type: 'SET_HOVERED'; tabId: string; hoveredId: string | null }
  | { type: 'SET_FILTER'; tabId: string; typeFilter?: string; searchQuery?: string }
  | { type: 'SET_CROP_RECT'; tabId: string; cropRect: Rect | null }
  | { type: 'SET_DETECT_PARAMS'; tabId: string; params: Partial<AutoDetectParams> }
  | { type: 'COMMIT_SLICES'; tabId: string; slices: Slice[]; selectedIds?: string[]; gridParams?: GridParams; newImageId?: string; thumbnailUrl?: string }
  | { type: 'PREVIEW_SLICES'; tabId: string; slices: Slice[]; gridParams?: GridParams }
  | { type: 'UPDATE_SLICE_PROP'; tabId: string; sliceId: string; patch: Partial<Slice>; recordHistory: boolean }
  | {
      type: 'COMMIT_CROP';
      tabId: string;
      newImageId: string;
      width: number;
      height: number;
      thumbnailUrl: string;
      slices: Slice[];
      gridParams: GridParams;
      viewport: ViewportState;
    }
  | { type: 'UNDO'; tabId: string }
  | { type: 'REDO'; tabId: string }
  | { type: 'MARK_SAVED'; tabId: string };
