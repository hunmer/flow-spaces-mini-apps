import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAspectRatioToCrop,
  applyCropToSnapshot,
  applyResizeToSnapshot,
  calculateResizeDimensions,
  clampCropRect,
  flipSnapshot,
  rotateSnapshot90,
} from '../utils/geometry';
import {
  removeBackgroundFromImageData,
  removeColorFromImageData,
} from '../services/backgroundRemoval';
import { useEditorStore } from './editorStore';

test('Crop aspect ratio & bounds clamping keep rectangle inside canvas', () => {
  const clamped = clampCropRect(
    { left: 700, top: 500, width: 400, height: 300 },
    960,
    640,
    1
  );
  assert.equal(clamped.width, 400);
  assert.equal(clamped.height, 400);
  assert.equal(clamped.left, 560);
  assert.equal(clamped.top, 240);

  const preset169 = applyAspectRatioToCrop(
    {
      left: 0,
      top: 0,
      width: 960,
      height: 640,
      aspectPreset: 'free',
      straighten: 0,
      cornerRadius: 0,
    },
    '16:9',
    960,
    640
  );
  assert.equal(preset169.width, 960);
  assert.equal(preset169.height, 540);
  assert.equal(preset169.top, 50);
});

test('Apply crop shifts layers accurately and clamps corner radius', () => {
  const snap = applyCropToSnapshot(
    {
      width: 1000,
      height: 800,
      background: '#FFFFFF',
      cornerRadius: 0,
      layers: [
        {
          id: 's1',
          name: 'Rect',
          type: 'shape',
          shapeKind: 'rect',
          styleMode: 'filled',
          fill: '#2563EB',
          gradientStart: '#2563EB',
          gradientEnd: '#06B6D4',
          stroke: '#000',
          strokeWidth: 0,
          cornerRadius: 8,
          x: 250,
          y: 180,
          width: 100,
          height: 100,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          visible: true,
          locked: false,
        },
      ],
    },
    {
      left: 200,
      top: 100,
      width: 500,
      height: 400,
      aspectPreset: 'free',
      straighten: 0,
      cornerRadius: 300, // exceeds half of 400 -> clamped to 200
    }
  );

  assert.equal(snap.width, 500);
  assert.equal(snap.height, 400);
  assert.equal(snap.cornerRadius, 200);
  assert.equal(snap.layers[0].x, 50);
  assert.equal(snap.layers[0].y, 80);
});

test('Rotate 90 CW/CCW and Flip horizontal/vertical preserve exact geometry', () => {
  const base = {
    width: 800,
    height: 600,
    background: '#FFFFFF',
    cornerRadius: 0,
    layers: [
      {
        id: 't1',
        name: 'Title',
        type: 'text' as const,
        text: 'Hello',
        preset: 'heading' as const,
        fontFamily: 'sans-serif',
        fontSize: 36,
        fontStyle: 'bold' as const,
        fill: '#000',
        stroke: '#000',
        strokeWidth: 0,
        align: 'left' as const,
        letterSpacing: 0,
        x: 100,
        y: 150,
        width: 200,
        height: 50,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: 1,
        visible: true,
        locked: false,
      },
    ],
  };

  const cw = rotateSnapshot90(base, 'cw');
  assert.equal(cw.width, 600);
  assert.equal(cw.height, 800);
  assert.equal(cw.layers[0].x, 450); // 600 - 150
  assert.equal(cw.layers[0].y, 100);
  assert.equal(cw.layers[0].rotation, 90);

  // Rotating CCW back restores original coordinates and dimensions
  const restored = rotateSnapshot90(cw, 'ccw');
  assert.equal(restored.width, 800);
  assert.equal(restored.height, 600);
  assert.equal(restored.layers[0].x, 100);
  assert.equal(restored.layers[0].y, 150);
  assert.equal(restored.layers[0].rotation, 0);

  const flippedH = flipSnapshot(base, 'horizontal');
  assert.equal(flippedH.layers[0].x, 700);
  assert.equal(flippedH.layers[0].scaleX, -1);
});

