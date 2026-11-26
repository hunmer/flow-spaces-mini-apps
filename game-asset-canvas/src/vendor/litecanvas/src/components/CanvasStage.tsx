import React, { useEffect, useMemo, useRef, useState } from 'react';
import Konva from 'konva';
import {
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Shape,
  Stage,
  Text as KonvaText,
  Transformer,
} from 'react-konva';
import {
  FilePlus2,
  FolderOpen,
  ImagePlus,
  Maximize,
  Minus,
  Pipette,
  Plus,
  X,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import {
  DrawLayer,
  EditorLayer,
  ImageLayer,
  PaintLayer,
  ShapeLayer,
  TextLayer,
} from '../types/editor';
import { calculateFitZoom, clampZoom } from '../utils/geometry';
import { rgbToHex } from '../services/backgroundRemoval';

function useLoadedImage(src: string): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    let active = true;
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (active) setImage(img);
    };
    img.src = src;
    return () => {
      active = false;
    };
  }, [src]);

  return image;
}

function createCheckerboardCanvas(isDark: boolean): HTMLCanvasElement {
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size * 2;
  canvas.height = size * 2;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = isDark ? '#1E293B' : '#FFFFFF';
    ctx.fillRect(0, 0, size * 2, size * 2);
    ctx.fillStyle = isDark ? '#0F172A' : '#E2E8F0';
    ctx.fillRect(0, 0, size, size);
    ctx.fillRect(size, size, size, size);
  }
  return canvas;
}

function drawRoundedRectPath(
  ctx: Konva.Context,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

interface NodeCommonProps {
  isInteractive: boolean;
  onSelect: () => void;
  onChange: (partial: Partial<EditorLayer>) => void;
  registerNode: (id: string, node: Konva.Node | null) => void;
}

function ImageLayerNode({
  layer,
  isInteractive,
  onSelect,
  onChange,
  registerNode,
  onImageLoaded,
}: { layer: ImageLayer; onImageLoaded: () => void } & NodeCommonProps) {
  const img = useLoadedImage(layer.src);

  useEffect(() => {
    if (img) {
      onImageLoaded();
    }
  }, [img]);

  if (!layer.visible || !img) return null;

  return (
    <KonvaImage
      ref={(node) => registerNode(layer.id, node)}
      image={img}
      x={layer.x}
      y={layer.y}
      width={layer.width}
      height={layer.height}
      rotation={layer.rotation}
      scaleX={layer.scaleX}
      scaleY={layer.scaleY}
      opacity={layer.opacity}
      cornerRadius={layer.cornerRadius || 0}
      listening={isInteractive && !layer.locked}
      draggable={isInteractive && !layer.locked}
      onClick={onSelect}
      onTap={onSelect}
      onDragEnd={(e) => {
        onChange({ x: e.target.x(), y: e.target.y() });
      }}
      onTransformEnd={(e) => {
        const node = e.target;
        const signX = Math.sign(node.scaleX()) || 1;
        const signY = Math.sign(node.scaleY()) || 1;
        const nextW = Math.max(12, Math.round(layer.width * Math.abs(node.scaleX())));
        const nextH = Math.max(12, Math.round(layer.height * Math.abs(node.scaleY())));
        node.scaleX(signX);
        node.scaleY(signY);
        onChange({
          x: node.x(),
          y: node.y(),
          width: nextW,
          height: nextH,
          rotation: node.rotation(),
          scaleX: signX,
          scaleY: signY,
        });
      }}
    />
  );
}

function DrawLayerNode({
  layer,
  isInteractive,
  onSelect,
  onChange,
  registerNode,
}: { layer: DrawLayer } & NodeCommonProps) {
  if (!layer.visible) return null;
  const isEraser = layer.brushKind === 'eraser';
  const isSoft = layer.brushKind === 'soft';

  return (
    <Line
      ref={(node) => registerNode(layer.id, node)}
      x={layer.x}
      y={layer.y}
      rotation={layer.rotation}
      scaleX={layer.scaleX}
      scaleY={layer.scaleY}
      points={layer.points}
      stroke={isEraser ? '#000000' : layer.stroke}
      strokeWidth={layer.strokeWidth}
      tension={layer.tension}
      lineCap="round"
      lineJoin="round"
      opacity={layer.opacity}
      shadowColor={isSoft ? layer.stroke : undefined}
      shadowBlur={isSoft ? layer.strokeWidth * 0.85 : 0}
      globalCompositeOperation={isEraser ? 'destination-out' : 'source-over'}
      listening={isInteractive && !layer.locked && !isEraser}
      draggable={isInteractive && !layer.locked && !isEraser}
      onClick={onSelect}
      onTap={onSelect}
      onDragEnd={(e) => {
        onChange({ x: e.target.x(), y: e.target.y() });
      }}
      onTransformEnd={(e) => {
        const node = e.target;
        onChange({
          x: node.x(),
          y: node.y(),
          rotation: node.rotation(),
          scaleX: node.scaleX(),
          scaleY: node.scaleY(),
        });
      }}
    />
  );
}

function PaintLayerNode({
  layer,
  isInteractive,
  onSelect,
  onChange,
  registerNode,
}: { layer: PaintLayer } & NodeCommonProps) {
  const konvaImgRef = useRef<Konva.Image | null>(null);

  const paintCanvas = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(layer.width));
    canvas.height = Math.max(1, Math.round(layer.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    for (const st of layer.strokes) {
      const pts = st.points;
      if (pts.length < 2) continue;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = st.strokeWidth;
      ctx.globalAlpha = st.opacity;
      ctx.globalCompositeOperation =
        st.brushKind === 'eraser' ? 'destination-out' : 'source-over';
      ctx.strokeStyle =
        st.brushKind === 'eraser' ? 'rgba(0,0,0,1)' : st.stroke;

      if (st.brushKind === 'soft') {
        ctx.shadowColor = st.stroke;
        ctx.shadowBlur = st.strokeWidth * 0.85;
      }

      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      if (pts.length === 4) {
        ctx.lineTo(pts[2], pts[3]);
      } else {
        for (let i = 2; i < pts.length - 2; i += 2) {
          const midX = (pts[i] + pts[i + 2]) * 0.5;
          const midY = (pts[i + 1] + pts[i + 3]) * 0.5;
          ctx.quadraticCurveTo(pts[i], pts[i + 1], midX, midY);
        }
        const lastIdx = pts.length - 2;
        ctx.lineTo(pts[lastIdx], pts[lastIdx + 1]);
      }
      ctx.stroke();
      ctx.restore();
    }

    return canvas;
  }, [layer.width, layer.height, layer.strokes]);

  useEffect(() => {
    konvaImgRef.current?.getLayer()?.batchDraw();
  }, [paintCanvas]);

  if (!layer.visible) return null;

  return (
    <KonvaImage
      ref={(node) => {
        konvaImgRef.current = node;
        registerNode(layer.id, node);
      }}
      image={paintCanvas}
      x={layer.x}
      y={layer.y}
      width={layer.width}
      height={layer.height}
      rotation={layer.rotation}
      scaleX={layer.scaleX}
      scaleY={layer.scaleY}
      opacity={layer.opacity}
      listening={isInteractive && !layer.locked}
      draggable={isInteractive && !layer.locked}
      onClick={onSelect}
      onTap={onSelect}
      onDragEnd={(e) => {
        onChange({ x: e.target.x(), y: e.target.y() });
      }}
      onTransformEnd={(e) => {
        const node = e.target;
        const signX = Math.sign(node.scaleX()) || 1;
        const signY = Math.sign(node.scaleY()) || 1;
        const nextW = Math.max(12, Math.round(layer.width * Math.abs(node.scaleX())));
        const nextH = Math.max(12, Math.round(layer.height * Math.abs(node.scaleY())));
        const ratioX = nextW / Math.max(1, layer.width);
        const ratioY = nextH / Math.max(1, layer.height);
        const uniformRatio = (ratioX + ratioY) * 0.5;
        node.scaleX(signX);
        node.scaleY(signY);
        onChange({
          x: node.x(),
          y: node.y(),
          width: nextW,
          height: nextH,
          rotation: node.rotation(),
          scaleX: signX,
          scaleY: signY,
          strokes: layer.strokes.map((st) => ({
            ...st,
            points: st.points.map((v, i) => (i % 2 === 0 ? v * ratioX : v * ratioY)),
            strokeWidth: Math.max(1, st.strokeWidth * uniformRatio),
          })),
        });
      }}
    />
  );
}

