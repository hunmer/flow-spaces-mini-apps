import { composeBoard, png } from './shotBoard.js';
import { distinct, layoutFor, storyText } from './story.js';
import { shotObjects } from './shotObjects.js';
import { markFirstMentions } from './model.js';
import { resolveImageMentions } from './mentions.js';
import { imageRatios } from './images.js';
import { openMedia, prepareImage, upload } from './media.js';

// 只在提交时合并附图，原始素材 ID 和编辑器中的引用保持不变。
export async function prepareBoardImage(form, base, assets) {
  const ids = distinct(form.assetIds.filter(id => id !== base.id));
  if (ids.length <= 3) return prepareImage(form, [base, ...assets]);
  const columns = Math.ceil(Math.sqrt(ids.length));
  const positions = new Map();
  const cells = ids.map((id, i) => {
    const asset = assets.find(a => a.id === id && a.type === 'image');
    if (!asset) throw Error('参考图片已失效，请重新选择：' + id);
    positions.set(id, '第' + (Math.floor(i / columns) + 1) + '行第' + (i % columns + 1) + '列');
    return { asset };
  });
  const file = await composeBoard(cells, columns, 1, '参考图拼图', openMedia);
  const sheet = await upload(file);
  const legend = cells.map(({ asset }) => positions.get(asset.id) + '：' + asset.name).join('，');
  const prompt = form.prompt.replace(/@\[([^\]]+)\]/g, (tag, id) =>
    positions.has(id) ? '（参考图2的' + positions.get(id) + '）' : tag);
  const guide = '参考图1为底图。参考图2仅为外观参考拼图，按从上到下、从左到右定位，不复制其排版或留白。' + legend + '。';
  return prepareImage({ ...form, assetIds: [base.id, sheet.id], prompt: prompt + '\n' + guide }, [base, sheet, ...assets]);
}

export async function storyFile(story, assets, targets = []) {
  const layout = layoutFor(story.cells, story.ratio);
  const imageRects = [];
  const cells = story.cells.map((cell, i) => {
    const protectedCell = !targets.includes(cell.id);
    const declined = !cell.selected && cell.review === '' && cell.candidates.length > 0;
    const id = cell.selected || (protectedCell && (cell.review ?? cell.candidates[0]));
    const asset = assets.find((a) => a.type === 'image' && a.id === id);
    if (!asset && protectedCell && !declined) throw Error('第 ' + (i + 1) + ' 格请先采用有效图片');
    // 记录等比缩放后的实际绘制范围。局部返修的归一化坐标不含格内留白。
    return { asset, label: String(i + 1), onDraw: (rect) => (imageRects[i] = rect) };
  });
  const file = await composeBoard(cells, Math.max(...layout.rows), 1, '故事板-v' + story.revision, openMedia, layout);
  return { file, layout, imageRects };
}

export function pointInImage(x, y, bounds) {
  const u = (x - bounds.left) / bounds.width,
    v = (y - bounds.top) / bounds.height;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? [u, v] : null;
}

export function validRegion({ points, instruction }) {
  if (!instruction?.trim() || points.length < 3) return false;
  let area = 0;
  for (const [i, [x, y]] of points.entries()) {
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return false;
    const [a, b] = points[(i + 1) % points.length];
    area += x * b - y * a;
  }
  return Math.abs(area) > 1e-7;
}

function regionPrompt(regions, w, h, x, y, width, height) {
  return regions
    .map(({ points, instruction }, i) => {
      const range = (axis, dim, offset, size) => {
        const values = points.map((p) => Math.round(((p[axis] * dim - offset) * 100) / size));
        return Math.min(...values) + '%–' + Math.max(...values) + '%';
      };
      return '区域 ' + (i + 1) + '（左起 ' + range(0, w, x, width) + '，上起 ' + range(1, h, y, height) + '）' + instruction;
    })
    .join('\n');
}

