import { useCallback, useRef, useState } from 'react';
import type React from 'react';
import type {
  BatchCutoutTarget,
  CutoutConfig,
  FileTab,
  Slice,
} from '../types/editor';
import type { EditorAction } from './fileModel';
import { putImageBlob } from './storage';
import { encodeRgbaToImageRecord, extractFullImageRgba } from './imageLoader';
import { applySecondaryCutoutToBuffer, hasOpaqueSliceBorder } from '../detect/secondaryCutout';
import { applyWorkflowCutoutToBuffer } from '../detect/workflowCutout';

interface UseCutoutActionsParams {
  activeTab: FileTab | undefined;
  activeImg: HTMLImageElement | undefined;
  imageMapRef: React.MutableRefObject<Map<string, HTMLImageElement>>;
  dispatch: React.Dispatch<EditorAction>;
  notifyImageAdded: () => void;
  setStatusMessage: (msg: string) => void;
  setErrorMessage: (msg: string | null) => void;
}

export function useCutoutActions({
  activeTab,
  activeImg,
  imageMapRef,
  dispatch,
  notifyImageAdded,
  setStatusMessage,
  setErrorMessage,
}: UseCutoutActionsParams) {
  const [cutoutConfig, setCutoutConfig] = useState<CutoutConfig>({
    scopeMode: 'whole',
    batchTarget: 'all',
    targetSliceId: null,
    removeBg: true,
    tightenBounds: true,
    splitSubSlices: false,
  });
  const [detectPopoverVersion, setDetectPopoverVersion] = useState(0);
  const cutoutConfigRef = useRef(cutoutConfig);
  cutoutConfigRef.current = cutoutConfig;

  const updateCutoutConfig = useCallback((patch: Partial<CutoutConfig>) => {
    setCutoutConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const autoSwitchColorIfOpaque = useCallback(
    (sampleSlice: Slice | undefined) => {
      if (!activeTab || !activeImg || !sampleSlice) return;
      if (activeTab.detectParams.method !== 'alpha') return;
      const { data, width, height } = extractFullImageRgba(activeImg);
      if (hasOpaqueSliceBorder(data, width, height, sampleSlice)) {
        dispatch({
          type: 'SET_DETECT_PARAMS',
          tabId: activeTab.id,
          params: { method: 'color' },
        });
      }
    },
    [activeTab, activeImg, dispatch]
  );

  const openSingleCutout = useCallback(
    (slice: Slice) => {
      if (!activeTab) return;
      autoSwitchColorIfOpaque(slice);
      dispatch({ type: 'SET_SELECTED', tabId: activeTab.id, selectedIds: [slice.id] });
      dispatch({ type: 'SET_TOOL', tabId: activeTab.id, tool: 'detect' });
      setCutoutConfig((prev) => ({
        ...prev,
        scopeMode: 'single',
        targetSliceId: slice.id,
      }));
      setDetectPopoverVersion((v) => v + 1);
      setStatusMessage(`已打开自动检测参数（单个切片扣图：${slice.name}）`);
    },
    [activeTab, autoSwitchColorIfOpaque, dispatch, setStatusMessage]
  );

  const openBatchCutout = useCallback(
    (preferredTarget?: BatchCutoutTarget) => {
      if (!activeTab || activeTab.slices.length === 0) return;
      const batchTarget: BatchCutoutTarget =
        preferredTarget ?? (activeTab.selectedIds.length > 1 ? 'selected' : 'all');
      const targetList =
        batchTarget === 'selected' && activeTab.selectedIds.length > 0
          ? activeTab.slices.filter((s) => activeTab.selectedIds.includes(s.id))
          : activeTab.slices;
      autoSwitchColorIfOpaque(targetList[0]);
      dispatch({ type: 'SET_TOOL', tabId: activeTab.id, tool: 'detect' });
      setCutoutConfig((prev) => ({
        ...prev,
        scopeMode: 'batch',
        batchTarget,
      }));
      setDetectPopoverVersion((v) => v + 1);
      setStatusMessage(`已打开自动检测参数（批量二次扣图：${targetList.length} 个切片）`);
    },
    [activeTab, autoSwitchColorIfOpaque, dispatch, setStatusMessage]
  );

  const runSecondaryCutout = useCallback(async () => {
    if (!activeTab || !activeImg || activeTab.slices.length === 0) return;
    const cfg = cutoutConfigRef.current;
    let targetIds: Set<string>;
    if (cfg.scopeMode === 'single') {
      const id =
        cfg.targetSliceId && activeTab.slices.some((s) => s.id === cfg.targetSliceId)
          ? cfg.targetSliceId
          : activeTab.selectedIds[0];
      if (!id) return;
      targetIds = new Set([id]);
    } else {
      const useSelected = cfg.batchTarget === 'selected' && activeTab.selectedIds.length > 0;
      targetIds = new Set(
        useSelected ? activeTab.selectedIds : activeTab.slices.map((s) => s.id)
      );
    }

    try {
      if (activeTab.detectParams.method === 'workflow') {
        const targets = activeTab.slices.filter((s) => targetIds.has(s.id));
        const result = await applyWorkflowCutoutToBuffer({
          img: activeImg,
          rects: targets,
          onProgress: (done, total) => setStatusMessage(`工作流抠图中 ${done}/${total}…`),
        });
        if (result.processedCount === 0) {
          setErrorMessage(result.lastError ?? '工作流抠图未返回结果');
          return;
        }
        const record = await encodeRgbaToImageRecord(result.data, result.width, result.height);
        imageMapRef.current.set(record.imageId, record.element);
        await putImageBlob(record.imageId, record.blob);
        notifyImageAdded();
        dispatch({
          type: 'COMMIT_SLICES',
          tabId: activeTab.id,
          slices: activeTab.slices,
          selectedIds: activeTab.selectedIds,
          newImageId: record.imageId,
          thumbnailUrl: record.thumbnailUrl,
        });
        setStatusMessage(
          result.failedCount > 0
            ? `工作流抠图完成：${result.processedCount} 成功 / ${result.failedCount} 失败`
            : `工作流抠图完成，共处理 ${result.processedCount} 个切片`
        );
        return;
      }

      const { data, width, height } = extractFullImageRgba(activeImg);
      const { nextSlices, pixelMutated, processedCount } = applySecondaryCutoutToBuffer({
        data,
        width,
        height,
        slices: activeTab.slices,
        targetIds,
        detectParams: activeTab.detectParams,
        options: {
          removeBg: cfg.removeBg,
          tightenBounds: cfg.tightenBounds,
          splitSubSlices: cfg.splitSubSlices,
        },
      });

      if (processedCount === 0) {
        setStatusMessage('未检测到可扣取的前景区域，请调整检测方式或容差后重试');
        return;
      }

      const nextSelected =
        cfg.scopeMode === 'single'
          ? nextSlices.filter((s) => targetIds.has(s.id)).map((s) => s.id)
          : activeTab.selectedIds.filter((id) => nextSlices.some((s) => s.id === id));

      if (pixelMutated) {
        const record = await encodeRgbaToImageRecord(data, width, height);
        imageMapRef.current.set(record.imageId, record.element);
        await putImageBlob(record.imageId, record.blob);
        notifyImageAdded();
        dispatch({
          type: 'COMMIT_SLICES',
          tabId: activeTab.id,
          slices: nextSlices,
          selectedIds: nextSelected,
          newImageId: record.imageId,
          thumbnailUrl: record.thumbnailUrl,
        });
      } else {
        dispatch({
          type: 'COMMIT_SLICES',
          tabId: activeTab.id,
          slices: nextSlices,
          selectedIds: nextSelected,
        });
      }

      setStatusMessage(
        cfg.scopeMode === 'single'
          ? '已完成单个切片二次扣图'
          : `已完成批量二次扣图，处理 ${processedCount} 个切片`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '二次扣图执行失败');
    }
  }, [activeTab, activeImg, imageMapRef, notifyImageAdded, dispatch, setStatusMessage, setErrorMessage]);

  return {
    cutoutConfig,
    cutoutConfigRef,
    detectPopoverVersion,
    updateCutoutConfig,
    openSingleCutout,
    openBatchCutout,
    runSecondaryCutout,
  };
}
