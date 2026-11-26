import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTargetTimestamps,
  clampRange,
  estimateFrameCount,
  formatTimecode,
  parseTimecode,
} from './timecode';
import {
  computeSimilarity,
  detectDuplicateFrames,
  detectJumpFrames,
  detectLoopTail,
  selectEveryNthIndices,
} from './similarity';
import {
  applyPixelAdjustments,
  buildApngFromPngBuffers,
  buildBrightnessContrastLut,
  buildLevelsLut,
  calculateSpriteLayout,
} from './imageProcessing';
import { DEFAULT_EDIT_PARAMS } from '../types/FrameStudio';

test('timecode formatting and parsing round-trips accurately', () => {
  assert.equal(formatTimecode(0), '00:00.00');
  assert.equal(formatTimecode(30.02), '00:30.02');
  assert.equal(formatTimecode(125.5), '02:05.50');
  assert.equal(parseTimecode('00:30.02'), 30.02);
  assert.equal(parseTimecode('02:05.50'), 125.5);
  assert.equal(parseTimecode('invalid'), null);
});

test('range clamping and frame count estimation match PRD formula', () => {
  assert.deepEqual(clampRange(-5, 100, 30), { start: 0, end: 30 });
  assert.deepEqual(clampRange(20, 10, 30), { start: 20, end: 20 });
  assert.equal(estimateFrameCount(0, 1.5, 20), 30);
  assert.equal(estimateFrameCount(1, 2.01, 10), 11);
  const stamps = buildTargetTimestamps(0, 0.5, 10);
  assert.equal(stamps.length, 5);
  assert.equal(stamps[0], 0);
  assert.equal(stamps[4], 0.4);
});

test('similarity detection finds exact duplicates, scene jumps, auto-relaxes, and detects loop tail', () => {
  const frameA = new Uint8Array(100).fill(40);
  const frameA2 = new Uint8Array(100).fill(41); // near-identical
  const frameMid = new Uint8Array(100).fill(110);
  const frameJump = new Uint8Array(100).fill(230); // sharp cut

  assert.equal(computeSimilarity(frameA, frameA), 100);
  assert.equal(computeSimilarity(frameA, frameA2), 100);
  assert.equal(computeSimilarity(frameA, frameJump), 0);

  const sequence = [frameA, frameA, frameMid, frameJump, frameA, frameMid];

  // Duplicate detection at threshold 100 hits index 1
  const dup = detectDuplicateFrames(sequence, 100);
  assert.deepEqual(dup.indices, [1]);
  assert.equal(dup.adjusted, false);

  // Jump detection at threshold 90 (cutoff <= 10) hits indices 2, 3, 4, 5
  const jumps = detectJumpFrames(sequence, 90);
  assert.ok(jumps.indices.includes(3));
  assert.equal(jumps.adjusted, false);

  // Loop detection finds index 4 (matches frame 0) and marks [4, 5] as redundant tail
  const loop = detectLoopTail(sequence, 95);
  assert.equal(loop.loopIndex, 4);
  assert.deepEqual(loop.indices, [4, 5]);
  assert.equal(loop.adjusted, false);

  // Auto-relaxation when threshold is too strict on gradual sequence
  const gradual = [
    new Uint8Array(100).map((_, i) => (i < 50 ? 20 : 200)),
    new Uint8Array(100).map((_, i) => (i < 60 ? 20 : 200)),
    new Uint8Array(100).map((_, i) => (i < 70 ? 20 : 200)),
  ];
  const autoDup = detectDuplicateFrames(gradual, 100);
  assert.equal(autoDup.adjusted, true);
  assert.ok(autoDup.indices.length > 0);
  assert.ok(autoDup.threshold < 100);

  // Loop detection prefers exact 100% match over high partial neighbor even when threshold is relaxed
  const nearFirst = new Uint8Array(100).fill(40);
  nearFirst[0] = 200;
  nearFirst[1] = 200; // 98% similar to frameA
  const loopPrecise = detectLoopTail([frameA, frameMid, nearFirst, frameJump, frameA, frameMid], 95);
  assert.equal(loopPrecise.loopIndex, 4);
  assert.deepEqual(loopPrecise.indices, [4, 5]);

  // Decimation keeps 1 every N frames
  assert.deepEqual(selectEveryNthIndices(10, 3), [0, 3, 6, 9]);
});

test('image processing LUTs, chroma key, and sprite sheet layout compute accurately', () => {
  const neutralLut = buildBrightnessContrastLut(0, 0);
  assert.equal(neutralLut[0], 0);
  assert.equal(neutralLut[128], 128);
  assert.equal(neutralLut[255], 255);

  const brightLut = buildBrightnessContrastLut(50, 0);
  assert.ok(brightLut[128] > 180);

  const levels = buildLevelsLut(50, 200, 1, 0, 255);
  assert.equal(levels[40], 0);
  assert.equal(levels[210], 255);

  // Chroma key removes green pixels and keeps blue pixels opaque
  const pixels = new Uint8ClampedArray([
    16, 185, 129, 255, // key color #10b981
    37, 99, 235, 255, // cobalt blue
  ]);
  applyPixelAdjustments(pixels, 2, 1, {
    ...DEFAULT_EDIT_PARAMS,
    chromaEnabled: true,
    chromaColor: '#10b981',
    chromaTolerance: 25,
  });
  assert.equal(pixels[3], 0);
  assert.equal(pixels[7], 255);

  const layout = calculateSpriteLayout(10, 100, 80, 4, 5);
  assert.equal(layout.columns, 4);
  assert.equal(layout.rows, 3);
  assert.equal(layout.totalWidth, 4 * 100 + 3 * 5);
  assert.equal(layout.totalHeight, 3 * 80 + 2 * 5);
  assert.deepEqual(layout.positions[5], { x: 105, y: 85 });
});

test('APNG builder produces valid PNG signature, acTL, fcTL, IDAT, fdAT, and IEND chunks', () => {
  // Build two minimal synthetic valid PNG-like buffers with IHDR + IDAT + IEND
  const makeFakePng = (w: number, h: number, payloadByte: number): Uint8Array => {
    const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const ihdrData = new Uint8Array(13);
    const v = new DataView(ihdrData.buffer);
    v.setUint32(0, w, false);
    v.setUint32(4, h, false);
    ihdrData[8] = 8;
    ihdrData[9] = 6;
    const makeChunk = (type: string, data: Uint8Array) => {
      const buf = new Uint8Array(12 + data.length);
      new DataView(buf.buffer).setUint32(0, data.length, false);
      for (let i = 0; i < 4; i++) buf[4 + i] = type.charCodeAt(i);
      buf.set(data, 8);
      return buf;
    };
    const c1 = makeChunk('IHDR', ihdrData);
    const c2 = makeChunk('IDAT', new Uint8Array([payloadByte, payloadByte + 1]));
    const c3 = makeChunk('IEND', new Uint8Array(0));
    const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
    out.set(sig, 0);
    out.set(c1, sig.length);
    out.set(c2, sig.length + c1.length);
    out.set(c3, sig.length + c1.length + c2.length);
    return out;
  };

  const apng = buildApngFromPngBuffers([makeFakePng(32, 32, 1), makeFakePng(32, 32, 2)], 20);
  // Check PNG signature
  assert.deepEqual(Array.from(apng.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  const text = new TextDecoder('latin1').decode(apng);
  assert.ok(text.includes('IHDR'));
  assert.ok(text.includes('acTL'));
  assert.ok(text.includes('fcTL'));
  assert.ok(text.includes('IDAT'));
  assert.ok(text.includes('fdAT'));
  assert.ok(text.includes('IEND'));
});