// 网格位置取自实际绘图矩形。工作流没有精确画幅时，仍按相同百分比切分。
function boardConstraints({ width, height, rows, rects }) {
  const distance = (ratio) => {
    const [a, b] = ratio.split(':').map(Number);
    return Math.abs(Math.log((a * height) / (b * width)));
  };
  const ratio = imageRatios('image_to_image').sort((a, b) => distance(a) - distance(b))[0];
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const unit = gcd(width, height);
  const percent = (value, size) => +((100 * value) / size).toFixed(2) + '%';
  let index = 0;
  const grid = rows.map((count, row) => {
    const [, top, , h] = rects[index].rect;
    const columns = rects
      .slice(index, index + count)
      .map(({ rect: [x, , w] }, i) => '第 ' + (index + i + 1) + ' 格 ' + percent(x, width) + '–' + percent(x + w, width));
    index += count;
    const range = percent(top, height) + '–' + percent(top + h, height);
    const [x, , w] = rects[index - 1].rect;
    const unused = x + w < width ? `右侧 ${percent(x + w, width)}–100% 保持原底色，不生成画面。` : '';
    return `第 ${row + 1} 行（从上 ${range}），从左依次为${columns.join('、')}。${unused}`;
  });
  const aspect = `${width / unit}:${height / unit}`;
  const constraints = [
    `第一张参考图是唯一布局模板，原图 ${width}×${height}（${aspect}）。输出画幅 ${ratio}，严格遵循以下相对边界。`,
    `固定 ${rows.length} 行，共 ${rects.length} 格，从上到下每行格数为 ${rows.join('、')}。`,
    ...grid,
    '禁止增删、合并、拆分或重排格子，禁止移动分界、跨格拼接或添加边框、间隙和留白。其余参考图仅用于保持人物、道具和场景一致。',
  ].join('\n');
  return { ratio, constraints };
}

export function fillBoardInput(board, cells, targets) {
  const { ratio, constraints } = boardConstraints(board.layout);
  const missing = [];
  const keep = [];
  const descriptions = [];
  cells.forEach((cell, i) => {
    if (targets.includes(cell.id)) {
      missing.push(i + 1);
      descriptions.push('第 ' + (i + 1) + ' 格 · ' + cell.description);
    } else keep.push(i + 1);
  });
  const prompt = [
    '只填充第 ' + missing.join('、') + ' 格的灰色编号占位区域。',
    keep.length && '第 ' + keep.join('、') + ' 格为已有画面，原样保留，禁止重绘、裁剪、调色或更换人物。',
    constraints,
    '每格独立呈现一个完整镜头。移除占位数字，不添加文字或水印。',
    ...descriptions,
  ]
    .filter(Boolean)
    .join('\n');
  return { ...board, ratio, prompt };
}

function namedObjects(text, script, objects, pictures, note, objectPromptIds = []) {
  const linked = new Set(script.videoPrompt.assetIds);
  const named = new Map();
  for (const p of objects.values()) {
    if (!text.includes(p.name) || objectPromptIds.includes(p.id)) continue;
    const options = [...pictures.values()].filter(a => a.promptId === p.id);
    const image = options.find(a => linked.has(a.id)) || options.find(a => a.currentVersion) || options[0];
    if (image || note) named.set(p.name, { image, id: p.id });
  }
  // 同名片段只匹配最长的设定名称，跳过台词和已有引用。
  const { missing } = markFirstMentions(text, new Map([...named.keys()].map(name => [name, ''])));
  for (const name of missing) named.delete(name);
  return named;
}

