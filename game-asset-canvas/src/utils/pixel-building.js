/**
 * 建筑素材生成：vendor parametric-topdown-pixel-architecture（下称 TB）的浏览器端封装。
 *
 * vendor 是零依赖纯前端库（js/ 目录 IIFE，挂 globalThis.TB）：
 * 参数化 3D 建筑几何（10 风格 × 46 类型）→ 正交/透视投影 → 像素化俯视 sprite。
 *
 * 加载方式与 cdn.js getFabric 相同：宿主 srcFileUrl 拿 http URL → fetch → (0,eval)
 * 全局求值（脚本声明 `var TB = globalThis.TB = ...`，间接 eval 后挂 window.TB）。
 * 按官网 index.html:507-516 的顺序加载 8 个文件（util → pngmeta → catalog → atlases
 * → materials → geometry → view → renderer；app.js/godot.js 不需要）。
 * atlases.js ~7.6MB（内嵌 10 风格图集 dataURL），首次加载较慢，Promise 缓存。
 *
 * 渲染调用链对齐 vendor js/app.js#renderScene / cli/lib/render.js：
 *   sources（图集 → 16 材质角色像素，缓存）→ tiles（buildTiles，缓存）
 *   → profile（Catalog.parameters 给默认参数）→ mesh（buildBuilding）
 *   → view（prepareView）→ frames（renderFrame × yaws）→ ImageData[]
 * 产出 ImageData 由 useNodeExecutions.handlePixelBuilding 经 imageDataToUrl 上传宿主。
 */

// vendor 根（相对 src/，与 cdn.js 的 VENDOR_BASE 拼接）
const VENDOR_DIR = 'vendor/parametric-topdown-pixel-architecture/js/';

// 加载顺序必须与 vendor index.html 一致（后者依赖前者的全局）
const TB_FILES = [
  'util.js', 'pngmeta.js', 'catalog.js', 'atlases.js',
  'materials.js', 'geometry.js', 'view.js', 'renderer.js',
];

// 输出尺寸选项（view.js TB.PIXEL_SIZES 索引 0..5；6=自适应按 pixelsPerMeter 计算）
export const SIZE_OPTIONS = [
  { value: '128', label: '128', index: 0 },
  { value: '256', label: '256', index: 1 },
  { value: '384', label: '384', index: 2 },
  { value: '512', label: '512', index: 3 },
  { value: '768', label: '768', index: 4 },
  { value: 'auto', label: '自适应', index: 6 },
];

// 方向数（view.js TB.DIRECTION_COUNTS = [1,2,4,8]）
export const DIRECTION_OPTIONS = [1, 2, 4, 8];

let tbPromise = null;

/** 加载 TB 全局库（幂等，Promise 缓存）。 */
export function loadTB() {
  if (tbPromise) return tbPromise;
  tbPromise = (async () => {
    const AS = window.AgentSpaces;
    if (!AS?.srcFileUrl) throw new Error('宿主未提供 srcFileUrl 能力（需更新 web 服务）');
    for (const file of TB_FILES) {
      const url = AS.srcFileUrl(VENDOR_DIR + file);
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`vendor 加载失败(${resp.status}): ${file}`);
      // 间接 eval：全局作用域执行，`var TB = globalThis.TB` 正常挂 window.TB
      (0, eval)(await resp.text());
    }
    const TB = window.TB;
    if (!TB?.renderFrame || !TB?.buildBuilding || !TB?.BUILTIN_ASSETS) {
      throw new Error('TB 引擎加载不完整（缺 renderFrame/buildBuilding/BUILTIN_ASSETS）');
    }
    console.log('[pixel-building] TB loaded, styles:', TB.BUILTIN_ASSETS.atlases.length);
    return TB;
  })();
  tbPromise.catch(() => { tbPromise = null; }); // 失败允许重试
  return tbPromise;
}

/** dataURL → {width,height,data(RGBA)}（app.js imageToRGBA 同款）。 */
async function imageToRGBA(dataURL) {
  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('风格图集图片加载失败'));
    image.src = dataURL;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, img.naturalHeight);
}