function ShapeLayerNode({
  layer,
  isInteractive,
  onSelect,
  onChange,
  registerNode,
}: { layer: ShapeLayer } & NodeCommonProps) {
  if (!layer.visible) return null;

  const isOutline = layer.styleMode === 'outline';
  const isGradient = layer.styleMode === 'gradient';

  return (
    <Shape
      ref={(node) => registerNode(layer.id, node)}
      x={layer.x}
      y={layer.y}
      width={layer.width}
      height={layer.height}
      rotation={layer.rotation}
      scaleX={layer.scaleX}
      scaleY={layer.scaleY}
      opacity={layer.opacity}
      fill={isOutline ? undefined : isGradient ? undefined : layer.fill}
      fillEnabled={!isOutline}
      fillLinearGradientStartPoint={isGradient ? { x: 0, y: 0 } : undefined}
      fillLinearGradientEndPoint={
        isGradient ? { x: layer.width, y: layer.height } : undefined
      }
      fillLinearGradientColorStops={
        isGradient
          ? [0, layer.gradientStart, 1, layer.gradientEnd]
          : undefined
      }
      stroke={layer.strokeWidth > 0 || isOutline ? layer.stroke : undefined}
      strokeWidth={isOutline ? Math.max(2, layer.strokeWidth) : layer.strokeWidth}
      listening={isInteractive && !layer.locked}
      draggable={isInteractive && !layer.locked}
      onClick={onSelect}
      onTap={onSelect}
      sceneFunc={(ctx, shape) => {
        const w = layer.width;
        const h = layer.height;

        switch (layer.shapeKind) {
          case 'rect': {
            drawRoundedRectPath(ctx, 0, 0, w, h, layer.cornerRadius || 0);
            break;
          }
          case 'circle':
          case 'ellipse': {
            ctx.beginPath();
            ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
            ctx.closePath();
            break;
          }
          case 'triangle': {
            ctx.beginPath();
            ctx.moveTo(w / 2, 0);
            ctx.lineTo(w, h);
            ctx.lineTo(0, h);
            ctx.closePath();
            break;
          }
          case 'diamond': {
            ctx.beginPath();
            ctx.moveTo(w / 2, 0);
            ctx.lineTo(w, h / 2);
            ctx.lineTo(w / 2, h);
            ctx.lineTo(0, h / 2);
            ctx.closePath();
            break;
          }
          case 'polygon': {
            ctx.beginPath();
            const cx = w / 2;
            const cy = h / 2;
            const rx = w / 2;
            const ry = h / 2;
            for (let i = 0; i < 6; i++) {
              const angle = (i * Math.PI) / 3 - Math.PI / 2;
              const px = cx + rx * Math.cos(angle);
              const py = cy + ry * Math.sin(angle);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            break;
          }
          case 'star': {
            ctx.beginPath();
            const cx = w / 2;
            const cy = h / 2;
            const outerX = w / 2;
            const outerY = h / 2;
            const innerX = outerX * 0.42;
            const innerY = outerY * 0.42;
            for (let i = 0; i < 10; i++) {
              const angle = (i * Math.PI) / 5 - Math.PI / 2;
              const rx = i % 2 === 0 ? outerX : innerX;
              const ry = i % 2 === 0 ? outerY : innerY;
              const px = cx + rx * Math.cos(angle);
              const py = cy + ry * Math.sin(angle);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            break;
          }
          case 'arrow': {
            const headW = Math.min(w * 0.42, h * 0.95);
            const shaftH = h * 0.38;
            const shaftTop = (h - shaftH) / 2;
            ctx.beginPath();
            ctx.moveTo(0, shaftTop);
            ctx.lineTo(w - headW, shaftTop);
            ctx.lineTo(w - headW, 0);
            ctx.lineTo(w, h / 2);
            ctx.lineTo(w - headW, h);
            ctx.lineTo(w - headW, shaftTop + shaftH);
            ctx.lineTo(0, shaftTop + shaftH);
            ctx.closePath();
            break;
          }
        }
        ctx.fillStrokeShape(shape);
      }}
      onDragEnd={(e) => {
        onChange({ x: e.target.x(), y: e.target.y() });
      }}
      onTransformEnd={(e) => {
        const node = e.target;
        const signX = Math.sign(node.scaleX()) || 1;
        const signY = Math.sign(node.scaleY()) || 1;
        const nextW = Math.max(16, Math.round(layer.width * Math.abs(node.scaleX())));
        const nextH = Math.max(16, Math.round(layer.height * Math.abs(node.scaleY())));
        node.scaleX(signX);
        node.scaleY(signY);
        onChange({
          x: node.x(),
          y: node.y(),
          width: nextW,
          height: nextH,
          rotation: node.rotation(),
          scaleX: signX,
          scaleY: signY,
        });
      }}
    />
  );
}

function TextLayerNode({
  layer,
  isEditing,
  isInteractive,
  onSelect,
  onStartEdit,
  onChange,
  registerNode,
}: {
  layer: TextLayer;
  isEditing: boolean;
  onStartEdit: () => void;
} & NodeCommonProps) {
  if (!layer.visible) return null;

  return (
    <KonvaText
      ref={(node) => registerNode(layer.id, node)}
      x={layer.x}
      y={layer.y}
      width={layer.width}
      text={layer.text}
      fontFamily={layer.fontFamily}
      fontSize={layer.fontSize}
      fontStyle={layer.fontStyle}
      fill={layer.fill === 'transparent' ? 'rgba(0,0,0,0)' : layer.fill}
      stroke={layer.strokeWidth > 0 ? layer.stroke : undefined}
      strokeWidth={layer.strokeWidth}
      fillAfterStrokeEnabled={true}
      align={layer.align}
      letterSpacing={layer.letterSpacing}
      rotation={layer.rotation}
      scaleX={layer.scaleX}
      scaleY={layer.scaleY}
      opacity={isEditing ? 0.15 : layer.opacity}
      listening={isInteractive && !layer.locked}
      draggable={isInteractive && !layer.locked}
      onClick={onSelect}
      onTap={onSelect}
      onDblClick={onStartEdit}
      onDblTap={onStartEdit}
      onDragEnd={(e) => {
        onChange({ x: e.target.x(), y: e.target.y() });
      }}
      onTransformEnd={(e) => {
        const node = e.target;
        const signX = Math.sign(node.scaleX()) || 1;
        const signY = Math.sign(node.scaleY()) || 1;
        const absScaleX = Math.abs(node.scaleX());
        const absScaleY = Math.abs(node.scaleY());
        const nextW = Math.max(40, Math.round(layer.width * absScaleX));
        const nextFontSize = Math.max(
          10,
          Math.round(layer.fontSize * absScaleY)
        );
        node.scaleX(signX);
        node.scaleY(signY);
        onChange({
          x: node.x(),
          y: node.y(),
          width: nextW,
          height: Math.round(nextFontSize * 1.4),
          fontSize: nextFontSize,
          rotation: node.rotation(),
          scaleX: signX,
          scaleY: signY,
        });
      }}
    />
  );
}

interface CanvasStageProps {
  onContentLayerRef: (layer: Konva.Layer | null) => void;
}

export function CanvasStage({ onContentLayerRef }: CanvasStageProps) {
  const {
    theme,
    documents,
    activeDocId,
    activeTool,
    isSpacePanning,
    cropState,
    updateCropState,
    selectLayer,
    updateLayer,
    startDrawStroke,
    appendDrawStrokePoint,
    finishDrawStroke,
    editingTextLayerId,
    setEditingTextLayerId,
    setViewport,
    zoomStep,
    openImageAsDocument,
    createBlankDocument,
    isPickingCutoutColor,
    cutoutKeyColor,
    setCutoutSettings,
  } = useEditorStore();

  const activeDoc = documents.find((d) => d.id === activeDocId) || null;

  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const internalContentLayerRef = useRef<Konva.Layer | null>(null);
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const nodeMapRef = useRef<Map<string, Konva.Node>>(new Map());
  const fittedDocsRef = useRef<Set<string>>(new Set());

  const [viewportSize, setViewportSize] = useState({ width: 960, height: 680 });
  const prevViewportRef = useRef<{ width: number; height: number } | null>(null);
  const [imageLoadTick, setImageLoadTick] = useState(0);
  const [isDraggingPan, setIsDraggingPan] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(
    null
  );
  const activeStrokeIdRef = useRef<string | null>(null);
  const [isDragOverFile, setIsDragOverFile] = useState(false);
  const emptyFileInputRef = useRef<HTMLInputElement>(null);

  const checkerboardCanvas = useMemo(
    () => createCheckerboardCanvas(theme === 'dark'),
    [theme]
  );

  // Measure viewport container and keep artboard centered when drawers open/close
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const nextW = Math.round(rect.width);
        const nextH = Math.round(rect.height);
        const prev = prevViewportRef.current;
        if (prev && (prev.width !== nextW || prev.height !== nextH)) {
          const st = useEditorStore.getState();
          const doc = st.documents.find((d) => d.id === st.activeDocId);
          if (doc && fittedDocsRef.current.has(doc.id)) {
            const dx = Math.round((nextW - prev.width) / 2);
            const dy = Math.round((nextH - prev.height) / 2);
            st.setViewport(doc.zoom, doc.panX + dx, doc.panY + dy);
          }
        }
        prevViewportRef.current = { width: nextW, height: nextH };
        setViewportSize({ width: nextW, height: nextH });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Auto-fit newly opened document using live post-layout container rect
  useEffect(() => {
    const el = containerRef.current;
    if (!activeDoc || !el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 100 || rect.height < 100) return;

    if (!fittedDocsRef.current.has(activeDoc.id)) {
      fittedDocsRef.current.add(activeDoc.id);
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      prevViewportRef.current = { width: w, height: h };
      setViewportSize({ width: w, height: h });
      const fit = calculateFitZoom(activeDoc.width, activeDoc.height, w, h, 56);
      setViewport(fit.zoom, fit.panX, fit.panY);
    }
  }, [activeDoc?.id]);

  // Ensure entire artboard & crop handles fit comfortably inside viewport when Crop tool opens
  useEffect(() => {
    if (activeTool !== 'crop' || !activeDoc || viewportSize.width < 100) return;
    const fit = calculateFitZoom(
      activeDoc.width,
      activeDoc.height,
      viewportSize.width,
      viewportSize.height,
      48
    );
    setViewport(fit.zoom, fit.panX, fit.panY);
  }, [activeTool, activeDoc?.id, activeDoc?.width, activeDoc?.height, viewportSize.width, viewportSize.height]);

  // Attach Konva Transformer to selected node
  useEffect(() => {
    const tr = transformerRef.current;
    if (!tr) return;

    if (
      !activeDoc ||
      !activeDoc.selectedLayerId ||
      activeTool !== 'select' ||
      isPickingCutoutColor ||
      editingTextLayerId
    ) {
      tr.nodes([]);
      tr.getLayer()?.batchDraw();
      return;
    }

    const selectedLayer = activeDoc.layers.find(
      (l) => l.id === activeDoc.selectedLayerId
    );
    const targetNode = nodeMapRef.current.get(activeDoc.selectedLayerId);
    if (selectedLayer && selectedLayer.visible && !selectedLayer.locked && targetNode) {
      tr.nodes([targetNode]);
    } else {
      tr.nodes([]);
    }
    tr.getLayer()?.batchDraw();
  }, [
    activeDoc?.id,
    activeDoc?.selectedLayerId,
    activeDoc?.layers,
    activeTool,
    isPickingCutoutColor,
    editingTextLayerId,
    imageLoadTick,
  ]);

  const registerNode = (id: string, node: Konva.Node | null) => {
    if (node) {
      nodeMapRef.current.set(id, node);
    } else {
      nodeMapRef.current.delete(id);
    }
  };

  const isPanMode = activeTool === 'hand' || isSpacePanning;
  const isInteractiveLayers =
    activeTool === 'select' && !isSpacePanning && !isPickingCutoutColor;

  const sampleCanvasHexAt = (docX: number, docY: number): string | null => {
    const contentLayer = internalContentLayerRef.current;
    const stage = stageRef.current;
    if (!contentLayer || !stage || !activeDoc) return null;

    const px = Math.max(0, Math.min(activeDoc.width - 1, Math.floor(docX)));
    const py = Math.max(0, Math.min(activeDoc.height - 1, Math.floor(docY)));

    const prevScaleX = stage.scaleX();
    const prevScaleY = stage.scaleY();
    const prevX = stage.x();
    const prevY = stage.y();

    try {
      stage.scale({ x: 1, y: 1 });
      stage.position({ x: 0, y: 0 });
      const sampleCanvas = contentLayer.toCanvas({
        x: px,
        y: py,
        width: 1,
        height: 1,
        pixelRatio: 1,
      });
      stage.scale({ x: prevScaleX, y: prevScaleY });
      stage.position({ x: prevX, y: prevY });

      const ctx = sampleCanvas.getContext('2d');
      if (!ctx) return null;
      const data = ctx.getImageData(0, 0, 1, 1).data;
      if (data[3] < 16) {
        return activeDoc.background !== 'transparent'
          ? activeDoc.background.toUpperCase()
          : null;
      }
      return rgbToHex(data[0], data[1], data[2]);
    } catch {
      stage.scale({ x: prevScaleX, y: prevScaleY });
      stage.position({ x: prevX, y: prevY });
      return null;
    }
  };

  const getDocPointerCoords = () => {
    const stage = stageRef.current;
    if (!stage || !activeDoc) return null;
    const pos = stage.getPointerPosition();
    if (!pos) return null;
    return {
      x: (pos.x - activeDoc.panX) / activeDoc.zoom,
      y: (pos.y - activeDoc.panY) / activeDoc.zoom,
      rawX: pos.x,
      rawY: pos.y,
    };
  };

  const handleStageMouseDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    if (!activeDoc) return;
    const coords = getDocPointerCoords();
    if (!coords) return;

    if (isPickingCutoutColor) {
      const pickedHex = sampleCanvasHexAt(coords.x, coords.y);
      setCutoutSettings({
        cutoutMode: 'color',
        ...(pickedHex ? { cutoutKeyColor: pickedHex } : {}),
        isPickingCutoutColor: false,
      });
      return;
    }

    if (isPanMode) {
      setIsDraggingPan(true);
      panStartRef.current = {
        x: coords.rawX,
        y: coords.rawY,
        panX: activeDoc.panX,
        panY: activeDoc.panY,
      };
      return;
    }

    if (activeTool === 'draw') {
      const strokeId = startDrawStroke(coords.x, coords.y);
      activeStrokeIdRef.current = strokeId;
      return;
    }

    // Deselect when clicking empty stage area outside layers
    if (e.target === e.target.getStage()) {
      selectLayer(null);
      setEditingTextLayerId(null);
    }
  };

  const handleStageMouseMove = () => {
    if (!activeDoc) return;
    const coords = getDocPointerCoords();
    if (!coords) return;

    if (isDraggingPan && panStartRef.current) {
      const dx = coords.rawX - panStartRef.current.x;
      const dy = coords.rawY - panStartRef.current.y;
      setViewport(
        activeDoc.zoom,
        panStartRef.current.panX + dx,
        panStartRef.current.panY + dy
      );
      return;
    }

    if (activeTool === 'draw' && activeStrokeIdRef.current) {
      appendDrawStrokePoint(activeStrokeIdRef.current, coords.x, coords.y);
    }
  };

  const handleStageMouseUp = () => {
    if (isDraggingPan) {
      setIsDraggingPan(false);
      panStartRef.current = null;
    }
    if (activeStrokeIdRef.current) {
      activeStrokeIdRef.current = null;
      finishDrawStroke();
    }
  };

  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    if (!activeDoc) return;
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;

    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    // Pinch or Ctrl+Wheel or standard wheel zoom
    const scaleBy = 1.08;
    const oldZoom = activeDoc.zoom;
    const direction = e.evt.deltaY < 0 ? 1 : -1;
    const newZoom = clampZoom(
      direction > 0 ? oldZoom * scaleBy : oldZoom / scaleBy
    );

    const mousePointTo = {
      x: (pointer.x - activeDoc.panX) / oldZoom,
      y: (pointer.y - activeDoc.panY) / oldZoom,
    };

    const newPanX = pointer.x - mousePointTo.x * newZoom;
    const newPanY = pointer.y - mousePointTo.y * newZoom;
    setViewport(newZoom, newPanX, newPanY);
  };

  const handleDropFiles = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOverFile(false);
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      if (!file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        const src = reader.result as string;
        const img = new window.Image();
        img.onload = () => {
          openImageAsDocument(file.name, src, img.naturalWidth, img.naturalHeight);
        };
        img.src = src;
      };
      reader.readAsDataURL(file);
    });
  };

  const editingTextLayer = useMemo(() => {
    if (!activeDoc || !editingTextLayerId) return null;
    const found = activeDoc.layers.find((l) => l.id === editingTextLayerId);
    return found && found.type === 'text' ? found : null;
  }, [activeDoc, editingTextLayerId]);

  const effectiveCornerRadius =
    activeTool === 'crop'
      ? cropState.cornerRadius
      : activeDoc?.cornerRadius || 0;

  // Cursor style
  let cursorClass = 'cursor-default';
  if (isPickingCutoutColor) cursorClass = 'cursor-crosshair';
  else if (isDraggingPan) cursorClass = 'cursor-grabbing';
  else if (isPanMode) cursorClass = 'cursor-grab';
  else if (activeTool === 'draw') cursorClass = 'cursor-crosshair';

  return (
    <main
      ref={containerRef}
      data-testid="canvas-workspace"
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes('Files')) {
          setIsDragOverFile(true);
        }
      }}
      onDragLeave={() => setIsDragOverFile(false)}
      onDrop={handleDropFiles}
      className={`flex-1 relative overflow-hidden bg-slate-100 dark:bg-slate-950 ${cursorClass}`}
    >
      {/* Empty Workspace State */}
      {!activeDoc ? (
        <div className="w-full h-full flex items-center justify-center p-6">
          <input
            ref={emptyFileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = e.target.files;
              if (!files) return;
              Array.from(files).forEach((file) => {
                const reader = new FileReader();
                reader.onload = () => {
                  const src = reader.result as string;
                  const img = new window.Image();
                  img.onload = () => {
                    openImageAsDocument(
                      file.name,
                      src,
                      img.naturalWidth,
                      img.naturalHeight
                    );
                  };
                  img.src = src;
                };
                reader.readAsDataURL(file);
              });
            }}
          />
          <div className="max-w-md w-full p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-5">
            <div className="w-12 h-12 mx-auto rounded-lg bg-blue-50 dark:bg-blue-950/60 text-[#2563EB] flex items-center justify-center">
              <ImagePlus className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                打开或拖入本地图片
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                支持 PNG · JPG · WebP · GIF，全部在浏览器本地处理
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => emptyFileInputRef.current?.click()}
                className="py-2 px-4 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>选择图片</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  createBlankDocument('未命名画布.png', 1080, 720, '#FFFFFF')
                }
                className="py-2 px-4 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>空白画布</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <Stage
            ref={stageRef}
            width={viewportSize.width}
            height={viewportSize.height}
            x={activeDoc.panX}
            y={activeDoc.panY}
            scaleX={activeDoc.zoom}
            scaleY={activeDoc.zoom}
            onMouseDown={handleStageMouseDown}
            onMouseMove={handleStageMouseMove}
            onMouseUp={handleStageMouseUp}
            onTouchStart={handleStageMouseDown}
            onTouchMove={handleStageMouseMove}
            onTouchEnd={handleStageMouseUp}
            onWheel={handleWheel}
          >
            {/* 1. Artboard Shadow & Checkerboard / Solid Background Layer (excluded from export) */}
            <Layer listening={false}>
              <Rect
                x={0}
                y={0}
                width={activeDoc.width}
                height={activeDoc.height}
                cornerRadius={effectiveCornerRadius}
                fill="#000000"
                opacity={theme === 'dark' ? 0.45 : 0.08}
                shadowColor="#000000"
                shadowBlur={24}
                shadowOffsetY={6}
              />
              <Group
                clipFunc={(ctx) => {
                  drawRoundedRectPath(
                    ctx,
                    0,
                    0,
                    activeDoc.width,
                    activeDoc.height,
                    effectiveCornerRadius
                  );
                }}
              >
                <Rect
                  x={0}
                  y={0}
                  width={activeDoc.width}
                  height={activeDoc.height}
                  fillPatternImage={checkerboardCanvas as unknown as HTMLImageElement}
                  fillPatternRepeat="repeat"
                />
                {activeDoc.background !== 'transparent' && (
                  <Rect
                    x={0}
                    y={0}
                    width={activeDoc.width}
                    height={activeDoc.height}
                    fill={activeDoc.background}
                  />
                )}
              </Group>
            </Layer>

            {/* 2. Pure Document Content Layer (exported cleanly) */}
            <Layer
              ref={(node) => {
                internalContentLayerRef.current = node;
                onContentLayerRef(node);
              }}
            >
              <Group
                clipFunc={(ctx) => {
                  drawRoundedRectPath(
                    ctx,
                    0,
                    0,
                    activeDoc.width,
                    activeDoc.height,
                    effectiveCornerRadius
                  );
                }}
              >
                <Group
                  x={
                    activeTool === 'crop' && cropState.straighten !== 0
                      ? cropState.left + cropState.width / 2
                      : 0
                  }
                  y={
                    activeTool === 'crop' && cropState.straighten !== 0
                      ? cropState.top + cropState.height / 2
                      : 0
                  }
                  offsetX={
                    activeTool === 'crop' && cropState.straighten !== 0
                      ? cropState.left + cropState.width / 2
                      : 0
                  }
                  offsetY={
                    activeTool === 'crop' && cropState.straighten !== 0
                      ? cropState.top + cropState.height / 2
                      : 0
                  }
                  rotation={activeTool === 'crop' ? cropState.straighten : 0}
                >
                  {activeDoc.layers.map((layer) => {
                    const common: NodeCommonProps = {
                      isInteractive: isInteractiveLayers,
                      onSelect: () => selectLayer(layer.id),
                      onChange: (partial) => updateLayer(layer.id, partial, true),
                      registerNode,
                    };

                    if (layer.type === 'image') {
                      return (
                        <ImageLayerNode
                          key={layer.id}
                          layer={layer}
                          onImageLoaded={() => setImageLoadTick((t) => t + 1)}
                          {...common}
                        />
                      );
                    }
                    if (layer.type === 'paint') {
                      return (
                        <PaintLayerNode key={layer.id} layer={layer} {...common} />
                      );
                    }
                    if (layer.type === 'draw') {
                      return (
                        <DrawLayerNode key={layer.id} layer={layer} {...common} />
                      );
                    }
                    if (layer.type === 'shape') {
                      return (
                        <ShapeLayerNode key={layer.id} layer={layer} {...common} />
                      );
                    }
                    return (
                      <TextLayerNode
                        key={layer.id}
                        layer={layer}
                        isEditing={editingTextLayerId === layer.id}
                        onStartEdit={() => setEditingTextLayerId(layer.id)}
                        {...common}
                      />
                    );
                  })}
                </Group>
              </Group>
            </Layer>

            {/* 3. UI Overlay Layer: Selection Transformer & Interactive Crop Box */}
            <Layer>
              <Transformer
                ref={transformerRef}
                rotateEnabled={true}
                borderStroke="#2563EB"
                borderStrokeWidth={1.5}
                anchorFill="#FFFFFF"
                anchorStroke="#2563EB"
                anchorSize={8}
                anchorCornerRadius={2}
                boundBoxFunc={(oldBox, newBox) => {
                  if (Math.abs(newBox.width) < 12 || Math.abs(newBox.height) < 12) {
                    return oldBox;
                  }
                  return newBox;
                }}
              />

              {activeTool === 'crop' && (
                <CropCanvasOverlay
                  docWidth={activeDoc.width}
                  docHeight={activeDoc.height}
                  zoom={activeDoc.zoom}
                  crop={cropState}
                  onUpdate={updateCropState}
                />
              )}
            </Layer>
          </Stage>

          {/* Inline Textarea Editor Overlay when double-clicking a Text layer */}
          {editingTextLayer && (
            <textarea
              aria-label="原位编辑画布文本"
              autoFocus
              value={editingTextLayer.text}
              onChange={(e) =>
                updateLayer(
                  editingTextLayer.id,
                  { text: e.target.value },
                  false
                )
              }
              onBlur={() => {
                useEditorStore.getState().commitHistory();
                setEditingTextLayerId(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  useEditorStore.getState().commitHistory();
                  setEditingTextLayerId(null);
                }
              }}
              style={{
                position: 'absolute',
                left: `${activeDoc.panX + editingTextLayer.x * activeDoc.zoom}px`,
                top: `${activeDoc.panY + editingTextLayer.y * activeDoc.zoom}px`,
                width: `${Math.max(120, editingTextLayer.width * activeDoc.zoom)}px`,
                minHeight: `${Math.max(
                  42,
                  editingTextLayer.fontSize * 1.5 * activeDoc.zoom
                )}px`,
                fontSize: `${editingTextLayer.fontSize * activeDoc.zoom}px`,
                fontFamily: editingTextLayer.fontFamily,
                textAlign: editingTextLayer.align,
                color:
                  editingTextLayer.fill === 'transparent'
                    ? '#2563EB'
                    : editingTextLayer.fill,
                transform: `rotate(${editingTextLayer.rotation}deg)`,
                transformOrigin: 'top left',
              }}
              className="z-20 bg-white/90 dark:bg-slate-900/90 border-2 border-[#2563EB] rounded px-1 py-0.5 leading-tight focus:outline-none shadow-lg resize-none"
            />
          )}

          {/* Drag-over Drop Indicator */}
          {isDragOverFile && (
            <div className="absolute inset-4 rounded-xl border-2 border-dashed border-[#2563EB] bg-blue-500/10 pointer-events-none flex items-center justify-center z-30">
              <div className="px-4 py-2 rounded-lg bg-white dark:bg-slate-900 shadow-md text-xs font-medium text-[#2563EB]">
                松开鼠标打开图片
              </div>
            </div>
          )}

          {/* Eyedropper Color Picking Floating Banner */}
          {isPickingCutoutColor && (
            <div className="absolute left-1/2 -translate-x-1/2 top-4 flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-md z-20">
              <Pipette className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
              <span className="text-xs font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap">
                点击画布吸取要抠除的颜色
              </span>
              <span
                className="w-4 h-4 rounded border border-slate-300 dark:border-slate-700 shrink-0"
                style={{ backgroundColor: cutoutKeyColor }}
              />
              <button
                type="button"
                aria-label="取消吸取颜色"
                onClick={() => setCutoutSettings({ isPickingCutoutColor: false })}
                className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Bottom-Right Floating Zoom Controls */}
          <div className="absolute right-4 bottom-4 flex items-center gap-1 p-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-sm z-10">
            <button
              type="button"
              aria-label="缩小画布"
              onClick={() =>
                zoomStep(1 / 1.18, viewportSize.width, viewportSize.height)
              }
              className="w-7 h-7 rounded flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              aria-label="重置100%缩放"
              onClick={() => {
                const panX = Math.round(
                  (viewportSize.width - activeDoc.width) / 2
                );
                const panY = Math.round(
                  (viewportSize.height - activeDoc.height) / 2
                );
                setViewport(1, panX, panY);
              }}
              className="px-2 h-7 rounded text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 tabular-nums whitespace-nowrap"
            >
              {Math.round(activeDoc.zoom * 100)}%
            </button>

            <button
              type="button"
              aria-label="放大画布"
              onClick={() =>
                zoomStep(1.18, viewportSize.width, viewportSize.height)
              }
              className="w-7 h-7 rounded flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            <div className="w-px h-4 bg-slate-200 dark:bg-slate-800 mx-0.5" />

            <button
              type="button"
              aria-label="适应窗口大小"
              onClick={() => {
                const fit = calculateFitZoom(
                  activeDoc.width,
                  activeDoc.height,
                  viewportSize.width,
                  viewportSize.height,
                  56
                );
                setViewport(fit.zoom, fit.panX, fit.panY);
              }}
              className="w-7 h-7 rounded flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="适应窗口"
            >
              <Maximize className="w-3.5 h-3.5" />
            </button>
          </div>
        </>
      )}
    </main>
  );
}

