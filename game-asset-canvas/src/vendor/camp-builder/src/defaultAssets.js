// 源自 scratch/camp-builder/assets.js（postprocess.py 生成），随素材一起迁移。
// 新增生成素材时由 GeneratePanel 动态 append 到 assets 状态。

export const BASE = import.meta.env.BASE_URL || './';

export const DEFAULT_MAP = { src: `${BASE}assets/empty_map.png`, width: 2752, height: 1536 };
export const SCENE_FULL = `${BASE}assets/scene_full.png`;
export const STYLE_REF = `${BASE}assets/ref.jpg`;

export const ASSETS = [
  { id: 'tent', name: '帐篷', src: `${BASE}assets/sprites/tent.png`, w: 630, ratio: 1.2234 },
  { id: 'petcare', name: '宠物屋', src: `${BASE}assets/sprites/petcare.png`, w: 470, ratio: 1.5699 },
  { id: 'shop', name: '商店', src: `${BASE}assets/sprites/shop.png`, w: 560, ratio: 1.5077 },
  { id: 'mapboard', name: '地图告示板', src: `${BASE}assets/sprites/mapboard.png`, w: 320, ratio: 1.0068 },
  { id: 'chest', name: '宝箱', src: `${BASE}assets/sprites/chest.png`, w: 185, ratio: 0.8402 },
  { id: 'weapons', name: '武器台', src: `${BASE}assets/sprites/weapons.png`, w: 560, ratio: 1.1072 },
  { id: 'campfire', name: '营火', src: `${BASE}assets/sprites/campfire.png`, w: 420, ratio: 1.4786 },
  { id: 'fence', name: '围栏', src: `${BASE}assets/sprites/fence.png`, w: 660, ratio: 3.7333 },
];

export const DEFAULT_LAYOUT = [
  { id: 'tent', x: 358, y: 1032, w: 630, flip: false },
  { id: 'petcare', x: 647, y: 610, w: 470, flip: false },
  { id: 'shop', x: 1569, y: 680, w: 560, flip: false },
  { id: 'mapboard', x: 2243, y: 580, w: 320, flip: false },
  { id: 'chest', x: 1981, y: 702, w: 185, flip: false },
  { id: 'weapons', x: 2367, y: 1145, w: 560, flip: false },
  { id: 'campfire', x: 1321, y: 1135, w: 420, flip: false },
  { id: 'fence', x: 950, y: 1380, w: 660, flip: false },
  { id: 'fence', x: 1706, y: 1380, w: 660, flip: false },
];

// ---- 生图 prompt 模板（源自 scene-asset-pipeline pipeline.example.json，workflow 化）----

export const PROMPTS = {
  scene:
    'Hand-painted 2D game art, isometric top-down 3/4 view of a cozy forest camp clearing, soft warm sunlight with gentle shadows, painterly storybook style matching the reference image. A large open dirt clearing in the center surrounded by dense lush green trees, mossy boulders, small white and yellow flowers. Separate well-spaced structures around the clearing: a canvas tent with lantern on the left, a wooden merchant shop stall with awning in the top middle, a pet care hut with straw baskets top-left, a weapon workbench stall under a cloth awning on the right, a stone campfire with cooking pot and log bench in the center, a wooden treasure chest, a wooden map notice board, short rope-and-post wooden fences at the bottom. Clean readable game map, no characters, no text, no UI.',
  /**
   * 差异拆分（固定提示词，无变量）：场景图(#1) + 空地图(#2) 双参考，
   * 只输出两图有差异的物体，排成网格 sheet（应用端连通分量切片入库）。
   */
  diffSplit:
    'Difference extraction. Reference image #1 is the complete scene; image #2 is the SAME scene with some objects removed. Compare the two images and output ONLY the parts where they differ: every object that is present in image #1 but missing or different in image #2. Arrange those objects in order as a game sprite sheet on a transparent background. Each object sits in its own grid cell, complete and not cropped, evenly spaced in a neat grid layout with generous empty gaps between cells — objects must NOT touch each other or share cells. Keep the exact same art style, colors, and viewing angle as in image #1. Anything identical in both images (background, terrain, scenery) must NOT appear. One object per cell, no ground, no shadows, no scenery background, no text.',
  /** 单体抠取（备用：表单 prompt 可手改成这种写法只抠一个物体；同样不绑定画风与视角） */
  extractTemplate: (desc) =>
    `Extract only ${desc} from the scene as a single isolated game sprite. Transparent background, keep the exact same art style, colors, viewing angle (same camera angle as the scene), lighting and soft contact shadow. Complete object, not cropped, centered, no ground, no grass patch, no other objects, no text.`,
  /**
   * 整件拆分（固定提示词，无变量）：场景图(#1) + 空地图(#2) 双参考，
   * 只保留两图有差异的物体，整件留在原位、其余全透明（应用端连通分量切片后原位摆放）。
   * 由两图差异决定保留什么，不写物体类型——避免模型按类型字面自行扩大/缩小范围。
   */
  wholeSplit:
    'Reference image #1 is the complete scene; image #2 is the SAME scene with some objects removed. Compare the two images and output a version of image #1 that keeps ONLY the parts where the two images differ: every object that is present in image #1 but missing or different in image #2, kept whole and EXACTLY in its original position, size and alignment as in image #1. Everything that is identical in both images (background, scenery, sky, terrain, ground, walls, floor) must become fully transparent (alpha 0). Do not keep anything that is the same in both images, and do not keep anything just because it is near or behind the kept objects. Same image size, same viewing angle and same art style as image #1. Do not rearrange, rescale, crop or restyle the kept objects. Transparent background everywhere else, no added text.',
  /**
   * 剔除物体：只移除 {objects} 本身，按其正后方被遮挡的内容续接补全，其余像素保持不变。
   * 不指定 dirt/grass 等材质（剔建筑、拆 UI、去水印均适用）。
   * 「ONLY / invent nothing else / pixel-identical」三重约束：防止模型把「周围背景」理解成整图重绘
   * （实测仅写 "extending the surrounding background" 时，拆 UI 会连场景里的建筑一并抹掉）。
   */
  emptyMap:
    'Edit the scene: remove ALL {objects} — and ONLY the {objects} themselves, nothing that is merely near them, behind them, around them or looks similar to them. Fill the areas they occupied by continuing what is directly behind them: extend the edges, lines and textures that the {objects} cut off, blending with whatever is actually around them, and invent nothing else. Every other part of the picture must stay pixel-identical to the original image — same camera, composition, framing, colors, lighting, objects, details and art style; do not redraw, restyle, reinterpret or regenerate the scene. No {objects} left, no new objects added.',
};

