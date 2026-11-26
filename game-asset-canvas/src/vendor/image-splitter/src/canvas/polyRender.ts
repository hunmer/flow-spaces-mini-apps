import type { PenDraftState, PolyPoint, Rect, Slice, ViewportState } from '../types/editor';
import { getHandlePositions, imageToScreen } from './coordUtils';
import { isRectQuad } from './polyGeometry';

/**
 * 由图像坐标顶点构建屏幕坐标的多边形 Path2D（闭合）。
 * 供切片填充/描边与草稿渲染共用。
 */
export function buildSlicePath(
  points: PolyPoint[],
  imgScreen: Rect,
  viewport: ViewportState
): Path2D {
  const path = new Path2D();
  points.forEach((p, i) => {
    const px = imgScreen.x + p.x * viewport.scale;
    const py = imgScreen.y + p.y * viewport.scale;
    if (i === 0) {
      path.moveTo(px, py);
    } else {
      path.lineTo(px, py);
    }
  });
  path.closePath();
  return path;
}

/**
 * 顶点/手柄统一绘制：8x8 白底描边方块（矩形 resize 手柄与多边形顶点手柄共用视觉语言）。
 */
export function drawVertexHandles(
  ctx: CanvasRenderingContext2D,
  screenPts: Array<{ x: number; y: number }>,
  primaryColor: string
): void {
  for (const sp of screenPts) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 1.5;
    ctx.fillRect(sp.x - 4, sp.y - 4, 8, 8);
    ctx.strokeRect(sp.x - 4, sp.y - 4, 8, 8);
  }
}

/** 整体缩放手柄：4.5px 白底空心圆点，与 8x8 顶点方块形成视觉区分。 */
export function drawResizeDots(
  ctx: CanvasRenderingContext2D,
  screenPts: Array<{ x: number; y: number }>,
  primaryColor: string
): void {
  for (const sp of screenPts) {
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

/**
 * 选中切片手柄统一绘制（先圆点后方块，重合处方块覆盖）：
 * 矩形：4 边中点圆点（单轴 resize）+ 4 角顶点方块（拖=经典角 resize，Ctrl=等比）。
 * 多边形：bbox 4 角圆点（整体 resize，Ctrl 等比）+ 全部顶点方块（拖=形状编辑）。
 */
export function drawSelectionHandles(
  ctx: CanvasRenderingContext2D,
  sel: Slice,
  viewport: ViewportState,
  primaryColor: string
): void {
  const points = sel.points ?? [];
  if (points.length < 3) {
    // 旧数据兜底：无顶点时退回经典 8 向手柄。
    const legacy = Object.values(getHandlePositions(sel)).map((p) => imageToScreen(p.x, p.y, viewport));
    drawVertexHandles(ctx, legacy, primaryColor);
    return;
  }
  // freeform：矩形转钢笔后画 bbox 4 角整体缩放圆点（多边形语义）。
  const isRect = isRectQuad(points) && !sel.freeform;
  const dots = isRect
    ? [
        { x: sel.x + sel.w / 2, y: sel.y },
        { x: sel.x + sel.w, y: sel.y + sel.h / 2 },
        { x: sel.x + sel.w / 2, y: sel.y + sel.h },
        { x: sel.x, y: sel.y + sel.h / 2 },
      ]
    : [
        { x: sel.x, y: sel.y },
        { x: sel.x + sel.w, y: sel.y },
        { x: sel.x + sel.w, y: sel.y + sel.h },
        { x: sel.x, y: sel.y + sel.h },
      ];
  const dotPts = dots.map((p) => imageToScreen(p.x, p.y, viewport));
  drawResizeDots(ctx, dotPts, primaryColor);
  const vertexPts = points.map((p) => imageToScreen(p.x, p.y, viewport));
  drawVertexHandles(ctx, vertexPts, primaryColor);
}

/**
 * 钢笔草稿渲染：已放顶点折线（虚线）→ 光标橡皮筋 → 顶点小方块 → 首点闭合高亮圈。
 * canClose 时首点圈加粗，提示点回首点即可闭合。
 */
export function drawPenDraft(
  ctx: CanvasRenderingContext2D,
  draft: PenDraftState,
  imgScreen: Rect,
  viewport: ViewportState,
  colors: { primary: string; muted: string }
): void {
  if (draft.points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = colors.primary;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  draft.points.forEach((p, i) => {
    const px = imgScreen.x + p.x * viewport.scale;
    const py = imgScreen.y + p.y * viewport.scale;
    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  });
  if (draft.cursor) {
    ctx.lineTo(
      imgScreen.x + draft.cursor.x * viewport.scale,
      imgScreen.y + draft.cursor.y * viewport.scale
    );
  }
  ctx.stroke();
  ctx.setLineDash([]);
  // 已放置顶点画小方块（与矩形 resize 手柄同视觉语言）。
  for (const p of draft.points) {
    const sp = imageToScreen(p.x, p.y, viewport);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = colors.primary;
    ctx.lineWidth = 1.5;
    ctx.fillRect(sp.x - 3, sp.y - 3, 6, 6);
    ctx.strokeRect(sp.x - 3, sp.y - 3, 6, 6);
  }
  // 首点画高亮圈提示可闭合：已够 3 点且光标进入闭合范围时加粗提示。
  if (draft.points.length >= 2) {
    const fp = imageToScreen(draft.points[0].x, draft.points[0].y, viewport);
    ctx.beginPath();
    ctx.arc(fp.x, fp.y, 9, 0, Math.PI * 2);
    ctx.strokeStyle = draft.canClose ? colors.primary : colors.muted;
    ctx.lineWidth = draft.canClose ? 2.5 : 1.5;
    ctx.stroke();
  }
  ctx.restore();
}