interface CropCanvasOverlayProps {
  docWidth: number;
  docHeight: number;
  zoom: number;
  crop: {
    left: number;
    top: number;
    width: number;
    height: number;
    cornerRadius: number;
  };
  onUpdate: (partial: {
    left?: number;
    top?: number;
    width?: number;
    height?: number;
  }) => void;
}

function CropCanvasOverlay({
  docWidth,
  docHeight,
  zoom,
  crop,
  onUpdate,
}: CropCanvasOverlayProps) {
  const invScale = 1 / Math.max(0.1, zoom);
  const handleSize = 10 * invScale;
  const strokeW = 1.5 * invScale;
  const { left, top, width, height, cornerRadius } = crop;

  return (
    <Group>
      {/* 4 Darkened Mask Regions outside Crop Rect */}
      <Rect
        x={0}
        y={0}
        width={docWidth}
        height={top}
        fill="rgba(15, 23, 42, 0.55)"
        listening={false}
      />
      <Rect
        x={0}
        y={top + height}
        width={docWidth}
        height={Math.max(0, docHeight - (top + height))}
        fill="rgba(15, 23, 42, 0.55)"
        listening={false}
      />
      <Rect
        x={0}
        y={top}
        width={left}
        height={height}
        fill="rgba(15, 23, 42, 0.55)"
        listening={false}
      />
      <Rect
        x={left + width}
        y={top}
        width={Math.max(0, docWidth - (left + width))}
        height={height}
        fill="rgba(15, 23, 42, 0.55)"
        listening={false}
      />

      {/* Draggable Crop Area */}
      <Rect
        x={left}
        y={top}
        width={width}
        height={height}
        cornerRadius={cornerRadius}
        stroke="#2563EB"
        strokeWidth={strokeW}
        fill="rgba(255,255,255,0.01)"
        draggable
        dragBoundFunc={(pos) => pos}
        onDragMove={(e) => {
          const node = e.target;
          const nx = Math.max(0, Math.min(docWidth - width, Math.round(node.x())));
          const ny = Math.max(0, Math.min(docHeight - height, Math.round(node.y())));
          node.position({ x: nx, y: ny });
          onUpdate({ left: nx, top: ny });
        }}
      />

      {/* Rule-of-Thirds Grid Lines */}
      <Line
        points={[left + width / 3, top, left + width / 3, top + height]}
        stroke="rgba(255,255,255,0.55)"
        strokeWidth={invScale}
        listening={false}
      />
      <Line
        points={[
          left + (width * 2) / 3,
          top,
          left + (width * 2) / 3,
          top + height,
        ]}
        stroke="rgba(255,255,255,0.55)"
        strokeWidth={invScale}
        listening={false}
      />
      <Line
        points={[left, top + height / 3, left + width, top + height / 3]}
        stroke="rgba(255,255,255,0.55)"
        strokeWidth={invScale}
        listening={false}
      />
      <Line
        points={[
          left,
          top + (height * 2) / 3,
          left + width,
          top + (height * 2) / 3,
        ]}
        stroke="rgba(255,255,255,0.55)"
        strokeWidth={invScale}
        listening={false}
      />

      {/* 4 Interactive Corner Handles */}
      {/* Top-Left */}
      <Rect
        x={left - handleSize / 2}
        y={top - handleSize / 2}
        width={handleSize}
        height={handleSize}
        fill="#FFFFFF"
        stroke="#2563EB"
        strokeWidth={strokeW}
        draggable
        onDragMove={(e) => {
          const nx = Math.max(0, Math.min(left + width - 24, Math.round(e.target.x() + handleSize / 2)));
          const ny = Math.max(0, Math.min(top + height - 24, Math.round(e.target.y() + handleSize / 2)));
          onUpdate({
            left: nx,
            top: ny,
            width: left + width - nx,
            height: top + height - ny,
          });
        }}
      />
      {/* Top-Right */}
      <Rect
        x={left + width - handleSize / 2}
        y={top - handleSize / 2}
        width={handleSize}
        height={handleSize}
        fill="#FFFFFF"
        stroke="#2563EB"
        strokeWidth={strokeW}
        draggable
        onDragMove={(e) => {
          const rightX = Math.max(
            left + 24,
            Math.min(docWidth, Math.round(e.target.x() + handleSize / 2))
          );
          const ny = Math.max(
            0,
            Math.min(top + height - 24, Math.round(e.target.y() + handleSize / 2))
          );
          onUpdate({
            top: ny,
            width: rightX - left,
            height: top + height - ny,
          });
        }}
      />
      {/* Bottom-Left */}
      <Rect
        x={left - handleSize / 2}
        y={top + height - handleSize / 2}
        width={handleSize}
        height={handleSize}
        fill="#FFFFFF"
        stroke="#2563EB"
        strokeWidth={strokeW}
        draggable
        onDragMove={(e) => {
          const nx = Math.max(
            0,
            Math.min(left + width - 24, Math.round(e.target.x() + handleSize / 2))
          );
          const bottomY = Math.max(
            top + 24,
            Math.min(docHeight, Math.round(e.target.y() + handleSize / 2))
          );
          onUpdate({
            left: nx,
            width: left + width - nx,
            height: bottomY - top,
          });
        }}
      />
      {/* Bottom-Right */}
      <Rect
        x={left + width - handleSize / 2}
        y={top + height - handleSize / 2}
        width={handleSize}
        height={handleSize}
        fill="#FFFFFF"
        stroke="#2563EB"
        strokeWidth={strokeW}
        draggable
        onDragMove={(e) => {
          const rightX = Math.max(
            left + 24,
            Math.min(docWidth, Math.round(e.target.x() + handleSize / 2))
          );
          const bottomY = Math.max(
            top + 24,
            Math.min(docHeight, Math.round(e.target.y() + handleSize / 2))
          );
          onUpdate({
            width: rightX - left,
            height: bottomY - top,
          });
        }}
      />
    </Group>
  );
}
