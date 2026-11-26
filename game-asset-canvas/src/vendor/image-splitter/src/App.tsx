import { useCallback, useRef, useState } from 'react';
import { useEditorController } from './files/useEditorController';
import { usePanelLayout } from './files/usePanelLayout';
import { useEditorKeyboard } from './files/useEditorKeyboard';
import { useSliceThumbnails } from './slices/useThumbnails';
import { computeOverlapInfo } from './slices/grouping';
import { mergeAllGroups, mergeSlicesById } from './slices/sliceOps';
import { TopBar } from './components/TopBar';
import { TabBar } from './components/TabBar';
import { CanvasStage } from './components/CanvasStage';
import { RightPanel } from './components/RightPanel';
import { StatusBar } from './components/StatusBar';
import { ExportModal } from './components/ExportModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import type { Slice } from './types/editor';

const EMPTY_SLICES: Slice[] = [];

export default function App() {
  const ctrl = useEditorController();
  const layout = usePanelLayout();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [draggingFiles, setDraggingFiles] = useState(false);

  const { activeTab, activeImg, state, dispatch } = ctrl;
  const thumbnails = useSliceThumbnails(
    activeImg,
    activeTab?.imageId,
    activeTab?.slices ?? EMPTY_SLICES
  );
  const openFilePicker = useCallback(() => fileInputRef.current?.click(), []);

  const deleteSelected = useCallback(() => {
    if (!activeTab || activeTab.selectedIds.length === 0) return;
    const removeSet = new Set(activeTab.selectedIds);
    const remaining = activeTab.slices.filter((s) => !removeSet.has(s.id));
    dispatch({ type: 'COMMIT_SLICES', tabId: activeTab.id, slices: remaining, selectedIds: [] });
    ctrl.setStatusMessage(`已删除 ${removeSet.size} 个切片`);
  }, [activeTab, dispatch, ctrl]);

  const cycleTab = useCallback(() => {
    if (state.tabs.length <= 1 || !state.activeTabId) return;
    const idx = state.tabs.findIndex((t) => t.id === state.activeTabId);
    dispatch({ type: 'SET_ACTIVE_TAB', tabId: state.tabs[(idx + 1) % state.tabs.length].id });
  }, [state.tabs, state.activeTabId, dispatch]);

  const setFps = useCallback(
    (fps: number) => {
      if (!activeTab) return;
      dispatch({
        type: 'PREVIEW_SLICES',
        tabId: activeTab.id,
        slices: activeTab.slices,
        gridParams: { ...activeTab.gridParams, fps },
      });
    },
    [activeTab, dispatch]
  );

  const spacePressed = useEditorKeyboard({
    disabled: ctrl.exportModalOpen || ctrl.pendingCloseTabId !== null,
    onUndo: () => activeTab && dispatch({ type: 'UNDO', tabId: activeTab.id }),
    onRedo: () => activeTab && dispatch({ type: 'REDO', tabId: activeTab.id }),
    onDeleteSelected: deleteSelected,
    onOpenFiles: openFilePicker,
    onExportShortcut: () => activeTab && ctrl.setExportModalOpen(true),
    onAiDetectShortcut: () => void ctrl.triggerAiRecognition(),
    onCycleTab: cycleTab,
    onFitWindow: ctrl.fitWindow,
    onZoomOriginal: ctrl.zoomOriginal,
    onSelectTool: ctrl.selectTool,
    onGroupSelected: ctrl.sliceGroupActions.groupSelected,
    onUngroupSelected: ctrl.sliceGroupActions.ungroupSelected,
  });

  const pendingCloseTab = state.tabs.find((t) => t.id === ctrl.pendingCloseTabId);

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDraggingFiles(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingFiles(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDraggingFiles(false);
        if (e.dataTransfer.files?.length) void ctrl.handleFiles(e.dataTransfer.files);
      }}
      className="relative flex flex-col w-full h-full bg-[var(--background)] text-[var(--foreground)] overflow-hidden"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp,image/bmp,image/gif"
        aria-label="选择图片文件"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void ctrl.handleFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <TopBar
        hasActiveTab={Boolean(activeTab)}
        canUndo={Boolean(activeTab && activeTab.undoStack.length > 0)}
        canRedo={Boolean(activeTab && activeTab.redoStack.length > 0)}
        themeMode={ctrl.themeMode}
        onOpenFiles={openFilePicker}
        onUndo={() => activeTab && dispatch({ type: 'UNDO', tabId: activeTab.id })}
        onRedo={() => activeTab && dispatch({ type: 'REDO', tabId: activeTab.id })}
        onThemeChange={ctrl.setThemeMode}
        onOpenExportModal={() => ctrl.setExportModalOpen(true)}
        onToggleRightDrawer={() => layout.setMobileDrawerOpen((v) => !v)}
      />

      <TabBar
        tabs={state.tabs}
        activeTabId={state.activeTabId}
        onSelectTab={(tabId) => dispatch({ type: 'SET_ACTIVE_TAB', tabId })}
        onRequestCloseTab={ctrl.requestCloseTab}
        onAddFiles={openFilePicker}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <CanvasStage
          tab={activeTab}
          img={activeImg}
          cutout={{
            config: ctrl.cutoutConfig,
            popoverVersion: ctrl.detectPopoverVersion,
            onConfigChange: ctrl.updateCutoutConfig,
            onRunSecondaryCutout: () => void ctrl.runSecondaryCutout(),
          }}
          effectiveTheme={ctrl.effectiveTheme}
          canvasBg={ctrl.canvasBg}
          spacePressed={spacePressed}
          onStageResize={(w, h) => {
            ctrl.stageSizeRef.current = { w, h };
          }}
          onOpenFiles={openFilePicker}
          onLoadDemoFiles={() => void ctrl.loadDemoFiles()}
          onViewportChange={(viewport) =>
            activeTab && dispatch({ type: 'SET_VIEWPORT', tabId: activeTab.id, viewport })
          }
          onCanvasBgChange={ctrl.setCanvasBg}
          onAssetModeChange={(assetMode) =>
            activeTab && dispatch({ type: 'SET_ASSET_MODE', tabId: activeTab.id, assetMode })
          }
          onSelectChange={(selectedIds) =>
            activeTab && dispatch({ type: 'SET_SELECTED', tabId: activeTab.id, selectedIds })
          }
          onHoverChange={(hoveredId) =>
            activeTab && dispatch({ type: 'SET_HOVERED', tabId: activeTab.id, hoveredId })
          }
          onPreviewSlices={(slices, gridParams) =>
            activeTab && dispatch({ type: 'PREVIEW_SLICES', tabId: activeTab.id, slices, gridParams })
          }
          onCommitSlices={(slices, selectedIds, gridParams) => {
            if (!activeTab) return;
            dispatch({ type: 'COMMIT_SLICES', tabId: activeTab.id, slices, selectedIds, gridParams });
            ctrl.setStatusMessage(`当前共 ${slices.length} 个切片`);
          }}
          onCropRectChange={(cropRect) =>
            activeTab && dispatch({ type: 'SET_CROP_RECT', tabId: activeTab.id, cropRect })
          }
          onEyedropperPick={(rgb) => ctrl.updateDetectParams({ referenceColor: rgb })}
          onSelectTool={ctrl.selectTool}
          onDetectParamsChange={ctrl.updateDetectParams}
          onRunAutoDetectNow={() => activeTab && ctrl.runDetectionForTab(activeTab.id)}
          onApplyCrop={() => void ctrl.applyCrop()}
          onCancelCrop={() =>
            activeTab && dispatch({ type: 'SET_TOOL', tabId: activeTab.id, tool: 'select' })
          }
          aiLoading={ctrl.aiLoading}
          onTriggerAi={() => void ctrl.triggerAiRecognition()}
          onCancelAi={ctrl.cancelAiRecognition}
          selectedCount={activeTab?.selectedIds.length ?? 0}
          onMergeSelected={ctrl.sliceGroupActions.mergeSelectedSlices}
        />

        <RightPanel
          tab={activeTab}
          img={activeImg}
          thumbnails={thumbnails}
          collapsed={layout.rightCollapsed}
          width={layout.rightWidth}
          mobileDrawerOpen={layout.mobileDrawerOpen}
          onToggleCollapse={() => layout.setRightCollapsed((v) => !v)}
          onCloseMobileDrawer={() => layout.setMobileDrawerOpen(false)}
          onStartResize={layout.startResizeRight}
          onUpdateSlice={(sliceId, patch, recordHistory) =>
            activeTab &&
            dispatch({ type: 'UPDATE_SLICE_PROP', tabId: activeTab.id, sliceId, patch, recordHistory })
          }
          onBatchIncluded={(ids, included) => {
            if (!activeTab) return;
            const idSet = new Set(ids);
            const updated = activeTab.slices.map((s) => (idSet.has(s.id) ? { ...s, included } : s));
            dispatch({ type: 'COMMIT_SLICES', tabId: activeTab.id, slices: updated, selectedIds: ids });
          }}
          onOpenBatchCutout={ctrl.openBatchCutout}
          onOpenSingleCutout={ctrl.openSingleCutout}
          onDeleteSelected={deleteSelected}
          onDownloadSingle={ctrl.downloadSingleSlice}
          onFpsChange={setFps}
          onFilterChange={(typeFilter, searchQuery) =>
            activeTab && dispatch({ type: 'SET_FILTER', tabId: activeTab.id, typeFilter, searchQuery })
          }
          onSelectSlice={ctrl.selectSlice}
          onFocusSlice={ctrl.focusSlice}
          onHoverSlice={(hoveredId) =>
            activeTab && dispatch({ type: 'SET_HOVERED', tabId: activeTab.id, hoveredId })
          }
          onClearAll={() => {
            if (!activeTab || activeTab.slices.length === 0) return;
            dispatch({ type: 'COMMIT_SLICES', tabId: activeTab.id, slices: [], selectedIds: [] });
            ctrl.setStatusMessage('已清空当前文件的全部切片');
          }}
          onMergeGroup={(ids) => {
            if (!activeTab) return;
            const { next, merged } = mergeSlicesById(activeTab.slices, new Set(ids), activeTab.width, activeTab.height);
            if (!merged) return;
            dispatch({ type: 'COMMIT_SLICES', tabId: activeTab.id, slices: next, selectedIds: [merged.id] });
            ctrl.setStatusMessage(`已合并 ${ids.length} 个重叠切片为 ${merged.name}`);
          }}
          onMergeAll={() => {
            if (!activeTab) return;
            const info = computeOverlapInfo(activeTab.slices);
            if (info.groups.length === 0) return;
            const next = mergeAllGroups(activeTab.slices, info.groups, activeTab.width, activeTab.height);
            dispatch({ type: 'COMMIT_SLICES', tabId: activeTab.id, slices: next, selectedIds: [] });
            ctrl.setStatusMessage(`已合并 ${info.groups.length} 组重叠切片`);
          }}
          sliceGroupActions={ctrl.sliceGroupActions}
          onSelectTool={ctrl.selectTool}
          onGridDimensionsChange={ctrl.updateGridDimensions}
          onGridFpsChange={setFps}
        />
      </div>

      <StatusBar
        tab={activeTab}
        statusMessage={
          ctrl.aiLoading
            ? '识别中'
            : activeTab &&
              !ctrl.statusMessage.includes('切片') &&
              !ctrl.statusMessage.includes('识别')
            ? `${ctrl.statusMessage} · 已加载 ${activeTab.slices.length} 个切片`
            : ctrl.statusMessage
        }
        errorMessage={ctrl.errorMessage}
        aiLoading={ctrl.aiLoading}
        onCancelAi={ctrl.cancelAiRecognition}
        onDismissError={() => ctrl.setErrorMessage(null)}
      />

      <ExportModal
        open={ctrl.exportModalOpen}
        tabs={state.tabs}
        activeTab={activeTab}
        progress={ctrl.exportProgress}
        onClose={() => ctrl.setExportModalOpen(false)}
        onStartExport={(opts) => void ctrl.startBatchExport(opts)}
        onCancelExport={ctrl.cancelBatchExport}
      />

      <ConfirmDialog
        open={Boolean(pendingCloseTab)}
        title="关闭未导出的文件"
        message={`文件 "${pendingCloseTab?.fileName ?? ''}" 含有未导出的切片修改，确认直接关闭吗？`}
        confirmLabel="直接关闭"
        onConfirm={ctrl.confirmCloseDirtyTab}
        onCancel={() => ctrl.setPendingCloseTabId(null)}
      />

      {draggingFiles && (
        <div className="pointer-events-none fixed inset-2 z-50 flex items-center justify-center rounded-lg border-2 border-dashed border-[var(--primary)] bg-[var(--primary)]/10">
          <div className="px-4 py-2 rounded-md bg-[var(--background)] border border-[var(--border)] text-xs font-medium text-[var(--foreground)]">
            释放鼠标以导入图片文件
          </div>
        </div>
      )}
    </div>
  );
}
