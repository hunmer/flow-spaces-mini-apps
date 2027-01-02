import { composeBoard, png } from './shotBoard.js';
import { layoutFor } from './story.js';
import { imageRatios } from './images.js';
import { openMedia, upload } from './media.js';

export async function storyFile(story, assets, targets = []) {
  const layout = layoutFor(story.cells, story.ratio);
  const imageRects = [];
  const cells = story.cells.map((cell, i) => {
    const asset = assets.find((a) => a.type === 'image' && a.id === cell.selected);
    if (!asset && !targets.includes(cell.id)) throw Error('第 ' + (i + 1) + ' 格请先采用有效图片');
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

export function markedBoardInput(file, layout, marks) {
  const { width, height, rows } = layout;
  const regions = marks.map(({ instruction, points }) => ({
    instruction: instruction.trim(),
    points: points.map(([x, y]) => [x / width, y / height]),
  }));
  if (!regions.length || !regions.every(validRegion)) throw Error('请在整板内圈选并为每个区域填写修改意见');
  const distance = (ratio) => {
    const [a, b] = ratio.split(':').map(Number);
    return Math.abs(Math.log((a * height) / (b * width)));
  };
  const ratio = imageRatios('image_to_image').sort((a, b) => distance(a) - distance(b))[0];
  const prompt = [
    '按第一张参考图重新生成完整故事板。保持原有网格、构图和镜头顺序，从上到下每行格数为 ' + rows.join('、') + '。',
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