test('Resize with locked aspect ratio scales canvas and layers proportionally', () => {
  const dims = calculateResizeDimensions('width', 500, 1000, 800, true);
  assert.equal(dims.width, 500);
  assert.equal(dims.height, 400);

  const resized = applyResizeToSnapshot(
    {
      width: 1000,
      height: 800,
      background: '#FFFFFF',
      cornerRadius: 20,
      layers: [
        {
          id: 's1',
          name: 'Circle',
          type: 'shape',
          shapeKind: 'circle',
          styleMode: 'filled',
          fill: '#2563EB',
          gradientStart: '#2563EB',
          gradientEnd: '#06B6D4',
          stroke: '#000',
          strokeWidth: 4,
          cornerRadius: 0,
          x: 200,
          y: 160,
          width: 300,
          height: 300,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          visible: true,
          locked: false,
        },
      ],
    },
    500,
    400,
    true
  );

  assert.equal(resized.width, 500);
  assert.equal(resized.height, 400);
  assert.equal(resized.cornerRadius, 10);
  assert.equal(resized.layers[0].x, 100);
  assert.equal(resized.layers[0].y, 80);
  assert.equal(resized.layers[0].width, 150);
});

test('Background removal removes studio backdrop while preserving foreground and enclosed interior', () => {
  const w = 32;
  const h = 32;
  const pixels = new Uint8ClampedArray(w * h * 4);

  // Fill entire image with light gray studio backdrop (235, 238, 242)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      pixels[i] = 235;
      pixels[i + 1] = 238;
      pixels[i + 2] = 242;
      pixels[i + 3] = 255;

      // Foreground terracotta square [8..23, 8..23]
      if (x >= 8 && x <= 23 && y >= 8 && y <= 23) {
        pixels[i] = 210;
        pixels[i + 1] = 85;
        pixels[i + 2] = 45;
      }

      // Enclosed light highlight inside foreground [14..17, 14..17] matching background color!
      // Flood-fill barrier must NOT punch holes inside the enclosed subject!
      if (x >= 14 && x <= 17 && y >= 14 && y <= 17) {
        pixels[i] = 235;
        pixels[i + 1] = 238;
        pixels[i + 2] = 242;
      }
    }
  }

  const out = removeBackgroundFromImageData(pixels, w, h, { tolerance: 38, feather: 1 });

  // Outer corner (1, 1) must be completely transparent
  assert.equal(out[(1 * w + 1) * 4 + 3], 0);
  // Foreground body (11, 11) must remain fully opaque
  assert.equal(out[(11 * w + 11) * 4 + 3], 255);
  // Small 4x4 enclosed interior highlight (15, 15) must ALSO remain fully opaque!
  assert.equal(out[(15 * w + 15) * 4 + 3], 255);

  // Now verify a larger 8x8 = 64px enclosed handle-loop aperture IS cleanly made transparent!
  const handleImg = new Uint8ClampedArray(pixels);
  for (let y = 11; y <= 18; y++) {
    for (let x = 11; x <= 18; x++) {
      const i = (y * w + x) * 4;
      handleImg[i] = 235;
      handleImg[i + 1] = 238;
      handleImg[i + 2] = 242;
      handleImg[i + 3] = 255;
    }
  }
  const handleOut = removeBackgroundFromImageData(handleImg, w, h, {
    tolerance: 38,
    feather: 0,
  });
  assert.equal(handleOut[(14 * w + 14) * 4 + 3], 0);
  assert.equal(handleOut[(9 * w + 9) * 4 + 3], 255);
});

test('Multi-tab store preserves state across tabs, supports undo/redo, layer order, and clipboard', () => {
  const store = useEditorStore.getState();

  const tab1 = store.createBlankDocument('设计稿A.png', 1000, 700, '#FFFFFF');
  store.addShapeLayer('rect');
  store.addTextLayer('heading');

  const tab2 = store.createBlankDocument('设计稿B.png', 800, 800, 'transparent');
  store.addShapeLayer('circle');

  // Verify Tab 2 has 1 layer
  let current = useEditorStore.getState();
  const doc2 = current.documents.find((d) => d.id === tab2)!;
  assert.equal(doc2.layers.length, 1);

  // Switch back to Tab 1 -> verify 2 layers intact without state loss
  store.setActiveDoc(tab1);
  current = useEditorStore.getState();
  let doc1 = current.documents.find((d) => d.id === tab1)!;
  assert.equal(doc1.layers.length, 2);
  assert.equal(doc1.layers[0].type, 'shape');
  assert.equal(doc1.layers[1].type, 'text');

  // Reorder layer 0 up -> becomes top layer (index 1)
  store.moveLayerStep(doc1.layers[0].id, 'up');
  doc1 = useEditorStore.getState().documents.find((d) => d.id === tab1)!;
  assert.equal(doc1.layers[1].type, 'shape');

  // Undo restores previous layer order
  store.undo();
  doc1 = useEditorStore.getState().documents.find((d) => d.id === tab1)!;
  assert.equal(doc1.layers[1].type, 'text');

  // Redo re-applies reorder
  store.redo();
  doc1 = useEditorStore.getState().documents.find((d) => d.id === tab1)!;
  assert.equal(doc1.layers[1].type, 'shape');

  // Copy & Paste selected layer
  store.selectLayer(doc1.layers[1].id);
  store.copySelectedLayer();
  store.pasteLayer();
  doc1 = useEditorStore.getState().documents.find((d) => d.id === tab1)!;
  assert.equal(doc1.layers.length, 3);
});

