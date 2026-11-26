import type {
  CanvasBgSettings,
  GridParams,
  PenDraftState,
  Rect,
  Slice,
  ToolMode,
  ViewportState,
} from '../types/editor';
import { imageToScreen } from './coordUtils';
import { buildSlicePath, drawPenDraft, drawSelectionHandles } from './polyRender';
import { computeOverlapInfo, hexWithAlpha } from '../slices/grouping';

export interface CanvasRenderParams {
  ctx: CanvasRenderingContext2D;
  stageW: number;
  stageH: number;
  dpr: number;
  img: HTMLImageElement;
  viewport: ViewportState;
  slices: Slice[];
  selectedIds: Set<string>;
  hoveredId: string | null;
  draftRect: Rect | null;
  marqueeRect: Rect | null;
  cropRect: Rect | null;
  penDraft: PenDraftState | null;
  uniformHint: boolean;
  tool: ToolMode;
  gridParams: GridParams;
  effectiveTheme: 'light' | 'dark';
  canvasBg: CanvasBgSettings;
}

const patternCache = new Map<string, CanvasPattern | null>();

function getCheckerPattern(ctx: CanvasRenderingContext2D, theme: 'light' | 'dark'): CanvasPattern | null {
  if (patternCache.has(theme)) return patternCache.get(theme) ?? null;
  const tile = document.createElement('canvas');
  tile.width = 16;
  tile.height = 16;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  const cA = theme === 'dark' ? '#1e293b' : '#ffffff';
  const cB = theme === 'dark' ? '#0f172a' : '#e2e8f0';
  tctx.fillStyle = cA;
  tctx.fillRect(0, 0, 16, 16);
  tctx.fillStyle = cB;
  tctx.fillRect(0, 0, 8, 8);
  tctx.fillRect(8, 8, 8, 8);
  const pat = ctx.createPattern(tile, 'repeat');
  patternCache.set(theme, pat);
  return pat;
}

function drawDimOutsideRect(
  ctx: CanvasRenderingContext2D,
  imgScreen: Rect,
  holeScreen: Rect,
  fillStyle: string
): void {
  ctx.fillStyle = fillStyle;
  const topH = Math.max(0, holeScreen.y - imgScreen.y);
  if (topH > 0) ctx.fillRect(imgScreen.x, imgScreen.y, imgScreen.w, topH);

  const holeBottom = holeScreen.y + holeScreen.h;
  const imgBottom = imgScreen.y + imgScreen.h;
  if (imgBottom > holeBottom) {
    ctx.fillRect(imgScreen.x, holeBottom, imgScreen.w, imgBottom - holeBottom);
  }

  const midY = Math.max(imgScreen.y, holeScreen.y);
  const midH = Math.max(0, Math.min(imgBottom, holeBottom) - midY);
  if (midH > 0) {
    const leftW = Math.max(0, holeScreen.x - imgScreen.x);
    if (leftW > 0) ctx.fillRect(imgScreen.x, midY, leftW, midH);
    const holeRight = holeScreen.x + holeScreen.w;
    const imgRight = imgScreen.x + imgScreen.w;
    if (imgRight > holeRight) ctx.fillRect(holeRight, midY, imgRight - holeRight, midH);
  }
}

