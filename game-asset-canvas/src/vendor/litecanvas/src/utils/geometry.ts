import {
  CropAspectPreset,
  CropState,
  EditorLayer,
  HistorySnapshot,
} from '../types/editor';

export function parseAspectPreset(preset: CropAspectPreset): number | null {
  switch (preset) {
    case '1:1':
      return 1;
    case '4:3':
      return 4 / 3;
    case '3:2':
      return 3 / 2;
    case '16:9':
      return 16 / 9;
    case '9:16':
      return 9 / 16;
    case '3:4':
      return 3 / 4;
    case 'free':
    default:
      return null;
  }
}

export function clampCropRect(
  rect: { left: number; top: number; width: number; height: number },
  docWidth: number,
  docHeight: number,
  aspectRatio: number | null = null
): { left: number; top: number; width: number; height: number } {
  const minSize = 16;
  const safeDocW = Math.max(minSize, Math.round(docWidth));
  const safeDocH = Math.max(minSize, Math.round(docHeight));

  let width = Math.max(minSize, Math.min(safeDocW, Math.round(rect.width)));
  let height = Math.max(minSize, Math.min(safeDocH, Math.round(rect.height)));

  if (aspectRatio && aspectRatio > 0) {
    height = Math.round(width / aspectRatio);
    if (height > safeDocH) {
      height = safeDocH;
      width = Math.round(height * aspectRatio);
    }
    if (width < minSize) {
      width = minSize;
      height = Math.min(safeDocH, Math.max(minSize, Math.round(width / aspectRatio)));
    }
    if (height < minSize) {
      height = minSize;
      width = Math.min(safeDocW, Math.max(minSize, Math.round(height * aspectRatio)));
    }
  }

  const left = Math.max(0, Math.min(safeDocW - width, Math.round(rect.left)));
  const top = Math.max(0, Math.min(safeDocH - height, Math.round(rect.top)));

  return { left, top, width, height };
}

export function applyAspectRatioToCrop(
  current: CropState,
  preset: CropAspectPreset,
  docWidth: number,
  docHeight: number
): CropState {
  const ratio = parseAspectPreset(preset);
  if (!ratio) {
    return { ...current, aspectPreset: preset };
  }

  const paddingFactor = 1;
  let targetW = docWidth * paddingFactor;
  let targetH = targetW / ratio;
  if (targetH > docHeight * paddingFactor) {
    targetH = docHeight * paddingFactor;
    targetW = targetH * ratio;
  }

  const width = Math.max(16, Math.round(targetW));
  const height = Math.max(16, Math.round(targetH));
  const left = Math.max(0, Math.round((docWidth - width) / 2));
  const top = Math.max(0, Math.round((docHeight - height) / 2));

  return {
    ...current,
    aspectPreset: preset,
    left,
    top,
    width,
    height,
  };
}

export function calculateResizeDimensions(
  changedAxis: 'width' | 'height',
  newValue: number,
  currentWidth: number,
  currentHeight: number,
  lockAspect: boolean
): { width: number; height: number } {
  const clamped = Math.max(16, Math.min(8192, Math.round(newValue || 16)));
  if (!lockAspect || currentWidth <= 0 || currentHeight <= 0) {
    return changedAxis === 'width'
      ? { width: clamped, height: currentHeight }
      : { width: currentWidth, height: clamped };
  }

  const ratio = currentWidth / currentHeight;
  if (changedAxis === 'width') {
    return {
      width: clamped,
      height: Math.max(16, Math.min(8192, Math.round(clamped / ratio))),
    };
  }
  return {
    width: Math.max(16, Math.min(8192, Math.round(clamped * ratio))),
    height: clamped,
  };
}

function rotatePointAroundOrigin(
  x: number,
  y: number,
  cx: number,
  cy: number,
  angleDeg: number
): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x - cx;
  const dy = y - cy;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

