import { useCallback, useState } from 'react';
import NodeShell from './NodeShell';
import PixelBuildingDialog from '../PixelBuildingDialog';
import { NODE_TYPES } from '../../utils/constants';

/**
 * 建筑素材生成节点：本地参数化像素建筑（vendor parametric-topdown-pixel-architecture）。
 *
 * 节点本体不带表单：只提供一个「打开建筑工坊」按钮，在对话框里加载
 * vendor 原版网页（srcdoc 重写资源引用，见 utils/tb-workshop.js）。
 * 工坊页面由桥接脚本注入「 导出到画布 / 全部方向到画布」按钮，
 * 导出的 PNG 经宿主上传后写 data.output.images，可连线下游。
 *
 * Agent 路径保留：data.onPixelBuilding(id, params) + PARAMS_SCHEMA（get_node_params 可读），
 * agent 可不打开工坊直接按参数渲染（Canvas.handlePixelBuilding → utils/pixel-building.js）。
 */

// 10 风格（vendor atlases.js TB.BUILTIN_ASSETS.atlases 静态镜像，渲染时按 id 取图集）
export const STYLE_OPTIONS = [
  { value: 'jiangnan', label: '江南古镇' },
  { value: 'forest', label: '欧式风格' },
  { value: 'desert', label: '沙漠聚落' },
  { value: 'machiya', label: '日式町屋' },
  { value: 'nordic', label: '北欧雪乡' },
  { value: 'harbor', label: '热带海港' },
  { value: 'palace', label: '中式宫阙' },
  { value: 'gothic', label: '哥特城镇' },
  { value: 'steamworks', label: '蒸汽工业' },
  { value: 'jiangnan_pixel', label: '像素江南' },
];

// 46 建筑类型（vendor catalog.js TB.CATALOG 静态镜像，按 10 类分组）
export const TYPE_OPTIONS = [
  { value: 'house', label: '居住 · 普通民居' },
  { value: 'farmhouse', label: '居住 · 农舍' },
  { value: 'villa', label: '居住 · 富商宅院' },
  { value: 'manor', label: '居住 · 庄园' },
  { value: 'general_store', label: '商业 · 杂货铺' },
  { value: 'weaponsmith', label: '商业 · 武器铺' },
  { value: 'armorer', label: '商业 · 防具铺' },
  { value: 'apothecary', label: '商业 · 药铺' },
  { value: 'market_stall', label: '商业 · 集市摊位' },
  { value: 'inn', label: '食宿 · 客栈' },
  { value: 'tavern', label: '食宿 · 酒馆' },
  { value: 'teahouse', label: '食宿 · 茶馆' },
  { value: 'posthouse', label: '食宿 · 驿站' },
  { value: 'forge', label: '手工业 · 铁匠铺' },
  { value: 'carpenter', label: '手工业 · 木工作坊' },
  { value: 'tailor', label: '手工业 · 裁缝铺' },
  { value: 'alchemy', label: '手工业 · 炼丹工坊' },
  { value: 'granary', label: '农业 · 粮仓' },
  { value: 'mill', label: '农业 · 磨坊' },
  { value: 'stable', label: '农业 · 马厩' },
  { value: 'animal_shed', label: '农业 · 畜棚' },
  { value: 'greenhouse', label: '农业 · 温室' },
  { value: 'magistrate', label: '管理 · 衙门' },
  { value: 'town_hall', label: '管理 · 议事厅' },
  { value: 'guild', label: '管理 · 公会' },
  { value: 'escort_hall', label: '管理 · 镖局' },
  { value: 'clan_hall', label: '管理 · 门派大殿' },
  { value: 'temple', label: '文化 · 寺庙' },
  { value: 'ancestral_hall', label: '文化 · 祠堂' },
  { value: 'cathedral', label: '文化 · 宗教大殿' },
  { value: 'academy', label: '文化 · 书院' },
  { value: 'library', label: '文化 · 藏书楼' },
  { value: 'gate', label: '防御 · 城门' },
  { value: 'wall', label: '防御 · 城墙' },
  { value: 'watchtower', label: '防御 · 瞭望塔' },
  { value: 'barracks', label: '防御 · 兵营' },
  { value: 'fortress', label: '防御 · 堡垒' },
  { value: 'dock', label: '交通 · 码头' },
  { value: 'boathouse', label: '交通 · 船屋' },
  { value: 'carriage_station', label: '交通 · 车马站' },
  { value: 'checkpoint', label: '交通 · 关隘' },
  { value: 'abandoned_house', label: '探索 · 废屋' },
  { value: 'ruins', label: '探索 · 遗迹' },
  { value: 'tomb', label: '探索 · 墓穴' },
  { value: 'mine', label: '探索 · 矿井入口' },
  { value: 'mage_tower', label: '探索 · 术士楼' },
];

const LOOK_OPTIONS = [
  { value: '0', label: '标准' },
  { value: '1', label: '变体一' },
  { value: '2', label: '变体二' },
  { value: '3', label: '变体三' },
];