/**
 * UI 选项（风格 / 类别 / 类型）。首次调用会触发 TB 加载（含 7.6MB atlases）。
 * @returns {Promise<{styles:{value,label}[], categories:{value,label,types:{value,label}[]}[]}>}
 */
export async function getPixelBuildingOptions() {
  const TB = await loadTB();
  const styles = TB.BUILTIN_ASSETS.atlases.map((a) => ({ value: a.id, label: a.name }));
  // 类型名用 names.jiangnan 通名（多数类型三风格同名，沙漠风名会回退）
  const categories = TB.CATALOG.categories.map((c) => ({
    value: c.id,
    label: c.zh,
    types: TB.Catalog.types(c.id).map((t) => ({
      value: t.id,
      label: t.names?.jiangnan?.zh || t.names?.[Object.keys(t.names || {})[0]]?.zh || t.id,
    })),
  }));
  return { styles, categories };
}

// —— 渲染资源缓存（对齐 app.js state.sourcesCache/tilesCache 的容量策略）——
const sourcesCache = new Map(); // styleId -> sources
const tilesCache = new Map();   // styleId:look:appearanceSeed:glazing -> tiles

/** 风格内建资产 → style 对象（palette 按几何风格回退 jiangnan）。 */
function buildStyle(TB, styleId) {
  const asset = TB.BUILTIN_ASSETS.atlases.find((a) => a.id === styleId);
  if (!asset) throw new Error(`未知建筑风格: ${styleId}`);
  return {
    id: asset.id,
    name: asset.name,
    geometry: asset.geometry,
    palette: TB.derivePalette(TB.BUILTIN_ASSETS.palette[asset.geometry] || TB.BUILTIN_ASSETS.palette.jiangnan),
    atlas: { dataURL: asset.data, size: asset.size, cell: asset.cell },
    overrides: {},
  };
}

/** 图集 → 16 材质角色源像素（app.js resolveSources 简化版：只走内建图集）。 */
async function resolveSources(TB, style) {
  const cached = sourcesCache.get(style.id);
  if (cached) return cached;
  const image = await imageToRGBA(style.atlas.dataURL);
  if (image.width % 4 !== 0 || image.width !== image.height) throw new Error('风格图集必须是 4×4 正方形');
  const atlasCells = TB.atlasSources(TB.makeAtlas(new Uint8ClampedArray(image.data), image.width));
  const sources = {};
  TB.ROLES.forEach((role) => { sources[role] = atlasCells[role]; });
  sourcesCache.set(style.id, sources);
  if (sourcesCache.size > 16) {
    const firstKey = sourcesCache.keys().next().value;
    if (firstKey !== style.id) sourcesCache.delete(firstKey);
  }
  return sources;
}

/** sources + look/外观种子 → 瓦片（app.js resolveBaseTiles 同款，含温室玻璃）。 */
async function resolveBaseTiles(TB, style, look, appearanceSeed, glazing) {
  const key = [style.id, look, appearanceSeed, glazing ? 1 : 0].join(':');
  const cached = tilesCache.get(key);
  if (cached) return cached;
  let sources = await resolveSources(TB, style);
  if (glazing) {
    sources = { ...sources, glass: { data: TB.glazingCell(), size: 32 } };
  }
  const tiles = TB.buildTiles(sources, { look, appearanceSeed });
  if (tilesCache.size > 10) tilesCache.clear();
  tilesCache.set(key, tiles);
  return tiles;
}

function clampInt(v, min, max, fallback) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * 渲染像素建筑，返回各方向 ImageData[]。
 * @param {object} cfg
 * @param {string} cfg.styleId      风格 id（默认 jiangnan）
 * @param {string} cfg.typeId       建筑类型 id（默认 house）
 * @param {number} cfg.look         外观变体 0-3
 * @param {number} cfg.shapeSeed    体型种子 / cfg.detailSeed 细节种子 / cfg.appearanceSeed 外观种子
 * @param {object} cfg.params       建筑参数覆盖（floors/width/depth/roof…，默认取 Catalog.parameters）
 * @param {number} cfg.directionCount 方向数 1/2/4/8（默认 4）
 * @param {number} cfg.pitch        俯角 0-90（默认 45；90=纯顶视）
 * @param {string} cfg.size         SIZE_OPTIONS.value（默认 '512'）
 * @param {number} cfg.outline      轮廓描边像素宽 0-3（默认 0）
 * @param {boolean} cfg.transparent 透明背景（默认 true）
 * @param {{onProgress?:(done:number,total:number)=>void,signal?:AbortSignal}} opts
 */