export function renderEditorCanvas(params: CanvasRenderParams): void {
  const {
    ctx,
    stageW,
    stageH,
    dpr,
    img,
    viewport,
    slices,
    selectedIds,
    hoveredId,
    draftRect,
    marqueeRect,
    cropRect,
    penDraft,
    uniformHint,
    tool,
    gridParams,
    effectiveTheme,
    canvasBg,
  } = params;
  const overlapColors = slices.length > 1 ? computeOverlapInfo(slices).groupColorOf : undefined;

  ctx.save();
  ctx.scale(dpr, dpr);

  ctx.fillStyle = effectiveTheme === 'dark' ? '#090d16' : '#f1f5f9';
  ctx.fillRect(0, 0, stageW, stageH);

  const origin = imageToScreen(0, 0, viewport);
  const imgScreen: Rect = {
    x: origin.x,
    y: origin.y,
    w: img.naturalWidth * viewport.scale,
    h: img.naturalHeight * viewport.scale,
  };

  if (canvasBg.mode === 'solid') {
    ctx.fillStyle = canvasBg.color;
    ctx.fillRect(imgScreen.x, imgScreen.y, imgScreen.w, imgScreen.h);
  } else {
    const checker = getCheckerPattern(ctx, effectiveTheme);
    if (checker) {
      ctx.fillStyle = checker;
      ctx.fillRect(imgScreen.x, imgScreen.y, imgScreen.w, imgScreen.h);
    }
  }

  ctx.imageSmoothingEnabled = viewport.scale < 1.5;
  ctx.drawImage(img, imgScreen.x, imgScreen.y, imgScreen.w, imgScreen.h);

  ctx.strokeStyle = effectiveTheme === 'dark' ? '#334155' : '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.strokeRect(imgScreen.x - 0.5, imgScreen.y - 0.5, imgScreen.w + 1, imgScreen.h + 1);

  const hoveredSlice = hoveredId ? slices.find((s) => s.id === hoveredId) : null;
  if (hoveredSlice) {
    const hs: Rect = {
      x: imgScreen.x + hoveredSlice.x * viewport.scale,
      y: imgScreen.y + hoveredSlice.y * viewport.scale,
      w: hoveredSlice.w * viewport.scale,
      h: hoveredSlice.h * viewport.scale,
    };
    drawDimOutsideRect(
      ctx,
      imgScreen,
      hs,
      effectiveTheme === 'dark' ? 'rgba(2, 6, 23, 0.58)' : 'rgba(15, 23, 42, 0.42)'
    );
  }

  const primaryColor = effectiveTheme === 'dark' ? '#3b82f6' : '#2563eb';
  const mutedStroke = effectiveTheme === 'dark' ? '#64748b' : '#94a3b8';

  for (const s of slices) {
    const sx = imgScreen.x + s.x * viewport.scale;
    const sy = imgScreen.y + s.y * viewport.scale;
    const sw = s.w * viewport.scale;
    const sh = s.h * viewport.scale;

    if (sx + sw < 0 || sy + sh < 0 || sx > stageW || sy > stageH) continue;

    const isSelected = selectedIds.has(s.id);
    const isHovered = hoveredId === s.id;

    ctx.save();
    if (!s.included) {
      ctx.setLineDash([4, 4]);
    }
    ctx.lineWidth = isSelected || isHovered ? 2 : 1.25;
    ctx.strokeStyle = isSelected || isHovered ? primaryColor : s.included ? primaryColor : mutedStroke;
    ctx.fillStyle = isSelected
      ? 'rgba(37, 99, 235, 0.14)'
      : isHovered
      ? 'rgba(37, 99, 235, 0.10)'
      : overlapColors?.get(s.id)
      ? hexWithAlpha(overlapColors.get(s.id) as string, 0.12)
      : 'rgba(37, 99, 235, 0.03)';
    if (s.points && s.points.length >= 3) {
      // 多边形切片：路径样式与矩形一致（included 虚线 / hover / selected 增粗）。
      const polyPath = buildSlicePath(s.points, imgScreen, viewport);
      ctx.fill(polyPath);
      ctx.stroke(polyPath);
    } else {
      ctx.fillRect(sx, sy, sw, sh);
      ctx.strokeRect(sx, sy, sw, sh);
    }
    ctx.restore();

    if ((sw >= 36 && sh >= 18) || isSelected || isHovered) {
      const label = s.name;
      ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
      const textW = Math.min(sw, ctx.measureText(label).width + 10);
      const tagH = 17;
      const tagY = sy >= tagH + 2 ? sy - tagH : sy;
      ctx.fillStyle = isSelected || isHovered ? primaryColor : effectiveTheme === 'dark' ? 'rgba(30,41,59,0.9)' : 'rgba(15,23,42,0.82)';
      ctx.fillRect(sx, tagY, textW, tagH);
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx + 3, tagY, Math.max(0, textW - 6), tagH);
      ctx.clip();
      ctx.fillText(label, sx + 5, tagY + tagH / 2 + 0.5);
      ctx.restore();
    }
  }

  if (selectedIds.size === 1 && tool !== 'crop') {
    const onlyId = Array.from(selectedIds)[0];
    const sel = slices.find((s) => s.id === onlyId);
    // 统一手柄：顶点方块（矩形=角 resize，多边形=形状编辑）+ 缩放圆点（Ctrl 等比）。
    if (sel) drawSelectionHandles(ctx, sel, viewport, primaryColor);
  }

  if (tool === 'grid') {
    ctx.save();
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    for (const gx of gridParams.colGuides) {
      const sx = imgScreen.x + gx * viewport.scale;
      ctx.beginPath();
      ctx.moveTo(sx, imgScreen.y);
      ctx.lineTo(sx, imgScreen.y + imgScreen.h);
      ctx.stroke();
    }
    for (const gy of gridParams.rowGuides) {
      const sy = imgScreen.y + gy * viewport.scale;
      ctx.beginPath();
      ctx.moveTo(imgScreen.x, sy);
      ctx.lineTo(imgScreen.x + imgScreen.w, sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (draftRect) {
    const dx = imgScreen.x + draftRect.x * viewport.scale;
    const dy = imgScreen.y + draftRect.y * viewport.scale;
    const dw = draftRect.w * viewport.scale;
    const dh = draftRect.h * viewport.scale;
    ctx.fillStyle = 'rgba(37, 99, 235, 0.16)';
    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 1.5;
    ctx.fillRect(dx, dy, dw, dh);
    ctx.strokeRect(dx, dy, dw, dh);
  }

  if (penDraft && penDraft.points.length > 0) {
    drawPenDraft(ctx, penDraft, imgScreen, viewport, { primary: primaryColor, muted: mutedStroke });
  }

  if (marqueeRect) {
    const mx = imgScreen.x + marqueeRect.x * viewport.scale;
    const my = imgScreen.y + marqueeRect.y * viewport.scale;
    const mw = marqueeRect.w * viewport.scale;
    const mh = marqueeRect.h * viewport.scale;
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 1;
    ctx.fillRect(mx, my, mw, mh);
    ctx.strokeRect(mx, my, mw, mh);
    ctx.restore();
  }

  if (tool === 'crop' && cropRect) {
    const cs: Rect = {
      x: imgScreen.x + cropRect.x * viewport.scale,
      y: imgScreen.y + cropRect.y * viewport.scale,
      w: cropRect.w * viewport.scale,
      h: cropRect.h * viewport.scale,
    };
    drawDimOutsideRect(ctx, imgScreen, cs, 'rgba(15, 23, 42, 0.58)');
    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(cs.x, cs.y, cs.w, cs.h);
  }

  // Ctrl 等比缩放提示标签（画布右上角）。
  if (uniformHint) {
    const text = '等比缩放';
    ctx.save();
    ctx.font = '12px system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    ctx.fillStyle = effectiveTheme === 'dark' ? 'rgba(30,41,59,0.92)' : 'rgba(15,23,42,0.85)';
    ctx.fillRect(stageW - tw - 24, 8, tw + 16, 22);
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, stageW - tw - 16, 19);
    ctx.restore();
  }

  ctx.restore();
}
