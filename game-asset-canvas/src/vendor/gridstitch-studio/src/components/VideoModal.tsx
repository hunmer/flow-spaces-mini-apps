import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Film, RotateCcw, X } from 'lucide-react';
import {
  computeSampleTimestamps,
  extractVideoFrames,
  MAX_VIDEO_FRAMES,
  probeVideoMetadata,
  videoFramesToFrames,
  type ExtractedVideoFrame,
  type VideoMetadata,
} from '../engine';
import { useAppStore } from '../store/useAppStore';
import type { VideoExtractConfig } from '../types';

function formatTime(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export const VideoModal: React.FC = () => {
  const { modals, openVideoModal, addFrames, nextUploadIndex, pushToast } =
    useAppStore();
  const file = modals.videoFile;

  const [meta, setMeta] = useState<VideoMetadata | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [config, setConfig] = useState<VideoExtractConfig>({
    startTime: 0,
    endTime: 0,
    mode: 'count',
    fps: 2,
    intervalSeconds: 0.5,
    count: 16,
    maxFrames: MAX_VIDEO_FRAMES,
  });

  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressText, setProgressText] = useState('');
  const [extracted, setExtracted] = useState<ExtractedVideoFrame[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!file) {
      setMeta(null);
      setProbeError(null);
      setExtracted([]);
      setExtracting(false);
      setProgress(0);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setMeta(null);
    setProbeError(null);
    setExtracted([]);
    setExtracting(false);
    setProgress(0);

    probeVideoMetadata(file)
      .then((m) => {
        if (cancelled) {
          URL.revokeObjectURL(m.objectUrl);
          return;
        }
        createdUrl = m.objectUrl;
        setMeta(m);
        setConfig({
          startTime: 0,
          endTime: m.duration,
          mode: 'count',
          fps: 2,
          intervalSeconds: 0.5,
          count: Math.min(24, Math.max(1, Math.round(m.duration * 2))),
          maxFrames: MAX_VIDEO_FRAMES,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '无法加载视频';
        setProbeError(msg);
      });

    return () => {
      cancelled = true;
      abortRef.current?.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [file]);

  const estimatedCount = useMemo(() => {
    if (!meta) return 0;
    return computeSampleTimestamps(config, meta.duration).times.length;
  }, [meta, config]);

  if (!file) return null;

  const seekPreview = (t: number) => {
    const v = videoRef.current;
    if (v && Number.isFinite(t)) {
      v.currentTime = Math.max(0, Math.min(meta?.duration ?? t, t));
    }
  };

  const handleClose = () => {
    abortRef.current?.abort();
    openVideoModal(null);
  };

  const handleStartExtract = async () => {
    if (!meta || extracting) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setExtracting(true);
    setProgress(0);
    setProgressText('');
    setExtracted([]);

    try {
      const result = await extractVideoFrames(file, config, {
        signal: controller.signal,
        onProgress: (p, done, total) => {
          setProgress(p);
          setProgressText(`${done} / ${total}`);
        },
      });
      setExtracted(result);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        pushToast('已取消抽帧', 'info');
      } else {
        pushToast(err instanceof Error ? err.message : '抽帧失败', 'error');
      }
    } finally {
      setExtracting(false);
      abortRef.current = null;
    }
  };

  const handleCancelExtract = () => {
    abortRef.current?.abort();
  };

  const toggleFrameSelect = (id: string) => {
    setExtracted((prev) =>
      prev.map((f) => (f.id === id ? { ...f, selected: !f.selected } : f))
    );
  };

  const selectAll = () => {
    setExtracted((prev) => prev.map((f) => ({ ...f, selected: true })));
  };

  const invertSelection = () => {
    setExtracted((prev) => prev.map((f) => ({ ...f, selected: !f.selected })));
  };

  const selectedCount = extracted.filter((f) => f.selected).length;

  const handleConfirmImport = () => {
    if (selectedCount === 0) return;
    const frames = videoFramesToFrames(extracted, file.name, nextUploadIndex);
    addFrames(frames);
    pushToast(`已导入 ${frames.length} 帧视频画面`, 'info');
    openVideoModal(null);
  };

  const startPct =
    meta && meta.duration > 0 ? (config.startTime / meta.duration) * 100 : 0;
  const endPct =
    meta && meta.duration > 0 ? (config.endTime / meta.duration) * 100 : 100;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !extracting) handleClose();
      }}
    >
      <div
        className="modal-dialog modal-dialog--lg"
        role="dialog"
        aria-modal="true"
        aria-label="视频抽帧"
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <Film size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <h2
              className="modal-title"
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={file.name}
            >
              {file.name}
            </h2>
            {meta && (
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--ink-muted)',
                  fontVariantNumeric: 'tabular-nums',
                  flexShrink: 0,
                }}
              >
                {meta.width}×{meta.height} · {formatTime(meta.duration)}
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn-icon btn-sm"
            onClick={handleClose}
            title="关闭"
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {probeError ? (
            <div
              style={{
                padding: '16px 14px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--accent-tint)',
                border: '1px solid var(--accent)',
                color: 'var(--ink)',
                fontSize: 13,
              }}
            >
              {probeError}
            </div>
          ) : !meta ? (
            <div
              style={{
                padding: '32px 0',
                textAlign: 'center',
                color: 'var(--ink-secondary)',
              }}
            >
              读取视频中...
            </div>
          ) : extracted.length === 0 ? (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  background: '#0a1224',
                  borderRadius: 'var(--radius-md)',
                  overflow: 'hidden',
                  border: '1px solid var(--border)',
                }}
              >
                <video
                  ref={videoRef}
                  src={meta.objectUrl}
                  muted
                  playsInline
                  style={{
                    maxHeight: 230,
                    maxWidth: '100%',
                    display: 'block',
                  }}
                />
              </div>

              {/* Visual range timeline */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="panel-row">
                  <span className="panel-label">时间范围</span>
                  <span
                    style={{
                      fontSize: 12,
                      fontVariantNumeric: 'tabular-nums',
                      color: 'var(--ink)',
                    }}
                  >
                    {formatTime(config.startTime)} — {formatTime(config.endTime)}
                  </span>
                </div>

                <div
                  style={{
                    position: 'relative',
                    height: 22,
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: `${startPct}%`,
                      width: `${Math.max(0.5, endPct - startPct)}%`,
                      background: 'var(--accent-tint-strong)',
                      borderLeft: '2px solid var(--accent)',
                      borderRight: '2px solid var(--accent)',
                    }}
                  />
                </div>

                <div className="panel-grid-2">
                  <div className="panel-row">
                    <span className="panel-label">开始</span>
                    <input
                      type="range"
                      className="range-slider"
                      min={0}
                      max={meta.duration}
                      step={0.05}
                      disabled={extracting}
                      value={config.startTime}
                      onChange={(e) => {
                        const v = Math.min(
                          parseFloat(e.target.value),
                          config.endTime
                        );
                        setConfig((c) => ({ ...c, startTime: v }));
                        seekPreview(v);
                      }}
                    />
                  </div>
                  <div className="panel-row">
                    <span className="panel-label">结束</span>
                    <input
                      type="range"
                      className="range-slider"
                      min={0}
                      max={meta.duration}
                      step={0.05}
                      disabled={extracting}
                      value={config.endTime}
                      onChange={(e) => {
                        const v = Math.max(
                          parseFloat(e.target.value),
                          config.startTime
                        );
                        setConfig((c) => ({ ...c, endTime: v }));
                        seekPreview(v);
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Extraction mode & parameter */}
              <div className="panel-row">
                <span className="panel-label">方式</span>
                <div className="segmented" style={{ width: 220 }}>
                  {(
                    [
                      { id: 'fps', label: '帧率' },
                      { id: 'interval', label: '间隔' },
                      { id: 'count', label: '数量' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`segmented-btn ${config.mode === m.id ? 'segmented-btn--active' : ''}`}
                      disabled={extracting}
                      onClick={() => setConfig((c) => ({ ...c, mode: m.id }))}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {config.mode === 'fps' && (
                <div className="panel-row">
                  <span className="panel-label">帧率 (fps)</span>
                  <div className="panel-slider-row">
                    <input
                      type="range"
                      className="range-slider"
                      min={0.1}
                      max={60}
                      step={0.1}
                      disabled={extracting}
                      value={config.fps}
                      onChange={(e) =>
                        setConfig((c) => ({
                          ...c,
                          fps: parseFloat(e.target.value),
                        }))
                      }
                    />
                    <input
                      type="number"
                      className="input input-num"
                      min={0.1}
                      max={60}
                      step={0.1}
                      disabled={extracting}
                      value={config.fps}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v)) {
                          setConfig((c) => ({
                            ...c,
                            fps: Math.max(0.1, Math.min(60, v)),
                          }));
                        }
                      }}
                    />
                  </div>
                </div>
              )}

              {config.mode === 'interval' && (
                <div className="panel-row">
                  <span className="panel-label">间隔 (秒)</span>
                  <div className="panel-slider-row">
                    <input
                      type="range"
                      className="range-slider"
                      min={0.1}
                      max={60}
                      step={0.1}
                      disabled={extracting}
                      value={config.intervalSeconds}
                      onChange={(e) =>
                        setConfig((c) => ({
                          ...c,
                          intervalSeconds: parseFloat(e.target.value),
                        }))
                      }
                    />
                    <input
                      type="number"
                      className="input input-num"
                      min={0.1}
                      max={60}
                      step={0.1}
                      disabled={extracting}
                      value={config.intervalSeconds}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v)) {
                          setConfig((c) => ({
                            ...c,
                            intervalSeconds: Math.max(0.1, Math.min(60, v)),
                          }));
                        }
                      }}
                    />
                  </div>
                </div>
              )}

              {config.mode === 'count' && (
                <div className="panel-row">
                  <span className="panel-label">数量</span>
                  <div className="panel-slider-row">
                    <input
                      type="range"
                      className="range-slider"
                      min={1}
                      max={MAX_VIDEO_FRAMES}
                      step={1}
                      disabled={extracting}
                      value={config.count}
                      onChange={(e) =>
                        setConfig((c) => ({
                          ...c,
                          count: parseInt(e.target.value, 10),
                        }))
                      }
                    />
                    <input
                      type="number"
                      className="input input-num"
                      min={1}
                      max={MAX_VIDEO_FRAMES}
                      step={1}
                      disabled={extracting}
                      value={config.count}
                      onChange={(e) => {
                        const v = parseInt(e.target.value, 10);
                        if (Number.isFinite(v)) {
                          setConfig((c) => ({
                            ...c,
                            count: Math.max(1, Math.min(MAX_VIDEO_FRAMES, v)),
                          }));
                        }
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="panel-row">
                <span className="panel-label">预计帧数</span>
                <span
                  className="frame-badge"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {estimatedCount} 帧
                </span>
              </div>

              {extracting && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="panel-row">
                    <span className="panel-label">抽帧中 {progressText}</span>
                    <span style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
                      {progress}%
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="panel-row">
                <span style={{ fontSize: 12, fontWeight: 500 }}>
                  已选 {selectedCount} / {extracted.length} 帧
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={selectAll}
                  >
                    全选
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={invertSelection}
                  >
                    反选
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => setExtracted([])}
                  >
                    <RotateCcw size={12} />
                    重新设置
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(108px, 1fr))',
                  gap: 8,
                  maxHeight: 380,
                  overflowY: 'auto',
                  padding: 2,
                }}
              >
                {extracted.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleFrameSelect(item.id)}
                    style={{
                      position: 'relative',
                      padding: 4,
                      borderRadius: 'var(--radius-sm)',
                      border: `1.5px solid ${item.selected ? 'var(--accent)' : 'var(--border)'}`,
                      background: item.selected
                        ? 'var(--accent-tint)'
                        : 'var(--bg-subtle)',
                      opacity: item.selected ? 1 : 0.48,
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      textAlign: 'left',
                    }}
                  >
                    <div
                      style={{
                        width: '100%',
                        aspectRatio: '16 / 10',
                        borderRadius: 3,
                        overflow: 'hidden',
                        background: '#0a1224',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        position: 'relative',
                      }}
                    >
                      <img
                        src={item.thumbnailUrl}
                        alt=""
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'contain',
                        }}
                      />
                      <span
                        style={{
                          position: 'absolute',
                          top: 4,
                          right: 4,
                          width: 16,
                          height: 16,
                          borderRadius: 4,
                          background: item.selected
                            ? 'var(--accent)'
                            : 'var(--bg-surface)',
                          border: `1px solid ${item.selected ? 'var(--accent)' : 'var(--border-strong)'}`,
                          color: 'var(--ink-on-accent)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {item.selected && <Check size={11} strokeWidth={3} />}
                      </span>
                    </div>
                    <div
                      className="panel-row"
                      style={{
                        fontSize: 11,
                        color: 'var(--ink-secondary)',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      <span>#{idx + 1}</span>
                      <span>{formatTime(item.time)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          {extracting ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleCancelExtract}
            >
              取消
            </button>
          ) : extracted.length === 0 ? (
            <>
              <button type="button" className="btn" onClick={handleClose}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!meta || !!probeError || estimatedCount === 0}
                onClick={handleStartExtract}
              >
                开始抽帧
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn" onClick={handleClose}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={selectedCount === 0}
                onClick={handleConfirmImport}
              >
                确认导入 ({selectedCount} 帧)
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
