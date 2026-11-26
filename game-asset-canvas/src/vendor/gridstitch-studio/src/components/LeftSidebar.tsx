import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  EyeOff,
  Film,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { downloadBlob, formatDurationShort, previewCache } from '../engine';
import { useAppStore } from '../store/useAppStore';
import {
  BUILT_IN_LAYOUT_TEMPLATES,
  type CutoutConfig,
  type Frame,
  type GridConfig,
  type LayoutTemplate,
  type SortMode,
} from '../types';

export interface LeftSidebarProps {
  onReplaceFrameFile: (frameId: string, file: File) => void;
}

const ROW_HEIGHT = 48;
const OVERSCAN = 6;
const THUMB_DEBOUNCE_MS = 150;

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState<T>(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

function matchesTemplate(grid: GridConfig, tpl: LayoutTemplate): boolean {
  if (grid.columns !== tpl.columns) return false;
  if (grid.minRows !== tpl.rows) return false;
  if (tpl.spacing !== undefined && grid.spacing !== tpl.spacing) return false;
  const gMerged = grid.mergedCells ?? [];
  if (gMerged.length !== tpl.mergedCells.length) return false;
  return tpl.mergedCells.every((tm) =>
    gMerged.some(
      (gm) =>
        gm.row === tm.row &&
        gm.col === tm.col &&
        gm.rowSpan === tm.rowSpan &&
        gm.colSpan === tm.colSpan
    )
  );
}

interface TemplatePreviewProps {
  columns: number;
  rows: number;
  mergedCells: ReadonlyArray<{
    row: number;
    col: number;
    rowSpan: number;
    colSpan: number;
  }>;
}

const TemplatePreviewSvg: React.FC<TemplatePreviewProps> = React.memo(
  ({ columns, rows, mergedCells }) => {
    const rects = useMemo(() => {
      const vw = 64;
      const vh = 42;
      const pad = 3;
      const cols = Math.max(1, Math.min(12, columns));
      const rowCount = Math.max(1, Math.min(12, rows));
      const gap = cols > 6 || rowCount > 6 ? 1.5 : 2.5;
      const cellW = (vw - pad * 2 - gap * (cols - 1)) / cols;
      const cellH = (vh - pad * 2 - gap * (rowCount - 1)) / rowCount;

      const absorbed = new Set<string>();
      const mergeMap = new Map<string, { rowSpan: number; colSpan: number }>();

      for (const m of mergedCells) {
        if (m.row >= rowCount || m.col >= cols) continue;
        const rSpan = Math.min(m.rowSpan, rowCount - m.row);
        const cSpan = Math.min(m.colSpan, cols - m.col);
        mergeMap.set(`${m.row},${m.col}`, {
          rowSpan: rSpan,
          colSpan: cSpan,
        });
        for (let r = m.row; r < m.row + rSpan; r++) {
          for (let c = m.col; c < m.col + cSpan; c++) {
            if (r !== m.row || c !== m.col) {
              absorbed.add(`${r},${c}`);
            }
          }
        }
      }

      const out: Array<{
        key: string;
        x: number;
        y: number;
        w: number;
        h: number;
        hero: boolean;
      }> = [];

      for (let r = 0; r < rowCount; r++) {
        for (let c = 0; c < cols; c++) {
          const k = `${r},${c}`;
          if (absorbed.has(k)) continue;
          const span = mergeMap.get(k) ?? { rowSpan: 1, colSpan: 1 };
          const x = pad + c * (cellW + gap);
          const y = pad + r * (cellH + gap);
          const w = cellW * span.colSpan + gap * (span.colSpan - 1);
          const h = cellH * span.rowSpan + gap * (span.rowSpan - 1);
          out.push({
            key: k,
            x,
            y,
            w,
            h,
            hero: span.rowSpan > 1 || span.colSpan > 1,
          });
        }
      }
      return out;
    }, [columns, rows, mergedCells]);

    return (
      <svg
        className="template-svg"
        viewBox="0 0 64 42"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        {rects.map((r) => (
          <rect
            key={r.key}
            x={r.x}
            y={r.y}
            width={Math.max(1, r.w)}
            height={Math.max(1, r.h)}
            rx={r.hero ? 2.2 : 1.5}
            fill={r.hero ? 'var(--accent)' : 'var(--bg-subtle)'}
            fillOpacity={r.hero ? 0.26 : 1}
            stroke={r.hero ? 'var(--accent)' : 'var(--border-strong)'}
            strokeWidth={r.hero ? 1.2 : 1}
          />
        ))}
      </svg>
    );
  }
);

const CustomTemplateSvg: React.FC = React.memo(() => (
  <svg
    className="template-svg"
    viewBox="0 0 64 42"
    preserveAspectRatio="xMidYMid meet"
    aria-hidden="true"
  >
    {/* 3x2 subtle dashed base grid */}
    {[0, 1].map((r) =>
      [0, 1, 2].map((c) => (
        <rect
          key={`${r}-${c}`}
          x={4 + c * 19.5}
          y={4 + r * 18}
          width={17}
          height={15.5}
          rx={1.5}
          fill="var(--bg-subtle)"
          stroke="var(--border-strong)"
          strokeWidth={1}
          strokeDasharray="2.5 2"
        />
      ))
    )}
    {/* Marquee selection overlay spanning 2x2 */}
    <rect
      x={3.5}
      y={3.5}
      width={37.5}
      height={34.5}
      rx={2.5}
      fill="var(--accent)"
      fillOpacity={0.2}
      stroke="var(--accent)"
      strokeWidth={1.3}
      strokeDasharray="3.5 2"
    />
    {/* Crisp corner handles */}
    <rect x={2} y={2} width={3} height={3} rx={0.6} fill="var(--accent)" />
    <rect x={39.5} y={2} width={3} height={3} rx={0.6} fill="var(--accent)" />
    <rect x={2} y={36.5} width={3} height={3} rx={0.6} fill="var(--accent)" />
    <rect x={39.5} y={36.5} width={3} height={3} rx={0.6} fill="var(--accent)" />
  </svg>
));

interface FrameThumbProps {
  frame: Frame;
  gridConfig: GridConfig;
  cutoutConfig: CutoutConfig;
}

const FrameThumb: React.FC<FrameThumbProps> = React.memo(
  ({ frame, gridConfig, cutoutConfig }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
      const el = canvasRef.current;
      if (!el) return;
      const ctx = el.getContext('2d');
      if (!ctx) return;

      const src = previewCache.get(frame, gridConfig, cutoutConfig);
      const size = 36;
      el.width = size;
      el.height = size;
      ctx.clearRect(0, 0, size, size);
      if (src.width === 0 || src.height === 0) return;

      const scale = Math.min(size / src.width, size / src.height);
      const dw = Math.max(1, Math.round(src.width * scale));
      const dh = Math.max(1, Math.round(src.height * scale));
      const dx = Math.round((size - dw) / 2);
      const dy = Math.round((size - dh) / 2);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, dx, dy, dw, dh);
    }, [frame, gridConfig, cutoutConfig]);

    return (
      <div className="frame-thumb checkerboard checkerboard-sm">
        <canvas
          ref={canvasRef}
          width={36}
          height={36}
          style={{ width: 36, height: 36, display: 'block' }}
        />
        {frame.source.type === 'video' && (
          <span className="frame-video-badge" aria-hidden="true">
            <Film size={9} />
          </span>
        )}
        {frame.excluded && (
          <div
            className="frame-excluded-hatch"
            style={{ position: 'absolute', inset: 0 }}
          />
        )}
      </div>
    );
  }
);

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  onReplaceFrameFile,
}) => {
  const {
    frames,
    gridConfig,
    cutoutConfig,
    selectedIds,
    presets,
    activePresetId,
    customGridMode,
    reorderFrames,
    sortFrames,
    toggleExclude,
    deleteFrames,
    selectFrame,
    setCroppingFrameId,
    requestApplyPreset,
    openSavePresetModal,
    renamePreset,
    deletePreset,
    setDefaultPreset,
    importPresetsJSON,
    exportPresetsJSON,
    applyLayoutTemplate,
    setCustomGridMode,
    enterCustomGridMode,
    pushToast,
  } = useAppStore();

  const [tab, setTab] = useState<'frames' | 'presets'>('frames');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  // Virtual scroll state for frame list
  const listRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);

  // Hidden file inputs
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetIdRef = useRef<string | null>(null);
  const importPresetInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el || tab !== 'frames') return;
    setViewportHeight(el.clientHeight || 600);

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height;
      if (h) setViewportHeight(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Only pass pixel-affecting grid fields & cutout to FrameThumb, debounced by 150ms
  const pixelGridConfig = useMemo<GridConfig>(
    () => ({
      ...gridConfig,
      uniformCrop: gridConfig.uniformCrop,
      trim: gridConfig.trim,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gridConfig.uniformCrop, gridConfig.trim]
  );
  const debouncedThumbGrid = useDebouncedValue(
    pixelGridConfig,
    THUMB_DEBOUNCE_MS
  );
  const debouncedThumbCutout = useDebouncedValue(
    cutoutConfig,
    THUMB_DEBOUNCE_MS
  );

  const activeIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    let n = 1;
    for (const f of frames) {
      if (!f.excluded) {
        map.set(f.id, n++);
      }
    }
    return map;
  }, [frames]);

  const allSelectedExcluded = useMemo(() => {
    if (selectedIds.length === 0) return false;
    return frames
      .filter((f) => selectedSet.has(f.id))
      .every((f) => f.excluded);
  }, [frames, selectedIds.length, selectedSet]);

  const totalHeight = frames.length * ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIndex = Math.min(
    frames.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN
  );
  const visibleFrames = frames.slice(startIndex, endIndex);

  const handleSortChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value as SortMode | '';
    if (!val) return;
    sortFrames(val);
    e.target.value = '';
  };

  const triggerReplaceFrame = (frameId: string) => {
    replaceTargetIdRef.current = frameId;
    if (replaceInputRef.current) {
      replaceInputRef.current.value = '';
      replaceInputRef.current.click();
    }
  };

  const handleReplaceInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = replaceTargetIdRef.current;
    if (file && targetId) {
      onReplaceFrameFile(targetId, file);
    }
    e.target.value = '';
  };

  const handleImportPresetsFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        importPresetsJSON(reader.result);
      }
    };
    reader.onerror = () => {
      pushToast('读取预设文件失败', 'error');
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleExportPresets = () => {
    if (presets.length === 0) {
      pushToast('暂无可导出的预设', 'warn');
      return;
    }
    const json = exportPresetsJSON();
    const blob = new Blob([json], { type: 'application/json' });
    downloadBlob(blob, 'gridstitch-presets.json');
    pushToast('已导出预设 JSON', 'info');
  };

  const startRename = (id: string, currentName: string) => {
    setRenamingId(id);
    setRenameValue(currentName);
  };

  const commitRename = () => {
    if (renamingId && renameValue.trim()) {
      renamePreset(renamingId, renameValue.trim());
    }
    setRenamingId(null);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*,video/*,.mp4,.webm,.mov"
        style={{ display: 'none' }}
        onChange={handleReplaceInputChange}
      />
      <input
        ref={importPresetInputRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={handleImportPresetsFile}
      />

      {/* Top 2-tab segmented switcher */}
      <div className="panel-header">
        <div className="segmented segmented--full">
          <button
            type="button"
            className={`segmented-btn ${tab === 'frames' ? 'segmented-btn--active' : ''}`}
            onClick={() => setTab('frames')}
          >
            帧 ({frames.length})
          </button>
          <button
            type="button"
            className={`segmented-btn ${tab === 'presets' ? 'segmented-btn--active' : ''}`}
            onClick={() => setTab('presets')}
          >
            模板
          </button>
        </div>
      </div>

      {tab === 'frames' ? (
        <>
          <div className="panel-header" style={{ padding: '6px 8px' }}>
            <select
              className="select"
              style={{ flex: 1, minWidth: 0, height: 26 }}
              defaultValue=""
              disabled={frames.length <= 1}
              onChange={handleSortChange}
              aria-label="排序"
            >
              <option value="" disabled>
                排序
              </option>
              <option value="natural">自然排序</option>
              <option value="reverse">反转</option>
              <option value="upload">初始顺序</option>
              <option value="width-asc">宽 ↑</option>
              <option value="width-desc">宽 ↓</option>
              <option value="height-asc">高 ↑</option>
              <option value="height-desc">高 ↓</option>
              <option value="area-asc">面积 ↑</option>
              <option value="area-desc">面积 ↓</option>
            </select>

            {selectedIds.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <button
                  type="button"
                  className="btn-icon btn-sm"
                  onClick={() => toggleExclude(selectedIds)}
                  title={allSelectedExcluded ? '恢复选中帧' : '排除选中帧'}
                >
                  {allSelectedExcluded ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
                <button
                  type="button"
                  className="btn-icon btn-sm"
                  onClick={() => deleteFrames(selectedIds)}
                  title="删除选中帧"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            )}
          </div>

          <div
            ref={listRef}
            className="panel-scroll"
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          >
            {frames.length === 0 ? (
              <div
                style={{
                  padding: '32px 12px',
                  textAlign: 'center',
                  color: 'var(--ink-muted)',
                  fontSize: 12,
                }}
              >
                暂无帧
              </div>
            ) : (
              <div style={{ height: totalHeight, position: 'relative' }}>
                <div
                  style={{
                    position: 'absolute',
                    top: startIndex * ROW_HEIGHT,
                    left: 0,
                    right: 0,
                  }}
                >
                  {visibleFrames.map((frame, offset) => {
                    const index = startIndex + offset;
                    const isSelected = selectedSet.has(frame.id);
                    const activeNum = activeIndexMap.get(frame.id);
                    const rowCls = [
                      'frame-row',
                      isSelected ? 'frame-row--selected' : '',
                      frame.excluded ? 'frame-row--excluded' : '',
                      dragOverIndex === index ? 'frame-row--drag-over' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');

                    return (
                      <div
                        key={frame.id}
                        className={rowCls}
                        draggable
                        onClick={(e) =>
                          selectFrame(frame.id, {
                            shift: e.shiftKey,
                            ctrl: e.ctrlKey || e.metaKey,
                          })
                        }
                        onDoubleClick={() => setCroppingFrameId(frame.id)}
                        onDragStart={(e) => {
                          setDragIndex(index);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData(
                            'application/x-gridstitch-frame',
                            String(index)
                          );
                          e.dataTransfer.setData('text/plain', String(index));
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverIndex !== index) {
                            setDragOverIndex(index);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverIndex === index) {
                            setDragOverIndex(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const from =
                            dragIndex !== null
                              ? dragIndex
                              : Number(e.dataTransfer.getData('text/plain'));
                          if (Number.isInteger(from) && from !== index) {
                            reorderFrames(from, index);
                          }
                          setDragIndex(null);
                          setDragOverIndex(null);
                        }}
                        onDragEnd={() => {
                          setDragIndex(null);
                          setDragOverIndex(null);
                        }}
                      >
                        <FrameThumb
                          frame={frame}
                          gridConfig={debouncedThumbGrid}
                          cutoutConfig={debouncedThumbCutout}
                        />

                        <div className="frame-meta">
                          <div
                            className="frame-name"
                            title={frame.source.fileName}
                          >
                            {frame.source.fileName}
                          </div>
                          <div className="frame-dims">
                            {frame.width}×{frame.height}
                            {frame.source.type === 'video' &&
                            frame.source.duration
                              ? ` · ${formatDurationShort(frame.source.duration)}`
                              : ''}
                          </div>
                        </div>

                        {activeNum !== undefined ? (
                          <span className="frame-badge">{activeNum}</span>
                        ) : (
                          <span
                            style={{
                              fontSize: 11,
                              color: 'var(--ink-muted)',
                              minWidth: 16,
                              textAlign: 'center',
                            }}
                          >
                            —
                          </span>
                        )}

                        <div
                          className="frame-row-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="btn-icon btn-xs"
                            title="替换此格"
                            onClick={() => triggerReplaceFrame(frame.id)}
                          >
                            <RefreshCw size={12} />
                          </button>
                          <button
                            type="button"
                            className="btn-icon btn-xs"
                            title={frame.excluded ? '恢复' : '排除'}
                            onClick={() => toggleExclude([frame.id])}
                          >
                            {frame.excluded ? (
                              <Eye size={12} />
                            ) : (
                              <EyeOff size={12} />
                            )}
                          </button>
                          <button
                            type="button"
                            className="btn-icon btn-xs"
                            title="删除"
                            onClick={() => deleteFrames([frame.id])}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div
            className="panel-header"
            style={{ padding: '6px 10px', borderBottom: '1px solid var(--border)' }}
          >
            <span className="panel-section-title">模板列表</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={() => openSavePresetModal(true)}
                title="保存当前配置为模板"
              >
                <Plus size={12} />
                <span>保存</span>
              </button>
              <button
                type="button"
                className="btn-icon btn-xs"
                title="导入模板 JSON"
                onClick={() => importPresetInputRef.current?.click()}
              >
                <Upload size={13} />
              </button>
              <button
                type="button"
                className="btn-icon btn-xs"
                title="导出模板 JSON"
                onClick={handleExportPresets}
              >
                <Download size={13} />
              </button>
            </div>
          </div>

          <div className="panel-scroll">
            <section className="panel-section">
              <div className="template-grid">
                {/* 1. Custom interactive grid editor card */}
                <button
                  type="button"
                  className={`template-card ${
                    customGridMode ? 'template-card--active' : ''
                  }`}
                  onClick={() =>
                    customGridMode
                      ? setCustomGridMode(false)
                      : enterCustomGridMode()
                  }
                  title="自定义网格"
                >
                  <CustomTemplateSvg />
                  <span className="template-name">自定义</span>
                </button>

                {/* 2. User-saved presets rendered as visual SVG cards */}
                {presets.map((p) => {
                  const isActive = !customGridMode && p.id === activePresetId;
                  const isRenaming = renamingId === p.id;
                  const maxMergeRow = p.gridConfig.mergedCells.reduce(
                    (m, c) => Math.max(m, c.row + c.rowSpan),
                    0
                  );
                  const previewRows = Math.max(
                    2,
                    p.gridConfig.minRows || 0,
                    maxMergeRow
                  );

                  return (
                    <div
                      key={p.id}
                      role="button"
                      tabIndex={0}
                      className={`template-card ${
                        isActive ? 'template-card--active' : ''
                      }`}
                      onClick={() => {
                        if (!isRenaming) requestApplyPreset(p);
                      }}
                      onKeyDown={(e) => {
                        if (
                          !isRenaming &&
                          (e.key === 'Enter' || e.key === ' ')
                        ) {
                          e.preventDefault();
                          requestApplyPreset(p);
                        }
                      }}
                      title={p.name}
                    >
                      {p.isDefault && (
                        <span className="template-card-badge" title="默认">
                          <Star size={10} fill="currentColor" />
                        </span>
                      )}

                      <div
                        className="template-card-actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="btn-icon btn-xs"
                          style={
                            p.isDefault ? { color: 'var(--accent)' } : undefined
                          }
                          title={p.isDefault ? '取消默认' : '设为默认'}
                          onClick={() => setDefaultPreset(p.id)}
                        >
                          <Star
                            size={11}
                            fill={p.isDefault ? 'currentColor' : 'none'}
                          />
                        </button>
                        {isRenaming ? (
                          <button
                            type="button"
                            className="btn-icon btn-xs"
                            title="确认"
                            onClick={commitRename}
                          >
                            <Check size={11} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn-icon btn-xs"
                            title="重命名"
                            onClick={() => startRename(p.id, p.name)}
                          >
                            <Pencil size={11} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-icon btn-xs"
                          title="删除"
                          onClick={() => deletePreset(p.id)}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>

                      <TemplatePreviewSvg
                        columns={p.gridConfig.columns}
                        rows={previewRows}
                        mergedCells={p.gridConfig.mergedCells}
                      />

                      {isRenaming ? (
                        <input
                          type="text"
                          className="input input-full"
                          style={{
                            height: 20,
                            padding: '0 4px',
                            fontSize: 11,
                            textAlign: 'center',
                          }}
                          value={renameValue}
                          maxLength={64}
                          autoFocus
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onBlur={commitRename}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                        />
                      ) : (
                        <span className="template-name">{p.name}</span>
                      )}
                    </div>
                  );
                })}

                {/* 3. Built-in layout templates */}
                {BUILT_IN_LAYOUT_TEMPLATES.map((tpl) => {
                  const active =
                    !customGridMode &&
                    !activePresetId &&
                    matchesTemplate(gridConfig, tpl);
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      className={`template-card ${
                        active ? 'template-card--active' : ''
                      }`}
                      onClick={() => applyLayoutTemplate(tpl)}
                      title={tpl.name}
                    >
                      <TemplatePreviewSvg
                        columns={tpl.columns}
                        rows={tpl.rows}
                        mergedCells={tpl.mergedCells}
                      />
                      <span className="template-name">{tpl.name}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