export async function renderPixelBuilding(cfg = {}, opts = {}) {
  const TB = await loadTB();
  const styleId = cfg.styleId || 'jiangnan';
  const typeId = cfg.typeId || 'house';
  const entry = TB.Catalog.entry(typeId) || TB.Catalog.entry('house');
  const look = clampInt(cfg.look, 0, 3, 0);
  const shapeSeed = Number.isFinite(Number(cfg.shapeSeed)) ? Math.round(Number(cfg.shapeSeed)) : 60421;
  const detailSeed = Number.isFinite(Number(cfg.detailSeed)) ? Math.round(Number(cfg.detailSeed)) : 101;
  const appearanceSeed = Number.isFinite(Number(cfg.appearanceSeed)) ? Math.round(Number(cfg.appearanceSeed)) : 101;

  // 建筑参数：Catalog 默认 + 用户覆盖（只收有限数字/布尔，防脏数据进几何）
  const userParams = cfg.params || {};
  const params = { ...TB.Catalog.parameters(entry.id, styleId) };
  for (const [k, v] of Object.entries(userParams)) {
    if (v === undefined || v === null || v === '') continue;
    params[k] = typeof v === 'boolean' ? v : Number(v);
  }

  const profile = {
    style: styleId,
    typeId: entry.id,
    kind: entry.kind,
    categoryId: entry.category,
    shapeSeed,
    detailSeed,
    appearanceSeed,
    params,
  };
  const mesh = TB.buildBuilding(profile);
  if (!mesh?.bounds) throw new Error('建筑几何生成失败');

  const sizeOpt = SIZE_OPTIONS.find((s) => s.value === cfg.size) || SIZE_OPTIONS[3];
  const dirIndex = Math.max(0, DIRECTION_OPTIONS.indexOf(Number(cfg.directionCount) || 4));
  const viewCfg = {
    pitch: clampInt(cfg.pitch, 0, 90, 45),
    projection: 0,
    directions: dirIndex,
    baseYaw: 0,
    fov: 50,
    pixelSize: sizeOpt.index,
    scaleMode: 0,
    pixelsPerMeter: 48,
    padding: 8,
  };
  const view = TB.prepareView(mesh.bounds, viewCfg);
  if (!view) throw new Error('建筑包围盒为空，无法构图');

  const style = buildStyle(TB, styleId);
  const glazing = entry.id === 'greenhouse';
  const tiles = await resolveBaseTiles(TB, style, look, appearanceSeed, glazing);

  const options = {
    antialias: true,
    transparent: cfg.transparent !== false,
    backgroundColor: '#2a2e33',
    outlineInner: clampInt(cfg.outline, 0, 3, 0),
    outlineOuter: 0,
    outlineSilhouette: 0,
    outlineColor: '#140f0d',
    depthThreshold: 0.15,
    normalThreshold: 0.3,
  };

  const frames = [];
  for (let i = 0; i < view.yaws.length; i++) {
    if (opts.signal?.aborted) { const e = new Error('已取消'); e.name = 'AbortError'; throw e; }
    opts.onProgress?.(i + 1, view.yaws.length);
    const frame = TB.renderFrame(mesh, tiles, view, view.yaws[i], options);
    if (frame?.data?.length) {
      frames.push(new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height));
    }
    // renderFrame 是同步重活，方向间让出主线程避免大图连卡
    await new Promise((r) => setTimeout(r, 0));
  }
  if (!frames.length) throw new Error('渲染结果为空');
  return frames;
}
