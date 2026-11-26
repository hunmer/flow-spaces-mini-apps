import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileArchive,
  Film,
  Grid2x2,
  Image as ImageIcon,
  Layers,
  Link2,
  Pause,
  Play,
  Unlink2,
  Upload,
  Video,
} from 'lucide-react';
import { ExportConfig, ExportFormat, FrameItem } from '../types/FrameStudio';
import { calculateSpriteLayout } from '../utils/imageProcessing';
import { exportFramesBundle, loadImageFromUrl, triggerBlobDownload } from '../utils/mediaEngine';
import { formatFileSize } from '../utils/timecode';

interface StepExportProps {
  frames: FrameItem[];
  config: ExportConfig;
  onConfigChange: (config: ExportConfig) => void;
  onNotify: (message: string) => void;
}

const FORMAT_OPTIONS: Array<{
  id: ExportFormat;
  label: string;
  ext: string;
  icon: React.ReactNode;
}> = [
  { id: 'png-zip', label: 'PNG 序列', ext: 'ZIP', icon: <FileArchive className="w-4 h-4" /> },
  { id: 'gif', label: 'GIF 动图', ext: 'GIF', icon: <ImageIcon className="w-4 h-4" /> },
  { id: 'spritesheet', label: '精灵图', ext: 'PNG', icon: <Grid2x2 className="w-4 h-4" /> },
  { id: 'apng', label: 'APNG', ext: 'PNG', icon: <Layers className="w-4 h-4" /> },
  { id: 'webm', label: 'WebM', ext: 'ALPHA', icon: <Film className="w-4 h-4" /> },
  { id: 'mp4', label: 'MP4', ext: 'H.264', icon: <Video className="w-4 h-4" /> },
];

