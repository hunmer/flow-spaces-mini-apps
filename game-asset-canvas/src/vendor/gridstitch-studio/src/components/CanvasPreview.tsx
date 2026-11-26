import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Check,
  Combine,
  Crosshair,
  Eye,
  EyeOff,
  Film,
  Grid2x2,
  ImagePlus,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Save,
  Ungroup,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CutoutConfig,
  Frame,
  GridConfig,
  GridPos,
  UniformCrop,
  VideoPlaybackState,
} from '../types';
import {
  useAppStore,
  type OccupiedSlotInfo,
  type SelectableSlotInfo,
} from '../store/useAppStore';
import {
  computeAutoTrimBounds,
  computeFrameFingerprint,
  computeGridLayout,
  getCroppedSourceBounds,
  loadSingleMediaFile,
  previewCache,
  processFramePixels,
  rgbToHex,
} from '../engine';
import type { GridSlotInfo, PlacedFrame } from '../engine';
import { ContextMenu } from './ContextMenu';
import { EyedropperLoupe } from './EyedropperLoupe';

export interface CanvasPreviewProps {
  onImportFiles: (files: File[]) => void;
  onReplaceFrameFile: (frameId: string, file: File) => void;
  onOpenFilePicker: () => void;
  onOpenVideoPicker: () => void;
}

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;
const VIEWPORT_BUFFER_PX = 240;
const DEBOUNCE_MS = 150;
const FRAME_DRAG_MIME = 'application/x-gridstitch-frame';
const VIDEO_RATES = [0.5, 1, 1.5, 2] as const;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function slotKey(row: number, col: number): string {
  return `${row},${col}`;
}

function formatDurationShort(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState<T>(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

/**
 * Memoized bitmap view: only copies from the cached preview canvas when the
 * source canvas reference itself changes (zero work on pan/zoom/hover).
 */
const FrameBitmapCanvas = React.memo<{
  sourceCanvas: HTMLCanvasElement;
  width: number;
  height: number;
  pixelated: boolean;
}>(({ sourceCanvas, width, height, pixelated }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.width !== sourceCanvas.width || el.height !== sourceCanvas.height) {
      el.width = sourceCanvas.width;
      el.height = sourceCanvas.height;
    }
    const ctx = el.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, el.width, el.height);
      ctx.drawImage(sourceCanvas, 0, 0);
    }
  }, [sourceCanvas]);

  return (
    <canvas
      ref={ref}
      style={{
        display: 'block',
        width,
        height,
        pointerEvents: 'none',
        imageRendering: pixelated ? 'pixelated' : 'auto',
      }}
    />
  );
});

/**
 * Live synchronized <video> cell player.
 * Applies uniformCrop + manual crop + flipH/flipV + opacity in 1:1 parity
 * with CropModal and exported video.
 */
const VideoCellPlayer = React.memo<{
  frame: Frame;
  uniformCrop: UniformCrop;
  width: number;
  height: number;
  playback: VideoPlaybackState;
  isMaster: boolean;
  maxDuration: number;
  onReportTime: (time: number) => void;
  onMasterEnded: () => void;
}>(
  ({
    frame,
    uniformCrop,
    width,
    height,
    playback,
    isMaster,
    maxDuration,
    onReportTime,
    onMasterEnded,
  }) => {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const lastReportRef = useRef<number>(0);
    const playbackRef = useRef(playback);
    playbackRef.current = playback;

    const cropRect = useMemo(
      () =>
        getCroppedSourceBounds(frame.width, frame.height, uniformCrop, frame.crop),
      [frame.width, frame.height, uniformCrop, frame.crop]
    );

    const syncSeek = useCallback(
      (v: HTMLVideoElement, targetTime: number, loop: boolean) => {
        const dur =
          Number.isFinite(v.duration) && v.duration > 0
            ? v.duration
            : frame.source.duration ?? 0;
        if (dur <= 0) return;
        const clamped = loop
          ? ((targetTime % dur) + dur) % dur
          : Math.min(Math.max(0, targetTime), dur);
        if (Math.abs(v.currentTime - clamped) > 0.04) {
          try {
            v.currentTime = clamped;
          } catch {
            // ignore before metadata is loaded
          }
        }
      },
      [frame.source.duration]
    );

    // Sync muted, loop, and playbackRate
    useEffect(() => {
      const v = videoRef.current;
      if (!v) return;
      v.muted = playback.muted;
      v.loop = playback.loop;
      if (v.playbackRate !== playback.rate) {
        v.playbackRate = playback.rate;
      }
    }, [playback.muted, playback.loop, playback.rate]);

    // Sync explicit seeks across all video cells
    useEffect(() => {
      const v = videoRef.current;
      if (!v) return;
      syncSeek(v, playbackRef.current.currentTime, playbackRef.current.loop);
    }, [playback.seekVersion, syncSeek]);

    // Sync play / pause state
    useEffect(() => {
      const v = videoRef.current;
      if (!v) return;
      if (playback.playing) {
        const dur =
          Number.isFinite(v.duration) && v.duration > 0
            ? v.duration
            : frame.source.duration ?? 0;
        if (!playback.loop && dur > 0 && v.currentTime >= dur - 0.05) {
          return;
        }
        v.play().catch(() => {});
      } else {
        v.pause();
      }
    }, [playback.playing, playback.loop, playback.seekVersion, frame.source.duration]);

    const handleLoadedMetadata = () => {
      const v = videoRef.current;
      if (!v) return;
      const pb = playbackRef.current;
      v.muted = pb.muted;
      v.loop = pb.loop;
      v.playbackRate = pb.rate;
      syncSeek(v, pb.currentTime, pb.loop);
      if (pb.playing) {
        v.play().catch(() => {});
      }
    };

    const handleCanPlay = () => {
      const v = videoRef.current;
      if (!v) return;
      const pb = playbackRef.current;
      v.muted = pb.muted;
      v.loop = pb.loop;
      v.playbackRate = pb.rate;
      if (pb.playing && v.paused) {
        const dur =
          Number.isFinite(v.duration) && v.duration > 0
            ? v.duration
            : frame.source.duration ?? 0;
        if (pb.loop || dur <= 0 || v.currentTime < dur - 0.05) {
          v.play().catch(() => {});
        }
      }
    };

    const handleTimeUpdate = () => {
      if (!isMaster) return;
      const v = videoRef.current;
      if (!v) return;
      const now = performance.now();
      if (now - lastReportRef.current >= 100) {
        lastReportRef.current = now;
        onReportTime(v.currentTime);
      }
    };

    const handleEnded = () => {
      if (isMaster && !playbackRef.current.loop) {
        onReportTime(maxDuration);
        onMasterEnded();
      }
    };

    const scaleX = width / Math.max(1, cropRect.width);
    const scaleY = height / Math.max(1, cropRect.height);
    const videoW = frame.width * scaleX;
    const videoH = frame.height * scaleY;
    const videoLeft = -cropRect.x * scaleX;
    const videoTop = -cropRect.y * scaleY;

    const flipParts: string[] = [];
    if (frame.transforms.flipH) flipParts.push('scaleX(-1)');
    if (frame.transforms.flipV) flipParts.push('scaleY(-1)');
    const opacity = clamp(frame.transforms.opacity, 0, 100) / 100;

    return (
      <div
        style={{
          position: 'relative',
          width,
          height,
          overflow: 'hidden',
          opacity,
          transform: flipParts.length > 0 ? flipParts.join(' ') : undefined,
          pointerEvents: 'none',
        }}
      >
        <video
          ref={videoRef}
          src={frame.source.videoUrl}
          muted={playback.muted}
          loop={playback.loop}
          playsInline
          preload="auto"
          draggable={false}
          onLoadedMetadata={handleLoadedMetadata}
          onCanPlay={handleCanPlay}
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          style={{
            position: 'absolute',
            left: videoLeft,
            top: videoTop,
            width: videoW,
            height: videoH,
            objectFit: 'fill',
            display: 'block',
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        />
      </div>
    );
  }
);

interface SampleResult {
  hex: string;
  pixels: Uint8ClampedArray;
}

/**
 * Samples exact pixel + 9x9 neighborhood directly from original Frame.imageData,
 * accurately mapped through uniformCrop, manualCrop, optional trim, and flipH/flipV.
 */
function sampleOriginalFramePatch(
  frame: Frame,
  grid: GridConfig,
  cutout: CutoutConfig,
  normX: number,
  normY: number,
  trimCache: Map<string, { x: number; y: number; width: number; height: number }>
): SampleResult {
  const bounds = getCroppedSourceBounds(
    frame.width,
    frame.height,
    grid.uniformCrop,
    frame.crop
  );

  let regionX = bounds.x;
  let regionY = bounds.y;
  let regionW = bounds.width;
  let regionH = bounds.height;

  if (grid.trim) {
    const cacheKey = computeFrameFingerprint(frame, grid, cutout);
    let trimRect = trimCache.get(cacheKey);
    if (!trimRect) {
      const noTrimGrid: GridConfig = { ...grid, trim: false };
      const processed = processFramePixels(
        { ...frame, transforms: { flipH: false, flipV: false, opacity: 100 } },
        noTrimGrid,
        cutout
      );
      trimRect = computeAutoTrimBounds(processed);
      if (trimCache.size > 64) trimCache.clear();
      trimCache.set(cacheKey, trimRect);
    }
    regionX += trimRect.x;
    regionY += trimRect.y;
    regionW = trimRect.width;
    regionH = trimRect.height;
  }

  const fx = clamp(normX, 0, 0.999999);
  const fy = clamp(normY, 0, 0.999999);
  const mappedFx = frame.transforms.flipH ? 1 - fx : fx;
  const mappedFy = frame.transforms.flipV ? 1 - fy : fy;

  const centerX = clamp(
    regionX + Math.floor(mappedFx * regionW),
    0,
    Math.max(0, frame.width - 1)
  );
  const centerY = clamp(
    regionY + Math.floor(mappedFy * regionH),
    0,
    Math.max(0, frame.height - 1)
  );

  const src = frame.imageData.data;
  const srcW = frame.width;
  const srcH = frame.height;
  const patch = new Uint8ClampedArray(9 * 9 * 4);
  const flipH = frame.transforms.flipH;
  const flipV = frame.transforms.flipV;

  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const sx = centerX + (flipH ? -dx : dx);
      const sy = centerY + (flipV ? -dy : dy);
      const outIdx = ((dy + 4) * 9 + (dx + 4)) * 4;
      if (sx >= 0 && sx < srcW && sy >= 0 && sy < srcH) {
        const si = (sy * srcW + sx) * 4;
        patch[outIdx] = src[si];
        patch[outIdx + 1] = src[si + 1];
        patch[outIdx + 2] = src[si + 2];
        patch[outIdx + 3] = src[si + 3];
      }
    }
  }

  const centerOffset = (centerY * srcW + centerX) * 4;
  const hex = rgbToHex(
    src[centerOffset] ?? 0,
    src[centerOffset + 1] ?? 0,
    src[centerOffset + 2] ?? 0
  );

  return { hex, pixels: patch };
}

