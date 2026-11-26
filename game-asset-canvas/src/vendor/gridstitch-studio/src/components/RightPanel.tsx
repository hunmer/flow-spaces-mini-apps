import React, { useMemo, useRef } from 'react';
import {
  AlignCenter,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Combine,
  FlipHorizontal2,
  FlipVertical2,
  Pipette,
  RotateCcw,
  Ungroup,
} from 'lucide-react';
import { computeGridLayout, getEffectiveCutout } from '../engine';
import { useAppStore } from '../store/useAppStore';
import type {
  CellAlign,
  CellMode,
  CropUnit,
  CutoutMethod,
  FlowDirection,
  LastRowFill,
  UniformSizeSource,
} from '../types';

const BG_SWATCHES = ['#FFFFFF', '#EFF6FF', '#0F1D3A', '#000000'];
const LINE_SWATCHES = ['#2563EB', '#FFFFFF', '#0F1D3A', '#000000'];

const CUTOUT_METHODS: Array<{ id: CutoutMethod; label: string }> = [
  { id: 'none', label: '无' },
  { id: 'alpha', label: '透明' },
  { id: 'corner', label: '角点' },
  { id: 'picked', label: '吸色' },
  { id: 'brightness', label: '亮度' },
];

export const RightPanel: React.FC = () => {
  const {
    frames,
    gridConfig,
    cutoutConfig,
    selectedIds,
    selectedSlots,
    eyedropperActive,
    eyedropperTargetFrameId,
    updateGridConfig,
    updateCutoutConfig,
    setFrameCutoutOverride,
    setEyedropperActive,
    updateFrameTransforms,
    mergeSelectedCells,
    unmergeCell,
    clearMergedCells,
  } = useAppStore();

  // Track whether current slider drag already recorded one undo snapshot
  const dragHistoryDoneRef = useRef(false);

  const sliderRecord = (): boolean => {
    if (!dragHistoryDoneRef.current) {
      dragHistoryDoneRef.current = true;
      return true;
    }
    return false;
  };

  const resetSliderDrag = () => {
    dragHistoryDoneRef.current = false;
  };

  const selectedFrames = useMemo(() => {
    if (selectedIds.length === 0) return [];
    const set = new Set(selectedIds);
    return frames.filter((f) => set.has(f.id));
  }, [frames, selectedIds]);

  const singleFrame = selectedFrames.length === 1 ? selectedFrames[0] : null;
  const hasOverride = singleFrame
    ? Boolean(cutoutConfig.perFrameOverrides[singleFrame.id])
    : false;

  const activeCutout = useMemo(() => {
    if (singleFrame && hasOverride) {
      return getEffectiveCutout(singleFrame.id, cutoutConfig);
    }
    return {
      method: cutoutConfig.method,
      tolerance: cutoutConfig.tolerance,
      pickedColor: cutoutConfig.pickedColor,
    };
  }, [singleFrame, hasOverride, cutoutConfig]);

  const updateActiveCutout = (
    patch: {
      method?: CutoutMethod;
      tolerance?: number;
      pickedColor?: string | null;
    },
    recordHistory = true
  ) => {
    if (singleFrame && hasOverride) {
      setFrameCutoutOverride(singleFrame.id, patch, recordHistory);
    } else {
      updateCutoutConfig(patch, recordHistory);
    }
  };

  const toggleOverride = () => {
    if (!singleFrame) return;
    if (hasOverride) {
      setFrameCutoutOverride(singleFrame.id, null);
    } else {
      setFrameCutoutOverride(singleFrame.id, {
        method: cutoutConfig.method,
        tolerance: cutoutConfig.tolerance,
        pickedColor: cutoutConfig.pickedColor,
      });
    }
  };

  const showCellSizeInputs =
    (gridConfig.cellMode === 'uniform' && gridConfig.uniformSource === 'manual') ||
    gridConfig.cellMode === 'contain';

  const showTolerance =
    activeCutout.method === 'corner' ||
    activeCutout.method === 'picked' ||
    activeCutout.method === 'brightness';

  const isEyedropperTargetingCurrent =
    eyedropperActive &&
    (singleFrame && hasOverride
      ? eyedropperTargetFrameId === singleFrame.id
      : eyedropperTargetFrameId === null);

  const selectedFlipH =
    selectedFrames.length > 0 && selectedFrames.every((f) => f.transforms.flipH);
  const selectedFlipV =
    selectedFrames.length > 0 && selectedFrames.every((f) => f.transforms.flipV);
  const selectedOpacity =
    selectedFrames.length > 0 ? selectedFrames[0].transforms.opacity : 100;
  const selectedOffsetX =
    selectedFrames.length > 0 ? (selectedFrames[0].transforms.offsetX ?? 0) : 0;
  const selectedOffsetY =
    selectedFrames.length > 0 ? (selectedFrames[0].transforms.offsetY ?? 0) : 0;

  const cropMax = gridConfig.uniformCrop.unit === 'percent' ? 50 : 2000;

  const currentRows = useMemo(() => {
    const layout = computeGridLayout(frames, gridConfig);
    return Math.max(1, Math.min(32, layout.rows || gridConfig.minRows || 1));
  }, [frames, gridConfig]);

  const singleSelectedMerge = useMemo(() => {
    if (selectedSlots.length !== 1) return null;
    const s = selectedSlots[0];
    return (
      gridConfig.mergedCells.find((m) => m.row === s.row && m.col === s.col) ??
      null
    );
  }, [selectedSlots, gridConfig.mergedCells]);

  const handleMergeSelected = () => {
    if (selectedSlots.length < 2) return;
    const layout = computeGridLayout(frames, gridConfig);
    const occupiedSlots = layout.placed.map((p) => ({
      frameId: p.frame.id,
      row: p.row,
      col: p.col,
    }));
    const cells = selectedSlots.map((pos) => {
      const m = gridConfig.mergedCells.find(
        (mc) => mc.row === pos.row && mc.col === pos.col
      );
      return {
        row: pos.row,
        col: pos.col,
        rowSpan: m ? m.rowSpan : 1,
        colSpan: m ? m.colSpan : 1,
      };
    });
    mergeSelectedCells(cells, occupiedSlots);
  };

  return (
    <div className="panel-scroll">
      {/* 网格 */}
      <section className="panel-section">
        <div className="panel-section-title">网格</div>

        <div className="panel-row">
          <span className="panel-label">列数</span>
          <div className="panel-slider-row">
            <input
              type="range"
              className="range-slider"
              min={1}
              max={32}
              step={1}
              value={gridConfig.columns}
              onPointerUp={resetSliderDrag}
              onBlur={resetSliderDrag}
              onChange={(e) =>
                updateGridConfig(
                  { columns: parseInt(e.target.value, 10) },
                  sliderRecord()
                )
              }
            />
            <input
              type="number"
              className="input input-num"
              min={1}
              max={32}
              value={gridConfig.columns}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (Number.isFinite(v)) updateGridConfig({ columns: v }, true);
              }}
            />
          </div>
        </div>

        <div className="panel-row">
          <span className="panel-label">行数</span>
          <div className="panel-slider-row">
            <input
              type="range"
              className="range-slider"
              min={1}
              max={32}
              step={1}
              value={currentRows}
              onPointerUp={resetSliderDrag}
              onBlur={resetSliderDrag}
              onChange={(e) => {
                const v = Math.max(
                  1,
                  Math.min(32, parseInt(e.target.value, 10))
                );
                updateGridConfig({ minRows: v }, sliderRecord());
              }}
            />
            <input
              type="number"
              className="input input-num"
              min={1}
              max={32}
              value={currentRows}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (Number.isFinite(v)) {
                  updateGridConfig(
                    { minRows: Math.max(1, Math.min(32, v)) },
                    true
                  );
                }
              }}
            />
          </div>
        </div>

        <div className="panel-row">
          <span className="panel-label">间隔</span>
          <div className="panel-slider-row">
            <input
              type="range"
              className="range-slider"
              min={0}
              max={64}
              step={1}
              value={gridConfig.spacing}
              onPointerUp={resetSliderDrag}
              onBlur={resetSliderDrag}
              onChange={(e) =>
                updateGridConfig(
                  { spacing: parseInt(e.target.value, 10) },
                  sliderRecord()
                )
              }
            />
            <input
              type="number"
              className="input input-num"
              min={0}
              max={64}
              value={gridConfig.spacing}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (Number.isFinite(v)) updateGridConfig({ spacing: v }, true);
              }}
            />
          </div>
        </div>

        <div className="panel-row">
          <span className="panel-label">背景</span>
          <div className="swatch-row">
            <button
              type="button"
              className={`swatch checkerboard checkerboard-sm ${
                gridConfig.background === 'transparent' ? 'swatch--active' : ''
              }`}
              title="透明"
              onClick={() => updateGridConfig({ background: 'transparent' })}
            />
            {BG_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                className={`swatch ${
                  gridConfig.background.toUpperCase() === hex
                    ? 'swatch--active'
                    : ''
                }`}
                style={{ backgroundColor: hex }}
                title={hex}
                onClick={() => updateGridConfig({ background: hex })}
              />
            ))}
            <input
              type="color"
              className="color-picker-native"
              title="自定义颜色"
              value={
                gridConfig.background === 'transparent'
                  ? '#ffffff'
                  : gridConfig.background
              }
              onChange={(e) =>
                updateGridConfig({ background: e.target.value.toUpperCase() })
              }
            />
          </div>
        </div>

        <div className="panel-row">
          <span className="panel-label">方向</span>
          <div className="segmented" style={{ width: 156 }}>
            {(
              [
                { id: 'ltr', label: '→', title: '从左到右' },
                { id: 'rtl', label: '←', title: '从右到左' },
                { id: 'snake', label: '⇄', title: '蛇形往返' },
              ] as Array<{ id: FlowDirection; label: string; title: string }>
            ).map((d) => (
              <button
                key={d.id}
                type="button"
                className={`segmented-btn ${
                  gridConfig.direction === d.id ? 'segmented-btn--active' : ''
                }`}
                title={d.title}
                onClick={() => updateGridConfig({ direction: d.id })}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <div className="panel-row">
          <span className="panel-label">尾行</span>
          <div className="segmented" style={{ width: 156 }}>
            {(
              [
                { id: 'left', label: '左' },
                { id: 'center', label: '中' },
                { id: 'right', label: '右' },
                { id: 'justify', label: '均' },
              ] as Array<{ id: LastRowFill; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`segmented-btn ${
                  gridConfig.lastRowFill === opt.id ? 'segmented-btn--active' : ''
                }`}
                onClick={() => updateGridConfig({ lastRowFill: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="panel-row">
          <span className="panel-label">描边</span>
          <button
            type="button"
            role="switch"
            aria-checked={gridConfig.showGridLines}
            className={`toggle-switch ${
              gridConfig.showGridLines ? 'toggle-switch--checked' : ''
            }`}
            onClick={() =>
              updateGridConfig({ showGridLines: !gridConfig.showGridLines })
            }
          />
        </div>

        {gridConfig.showGridLines && (
          <>
            <div className="panel-row">
              <span className="panel-label">颜色</span>
              <div className="swatch-row">
                {LINE_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`swatch ${
                      gridConfig.gridLineColor.toUpperCase() === hex
                        ? 'swatch--active'
                        : ''
                    }`}
                    style={{ backgroundColor: hex }}
                    title={hex}
                    onClick={() => updateGridConfig({ gridLineColor: hex })}
                  />
                ))}
                <input
                  type="color"
                  className="color-picker-native"
                  title="描边颜色"
                  value={gridConfig.gridLineColor}
                  onChange={(e) =>
                    updateGridConfig({
                      gridLineColor: e.target.value.toUpperCase(),
                    })
                  }
                />
              </div>
            </div>

            <div className="panel-row">
              <span className="panel-label">线宽</span>
              <div className="panel-slider-row">
                <input
                  type="range"
                  className="range-slider"
                  min={1}
                  max={32}
                  step={1}
                  value={gridConfig.gridLineWidth}
                  onPointerUp={resetSliderDrag}
                  onBlur={resetSliderDrag}
                  onChange={(e) =>
                    updateGridConfig(
                      { gridLineWidth: parseInt(e.target.value, 10) },
                      sliderRecord()
                    )
                  }
                />
                <input
                  type="number"
                  className="input input-num"
                  min={1}
                  max={32}
                  value={gridConfig.gridLineWidth}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v)) {
                      updateGridConfig({ gridLineWidth: v }, true);
                    }
                  }}
                />
              </div>
            </div>
          </>
        )}

        {(selectedSlots.length >= 2 ||
          singleSelectedMerge !== null ||
          gridConfig.mergedCells.length > 0) && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {selectedSlots.length >= 2 && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ flex: 1 }}
                onClick={handleMergeSelected}
              >
                <Combine size={13} />
                <span>合并选中网格</span>
              </button>
            )}
            {selectedSlots.length < 2 && singleSelectedMerge && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ flex: 1 }}
                onClick={() =>
                  unmergeCell(singleSelectedMerge.row, singleSelectedMerge.col)
                }
              >
                <Ungroup size={13} />
                <span>拆分网格</span>
              </button>
            )}
            {gridConfig.mergedCells.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                onClick={clearMergedCells}
              >
                <RotateCcw size={12} />
                <span>重置合并</span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* 尺寸 */}
      <section className="panel-section">
        <div className="panel-section-title">尺寸</div>

        <div className="segmented segmented--full">
          {(
            [
              { id: 'original', label: '原始' },
              { id: 'uniform', label: '统一' },
              { id: 'contain', label: '填充' },
            ] as Array<{ id: CellMode; label: string }>
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              className={`segmented-btn ${
                gridConfig.cellMode === m.id ? 'segmented-btn--active' : ''
              }`}
              onClick={() => updateGridConfig({ cellMode: m.id })}
            >
              {m.label}
            </button>
          ))}
        </div>

        {gridConfig.cellMode === 'uniform' && (
          <div className="panel-row">
            <span className="panel-label">基准</span>
            <div className="segmented" style={{ width: 168 }}>
              {(
                [
                  { id: 'max', label: '最大' },
                  { id: 'min', label: '最小' },
                  { id: 'manual', label: '手动' },
                ] as Array<{ id: UniformSizeSource; label: string }>
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`segmented-btn ${
                    gridConfig.uniformSource === s.id
                      ? 'segmented-btn--active'
                      : ''
                  }`}
                  onClick={() => updateGridConfig({ uniformSource: s.id })}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {showCellSizeInputs && (
          <div className="panel-grid-2">
            <div className="panel-row" style={{ gap: 4 }}>
              <span className="panel-label">W</span>
              <input
                type="number"
                className="input input-full"
                style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
                min={1}
                max={8192}
                value={gridConfig.cellSize.width}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) {
                    updateGridConfig({
                      cellSize: { ...gridConfig.cellSize, width: v },
                    });
                  }
                }}
              />
            </div>
            <div className="panel-row" style={{ gap: 4 }}>
              <span className="panel-label">H</span>
              <input
                type="number"
                className="input input-full"
                style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
                min={1}
                max={8192}
                value={gridConfig.cellSize.height}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) {
                    updateGridConfig({
                      cellSize: { ...gridConfig.cellSize, height: v },
                    });
                  }
                }}
              />
            </div>
          </div>
        )}

        <div className="panel-row">
          <span className="panel-label">对齐</span>
          <div className="align-pad" role="group" aria-label="对齐">
            <span />
            <button
              type="button"
              className={`align-pad-btn ${
                gridConfig.align === 'top' ? 'align-pad-btn--active' : ''
              }`}
              title="顶部"
              onClick={() => updateGridConfig({ align: 'top' as CellAlign })}
            >
              <ArrowUp size={12} />
            </button>
            <span />
            <button
              type="button"
              className={`align-pad-btn ${
                gridConfig.align === 'left' ? 'align-pad-btn--active' : ''
              }`}
              title="靠左"
              onClick={() => updateGridConfig({ align: 'left' as CellAlign })}
            >
              <ArrowLeft size={12} />
            </button>
            <button
              type="button"
              className={`align-pad-btn ${
                gridConfig.align === 'center' ? 'align-pad-btn--active' : ''
              }`}
              title="居中"
              onClick={() => updateGridConfig({ align: 'center' as CellAlign })}
            >
              <AlignCenter size={12} />
            </button>
            <button
              type="button"
              className={`align-pad-btn ${
                gridConfig.align === 'right' ? 'align-pad-btn--active' : ''
              }`}
              title="靠右"
              onClick={() => updateGridConfig({ align: 'right' as CellAlign })}
            >
              <ArrowRight size={12} />
            </button>
            <span />
            <button
              type="button"
              className={`align-pad-btn ${
                gridConfig.align === 'bottom' ? 'align-pad-btn--active' : ''
              }`}
              title="底部"
              onClick={() => updateGridConfig({ align: 'bottom' as CellAlign })}
            >
              <ArrowDown size={12} />
            </button>
            <span />
          </div>
        </div>
      </section>

      {/* 裁切 */}
      <section className="panel-section">
        <div className="panel-section-title">
          <span>裁切</span>
          <div className="segmented" style={{ padding: 1 }}>
            {(
              [
                { id: 'px', label: 'px' },
                { id: 'percent', label: '%' },
              ] as Array<{ id: CropUnit; label: string }>
            ).map((u) => (
              <button
                key={u.id}
                type="button"
                className={`segmented-btn ${
                  gridConfig.uniformCrop.unit === u.id
                    ? 'segmented-btn--active'
                    : ''
                }`}
                style={{ height: 20, padding: '0 7px', fontSize: 11 }}
                onClick={() =>
                  updateGridConfig({
                    uniformCrop: { ...gridConfig.uniformCrop, unit: u.id },
                  })
                }
              >
                {u.label}
              </button>
            ))}
          </div>
        </div>

        <div className="panel-grid-2">
          {(
            [
              { key: 'top', label: '上' },
              { key: 'bottom', label: '下' },
              { key: 'left', label: '左' },
              { key: 'right', label: '右' },
            ] as const
          ).map((side) => (
            <div key={side.key} className="panel-row" style={{ gap: 6 }}>
              <span className="panel-label">{side.label}</span>
              <input
                type="number"
                className="input input-full"
                style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
                min={0}
                max={cropMax}
                value={gridConfig.uniformCrop[side.key]}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) {
                    updateGridConfig({
                      uniformCrop: {
                        ...gridConfig.uniformCrop,
                        [side.key]: v,
                      },
                    });
                  }
                }}
              />
            </div>
          ))}
        </div>

        <div className="panel-row">
          <span className="panel-label">透明边自动裁切</span>
          <button
            type="button"
            role="switch"
            aria-checked={gridConfig.trim}
            className={`toggle-switch ${
              gridConfig.trim ? 'toggle-switch--checked' : ''
            }`}
            onClick={() => updateGridConfig({ trim: !gridConfig.trim })}
          />
        </div>
      </section>

      {/* 抠图 */}
      <section className="panel-section">
        <div className="panel-section-title">
          <span>抠图</span>
          {singleFrame && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 500,
                  color: hasOverride ? 'var(--accent)' : 'var(--ink-muted)',
                }}
              >
                仅当前帧覆盖
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={hasOverride}
                className={`toggle-switch ${
                  hasOverride ? 'toggle-switch--checked' : ''
                }`}
                onClick={toggleOverride}
              />
            </div>
          )}
        </div>

        <div className="segmented segmented--full">
          {CUTOUT_METHODS.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`segmented-btn ${
                activeCutout.method === m.id ? 'segmented-btn--active' : ''
              }`}
              style={{ padding: '0 4px' }}
              onClick={() => updateActiveCutout({ method: m.id })}
            >
              {m.label}
            </button>
          ))}
        </div>

        {showTolerance && (
          <div className="panel-row">
            <span className="panel-label">容差</span>
            <div className="panel-slider-row">
              <input
                type="range"
                className="range-slider"
                min={0}
                max={765}
                step={1}
                value={activeCutout.tolerance}
                onPointerUp={resetSliderDrag}
                onBlur={resetSliderDrag}
                onChange={(e) =>
                  updateActiveCutout(
                    { tolerance: parseInt(e.target.value, 10) },
                    sliderRecord()
                  )
                }
              />
              <input
                type="number"
                className="input input-num"
                min={0}
                max={765}
                value={activeCutout.tolerance}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) {
                    updateActiveCutout({ tolerance: v }, true);
                  }
                }}
              />
            </div>
          </div>
        )}

        {activeCutout.method === 'picked' && (
          <div className="panel-row">
            <span className="panel-label">背景色</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="color"
                className="color-picker-native"
                value={activeCutout.pickedColor ?? '#ffffff'}
                onChange={(e) =>
                  updateActiveCutout({
                    pickedColor: e.target.value.toUpperCase(),
                  })
                }
                title="选择抠图颜色"
              />
              <span
                style={{
                  fontSize: 11,
                  fontFamily:
                    'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                  color: 'var(--ink-secondary)',
                  minWidth: 54,
                }}
              >
                {activeCutout.pickedColor ?? '未取色'}
              </span>
              <button
                type="button"
                className={`btn btn-sm ${
                  isEyedropperTargetingCurrent ? 'btn-primary' : 'btn-secondary'
                }`}
                onClick={() =>
                  setEyedropperActive(
                    !isEyedropperTargetingCurrent,
                    singleFrame && hasOverride ? singleFrame.id : null
                  )
                }
                title="在画布上吸取颜色"
              >
                <Pipette size={13} />
                <span>吸取</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 帧变换 */}
      {selectedFrames.length >= 1 && (
        <section className="panel-section">
          <div className="panel-section-title">
            <span>帧变换</span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 500,
                color: 'var(--ink-muted)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              已选 {selectedFrames.length}
            </span>
          </div>

          <div className="panel-row">
            <span className="panel-label">翻转</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={`btn btn-sm ${
                  selectedFlipH ? 'btn-primary' : 'btn-secondary'
                }`}
                onClick={() =>
                  updateFrameTransforms(selectedIds, { flipH: !selectedFlipH })
                }
                title="水平翻转"
              >
                <FlipHorizontal2 size={13} />
                <span>水平</span>
              </button>
              <button
                type="button"
                className={`btn btn-sm ${
                  selectedFlipV ? 'btn-primary' : 'btn-secondary'
                }`}
                onClick={() =>
                  updateFrameTransforms(selectedIds, { flipV: !selectedFlipV })
                }
                title="垂直翻转"
              >
                <FlipVertical2 size={13} />
                <span>垂直</span>
              </button>
            </div>
          </div>

          <div className="panel-row">
            <span className="panel-label">不透明度</span>
            <div className="panel-slider-row">
              <input
                type="range"
                className="range-slider"
                min={0}
                max={100}
                step={1}
                value={selectedOpacity}
                onPointerUp={resetSliderDrag}
                onBlur={resetSliderDrag}
                onChange={(e) =>
                  updateFrameTransforms(
                    selectedIds,
                    { opacity: parseInt(e.target.value, 10) },
                    sliderRecord()
                  )
                }
              />
              <input
                type="number"
                className="input input-num"
                min={0}
                max={100}
                value={selectedOpacity}
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) {
                    updateFrameTransforms(selectedIds, { opacity: v }, true);
                  }
                }}
              />
            </div>
          </div>

          <div className="panel-row">
            <span className="panel-label">位置</span>
            <div className="align-pad" role="group" aria-label="格内位置">
              <span />
              <button
                type="button"
                className="align-pad-btn"
                title="上移 (Shift 微调 1px)"
                aria-label="上移"
                onClick={(e) =>
                  updateFrameTransforms(selectedIds, {
                    deltaY: -(e.shiftKey ? 1 : 10),
                  })
                }
              >
                <ArrowUp size={12} />
              </button>
              <span />
              <button
                type="button"
                className="align-pad-btn"
                title="左移 (Shift 微调 1px)"
                aria-label="左移"
                onClick={(e) =>
                  updateFrameTransforms(selectedIds, {
                    deltaX: -(e.shiftKey ? 1 : 10),
                  })
                }
              >
                <ArrowLeft size={12} />
              </button>
              <button
                type="button"
                className="align-pad-btn"
                title="重置位置"
                aria-label="重置位置"
                onClick={() =>
                  updateFrameTransforms(selectedIds, {
                    offsetX: 0,
                    offsetY: 0,
                  })
                }
              >
                <RotateCcw size={11} />
              </button>
              <button
                type="button"
                className="align-pad-btn"
                title="右移 (Shift 微调 1px)"
                aria-label="右移"
                onClick={(e) =>
                  updateFrameTransforms(selectedIds, {
                    deltaX: e.shiftKey ? 1 : 10,
                  })
                }
              >
                <ArrowRight size={12} />
              </button>
              <span />
              <button
                type="button"
                className="align-pad-btn"
                title="下移 (Shift 微调 1px)"
                aria-label="下移"
                onClick={(e) =>
                  updateFrameTransforms(selectedIds, {
                    deltaY: e.shiftKey ? 1 : 10,
                  })
                }
              >
                <ArrowDown size={12} />
              </button>
              <span />
            </div>
          </div>

          <div className="nudge-inputs">
            <div className="nudge-field">
              <span className="panel-label">X</span>
              <input
                type="number"
                className="input"
                min={-4096}
                max={4096}
                value={selectedOffsetX}
                aria-label="水平偏移"
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) {
                    updateFrameTransforms(selectedIds, { offsetX: v }, true);
                  }
                }}
              />
            </div>
            <div className="nudge-field">
              <span className="panel-label">Y</span>
              <input
                type="number"
                className="input"
                min={-4096}
                max={4096}
                value={selectedOffsetY}
                aria-label="垂直偏移"
                onChange={(e) => {
                  const v = parseInt(e.target.value, 10);
                  if (Number.isFinite(v)) {
                    updateFrameTransforms(selectedIds, { offsetY: v }, true);
                  }
                }}
              />
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
