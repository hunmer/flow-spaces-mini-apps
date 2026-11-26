import type {
  AtlasFrameEntry,
  AtlasJSON,
  CellAlign,
  Frame,
  GridConfig,
} from '../types';
import { getCroppedSourceBounds } from './imageOps';

export interface GridSlotInfo {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  isMerged: boolean;
  cellX: number;
  cellY: number;
  cellW: number;
  cellH: number;
  frame: Frame | null;
  activeIndex: number | null;
}

export interface PlacedFrame {
  frame: Frame;
  activeIndex: number;
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  cellX: number;
  cellY: number;
  cellW: number;
  cellH: number;
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
}

export interface GridLayoutResult {
  columns: number;
  rows: number;
  totalWidth: number;
  totalHeight: number;
  cellWidth: number;
  cellHeight: number;
  placed: PlacedFrame[];
  slots: GridSlotInfo[];
}

interface NormalizedMerge {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
}

function slotKey(row: number, col: number): string {
  return `${row},${col}`;
}

function alignInCell(
  cellX: number,
  cellY: number,
  cellW: number,
  cellH: number,
  drawW: number,
  drawH: number,
  align: CellAlign,
): { drawX: number; drawY: number } {
  const extraX = cellW - drawW;
  const extraY = cellH - drawH;

  switch (align) {
    case 'top':
      return {
        drawX: cellX + Math.round(extraX / 2),
        drawY: cellY,
      };
    case 'bottom':
      return {
        drawX: cellX + Math.round(extraX / 2),
        drawY: cellY + extraY,
      };
    case 'left':
      return {
        drawX: cellX,
        drawY: cellY + Math.round(extraY / 2),
      };
    case 'right':
      return {
        drawX: cellX + extraX,
        drawY: cellY + Math.round(extraY / 2),
      };
    case 'center':
    default:
      return {
        drawX: cellX + Math.round(extraX / 2),
        drawY: cellY + Math.round(extraY / 2),
      };
  }
}

function resolveContentDims(
  frame: Frame,
  grid: GridConfig,
  processedDims?: Map<string, { width: number; height: number }>,
): { width: number; height: number } {
  const cached = processedDims?.get(frame.id);
  if (cached) {
    return {
      width: Math.max(1, Math.round(cached.width)),
      height: Math.max(1, Math.round(cached.height)),
    };
  }
  const cropped = getCroppedSourceBounds(
    frame.width,
    frame.height,
    grid.uniformCrop,
    frame.crop,
  );
  return {
    width: Math.max(1, cropped.width),
    height: Math.max(1, cropped.height),
  };
}

/**
 * Resolves the dimensions used to size grid tracks/cells.
 * When `grid.trim` is false, cropping (manual or uniform) never shrinks the grid cell;
 * when `grid.trim` is true (auto-trim), cells tighten to the trimmed content bounds.
 */
function resolveCellTrackDims(
  frame: Frame,
  grid: GridConfig,
  contentDims: { width: number; height: number },
): { width: number; height: number } {
  if (grid.trim) {
    return contentDims;
  }
  return {
    width: Math.max(1, Math.round(frame.width)),
    height: Math.max(1, Math.round(frame.height)),
  };
}

function computeDrawSize(
  srcW: number,
  srcH: number,
  cellW: number,
  cellH: number,
  cellMode: GridConfig['cellMode'],
  isMerged = false,
): { drawW: number; drawH: number } {
  if (!isMerged && cellMode === 'original') {
    if (srcW <= cellW && srcH <= cellH) {
      return { drawW: srcW, drawH: srcH };
    }
    const scale = Math.min(cellW / srcW, cellH / srcH);
    return {
      drawW: Math.max(1, Math.round(srcW * scale)),
      drawH: Math.max(1, Math.round(srcH * scale)),
    };
  }
  const scale = Math.min(cellW / srcW, cellH / srcH);
  return {
    drawW: Math.max(1, Math.round(srcW * scale)),
    drawH: Math.max(1, Math.round(srcH * scale)),
  };
}

