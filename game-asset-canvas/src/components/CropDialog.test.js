import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const source = fs.readFileSync(new URL('./CropDialog.jsx', import.meta.url), 'utf8');
const appSource = fs.readFileSync(new URL('../vendor/litecanvas/src/components/CropApp.tsx', import.meta.url), 'utf8');
const bridgeSource = fs.readFileSync(new URL('../vendor/litecanvas/src/services/cropBridge.ts', import.meta.url), 'utf8');
const mainSource = fs.readFileSync(new URL('../vendor/litecanvas/src/main.tsx', import.meta.url), 'utf8');

test('crop app keeps the original selection interactions (ratio lock, min pct, overlay mask)', () => {
  assert.match(appSource, /RATIO_OPTIONS/);
  assert.match(appSource, /'free', '1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3'/);
  assert.match(appSource, /const MIN_PCT = 2/);
  assert.match(appSource, /function fitLockedRect/);
  assert.match(appSource, /boxShadow: '0 0 0 9999px rgba\(0,0,0,0\.55\)'/);
  // 监听闭包捕获首帧：onApplyRequest 必须经 ref 镜像读最新选区（曾因此报「裁切图片未加载」）
  assert.match(appSource, /imgRef\.current/);
  assert.match(appSource, /rect: rectRef\.current/);
  assert.match(appSource, /imgW: naturalRef\.current\.w/);
  assert.match(appSource, /ratio: ratioRef\.current/);
});

test('crop mode is mounted instead of the full editor when mode=crop is requested', () => {
  assert.match(mainSource, /isCropMode\(\)/);
  assert.match(mainSource, /CropApp/);
});

test('host dialog loads the litecanvas crop iframe and mirrors the bridge protocol', () => {
  assert.match(source, /vendor\/litecanvas\/dist\/index\.html\?mode=crop/);
  assert.match(source, /'litecanvas:crop-ready'/);
  assert.match(source, /'litecanvas:crop-load'/);
  assert.match(source, /'litecanvas:crop-apply'/);
  assert.match(source, /'litecanvas:crop-applied'/);
  assert.match(bridgeSource, /'litecanvas:crop-ready'/);
  assert.match(bridgeSource, /'litecanvas:crop-load'/);
  assert.match(bridgeSource, /'litecanvas:crop-apply'/);
  assert.match(bridgeSource, /'litecanvas:crop-applied'/);
});

test('host dialog keeps the onRun execution contract (custom pct rect, round2, close after run)', () => {
  assert.match(source, /mode: 'custom'/);
  assert.match(source, /x: round2\(rect\.x\)/);
  assert.match(source, /await onRunRef\.current\?\.\(/);
  assert.match(source, /onCloseRef\.current\?\.\(\); \/\/ 裁切成功后关闭对话框（与原 handleSubmit 一致）/);
});