const DIRECTION_SELECT = [
  { value: '1', label: '1 方向' },
  { value: '2', label: '2 方向' },
  { value: '4', label: '4 方向' },
  { value: '8', label: '8 方向' },
];

const SIZE_SELECT = [
  { value: '128', label: '128' },
  { value: '256', label: '256' },
  { value: '384', label: '384' },
  { value: '512', label: '512' },
  { value: '768', label: '768' },
  { value: 'auto', label: '自适应' },
];

const OUTLINE_SELECT = [
  { value: '0', label: '无' },
  { value: '1', label: '1px' },
  { value: '2', label: '2px' },
  { value: '3', label: '3px' },
];

const FLOORS_SELECT = [
  { value: '', label: '默认' },
  { value: '1', label: '1 层' },
  { value: '2', label: '2 层' },
  { value: '3', label: '3 层' },
  { value: '4', label: '4 层' },
  { value: '5', label: '5 层' },
];

// 参数 schema（节点 UI 不再渲染表单；agent 通过 get_node_params 读取后调 execute_node 渲染）
export const PARAMS_SCHEMA = [
  { key: 'styleId', label: '风格', type: 'select', options: STYLE_OPTIONS, default: 'jiangnan', description: '建筑像素风格（10 种图集）。' },
  { key: 'typeId', label: '建筑类型', type: 'select', options: TYPE_OPTIONS, default: 'house', description: '46 种建筑类型，覆盖居住/商业/食宿/农业/防御等 10 大类。' },
  { key: 'look', label: '外观变体', type: 'select', options: LOOK_OPTIONS, default: '0', description: '同类型的外观变体 0-3。' },
  { key: 'floors', label: '层数', type: 'select', options: FLOORS_SELECT, default: '', description: '覆盖建筑层数；「默认」用类型默认值。' },
  { key: 'shapeSeed', label: '体型种子', type: 'number', default: 60421, description: '控制建筑体量形态的随机种子。' },
  { key: 'detailSeed', label: '细节种子', type: 'number', default: 101, description: '控制门窗等细节布局的随机种子。' },
  { key: 'appearanceSeed', label: '外观种子', type: 'number', default: 101, description: '控制材质外观的随机种子。' },
  { key: 'directionCount', label: '方向数', type: 'select', options: DIRECTION_SELECT, default: '4', description: '生成几个朝向的俯视图（游戏素材常用 4/8 方向）。' },
  { key: 'pitch', label: '俯角', type: 'number', default: 45, description: '相机俯仰角 0-90 度；90 为纯顶视。' },
  { key: 'size', label: '输出尺寸', type: 'select', options: SIZE_SELECT, default: '512', description: '固定边长或自适应（按建筑实际尺寸计算）。' },
  { key: 'outline', label: '描边', type: 'select', options: OUTLINE_SELECT, default: '0', description: '建筑轮廓内描边宽度。' },
  { key: 'transparent', label: '透明背景', type: 'bool', default: true, description: '关闭时用纯色背景填充。' },
];

export default function PixelBuildingNode({ id, data, selected }) {
  const status = data?.status || 'idle';
  const running = status === 'running';
  const onUpdate = data?.onUpdate;
  const onCancelProcess = data?.onCancelProcess;
  const [deskOpen, setDeskOpen] = useState(false);

  const handleSave = useCallback((urls) => {
    onUpdate?.({ status: 'done', output: { images: urls }, error: undefined, statusMsg: '' });
  }, [onUpdate]);

  return (
    <NodeShell id={id} nodeType={NODE_TYPES.pixelBuilding} data={data} selected={selected} sourceHandle>
      <p className="text-[10px] leading-snug text-muted-foreground">
        本地参数化像素建筑工坊：10 风格 × 46 类型，可调种子/视角/描边，浏览器端渲染
      </p>

      <button
        type="button"
        onClick={() => setDeskOpen(true)}
        className="w-full rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90"
      >
        🏛️ 打开建筑工坊
      </button>

      {running && (
        <div className="flex items-center gap-2">
          <p className="flex-1 rounded-md bg-primary/10 px-2 py-1 text-[10px] text-primary">
            {data?.statusMsg || 'Agent 正在生成…'}
          </p>
          <button
            type="button"
            onClick={() => onCancelProcess?.(id)}
            title="取消生成"
            className="shrink-0 rounded-md border border-destructive bg-background px-2 py-1 text-[10px] font-medium text-destructive transition hover:bg-destructive hover:text-destructive-foreground"
          >
            取消
          </button>
        </div>
      )}

      {status === 'cancelled' && (
        <p className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">已取消</p>
      )}
      {data?.error && (
        <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-500">{data.error}</p>
      )}

      <PixelBuildingDialog
        open={deskOpen}
        onSave={handleSave}
        onClose={() => setDeskOpen(false)}
      />
    </NodeShell>
  );
}