// ---- 工作区（多场景工程）----

let wsSeq = 0;
export function wsId() {
  return `ws-${Date.now().toString(36)}-${++wsSeq}`;
}

/** 空白工作区：无地图/素材，引导「生成场景 → 抠素材 → 摆放」或上传图片 */
export function makeBlankWorkspace(name = '新工作区') {
  return {
    id: wsId(),
    name,
    sceneImage: null,
    map: { src: null, width: 2752, height: 1536 },
    assets: [],
    objects: [],
    regions: [],
  };
}

/** 示例工作区（原营地 demo）：内置地图 / 8 个素材 / 默认摆放 */
export function makeDemoWorkspace() {
  return {
    id: wsId(),
    name: '示例 · 森林营地',
    sceneImage: SCENE_FULL,
    map: { ...DEFAULT_MAP },
    assets: ASSETS.map((a) => ({ ...a })),
    objects: DEFAULT_LAYOUT.map((o) => ({ ...o, level: 1, fx: {} })),
    regions: [],
  };
}

/** 把任意旧版 layout（{map,objects,regions} 或数组）打包为工作区 */
export function layoutToWorkspace(layout, name = '导入的布局') {
  const l = Array.isArray(layout) ? { objects: layout } : layout || {};
  return {
    id: wsId(),
    name,
    sceneImage: null,
    map: l.map?.src ? { src: l.map.src, width: l.map.width, height: l.map.height } : { src: null, width: 2752, height: 1536 },
    assets: ASSETS.map((a) => ({ ...a })),
    objects: (l.objects || []).map((o) => ({ ...o, level: o.level ?? 1, fx: o.fx || {} })),
    regions: (l.regions || []).map((r) => ({ ...r })),
  };
}

/**
 * 存档归一化：接受 v2 工作区文档 / 旧版 layout / 空。
 * 返回 { version:2, activeId, workspaces }；旧格式包成「导入的布局」，空则给示例工作区。
 * 所有工作区的 objects/regions 加载即分配 uid（存档不持久化 uid，跨工作区统一自增），
 * 避免元素无 uid 导致 key/选择失效，或与新元素撞号。
 */
export function normalizeDoc(raw) {
  let seq = 0;
  const hydrate = (w) => ({
    ...w,
    objects: (w.objects || []).map((o) => (o.uid == null ? { ...o, uid: ++seq } : o)),
    regions: (w.regions || []).map((r) => (r.uid == null ? { ...r, uid: ++seq } : r)),
  });
  if (raw && raw.version === 2 && Array.isArray(raw.workspaces) && raw.workspaces.length) {
    const doc = { ...raw, workspaces: raw.workspaces.map((w) => hydrate({ ...makeBlankWorkspace(w.name), ...w })) };
    if (!doc.workspaces.find((w) => w.id === doc.activeId)) doc.activeId = doc.workspaces[0].id;
    return doc;
  }
  if (raw && (Array.isArray(raw) ? raw.length : raw.objects?.length || raw.regions?.length || raw.map?.src)) {
    const ws = hydrate(layoutToWorkspace(raw));
    return { version: 2, activeId: ws.id, workspaces: [ws] };
  }
  const ws = hydrate(makeDemoWorkspace());
  return { version: 2, activeId: ws.id, workspaces: [ws] };
}
