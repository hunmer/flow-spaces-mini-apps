import Konva from 'konva';
import { EditorDocument, ExportOptions } from '../types/editor';

function mimeTypeForFormat(format: ExportOptions['format']): string {
  switch (format) {
    case 'jpg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'png':
    default:
      return 'image/png';
  }
}

/**
 * Exports the Konva document content layer cleanly without checkerboard,
 * crop overlays, or selection Transformer handles.
 */
export function exportStageDocument(
  contentLayer: Konva.Layer,
  doc: EditorDocument,
  options: ExportOptions
): string {
  const mimeType = mimeTypeForFormat(options.format);

  // Create an offscreen composite canvas matching exact document dimensions * scale
  const scale = options.scale || 1;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = Math.round(doc.width * scale);
  outCanvas.height = Math.round(doc.height * scale);
  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法初始化导出画布');
  }

  ctx.save();
  if (doc.cornerRadius > 0) {
    ctx.beginPath();
    ctx.roundRect(
      0,
      0,
      outCanvas.width,
      outCanvas.height,
      doc.cornerRadius * scale
    );
    ctx.clip();
  }

  // Fill background if opaque or exporting to JPG (which doesn't support alpha)
  if (doc.background !== 'transparent') {
    ctx.fillStyle = doc.background;
    ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  } else if (options.format === 'jpg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
  }

  // Render the Konva content layer at 1:1 document coordinates
  const stage = contentLayer.getStage();
  const prevScaleX = stage ? stage.scaleX() : 1;
  const prevScaleY = stage ? stage.scaleY() : 1;
  const prevX = stage ? stage.x() : 0;
  const prevY = stage ? stage.y() : 0;

  if (stage) {
    stage.scale({ x: 1, y: 1 });
    stage.position({ x: 0, y: 0 });
  }

  const layerCanvas = contentLayer.toCanvas({
    x: 0,
    y: 0,
    width: doc.width,
    height: doc.height,
    pixelRatio: scale,
  });

  if (stage) {
    stage.scale({ x: prevScaleX, y: prevScaleY });
    stage.position({ x: prevX, y: prevY });
    stage.batchDraw();
  }

  ctx.drawImage(layerCanvas, 0, 0, outCanvas.width, outCanvas.height);
  ctx.restore();

  return outCanvas.toDataURL(mimeType, options.quality);
}

export function triggerDataUrlDownload(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