function normalizeMergedCells(
  rawMerges: GridConfig['mergedCells'],
  columns: number,
): {
  mergeMap: Map<string, NormalizedMerge>;
  absorbedSet: Set<string>;
  maxMergedEndRow: number;
} {
  const mergeMap = new Map<string, NormalizedMerge>();
  const absorbedSet = new Set<string>();
  const claimed = new Set<string>();
  let maxMergedEndRow = 0;

  for (const m of rawMerges ?? []) {
    const row = Math.floor(m.row);
    const col = Math.floor(m.col);
    if (row < 0 || col < 0 || col >= columns) continue;
    const colSpan = Math.min(Math.max(1, Math.floor(m.colSpan)), columns - col);
    const rowSpan = Math.max(1, Math.floor(m.rowSpan));
    if (rowSpan * colSpan <= 1) continue;

    let overlaps = false;
    for (let r = row; r < row + rowSpan && !overlaps; r++) {
      for (let c = col; c < col + colSpan; c++) {
        if (claimed.has(slotKey(r, c))) {
          overlaps = true;
          break;
        }
      }
    }
    if (overlaps) continue;

    for (let r = row; r < row + rowSpan; r++) {
      for (let c = col; c < col + colSpan; c++) {
        const key = slotKey(r, c);
        claimed.add(key);
        if (r !== row || c !== col) {
          absorbedSet.add(key);
        }
      }
    }

    mergeMap.set(slotKey(row, col), { row, col, rowSpan, colSpan });
    if (row + rowSpan > maxMergedEndRow) {
      maxMergedEndRow = row + rowSpan;
    }
  }

  return { mergeMap, absorbedSet, maxMergedEndRow };
}

function getRowColOrder(
  row: number,
  columns: number,
  direction: GridConfig['direction'],
): number[] {
  const isReversed =
    direction === 'rtl' || (direction === 'snake' && row % 2 === 1);
  const cols: number[] = [];
  if (isReversed) {
    for (let c = columns - 1; c >= 0; c--) cols.push(c);
  } else {
    for (let c = 0; c < columns; c++) cols.push(c);
  }
  return cols;
}

