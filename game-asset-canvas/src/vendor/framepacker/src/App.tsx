import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileArchive,
  Grid,
  Keyboard,
  Scissors,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_GLOBAL_LAYER,
  ExportConfig,
  ExtractionStats,
  FrameItem,
  GlobalLayerConfig,
  VideoSourceMeta,
  WorkspaceAsset,
} from './types/FrameStudio';
import { AssetSidebar } from './components/AssetSidebar';
import { StepExtract } from './components/StepExtract';
import { StepOrganize } from './components/StepOrganize';
import { ExportModal } from './components/ExportModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import {
  captureVideoPosterThumb,
  importGifAsFrames,
  importImagesAsFrames,
  importZipAsFrames,
  probeVideoMetadata,
  revokeFrameUrls,
} from './utils/mediaEngine';
import { formatTimecode } from './utils/timecode';

const MAX_FILE_BYTES = 500 * 1024 * 1024;

interface ConfirmRequest {
  title: string;
  detail: string;
  confirmLabel: string;
  onConfirm: () => void;
}

function makeAssetId(): string {
  return `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export default function App() {
  const emptyFileInputRef = useRef<HTMLInputElement | null>(null);

  const [assets, setAssets] = useState<WorkspaceAsset[]>([]);
  const [activeAssetId, setActiveAssetId] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [isDraggingEmpty, setIsDraggingEmpty] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const activeAsset = useMemo(
    () => assets.find((a) => a.id === activeAssetId) ?? null,
    [assets, activeAssetId]
  );

  const notify = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    if (!shortcutsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShortcutsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsOpen]);

  const updateAsset = useCallback(
    (id: string, updater: (prev: WorkspaceAsset) => WorkspaceAsset) => {
      setAssets((prev) => prev.map((a) => (a.id === id ? updater(a) : a)));
    },
    []
  );

  const handleImportFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const oversized = files.find((f) => f.size > MAX_FILE_BYTES);
      if (oversized) {
        notify(`${oversized.name} 超过 500MB`);
        return;
      }

      const zipFiles = files.filter(
        (f) => f.name.toLowerCase().endsWith('.zip') || f.type === 'application/zip'
      );
      for (const zf of zipFiles) {
        try {
          const imported = await importZipAsFrames(zf);
          if (imported.length === 0) {
            notify(`${zf.name} 内未发现图片`);
            continue;
          }
          const id = makeAssetId();
          const newAsset: WorkspaceAsset = {
            id,
            name: zf.name,
            kind: 'zip',
            thumbUrl: imported[0]?.originalThumbUrl ?? null,
            source: null,
            stage: 'organize',
            fps: 20,
            frames: imported,
            extractStats: {
              path: 'import',
              durationMs: 0,
              frameCount: imported.length,
              skippedFrames: 0,
            },
            globalLayer: { ...DEFAULT_GLOBAL_LAYER },
            exportConfig: {
              ...DEFAULT_EXPORT_CONFIG,
              prefix: zf.name.replace(/\.[^.]+$/, ''),
            },
          };
          setAssets((prev) => [...prev, newAsset]);
          setActiveAssetId(id);
          notify(`已导入 ${imported.length} 帧`);
        } catch (err) {
          notify(err instanceof Error ? err.message : 'ZIP 解析失败');
        }
      }

      const videoFiles = files.filter(
        (f) =>
          f.type.startsWith('video/') ||
          /\.(mp4|mov|webm|avi|ogg|mkv)$/i.test(f.name)
      );
      for (const vf of videoFiles) {
        try {
          const meta = await probeVideoMetadata(vf);
          const poster = await captureVideoPosterThumb(meta.url);
          const id = makeAssetId();
          const newAsset: WorkspaceAsset = {
            id,
            name: meta.name,
            kind: 'video',
            thumbUrl: poster,
            source: meta,
            stage: 'extract',
            fps: 20,
            frames: [],
            extractStats: null,
            globalLayer: { ...DEFAULT_GLOBAL_LAYER },
            exportConfig: {
              ...DEFAULT_EXPORT_CONFIG,
              prefix: meta.name.replace(/\.[^.]+$/, ''),
            },
          };
          setAssets((prev) => [...prev, newAsset]);
          setActiveAssetId(id);
        } catch (err) {
          notify(err instanceof Error ? err.message : '视频加载失败');
        }
      }

      // Animated GIFs → split into frames directly
      const gifFiles = files.filter(
        (f) => !zipFiles.includes(f) && (f.type === 'image/gif' || /\.gif$/i.test(f.name))
      );
      const gifHandled: File[] = [];
      for (const gf of gifFiles) {
        try {
          const imported = await importGifAsFrames(gf);
          if (imported.length === 0) continue; // static GIF → falls through to image import
          gifHandled.push(gf);
          const id = makeAssetId();
          const newAsset: WorkspaceAsset = {
            id,
            name: gf.name,
            kind: 'images',
            thumbUrl: imported[0]?.originalThumbUrl ?? null,
            source: null,
            stage: 'organize',
            fps: 20,
            frames: imported,
            extractStats: {
              path: 'import',
              durationMs: 0,
              frameCount: imported.length,
              skippedFrames: 0,
            },
            globalLayer: { ...DEFAULT_GLOBAL_LAYER },
            exportConfig: {
              ...DEFAULT_EXPORT_CONFIG,
              prefix: gf.name.replace(/\.[^.]+$/, ''),
            },
          };
          setAssets((prev) => [...prev, newAsset]);
          setActiveAssetId(id);
          notify(`GIF 已拆分 ${imported.length} 帧`);
        } catch (err) {
          notify(err instanceof Error ? err.message : 'GIF 拆分失败');
        }
      }

      const imageFiles = files.filter(
        (f) =>
          !zipFiles.includes(f) &&
          !videoFiles.includes(f) &&
          !gifHandled.includes(f) &&
          (f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(f.name))
      );
      if (imageFiles.length > 0) {
        try {
          const imported = await importImagesAsFrames(imageFiles);
          if (imported.length > 0) {
            const id = makeAssetId();
            const label =
              imageFiles.length === 1
                ? imageFiles[0].name
                : `${imageFiles[0].name} (+${imageFiles.length - 1})`;
            const newAsset: WorkspaceAsset = {
              id,
              name: label,
              kind: 'images',
              thumbUrl: imported[0]?.originalThumbUrl ?? null,
              source: null,
              stage: 'organize',
              fps: 20,
              frames: imported,
              extractStats: {
                path: 'import',
                durationMs: 0,
                frameCount: imported.length,
                skippedFrames: 0,
              },
              globalLayer: { ...DEFAULT_GLOBAL_LAYER },
              exportConfig: {
                ...DEFAULT_EXPORT_CONFIG,
                prefix: imageFiles[0].name.replace(/\.[^.]+$/, ''),
              },
            };
            setAssets((prev) => [...prev, newAsset]);
            setActiveAssetId(id);
            notify(`已导入 ${imported.length} 帧`);
          }
        } catch (err) {
          notify(err instanceof Error ? err.message : '图片导入失败');
        }
      }
    },
    [notify]
  );

  // ===== 嵌入画布节点（iframe）双向通信：宿主注入上游输入 =====
  // 1) 挂载完成后通知宿主「FrameStudio 就绪」，宿主（FrameEditorDialog）收到
  //    后回发 `framestudio:import-from-node`；2) 收到注入消息后把每个 URL
  //    fetch 成 File 复用 handleImportFiles 分流（GIF/视频/ZIP/图片序列）。
  // 独立（非嵌入）打开时 window.parent === window，跳过握手避免自导入。
  const importFromHost = useCallback(
    async (files: Array<{ name: string; url: string }>) => {
      const fetched: File[] = [];
      for (const f of files) {
        try {
          const res = await fetch(f.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          fetched.push(new File([blob], f.name, { type: blob.type || 'application/octet-stream' }));
        } catch {
          notify(`上游输入拉取失败：${f.name}`);
        }
      }
      if (fetched.length > 0) await handleImportFiles(fetched);
    },
    [handleImportFiles, notify]
  );

  useEffect(() => {
    const post = (msg: unknown) => {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(msg, '*');
      }
    };
    post({ type: 'framestudio:ready' });
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const data = event.data;
      if (!data || typeof data !== 'object' || typeof (data as { type?: unknown }).type !== 'string') return;
      const msg = data as { type: string; payload?: { files?: Array<{ name: string; url: string }> } };
      if (msg.type === 'framestudio:import-from-node' && Array.isArray(msg.payload?.files)) {
        void importFromHost(msg.payload!.files!);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [importFromHost]);

  const handleRemoveAsset = (id: string) => {
    const target = assets.find((a) => a.id === id);
    if (!target) return;

    const executeRemove = () => {
      revokeFrameUrls(target.frames);
      if (target.source?.url) {
        URL.revokeObjectURL(target.source.url);
      }
      if (target.thumbUrl && target.frames.length === 0) {
        URL.revokeObjectURL(target.thumbUrl);
      }
      setAssets((prev) => {
        const remaining = prev.filter((a) => a.id !== id);
        if (activeAssetId === id) {
          setActiveAssetId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
    };

    if (target.frames.length > 0) {
      setConfirmReq({
        title: '移除素材',
        detail: `确认移除 ${target.name}（${target.frames.length} 帧）`,
        confirmLabel: '确认移除',
        onConfirm: executeRemove,
      });
    } else {
      executeRemove();
    }
  };

  const handleActiveSourceChange = (src: VideoSourceMeta | null) => {
    if (!activeAsset) return;
    if (src === null) {
      handleRemoveAsset(activeAsset.id);
      return;
    }
    updateAsset(activeAsset.id, (prev) => ({
      ...prev,
      name: src.name,
      source: src,
    }));
  };

  const handleActiveFramesExtracted = (newFrames: FrameItem[], stats: ExtractionStats) => {
    if (!activeAsset) return;
    revokeFrameUrls(activeAsset.frames);
    updateAsset(activeAsset.id, (prev) => ({
      ...prev,
      frames: newFrames,
      extractStats: stats,
      stage: 'organize',
      thumbUrl: newFrames[0]?.originalThumbUrl ?? prev.thumbUrl,
      exportConfig: { ...prev.exportConfig, fps: prev.fps },
    }));
    notify(`已提取 ${newFrames.length} 帧`);
  };

  const activeMetaWidth = activeAsset?.frames[0]?.width ?? activeAsset?.source?.width;
  const activeMetaHeight = activeAsset?.frames[0]?.height ?? activeAsset?.source?.height;

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-[#F5F9FF] text-[#0F2140]">
      <input
        ref={emptyFileInputRef}
        type="file"
        multiple
        accept="video/*,image/*,.zip"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleImportFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Desktop Split Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Sidebar: Uploaded Asset List */}
        <AssetSidebar
          assets={assets}
          activeAssetId={activeAssetId}
          onSelectAsset={setActiveAssetId}
          onRemoveAsset={handleRemoveAsset}
          onImportFiles={(fl) => void handleImportFiles(fl)}
        />

        {/* Right Panel: Active Asset Workspace */}
        <main
          data-testid="workspace-panel"
          className="flex-1 min-w-0 flex flex-col bg-[#F5F9FF] overflow-hidden"
        >
          {/* Right Panel Header with Top-Right Export Button */}
          <div className="h-13 shrink-0 bg-white border-b border-[#D9E6FA] px-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              {activeAsset ? (
                <>
                  <h1
                    data-testid="active-asset-title"
                    className="text-sm font-semibold text-[#0F2140] truncate max-w-[260px]"
                  >
                    {activeAsset.name}
                  </h1>
                  <div className="hidden sm:flex items-center gap-1.5 font-mono text-xs text-[#738EB5] tabular-nums whitespace-nowrap">
                    {activeMetaWidth && activeMetaHeight && (
                      <span>
                        {activeMetaWidth}×{activeMetaHeight}
                      </span>
                    )}
                    {activeAsset.frames.length > 0 ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#2563EB] font-medium">
                          {activeAsset.frames.length} 帧
                        </span>
                      </>
                    ) : activeAsset.source ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatTimecode(activeAsset.source.duration)}</span>
                      </>
                    ) : null}
                  </div>

                  {activeAsset.source && (
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-[#EFF6FF] ml-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          updateAsset(activeAsset.id, (prev) => ({
                            ...prev,
                            stage: 'extract',
                          }))
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          activeAsset.stage === 'extract'
                            ? 'bg-white text-[#1D4ED8] shadow-xs'
                            : 'text-[#4A658C] hover:text-[#0F2140]'
                        }`}
                      >
                        <Scissors className="w-3.5 h-3.5" />
                        帧提取
                      </button>
                      <button
                        type="button"
                        disabled={activeAsset.frames.length === 0}
                        onClick={() =>
                          updateAsset(activeAsset.id, (prev) => ({
                            ...prev,
                            stage: 'organize',
                          }))
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-40 ${
                          activeAsset.stage === 'organize'
                            ? 'bg-white text-[#1D4ED8] shadow-xs'
                            : 'text-[#4A658C] hover:text-[#0F2140]'
                        }`}
                      >
                        <Grid className="w-3.5 h-3.5" />
                        编辑与整理
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <h1 className="text-sm font-semibold text-[#738EB5] whitespace-nowrap">
                  工作区
                </h1>
              )}
            </div>

            {/* Top-Right Actions */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                aria-label="快捷键"
                onClick={() => setShortcutsOpen(true)}
                className="p-1.5 text-[#4A658C] hover:text-[#1D4ED8] bg-white border border-[#D9E6FA] rounded-lg hover:bg-[#EFF6FF] transition-colors"
              >
                <Keyboard className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-testid="open-export-modal-btn"
                disabled={!activeAsset || activeAsset.frames.length === 0}
                onClick={() => setExportModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                导出
              </button>
            </div>
          </div>

          {/* Right Panel Body */}
          {!activeAsset ? (
            <div className="flex-1 min-h-0 overflow-y-auto p-5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingEmpty(true);
                }}
                onDragLeave={() => setIsDraggingEmpty(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingEmpty(false);
                  if (e.dataTransfer.files.length > 0) {
                    void handleImportFiles(e.dataTransfer.files);
                  }
                }}
                className={`h-full min-h-[420px] rounded-2xl border-2 border-dashed flex flex-col items-center justify-center gap-5 p-8 transition-colors ${
                  isDraggingEmpty
                    ? 'border-[#2563EB] bg-[#EFF6FF]'
                    : 'border-[#CBDDF8] bg-white'
                }`}
              >
                <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
                  <Upload className="w-6 h-6" />
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => emptyFileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] transition-colors whitespace-nowrap"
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
            </div>
          ) : activeAsset.stage === 'extract' ? (
            <div className="flex-1 min-h-0 overflow-y-auto p-5">
              <div className="rounded-xl bg-white border border-[#D9E6FA] p-5">
                <StepExtract
                  key={activeAsset.id}
                  source={activeAsset.source}
                  onSourceChange={handleActiveSourceChange}
                  fps={activeAsset.fps}
                  onFpsChange={(nextFps) =>
                    updateAsset(activeAsset.id, (prev) => ({
                      ...prev,
                      fps: nextFps,
                      exportConfig: { ...prev.exportConfig, fps: nextFps },
                    }))
                  }
                  onFramesExtracted={handleActiveFramesExtracted}
                  onRequestConfirm={setConfirmReq}
                  onNotify={notify}
                />
              </div>
            </div>
          ) : (
            /* StepOrganize manages its own scrolling and keeps the preview bar fixed at the bottom */
            <div className="flex-1 min-h-0 p-5">
              <StepOrganize
                key={activeAsset.id}
                frames={activeAsset.frames}
                onFramesChange={(nextFrames) =>
                  updateAsset(activeAsset.id, (prev) => ({
                    ...prev,
                    frames: nextFrames,
                  }))
                }
                fps={activeAsset.fps}
                onFpsChange={(nextFps) =>
                  updateAsset(activeAsset.id, (prev) => ({
                    ...prev,
                    fps: nextFps,
                    exportConfig: { ...prev.exportConfig, fps: nextFps },
                  }))
                }
                globalLayer={activeAsset.globalLayer}
                onGlobalLayerChange={(nextLayer: GlobalLayerConfig) =>
                  updateAsset(activeAsset.id, (prev) => ({
                    ...prev,
                    globalLayer: nextLayer,
                  }))
                }
                onRequestConfirm={setConfirmReq}
                onNotify={notify}
              />
            </div>
          )}
        </main>
      </div>

      {/* Export Dialog triggered by top-right Export button */}
      <ExportModal
        open={exportModalOpen && Boolean(activeAsset && activeAsset.frames.length > 0)}
        assetName={activeAsset?.name ?? ''}
        frames={activeAsset?.frames ?? []}
        config={activeAsset?.exportConfig ?? DEFAULT_EXPORT_CONFIG}
        onConfigChange={(nextConfig: ExportConfig) => {
          if (!activeAsset) return;
          updateAsset(activeAsset.id, (prev) => ({
            ...prev,
            exportConfig: nextConfig,
          }));
        }}
        onClose={() => setExportModalOpen(false)}
        onNotify={notify}
      />

      {/* Shortcuts Modal (PRD S2-19) */}
      {shortcutsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="快捷键"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F2140]/35 backdrop-blur-[2px] p-4"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="w-full max-w-xs rounded-xl bg-white border border-[#BFDBFE] shadow-xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#EDF3FC]">
              <h3 className="text-sm font-semibold text-[#0F2140]">快捷键</h3>
              <button
                type="button"
                aria-label="关闭快捷键"
                onClick={() => setShortcutsOpen(false)}
                className="p-1 text-[#738EB5] hover:text-[#0F2140]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              {[
                ['Space', '播放 / 暂停预览'],
                ['Ctrl / ⌘ + A', '全选 / 取消全选'],
                ['Shift + 点击', '范围选择帧'],
                ['← / →', '灯箱切换帧'],
                ['Esc', '关闭弹窗'],
              ].map(([key, action]) => (
                <div key={key} className="flex items-center justify-between py-1">
                  <span className="text-[#4A658C]">{action}</span>
                  <kbd className="px-2 py-0.5 rounded bg-[#EFF6FF] border border-[#BFDBFE] font-mono text-[11px] text-[#1D4ED8]">
                    {key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification (Strict White & Blue) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="app-toast"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#1E3A8A] text-white text-xs font-medium shadow-lg border border-[#3B82F6]/30"
        >
          <Check className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
          <span>{toast}</span>
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => setToast(null)}
            className="text-[#BFDBFE] hover:text-white ml-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={confirmReq !== null}
        title={confirmReq?.title ?? ''}
        detail={confirmReq?.detail ?? ''}
        confirmLabel={confirmReq?.confirmLabel ?? '确认'}
        onCancel={() => setConfirmReq(null)}
        onConfirm={() => {
          const fn = confirmReq?.onConfirm;
          setConfirmReq(null);
          fn?.();
        }}
      />
    </div>
  );
}
