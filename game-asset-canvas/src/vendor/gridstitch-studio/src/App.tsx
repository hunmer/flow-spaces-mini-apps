import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { CanvasPreview } from './components/CanvasPreview';
import { CropModal } from './components/CropModal';
import { ExportModal } from './components/ExportModal';
import { LeftSidebar } from './components/LeftSidebar';
import { PresetSaveModal } from './components/PresetSaveModal';
import { RightPanel } from './components/RightPanel';
import { ShortcutsModal } from './components/ShortcutsModal';
import { Toast } from './components/Toast';
import { Toolbar } from './components/Toolbar';
import {
  isImageFile,
  isVideoFile,
  loadImageFiles,
  loadSingleMediaFile,
  loadVideoFiles,
  previewCache,
} from './engine';
import { useAppStore } from './store/useAppStore';
import { useHostBridge } from './services/hostBridge';

const LEFT_DEFAULT = 248;
const LEFT_MIN = 180;
const LEFT_MAX = 400;

const RIGHT_DEFAULT = 280;
const RIGHT_MIN = 230;
const RIGHT_MAX = 420;

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

export const App: React.FC = () => {
  const store = useAppStore();
  const {
    frames,
    selectedIds,
    selectedSlots,
    eyedropperActive,
    croppingFrameId,
    modals,
    nextUploadIndex,
    addFrames,
    replaceFrame,
    toggleExclude,
    clearSelection,
    undo,
    redo,
    setEyedropperActive,
    setCroppingFrameId,
    setVideoPlaying,
    seekAllVideos,
    openExportModal,
    openVideoModal,
    openShortcutsModal,
    openSavePresetModal,
    clearPendingPresetApply,
    pushToast,
  } = store;

  // 宿主嵌入（iframe）时启用 postMessage 桥接；独立打开时自动关闭
  useHostBridge(store);

  const [leftWidth, setLeftWidth] = useState(LEFT_DEFAULT);
  const [rightWidth, setRightWidth] = useState(RIGHT_DEFAULT);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [draggingSide, setDraggingSide] = useState<'left' | 'right' | null>(
    null
  );
  const [globalDropActive, setGlobalDropActive] = useState(false);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  // Keep latest values in refs for event listeners
  const framesCountRef = useRef(frames.length);
  const nextUploadIndexRef = useRef(nextUploadIndex);
  framesCountRef.current = frames.length;
  nextUploadIndexRef.current = nextUploadIndex;

  // Prune preview cache entries for removed frames
  useEffect(() => {
    previewCache.prune(new Set(frames.map((f) => f.id)));
  }, [frames]);

  const handleImportFiles = useCallback(
    async (files: File[], replaceAll = false) => {
      if (!files || files.length === 0) return;

      const imageFiles = files.filter((f) => isImageFile(f));
      const videoFiles = files.filter((f) => !isImageFile(f) && isVideoFile(f));

      if (imageFiles.length === 0 && videoFiles.length === 0) {
        pushToast('不支持的文件格式，请导入图片或视频', 'warn');
        return;
      }

      let curCount = replaceAll ? 0 : framesCountRef.current;
      let nextIdx = replaceAll ? 0 : nextUploadIndexRef.current;

      const combined: typeof frames = [];
      let addedVideos = 0;

      if (imageFiles.length > 0) {
        const res = await loadImageFiles(imageFiles, curCount, nextIdx);
        res.warnings.forEach((w) => pushToast(w, 'warn'));
        res.errors.forEach((e) => pushToast(e, 'error'));
        if (res.frames.length > 0) {
          combined.push(...res.frames);
          curCount += res.frames.length;
          nextIdx += res.frames.length;
        }
      }

      if (videoFiles.length > 0) {
        const res = await loadVideoFiles(videoFiles, curCount, nextIdx);
        res.warnings.forEach((w) => pushToast(w, 'warn'));
        res.errors.forEach((e) => pushToast(e, 'error'));
        if (res.frames.length > 0) {
          combined.push(...res.frames);
          addedVideos += res.frames.length;
        }
      }

      if (combined.length > 0) {
        addFrames(combined, replaceAll);
        if (replaceAll) {
          pushToast(`已替换为 ${combined.length} 格素材`, 'info');
        }
        if (addedVideos > 0) {
          seekAllVideos(0);
          setVideoPlaying(true);
        }
      }
    },
    [addFrames, pushToast, seekAllVideos, setVideoPlaying]
  );

  const handleReplaceFrameFile = useCallback(
    async (frameId: string, file: File) => {
      const res = await loadSingleMediaFile(file, nextUploadIndexRef.current);
      if (res.error) {
        pushToast(res.error, 'error');
        return;
      }
      if (res.warning) {
        pushToast(res.warning, 'warn');
      }
      if (res.frame) {
        replaceFrame(frameId, res.frame, true);
        if (res.frame.source.type === 'video') {
          seekAllVideos(0);
          setVideoPlaying(true);
        }
      }
    },
    [pushToast, replaceFrame, seekAllVideos, setVideoPlaying]
  );

  // Resizable splitter drag logic
  const startSplitterDrag = (
    side: 'left' | 'right',
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.preventDefault();
    setDraggingSide(side);
    const startX = e.clientX;
    const startW = side === 'left' ? leftWidth : rightWidth;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (side === 'left') {
        const next = Math.max(LEFT_MIN, Math.min(LEFT_MAX, startW + dx));
        setLeftWidth(next);
      } else {
        const next = Math.max(RIGHT_MIN, Math.min(RIGHT_MAX, startW - dx));
        setRightWidth(next);
      }
    };

    const onUp = () => {
      setDraggingSide(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Global file drag-and-drop overlay
  useEffect(() => {
    const hasExternalFiles = (e: DragEvent): boolean => {
      const types = e.dataTransfer?.types;
      if (!types) return false;
      const list = Array.from(types);
      if (list.includes('application/x-gridstitch-frame')) return false;
      return list.includes('Files');
    };

    const onDragEnter = (e: DragEvent) => {
      if (!hasExternalFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setGlobalDropActive(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!hasExternalFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };

    const onDragLeave = (e: DragEvent) => {
      if (!hasExternalFiles(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setGlobalDropActive(false);
      }
    };

    const onDrop = (e: DragEvent) => {
      if (!hasExternalFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setGlobalDropActive(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) {
        void handleImportFiles(files, false);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleImportFiles]);

  // Global Ctrl+V clipboard paste listener
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      const files: File[] = [];
      if (items) {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f && isImageFile(f)) {
              files.push(f);
            }
          }
        }
      }
      if (files.length === 0 && e.clipboardData?.files?.length) {
        for (const f of Array.from(e.clipboardData.files)) {
          if (isImageFile(f)) files.push(f);
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void handleImportFiles(files, false);
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleImportFiles]);

  // Global keyboard shortcuts
  useEffect(() => {
    const anyModalOpen =
      modals.export ||
      Boolean(modals.videoFile) ||
      modals.shortcuts ||
      modals.savePreset ||
      Boolean(modals.pendingPresetApply) ||
      Boolean(croppingFrameId);

    const activeFrameCount = frames.reduce(
      (acc, f) => acc + (f.excluded ? 0 : 1),
      0
    );

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      if (e.key === 'Escape') {
        if (eyedropperActive) {
          e.preventDefault();
          setEyedropperActive(false);
          return;
        }
        if (modals.shortcuts) {
          e.preventDefault();
          openShortcutsModal(false);
          return;
        }
        if (modals.savePreset) {
          e.preventDefault();
          openSavePresetModal(false);
          return;
        }
        if (modals.pendingPresetApply) {
          e.preventDefault();
          clearPendingPresetApply();
          return;
        }
        if (modals.export) {
          e.preventDefault();
          openExportModal(false);
          return;
        }
        if (modals.videoFile) {
          e.preventDefault();
          openVideoModal(null);
          return;
        }
        if (croppingFrameId) {
          e.preventDefault();
          setCroppingFrameId(null);
          return;
        }
        if (selectedIds.length > 0 || selectedSlots.length > 0) {
          e.preventDefault();
          clearSelection();
          return;
        }
        return;
      }

      if (isEditableTarget(e.target)) return;

      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }

      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }

      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        if (!anyModalOpen || modals.shortcuts) {
          e.preventDefault();
          openShortcutsModal(!modals.shortcuts);
        }
        return;
      }

      if (anyModalOpen) return;

      if (e.key === 'Enter' && activeFrameCount > 0) {
        e.preventDefault();
        openExportModal(true);
        return;
      }

      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedIds.length > 0
      ) {
        e.preventDefault();
        toggleExclude(selectedIds);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    modals,
    croppingFrameId,
    eyedropperActive,
    frames,
    selectedIds,
    selectedSlots,
    undo,
    redo,
    toggleExclude,
    clearSelection,
    setEyedropperActive,
    setCroppingFrameId,
    openExportModal,
    openVideoModal,
    openShortcutsModal,
    openSavePresetModal,
    clearPendingPresetApply,
  ]);

  const openImagePicker = () => {
    if (imageInputRef.current) {
      imageInputRef.current.value = '';
      imageInputRef.current.click();
    }
  };

  const openVideoPicker = () => {
    if (videoInputRef.current) {
      videoInputRef.current.value = '';
      videoInputRef.current.click();
    }
  };

  return (
    <div className="studio-shell">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length > 0) void handleImportFiles(files, false);
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*,.mp4,.webm,.mov"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length > 0) void handleImportFiles(files, false);
          e.target.value = '';
        }}
      />

      <Toolbar
        onOpenImagePicker={openImagePicker}
        onOpenVideoPicker={openVideoPicker}
        leftCollapsed={leftCollapsed}
        rightCollapsed={rightCollapsed}
        onToggleLeft={() => setLeftCollapsed((v) => !v)}
        onToggleRight={() => setRightCollapsed((v) => !v)}
      />

      <main className="studio-workspace">
        <aside
          className={`studio-sidebar studio-sidebar--left ${
            leftCollapsed ? 'studio-sidebar--collapsed' : ''
          }`}
          style={{ width: leftCollapsed ? 0 : leftWidth }}
        >
          {!leftCollapsed && (
            <LeftSidebar onReplaceFrameFile={handleReplaceFrameFile} />
          )}
        </aside>

        {!leftCollapsed && (
          <div
            className={`studio-splitter ${
              draggingSide === 'left' ? 'studio-splitter--dragging' : ''
            }`}
            onPointerDown={(e) => startSplitterDrag('left', e)}
          />
        )}

        <section className="studio-canvas-area">
          <CanvasPreview
            onImportFiles={(files) => void handleImportFiles(files, false)}
            onReplaceFrameFile={(id, file) => void handleReplaceFrameFile(id, file)}
            onOpenFilePicker={openImagePicker}
            onOpenVideoPicker={openVideoPicker}
          />
        </section>

        {!rightCollapsed && (
          <div
            className={`studio-splitter ${
              draggingSide === 'right' ? 'studio-splitter--dragging' : ''
            }`}
            onPointerDown={(e) => startSplitterDrag('right', e)}
          />
        )}

        <aside
          className={`studio-sidebar studio-sidebar--right ${
            rightCollapsed ? 'studio-sidebar--collapsed' : ''
          }`}
          style={{ width: rightCollapsed ? 0 : rightWidth }}
        >
          {!rightCollapsed && <RightPanel />}
        </aside>
      </main>

      {/* Modals & Toasts */}
      <CropModal />
      <ExportModal />
      <ShortcutsModal />
      <PresetSaveModal />
      <Toast />

      {/* Global File Drop Overlay */}
      {globalDropActive && (
        <div className="global-drop-overlay">
          <div className="global-drop-card">
            <Upload size={22} />
            <span>松开导入图片或视频</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