export function StepExport({ frames, config, onConfigChange, onNotify }: StepExportProps) {
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [sendingToHost, setSendingToHost] = useState(false);

  // 嵌入宿主画布（iframe）时才显示「导出到节点」
  const isEmbedded =
    typeof window !== 'undefined' && window.self !== window.top;
  const [lastExport, setLastExport] = useState<{
    filename: string;
    size: number;
    blob: Blob;
    durationMs: number;
  } | null>(null);

  const selectedFrames = useMemo(() => frames.filter((f) => f.selected), [frames]);
  const targetFrames = config.scope === 'selected' ? selectedFrames : frames;

  const baseW = targetFrames[0]?.width ?? frames[0]?.width ?? 480;
  const baseH = targetFrames[0]?.height ?? frames[0]?.height ?? 360;
  const outW = Math.max(16, Math.round(baseW * config.scaleX));
  const outH = Math.max(16, Math.round(baseH * config.scaleY));

  const spriteLayout = useMemo(
    () =>
      calculateSpriteLayout(
        targetFrames.length,
        outW,
        outH,
        config.columns,
        config.padding
      ),
    [targetFrames.length, outW, outH, config.columns, config.padding]
  );

  useEffect(() => {
    if (previewIndex >= targetFrames.length) {
      setPreviewIndex(0);
    }
  }, [targetFrames.length, previewIndex]);

  // Auto-play the export preview at the configured export FPS
  useEffect(() => {
    if (!previewPlaying) return;
    if (targetFrames.length <= 1 || config.format === 'spritesheet') {
      setPreviewPlaying(false);
      return;
    }
    const intervalMs = Math.max(30, Math.round(1000 / Math.max(1, config.fps)));
    const id = window.setInterval(() => {
      setPreviewIndex((i) => (i + 1) % targetFrames.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [previewPlaying, targetFrames.length, config.fps, config.format]);

  // Render export preview canvas (PRD S3-08)
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || targetFrames.length === 0) return;
    let cancelled = false;

    const renderPreview = async () => {
      const ctx = canvas.getContext('2d')!;
      if (config.format === 'spritesheet') {
        const maxPreviewW = 420;
        const scale = Math.min(1, maxPreviewW / Math.max(1, spriteLayout.totalWidth));
        canvas.width = Math.max(1, Math.round(spriteLayout.totalWidth * scale));
        canvas.height = Math.max(1, Math.round(spriteLayout.totalHeight * scale));
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const limit = Math.min(targetFrames.length, 36);
        for (let i = 0; i < limit; i++) {
          const f = targetFrames[i];
          const url = f.editedThumbUrl ?? f.originalThumbUrl;
          try {
            const img = await loadImageFromUrl(url);
            if (cancelled) return;
            const pos = spriteLayout.positions[i];
            const cellW = outW * scale;
            const cellH = outH * scale;
            const fit = Math.min(
              cellW / Math.max(1, img.naturalWidth),
              cellH / Math.max(1, img.naturalHeight)
            );
            const dw = img.naturalWidth * fit;
            const dh = img.naturalHeight * fit;
            ctx.drawImage(
              img,
              pos.x * scale + (cellW - dw) / 2,
              pos.y * scale + (cellH - dh) / 2,
              dw,
              dh
            );
          } catch {
            // Skip preview error
          }
        }
      } else {
        const f = targetFrames[previewIndex] ?? targetFrames[0];
        const url = f.editedUrl ?? f.originalUrl;
        try {
          const img = await loadImageFromUrl(url);
          if (cancelled) return;
          canvas.width = outW;
          canvas.height = outH;
          ctx.clearRect(0, 0, outW, outH);
          if (config.format === 'mp4') {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, outW, outH);
          }
          const fit = Math.min(
            outW / Math.max(1, img.naturalWidth),
            outH / Math.max(1, img.naturalHeight)
          );
          const dw = img.naturalWidth * fit;
          const dh = img.naturalHeight * fit;
          ctx.drawImage(img, (outW - dw) / 2, (outH - dh) / 2, dw, dh);
        } catch {
          // Ignore preview decode error
        }
      }
    };

    void renderPreview();
    return () => {
      cancelled = true;
    };
  }, [targetFrames, config, previewIndex, outW, outH, spriteLayout]);

  const handleScaleChange = (axis: 'x' | 'y', pct: number) => {
    const ratio = Math.max(0.1, Math.min(2, pct / 100));
    if (config.lockAspect) {
      onConfigChange({ ...config, scaleX: ratio, scaleY: ratio });
    } else if (axis === 'x') {
      onConfigChange({ ...config, scaleX: ratio });
    } else {
      onConfigChange({ ...config, scaleY: ratio });
    }
  };

  const handleExport = async () => {
    if (targetFrames.length === 0) return;
    setExporting(true);
    setProgress(0);
    try {
      const res = await exportFramesBundle(frames, config, setProgress);
      setLastExport({
        filename: res.filename,
        size: res.blob.size,
        blob: res.blob,
        durationMs: res.durationMs,
      });
      triggerBlobDownload(res.blob, res.filename);
      onNotify(`已导出 ${res.filename}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '导出失败');
    } finally {
      setExporting(false);
    }
  };

  const blobToDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('读取导出内容失败'));
      reader.readAsDataURL(blob);
    });

  // 嵌入态：按当前配置打包产物，postMessage 发给宿主画布节点（不上传、不下载）
  const handleExportToNode = async () => {
    if (targetFrames.length === 0) return;
    setSendingToHost(true);
    setProgress(0);
    try {
      const res = await exportFramesBundle(frames, config, setProgress);
      setLastExport({
        filename: res.filename,
        size: res.blob.size,
        blob: res.blob,
        durationMs: res.durationMs,
      });
      const dataUrl = await blobToDataUrl(res.blob);
      window.parent.postMessage(
        {
          type: 'framestudio:export-to-node',
          payload: {
            files: [
              {
                name: res.filename,
                mimeType: res.blob.type || 'application/octet-stream',
                dataUrl,
              },
            ],
          },
        },
        window.location.origin
      );
      onNotify(`已发送到画布节点：${res.filename}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '发送到节点失败');
    } finally {
      setSendingToHost(false);
    }
  };

  const needsFps = ['gif', 'apng', 'webm', 'mp4'].includes(config.format);
  const needsAlpha = ['gif', 'apng', 'webm'].includes(config.format);
  const isSprite = config.format === 'spritesheet';

  return (
    <div className="pt-3 space-y-5">
      {/* Format Selector Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {FORMAT_OPTIONS.map((fmt) => {
          const active = config.format === fmt.id;
          return (
            <button
              key={fmt.id}
              type="button"
              aria-pressed={active}
              onClick={() => onConfigChange({ ...config, format: fmt.id })}
              className={`flex flex-col items-start gap-1.5 p-3 rounded-xl border text-left transition-colors ${
                active
                  ? 'bg-[#2563EB] text-white border-[#2563EB]'
                  : 'bg-white text-[#0F2140] border-[#D9E6FA] hover:bg-[#F4F8FF] hover:border-[#93C5FD]'
              }`}
            >
              <div className="w-full flex items-center justify-between">
                <span className={active ? 'text-white' : 'text-[#2563EB]'}>{fmt.icon}</span>
                <span
                  className={`font-mono text-[10px] font-medium ${
                    active ? 'text-[#DBEAFE]' : 'text-[#738EB5]'
                  }`}
                >
                  {fmt.ext}
                </span>
              </div>
              <span className="text-xs font-semibold whitespace-nowrap">{fmt.label}</span>
            </button>
          );
        })}
      </div>

      {/* Config + Live Preview Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Parameters */}
        <div className="lg:col-span-7 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Export Scope */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-[#4A658C]">导出范围</span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#EFF6FF]">
                <button
                  type="button"
                  onClick={() => onConfigChange({ ...config, scope: 'all' })}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                    config.scope === 'all'
                      ? 'bg-white text-[#1D4ED8] shadow-xs'
                      : 'text-[#4A658C]'
                  }`}
                >
                  全部 ({frames.length})
                </button>
                <button
                  type="button"
                  disabled={selectedFrames.length === 0}
                  onClick={() => onConfigChange({ ...config, scope: 'selected' })}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums disabled:opacity-40 ${
                    config.scope === 'selected'
                      ? 'bg-white text-[#1D4ED8] shadow-xs'
                      : 'text-[#4A658C]'
                  }`}
                >
                  选中 ({selectedFrames.length})
                </button>
              </div>
            </div>

            {/* Filename Prefix */}
            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-[#4A658C]">文件前缀</span>
              <input
                type="text"
                aria-label="文件前缀"
                value={config.prefix}
                onChange={(e) => onConfigChange({ ...config, prefix: e.target.value })}
                className="w-full px-3 py-2 text-xs font-mono text-[#0F2140] bg-[#FAFCFF] border border-[#D9E6FA] rounded-lg focus:outline-none focus:border-[#2563EB]"
              />
            </label>
          </div>

          {/* Scale & Output Resolution */}
          <div className="space-y-2.5 pt-2 border-t border-[#EDF3FC]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-[#0F2140]">输出尺寸</span>
                <button
                  type="button"
                  aria-label="锁定比例"
                  aria-pressed={config.lockAspect}
                  onClick={() =>
                    onConfigChange({
                      ...config,
                      lockAspect: !config.lockAspect,
                      scaleY: !config.lockAspect ? config.scaleX : config.scaleY,
                    })
                  }
                  className={`p-1 rounded-md border transition-colors ${
                    config.lockAspect
                      ? 'bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]'
                      : 'bg-white text-[#738EB5] border-[#D9E6FA]'
                  }`}
                >
                  {config.lockAspect ? (
                    <Link2 className="w-3.5 h-3.5" />
                  ) : (
                    <Unlink2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              <span
                data-testid="export-resolution"
                className="font-mono text-xs font-semibold text-[#1D4ED8] tabular-nums"
              >
                {isSprite
                  ? `${spriteLayout.totalWidth}×${spriteLayout.totalHeight} (${outW}×${outH})`
                  : `${outW}×${outH}`}
              </span>
            </div>

            <div className={`grid gap-3 ${config.lockAspect ? 'grid-cols-1' : 'grid-cols-2'}`}>
              <div className="flex items-center gap-3">
                <span className="text-xs text-[#4A658C] w-10">
                  {config.lockAspect ? '缩放' : '缩放 X'}
                </span>
                <input
                  type="range"
                  aria-label="缩放 X"
                  min={10}
                  max={200}
                  value={Math.round(config.scaleX * 100)}
                  onChange={(e) => handleScaleChange('x', Number(e.target.value))}
                  className="fp-slider flex-1"
                />
                <span className="font-mono text-xs text-[#0F2140] w-10 text-right tabular-nums">
                  {Math.round(config.scaleX * 100)}%
                </span>
              </div>

              {!config.lockAspect && (
                <div className="flex items-center gap-3">
                  <span className="text-xs text-[#4A658C] w-10">缩放 Y</span>
                  <input
                    type="range"
                    aria-label="缩放 Y"
                    min={10}
                    max={200}
                    value={Math.round(config.scaleY * 100)}
                    onChange={(e) => handleScaleChange('y', Number(e.target.value))}
                    className="fp-slider flex-1"
                  />
                  <span className="font-mono text-xs text-[#0F2140] w-10 text-right tabular-nums">
                    {Math.round(config.scaleY * 100)}%
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Conditional Format Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-[#EDF3FC]">
            {needsFps && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#4A658C]">导出帧率</span>
                  <span className="font-mono font-medium text-[#0F2140] tabular-nums">
                    {config.fps} FPS
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="导出帧率"
                  min={1}
                  max={60}
                  value={config.fps}
                  onChange={(e) =>
                    onConfigChange({ ...config, fps: Number(e.target.value) })
                  }
                  className="fp-slider w-full"
                />
              </div>
            )}

            {needsAlpha && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#4A658C]">Alpha 阈值</span>
                  <span className="font-mono font-medium text-[#0F2140] tabular-nums">
                    {config.alphaThreshold}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Alpha 阈值"
                  min={0}
                  max={255}
                  value={config.alphaThreshold}
                  onChange={(e) =>
                    onConfigChange({ ...config, alphaThreshold: Number(e.target.value) })
                  }
                  className="fp-slider w-full"
                />
              </div>
            )}

            {isSprite && (
              <>
                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#D9E6FA] bg-[#FAFCFF]">
                  <span className="text-xs text-[#4A658C]">列数</span>
                  <input
                    type="number"
                    aria-label="精灵图列数"
                    min={1}
                    max={Math.max(1, targetFrames.length)}
                    value={config.columns}
                    onChange={(e) =>
                      onConfigChange({
                        ...config,
                        columns: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="w-16 text-right font-mono text-xs text-[#0F2140] bg-transparent focus:outline-none tabular-nums"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#D9E6FA] bg-[#FAFCFF]">
                  <span className="text-xs text-[#4A658C]">内边距 (px)</span>
                  <input
                    type="number"
                    aria-label="精灵图内边距"
                    min={0}
                    max={64}
                    value={config.padding}
                    onChange={(e) =>
                      onConfigChange({
                        ...config,
                        padding: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-16 text-right font-mono text-xs text-[#0F2140] bg-transparent focus:outline-none tabular-nums"
                  />
                </label>
              </>
            )}
          </div>

          {/* Export Action + Progress */}
          <div className="pt-3 border-t border-[#EDF3FC] space-y-3">
            {exporting && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-medium text-[#1D4ED8]">打包中</span>
                  <span className="font-mono text-[#4A658C]">{progress}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#E2ECFA] overflow-hidden">
                  <div
                    className="h-full bg-[#2563EB] transition-all duration-150"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-mono text-[#4A658C] tabular-nums">
                {lastExport ? (
                  <button
                    type="button"
                    onClick={() => triggerBlobDownload(lastExport.blob, lastExport.filename)}
                    className="text-[#1D4ED8] hover:underline"
                  >
                    {lastExport.filename} · {formatFileSize(lastExport.size)}
                  </button>
                ) : (
                  <span>{targetFrames.length} 帧</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exporting || sendingToHost || targetFrames.length === 0}
                  onClick={() => void handleExport()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors whitespace-nowrap disabled:opacity-40"
                >
                  <Download className="w-4 h-4" />
                  {exporting ? '导出中' : '导出文件'}
                </button>
                {isEmbedded && (
                  <button
                    type="button"
                    disabled={exporting || sendingToHost || targetFrames.length === 0}
                    onClick={() => void handleExportToNode()}
                    title="打包当前配置的产物并发送到画布节点，作为节点输出"
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg hover:bg-[#DBEAFE] transition-colors whitespace-nowrap disabled:opacity-40"
                  >
                    <Upload className="w-4 h-4" />
                    {sendingToHost ? '发送中' : '导出到节点'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Live Preview Box */}
        <div className="lg:col-span-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#0F2140]">导出预览</span>
          {!isSprite && targetFrames.length > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={previewPlaying ? '暂停预览播放' : '播放预览'}
                aria-pressed={previewPlaying}
                title={previewPlaying ? '暂停预览播放' : '按导出帧率播放预览'}
                onClick={() => setPreviewPlaying((p) => !p)}
                className={`p-1.5 rounded-lg border transition-colors ${
                  previewPlaying
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'border-[#D9E6FA] bg-white text-[#1E3A8A] hover:bg-[#EFF6FF]'
                }`}
              >
                {previewPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>
              <span className="font-mono text-[#4A658C] tabular-nums">
                #{String(previewIndex + 1).padStart(3, '0')} / {targetFrames.length}
              </span>
            </div>
          )}
          </div>

          <div className="rounded-xl border border-[#D9E6FA] checkerboard-bg aspect-[4/3] flex items-center justify-center p-3 overflow-hidden">
            <canvas
              ref={previewCanvasRef}
              data-testid="export-preview-canvas"
              className="max-w-full max-h-full object-contain"
            />
          </div>

          {!isSprite && targetFrames.length > 1 && (
            <input
              type="range"
              aria-label="预览帧序号"
              min={0}
              max={targetFrames.length - 1}
              value={previewIndex}
              onChange={(e) => setPreviewIndex(Number(e.target.value))}
              className="fp-slider w-full"
            />
          )}
        </div>
      </div>
    </div>
  );
}