// 每个镜头、每条修改意见独立匹配，合并成同一张图时共享附件和待生成编号。
export function storyImageReferences(parts, assets, presets = [], limit = 3) {
  const pictures = new Map(assets.filter(a => a.type === 'image').map(a => [a.id, a]));
  const objects = new Map(presets.filter(p => p.type !== 'voice' && p.name).map(p => [p.id, p]));
  const groups = parts.map(({ text, script, note, descriptionPromptIds }) => {
    if (!text.trim()) return { text, ids: [], pending: [] };
    // 编辑过的静帧保留手选版本和删除操作，每格有独立的待生成编号。
    if (descriptionPromptIds) {
      const saved = noteReferences([{ instruction: text, promptIds: descriptionPromptIds }], assets);
      return { text: saved.prompts[0], ids: saved.objectImageIds.filter(id => pictures.has(id)), pending: saved.promptIds, saved: true };
    }
    const { objectImageIds: ids, objectPromptIds } = note ? { objectImageIds: [], objectPromptIds: [] }
      : shotObjects(script, script.videoPrompt.prompt, assets, true);
    const named = namedObjects(text, script, objects, pictures, note, objectPromptIds);
    for (const { image, id } of named.values()) {
      if (image) ids.push(image.id);
      else objectPromptIds.push(id);
    }
    const pending = objectPromptIds.filter(id => objects.has(id) && !ids.some(key => pictures.get(key)?.promptId === id));
    return { text, ids, pending };
  });
  const objectImageIds = distinct([...groups.map(g => g.ids[0]), ...groups.flatMap(g => g.ids)]);
  const refs = objectImageIds.slice(0, limit);
  const promptIds = distinct(groups.flatMap(g => g.pending)).slice(0, limit - refs.length);
  const prompts = groups.map(({ text, ids, pending, saved }) => {
    if (saved) return text.replace(/@\[([^\]]+)\]|\{\{ Mixed(\d+) \}\}/g, (tag, id, n) => {
      if (id) return refs.includes(id) ? tag : '';
      const index = promptIds.indexOf(pending[n - 1]);
      return index < 0 ? '' : '{{ Mixed' + (index + 1) + ' }}';
    }).replace(/^对象[：:] *\n/m, '');
    const tags = new Map();
    for (const id of ids) {
      if (!refs.includes(id) || text.includes('@[' + id + ']')) continue;
      const image = pictures.get(id);
      const name = objects.get(image.promptId)?.name || image.name;
      tags.set(name, (tags.get(name) || '') + '@[' + id + ']');
    }
    for (const id of pending) {
      const index = promptIds.indexOf(id);
      if (index < 0) continue;
      const name = objects.get(id).name;
      tags.set(name, (tags.get(name) || '') + '{{ Mixed' + (index + 1) + ' }}');
    }
    const { prompt, missing } = markFirstMentions(text, tags);
    const extra = [...missing].map(name => tags.get(name)).join(' ');
    return (extra ? '对象：' + extra + '\n' : '') + prompt;
  });
  return { prompts, objectImageIds, promptIds };
}

// 每个区域独立编辑，提交时再按整板的引用顺序合并编号。
export function noteReferences(marks, assets) {
  const promptIds = [], pictures = new Set();
  const prompts = marks.map(({ instruction, promptIds: local = [] }) => {
    const form = resolveImageMentions({ prompt: instruction, promptIds: local, assetIds: [] }, assets);
    return form.prompt.replace(/@\[([^\]]+)\]|\{\{ Mixed(\d+) \}\}/g, (tag, id, n) => {
      if (id) {
        pictures.add(id);
        return tag;
      }
      const key = form.promptIds[n - 1];
      if (!key) return tag;
      if (!promptIds.includes(key)) promptIds.push(key);
      return '{{ Mixed' + (promptIds.indexOf(key) + 1) + ' }}';
    });
  });
  return { prompts, promptIds, objectImageIds: [...pictures] };
}

