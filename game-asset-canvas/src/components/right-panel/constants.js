// 右侧面板共享常量：节点分类、新增节点清单、可执行类型集合、卡片网格参数。
// 单一数据源：ADD_ITEMS 的 category 字段同时驱动 AddNodeTab 分组与 HistoryTab 分类筛选。
import { NODE_TYPES, NODE_TYPE_TO_PROCESSOR, NODE_META } from '../../utils/constants';
import { ADD_NODE_ITEMS } from '../../utils/canvas-constants';

// 节点分类（顶部 chips 筛选用）。category 字段同步打到 ADD_ITEMS 每项。
export const NODE_CATEGORIES = [
  { id: 'all', label: '全部' },
  { id: 'generate', label: '生成' },
  { id: 'image-process', label: '图像处理' },
  { id: 'edit', label: '编辑' },
  { id: 'media', label: '媒体' },
  { id: 'util', label: '工具' },
];

// 面板/菜单短标签覆盖：NODE_META.label 是节点卡长标题，此处用惯用短名。
const PANEL_LABEL_OVERRIDES = {
  [NODE_TYPES.textToImage]: '文生图',
  [NODE_TYPES.editImage]: '图生图',
};

// 派生自 utils/canvas-constants.js 的 ADD_NODE_ITEMS（唯一手工清单）。
// 新增节点不再改本文件：在 ADD_NODE_ITEMS 加 {type, category} 并补 NODE_META 即可。
export const ADD_ITEMS = ADD_NODE_ITEMS.map(({ type, category }) => ({
  type,
  category,
  label: PANEL_LABEL_OVERRIDES[type] || NODE_META[type]?.label || type,
}));

// 可执行节点类型集合（与 NodeExecuteDialog.EXEC_KIND 对应）：文生图/编辑图片/反推提示词/
// 生成配音/生成视频/抠图 + 11 个 ip* 图像处理节点 + 提取深度图（本地引擎节点）。
// 这些节点卡片 hover 时右上角显示 ⚡ 图标，点击打开执行对话框（不创建画布节点，产出只写生成记录）。
export const EXECUTABLE_TYPES = new Set([
  NODE_TYPES.textToImage,
  NODE_TYPES.editImage,
  NODE_TYPES.promptReverse,
  NODE_TYPES.textToVoice,
  NODE_TYPES.videoGenerator,
  ...Object.keys(NODE_TYPE_TO_PROCESSOR),
  NODE_TYPES.depthExtract,
]);

// 每张卡片最小宽度（px），用于响应式推算列数
export const MIN_CARD_WIDTH = 96;
// 列数范围：上限对齐最大分组项数（图像处理 12 项），面板足够宽时可整组一行展示；
// MIN_CARD_WIDTH 仍作为自然下限保护，避免卡片过窄。
export const MIN_COLS = 2;
export const MAX_COLS = 12;

// 连通分量着色板 —— bar 为色条实色，bg 为分区淡色背景。完整类名，供 Tailwind 静态扫描。
export const GROUP_PALETTE = [
  { bar: 'bg-blue-500', bg: 'bg-blue-500/10' },
  { bar: 'bg-emerald-500', bg: 'bg-emerald-500/10' },
  { bar: 'bg-amber-500', bg: 'bg-amber-500/10' },
  { bar: 'bg-purple-500', bg: 'bg-purple-500/10' },
  { bar: 'bg-rose-500', bg: 'bg-rose-500/10' },
  { bar: 'bg-cyan-500', bg: 'bg-cyan-500/10' },
  { bar: 'bg-orange-500', bg: 'bg-orange-500/10' },
  { bar: 'bg-pink-500', bg: 'bg-pink-500/10' },
];

/**
 * Union-Find 求无向连通分量，返回每个分量包含的节点 id 列表。
 * 用于「节点管理」tab 按连线关系自动分组展示。
 * 算法移植自 packages/web/src/components/workflow/workflow-node-list-panel.tsx。
 * @param {Array<{id:string}>} nodes
 * @param {Array<{source:string,target:string}>} edges
 * @returns {string[][]} 每个分量包含的节点 id 列表
 */
export function connectedComponents(nodes, edges) {
  const parent = new Map();
  const find = (x) => {
    let cur = x;
    while (parent.get(cur) !== cur) {
      parent.set(cur, parent.get(parent.get(cur)));
      cur = parent.get(cur);
    }
    return cur;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  for (const node of nodes) parent.set(node.id, node.id);
  for (const edge of edges) {
    if (parent.has(edge.source) && parent.has(edge.target)) union(edge.source, edge.target);
  }

  const buckets = new Map();
  for (const node of nodes) {
    const root = find(node.id);
    const list = buckets.get(root);
    if (list) list.push(node.id);
    else buckets.set(root, [node.id]);
  }
  return [...buckets.values()];
}