function computeSparseAndMergedLayout(
  active: Frame[],
  grid: GridConfig,
  columns: number,
  spacing: number,
  minRows: number,
  mergeMap: Map<string, NormalizedMerge>,
  absorbedSet: Set<string>,
  maxMergedEndRow: number,
  processedDims?: Map<string, { width: number; height: number }>,
): GridLayoutResult {
  const contentDims = active.map((f) =>
    resolveContentDims(f, grid, processedDims),
  );
  const cellDims = active.map((f, i) =>
    resolveCellTrackDims(f, grid, contentDims[i]),
  );

  const slotFrameMap = new Map<
    string,
    {
      frame: Frame;
      cellSrcW: number;
      cellSrcH: number;
      drawSrcW: number;
      drawSrcH: number;
    }
  >();
  const unplaced: Array<{
    frame: Frame;
    cellSrcW: number;
    cellSrcH: number;
    drawSrcW: number;
    drawSrcH: number;
  }> = [];

  // Pass 1: Place frames with explicit valid gridPos
  for (let i = 0; i < active.length; i++) {
    const f = active[i];
    const cd = cellDims[i];
    const dd = contentDims[i];
    const payload = {
      frame: f,
      cellSrcW: cd.width,
      cellSrcH: cd.height,
      drawSrcW: dd.width,
      drawSrcH: dd.height,
    };
    if (f.gridPos) {
      const r = Math.floor(f.gridPos.row);
      const c = Math.floor(f.gridPos.col);
      const key = slotKey(r, c);
      if (
        r >= 0 &&
        c >= 0 &&
        c < columns &&
        !absorbedSet.has(key) &&
        !slotFrameMap.has(key)
      ) {
        slotFrameMap.set(key, payload);
        continue;
      }
    }
    unplaced.push(payload);
  }

  // Pass 2: Place remaining frames into next free non-absorbed slots in reading order
  let scanRow = 0;
  let unplacedIdx = 0;
  while (unplacedIdx < unplaced.length) {
    const colOrder = getRowColOrder(scanRow, columns, grid.direction);
    for (const c of colOrder) {
      if (unplacedIdx >= unplaced.length) break;
      const key = slotKey(scanRow, c);
      if (!absorbedSet.has(key) && !slotFrameMap.has(key)) {
        slotFrameMap.set(key, unplaced[unplacedIdx]);
        unplacedIdx++;
      }
    }
    scanRow++;
  }

  let maxOccupiedEndRow = 0;
  for (const key of slotFrameMap.keys()) {
    const [rStr] = key.split(',');
    const r = Number(rStr);
    const span = mergeMap.get(key)?.rowSpan ?? 1;
    if (r + span > maxOccupiedEndRow) {
      maxOccupiedEndRow = r + span;
    }
  }

  const rows = Math.max(
    minRows,
    maxOccupiedEndRow,
    maxMergedEndRow,
    active.length > 0 ? 1 : 0,
  );

  if (rows === 0) {
    return {
      columns,
      rows: 0,
      totalWidth: 0,
      totalHeight: 0,
      cellWidth: 0,
      cellHeight: 0,
      placed: [],
      slots: [],
    };
  }

  const defaultW = grid.cellSize.width > 0 ? Math.round(grid.cellSize.width) : 256;
  const defaultH = grid.cellSize.height > 0 ? Math.round(grid.cellSize.height) : 256;

  const colWidths = new Array<number>(columns).fill(0);
  const rowHeights = new Array<number>(rows).fill(0);

  if (active.length === 0) {
    colWidths.fill(defaultW);
    rowHeights.fill(defaultH);
  } else if (grid.cellMode === 'uniform') {
    let baseW: number;
    let baseH: number;
    if (grid.uniformSource === 'manual') {
      baseW = Math.max(1, defaultW);
      baseH = Math.max(1, defaultH);
    } else if (grid.uniformSource === 'min') {
      baseW = Math.min(...cellDims.map((d) => d.width));
      baseH = Math.min(...cellDims.map((d) => d.height));
    } else {
      baseW = Math.max(...cellDims.map((d) => d.width));
      baseH = Math.max(...cellDims.map((d) => d.height));
    }
    colWidths.fill(baseW);
    rowHeights.fill(baseH);
  } else if (grid.cellMode === 'contain') {
    const maxW = Math.max(...cellDims.map((d) => d.width));
    const maxH = Math.max(...cellDims.map((d) => d.height));
    const baseW = grid.cellSize.width > 0 ? Math.round(grid.cellSize.width) : maxW;
    const baseH = grid.cellSize.height > 0 ? Math.round(grid.cellSize.height) : maxH;
    colWidths.fill(baseW);
    rowHeights.fill(baseH);
  } else {
    // 'original': size columns & rows from 1x1 frames, falling back cleanly for empty/merge-only tracks
    let max1x1W = 0;
    let max1x1H = 0;
    let maxMergedTrackW = 0;
    let maxMergedTrackH = 0;
    for (const [key, item] of slotFrameMap.entries()) {
      const m = mergeMap.get(key);
      if (!m) {
        const [rStr, cStr] = key.split(',');
        const r = Number(rStr);
        const c = Number(cStr);
        colWidths[c] = Math.max(colWidths[c], item.cellSrcW);
        rowHeights[r] = Math.max(rowHeights[r], item.cellSrcH);
        if (item.cellSrcW > max1x1W) max1x1W = item.cellSrcW;
        if (item.cellSrcH > max1x1H) max1x1H = item.cellSrcH;
      } else {
        const trackW = Math.max(1, Math.ceil(item.cellSrcW / m.colSpan));
        const trackH = Math.max(1, Math.ceil(item.cellSrcH / m.rowSpan));
        if (trackW > maxMergedTrackW) maxMergedTrackW = trackW;
        if (trackH > maxMergedTrackH) maxMergedTrackH = trackH;
      }
    }
    const fallbackW =
      max1x1W > 0 ? max1x1W : maxMergedTrackW > 0 ? maxMergedTrackW : defaultW;
    const fallbackH =
      max1x1H > 0 ? max1x1H : maxMergedTrackH > 0 ? maxMergedTrackH : defaultH;
    for (let c = 0; c < columns; c++) {
      if (colWidths[c] === 0) colWidths[c] = fallbackW;
    }
    for (let r = 0; r < rows; r++) {
      if (rowHeights[r] === 0) rowHeights[r] = fallbackH;
    }
  }

  const colStarts = new Array<number>(columns).fill(0);
  for (let c = 1; c < columns; c++) {
    colStarts[c] = colStarts[c - 1] + colWidths[c - 1] + spacing;
  }

  const rowStarts = new Array<number>(rows).fill(0);
  for (let r = 1; r < rows; r++) {
    rowStarts[r] = rowStarts[r - 1] + rowHeights[r - 1] + spacing;
  }

  const totalWidth = colStarts[columns - 1] + colWidths[columns - 1];
  const totalHeight = rowStarts[rows - 1] + rowHeights[rows - 1];

  const placed: PlacedFrame[] = [];
  const slots: GridSlotInfo[] = [];
  let nextActiveIndex = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const key = slotKey(r, c);
      if (absorbedSet.has(key)) continue;

      const m = mergeMap.get(key);
      const rowSpan = m ? m.rowSpan : 1;
      const colSpan = m ? m.colSpan : 1;
      const isMerged = rowSpan > 1 || colSpan > 1;

      const cellX = colStarts[c];
      const cellY = rowStarts[r];

      let cellW = spacing * (colSpan - 1);
      for (let dc = 0; dc < colSpan; dc++) {
        cellW += colWidths[c + dc];
      }
      let cellH = spacing * (rowSpan - 1);
      for (let dr = 0; dr < rowSpan; dr++) {
        cellH += rowHeights[r + dr];
      }

      const occupant = slotFrameMap.get(key);
      if (occupant) {
        const activeIndex = nextActiveIndex++;
        const { drawW, drawH } = computeDrawSize(
          occupant.drawSrcW,
          occupant.drawSrcH,
          cellW,
          cellH,
          grid.cellMode,
          isMerged,
        );
        const aligned = alignInCell(
          cellX,
          cellY,
          cellW,
          cellH,
          drawW,
          drawH,
          grid.align,
        );
        const drawX =
          aligned.drawX + Math.round(occupant.frame.transforms.offsetX ?? 0);
        const drawY =
          aligned.drawY + Math.round(occupant.frame.transforms.offsetY ?? 0);
        placed.push({
          frame: occupant.frame,
          activeIndex,
          row: r,
          col: c,
          rowSpan,
          colSpan,
          cellX,
          cellY,
          cellW,
          cellH,
          drawX,
          drawY,
          drawW,
          drawH,
        });
        slots.push({
          row: r,
          col: c,
          rowSpan,
          colSpan,
          isMerged,
          cellX,
          cellY,
          cellW,
          cellH,
          frame: occupant.frame,
          activeIndex,
        });
      } else {
        slots.push({
          row: r,
          col: c,
          rowSpan,
          colSpan,
          isMerged,
          cellX,
          cellY,
          cellW,
          cellH,
          frame: null,
          activeIndex: null,
        });
      }
    }
  }

  return {
    columns,
    rows,
    totalWidth,
    totalHeight,
    cellWidth: Math.max(...colWidths),
    cellHeight: Math.max(...rowHeights),
    placed,
    slots,
  };
}