/**
 * Applies crop, straighten rotation, and cornerRadius to a document snapshot.
 * Keeps all vector & image layers non-destructively editable.
 */
export function applyCropToSnapshot(
  snapshot: HistorySnapshot,
  crop: CropState
): HistorySnapshot {
  const validRect = clampCropRect(crop, snapshot.width, snapshot.height, null);
  const cropCenterX = validRect.left + validRect.width / 2;
  const cropCenterY = validRect.top + validRect.height / 2;
  const straightenDeg = crop.straighten || 0;

  const updatedLayers: EditorLayer[] = snapshot.layers.map((layer) => {
    let nextX = layer.x;
    let nextY = layer.y;
    let nextRotation = layer.rotation;

    if (Math.abs(straightenDeg) > 0.001) {
      const rotatedPos = rotatePointAroundOrigin(
        nextX,
        nextY,
        cropCenterX,
        cropCenterY,
        straightenDeg
      );
      nextX = rotatedPos.x;
      nextY = rotatedPos.y;
      nextRotation = (nextRotation + straightenDeg) % 360;
    }

    return {
      ...layer,
      x: Math.round((nextX - validRect.left) * 100) / 100,
      y: Math.round((nextY - validRect.top) * 100) / 100,
      rotation: Math.round(nextRotation * 100) / 100,
    };
  });

  const maxAllowedRadius = Math.floor(Math.min(validRect.width, validRect.height) / 2);

  return {
    width: validRect.width,
    height: validRect.height,
    background: snapshot.background,
    cornerRadius: Math.max(0, Math.min(maxAllowedRadius, Math.round(crop.cornerRadius))),
    layers: updatedLayers,
  };
}

/**
 * Rotates an entire document 90 degrees CW (+90) or CCW (-90),
 * swapping canvas width & height and transforming layer coordinates cleanly.
 */
export function rotateSnapshot90(
  snapshot: HistorySnapshot,
  direction: 'cw' | 'ccw'
): HistorySnapshot {
  const oldW = snapshot.width;
  const oldH = snapshot.height;
  const newW = oldH;
  const newH = oldW;
  const deltaRot = direction === 'cw' ? 90 : -90;

  const updatedLayers: EditorLayer[] = snapshot.layers.map((layer) => {
    // In Konva, top-left anchored nodes rotate around their (x, y) origin.
    // Rotating the canvas around center maps point (x, y) in [0..oldW, 0..oldH]
    // CW:  (x, y) -> (oldH - y, x)
    // CCW: (x, y) -> (y, oldW - x)
    const nextX = direction === 'cw' ? oldH - layer.y : layer.y;
    const nextY = direction === 'cw' ? layer.x : oldW - layer.x;
    const nextRotation = (((layer.rotation + deltaRot) % 360) + 360) % 360;

    return {
      ...layer,
      x: Math.round(nextX * 100) / 100,
      y: Math.round(nextY * 100) / 100,
      rotation: nextRotation,
    };
  });

  return {
    ...snapshot,
    width: newW,
    height: newH,
    layers: updatedLayers,
  };
}

/**
 * Flips an entire document horizontally or vertically.
 */
export function flipSnapshot(
  snapshot: HistorySnapshot,
  axis: 'horizontal' | 'vertical'
): HistorySnapshot {
  const docW = snapshot.width;
  const docH = snapshot.height;

  const updatedLayers: EditorLayer[] = snapshot.layers.map((layer) => {
    if (axis === 'horizontal') {
      // Mirror X origin across docW and invert scaleX & rotation
      const rad = (layer.rotation * Math.PI) / 180;
      const nextX = docW - layer.x;
      const nextRot = (-layer.rotation % 360 + 360) % 360;
      void rad;
      return {
        ...layer,
        x: Math.round(nextX * 100) / 100,
        scaleX: -layer.scaleX,
        rotation: nextRot,
      };
    } else {
      const nextY = docH - layer.y;
      const nextRot = (-layer.rotation % 360 + 360) % 360;
      return {
        ...layer,
        y: Math.round(nextY * 100) / 100,
        scaleY: -layer.scaleY,
        rotation: nextRot,
      };
    }
  });

  return {
    ...snapshot,
    layers: updatedLayers,
  };
}

