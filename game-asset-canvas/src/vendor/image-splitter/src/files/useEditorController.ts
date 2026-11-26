import { useCallback, useReducer, useRef, useState } from 'react';
import type { ExportOptions, ExportProgress, FileTab, Slice } from '../types/editor';
import { createFileTab, editorReducer, initialEditorState } from './fileModel';
import { pruneImageBlobs, putImageBlob } from './storage';
import { createDemoFiles, readImageFile } from './imageLoader';
import { fitImageToStage, focusRectInStage, zoomOriginalCenter } from '../canvas/coordUtils';
import { downloadSingleSlicePng, runBatchExport } from '../export/exporter';
import { useSessionPersistence } from './useSessionPersistence';
import { useToolActions } from './useToolActions';
import { useAiRecognition } from '../ai/useAiRecognition';
import { useSliceGroupActions } from './useSliceGroupActions';
import { isEmbeddedInHost, useHostBridge } from '../host/hostBridge';

export function useEditorController() {
  const [state, dispatch] = useReducer(editorReducer, initialEditorState);
  const [statusMessage, setStatusMessage] = useState('就绪，请打开或拖入图片');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingCloseTabId, setPendingCloseTabId] = useState<string | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress>({
    completed: 0,
    total: 0,
    running: false,
  });

  const stageSizeRef = useRef<{ w: number; h: number }>({ w: 920, h: 680 });
  const imageMapRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const exportAbortRef = useRef<AbortController | null>(null);
  const latestTabsRef = useRef<FileTab[]>(state.tabs);
  latestTabsRef.current = state.tabs;

  const {
    themeMode,
    setThemeMode,
    effectiveTheme,
    canvasBg,
    setCanvasBg,
    notifyImageAdded,
  } = useSessionPersistence(
    state,
    dispatch,
    imageMapRef,
    setStatusMessage
  );

  const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
  const activeImg = activeTab ? imageMapRef.current.get(activeTab.imageId) : undefined;

  const tools = useToolActions({
    activeTab,
    activeImg,
    latestTabsRef,
    imageMapRef,
    stageSizeRef,
    dispatch,
    notifyImageAdded,
    setStatusMessage,
    setErrorMessage,
  });

  const ai = useAiRecognition({
    activeTab,
    activeImg,
    dispatch,
    setStatusMessage,
    setErrorMessage,
  });

  const sliceGroupActions = useSliceGroupActions({ activeTab, dispatch, setStatusMessage });

  const handleFiles = useCallback(
    async (fileList: File[] | FileList) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;
      setErrorMessage(null);

      const newTabs: FileTab[] = [];
      const errors: string[] = [];

      for (const file of files) {
        const res = await readImageFile(file);
        if (!res.ok) {
          errors.push(res.reason);
          continue;
        }
        const { record } = res;
        imageMapRef.current.set(record.imageId, record.element);
        await putImageBlob(record.imageId, record.blob);
        newTabs.push(
          createFileTab({
            id: `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
            fileName: file.name,
            mimeType: file.type || 'image/png',
            imageId: record.imageId,
            width: record.width,
            height: record.height,
            thumbnailUrl: record.thumbnailUrl,
            viewport: fitImageToStage(
              record.width,
              record.height,
              stageSizeRef.current.w,
              stageSizeRef.current.h
            ),
          })
        );
      }

      if (errors.length > 0) setErrorMessage(errors.join('；'));
      if (newTabs.length > 0) {
        notifyImageAdded();
        dispatch({ type: 'ADD_TABS', tabs: newTabs });
        setStatusMessage(`已打开 ${newTabs.length} 个图片文件`);
      }
      return newTabs;
    },
    [notifyImageAdded]
  );

  const loadDemoFiles = useCallback(async () => {
    const demos = await createDemoFiles();
    await handleFiles(demos);
  }, [handleFiles]);

  const embedded = isEmbeddedInHost();
  useHostBridge({
    embedded,
    stateTabs: state.tabs,
    imageMapRef,
    handleFiles,
    dispatch,
    setStatusMessage,
    setErrorMessage,
  });

  const requestCloseTab = useCallback(
    (tabId: string) => {
      const target = state.tabs.find((t) => t.id === tabId);
      if (!target) return;
      if (target.dirty) {
        setPendingCloseTabId(tabId);
        return;
      }
      dispatch({ type: 'CLOSE_TAB', tabId });
      const keepIds = new Set<string>();
      for (const t of state.tabs.filter((x) => x.id !== tabId)) {
        keepIds.add(t.imageId);
        for (const h of t.undoStack) keepIds.add(h.imageId);
        for (const h of t.redoStack) keepIds.add(h.imageId);
      }
      void pruneImageBlobs(keepIds);
    },
    [state.tabs]
  );

  const startBatchExport = useCallback(
    async (options: ExportOptions) => {
      if (!activeTab) return;
      const targetTabs = options.target === 'all_tabs' ? state.tabs : [activeTab];
      const abort = new AbortController();
      exportAbortRef.current = abort;
      try {
        const res = await runBatchExport({
          tabs: targetTabs,
          imageMap: imageMapRef.current,
          options,
          signal: abort.signal,
          onProgress: setExportProgress,
        });
        if (res.cancelled) {
          setStatusMessage(`已取消导出（已完成 ${res.exportedCount} 张）`);
        } else {
          for (const t of targetTabs) dispatch({ type: 'MARK_SAVED', tabId: t.id });
          setStatusMessage(`成功导出 ${res.exportedCount} 个切片`);
          setExportModalOpen(false);
        }
      } catch (err) {
        setExportProgress({ completed: 0, total: 0, running: false });
        setErrorMessage(err instanceof Error ? err.message : '导出失败');
      }
    },
    [activeTab, state.tabs]
  );

  // 点击列表行：只改变选中，不移动视口
  const selectSlice = useCallback(
    (slice: Slice, additive: boolean) => {
      if (!activeTab) return;
      const next = additive
        ? activeTab.selectedIds.includes(slice.id)
          ? activeTab.selectedIds.filter((id) => id !== slice.id)
          : [...activeTab.selectedIds, slice.id]
        : [slice.id];
      dispatch({ type: 'SET_SELECTED', tabId: activeTab.id, selectedIds: next });
    },
    [activeTab]
  );

  // 定位：只选中该切片，并把视口移到它
  const focusSlice = useCallback(
    (slice: Slice) => {
      if (!activeTab) return;
      dispatch({ type: 'SET_SELECTED', tabId: activeTab.id, selectedIds: [slice.id] });
      dispatch({
        type: 'SET_VIEWPORT',
        tabId: activeTab.id,
        viewport: focusRectInStage(slice, stageSizeRef.current.w, stageSizeRef.current.h),
      });
    },
    [activeTab]
  );

  return {
    state,
    dispatch,
    activeTab,
    activeImg,
    stageSizeRef,
    themeMode,
    setThemeMode,
    effectiveTheme,
    canvasBg,
    setCanvasBg,
    statusMessage,
    setStatusMessage,
    errorMessage,
    setErrorMessage,
    pendingCloseTabId,
    setPendingCloseTabId,
    exportModalOpen,
    setExportModalOpen,
    exportProgress,
    handleFiles,
    loadDemoFiles,
    ...tools,
    ...ai,
    sliceGroupActions,
    requestCloseTab,
    confirmCloseDirtyTab: () => {
      if (pendingCloseTabId) {
        dispatch({ type: 'CLOSE_TAB', tabId: pendingCloseTabId });
        setPendingCloseTabId(null);
      }
    },
    startBatchExport,
    cancelBatchExport: () => exportAbortRef.current?.abort(),
    downloadSingleSlice: (slice: Slice) => activeImg && void downloadSingleSlicePng(activeImg, slice),
    selectSlice,
    focusSlice,
    fitWindow: () =>
      activeTab &&
      dispatch({
        type: 'SET_VIEWPORT',
        tabId: activeTab.id,
        viewport: fitImageToStage(activeTab.width, activeTab.height, stageSizeRef.current.w, stageSizeRef.current.h),
      }),
    zoomOriginal: () =>
      activeTab &&
      dispatch({
        type: 'SET_VIEWPORT',
        tabId: activeTab.id,
        viewport: zoomOriginalCenter(activeTab.width, activeTab.height, stageSizeRef.current.w, stageSizeRef.current.h),
      }),
  };
}
