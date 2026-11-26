import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  CopyPlus,
  Crosshair,
  Eye,
  Grid,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Scissors,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { FrameEditParams, FrameItem, GlobalLayerConfig } from '../types/FrameStudio';
import {
  detectDuplicateFrames,
  detectJumpFrames,
  detectLoopTail,
  selectEveryNthIndices,
} from '../utils/similarity';
import { formatFileSize, formatTimecode } from '../utils/timecode';
import { applyEditsToFrameItem, importImagesAsFrames, importZipAsFrames } from '../utils/mediaEngine';
import { FrameEditor } from './FrameEditor';

interface StepOrganizeProps {
  frames: FrameItem[];
  onFramesChange: (frames: FrameItem[]) => void;
  fps: number;
  onFpsChange: (fps: number) => void;
  globalLayer: GlobalLayerConfig;
  onGlobalLayerChange: (layer: GlobalLayerConfig) => void;
  onRequestConfirm: (opts: {
    title: string;
    detail: string;
    confirmLabel: string;
    onConfirm: () => void;
  }) => void;
  onNotify: (message: string) => void;
}

export function StepOrganize({
  frames,
  onFramesChange,
  fps,
  onFpsChange,
  globalLayer,
  onGlobalLayerChange,
  onRequestConfirm,
  onNotify,
}: StepOrganizeProps) {
  const appendInputRef = useRef<HTMLInputElement | null>(null);
  // Anchor frame index for shift-range selection in the organize grid
  const lastClickedIndexRef = useRef<number | null>(null);

  const [mode, setMode] = useState<'organize' | 'edit'>('organize');
  const [displaySource, setDisplaySource] = useState<'edited' | 'original'>('edited');
  const [threshold, setThreshold] = useState<number>(100);
  const [activeEditIndex, setActiveEditIndex] = useState<number>(0);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Edit scope: the frame editor only shows the frames chosen when entering it
  // (selected frames, or the single frame whose hover edit button was clicked).
  // Stored as uids so edits applied to `frames` propagate into the scope view.
  const [editScopeUids, setEditScopeUids] = useState<string[] | null>(null);

  // Decimation dropdown state (moved from row 2, now a dropdown in row 1)
  const [decimateMenuOpen, setDecimateMenuOpen] = useState(false);
  const [pickFramePanelOpen, setPickFramePanelOpen] = useState(false);
  const [pickFrameCount, setPickFrameCount] = useState(8);

  // Drag-and-drop reorder state
  const [dragFromIndex, setDragFromIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // Bottom animation preview — only the selected frames when any are selected, else all
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [previewFps, setPreviewFps] = useState(fps);

  const previewFrames = useMemo(
    () => (frames.some((f) => f.selected) ? frames.filter((f) => f.selected) : frames),
    [frames]
  );

  // Frames visible inside the editor; falls back to all frames when the scope
  // is empty (all scoped frames removed) or before a scope is set.
  const editFrames = useMemo(() => {
    if (!editScopeUids) return frames;
    const mapped = editScopeUids
      .map((uid) => frames.find((f) => f.uid === uid))
      .filter((f): f is FrameItem => Boolean(f));
    return mapped.length > 0 ? mapped : frames;
  }, [editScopeUids, frames]);

  // Position of each scoped frame in the full list, for editor labels (#001 …)
  const editGlobalIndices = useMemo(
    () => editFrames.map((f) => frames.findIndex((g) => g.uid === f.uid)),
    [editFrames, frames]
  );

  useEffect(() => {
    setPreviewFps(fps);
  }, [fps]);

  useEffect(() => {
    if (previewFrames.length === 0) {
      setPreviewIdx(0);
      setPreviewPlaying(false);
      return;
    }
    if (previewIdx >= previewFrames.length) {
      setPreviewIdx(0);
    }
    if (activeEditIndex >= editFrames.length) {
      setActiveEditIndex(Math.max(0, editFrames.length - 1));
    }
  }, [previewFrames.length, editFrames.length, previewIdx, activeEditIndex]);

  useEffect(() => {
    if (!previewPlaying || previewFrames.length <= 1) return;
    const intervalMs = Math.max(16, Math.round(1000 / Math.max(1, previewFps)));
    const id = window.setInterval(() => {
      setPreviewIdx((prev) => (prev + 1) % previewFrames.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [previewPlaying, previewFps, previewFrames.length]);

  const selectedFrames = useMemo(() => frames.filter((f) => f.selected), [frames]);
  const selectedCount = selectedFrames.length;
  const allSelected = frames.length > 0 && selectedCount === frames.length;

  // Keyboard shortcuts (Lightbox + Organize mode)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if (lightboxIndex !== null) {
        if (e.key === 'Escape') {
          setLightboxIndex(null);
        } else if (e.key === 'ArrowLeft') {
          setLightboxIndex((i) => (i !== null ? Math.max(0, i - 1) : null));
        } else if (e.key === 'ArrowRight') {
          setLightboxIndex((i) =>
            i !== null ? Math.min(frames.length - 1, i + 1) : null
          );
        }
        return;
      }

      if (isInput || mode !== 'organize') return;

      if (e.key === ' ') {
        e.preventDefault();
        setPreviewPlaying((p) => !p);
      } else if (e.key.toLowerCase() === 'a' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        toggleSelectAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const getThumbUrl = (f: FrameItem) =>
    displaySource === 'edited' && f.editedThumbUrl
      ? f.editedThumbUrl
      : f.originalThumbUrl;

  const getFullUrl = (f: FrameItem) =>
    displaySource === 'edited' && f.editedUrl ? f.editedUrl : f.originalUrl;

  const toggleSelect = (idx: number, shiftKey = false) => {
    const anchor = lastClickedIndexRef.current;
    if (shiftKey && anchor !== null && anchor !== idx) {
      // Shift+click: select the whole range from the last clicked frame
      const lo = Math.min(anchor, idx);
      const hi = Math.max(anchor, idx);
      onFramesChange(frames.map((f, i) => (i >= lo && i <= hi ? { ...f, selected: true } : f)));
      return;
    }
    lastClickedIndexRef.current = idx;
    const next = frames.map((f, i) => (i === idx ? { ...f, selected: !f.selected } : f));
    onFramesChange(next);
  };

  const toggleSelectAll = () => {
    const targetVal = !allSelected;
    onFramesChange(frames.map((f) => ({ ...f, selected: targetVal })));
  };

  const runJumpDetect = () => {
    const res = detectJumpFrames(
      frames.map((f) => f.grayscaleSig),
      threshold
    );
    if (res.adjusted) setThreshold(res.threshold);
    const hitSet = new Set(res.indices);
    onFramesChange(
      frames.map((f, i) => ({
        ...f,
        selected: hitSet.has(i),
        marker: hitSet.has(i) ? 'jump' : null,
      }))
    );
    onNotify(
      res.indices.length > 0
        ? res.adjusted
          ? `阈值调整为 ${res.threshold} · 跳变帧 ${res.indices.length}`
          : `跳变帧 ${res.indices.length}`
        : '未命中跳变帧'
    );
  };

  const runDuplicateDetect = () => {
    const res = detectDuplicateFrames(
      frames.map((f) => f.grayscaleSig),
      threshold
    );
    if (res.adjusted) setThreshold(res.threshold);
    const hitSet = new Set(res.indices);
    onFramesChange(
      frames.map((f, i) => ({
        ...f,
        selected: hitSet.has(i),
        marker: hitSet.has(i) ? 'duplicate' : null,
      }))
    );
    onNotify(
      res.indices.length > 0
        ? res.adjusted
          ? `阈值调整为 ${res.threshold} · 重复帧 ${res.indices.length}`
          : `重复帧 ${res.indices.length}`
        : '未命中重复帧'
    );
  };

  const runLoopDetect = () => {
    const res = detectLoopTail(
      frames.map((f) => f.grayscaleSig),
      threshold
    );
    if (res.adjusted) setThreshold(res.threshold);
    const hitSet = new Set(res.indices);
    onFramesChange(
      frames.map((f, i) => ({
        ...f,
        selected: hitSet.has(i),
        marker: hitSet.has(i) ? 'loop' : null,
      }))
    );
    onNotify(
      res.loopIndex !== null
        ? `循环点 #${String(res.loopIndex + 1).padStart(3, '0')} · 冗余 ${res.indices.length} 帧`
        : '未命中循环点'
    );
  };

  const closeDecimateMenu = () => {
    setDecimateMenuOpen(false);
    setPickFramePanelOpen(false);
  };

  const applyDecimation = (step: number) => {
    const kept = new Set(selectEveryNthIndices(frames.length, step));
    onFramesChange(frames.map((f, i) => ({ ...f, selected: kept.has(i) })));
    onNotify(`已选中 ${kept.size} 帧 (每 ${step} 帧留 1)`);
    closeDecimateMenu();
  };

  // Pick `count` frames evenly spaced across the current list
  const pickUniformIndices = (total: number, count: number): number[] => {
    if (total <= 0 || count <= 0) return [];
    if (count >= total) return Array.from({ length: total }, (_, i) => i);
    if (count === 1) return [Math.floor((total - 1) / 2)];
    return Array.from({ length: count }, (_, i) => Math.round((i * (total - 1)) / (count - 1)));
  };

  const applyPickFrames = (count: number) => {
    const kept = new Set(pickUniformIndices(frames.length, count));
    onFramesChange(frames.map((f, i) => ({ ...f, selected: kept.has(i) })));
    onNotify(`已选中 ${kept.size} 帧 (指定 ${count} 帧)`);
    closeDecimateMenu();
  };

  const autoSortFrames = () => {
    const sorted = [...frames].sort((a, b) => a.originalIndex - b.originalIndex);
    onFramesChange(sorted);
    onNotify('已恢复原始顺序');
  };

  const reverseFrames = () => {
    onFramesChange([...frames].reverse());
  };

  const duplicateSelectedFrames = () => {
    if (selectedCount === 0) return;
    const next: FrameItem[] = [];
    for (const f of frames) {
      next.push(f);
      if (f.selected) {
        const cloneOriginalUrl = URL.createObjectURL(f.originalBlob);
        const cloneEditedUrl = f.editedBlob ? URL.createObjectURL(f.editedBlob) : null;
        next.push({
          ...f,
          uid: `${f.uid}_copy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          originalUrl: cloneOriginalUrl,
          originalThumbUrl: f.originalThumbUrl,
          editedUrl: cloneEditedUrl,
          editedThumbUrl: f.editedThumbUrl,
          selected: false,
        });
      }
    }
    onFramesChange(next);
    onNotify(`已复制 ${selectedCount} 帧`);
  };

  const deleteSelectedFrames = () => {
    if (selectedCount === 0) return;
    onRequestConfirm({
      title: '删除选中帧',
      detail: `确认删除选中的 ${selectedCount} 帧`,
      confirmLabel: '确认删除',
      onConfirm: () => {
        onFramesChange(frames.filter((f) => !f.selected));
        onNotify(`已删除 ${selectedCount} 帧`);
      },
    });
  };

  const deleteSingleFrame = (idx: number) => {
    onFramesChange(frames.filter((_, i) => i !== idx));
  };

  const handleAppendFiles = async (fileList: FileList) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    try {
      const startIndex = frames.length;
      const first = files[0];
      const added =
        first.name.toLowerCase().endsWith('.zip')
          ? await importZipAsFrames(first, startIndex)
          : await importImagesAsFrames(files, startIndex);
      if (added.length > 0) {
        onFramesChange([...frames, ...added]);
        onNotify(`追加 ${added.length} 帧`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '导入失败');
    }
  };

  // Drag reorder supporting multi-select drag (PRD S2-07)
  const handleDropOnCard = (targetIdx: number) => {
    if (dragFromIndex === null || dragFromIndex === targetIdx) {
      setDragFromIndex(null);
      setDragOverIndex(null);
      return;
    }

    const draggedIsSelected = frames[dragFromIndex]?.selected;
    if (draggedIsSelected && selectedCount > 1) {
      const moving = frames.filter((f) => f.selected);
      const remaining = frames.filter((f) => !f.selected);
      const targetUid = frames[targetIdx].uid;
      let insertAt = remaining.findIndex((f) => f.uid === targetUid);
      if (insertAt === -1) insertAt = remaining.length;
      else if (dragFromIndex < targetIdx) insertAt += 1;
      remaining.splice(insertAt, 0, ...moving);
      onFramesChange(remaining);
    } else {
      const next = [...frames];
      const [moved] = next.splice(dragFromIndex, 1);
      next.splice(targetIdx, 0, moved);
      onFramesChange(next);
    }

    setDragFromIndex(null);
    setDragOverIndex(null);
  };

  // Map an index inside the editor scope back to the global frames array (by uid)
  const mapEditIndexToGlobal = (editIdx: number) => {
    const target = editFrames[editIdx];
    if (!target) return -1;
    return frames.findIndex((f) => f.uid === target.uid);
  };

  const handleApplyCurrentEdit = async (
    index: number,
    params: FrameEditParams,
    brushMask: HTMLCanvasElement | null
  ) => {
    const globalIndex = mapEditIndexToGlobal(index);
    if (globalIndex < 0) return;
    const target = frames[globalIndex];
    if (!target) return;
    const updated = await applyEditsToFrameItem(target, params, globalLayer, brushMask);
    const next = frames.map((f, i) => (i === globalIndex ? updated : f));
    onFramesChange(next);
    setDisplaySource('edited');
    onNotify(`已更新 #${String(globalIndex + 1).padStart(3, '0')}`);
  };

  const handleApplyBatchEdit = async (
    params: FrameEditParams,
    brushMask: HTMLCanvasElement | null
  ) => {
    // Apply to the frames selected within the current editor scope
    const scopeSelected = new Set(
      editFrames.filter((f) => f.selected).map((f) => f.uid)
    );
    const next = [...frames];
    let count = 0;
    for (let i = 0; i < next.length; i++) {
      if (scopeSelected.has(next[i].uid)) {
        next[i] = await applyEditsToFrameItem(next[i], params, globalLayer, brushMask);
        count++;
      }
    }
    onFramesChange(next);
    setDisplaySource('edited');
    onNotify(`已批量应用至 ${count} 帧`);
  };

  const handleRevertOriginal = (index: number) => {
    const globalIndex = mapEditIndexToGlobal(index);
    if (globalIndex < 0) return;
    const next = frames.map((f, i) => {
      if (i !== globalIndex) return f;
      if (f.editedUrl) URL.revokeObjectURL(f.editedUrl);
      if (f.editedThumbUrl) URL.revokeObjectURL(f.editedThumbUrl);
      return {
        ...f,
        editedBlob: null,
        editedUrl: null,
        editedThumbUrl: null,
        editParams: undefined,
        editBrushMaskUrl: null,
      };
    });
    onFramesChange(next);
    onNotify(`已还原 #${String(globalIndex + 1).padStart(3, '0')}`);
  };

  const openEditorForSelected = () => {
    const selected = frames.filter((f) => f.selected);
    setEditScopeUids(selected.length > 0 ? selected.map((f) => f.uid) : null);
    setActiveEditIndex(0);
    setMode('edit');
  };

  const currentPreviewFrame = previewFrames[previewIdx] ?? previewFrames[0];

  return (
    <div className="h-full min-h-0 flex flex-col rounded-xl bg-white border border-[#D9E6FA] overflow-hidden">
      <input
        ref={appendInputRef}
        type="file"
        multiple
        accept="image/*,.zip"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleAppendFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Scrollable content area — the animation preview stays fixed at the bottom */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-4 pb-3 space-y-4">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Mode Segmented Control */}
          <div className="inline-flex items-center p-1 rounded-lg bg-[#EFF6FF]">
            <button
              type="button"
              onClick={() => setMode('organize')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'organize'
                  ? 'bg-white text-[#1D4ED8] shadow-xs'
                  : 'text-[#4A658C] hover:text-[#0F2140]'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
              整理
            </button>
            <button
              type="button"
              onClick={openEditorForSelected}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'edit'
                  ? 'bg-white text-[#1D4ED8] shadow-xs'
                  : 'text-[#4A658C] hover:text-[#0F2140]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              帧编辑
            </button>
          </div>

          {/* Display Source Toggle (S2-06) */}
          <div className="inline-flex items-center p-1 rounded-lg bg-[#F4F8FF] border border-[#E2ECFA]">
            <button
              type="button"
              onClick={() => setDisplaySource('edited')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                displaySource === 'edited'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#4A658C] hover:text-[#0F2140]'
              }`}
            >
              编辑画面
            </button>
            <button
              type="button"
              onClick={() => setDisplaySource('original')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                displaySource === 'original'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-[#4A658C] hover:text-[#0F2140]'
              }`}
            >
              原始画面
            </button>
          </div>

          <button
            type="button"
            onClick={() => appendInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-[#BFDBFE] rounded-lg hover:bg-[#EFF6FF] transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            追加素材
          </button>
        </div>
      </div>

      {/* High frame count quick dedupe bar (PRD S2-50) */}
      {frames.length >= 350 && mode === 'organize' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE]">
          <span className="text-xs font-medium text-[#1E3A8A] tabular-nums">
            共 {frames.length} 帧
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={runDuplicateDetect}
              className="px-3 py-1 text-xs font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8]"
            >
              一键查重
            </button>
            <button
              type="button"
              onClick={() => applyDecimation(2)}
              className="px-3 py-1 text-xs font-medium text-[#1D4ED8] bg-white border border-[#BFDBFE] rounded-md hover:bg-[#F5F9FF]"
            >
              均匀抽帧
            </button>
          </div>
        </div>
      )}

      {mode === 'edit' ? (
        <FrameEditor
          frames={editFrames}
          activeIndex={activeEditIndex}
          globalIndices={editGlobalIndices}
          onActiveIndexChange={setActiveEditIndex}
          globalLayer={globalLayer}
          onGlobalLayerChange={onGlobalLayerChange}
          onApplyCurrent={handleApplyCurrentEdit}
          onApplySelected={handleApplyBatchEdit}
          onRevertOriginal={handleRevertOriginal}
          onCloseEditor={() => {
            setEditScopeUids(null);
            setMode('organize');
          }}
        />
      ) : (
        <>
          {/* Organize Toolbar */}
          <div className="rounded-xl bg-[#F4F8FF] border border-[#DFEAFA] p-3 space-y-2.5">
            {/* Row 1: Detection */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Detection group */}
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#D9E6FA] text-xs">
                  <span className="text-[#4A658C] whitespace-nowrap">相似度</span>
                  <input
                    type="number"
                    aria-label="相似度阈值"
                    min={1}
                    max={100}
                    value={threshold}
                    onChange={(e) =>
                      setThreshold(Math.max(1, Math.min(100, Number(e.target.value) || 1)))
                    }
                    className="w-11 text-right font-mono font-medium text-[#0F2140] focus:outline-none tabular-nums"
                  />
                  <span className="text-[#738EB5]">%</span>
                </label>

                <button
                  type="button"
                  onClick={runJumpDetect}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] bg-white border border-[#D9E6FA] rounded-lg hover:bg-[#EFF6FF] hover:border-[#93C5FD] transition-colors whitespace-nowrap"
                >
                  <Zap className="w-3.5 h-3.5 text-[#2563EB]" />
                  跳变帧
                </button>
                <button
                  type="button"
                  onClick={runDuplicateDetect}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] bg-white border border-[#D9E6FA] rounded-lg hover:bg-[#EFF6FF] hover:border-[#93C5FD] transition-colors whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5 text-[#2563EB]" />
                  重复帧
                </button>
                <button
                  type="button"
                  onClick={runLoopDetect}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] bg-white border border-[#D9E6FA] rounded-lg hover:bg-[#EFF6FF] hover:border-[#93C5FD] transition-colors whitespace-nowrap"
                >
                  <Repeat className="w-3.5 h-3.5 text-[#2563EB]" />
                  循环帧
                </button>
              </div>

              {/* Decimate dropdown — moved up from row 2 */}
              <div className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={decimateMenuOpen}
                  onClick={() => {
                    setDecimateMenuOpen((v) => !v);
                    setPickFramePanelOpen(false);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-[#BFDBFE] rounded-lg hover:bg-[#EFF6FF] transition-colors whitespace-nowrap"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  减帧
                  <ChevronDown
                    className={`w-3 h-3 transition-transform ${decimateMenuOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                {decimateMenuOpen && (
                  <>
                    {/* Click-away overlay */}
                    <div className="fixed inset-0 z-10" onClick={closeDecimateMenu} />

                    <div
                      role="menu"
                      className="absolute right-0 top-full mt-1.5 z-20 w-48 rounded-xl bg-white border border-[#D9E6FA] shadow-[0_8px_24px_rgba(15,33,64,0.12)] p-1.5"
                    >
                      {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                        <button
                          key={n}
                          type="button"
                          role="menuitem"
                          onClick={() => applyDecimation(n)}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] rounded-lg hover:bg-[#EFF6FF] transition-colors tabular-nums"
                        >
                          <span>每 {n} 帧留 1</span>
                          <span className="font-mono text-[10px] text-[#738EB5]">
                            ≈{Math.ceil(frames.length / n)} 帧
                          </span>
                        </button>
                      ))}

                      <div className="my-1 border-t border-[#E2ECFA]" />

                      {!pickFramePanelOpen ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => setPickFramePanelOpen(true)}
                          className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] rounded-lg hover:bg-[#EFF6FF] transition-colors"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                          指定帧…
                        </button>
                      ) : (
                        <div className="px-2 py-1.5 space-y-2">
                          <div className="flex items-center justify-between text-xs font-medium text-[#1E3A8A]">
                            <span>平均抽取</span>
                            <span className="font-mono text-[#1D4ED8] tabular-nums">
                              {Math.min(pickFrameCount, Math.max(1, frames.length))} 帧
                            </span>
                          </div>
                          <input
                            type="range"
                            aria-label="指定抽取帧数"
                            min={1}
                            max={Math.max(1, frames.length)}
                            value={Math.min(pickFrameCount, Math.max(1, frames.length))}
                            onChange={(e) => setPickFrameCount(Number(e.target.value))}
                            className="w-full accent-[#2563EB]"
                          />
                          <button
                            type="button"
                            disabled={frames.length === 0}
                            onClick={() =>
                              applyPickFrames(
                                Math.min(pickFrameCount, Math.max(1, frames.length))
                              )
                            }
                            className="w-full px-2 py-1.5 text-xs font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors disabled:opacity-40"
                          >
                            应用
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Row 2: Selection, Decimation, Sequence Operations */}
            <div className="pt-2 border-t border-[#E2ECFA] flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] bg-white border border-[#D9E6FA] rounded-lg hover:bg-[#EFF6FF] transition-colors whitespace-nowrap"
                >
                  {allSelected ? (
                    <CheckSquare className="w-3.5 h-3.5 text-[#2563EB]" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-[#4A658C]" />
                  )}
                  {allSelected ? '取消全选' : '全选'}
                </button>

                <span
                  data-testid="selected-counter"
                  className="text-xs font-mono text-[#4A658C] px-1.5 tabular-nums whitespace-nowrap"
                >
                  已选 {selectedCount}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={autoSortFrames}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] bg-white border border-[#D9E6FA] rounded-lg hover:bg-[#EFF6FF] transition-colors whitespace-nowrap"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-[#2563EB]" />
                  自动排序
                </button>
                <button
                  type="button"
                  onClick={reverseFrames}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] bg-white border border-[#D9E6FA] rounded-lg hover:bg-[#EFF6FF] transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#2563EB]" />
                  翻转
                </button>
                <button
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={duplicateSelectedFrames}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] bg-white border border-[#D9E6FA] rounded-lg hover:bg-[#EFF6FF] transition-colors whitespace-nowrap disabled:opacity-40"
                >
                  <CopyPlus className="w-3.5 h-3.5 text-[#2563EB]" />
                  复制
                </button>
                <button
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={deleteSelectedFrames}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E3A8A] bg-white border border-[#BFDBFE] rounded-lg hover:bg-[#DBEAFE] transition-colors whitespace-nowrap disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#1D4ED8]" />
                  删除选中
                </button>
              </div>
            </div>
          </div>

          {/* Frame Grid */}
          {frames.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#738EB5]">暂无帧</div>
          ) : (
            <div
              data-testid="frame-grid"
              className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5"
            >
              {frames.map((f, idx) => {
                return (
                  <div
                    key={f.uid}
                    draggable
                    onDragStart={() => setDragFromIndex(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverIndex(idx);
                    }}
                    onDragLeave={() => setDragOverIndex(null)}
                    onDrop={() => handleDropOnCard(idx)}
                    data-testid={`frame-card-${idx}`}
                    data-selected={f.selected ? 'true' : 'false'}
                    data-marker={f.marker ?? ''}
                    className={`group relative rounded-lg border overflow-hidden bg-white transition-all duration-150 ${
                      dragOverIndex === idx
                        ? 'border-[#1D4ED8] ring-2 ring-[#93C5FD]'
                        : f.selected
                          ? 'border-[#2563EB] ring-2 ring-[#BFDBFE]'
                          : 'border-[#DDE8FA] hover:border-[#93C5FD]'
                    }`}
                  >
                    {/* Clickable thumbnail area */}
                    <button
                      type="button"
                      aria-label={`选择第 ${idx + 1} 帧`}
                      aria-pressed={f.selected}
                      onClick={(e) => toggleSelect(idx, e.shiftKey)}
                      className="block w-full aspect-[4/3] checkerboard-bg overflow-hidden relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                    >
                      <img
                        src={getThumbUrl(f)}
                        alt={`帧 #${String(idx + 1).padStart(3, '0')}`}
                        draggable={false}
                        className="w-full h-full object-contain"
                      />

                      {/* Top-right selection circle */}
                      <span
                        className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center transition-colors ${
                          f.selected
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-white/90 border border-[#BFDBFE] text-transparent group-hover:border-[#2563EB]'
                        }`}
                      >
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    </button>

                    {/* Hover quick actions */}
                    <div className="absolute bottom-7 right-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        aria-label={`编辑第 ${idx + 1} 帧`}
                        onClick={(e) => {
                          e.stopPropagation();
                          const target = frames[idx];
                          if (!target) return;
                          const selected = frames.filter((f) => f.selected);
                          const scope =
                            selected.length > 0 && target.selected
                              ? selected
                              : [target];
                          setEditScopeUids(scope.map((f) => f.uid));
                          setActiveEditIndex(scope.indexOf(target));
                          setMode('edit');
                        }}
                        className="w-6 h-6 rounded-md bg-white/95 border border-[#BFDBFE] text-[#1D4ED8] hover:bg-[#2563EB] hover:text-white flex items-center justify-center"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`放大第 ${idx + 1} 帧`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setLightboxIndex(idx);
                        }}
                        className="w-6 h-6 rounded-md bg-white/95 border border-[#BFDBFE] text-[#1D4ED8] hover:bg-[#2563EB] hover:text-white flex items-center justify-center"
                      >
                        <Eye className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`删除第 ${idx + 1} 帧`}
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteSingleFrame(idx);
                        }}
                        className="w-6 h-6 rounded-md bg-white/95 border border-[#BFDBFE] text-[#1E3A8A] hover:bg-[#1D4ED8] hover:text-white flex items-center justify-center"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Footer index + minimal status text */}
                    <div className="px-2 py-1 flex items-center justify-between gap-1 bg-white border-t border-[#EDF3FC]">
                      <span className="font-mono text-[11px] font-medium text-[#0F2140] tabular-nums">
                        #{String(idx + 1).padStart(3, '0')}
                      </span>
                      {f.editedBlob && (
                        <span className="text-[10px] font-medium text-[#2563EB] truncate">
                          已编辑
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
      </div>

      {/* Bottom Animation Preview Bar — fixed at the bottom, outside the scrollable area (PRD S2-20) */}
      {frames.length > 0 && mode !== 'edit' && (
        <div className="shrink-0 px-5 pb-5">
          <div className="rounded-xl border border-[#D9E6FA] bg-[#FAFCFF] p-3.5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-24 h-[72px] rounded-lg border border-[#D9E6FA] checkerboard-bg overflow-hidden flex items-center justify-center shrink-0">
                  {currentPreviewFrame && (
                    <img
                      src={getThumbUrl(currentPreviewFrame)}
                      alt="动画预览"
                      className="max-w-full max-h-full object-contain"
                    />
                  )}
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    aria-label={previewPlaying ? '暂停预览' : '播放预览'}
                    onClick={() => setPreviewPlaying((p) => !p)}
                    className="w-9 h-9 rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] flex items-center justify-center transition-colors"
                  >
                    {previewPlaying ? (
                      <Pause className="w-4 h-4" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                  </button>

                  <div className="space-y-0.5">
                    <div className="font-mono text-xs font-semibold text-[#0F2140] tabular-nums">
                      #{String(previewIdx + 1).padStart(3, '0')} / {previewFrames.length}
                    </div>
                    <div className="font-mono text-[11px] text-[#4A658C] tabular-nums">
                      {formatTimecode(previewFrames.length / Math.max(1, previewFps))}
                    </div>
                    <div
                      className={`text-[10px] font-medium tabular-nums ${
                        selectedCount > 0 ? 'text-[#1D4ED8]' : 'text-[#738EB5]'
                      }`}
                    >
                      {selectedCount > 0
                        ? `播放选中 ${previewFrames.length} 帧`
                        : `播放全部 ${previewFrames.length} 帧`}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 flex-1 max-w-xs">
                <span className="text-xs text-[#4A658C] whitespace-nowrap">预览帧率</span>
                <input
                  type="range"
                  aria-label="预览帧率"
                  min={1}
                  max={60}
                  value={previewFps}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setPreviewFps(v);
                    onFpsChange(v);
                  }}
                  className="fp-slider flex-1"
                />
                <span className="font-mono text-xs font-medium text-[#0F2140] w-12 text-right tabular-nums">
                  {previewFps} FPS
                </span>
              </div>
            </div>
          </div>
      )}

      {/* Lightbox Modal (PRD S2-05) */}
      {lightboxIndex !== null && frames[lightboxIndex] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="帧放大预览"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2140]/50 backdrop-blur-[2px] p-4"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="w-full max-w-3xl rounded-xl bg-white border border-[#BFDBFE] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#EDF3FC] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 font-mono text-xs text-[#0F2140] tabular-nums">
                <span className="font-semibold text-[#1D4ED8]">
                  #{String(lightboxIndex + 1).padStart(3, '0')} / {frames.length}
                </span>
                <span>
                  {frames[lightboxIndex].width}×{frames[lightboxIndex].height}
                </span>
                <span>{formatFileSize(frames[lightboxIndex].fileSize)}</span>
              </div>

              <button
                type="button"
                aria-label="关闭灯箱"
                onClick={() => setLightboxIndex(null)}
                className="p-1 text-[#738EB5] hover:text-[#0F2140] rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 checkerboard-bg flex items-center justify-center min-h-[340px] max-h-[70vh] relative">
              <button
                type="button"
                aria-label="上一张"
                disabled={lightboxIndex <= 0}
                onClick={() => setLightboxIndex((i) => (i !== null ? Math.max(0, i - 1) : null))}
                className="absolute left-3 p-2 rounded-lg bg-white/95 border border-[#D9E6FA] text-[#1D4ED8] hover:bg-[#EFF6FF] disabled:opacity-30"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              <img
                src={getFullUrl(frames[lightboxIndex])}
                alt={`帧 #${lightboxIndex + 1}`}
                className="max-w-full max-h-[62vh] object-contain"
              />

              <button
                type="button"
                aria-label="下一张"
                disabled={lightboxIndex >= frames.length - 1}
                onClick={() =>
                  setLightboxIndex((i) =>
                    i !== null ? Math.min(frames.length - 1, i + 1) : null
                  )
                }
                className="absolute right-3 p-2 rounded-lg bg-white/95 border border-[#D9E6FA] text-[#1D4ED8] hover:bg-[#EFF6FF] disabled:opacity-30"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