export const CanvasPreview: React.FC<CanvasPreviewProps> = ({
  onImportFiles,
  onReplaceFrameFile,
  onOpenFilePicker,
  onOpenVideoPicker,
}) => {
  const {
    frames,
    gridConfig,
    cutoutConfig,
    selectedIds,
    selectedSlots,
    checkerboard,
    eyedropperActive,
    eyedropperTargetFrameId,
    videoPlayback,
    customGridMode,
    nextUploadIndex,
    addFrameAtSlot,
    selectSlot,
    setSelectedSlots,
    clearSelection,
    moveFrameByDelta,
    moveFrameToSlot,
    mergeSelectedCells,
    unmergeCell,
    adjustMinRows,
    updateGridConfig,
    setCustomGridMode,
    openSavePresetModal,
    toggleExclude,
    deleteFrames,
    updateFrameTransforms,
    updateCutoutConfig,
    setFrameCutoutOverride,
    setCheckerboard,
    setEyedropperActive,
    setCroppingFrameId,
    toggleVideoPlaying,
    setVideoPlaying,
    seekAllVideos,
    reportVideoTime,
    setVideoMuted,
    setVideoLoop,
    setVideoRate,
    pushToast,
  } = useAppStore();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: 800,
    height: 600,
  });

  // Marquee box selection state
  const marqueeRef = useRef<{
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    currX: number;
    currY: number;
    active: boolean;
  } | null>(null);
  const [marqueeTracking, setMarqueeTracking] = useState(false);
  const [marqueeRect, setMarqueeRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const suppressClickRef = useRef(false);

  // View transform: userZoom (1 = 100% fit) + panOffset relative to viewport center
  const [userZoom, setUserZoom] = useState<number>(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [ctrlPressed, setCtrlPressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    panX: number;
    panY: number;
  } | null>(null);

  // Ctrl+Drag in-cell image/video offset panning state
  const offsetDragRef = useRef<{
    frameId: string;
    startClientX: number;
    startClientY: number;
    startOffsetX: number;
    startOffsetY: number;
    moved: boolean;
    historyRecorded: boolean;
  } | null>(null);
  const [isOffsetDragging, setIsOffsetDragging] = useState(false);

  // Show excluded frames toggle (default OFF so preview matches export 1:1)
  const [showExcluded, setShowExcluded] = useState(false);

  // Hover coordinate indicator
  const [hoveredInfo, setHoveredInfo] = useState<{
    key: string;
    row: number;
    col: number;
  } | null>(null);

  // External file drop state
  const [fileDragOver, setFileDragOver] = useState(false);

  // Internal frame drag-and-drop state (sparse slot move / swap)
  const draggingFrameIdRef = useRef<string | null>(null);
  const [draggingFrameId, setDraggingFrameId] = useState<string | null>(null);
  const [dragOverSlotKey, setDragOverSlotKey] = useState<string | null>(null);

  // Context menu state (supports both occupied frame slots and empty/merged slots)
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    row: number;
    col: number;
    frameId: string | null;
  } | null>(null);

  // Eyedropper loupe state
  const trimCacheRef = useRef<
    Map<string, { x: number; y: number; width: number; height: number }>
  >(new Map());
  const [loupe, setLoupe] = useState<{
    clientX: number;
    clientY: number;
    pixels: Uint8ClampedArray;
    hex: string;
    frameId: string;
  } | null>(null);

  // Debounce heavy pixel-processing configs by 150ms
  const debouncedCutout = useDebouncedValue(cutoutConfig, DEBOUNCE_MS);
  const debouncedUniformCrop = useDebouncedValue(gridConfig.uniformCrop, DEBOUNCE_MS);
  const debouncedTrim = useDebouncedValue(gridConfig.trim, DEBOUNCE_MS);

  const debouncedRenderGrid = useMemo<GridConfig>(
    () => ({
      ...gridConfig,
      uniformCrop: debouncedUniformCrop,
      trim: debouncedTrim,
    }),
    [gridConfig, debouncedUniformCrop, debouncedTrim]
  );

  // Prune stale preview cache entries when frames are removed
  useEffect(() => {
    const validIds = new Set(frames.map((f) => f.id));
    previewCache.prune(validIds);
    trimCacheRef.current.clear();
  }, [frames]);

  // Clear loupe if eyedropper turns off
  useEffect(() => {
    if (!eyedropperActive) {
      setLoupe(null);
    }
  }, [eyedropperActive]);

  // Reset showExcluded when no excluded frames remain
  const excludedCount = useMemo(
    () => frames.reduce((acc, f) => acc + (f.excluded ? 1 : 0), 0),
    [frames]
  );
  const activeCount = frames.length - excludedCount;

  useEffect(() => {
    if (excludedCount === 0 && showExcluded) {
      setShowExcluded(false);
    }
  }, [excludedCount, showExcluded]);

  // Real frame lookup (because layoutFrames may have excluded overridden when showExcluded=true)
  const realFrameMap = useMemo(() => {
    const map = new Map<string, Frame>();
    for (const f of frames) map.set(f.id, f);
    return map;
  }, [frames]);

  // Frames passed into layout engine
  const layoutFrames = useMemo(() => {
    if (!showExcluded) return frames;
    return frames.map((f) => (f.excluded ? { ...f, excluded: false } : f));
  }, [frames, showExcluded]);

  // Only precompute processed dimensions when trim is enabled
  const processedDims = useMemo(() => {
    if (!debouncedRenderGrid.trim) return undefined;
    const map = new Map<string, { width: number; height: number }>();
    for (const f of layoutFrames) {
      if (!f.excluded) {
        map.set(
          f.id,
          previewCache.getDimensions(f, debouncedRenderGrid, debouncedCutout)
        );
      }
    }
    return map;
  }, [layoutFrames, debouncedRenderGrid, debouncedCutout]);

  const layout = useMemo(
    () => computeGridLayout(layoutFrames, debouncedRenderGrid, processedDims),
    [layoutFrames, debouncedRenderGrid, processedDims]
  );

  // Map frameId -> PlacedFrame for draw geometry
  const placedByFrameId = useMemo(() => {
    const map = new Map<string, PlacedFrame>();
    for (const p of layout.placed) {
      map.set(p.frame.id, p);
    }
    return map;
  }, [layout.placed]);

  // Active playable video cells & master timeline tracking
  const { activeVideos, maxVideoDuration, masterVideoId } = useMemo(() => {
    const vids = layout.placed.filter((p) => {
      const real = realFrameMap.get(p.frame.id) ?? p.frame;
      return (
        !real.excluded &&
        real.source.type === 'video' &&
        Boolean(real.source.videoUrl)
      );
    });
    let maxDur = 0;
    let masterId: string | null = null;
    for (const p of vids) {
      const real = realFrameMap.get(p.frame.id) ?? p.frame;
      const d =
        real.source.duration && Number.isFinite(real.source.duration)
          ? real.source.duration
          : 0;
      if (masterId === null || d > maxDur) {
        maxDur = d;
        masterId = real.id;
      }
    }
    return {
      activeVideos: vids,
      maxVideoDuration: maxDur,
      masterVideoId: masterId,
    };
  }, [layout.placed, realFrameMap]);

  const handleMasterEnded = useCallback(() => {
    setVideoPlaying(false);
  }, [setVideoPlaying]);

  const handleCycleVideoRate = useCallback(() => {
    const idx = VIDEO_RATES.indexOf(
      videoPlayback.rate as (typeof VIDEO_RATES)[number]
    );
    const nextRate = VIDEO_RATES[(idx + 1) % VIDEO_RATES.length];
    setVideoRate(nextRate);
  }, [videoPlayback.rate, setVideoRate]);

  // Continuous 0-based active index map for non-excluded frames in visual layout order
  const activeIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 0;
    for (const p of layout.placed) {
      const real = realFrameMap.get(p.frame.id);
      if (real && !real.excluded) {
        map.set(real.id, idx++);
      }
    }
    return map;
  }, [layout.placed, realFrameMap]);

  // Slot descriptors for Shift-range rectangle selection
  const slotDescriptors = useMemo<SelectableSlotInfo[]>(
    () =>
      layout.slots.map((s) => ({
        row: s.row,
        col: s.col,
        rowSpan: s.rowSpan,
        colSpan: s.colSpan,
        frameId: s.frame ? s.frame.id : null,
      })),
    [layout.slots]
  );

  // Occupied slots mapping for sparse moves and merges
  const occupiedSlots = useMemo<OccupiedSlotInfo[]>(
    () =>
      layout.placed
        .filter((p) => {
          const real = realFrameMap.get(p.frame.id);
          return real ? !real.excluded : true;
        })
        .map((p) => ({
          frameId: p.frame.id,
          row: p.row,
          col: p.col,
        })),
    [layout.placed, realFrameMap]
  );

  // Lookup sets for selection
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedSlotKeys = useMemo(
    () => new Set(selectedSlots.map((s) => slotKey(s.row, s.col))),
    [selectedSlots]
  );

  // Resolve full GridSlotInfo objects for currently selected slots (also handles sidebar frame selection)
  const selectedSlotObjs = useMemo<GridSlotInfo[]>(() => {
    if (selectedSlots.length > 0) {
      return layout.slots.filter((s) => selectedSlotKeys.has(slotKey(s.row, s.col)));
    }
    if (selectedIds.length > 0) {
      return layout.slots.filter((s) => s.frame && selectedSet.has(s.frame.id));
    }
    return [];
  }, [layout.slots, selectedSlots.length, selectedSlotKeys, selectedIds.length, selectedSet]);

  // Merge / unmerge eligibility for current selection
  const selectionMergeInfo = useMemo(() => {
    if (selectedSlotObjs.length >= 2) {
      const minRow = Math.min(...selectedSlotObjs.map((s) => s.row));
      const minCol = Math.min(...selectedSlotObjs.map((s) => s.col));
      const maxRow = Math.max(...selectedSlotObjs.map((s) => s.row + s.rowSpan - 1));
      const maxCol = Math.max(...selectedSlotObjs.map((s) => s.col + s.colSpan - 1));
      const spanRows = maxRow - minRow + 1;
      const spanCols = maxCol - minCol + 1;
      if (spanRows * spanCols > 1) {
        return {
          canMerge: true,
          spanRows,
          spanCols,
          singleMergedSlot: null as GridSlotInfo | null,
        };
      }
    }
    if (selectedSlotObjs.length === 1 && selectedSlotObjs[0].isMerged) {
      return {
        canMerge: false,
        spanRows: selectedSlotObjs[0].rowSpan,
        spanCols: selectedSlotObjs[0].colSpan,
        singleMergedSlot: selectedSlotObjs[0],
      };
    }
    return {
      canMerge: false,
      spanRows: 0,
      spanCols: 0,
      singleMergedSlot: null as GridSlotInfo | null,
    };
  }, [selectedSlotObjs]);

  const handleMergeSelected = useCallback(() => {
    if (!selectionMergeInfo.canMerge || selectedSlotObjs.length === 0) return;
    mergeSelectedCells(
      selectedSlotObjs.map((s) => ({
        row: s.row,
        col: s.col,
        rowSpan: s.rowSpan,
        colSpan: s.colSpan,
      })),
      occupiedSlots
    );
  }, [selectionMergeInfo.canMerge, selectedSlotObjs, mergeSelectedCells, occupiedSlots]);

  // Observe container viewport size
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setViewport({ width: r.width, height: r.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Automatic viewport fit scale decoupled from userZoom so importing images never jumps zoom
  const baseFitScale = useMemo(() => {
    if (layout.totalWidth <= 0 || layout.totalHeight <= 0) return 1;
    const padX = customGridMode ? 120 : 72;
    const padY = customGridMode ? 128 : 84;
    const availW = Math.max(120, viewport.width - padX);
    const availH = Math.max(120, viewport.height - padY);
    return clamp(
      Math.min(availW / layout.totalWidth, availH / layout.totalHeight, 1),
      MIN_ZOOM,
      1
    );
  }, [
    layout.totalWidth,
    layout.totalHeight,
    viewport.width,
    viewport.height,
    customGridMode,
  ]);

  const renderScale = clamp(baseFitScale * userZoom, MIN_ZOOM, MAX_ZOOM);
  const stageW = Math.max(0, layout.totalWidth * renderScale);
  const stageH = Math.max(0, layout.totalHeight * renderScale);
  const panX = Math.round((viewport.width - stageW) / 2 + panOffset.x);
  const panY = Math.round((viewport.height - stageH) / 2 + panOffset.y);

  // Reset userZoom to 100% and re-center in viewport
  const fitToView = useCallback(() => {
    setUserZoom(1);
    setPanOffset({ x: 0, y: 0 });
  }, []);

  const showDropzone =
    frames.length === 0 &&
    !customGridMode &&
    gridConfig.mergedCells.length === 0 &&
    (gridConfig.minRows ?? 0) === 0;

  // Keep latest layout, scale, baseFitScale & viewport in refs for window listeners
  const layoutSlotsRef = useRef(layout.slots);
  layoutSlotsRef.current = layout.slots;
  const renderScaleRef = useRef(renderScale);
  renderScaleRef.current = renderScale;
  const baseFitScaleRef = useRef(baseFitScale);
  baseFitScaleRef.current = baseFitScale;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const clientToGridCoords = useCallback((clientX: number, clientY: number) => {
    const stageEl = stageRef.current;
    if (!stageEl) return { x: 0, y: 0 };
    const rect = stageEl.getBoundingClientRect();
    const s = renderScaleRef.current || 1;
    return {
      x: (clientX - rect.left - stageEl.clientLeft) / s,
      y: (clientY - rect.top - stageEl.clientTop) / s,
    };
  }, []);

  const beginMarquee = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0 || spacePressed || eyedropperActive) return;
      e.stopPropagation();
      const pt = clientToGridCoords(e.clientX, e.clientY);
      marqueeRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        startX: pt.x,
        startY: pt.y,
        currX: pt.x,
        currY: pt.y,
        active: false,
      };
      setMarqueeTracking(true);
    },
    [spacePressed, eyedropperActive, clientToGridCoords]
  );

  useEffect(() => {
    if (!marqueeTracking) return;

    const handleMouseMove = (e: MouseEvent) => {
      const st = marqueeRef.current;
      if (!st) return;
      const dist = Math.hypot(
        e.clientX - st.startClientX,
        e.clientY - st.startClientY
      );
      if (!st.active && dist <= 4) return;
      st.active = true;
      const pt = clientToGridCoords(e.clientX, e.clientY);
      st.currX = pt.x;
      st.currY = pt.y;
      const x = Math.min(st.startX, st.currX);
      const y = Math.min(st.startY, st.currY);
      const w = Math.abs(st.currX - st.startX);
      const h = Math.abs(st.currY - st.startY);
      setMarqueeRect({ x, y, w, h });
    };

    const handleMouseUp = (e: MouseEvent) => {
      const st = marqueeRef.current;
      marqueeRef.current = null;
      setMarqueeTracking(false);
      setMarqueeRect(null);

      if (st && st.active) {
        const pt = clientToGridCoords(e.clientX, e.clientY);
        const mx1 = Math.min(st.startX, pt.x);
        const my1 = Math.min(st.startY, pt.y);
        const mx2 = Math.max(st.startX, pt.x);
        const my2 = Math.max(st.startY, pt.y);

        const hits = layoutSlotsRef.current.filter(
          (s) =>
            s.cellX <= mx2 &&
            s.cellX + s.cellW >= mx1 &&
            s.cellY <= my2 &&
            s.cellY + s.cellH >= my1
        );
        if (hits.length >= 1) {
          const slotsPos = hits.map((s) => ({ row: s.row, col: s.col }));
          const frameIds = hits
            .map((s) => s.frame?.id)
            .filter((id): id is string => Boolean(id));
          setSelectedSlots(slotsPos, frameIds);
        }

        // Suppress trailing click event fired after mouseup
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [marqueeTracking, clientToGridCoords, setSelectedSlots]);

  // Live highlight keys for slots intersecting the active marquee box
  const marqueeHitKeys = useMemo(() => {
    const set = new Set<string>();
    if (!marqueeRect) return set;
    const mx1 = marqueeRect.x;
    const my1 = marqueeRect.y;
    const mx2 = marqueeRect.x + marqueeRect.w;
    const my2 = marqueeRect.y + marqueeRect.h;
    for (const s of layout.slots) {
      if (
        s.cellX <= mx2 &&
        s.cellX + s.cellW >= mx1 &&
        s.cellY <= my2 &&
        s.cellY + s.cellH >= my1
      ) {
        set.add(slotKey(s.row, s.col));
      }
    }
    return set;
  }, [marqueeRect, layout.slots]);

  // Non-passive wheel handler for Ctrl+Wheel zoom and normal pan
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (showDropzone) return;

      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;
        const cx = viewportRef.current.width / 2;
        const cy = viewportRef.current.height / 2;
        const baseFit = baseFitScaleRef.current || 1;
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;

        setUserZoom((prevUserZoom) => {
          const prevRender = clamp(baseFit * prevUserZoom, MIN_ZOOM, MAX_ZOOM);
          const nextUserZoom = clamp(prevUserZoom * factor, 0.1, 8);
          const nextRender = clamp(baseFit * nextUserZoom, MIN_ZOOM, MAX_ZOOM);
          const ratio = prevRender > 0 ? nextRender / prevRender : 1;
          setPanOffset((prevOff) => ({
            x: cursorX - cx - (cursorX - cx - prevOff.x) * ratio,
            y: cursorY - cy - (cursorY - cy - prevOff.y) * ratio,
          }));
          return nextUserZoom;
        });
      } else {
        e.preventDefault();
        setPanOffset((prev) => ({
          x: prev.x - e.deltaX,
          y: prev.y - e.deltaY,
        }));
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [showDropzone]);

  // Space-bar pan mode + Esc to cancel eyedropper
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isTypingTarget(e.target)) {
        if (!e.repeat) setSpacePressed(true);
        e.preventDefault();
      } else if (e.key === 'Control' || e.key === 'Meta') {
        if (!e.repeat) setCtrlPressed(true);
      } else if (e.key === 'Escape' && eyedropperActive) {
        e.preventDefault();
        setEyedropperActive(false);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      } else if (e.key === 'Control' || e.key === 'Meta') {
        setCtrlPressed(false);
      }
    };
    const onBlur = () => {
      setSpacePressed(false);
      setCtrlPressed(false);
      setIsPanning(false);
      panStartRef.current = null;
      offsetDragRef.current = null;
      setIsOffsetDragging(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [eyedropperActive, setEyedropperActive]);

  // Global pointer move/up during Ctrl+Drag in-cell offset panning
  useEffect(() => {
    if (!isOffsetDragging) return;

    const handlePointerMove = (ev: PointerEvent) => {
      const st = offsetDragRef.current;
      if (!st) return;
      if (
        !st.moved &&
        Math.abs(ev.clientX - st.startClientX) <= 2 &&
        Math.abs(ev.clientY - st.startClientY) <= 2
      ) {
        return;
      }
      st.moved = true;
      const s = renderScaleRef.current || 1;
      const dx = Math.round((ev.clientX - st.startClientX) / s);
      const dy = Math.round((ev.clientY - st.startClientY) / s);
      const recordHistory = !st.historyRecorded;
      st.historyRecorded = true;
      updateFrameTransforms(
        [st.frameId],
        {
          offsetX: st.startOffsetX + dx,
          offsetY: st.startOffsetY + dy,
        },
        recordHistory
      );
    };

    const finishDrag = () => {
      const st = offsetDragRef.current;
      offsetDragRef.current = null;
      setIsOffsetDragging(false);
      if (st?.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [isOffsetDragging, updateFrameTransforms]);

  const handleOccupiedPointerDown = useCallback(
    (realFrame: Frame, e: React.PointerEvent<HTMLDivElement>) => {
      if (
        e.button === 0 &&
        (e.ctrlKey || e.metaKey) &&
        !eyedropperActive &&
        !spacePressed
      ) {
        e.stopPropagation();
        e.preventDefault();
        offsetDragRef.current = {
          frameId: realFrame.id,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startOffsetX: realFrame.transforms.offsetX ?? 0,
          startOffsetY: realFrame.transforms.offsetY ?? 0,
          moved: false,
          historyRecorded: false,
        };
        setIsOffsetDragging(true);
      }
    },
    [eyedropperActive, spacePressed]
  );

  // Import a single image or video directly into a specific empty grid slot
  const handleImportMediaToSlot = useCallback(
    async (pos: GridPos, file: File) => {
      const res = await loadSingleMediaFile(file, nextUploadIndex);
      if (res.error) {
        pushToast(res.error, 'error');
        return;
      }
      if (res.warning) {
        pushToast(res.warning, 'warn');
      }
      if (res.frame) {
        addFrameAtSlot(res.frame, pos, occupiedSlots);
        if (res.frame.source.type === 'video') {
          seekAllVideos(0);
          setVideoPlaying(true);
        }
      }
    },
    [
      nextUploadIndex,
      pushToast,
      addFrameAtSlot,
      occupiedSlots,
      seekAllVideos,
      setVideoPlaying,
    ]
  );

  // Global mouse move/up during panning
  useEffect(() => {
    if (!isPanning) return;
    const onMouseMove = (e: MouseEvent) => {
      const start = panStartRef.current;
      if (!start) return;
      setPanOffset({
        x: start.panX + (e.clientX - start.clientX),
        y: start.panY + (e.clientY - start.clientY),
      });
    };
    const onMouseUp = () => {
      panStartRef.current = null;
      setIsPanning(false);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isPanning]);

  const beginPan = (e: React.MouseEvent) => {
    e.preventDefault();
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: panOffset.x,
      panY: panOffset.y,
    };
    setIsPanning(true);
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button === 1 || (e.button === 0 && spacePressed)) {
      beginPan(e);
      return;
    }

    if (e.button === 0 && e.target === e.currentTarget) {
      clearSelection();
      setContextMenu(null);
      beginPan(e);
    }
  };

  // Keyboard reorder when canvas container is focused & 1 frame is selected
  const handleCanvasKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (selectedIds.length !== 1) return;
    const targetId = selectedIds[0];
    const cols = Math.max(1, gridConfig.columns);

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        moveFrameByDelta(targetId, -1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        moveFrameByDelta(targetId, 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        moveFrameByDelta(targetId, -cols);
        break;
      case 'ArrowDown':
        e.preventDefault();
        moveFrameByDelta(targetId, cols);
        break;
      case 'Home':
        e.preventDefault();
        moveFrameByDelta(targetId, 'home');
        break;
      case 'End':
        e.preventDefault();
        moveFrameByDelta(targetId, 'end');
        break;
      default:
        break;
    }
  };

  // Zoom button helpers (zoom around viewport center)
  const zoomBy = (factor: number) => {
    const baseFit = baseFitScaleRef.current || 1;
    setUserZoom((prevUserZoom) => {
      const prevRender = clamp(baseFit * prevUserZoom, MIN_ZOOM, MAX_ZOOM);
      const nextUserZoom = clamp(prevUserZoom * factor, 0.1, 8);
      const nextRender = clamp(baseFit * nextUserZoom, MIN_ZOOM, MAX_ZOOM);
      const ratio = prevRender > 0 ? nextRender / prevRender : 1;
      setPanOffset((prevOff) => ({
        x: prevOff.x * ratio,
        y: prevOff.y * ratio,
      }));
      return nextUserZoom;
    });
  };

  const resetZoom100 = () => {
    setUserZoom(1);
    setPanOffset({ x: 0, y: 0 });
  };

  // Viewport virtualization over ALL slots (both occupied and empty)
  const visibleSlots = useMemo(() => {
    if (layout.slots.length === 0) return [];
    const viewMinX = (-panX - VIEWPORT_BUFFER_PX) / renderScale;
    const viewMinY = (-panY - VIEWPORT_BUFFER_PX) / renderScale;
    const viewMaxX = (viewport.width - panX + VIEWPORT_BUFFER_PX) / renderScale;
    const viewMaxY = (viewport.height - panY + VIEWPORT_BUFFER_PX) / renderScale;

    return layout.slots.filter(
      (s) =>
        s.cellX + s.cellW >= viewMinX &&
        s.cellX <= viewMaxX &&
        s.cellY + s.cellH >= viewMinY &&
        s.cellY <= viewMaxY
    );
  }, [layout.slots, panX, panY, renderScale, viewport.width, viewport.height]);

  // External file drop vs internal frame drag detection
  const isInternalDrag = (e: React.DragEvent) =>
    draggingFrameIdRef.current !== null ||
    e.dataTransfer.types.includes(FRAME_DRAG_MIME);

  const handleContainerDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (isInternalDrag(e)) return;
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!fileDragOver) setFileDragOver(true);
    }
  };

  const handleContainerDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) {
      setFileDragOver(false);
    }
  };

  const handleContainerDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setFileDragOver(false);
    setDragOverSlotKey(null);
    if (isInternalDrag(e)) return;
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      onImportFiles(files);
    }
  };

  // Frame drag-and-drop handlers (sparse placement & slot swapping)
  const handleCellDragStart = (frameId: string, e: React.DragEvent) => {
    if (
      spacePressed ||
      eyedropperActive ||
      ctrlPressed ||
      offsetDragRef.current !== null
    ) {
      e.preventDefault();
      return;
    }
    draggingFrameIdRef.current = frameId;
    setDraggingFrameId(frameId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(FRAME_DRAG_MIME, frameId);
    e.dataTransfer.setData('text/plain', frameId);
  };

  const handleSlotDragOver = (
    slot: GridSlotInfo,
    e: React.DragEvent<HTMLDivElement>
  ) => {
    const internal = isInternalDrag(e);
    const externalFiles = !internal && e.dataTransfer.types.includes('Files');
    if (!internal && !externalFiles) return;

    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = internal ? 'move' : 'copy';

    if (internal && slot.frame && draggingFrameIdRef.current === slot.frame.id) {
      setDragOverSlotKey(null);
      return;
    }
    const key = slotKey(slot.row, slot.col);
    setDragOverSlotKey((prev) => (prev === key ? prev : key));
  };

  const handleSlotDragLeave = (slot: GridSlotInfo) => {
    const key = slotKey(slot.row, slot.col);
    setDragOverSlotKey((prev) => (prev === key ? null : prev));
  };

  const handleSlotDrop = (
    slot: GridSlotInfo,
    e: React.DragEvent<HTMLDivElement>
  ) => {
    setDragOverSlotKey(null);
    setFileDragOver(false);

    if (isInternalDrag(e)) {
      e.preventDefault();
      e.stopPropagation();
      const sourceId =
        draggingFrameIdRef.current || e.dataTransfer.getData(FRAME_DRAG_MIME);
      draggingFrameIdRef.current = null;
      setDraggingFrameId(null);

      if (!sourceId) return;
      if (slot.frame && slot.frame.id === sourceId) return;

      moveFrameToSlot(sourceId, { row: slot.row, col: slot.col }, occupiedSlots);
      return;
    }

    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      onImportFiles(files);
    }
  };

  const handleCellDragEnd = () => {
    draggingFrameIdRef.current = null;
    setDraggingFrameId(null);
    setDragOverSlotKey(null);
  };

  // Eyedropper sampling on occupied frame cell hover / click
  const sampleAtPointer = (
    p: PlacedFrame,
    realFrame: Frame,
    e: React.MouseEvent<HTMLDivElement>
  ): SampleResult | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    const drawOffsetX = (p.drawX - p.cellX) * renderScale;
    const drawOffsetY = (p.drawY - p.cellY) * renderScale;
    const drawDispW = p.drawW * renderScale;
    const drawDispH = p.drawH * renderScale;

    const localX = e.clientX - rect.left - drawOffsetX;
    const localY = e.clientY - rect.top - drawOffsetY;
    if (
      drawDispW <= 0 ||
      drawDispH <= 0 ||
      localX < 0 ||
      localY < 0 ||
      localX > drawDispW ||
      localY > drawDispH
    ) {
      return null;
    }

    return sampleOriginalFramePatch(
      realFrame,
      debouncedRenderGrid,
      debouncedCutout,
      localX / drawDispW,
      localY / drawDispH,
      trimCacheRef.current
    );
  };

  const handleOccupiedMouseMove = (
    p: PlacedFrame,
    realFrame: Frame,
    e: React.MouseEvent<HTMLDivElement>
  ) => {
    if (!eyedropperActive) return;
    const sampled = sampleAtPointer(p, realFrame, e);
    if (sampled) {
      setLoupe({
        clientX: e.clientX,
        clientY: e.clientY,
        pixels: sampled.pixels,
        hex: sampled.hex,
        frameId: realFrame.id,
      });
    } else {
      setLoupe(null);
    }
  };

  const handleOccupiedClick = (
    slot: GridSlotInfo,
    p: PlacedFrame,
    realFrame: Frame,
    e: React.MouseEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    containerRef.current?.focus();

    if (eyedropperActive) {
      const sampled = sampleAtPointer(p, realFrame, e);
      if (sampled) {
        if (eyedropperTargetFrameId) {
          setFrameCutoutOverride(eyedropperTargetFrameId, {
            method: 'picked',
            pickedColor: sampled.hex,
          });
        } else {
          updateCutoutConfig({
            method: 'picked',
            pickedColor: sampled.hex,
          });
        }
        setEyedropperActive(false);
        setLoupe(null);
        pushToast(`已吸取颜色 ${sampled.hex.toUpperCase()}`, 'info');
      }
      return;
    }

    selectSlot({ row: slot.row, col: slot.col }, realFrame.id, {
      shift: e.shiftKey,
      ctrl: e.ctrlKey || e.metaKey,
      slots: slotDescriptors,
    });
  };

  const handleEmptySlotClick = (
    slot: GridSlotInfo,
    e: React.MouseEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    containerRef.current?.focus();
    if (eyedropperActive) return;

    selectSlot({ row: slot.row, col: slot.col }, null, {
      shift: e.shiftKey,
      ctrl: e.ctrlKey || e.metaKey,
      slots: slotDescriptors,
    });
  };

  const handleOccupiedContextMenu = (
    slot: GridSlotInfo,
    realFrame: Frame,
    e: React.MouseEvent<HTMLDivElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (eyedropperActive) {
      setEyedropperActive(false);
      return;
    }

    const key = slotKey(slot.row, slot.col);
    const alreadyInMulti =
      selectedSlotObjs.length >= 2 &&
      (selectedSlotKeys.has(key) || selectedSet.has(realFrame.id));

    if (!alreadyInMulti && !selectedSlotKeys.has(key) && !selectedSet.has(realFrame.id)) {
      selectSlot({ row: slot.row, col: slot.col }, realFrame.id, {
        slots: slotDescriptors,
      });
    }

    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      row: slot.row,
      col: slot.col,
      frameId: realFrame.id,
    });
  };

  const handleEmptySlotContextMenu = (
    slot: GridSlotInfo,
    e: React.MouseEvent<HTMLDivElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (eyedropperActive) {
      setEyedropperActive(false);
      return;
    }

    const key = slotKey(slot.row, slot.col);
    const isPartOfMulti = selectedSlotObjs.length >= 2 && selectedSlotKeys.has(key);

    if (!isPartOfMulti) {
      selectSlot({ row: slot.row, col: slot.col }, null, {
        slots: slotDescriptors,
      });
    }

    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      row: slot.row,
      col: slot.col,
      frameId: null,
    });
  };

  // Resolve context menu target details
  const contextTarget = useMemo(() => {
    if (!contextMenu) return null;
    const frame = contextMenu.frameId
      ? realFrameMap.get(contextMenu.frameId) ?? null
      : null;
    const slot =
      layout.slots.find(
        (s) => s.row === contextMenu.row && s.col === contextMenu.col
      ) ?? null;
    const targetKey = slotKey(contextMenu.row, contextMenu.col);
    const canMerge =
      selectionMergeInfo.canMerge &&
      (selectedSlotKeys.has(targetKey) || (frame !== null && selectedSet.has(frame.id)));
    const canUnmerge = Boolean(slot?.isMerged);
    return {
      frame,
      slot,
      canMerge,
      mergeLabel: canMerge
        ? `合并网格 (${selectionMergeInfo.spanCols}×${selectionMergeInfo.spanRows})`
        : undefined,
      canUnmerge,
    };
  }, [
    contextMenu,
    realFrameMap,
    layout.slots,
    selectionMergeInfo,
    selectedSlotKeys,
    selectedSet,
  ]);

  // Cursor calculation
  let canvasCursor = 'default';
  if (isPanning) canvasCursor = 'grabbing';
  else if (spacePressed) canvasCursor = 'grab';
  else if (eyedropperActive) canvasCursor = 'crosshair';

  const isTransparentBg = gridConfig.background === 'transparent';

  // Empty state when no frames AND no merged layout template active
  if (showDropzone) {
    return (
      <div
        ref={containerRef}
        className="studio-canvas-area"
        onDragOver={handleContainerDragOver}
        onDragLeave={handleContainerDragLeave}
        onDrop={handleContainerDrop}
      >
        <div
          key="empty-dropzone"
          className={`dropzone ${fileDragOver ? 'dropzone--active' : ''}`}
        >
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '50%',
              backgroundColor: 'var(--accent-tint)',
              color: 'var(--accent)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Upload size={22} />
          </div>

          <div
            style={{
              fontSize: 13,
              fontWeight: 500,
              color: 'var(--ink-secondary)',
            }}
          >
            拖入图片或视频 · Ctrl+V 粘贴
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onOpenFilePicker}
            >
              <ImagePlus size={14} />
              <span>导入图片</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onOpenVideoPicker}
            >
              <Film size={14} />
              <span>导入视频</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      className="studio-canvas-area"
      style={{ cursor: canvasCursor, outline: 'none' }}
      onMouseDown={handleCanvasMouseDown}
      onKeyDown={handleCanvasKeyDown}
      onDragOver={handleContainerDragOver}
      onDragLeave={handleContainerDragLeave}
      onDrop={handleContainerDrop}
    >
      {/* All frames excluded notice (when no slots to display) */}
      {layout.slots.length === 0 ? (
        <div
          key="all-excluded"
          style={{
            margin: 'auto',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
            color: 'var(--ink-secondary)',
          }}
        >
          <span style={{ fontSize: 13 }}>当前所有帧均已排除</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowExcluded(true)}
            >
              <Eye size={13} />
              <span>显示已排除</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() =>
                toggleExclude(
                  frames.map((f) => f.id),
                  false
                )
              }
            >
              全部恢复
            </button>
          </div>
        </div>
      ) : (
        /* Grid Stage Wrapper (outer holds expand buttons outside overflow:hidden) */
        <div
          key="grid-stage"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            transform: `translate3d(${panX}px, ${panY}px, 0)`,
            width: stageW,
            height: stageH,
          }}
        >
          <div
            ref={stageRef}
            className={isTransparentBg && checkerboard ? 'checkerboard' : undefined}
            onMouseDown={(e) => {
              if (customGridMode && !e.ctrlKey && !e.metaKey) {
                beginMarquee(e);
              }
            }}
            style={{
              position: 'relative',
              width: stageW,
              height: stageH,
              backgroundColor: isTransparentBg
                ? checkerboard
                  ? undefined
                  : 'var(--bg-surface)'
                : gridConfig.background,
              boxShadow: 'var(--shadow-md)',
              border: '1px solid var(--border-strong)',
              overflow: 'hidden',
            }}
          >
            {visibleSlots.map((slot) => {
              const key = slotKey(slot.row, slot.col);
              const cellLeft = slot.cellX * renderScale;
              const cellTop = slot.cellY * renderScale;
              const cellWidth = slot.cellW * renderScale;
              const cellHeight = slot.cellH * renderScale;
              const isMarqueeHit = marqueeHitKeys.has(key);
              const isSlotSelected = selectedSlotKeys.has(key) || isMarqueeHit;
              const isDragTarget = dragOverSlotKey === key;
              const isHovered = hoveredInfo?.key === key;

              // Empty Slot (clickable/marquee-selectable for merge, droppable for sparse frame placement)
              if (!slot.frame) {
                return (
                  <div
                    key={`empty_${key}`}
                    className={`empty-slot ${isSlotSelected ? 'empty-slot--selected' : ''} ${isDragTarget ? 'empty-slot--drag-over' : ''}`}
                    onMouseDown={(e) => beginMarquee(e)}
                    onClick={(e) => handleEmptySlotClick(slot, e)}
                    onContextMenu={(e) => handleEmptySlotContextMenu(slot, e)}
                    onDragOver={(e) => handleSlotDragOver(slot, e)}
                    onDragLeave={() => handleSlotDragLeave(slot)}
                    onDrop={(e) => handleSlotDrop(slot, e)}
                    onMouseEnter={() =>
                      setHoveredInfo({ key, row: slot.row, col: slot.col })
                    }
                    onMouseLeave={() =>
                      setHoveredInfo((prev) => (prev?.key === key ? null : prev))
                    }
                    style={{
                      position: 'absolute',
                      left: cellLeft,
                      top: cellTop,
                      width: cellWidth,
                      height: cellHeight,
                      borderColor:
                        gridConfig.showGridLines &&
                        !isSlotSelected &&
                        !isDragTarget &&
                        !isHovered
                          ? 'transparent'
                          : undefined,
                      zIndex: isSlotSelected || isDragTarget || isHovered ? 5 : undefined,
                      cursor: spacePressed
                        ? 'grab'
                        : eyedropperActive
                          ? 'crosshair'
                          : customGridMode
                            ? 'crosshair'
                            : 'pointer',
                    }}
                  />
                );
              }

              // Occupied Slot
              const realFrame = realFrameMap.get(slot.frame.id) ?? slot.frame;
              const placed = placedByFrameId.get(realFrame.id);
              const isExcluded = realFrame.excluded;
              const activeNum = activeIndexMap.get(realFrame.id);
              const isSelected = isSlotSelected || selectedSet.has(realFrame.id);
              const isBeingDragged = draggingFrameId === realFrame.id;
              const isPlayableVideo =
                !isExcluded &&
                realFrame.source.type === 'video' &&
                Boolean(realFrame.source.videoUrl);

              const cachedCanvas = isPlayableVideo
                ? null
                : previewCache.get(
                    realFrame,
                    debouncedRenderGrid,
                    debouncedCutout
                  );

              const drawOffsetX = placed ? (placed.drawX - slot.cellX) * renderScale : 0;
              const drawOffsetY = placed ? (placed.drawY - slot.cellY) * renderScale : 0;
              const drawWidth = placed ? placed.drawW * renderScale : cellWidth;
              const drawHeight = placed ? placed.drawH * renderScale : cellHeight;

              return (
                <div
                  key={realFrame.id}
                  draggable={
                    !spacePressed &&
                    !eyedropperActive &&
                    !customGridMode &&
                    !ctrlPressed
                  }
                  onPointerDown={(e) => handleOccupiedPointerDown(realFrame, e)}
                  onMouseDown={(e) => {
                    if (customGridMode && !e.ctrlKey && !e.metaKey) beginMarquee(e);
                  }}
                  onDragStart={(e) => handleCellDragStart(realFrame.id, e)}
                  onDragOver={(e) => handleSlotDragOver(slot, e)}
                  onDragLeave={() => handleSlotDragLeave(slot)}
                  onDrop={(e) => handleSlotDrop(slot, e)}
                  onDragEnd={handleCellDragEnd}
                  onMouseEnter={() =>
                    setHoveredInfo({ key, row: slot.row, col: slot.col })
                  }
                  onMouseLeave={() => {
                    setHoveredInfo((prev) => (prev?.key === key ? null : prev));
                    if (eyedropperActive) {
                      setLoupe((prev) =>
                        prev?.frameId === realFrame.id ? null : prev
                      );
                    }
                  }}
                  onMouseMove={(e) => {
                    if (placed) handleOccupiedMouseMove(placed, realFrame, e);
                  }}
                  onClick={(e) => {
                    if (placed) handleOccupiedClick(slot, placed, realFrame, e);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (!eyedropperActive && !customGridMode) {
                      setCroppingFrameId(realFrame.id);
                    }
                  }}
                  onContextMenu={(e) => handleOccupiedContextMenu(slot, realFrame, e)}
                  style={{
                    position: 'absolute',
                    left: cellLeft,
                    top: cellTop,
                    width: cellWidth,
                    height: cellHeight,
                    opacity: isBeingDragged ? 0.35 : isExcluded ? 0.48 : 1,
                    zIndex: isDragTarget || isSelected || isHovered ? 5 : undefined,
                    boxShadow: isDragTarget
                      ? 'inset 0 0 0 2.5px var(--accent), 0 0 0 3px var(--accent-ring)'
                      : isSelected
                        ? 'inset 0 0 0 2px var(--accent), 0 0 0 2px var(--accent-ring)'
                        : isHovered
                          ? 'inset 0 0 0 2px var(--accent)'
                          : gridConfig.showGridLines
                            ? 'none'
                            : 'inset 0 0 0 1px rgba(37, 99, 235, 0.12)',
                    cursor: isOffsetDragging
                      ? 'grabbing'
                      : ctrlPressed && !eyedropperActive && !spacePressed
                        ? 'grab'
                        : eyedropperActive || customGridMode
                          ? 'crosshair'
                          : spacePressed
                            ? 'grab'
                            : 'pointer',
                    overflow: 'hidden',
                  }}
                >
                  {/* Frame Bitmap or Live Synchronized Video */}
                  <div
                    style={{
                      position: 'absolute',
                      left: drawOffsetX,
                      top: drawOffsetY,
                      width: drawWidth,
                      height: drawHeight,
                      pointerEvents: 'none',
                    }}
                  >
                    {isPlayableVideo ? (
                      <VideoCellPlayer
                        frame={realFrame}
                        uniformCrop={debouncedRenderGrid.uniformCrop}
                        width={drawWidth}
                        height={drawHeight}
                        playback={videoPlayback}
                        isMaster={realFrame.id === masterVideoId}
                        maxDuration={maxVideoDuration}
                        onReportTime={reportVideoTime}
                        onMasterEnded={handleMasterEnded}
                      />
                    ) : (
                      cachedCanvas && (
                        <FrameBitmapCanvas
                          sourceCanvas={cachedCanvas}
                          width={drawWidth}
                          height={drawHeight}
                          pixelated={renderScale >= 1.5}
                        />
                      )
                    )}
                  </div>

                  {/* Excluded diagonal hatch overlay */}
                  {isExcluded && (
                    <div
                      className="frame-excluded-hatch"
                      style={{
                        position: 'absolute',
                        inset: 0,
                        pointerEvents: 'none',
                      }}
                    />
                  )}

                  {/* 1-based active index badge */}
                  {!isExcluded &&
                    activeNum !== undefined &&
                    cellWidth >= 28 &&
                    cellHeight >= 24 && (
                      <span
                        className="frame-badge"
                        style={{
                          position: 'absolute',
                          top: 4,
                          left: 4,
                          pointerEvents: 'none',
                        }}
                      >
                        {activeNum + 1}
                      </span>
                    )}

                  {/* Excluded quick-restore icon button */}
                  {isExcluded && cellWidth >= 28 && cellHeight >= 24 && (
                    <button
                      type="button"
                      className="btn-icon btn-xs"
                      title="恢复"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExclude([realFrame.id], false);
                      }}
                      style={{
                        position: 'absolute',
                        top: 4,
                        left: 4,
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-strong)',
                        color: 'var(--accent)',
                      }}
                    >
                      <Eye size={12} />
                    </button>
                  )}
                </div>
              );
            })}

            {/* Pixel-exact SVG Grid Stroke Lines Overlay (1:1 parity with export) */}
            {gridConfig.showGridLines &&
              gridConfig.gridLineWidth > 0 &&
              layout.totalWidth > 0 &&
              layout.totalHeight > 0 && (
                <svg
                  viewBox={`0 0 ${layout.totalWidth} ${layout.totalHeight}`}
                  width={stageW}
                  height={stageH}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: stageW,
                    height: stageH,
                    pointerEvents: 'none',
                    zIndex: 4,
                    display: 'block',
                  }}
                >
                  {layout.slots.map((slot) => {
                    const lw = Math.min(
                      gridConfig.gridLineWidth,
                      slot.cellW,
                      slot.cellH
                    );
                    const inset = lw / 2;
                    return (
                      <rect
                        key={`gl_${slot.row}_${slot.col}`}
                        x={slot.cellX + inset}
                        y={slot.cellY + inset}
                        width={Math.max(0, slot.cellW - lw)}
                        height={Math.max(0, slot.cellH - lw)}
                        fill="none"
                        stroke={gridConfig.gridLineColor}
                        strokeWidth={lw}
                        strokeLinejoin="miter"
                      />
                    );
                  })}
                </svg>
              )}

            {/* Mouse-drag Marquee Selection Rectangle */}
            {marqueeRect && (
              <div
                className="marquee-box"
                style={{
                  left: marqueeRect.x * renderScale,
                  top: marqueeRect.y * renderScale,
                  width: marqueeRect.w * renderScale,
                  height: marqueeRect.h * renderScale,
                }}
              />
            )}
          </div>

          {/* Expandable Grid Controls in Custom Grid Mode */}
          {customGridMode && (
            <>
              <button
                type="button"
                className="grid-expand-btn grid-expand-btn--col"
                title="增加一列"
                disabled={gridConfig.columns >= 32}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  updateGridConfig({
                    columns: Math.min(32, gridConfig.columns + 1),
                  });
                }}
                style={{
                  left: stageW + 8,
                  top: 0,
                  height: Math.max(28, stageH),
                }}
              >
                <Plus size={14} />
              </button>

              <button
                type="button"
                className="grid-expand-btn grid-expand-btn--row"
                title="增加一行"
                disabled={layout.rows >= 32}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  adjustMinRows(1, layout.rows);
                }}
                style={{
                  left: 0,
                  top: stageH + 8,
                  width: Math.max(28, stageW),
                }}
              >
                <Plus size={14} />
              </button>
            </>
          )}
        </div>
      )}

      {/* Top-center HUD: Eyedropper > Floating Merge/Unmerge Bar > Hover R×C Pill */}
      {eyedropperActive ? (
        <div
          className="hud-pill"
          style={{
            position: 'absolute',
            top: 12,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 18,
            borderColor: 'var(--accent)',
            color: 'var(--accent)',
          }}
        >
          <Crosshair size={13} />
          <span>点击吸色</span>
        </div>
      ) : customGridMode ||
        selectionMergeInfo.canMerge ||
        selectionMergeInfo.singleMergedSlot ? (
        <div
          className="selection-float-bar"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {selectionMergeInfo.canMerge && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleMergeSelected}
            >
              <Combine size={13} />
              <span>
                合并网格 ({selectionMergeInfo.spanCols}×{selectionMergeInfo.spanRows})
              </span>
            </button>
          )}
          {!selectionMergeInfo.canMerge && selectionMergeInfo.singleMergedSlot && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                unmergeCell(
                  selectionMergeInfo.singleMergedSlot!.row,
                  selectionMergeInfo.singleMergedSlot!.col
                )
              }
            >
              <Ungroup size={13} />
              <span>拆分网格</span>
            </button>
          )}
          {customGridMode &&
            (selectionMergeInfo.canMerge || selectionMergeInfo.singleMergedSlot) && (
              <div className="studio-divider-v" style={{ height: 16 }} />
            )}
          {customGridMode && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => openSavePresetModal(true)}
              >
                <Save size={13} />
                <span>保存模板</span>
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setCustomGridMode(false)}
              >
                <Check size={13} />
                <span>完成</span>
              </button>
            </>
          )}
        </div>
      ) : (
        hoveredInfo && (
          <div
            className="hud-pill"
            style={{
              position: 'absolute',
              top: 12,
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 15,
              pointerEvents: 'none',
            }}
          >
            第 {hoveredInfo.row + 1} 行 第 {hoveredInfo.col + 1} 列
          </div>
        )
      )}

      {/* Bottom-left compact status pill + row +/- controls */}
      <div className="hud-bar hud-bar--bottom-left">
        <div className="hud-pill">
          <span>
            {activeCount} 帧 · {layout.columns}×{layout.rows}
          </span>
          <button
            type="button"
            className="hud-mini-btn"
            title="减少空行"
            disabled={(gridConfig.minRows ?? 0) <= 0}
            onClick={() => adjustMinRows(-1, layout.rows)}
          >
            -
          </button>
          <button
            type="button"
            className="hud-mini-btn"
            title="增加空行"
            onClick={() => adjustMinRows(1, layout.rows)}
          >
            +
          </button>
        </div>

        {excludedCount > 0 && (
          <button
            type="button"
            className={`hud-pill ${showExcluded ? 'btn-icon--active' : ''}`}
            style={{ cursor: 'pointer' }}
            title={showExcluded ? '隐藏已排除帧' : '显示已排除帧'}
            onClick={() => setShowExcluded((v) => !v)}
          >
            {showExcluded ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>{excludedCount}</span>
          </button>
        )}
      </div>

      {/* Bottom-center synchronized multi-video playback bar */}
      {activeVideos.length > 0 && (
        <div
          className="video-bar"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="btn-icon btn-xs"
            title={videoPlayback.playing ? '暂停' : '播放'}
            onClick={toggleVideoPlaying}
          >
            {videoPlayback.playing ? <Pause size={13} /> : <Play size={13} />}
          </button>

          <button
            type="button"
            className="btn-icon btn-xs"
            title="同步从头播放"
            onClick={() => {
              seekAllVideos(0);
              setVideoPlaying(true);
            }}
          >
            <RotateCcw size={13} />
          </button>

          <input
            type="range"
            className="video-scrub"
            min={0}
            max={Math.max(0.1, maxVideoDuration)}
            step={0.05}
            value={Math.min(
              videoPlayback.currentTime,
              Math.max(0.1, maxVideoDuration)
            )}
            onChange={(e) => seekAllVideos(Number(e.target.value))}
            aria-label="播放进度"
          />

          <span className="video-time">
            {formatDurationShort(videoPlayback.currentTime)} /{' '}
            {formatDurationShort(maxVideoDuration)}
          </span>

          <button
            type="button"
            className="btn-icon btn-xs"
            title={videoPlayback.muted ? '取消静音' : '静音'}
            onClick={() => setVideoMuted(!videoPlayback.muted)}
          >
            {videoPlayback.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </button>

          <button
            type="button"
            className={`btn-icon btn-xs ${videoPlayback.loop ? 'btn-icon--active' : ''}`}
            title="循环播放"
            onClick={() => setVideoLoop(!videoPlayback.loop)}
          >
            <Repeat size={13} />
          </button>

          <button
            type="button"
            className="video-rate-btn"
            title="切换倍速"
            onClick={handleCycleVideoRate}
          >
            {videoPlayback.rate}×
          </button>
        </div>
      )}

      {/* Bottom-right compact zoom & checkerboard bar */}
      <div className="hud-bar hud-bar--bottom-right">
        <button
          type="button"
          className="btn-icon btn-xs"
          title="缩小"
          onClick={() => zoomBy(1 / 1.25)}
        >
          <Minus size={13} />
        </button>

        <button
          type="button"
          className="btn btn-ghost btn-xs"
          title="重置 100%"
          onClick={resetZoom100}
          style={{ minWidth: 44, fontVariantNumeric: 'tabular-nums' }}
        >
          {Math.round(userZoom * 100)}%
        </button>

        <button
          type="button"
          className="btn-icon btn-xs"
          title="放大"
          onClick={() => zoomBy(1.25)}
        >
          <Plus size={13} />
        </button>

        <button
          type="button"
          className="btn-icon btn-xs"
          title="适应窗口"
          onClick={fitToView}
        >
          <Maximize2 size={13} />
        </button>

        <div className="studio-divider-v" style={{ height: 14 }} />

        <button
          type="button"
          className={`btn-icon btn-xs ${checkerboard ? 'btn-icon--active' : ''}`}
          title="棋盘格"
          onClick={() => setCheckerboard(!checkerboard)}
        >
          <Grid2x2 size={13} />
        </button>
      </div>

      {/* Eyedropper Magnifier Loupe */}
      {eyedropperActive && loupe && (
        <EyedropperLoupe
          clientX={loupe.clientX}
          clientY={loupe.clientY}
          pixels={loupe.pixels}
          hex={loupe.hex}
        />
      )}

      {/* Slot / Frame Context Menu */}
      {contextMenu && contextTarget && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          frame={contextTarget.frame}
          onClose={() => setContextMenu(null)}
          onImportImage={
            !contextTarget.frame
              ? (file) =>
                  void handleImportMediaToSlot(
                    { row: contextMenu.row, col: contextMenu.col },
                    file
                  )
              : undefined
          }
          onImportVideo={
            !contextTarget.frame
              ? (file) =>
                  void handleImportMediaToSlot(
                    { row: contextMenu.row, col: contextMenu.col },
                    file
                  )
              : undefined
          }
          canMerge={contextTarget.canMerge}
          mergeLabel={contextTarget.mergeLabel}
          onMerge={contextTarget.canMerge ? handleMergeSelected : undefined}
          canUnmerge={contextTarget.canUnmerge}
          onUnmerge={
            contextTarget.canUnmerge && contextTarget.slot
              ? () => unmergeCell(contextTarget.slot!.row, contextTarget.slot!.col)
              : undefined
          }
          onCrop={
            contextTarget.frame
              ? () => setCroppingFrameId(contextTarget.frame!.id)
              : undefined
          }
          onReplaceFile={
            contextTarget.frame
              ? (file) => onReplaceFrameFile(contextTarget.frame!.id, file)
              : undefined
          }
          onToggleExclude={
            contextTarget.frame
              ? () =>
                  toggleExclude(
                    [contextTarget.frame!.id],
                    !contextTarget.frame!.excluded
                  )
              : undefined
          }
          onFlipH={
            contextTarget.frame
              ? () =>
                  updateFrameTransforms([contextTarget.frame!.id], {
                    flipH: !contextTarget.frame!.transforms.flipH,
                  })
              : undefined
          }
          onFlipV={
            contextTarget.frame
              ? () =>
                  updateFrameTransforms([contextTarget.frame!.id], {
                    flipV: !contextTarget.frame!.transforms.flipV,
                  })
              : undefined
          }
          onDelete={
            contextTarget.frame
              ? () => deleteFrames([contextTarget.frame!.id])
              : undefined
          }
        />
      )}
    </div>
  );
};
