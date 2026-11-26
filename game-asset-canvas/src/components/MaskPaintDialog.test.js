import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const source = fs.readFileSync(new URL('./MaskPaintDialog.jsx', import.meta.url), 'utf8');
const appSource = fs.readFileSync(new URL('../vendor/litecanvas/src/components/MaskPaintApp.tsx', import.meta.url), 'utf8');
const bridgeSource = fs.readFileSync(new URL('../vendor/litecanvas/src/services/maskBridge.ts', import.meta.url), 'utf8');
const mainSource = fs.readFileSync(new URL('../vendor/litecanvas/src/main.tsx', import.meta.url), 'utf8');

test('binary mask mode preserves the input mask and locks painting to white (litecanvas)', () => {
  assert.match(appSource, /mode === 'binary-mask'/);
  assert.match(appSource, /includeSource: modeRef\.current === 'binary-mask'/);
  assert.match(appSource, /if \(includeSource && entry\.img\) ctx\.drawImage/);
  assert.match(appSource, /setColor\('#ffffff'\)/);
});

test('mask mode is mounted instead of the full editor when mode=mask is requested', () => {
  assert.match(mainSource, /isMaskMode\(\)/);
  assert.match(mainSource, /MaskPaintApp/);
});

test('host dialog loads the litecanvas mask iframe and mirrors the bridge protocol', () => {
  assert.match(source, /vendor\/litecanvas\/dist\/index\.html\?mode=mask/);
  assert.match(source, /'litecanvas:mask-ready'/);
  assert.match(source, /'litecanvas:mask-load'/);
  assert.match(source, /'litecanvas:mask-change'/);
  assert.match(source, /'litecanvas:mask-export'/);
  assert.match(source, /'litecanvas:mask-exported'/);
  assert.match(bridgeSource, /'litecanvas:mask-ready'/);
  assert.match(bridgeSource, /'litecanvas:mask-load'/);
  assert.match(bridgeSource, /'litecanvas:mask-change'/);
  assert.match(bridgeSource, /'litecanvas:mask-export'/);
  assert.match(bridgeSource, /'litecanvas:mask-exported'/);
});

test('host dialog keeps snapshot persistence and export contract', () => {
  assert.match(source, /inputSignature: inputSignature\(inputs\)/);
  assert.match(source, /onDataChangeRef\.current/);
  assert.match(source, /await onSaveRef\.current\?\.\(urls\)/);
  assert.match(source, /onClose\?\.\(\); \/\/ 导出成功后关闭对话框/);
});