export function editNote(marks, index, patch, script, assets, presets = [], limit = Infinity) {
  const { videoPrompt: { prompt }, promptIds } = patch;
  const next = marks.slice();
  const before = marks[index].instruction;
  const plain = text => text.replace(/@\[[^\]]+\]|\{\{ Mixed\d+ \}\}/g, '');
  // 整段粘贴新文案时重新识别同名对象，单独删除标签时尊重删除。
  const previous = limit === 4 && /@\[|\{\{ Mixed/.test(before) && plain(before) !== plain(prompt)
    && !/@\[|\{\{ Mixed/.test(prompt) ? '' : before;
  next[index] = { ...marks[index], instruction: prompt, promptIds };
  const refs = noteReferences(next, assets);
  const available = limit - refs.promptIds.length - refs.objectImageIds.length;
  if (available < 0) throw Error('最多引用 ' + limit + ' 张参考图');
  // 只标注新输入的名称，已删除的标签和正在搜索的 @ 关键词保持原样。
  const query = prompt.match(/@([^@\s\[]*)$/)?.[1];
  const pictures = new Map(assets.filter(a => a.type === 'image').map(a => [a.id, a]));
  const objects = presets.filter(p => p.type !== 'voice' && p.name);
  const named = namedObjects(prompt, script, objects, pictures, true);
  const tags = new Map();
  const ids = [...promptIds];
  let remaining = available;
  for (const [name, { image, id }] of named) {
    if (previous.includes(name) || query?.includes(name) || promptIds.includes(id)) continue;
    if (assets.some(a => a.promptId === id && prompt.includes('@[' + a.id + ']'))) continue;
    const shared = image ? refs.objectImageIds.includes(image.id) : refs.promptIds.includes(id);
    if (!shared && !remaining) continue;
    if (!shared) remaining--;
    if (!image) ids.push(id);
    tags.set(name, image ? '@[' + image.id + ']' : '{{ Mixed' + ids.length + ' }}');
  }
  next[index].instruction = markFirstMentions(prompt, tags).prompt;
  next[index].promptIds = ids;
  return next;
}

export function boardImageReferences(cells, targets, clip, slots, assets, presets) {
  const parts = cells.flatMap((cell, i) => targets.includes(cell.id)
    ? [{ text: cell.description, descriptionPromptIds: cell.descriptionPromptIds, script: storyText(clip, slots[i], cell) }] : []);
  const { prompts, ...refs } = storyImageReferences(parts, assets, presets, Infinity);
  let n = 0;
  return { ...refs, cells: cells.map(c => targets.includes(c.id) ? { ...c, description: prompts[n++] } : c) };
}

export function regenerateBoardInput(board, cells, targets, clip, slots, assets, presets) {
  const refs = boardImageReferences(cells, targets, clip, slots, assets, presets);
  const descriptions = refs.cells.flatMap((cell, i) => targets.includes(cell.id) ? ['第 ' + (i + 1) + ' 格 · ' + cell.description] : []);
  const { ratio, constraints } = boardConstraints(board.layout);
  const prompt = [
    '按第一张参考图重新生成完整故事板，保持人物、场景、镜头顺序和整体风格一致。仅重绘下列格子，其他格子原样保留。',
    constraints,
    ...descriptions,
    '每格独立呈现一个完整镜头，不添加编号、文字或水印。',
  ].join('\n');
  return { ...board, ratio, prompt, objectImageIds: refs.objectImageIds, promptIds: refs.promptIds };
}

export function markedBoardInput(file, layout, marks) {
  const { width, height } = layout;
  const regions = marks.map(({ instruction, points }) => ({
    instruction: instruction.trim(),
    points: points.map(([x, y]) => [x / width, y / height]),
  }));
  if (!regions.length || !regions.every(validRegion)) throw Error('请在整板内圈选并为每个区域填写修改意见');
  const { ratio, constraints } = boardConstraints(layout);
  const prompt = [
    '按第一张参考图重新生成完整故事板，保留每格原有构图和镜头顺序。',
    constraints,
    '仅按以下意见修改红色标注区域，保持其他画面不变。输出时去除所有红框、圈选线、标注底色和编号，不添加文字或水印。',
    regionPrompt(regions, width, height, 0, 0, width, height),
  ].join('\n');
  return { file, layout, prompt, ratio };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// 按模型画幅截取带上下文的区域，越界用留白补齐。回贴时沿用同一仿射变换。
export async function repairInput(asset, regions, ratio) {
  if (!regions.length || !regions.every(validRegion)) throw Error('请在原图内圈选并逐区填写意见');
  const image = await openMedia(asset);
  const { naturalWidth: w, naturalHeight: h } = image;
  const points = regions.flatMap((r) => r.points);
  const xs = points.map((p) => p[0] * w),
    ys = points.map((p) => p[1] * h);
  const left = Math.min(...xs),
    top = Math.min(...ys),
    right = Math.max(...xs),
    bottom = Math.max(...ys);
  const [a, b] = ratio.split(':').map(Number);
  const unit = Math.ceil(Math.max((right - left + w * 0.18) / a, (bottom - top + h * 0.18) / b));
  const width = unit * a,
    height = unit * b;
  const x = Math.round((left + right - width) / 2),
    y = Math.round((top + bottom - height) / 2);
  const crop = canvas(width, height);
  crop.getContext('2d').drawImage(image, -x, -y);
  const prompt = regionPrompt(regions, w, h, x, y, width, height);
  return {
    file: await png(crop, '局部底图'),
    crop: [x, y, width, height],
    originalSize: [w, h],
    prompt: '仅编辑第一张局部底图所指区域。保持构图、比例、位置及光照，不绘制标记、数字和文字。\n' + prompt,
  };
}

export async function compositeRepair(base, patch, story) {
  const [w, h] = story.originalSize;
  if (base.naturalWidth !== w || base.naturalHeight !== h) throw Error('底图尺寸已变化');
  const result = canvas(w, h),
    ctx = result.getContext('2d');
  ctx.drawImage(base, 0, 0);
  // 每个区域单独裁剪，避免不同方向的重叠圈选相互抵消。选区外不绘制。
  for (const region of story.regions) {
    if (!validRegion(region)) throw Error('选区数据失效');
    ctx.save();
    ctx.beginPath();
    for (const [x, y] of region.points) ctx.lineTo(x * w, y * h);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(patch, ...story.crop);
    ctx.restore();
  }
  return png(result, '局部修改');
}

export async function finishRepair(job, assets) {
  const s = job.story;
  const base = assets.find((a) => a.id === s.base && a.imageVersion === s.imageVersion);
  if (!base) throw Error('底图版本已变化，仅保留任务记录');
  const original = await openMedia(base);
  const images = await Promise.all(
    job.images.map(async (a) => {
      const file = await compositeRepair(original, await openMedia(a), s);
      const result = await upload(file);
      return { ...a, ...result, id: 'repair-' + a.id, resolution: s.originalSize.join('x') };
    })
  );
  return { ...job, images, composited: true };
}

// 只作风险提示，模型可能把数字嵌进复杂纹理。所有切片都必须经人工逐格确认。
export function inspectTile(image, [x, y, w, h]) {
  const c = canvas(100, 100),
    ctx = c.getContext('2d');
  ctx.drawImage(image, x, y, w, h, 0, 0, 100, 100);
  const { data } = ctx.getImageData(0, 0, 100, 100);
  const bright = (i, j) => data[4 * (100 * j + i)];
  let center = 0,
    variation = 0;
  for (let i = 0; i < 100; i++) {
    let darkRow = 0,
      darkCol = 0;
    for (let j = 0; j < 100; j++) {
      if (i > 25 && i < 75 && j > 25 && j < 75 && bright(i, j) > 245) center++;
      if (bright(i, j) < 18) darkRow++;
      if (bright(j, i) < 18) darkCol++;
      if (j) variation += Math.abs(bright(i, j) - bright(i, j - 1));
    }
    if (i > 1 && i < 98 && Math.max(darkRow, darkCol) > 95) return '疑似混格或错线';
  }
  return variation < 4000 ? '疑似漏格' : center > 40 ? '检查残留编号' : '核对格线、编号和内容';
}
