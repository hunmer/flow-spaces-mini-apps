/**
 * 舞台合成导出：按地图原尺寸把 背景 + 遮挡区域 + 精灵（投影/接地阴影近似）画进一张 canvas。
 * 坐标语义与原版一致：obj.x/y = 精灵底部中心锚点；h = w / asset.ratio。
 * 边缘虚化（feather）在导出中省略（视觉差异微小）。
 */
import { loadImage } from './spritePost.js';

function spriteRect(obj, img, ratio) {
  const w = obj.w;
  const h = w / ratio;
  return { dx: obj.x - w / 2, dy: obj.y - h, w, h };
}

function drawContactShadow(ctx, rect, f) {
  const cw = rect.w * (f.ctSize ?? 0.75);
  const ch = cw * 0.28;
  const cx = rect.dx + rect.w / 2;
  const cy = rect.dy + rect.h + (f.ctY ?? 0);
  const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, cw / 2);
  grad.addColorStop(0, 'rgba(20,14,6,1)');
  grad.addColorStop(0.4, 'rgba(20,14,6,.6)');
  grad.addColorStop(0.72, 'rgba(20,14,6,0)');
  ctx.save();
  ctx.globalAlpha = f.ctOp ?? 0.45;
  ctx.translate(cx, cy);
  ctx.scale(1, ch / cw);
  ctx.beginPath();
  ctx.arc(0, 0, cw / 2, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
}

function drawDropShadow(ctx, img, rect, f, flip) {
  ctx.save();
  ctx.globalAlpha = f.shOp ?? 0.35;
  ctx.filter = `brightness(0) blur(${Math.max(1, f.shBlur ?? 10)}px)`;
  const cx = rect.dx + rect.w / 2 + (f.shX ?? 0);
  const cy = rect.dy + rect.h + (f.shY ?? 0); // 底边中点为变换原点
  ctx.translate(cx, cy);
  // 投影镜像 = 精灵翻转 XOR 投影翻转（fx.shFlip）：镜像时倾斜方向同步取反（与 SpriteItem 一致）
  const mirror = (flip ? 1 : 0) ^ (f.shFlip ? 1 : 0);
  const skewTan = Math.tan(((mirror ? 1 : -1) * (f.shSkew ?? 40) * Math.PI) / 180);
  ctx.transform(1, 0, skewTan, f.shScale ?? 0.4, 0, 0);
  if (mirror) ctx.scale(-1, 1);
  ctx.drawImage(img, -rect.w / 2, -rect.h, rect.w, rect.h);
  ctx.restore();
}

export async function composeScene({ map, objects, assets, regions, zOf }) {
  const canvas = document.createElement('canvas');
  canvas.width = map.width;
  canvas.height = map.height;
  const ctx = canvas.getContext('2d');

  const mapImg = await loadImage(map.src);

  // 1. 背景（空地图）
  ctx.drawImage(mapImg, 0, 0, map.width, map.height);

  // 2. 参与排序的元素
  const items = [];

  for (const obj of objects) {
    const asset = assets.find((a) => a.id === obj.id);
    if (!asset) continue;
    const img = await loadImage(asset.src);
    const rect = spriteRect(obj, img, asset.ratio);
    items.push({
      z: zOf(obj),
      draw: () => {
        if (obj.fx?.ct) drawContactShadow(ctx, rect, obj.fx);
        if (obj.fx?.sh) drawDropShadow(ctx, img, rect, obj.fx, obj.flip);
        ctx.save();
        ctx.translate(obj.x, obj.y);
        if (obj.flip) ctx.scale(-1, 1);
        ctx.drawImage(img, -rect.w / 2, -rect.h, rect.w, rect.h);
        ctx.restore();
      },
    });
  }

  for (const region of regions) {
    if (!region.points?.length) continue;
    items.push({
      z: zOf(region),
      draw: () => {
        ctx.save();
        ctx.beginPath();
        region.points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(mapImg, 0, 0, map.width, map.height);
        ctx.restore();
      },
    });
  }

  items.sort((a, b) => a.z - b.z);
  for (const it of items) it.draw();

  return canvas;
}

export function canvasToDataUrl(canvas) {
  return canvas.toDataURL('image/png');
}
