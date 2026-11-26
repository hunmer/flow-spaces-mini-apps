import React, { useEffect, useRef, useState } from 'react';
import {
  FileArchive,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Square,
  Upload,
} from 'lucide-react';
import { ExtractionStats, FrameItem, VideoSourceMeta } from '../types/FrameStudio';
import {
  clampRange,
  estimateFrameCount,
  formatFileSize,
  formatTimecode,
  formatTimecodeMs,
  parseTimecode,
} from '../utils/timecode';
import {
  extractFramesFromVideoUrl,
  importGifAsFrames,
  importImagesAsFrames,
  importZipAsFrames,
  probeVideoMetadata,
} from '../utils/mediaEngine';

const MAX_FILE_BYTES = 500 * 1024 * 1024;
const HIGH_FRAME_CONFIRM_THRESHOLD = 300;

interface StepExtractProps {
  source: VideoSourceMeta | null;
  onSourceChange: (src: VideoSourceMeta | null) => void;
  fps: number;
  onFpsChange: (fps: number) => void;
  onFramesExtracted: (frames: FrameItem[], stats: ExtractionStats) => void;
  onRequestConfirm: (opts: {
    title: string;
    detail: string;
    confirmLabel: string;
    onConfirm: () => void;
  }) => void;
  onNotify: (message: string) => void;
}