export function computeGridLayout(
  frames: Frame[],
  grid: GridConfig,
  processedDims?: Map<string, { width: number; height: number }>,
): GridLayoutResult {
  const columns = Math.max(1, Math.min(32, Math.round(grid.columns || 1)));
  const spacing = Math.max(0, Math.min(64, Math.round(grid.spacing || 0)));
  const minRows = Math.max(0, Math.round(grid.minRows ?? 0));

  const active = frames.filter((f) => !f.excluded);
  const { mergeMap, absorbedSet, maxMergedEndRow } = normalizeMergedCells(
    grid.mergedCells ?? [],
    columns,
  );
  const hasExplicitPos = active.some((f) => f.gridPos !== undefined);

  if (mergeMap.size > 0 || hasExplicitPos || minRows > 0) {
    return computeSparseAndMergedLayout(
      active,
      grid,
      columns,
      spacing,
      minRows,
      mergeMap,
      absorbedSet,
      maxMergedEndRow,
      processedDims,
    );
  }

  // Classic dense fast-path (preserves exact lastRowFill / direction / tight single-row sizing)
  if (active.length === 0) {
    return {
      columns,
      rows: 0,
      totalWidth: 0,
      totalHeight: 0,
      cellWidth: 0,
      cellHeight: 0,
      placed: [],
      slots: [],
    };
  }

  const contentDims = active.map((f) =>
    resolveContentDims(f, grid, processedDims),
  );
  const cellDims = active.map((f, i) =>
    resolveCellTrackDims(f, grid, contentDims[i]),
  );
  const rows = Math.ceil(active.length / columns);
  const usedCols = rows > 1 ? columns : Math.min(columns, active.length);

  let uniformCellW = 0;
  let uniformCellH = 0;

  if (grid.cellMode === 'uniform') {
    if (grid.uniformSource === 'manual') {
      uniformCellW = Math.max(1, Math.round(grid.cellSize.width || 256));
      uniformCellH = Math.max(1, Math.round(grid.cellSize.height || 256));
    } else if (grid.uniformSource === 'min') {
      uniformCellW = Math.min(...cellDims.map((d) => d.width));
      uniformCellH = Math.min(...cellDims.map((d) => d.height));
    } else {
      uniformCellW = Math.max(...cellDims.map((d) => d.width));
      uniformCellH = Math.max(...cellDims.map((d) => d.height));
    }
  } else if (grid.cellMode === 'contain') {
    const maxW = Math.max(...cellDims.map((d) => d.width));
    const maxH = Math.max(...cellDims.map((d) => d.height));
    uniformCellW =
      grid.cellSize.width > 0 ? Math.round(grid.cellSize.width) : maxW;
    uniformCellH =
      grid.cellSize.height > 0 ? Math.round(grid.cellSize.height) : maxH;
  }

  const rowItems: Array<
    Array<{
      frame: Frame;
      activeIndex: number;
      row: number;
      col: number;
      cellSrcW: number;
      cellSrcH: number;
      drawSrcW: number;
      drawSrcH: number;
    }>
  > = Array.from({ length: rows }, () => []);

  for (let i = 0; i < active.length; i++) {
    const row = Math.floor(i / columns);
    const posInRow = i % columns;
    const isLastRow = row === rows - 1;
    const rowCount = isLastRow ? active.length - row * columns : columns;
    const isPartialLastRow = isLastRow && rowCount < usedCols;

    const isReversed =
      grid.direction === 'rtl' ||
      (grid.direction === 'snake' && row % 2 === 1);

    let col: number;
    if (isReversed) {
      if (isPartialLastRow && grid.lastRowFill !== 'right') {
        col = rowCount - 1 - posInRow;
      } else {
        col = usedCols - 1 - posInRow;
      }
    } else {
      if (isPartialLastRow && grid.lastRowFill === 'right') {
        col = usedCols - rowCount + posInRow;
      } else {
        col = posInRow;
      }
    }

    rowItems[row].push({
      frame: active[i],
      activeIndex: i,
      row,
      col,
      cellSrcW: cellDims[i].width,
      cellSrcH: cellDims[i].height,
      drawSrcW: contentDims[i].width,
      drawSrcH: contentDims[i].height,
    });
  }

  const colWidths = new Array<number>(usedCols).fill(0);
  const rowHeights = new Array<number>(rows).fill(0);

  if (grid.cellMode === 'original') {
    for (let r = 0; r < rows; r++) {
      for (const item of rowItems[r]) {
        if (item.col >= 0 && item.col < usedCols) {
          colWidths[item.col] = Math.max(colWidths[item.col], item.cellSrcW);
        }
        rowHeights[r] = Math.max(rowHeights[r], item.cellSrcH);
      }
    }
    const fallbackW = Math.max(1, ...cellDims.map((d) => d.width));
    for (let c = 0; c < usedCols; c++) {
      if (colWidths[c] === 0) colWidths[c] = fallbackW;
    }
  } else {
    colWidths.fill(uniformCellW);
    rowHeights.fill(uniformCellH);
  }

  const colOffsets = new Array<number>(usedCols).fill(0);
  for (let c = 1; c < usedCols; c++) {
    colOffsets[c] = colOffsets[c - 1] + colWidths[c - 1] + spacing;
  }

  const rowOffsets = new Array<number>(rows).fill(0);
  for (let r = 1; r < rows; r++) {
    rowOffsets[r] = rowOffsets[r - 1] + rowHeights[r - 1] + spacing;
  }

  const totalWidth =
    usedCols > 0 ? colOffsets[usedCols - 1] + colWidths[usedCols - 1] : 0;
  const totalHeight =
    rows > 0 ? rowOffsets[rows - 1] + rowHeights[rows - 1] : 0;

  const placed: PlacedFrame[] = [];
  const placedBySlot = new Map<string, PlacedFrame>();

  for (let r = 0; r < rows; r++) {
    const items = rowItems[r];
    const isPartialLastRow = r === rows - 1 && items.length < usedCols;
    const cellY = rowOffsets[r];
    const cellH = rowHeights[r];

    if (
      isPartialLastRow &&
      (grid.lastRowFill === 'center' || grid.lastRowFill === 'justify')
    ) {
      const visualItems = [...items].sort((a, b) => a.col - b.col);
      const itemCellWidths = visualItems.map((it) =>
        grid.cellMode === 'original' ? it.cellSrcW : uniformCellW,
      );
      const sumW = itemCellWidths.reduce((acc, w) => acc + w, 0);

      let positions: number[];
      if (grid.lastRowFill === 'center') {
        const rowSpanW = sumW + spacing * Math.max(0, visualItems.length - 1);
        let curX = Math.round((totalWidth - rowSpanW) / 2);
        positions = itemCellWidths.map((w) => {
          const x = curX;
          curX += w + spacing;
          return x;
        });
      } else {
        if (visualItems.length === 1) {
          positions = [Math.round((totalWidth - itemCellWidths[0]) / 2)];
        } else {
          const gap = (totalWidth - sumW) / (visualItems.length - 1);
          let curX = 0;
          positions = itemCellWidths.map((w, idx) => {
            const x =
              idx === visualItems.length - 1
                ? totalWidth - w
                : Math.round(curX);
            curX += w + gap;
            return x;
          });
        }
      }

      const posByActiveIndex = new Map<number, { x: number; w: number }>();
      visualItems.forEach((it, idx) => {
        posByActiveIndex.set(it.activeIndex, {
          x: positions[idx],
          w: itemCellWidths[idx],
        });
      });

      for (const item of items) {
        const geom = posByActiveIndex.get(item.activeIndex)!;
        const cellX = geom.x;
        const cellW = geom.w;
        const { drawW, drawH } = computeDrawSize(
          item.drawSrcW,
          item.drawSrcH,
          cellW,
          cellH,
          grid.cellMode,
        );
        const aligned = alignInCell(
          cellX,
          cellY,
          cellW,
          cellH,
          drawW,
          drawH,
          grid.align,
        );
        const drawX =
          aligned.drawX + Math.round(item.frame.transforms.offsetX ?? 0);
        const drawY =
          aligned.drawY + Math.round(item.frame.transforms.offsetY ?? 0);
        const pf: PlacedFrame = {
          frame: item.frame,
          activeIndex: item.activeIndex,
          row: item.row,
          col: item.col,
          rowSpan: 1,
          colSpan: 1,
          cellX,
          cellY,
          cellW,
          cellH,
          drawX,
          drawY,
          drawW,
          drawH,
        };
        placed.push(pf);
        placedBySlot.set(slotKey(item.row, item.col), pf);
      }
      continue;
    }

    for (const item of items) {
      const cellX = colOffsets[item.col];
      const cellW = colWidths[item.col];
      const { drawW, drawH } = computeDrawSize(
        item.drawSrcW,
        item.drawSrcH,
        cellW,
        cellH,
        grid.cellMode,
      );
      const aligned = alignInCell(
        cellX,
        cellY,
        cellW,
        cellH,
        drawW,
        drawH,
        grid.align,
      );
      const drawX =
        aligned.drawX + Math.round(item.frame.transforms.offsetX ?? 0);
      const drawY =
        aligned.drawY + Math.round(item.frame.transforms.offsetY ?? 0);
      const pf: PlacedFrame = {
        frame: item.frame,
        activeIndex: item.activeIndex,
        row: item.row,
        col: item.col,
        rowSpan: 1,
        colSpan: 1,
        cellX,
        cellY,
        cellW,
        cellH,
        drawX,
        drawY,
        drawW,
        drawH,
      };
      placed.push(pf);
      placedBySlot.set(slotKey(item.row, item.col), pf);
    }
  }

  // Emit complete slot grid (including trailing empty slots in the final row)
  const slots: GridSlotInfo[] = [];
  for (let r = 0; r < rows; r++) {
    const isCustomLastRow =
      r === rows - 1 &&
      rowItems[r].length < usedCols &&
      (grid.lastRowFill === 'center' || grid.lastRowFill === 'justify');

    if (isCustomLastRow) {
      // Emit occupied custom-positioned slots for center/justify last row
      const rowPlaced = placed
        .filter((p) => p.row === r)
        .sort((a, b) => a.cellX - b.cellX);
      for (const pf of rowPlaced) {
        slots.push({
          row: pf.row,
          col: pf.col,
          rowSpan: 1,
          colSpan: 1,
          isMerged: false,
          cellX: pf.cellX,
          cellY: pf.cellY,
          cellW: pf.cellW,
          cellH: pf.cellH,
          frame: pf.frame,
          activeIndex: pf.activeIndex,
        });
      }
      continue;
    }

    for (let c = 0; c < usedCols; c++) {
      const pf = placedBySlot.get(slotKey(r, c));
      if (pf) {
        slots.push({
          row: r,
          col: c,
          rowSpan: 1,
          colSpan: 1,
          isMerged: false,
          cellX: pf.cellX,
          cellY: pf.cellY,
          cellW: pf.cellW,
          cellH: pf.cellH,
          frame: pf.frame,
          activeIndex: pf.activeIndex,
        });
      } else {
        slots.push({
          row: r,
          col: c,
          rowSpan: 1,
          colSpan: 1,
          isMerged: false,
          cellX: colOffsets[c],
          cellY: rowOffsets[r],
          cellW: colWidths[c],
          cellH: rowHeights[r],
          frame: null,
          activeIndex: null,
        });
      }
    }
  }

  return {
    columns,
    rows,
    totalWidth,
    totalHeight,
    cellWidth:
      grid.cellMode === 'original' ? Math.max(...colWidths) : uniformCellW,
    cellHeight:
      grid.cellMode === 'original' ? Math.max(...rowHeights) : uniformCellH,
    placed,
    slots,
  };
}

