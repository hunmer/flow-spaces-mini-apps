import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { findFreePositions } from '../utils/layout.js';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const hookSource = read('../hooks/useImportImagesPicker.js');
const menuSource = read('./canvas/CanvasContextMenu.jsx');
const toolbarSource = read('./Toolbar.jsx');
const canvasSource = read('./Canvas.jsx');
const imageOutputsSource = read('../hooks/useImageOutputs.js');

test('右键菜单与工具栏复用同一个导入图片逻辑（useImportImagesPicker）', () => {
  // hook 自身：隐藏的多选图片 input，选完把文件与落点一起交给 onImportImages
  assert.match(hookSource, /export default function useImportImagesPicker\(onImportImages\)/);
  assert.match(hookSource, /if \(importing \|\| !onImportImages\) return;/);
  assert.match(hookSource, /accept:\s*'image\/\*'/);
  assert.match(hookSource, /multiple:\s*true/);
  assert.match(hookSource, /className:\s*'hidden'/);
  assert.match(hookSource, /await onImportImages\(files, position\)/);

  for (const [name, source] of [['右键菜单', menuSource], ['工具栏', toolbarSource]]) {
    // hook 是 export default，必须默认导入；写成 import { useImportImagesPicker } 会取到 undefined，运行时报 "is not a function"
    assert.match(source, /import useImportImagesPicker from '/, `${name} 应默认导入 useImportImagesPicker`);
    assert.doesNotMatch(source, /import \{[^}]*useImportImagesPicker[^}]*\} from/, `${name} 不能具名导入默认导出的 useImportImagesPicker`);
    assert.match(source, /useImportImagesPicker\(onImportImages\)/, `${name} 应通过 hook 接入导入逻辑`);
    assert.match(source, /<input \{\.\.\.importImagesPicker\.inputProps\} \/>/, `${name} 应渲染 hook 提供的隐藏 input`);
    // 直接把 pick 当 onClick 会把 click event 当成 position 传入，必须用箭头函数包装
    assert.doesNotMatch(source, /onClick=\{importImagesPicker\.pick\}/, `${name} 不能把 pick 直接当 onClick`);
  }
  // 工具栏原先内联的那套 input/state 已移除，避免两套导入逻辑并存
  assert.doesNotMatch(toolbarSource, /importImagesInputRef|setImportingImages|handleImportImagesPick/);
});

test('右键菜单「导入」只在空白处菜单出现，并带上右键位置', () => {
  const imageBranchStart = menuSource.indexOf('showImageMenu ? (');
  const importStart = menuSource.indexOf('{!showImageMenu && (');
  const importEnd = menuSource.indexOf('</ContextMenuContent>', importStart);
  assert.ok(imageBranchStart >= 0 && importStart > imageBranchStart && importEnd > importStart, '应有仅空白处菜单显示的导入项');

  const importBlock = menuSource.slice(importStart, importEnd);
  assert.match(importBlock, /<ContextMenuItem/);
  assert.match(importBlock, /importImagesPicker\.pick\(contextMenuPosition\)/);
  assert.match(importBlock, /'导入'/);
  // 先关菜单，再打开文件对话框
  assert.ok(
    importBlock.indexOf('setOpen(false)') !== -1
      && importBlock.indexOf('setOpen(false)') < importBlock.indexOf('importImagesPicker.pick('),
    '应先关闭菜单再触发文件选择',
  );

  // 右键图片的操作菜单不显示「导入」
  const imageBranch = menuSource.slice(imageBranchStart, importStart);
  assert.doesNotMatch(imageBranch, /导入/);
});

test('工具栏入口不传位置（沿用默认的找空位排布）', () => {
  assert.match(toolbarSource, /onClick=\{\(\) => importImagesPicker\.pick\(\)\}/);
});

test('Canvas 把右键位置透传给导入并落到建节点', () => {
  assert.match(canvasSource, /const handleImportImages = useCallback\(async \(files, position = null\) =>/);
  assert.match(canvasSource, /addImageNodesFromUrls\(urls, \{ source: 'import', position: position \|\| undefined \}\)/);
  assert.match(
    canvasSource,
    /const importImages = useCallback\(\s*\(files, position = null\) => runCanvasOperation\(\(\) => handleImportImages\(files, position\)\),/,
  );
  // 工具栏与右键菜单两个入口共用同一个导入回调，且没有别的写法
  assert.equal((canvasSource.match(/onImportImages:/g) || []).length, 2, '应只有工具栏与右键菜单两个入口');
  assert.equal((canvasSource.match(/onImportImages: importImages,/g) || []).length, 2, '两个入口应使用同一个导入回调');

  // 右键菜单拿到的是最近一次右键处的画布坐标
  const ctxStart = canvasSource.indexOf('canvasContextMenuProps={{');
  const ctxEnd = canvasSource.indexOf('imageSelectionMenuProps,', ctxStart);
  assert.ok(ctxStart >= 0 && ctxEnd > ctxStart, '应有 canvasContextMenuProps');
  const ctxBlock = canvasSource.slice(ctxStart, ctxEnd);
  assert.match(ctxBlock, /onImportImages: importImages,/);
  assert.match(
    ctxBlock,
    /contextMenuPosition: contextMenu\s*\?\s*\{ x: contextMenu\.flowX, y: contextMenu\.flowY \}\s*:\s*null,/,
  );
});

test('buildImageNodes：指定落点时不避让已有节点，缺省仍避让', () => {
  assert.match(imageOutputsSource, /const anchor = opts\.position\s*\?\s*opts\.position/);
  assert.match(imageOutputsSource, /const obstacles = opts\.position \? \[\] : prevNodes;/);
  assert.match(imageOutputsSource, /findFreePositions\(\s*anchor, cellW, cellH, urls\.length, obstacles,/);
});

test('落点排布：首图左上角正好在右键位置，其余向右排开，不被已有节点推走', () => {
  // 以下参数与 buildImageNodes 中的取值保持一致（源码变了这里要跟着改）
  assert.match(imageOutputsSource, /const gap = 40;/);
  assert.match(imageOutputsSource, /cols: Math\.min\(3, Math\.max\(1, urls\.length\)\)/);
  const opts = { gap: 40, direction: 'right', cols: 3 };
  const cell = { w: 280, h: 220 };
  const rightClick = { x: 640, y: 360 };

  const placed = findFreePositions(rightClick, cell.w, cell.h, 4, [], opts);
  assert.deepEqual(placed, [
    { x: 640, y: 360 },
    { x: 960, y: 360 },
    { x: 1280, y: 360 },
    { x: 1600, y: 360 },
  ]);

  // 对照：同样场景若把已有节点当障碍（工具栏默认导入），第 2 张会被推离原位
  const obstacle = [{ id: 'existing', position: { x: 960, y: 360 }, width: cell.w, height: cell.h }];
  const avoided = findFreePositions(rightClick, cell.w, cell.h, 4, obstacle, opts);
  assert.deepEqual(avoided[0], rightClick);
  assert.notDeepEqual(avoided[1], placed[1]);
});