test('Color-pick chroma-key cutout removes default green screen (#00FF00) while preserving foreground', () => {
  const w = 24;
  const h = 24;
  const pixels = new Uint8ClampedArray(w * h * 4);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      // Green screen backdrop with studio lighting gradient (#00FF20 -> #00D824)
      pixels[i] = 0;
      pixels[i + 1] = x < 12 ? 255 : 216;
      pixels[i + 2] = 34;
      pixels[i + 3] = 255;

      // Enclosed green gap inside subject [10..13, 10..13] (e.g. between arm & body on green screen)
      // Chroma-key must remove BOTH outer green screen AND interior green gaps!
      if (x >= 6 && x <= 17 && y >= 6 && y <= 17 && !(x >= 10 && x <= 13 && y >= 10 && y <= 13)) {
        // Warm brass / slate foreground subject
        pixels[i] = 220;
        pixels[i + 1] = 145;
        pixels[i + 2] = 38;
      }
    }
  }

  const keyed = removeColorFromImageData(pixels, w, h, '#00FF00', {
    tolerance: 42,
    feather: 0,
  });

  // Outer green screen pixel (1, 1) -> alpha = 0
  assert.equal(keyed[(1 * w + 1) * 4 + 3], 0);
  // Shaded green screen pixel (22, 22) -> alpha = 0
  assert.equal(keyed[(22 * w + 22) * 4 + 3], 0);
  // Interior green screen gap (11, 11) -> alpha = 0
  assert.equal(keyed[(11 * w + 11) * 4 + 3], 0);
  // Foreground brass subject (8, 8) -> alpha = 255
  assert.equal(keyed[(8 * w + 8) * 4 + 3], 255);
});

test('Blank PaintLayer supports creation, isolated brush & eraser strokes, clear, and undo/redo', () => {
  const store = useEditorStore.getState();
  assert.equal(store.cutoutMode, 'color');
  assert.equal(store.cutoutKeyColor, '#00FF00');

  const docId = store.openImageAsDocument(
    '测试底图.png',
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    640,
    480
  );

  // Create a new blank layer above the background image
  const blankId = store.addBlankLayer();
  assert.ok(blankId);

  let doc = useEditorStore.getState().documents.find((d) => d.id === docId)!;
  assert.equal(doc.layers.length, 2);
  assert.equal(doc.selectedLayerId, blankId);
  assert.equal(doc.layers[1].type, 'paint');
  assert.equal(doc.layers[1].name, '空白图层 1');

  // Draw a pencil stroke and an eraser stroke while blank layer is selected ->
  // strokes stay inside the blank PaintLayer rather than creating extra top-level layers
  store.setBrushSettings({ brushKind: 'pencil', brushColor: '#EF4444', brushSize: 8 });
  const strokeToken1 = store.startDrawStroke(100, 120);
  assert.ok(strokeToken1?.startsWith(`paint:${blankId}:`));
  store.appendDrawStrokePoint(strokeToken1!, 180, 160);
  store.finishDrawStroke();

  store.setBrushSettings({ brushKind: 'eraser', brushSize: 16 });
  const strokeToken2 = store.startDrawStroke(140, 140);
  store.appendDrawStrokePoint(strokeToken2!, 150, 150);
  store.finishDrawStroke();

  doc = useEditorStore.getState().documents.find((d) => d.id === docId)!;
  assert.equal(doc.layers.length, 2);
  const paintLayer = doc.layers[1];
  assert.equal(paintLayer.type, 'paint');
  if (paintLayer.type === 'paint') {
    assert.equal(paintLayer.strokes.length, 2);
    assert.equal(paintLayer.strokes[0].brushKind, 'pencil');
    assert.equal(paintLayer.strokes[1].brushKind, 'eraser');
  }

  // Clear strokes and undo restores them
  store.clearPaintLayer(blankId!);
  doc = useEditorStore.getState().documents.find((d) => d.id === docId)!;
  if (doc.layers[1].type === 'paint') {
    assert.equal(doc.layers[1].strokes.length, 0);
  }

  store.undo();
  doc = useEditorStore.getState().documents.find((d) => d.id === docId)!;
  if (doc.layers[1].type === 'paint') {
    assert.equal(doc.layers[1].strokes.length, 2);
  }
});