export function formatVideoTimeTag(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10 + 1e-6);
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return `video_${mm}:${ss}.${tenths}`;
}

export function drawGridStrokeLines(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  slots: ReadonlyArray<{
    cellX: number;
    cellY: number;
    cellW: number;
    cellH: number;
  }>,
  grid: Pick<GridConfig, 'showGridLines' | 'gridLineColor' | 'gridLineWidth'>,
): void {
  if (!grid.showGridLines || !(grid.gridLineWidth > 0) || slots.length === 0) {
    return;
  }

  ctx.save();
  ctx.strokeStyle = grid.gridLineColor;
  ctx.lineJoin = 'miter';

  for (const slot of slots) {
    const lw = Math.min(grid.gridLineWidth, slot.cellW, slot.cellH);
    if (lw <= 0) continue;
    const inset = lw / 2;
    ctx.lineWidth = lw;
    ctx.strokeRect(
      slot.cellX + inset,
      slot.cellY + inset,
      Math.max(0, slot.cellW - lw),
      Math.max(0, slot.cellH - lw),
    );
  }

  ctx.restore();
}

export function buildAtlasJSON(
  imageName: string,
  layout: GridLayoutResult,
  grid: GridConfig,
): AtlasJSON {
  const frames: AtlasFrameEntry[] = layout.placed.map((p) => {
    const name =
      p.frame.source.type === 'video' && p.frame.source.videoTime !== undefined
        ? formatVideoTimeTag(p.frame.source.videoTime)
        : p.frame.source.fileName;

    const entry: AtlasFrameEntry = {
      index: p.activeIndex,
      name,
      x: p.drawX,
      y: p.drawY,
      width: p.drawW,
      height: p.drawH,
    };

    if (p.frame.source.duration !== undefined) {
      entry.duration = Number(p.frame.source.duration.toFixed(4));
    }

    return entry;
  });

  return {
    image: imageName,
    size: {
      width: layout.totalWidth,
      height: layout.totalHeight,
    },
    grid: {
      columns: layout.columns,
      rows: layout.rows,
      spacing: Math.max(0, Math.min(64, Math.round(grid.spacing || 0))),
    },
    frames,
  };
}
