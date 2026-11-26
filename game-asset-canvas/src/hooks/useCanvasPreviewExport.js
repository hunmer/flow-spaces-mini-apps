import { useCallback, useState } from 'react';
import { toPng } from 'html-to-image';
import { useReactFlow, getViewportForBounds } from '@xyflow/react';

const EXPORT_MIN_WIDTH = 1024;
const EXPORT_MIN_HEIGHT = 768;
const EXPORT_MAX_SIZE = 4096;
const EXPORT_PADDING = 96;
const EXPORT_MIN_ZOOM = 0.001;
const EXPORT_MAX_ZOOM = 2;
const EXPORT_VIEWPORT_PADDING = 0.12;

function clampExportSize(value, min) {
  return Math.max(min, Math.min(EXPORT_MAX_SIZE, Math.ceil(value)));
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

function mergeBounds(a, b) {
  if (!b) return a;
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxX = Math.max(a.x + a.width, b.x + b.width);
  const maxY = Math.max(a.y + a.height, b.y + b.height);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function getRenderedNodesBounds(root, nodes, viewport) {
  if (!Number.isFinite(viewport.zoom) || viewport.zoom <= 0) return null;
  const rootRect = root.getBoundingClientRect();
  const nodeIds = new Set(nodes.map((node) => node.id));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const element of Array.from(root.querySelectorAll('.react-flow__node'))) {
    const nodeId = element.dataset.id;
    if (nodeId && !nodeIds.has(nodeId)) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const left = (rect.left - rootRect.left - viewport.x) / viewport.zoom;
    const top = (rect.top - rootRect.top - viewport.y) / viewport.zoom;
    const right = (rect.right - rootRect.left - viewport.x) / viewport.zoom;
    const bottom = (rect.bottom - rootRect.top - viewport.y) / viewport.zoom;
    minX = Math.min(minX, left);
    minY = Math.min(minY, top);
    maxX = Math.max(maxX, right);
    maxY = Math.max(maxY, bottom);
  }

  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function inlineSvgComputedStyles(root) {
  const elements = Array.from(root.querySelectorAll('.react-flow__edge path, .react-flow__edge circle'));
  const restore = elements.map((element) => {
    const previous = {
      stroke: element.style.stroke,
      strokeWidth: element.style.strokeWidth,
      strokeDasharray: element.style.strokeDasharray,
      fill: element.style.fill,
      filter: element.style.filter,
    };
    const computed = window.getComputedStyle(element);
    element.style.stroke = computed.stroke;
    element.style.strokeWidth = computed.strokeWidth;
    element.style.strokeDasharray = computed.strokeDasharray;
    element.style.fill = computed.fill;
    element.style.filter = computed.filter === 'none' ? '' : computed.filter;
    return () => Object.assign(element.style, previous);
  });
  return () => restore.forEach((restoreElement) => restoreElement());
}

export default function useCanvasPreviewExport(canvasRef, canvasName) {
  const { getNodes, getNodesBounds, getViewport, setViewport } = useReactFlow();
  const [isExporting, setIsExporting] = useState(false);

  const exportPreview = useCallback(async () => {
    const flowRoot = canvasRef.current?.querySelector('.react-flow');
    const viewportEl = flowRoot?.querySelector('.react-flow__viewport');
    if (!flowRoot || !viewportEl || isExporting) return;

    setIsExporting(true);
    const originalViewport = getViewport();
    let restoreSvgStyles;
    try {
      let previousSizes = '';
      let stableFrames = 0;
      for (let frame = 0; frame < 12; frame++) {
        await nextFrame();
        const sizes = getNodes().map((node) => `${node.id}:${node.width}:${node.height}`).join('|');
        stableFrames = sizes === previousSizes ? stableFrames + 1 : 0;
        previousSizes = sizes;
        if (frame >= 3 && stableFrames >= 2) break;
      }

      const nodes = getNodes();
      if (!nodes.length) throw new Error('画布为空，没有可导出的内容');
      const bounds = mergeBounds(
        getNodesBounds(nodes),
        getRenderedNodesBounds(flowRoot, nodes, originalViewport),
      );
      const imageWidth = clampExportSize(bounds.width + EXPORT_PADDING * 2, EXPORT_MIN_WIDTH);
      const imageHeight = clampExportSize(bounds.height + EXPORT_PADDING * 2, EXPORT_MIN_HEIGHT);
      const viewport = getViewportForBounds(
        bounds,
        imageWidth,
        imageHeight,
        EXPORT_MIN_ZOOM,
        EXPORT_MAX_ZOOM,
        EXPORT_VIEWPORT_PADDING,
      );

      await setViewport(viewport, { duration: 0 });
      await nextFrame();
      await Promise.all(Array.from(viewportEl.querySelectorAll('img')).map((image) => (
        typeof image.decode === 'function' ? image.decode().catch(() => undefined) : Promise.resolve()
      )));
      restoreSvgStyles = inlineSvgComputedStyles(viewportEl);
      const dataUrl = await toPng(viewportEl, {
        pixelRatio: 2,
        width: imageWidth,
        height: imageHeight,
        style: {
          width: `${imageWidth}px`,
          height: `${imageHeight}px`,
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
        },
      });

      const link = document.createElement('a');
      const safeName = (canvasName || 'game-asset-canvas').replace(/[^\p{L}\p{N}_-]+/gu, '-');
      link.download = `${safeName}-preview-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
    } catch (error) {
      console.error('[GameAssetCanvas] preview export failed', error);
      throw error;
    } finally {
      restoreSvgStyles?.();
      void setViewport(originalViewport, { duration: 0 });
      setIsExporting(false);
    }
  }, [canvasName, canvasRef, getNodes, getNodesBounds, getViewport, isExporting, setViewport]);

  return { isExporting, exportPreview };
}
