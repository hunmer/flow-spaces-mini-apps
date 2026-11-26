import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Download,
  FileJson,
  Film,
  X,
} from 'lucide-react';
import {
  buildAtlasJSON,
  computeGridLayout,
  createZipBlob,
  downloadBlob,
  estimateExportSizeBytes,
  exportCompositeImage,
  exportCompositeVideo,
  formatDurationShort,
  formatExportFilename,
  formatToExtension,
  MAX_EXPORT_DIM,
  previewCache,
  selectSupportedVideoMime,
} from '../engine';
import { useAppStore } from '../store/useAppStore';
import type { ExportFormat } from '../types';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const FORMATS: Array<{ id: ExportFormat; label: string }> = [
  { id: 'png', label: 'PNG' },
  { id: 'jpeg', label: 'JPEG' },
  { id: 'webp', label: 'WebP' },
];

const VIDEO_FPS_OPTIONS: Array<24 | 30 | 60> = [24, 30, 60];

export const ExportModal: React.FC = () => {
  const {
    modals,
    openExportModal,
    frames,
    gridConfig,
    cutoutConfig,
    activePresetName,
    pushToast,
  } = useAppStore();

  const [exportMode, setExportMode] = useState<'video' | 'image'>('image');
  const [format, setFormat] = useState<ExportFormat>('png');
  const [quality, setQuality] = useState<number>(0.9);
  const [videoFps, setVideoFps] = useState<24 | 30 | 60>(30);
  const [loopShorter, setLoopShorter] = useState<boolean>(true);
  const [template, setTemplate] = useState<string>(
    '{preset}_{cols}x{rows}_{timestamp}'
  );
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);

  const abortRef = useRef<AbortController | null>(null);

  const activeFrames = useMemo(
    () => frames.filter((f) => !f.excluded),
    [frames]
  );

  const hasVideos = useMemo(
    () =>
      activeFrames.some(
        (f) => f.source.type === 'video' && Boolean(f.source.videoUrl)
      ),
    [activeFrames]
  );

  const maxVideoDuration = useMemo(() => {
    let maxD = 0;
    for (const f of activeFrames) {
      if (f.source.type === 'video' && f.source.duration) {
        if (f.source.duration > maxD) maxD = f.source.duration;
      }
    }
    return maxD;
  }, [activeFrames]);

  useEffect(() => {
    if (modals.export) {
      setExportMode(hasVideos ? 'video' : 'image');
      setProgress(0);
    } else {
      abortRef.current?.abort();
      abortRef.current = null;
    }
  }, [modals.export, hasVideos]);

  const layout = useMemo(() => {
    if (!modals.export) return null;
    const dims = new Map<string, { width: number; height: number }>();
    for (const f of activeFrames) {
      dims.set(f.id, previewCache.getDimensions(f, gridConfig, cutoutConfig));
    }
    return computeGridLayout(frames, gridConfig, dims);
  }, [modals.export, frames, activeFrames, gridConfig, cutoutConfig]);

  if (!modals.export || !layout) return null;

  const activeCount = layout.placed.length;
  const estBytes = estimateExportSizeBytes(
    layout.totalWidth,
    layout.totalHeight,
    format,
    quality
  );
  const overLimit =
    layout.totalWidth > MAX_EXPORT_DIM || layout.totalHeight > MAX_EXPORT_DIM;

  const isVideoMode = hasVideos && exportMode === 'video';
  const videoExt = selectSupportedVideoMime()?.ext ?? 'webm';
  const previewFilename = formatExportFilename(
    template,
    activePresetName,
    layout.columns,
    layout.rows,
    isVideoMode ? videoExt : formatToExtension(format)
  );

  const handleExportVideo = async () => {
    if (exporting || activeCount === 0 || overLimit) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setExporting(true);
    setProgress(0);
    try {
      const res = await exportCompositeVideo(
        frames,
        gridConfig,
        cutoutConfig,
        {
          fps: videoFps,
          loopShorter,
          filenameTemplate: template,
          presetName: activePresetName,
          signal: controller.signal,
        },
        (p) => setProgress(p)
      );
      downloadBlob(res.blob, res.filename);
      pushToast(`已导出 ${res.filename}`, 'info');
      openExportModal(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        pushToast('已取消导出视频', 'info');
      } else {
        pushToast(err instanceof Error ? err.message : '导出视频失败', 'error');
      }
    } finally {
      abortRef.current = null;
      setExporting(false);
    }
  };

  const handleCancelVideoExport = () => {
    abortRef.current?.abort();
  };

  const handleExportImage = async () => {
    if (exporting || activeCount === 0 || overLimit) return;
    setExporting(true);
    setProgress(0);
    try {
      const res = await exportCompositeImage(
        frames,
        gridConfig,
        cutoutConfig,
        {
          format,
          quality,
          filenameTemplate: template,
          presetName: activePresetName,
        },
        (p) => setProgress(p)
      );
      downloadBlob(res.blob, res.imageName);
      pushToast(`已导出 ${res.imageName}`, 'info');
      openExportModal(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '导出失败', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportZip = async () => {
    if (exporting || activeCount === 0 || overLimit) return;
    setExporting(true);
    setProgress(0);
    try {
      const res = await exportCompositeImage(
        frames,
        gridConfig,
        cutoutConfig,
        {
          format,
          quality,
          filenameTemplate: template,
          presetName: activePresetName,
        },
        (p) => setProgress(p)
      );
      const imageBytes = new Uint8Array(await res.blob.arrayBuffer());
      const jsonText = JSON.stringify(res.atlas, null, 2);
      const jsonBytes = new TextEncoder().encode(jsonText);
      const zipBlob = createZipBlob([
        { name: res.imageName, data: imageBytes },
        { name: res.jsonName, data: jsonBytes },
      ]);
      const zipName = res.imageName.replace(/\.[^.]+$/, '') + '.zip';
      downloadBlob(zipBlob, zipName);
      pushToast(`已导出 ${zipName}`, 'info');
      openExportModal(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '打包导出失败', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportJsonOnly = () => {
    if (exporting || activeCount === 0) return;
    const imageName = formatExportFilename(
      template,
      activePresetName,
      layout.columns,
      layout.rows,
      formatToExtension(format)
    );
    const jsonName = imageName.replace(/\.[^.]+$/, '') + '.json';
    const atlas = buildAtlasJSON(imageName, layout, gridConfig);
    const blob = new Blob([JSON.stringify(atlas, null, 2)], {
      type: 'application/json',
    });
    downloadBlob(blob, jsonName);
    pushToast(`已导出 ${jsonName}`, 'info');
    openExportModal(false);
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !exporting) openExportModal(false);
      }}
    >
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="导出"
      >
        <div className="modal-header">
          <h2 className="modal-title">导出</h2>
          <button
            type="button"
            className="btn-icon btn-sm"
            disabled={exporting}
            onClick={() => openExportModal(false)}
            title="关闭"
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {hasVideos && (
            <div className="segmented segmented--full">
              <button
                type="button"
                className={`segmented-btn ${
                  exportMode === 'video' ? 'segmented-btn--active' : ''
                }`}
                disabled={exporting}
                onClick={() => setExportMode('video')}
              >
                视频
              </button>
              <button
                type="button"
                className={`segmented-btn ${
                  exportMode === 'image' ? 'segmented-btn--active' : ''
                }`}
                disabled={exporting}
                onClick={() => setExportMode('image')}
              >
                图片
              </button>
            </div>
          )}

          {isVideoMode ? (
            <>
              <div className="panel-row">
                <span className="panel-label">帧率</span>
                <div className="segmented" style={{ width: 220 }}>
                  {VIDEO_FPS_OPTIONS.map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      className={`segmented-btn ${
                        videoFps === fps ? 'segmented-btn--active' : ''
                      }`}
                      disabled={exporting}
                      onClick={() => setVideoFps(fps)}
                    >
                      {fps} fps
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel-row">
                <span className="panel-label">短片循环</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={loopShorter}
                  disabled={exporting}
                  className={`toggle-switch ${
                    loopShorter ? 'toggle-switch--checked' : ''
                  }`}
                  onClick={() => setLoopShorter((v) => !v)}
                />
              </div>
            </>
          ) : (
            <>
              <div className="panel-row">
                <span className="panel-label">格式</span>
                <div className="segmented" style={{ width: 220 }}>
                  {FORMATS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`segmented-btn ${
                        format === f.id ? 'segmented-btn--active' : ''
                      }`}
                      disabled={exporting}
                      onClick={() => setFormat(f.id)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {(format === 'jpeg' || format === 'webp') && (
                <div className="panel-row">
                  <span className="panel-label">质量</span>
                  <div className="panel-slider-row">
                    <input
                      type="range"
                      className="range-slider"
                      min={0.1}
                      max={1}
                      step={0.05}
                      disabled={exporting}
                      value={quality}
                      onChange={(e) => setQuality(parseFloat(e.target.value))}
                    />
                    <input
                      type="number"
                      className="input input-num"
                      min={0.1}
                      max={1}
                      step={0.05}
                      disabled={exporting}
                      value={quality}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v)) {
                          setQuality(Math.max(0.1, Math.min(1, v)));
                        }
                      }}
                    />
                  </div>
                </div>
              )}
            </>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="panel-row">
              <label className="panel-label" htmlFor="export-filename-template">
                文件名
              </label>
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--ink-muted)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  maxWidth: 320,
                }}
                title={previewFilename}
              >
                {previewFilename}
              </span>
            </div>
            <input
              id="export-filename-template"
              type="text"
              className="input input-full"
              disabled={exporting}
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
            />
          </div>

          <div
            className="panel-row"
            style={{
              padding: '8px 12px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <span style={{ fontWeight: 500, fontSize: 12 }}>
              {isVideoMode
                ? `${layout.totalWidth} × ${layout.totalHeight} px · ${activeCount} 格 · ${formatDurationShort(maxVideoDuration)}`
                : `${layout.totalWidth} × ${layout.totalHeight} px · ${activeCount} 帧 · ≈ ${formatBytes(estBytes)}`}
            </span>
            {overLimit && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '2px 8px',
                  borderRadius: 'var(--radius-pill)',
                  background: 'var(--accent)',
                  color: 'var(--ink-on-accent)',
                  fontSize: 11,
                  fontWeight: 600,
                }}
              >
                <AlertTriangle size={12} />
                超出 {MAX_EXPORT_DIM}px
              </span>
            )}
          </div>

          {exporting && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="panel-row">
                <span className="panel-label">
                  {isVideoMode ? '录制中' : '合成中'}
                </span>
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
        </div>

        <div className="modal-footer">
          {isVideoMode ? (
            exporting ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleCancelVideoExport}
              >
                取消
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                disabled={activeCount === 0 || overLimit}
                onClick={handleExportVideo}
              >
                <Film size={14} />
                导出视频
              </button>
            )
          ) : (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={exporting || activeCount === 0}
                onClick={handleExportJsonOnly}
              >
                <FileJson size={14} />
                仅 JSON
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={exporting || activeCount === 0 || overLimit}
                onClick={handleExportZip}
              >
                <Archive size={14} />
                图 + JSON (.zip)
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={exporting || activeCount === 0 || overLimit}
                onClick={handleExportImage}
              >
                <Download size={14} />
                导出图片
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