export function StepExtract({
  source,
  onSourceChange,
  fps,
  onFpsChange,
  onFramesExtracted,
  onRequestConfirm,
  onNotify,
}: StepExtractProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [rangeStart, setRangeStart] = useState(0);
  const [rangeEnd, setRangeEnd] = useState(0);
  const [startText, setStartText] = useState('00:00.00');
  const [endText, setEndText] = useState('00:00.00');
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopPlayback, setLoopPlayback] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState<{
    stage: 'parsing' | 'extracting';
    current: number;
    total: number;
  }>({ stage: 'parsing', current: 0, total: 0 });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!source) {
      setRangeStart(0);
      setRangeEnd(0);
      setStartText('00:00.00');
      setEndText('00:00.00');
      setCurrentTime(0);
      setIsPlaying(false);
      return;
    }
    setRangeStart(0);
    setRangeEnd(source.duration);
    setStartText(formatTimecode(0));
    setEndText(formatTimecode(source.duration));
    setCurrentTime(0);
    setIsPlaying(false);
  }, [source]);

  // Real <video> playback sync
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !source) return;

    const onTimeUpdate = () => {
      const t = video.currentTime;
      setCurrentTime(t);
      if (t >= rangeEnd && rangeEnd > 0) {
        if (loopPlayback) {
          video.currentTime = rangeStart;
          if (!video.paused) void video.play();
        } else {
          video.pause();
          setIsPlaying(false);
        }
      }
    };

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);

    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    return () => {
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
    };
  }, [source, rangeStart, rangeEnd, loopPlayback]);

  const handleFiles = async (fileList: FileList | File[]) => {
    setErrorMsg(null);
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const first = files[0];
    if (first.size > MAX_FILE_BYTES) {
      setErrorMsg('文件超过 500MB 上限');
      return;
    }

    if (first.name.toLowerCase().endsWith('.zip') || first.type === 'application/zip') {
      try {
        setExtracting(true);
        const imported = await importZipAsFrames(first);
        if (imported.length === 0) {
          setErrorMsg('ZIP 内未发现图片文件');
          return;
        }
        onFramesExtracted(imported, {
          path: 'import',
          durationMs: 0,
          frameCount: imported.length,
          skippedFrames: 0,
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'ZIP 解析失败');
      } finally {
        setExtracting(false);
      }
      return;
    }

    // Animated GIF → decode every frame directly
    if (first.type === 'image/gif' || /\.gif$/i.test(first.name)) {
      try {
        setExtracting(true);
        const imported = await importGifAsFrames(first);
        if (imported.length > 0) {
          onFramesExtracted(imported, {
            path: 'import',
            durationMs: 0,
            frameCount: imported.length,
            skippedFrames: 0,
          });
          return;
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'GIF 拆分失败');
        return;
      } finally {
        setExtracting(false);
      }
      // Not an animated GIF (or unsupported) → fall through as a static image
    }

    const imageFiles = files.filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(f.name)
    );
    if (imageFiles.length > 0 && !first.type.startsWith('video/')) {
      try {
        setExtracting(true);
        const imported = await importImagesAsFrames(imageFiles);
        if (imported.length === 0) {
          setErrorMsg('未解析到有效图片');
          return;
        }
        onFramesExtracted(imported, {
          path: 'import',
          durationMs: 0,
          frameCount: imported.length,
          skippedFrames: 0,
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '图片导入失败');
      } finally {
        setExtracting(false);
      }
      return;
    }

    // Video file
    try {
      const meta = await probeVideoMetadata(first);
      if (source?.url) {
        URL.revokeObjectURL(source.url);
      }
      onSourceChange(meta);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '视频加载失败');
    }
  };

  const handleResetSource = () => {
    if (source?.url) {
      URL.revokeObjectURL(source.url);
    }
    onSourceChange(null);
    setErrorMsg(null);
  };

  const togglePlay = () => {
    if (!source) return;
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      if (video.currentTime < rangeStart || video.currentTime >= rangeEnd) {
        video.currentTime = rangeStart;
      }
      void video.play();
    } else {
      video.pause();
    }
  };

  const updateStart = (val: number) => {
    if (!source) return;
    const clamped = clampRange(val, rangeEnd, source.duration);
    setRangeStart(clamped.start);
    setStartText(formatTimecode(clamped.start));
    setCurrentTime(clamped.start);
    const video = videoRef.current;
    if (video) {
      // While dragging the start handle, freeze the player on the current drag position
      if (!video.paused) video.pause();
      video.currentTime = clamped.start;
    }
  };

  const updateEnd = (val: number) => {
    if (!source) return;
    const clamped = clampRange(rangeStart, val, source.duration);
    setRangeEnd(clamped.end);
    setEndText(formatTimecode(clamped.end));
    const video = videoRef.current;
    if (video) {
      // While dragging the end handle, freeze the player on the current drag position
      if (!video.paused) video.pause();
      video.currentTime = Math.max(clamped.start, clamped.end - 0.05);
    }
  };

  const commitStartText = () => {
    if (!source) return;
    const parsed = parseTimecode(startText);
    if (parsed === null) {
      setStartText(formatTimecode(rangeStart));
      return;
    }
    updateStart(parsed);
  };

  const commitEndText = () => {
    if (!source) return;
    const parsed = parseTimecode(endText);
    if (parsed === null) {
      setEndText(formatTimecode(rangeEnd));
      return;
    }
    updateEnd(parsed);
  };

  const estimatedFrames = source ? estimateFrameCount(rangeStart, rangeEnd, fps) : 0;

  const runExtraction = async () => {
    if (!source) return;
    setErrorMsg(null);
    setIsPlaying(false);
    videoRef.current?.pause();

    const controller = new AbortController();
    abortRef.current = controller;
    setExtracting(true);
    setProgress({ stage: 'parsing', current: 0, total: estimatedFrames });

    try {
      const result = await extractFramesFromVideoUrl(
        source.url,
        rangeStart,
        rangeEnd,
        fps,
        controller.signal,
        setProgress
      );

      if (result.frames.length > 0) {
        onFramesExtracted(result.frames, result.stats);
        if (controller.signal.aborted) {
          onNotify(`已保留 ${result.frames.length} 帧`);
        }
      } else if (!controller.signal.aborted) {
        setErrorMsg('提取 0 帧');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '帧提取失败');
    } finally {
      setExtracting(false);
      abortRef.current = null;
    }
  };

  const handleStartExtract = () => {
    if (!source || estimatedFrames <= 0) return;
    if (estimatedFrames > HIGH_FRAME_CONFIRM_THRESHOLD) {
      onRequestConfirm({
        title: '确认提取大量帧',
        detail: `预计提取 ${estimatedFrames} 帧`,
        confirmLabel: '开始提取',
        onConfirm: () => {
          void runExtraction();
        },
      });
      return;
    }
    void runExtraction();
  };

  const handleCancelExtract = () => {
    abortRef.current?.abort();
  };

  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 0;

  return (
    <div className="pt-3 space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="video/*,image/*,.zip"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {errorMsg && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-lg bg-[#EFF6FF] border border-[#93C5FD] text-xs font-medium text-[#1E3A8A] flex items-center justify-between"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-[#2563EB] hover:underline ml-3"
          >
            关闭
          </button>
        </div>
      )}

      {!source ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files) void handleFiles(e.dataTransfer.files);
          }}
          className={`rounded-xl border-2 border-dashed transition-colors px-6 py-10 flex flex-col items-center justify-center gap-4 ${
            isDragging
              ? 'border-[#2563EB] bg-[#EFF6FF]'
              : 'border-[#CBDDF8] bg-[#FAFCFF] hover:border-[#93C5FD]'
          }`}
        >
          <div className="w-12 h-12 rounded-xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
            <Upload className="w-5 h-5" />
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              选择素材
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[#738EB5] tabular-nums">
            <span>MP4 / MOV / WebM</span>
            <span aria-hidden="true">·</span>
            <span>PNG / JPG / GIF</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <FileArchive className="w-3.5 h-3.5" />
              ZIP
            </span>
            <span aria-hidden="true">·</span>
            <span>≤ 500MB</span>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Video Preview */}
          <div className="lg:col-span-6 space-y-3">
            <div className="relative rounded-lg overflow-hidden bg-[#0F2140] aspect-video flex items-center justify-center border border-[#D9E6FA]">
              <video
                ref={videoRef}
                src={source.url}
                muted
                playsInline
                className="max-w-full max-h-full object-contain"
              />
            </div>

            <div className="flex items-center justify-between gap-3 px-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={isPlaying ? '暂停' : '播放'}
                  onClick={togglePlay}
                  className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] hover:bg-[#DBEAFE] flex items-center justify-center transition-colors"
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  aria-label="循环播放"
                  aria-pressed={loopPlayback}
                  onClick={() => setLoopPlayback((v) => !v)}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                    loopPlayback
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#F4F8FF] text-[#4A658C] hover:bg-[#E8F1FF]'
                  }`}
                >
                  <Repeat className="w-4 h-4" />
                </button>
                <span className="font-mono text-xs text-[#0F2140] tabular-nums ml-1">
                  {formatTimecodeMs(currentTime)} / {formatTimecodeMs(source.duration)}
                </span>
              </div>

              <button
                type="button"
                disabled={extracting}
                onClick={handleResetSource}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E3A8A] bg-[#F4F8FF] border border-[#D9E6FA] rounded-lg hover:bg-[#E8F1FF] transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重新选择
              </button>
            </div>
          </div>

          {/* Right: Timeline & FPS Configuration */}
          <div className="lg:col-span-6 space-y-5">
            {/* File info row */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EDF3FC]">
              <span className="text-sm font-semibold text-[#0F2140] truncate max-w-[260px]">
                {source.name}
              </span>
              <div className="flex items-center gap-2 text-xs text-[#4A658C] font-mono tabular-nums">
                <span>
                  {source.width}×{source.height}
                </span>
                <span aria-hidden="true">·</span>
                <span>{formatTimecode(source.duration)}</span>
                <span aria-hidden="true">·</span>
                <span>{formatFileSize(source.size)}</span>
              </div>
            </div>

            {/* Dual-handle timeline range */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#0F2140]">时间范围</span>
                <span className="font-mono text-[#2563EB] font-medium tabular-nums">
                  {formatTimecode(Math.max(0, rangeEnd - rangeStart))}
                </span>
              </div>

              {/* Visual range track */}
              <div className="relative h-8 flex items-center">
                <div className="w-full h-1.5 rounded-full bg-[#E2ECFA] relative">
                  <div
                    className="absolute top-0 bottom-0 rounded-full bg-[#2563EB]"
                    style={{
                      left: `${source.duration > 0 ? (rangeStart / source.duration) * 100 : 0}%`,
                      right: `${source.duration > 0 ? 100 - (rangeEnd / source.duration) * 100 : 0}%`,
                    }}
                  />
                </div>
                <input
                  type="range"
                  aria-label="起始时间滑块"
                  min={0}
                  max={source.duration}
                  step={0.01}
                  value={rangeStart}
                  onChange={(e) => updateStart(Number(e.target.value))}
                  className="fp-dual-range absolute inset-0 w-full"
                  style={{ zIndex: rangeStart > source.duration * 0.85 ? 22 : 20 }}
                />
                <input
                  type="range"
                  aria-label="结束时间滑块"
                  min={0}
                  max={source.duration}
                  step={0.01}
                  value={rangeEnd}
                  onChange={(e) => updateEnd(Number(e.target.value))}
                  className="fp-dual-range absolute inset-0 w-full"
                  style={{ zIndex: 21 }}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-[#D9E6FA] bg-[#FAFCFF]">
                  <span className="text-xs text-[#4A658C] shrink-0">起始</span>
                  <input
                    type="text"
                    aria-label="起始时间"
                    value={startText}
                    onChange={(e) => setStartText(e.target.value)}
                    onBlur={commitStartText}
                    onKeyDown={(e) => e.key === 'Enter' && commitStartText()}
                    className="w-20 text-right font-mono text-xs text-[#0F2140] bg-transparent focus:outline-none tabular-nums"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-[#D9E6FA] bg-[#FAFCFF]">
                  <span className="text-xs text-[#4A658C] shrink-0">结束</span>
                  <input
                    type="text"
                    aria-label="结束时间"
                    value={endText}
                    onChange={(e) => setEndText(e.target.value)}
                    onBlur={commitEndText}
                    onKeyDown={(e) => e.key === 'Enter' && commitEndText()}
                    className="w-20 text-right font-mono text-xs text-[#0F2140] bg-transparent focus:outline-none tabular-nums"
                  />
                </label>
              </div>
            </div>

            {/* FPS control */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="extract-fps-num" className="text-xs font-medium text-[#0F2140]">
                  帧率 (FPS)
                </label>
                <input
                  id="extract-fps-num"
                  type="number"
                  min={1}
                  max={60}
                  value={fps}
                  onChange={(e) => {
                    const v = Math.max(1, Math.min(60, Number(e.target.value) || 1));
                    onFpsChange(v);
                  }}
                  className="w-16 px-2 py-1 text-right font-mono text-xs text-[#0F2140] bg-[#FAFCFF] border border-[#D9E6FA] rounded-md tabular-nums focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <input
                type="range"
                aria-label="帧率滑块"
                min={1}
                max={60}
                value={fps}
                onChange={(e) => onFpsChange(Number(e.target.value))}
                className="fp-slider w-full"
              />
            </div>

            {/* Progress or Action Row */}
            {extracting ? (
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-medium text-[#1D4ED8]">
                    {progress.stage === 'parsing' ? '解析中' : '提取帧'}
                  </span>
                  <span className="font-mono text-[#4A658C]">
                    {progress.current} / {progress.total} ({pct}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#E2ECFA] overflow-hidden">
                  <div
                    className="h-full bg-[#2563EB] transition-all duration-150"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleCancelExtract}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E3A8A] bg-[#F4F8FF] border border-[#D9E6FA] rounded-lg hover:bg-[#E8F1FF] transition-colors"
                  >
                    <Square className="w-3 h-3" />
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-4 pt-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-xs text-[#4A658C]">预估帧数</span>
                  <span
                    data-testid="estimated-frame-count"
                    className="font-mono text-lg font-semibold text-[#1D4ED8] tabular-nums"
                  >
                    {estimatedFrames}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={estimatedFrames <= 0}
                  onClick={handleStartExtract}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors whitespace-nowrap disabled:opacity-40"
                >
                  开始提取
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