/**
 * Resizes document canvas and proportionally scales all layers.
 */
export function applyResizeToSnapshot(
  snapshot: HistorySnapshot,
  targetWidth: number,
  targetHeight: number,
  scaleContent: boolean = true
): HistorySnapshot {
  const newW = Math.max(16, Math.min(8192, Math.round(targetWidth)));
  const newH = Math.max(16, Math.min(8192, Math.round(targetHeight)));

  if (!scaleContent || snapshot.width <= 0 || snapshot.height <= 0) {
    return {
      ...snapshot,
      width: newW,
      height: newH,
    };
  }

  const ratioX = newW / snapshot.width;
  const ratioY = newH / snapshot.height;
  const uniformRatio = (ratioX + ratioY) / 2;

  const updatedLayers: EditorLayer[] = snapshot.layers.map((layer) => {
    if (layer.type === 'draw') {
      return {
        ...layer,
        x: layer.x * ratioX,
        y: layer.y * ratioY,
        points: layer.points.map((val, idx) => (idx % 2 === 0 ? val * ratioX : val * ratioY)),
        strokeWidth: Math.max(1, layer.strokeWidth * uniformRatio),
      };
    }
    if (layer.type === 'paint') {
      return {
        ...layer,
        x: layer.x * ratioX,
        y: layer.y * ratioY,
        width: Math.max(8, Math.round(layer.width * ratioX)),
        height: Math.max(8, Math.round(layer.height * ratioY)),
        strokes: layer.strokes.map((st) => ({
          ...st,
          points: st.points.map((val, idx) =>
            idx % 2 === 0 ? val * ratioX : val * ratioY
          ),
          strokeWidth: Math.max(1, st.strokeWidth * uniformRatio),
        })),
      };
    }
    if (layer.type === 'text') {
      return {
        ...layer,
        x: layer.x * ratioX,
        y: layer.y * ratioY,
        width: layer.width * ratioX,
        height: layer.height * ratioY,
        fontSize: Math.max(8, Math.round(layer.fontSize * uniformRatio)),
        strokeWidth: layer.strokeWidth * uniformRatio,
      };
    }
    if (layer.type === 'shape') {
      return {
        ...layer,
        x: layer.x * ratioX,
        y: layer.y * ratioY,
        width: layer.width * ratioX,
        height: layer.height * ratioY,
        strokeWidth: layer.strokeWidth * uniformRatio,
        cornerRadius: layer.cornerRadius * uniformRatio,
      };
    }
    return {
      ...layer,
      x: layer.x * ratioX,
      y: layer.y * ratioY,
      width: layer.width * ratioX,
      height: layer.height * ratioY,
    };
  });

  return {
    ...snapshot,
    width: newW,
    height: newH,
    cornerRadius: Math.round(snapshot.cornerRadius * uniformRatio),
    layers: updatedLayers,
  };
}

export function clampZoom(zoom: number): number {
  return Math.max(0.1, Math.min(5, Math.round(zoom * 1000) / 1000));
}

export function calculateFitZoom(
  docWidth: number,
  docHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  padding: number = 64
): { zoom: number; panX: number; panY: number } {
  const availW = Math.max(120, viewportWidth - padding * 2);
  const availH = Math.max(120, viewportHeight - padding * 2);
  const rawZoom = Math.min(availW / Math.max(1, docWidth), availH / Math.max(1, docHeight), 1.5);
  const zoom = clampZoom(rawZoom);
  const panX = Math.round((viewportWidth - docWidth * zoom) / 2);
  const panY = Math.round((viewportHeight - docHeight * zoom) / 2);
  return { zoom, panX, panY };
}
