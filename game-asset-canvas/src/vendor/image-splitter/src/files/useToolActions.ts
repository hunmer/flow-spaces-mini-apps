import { useCallback, useRef } from 'react';
import type React from 'react';
import type { AutoDetectParams, FileTab, ToolMode } from '../types/editor';
import type { EditorAction } from './fileModel';
import { putImageBlob } from './storage';
import { cropHtmlImage, encodeRgbaToImageRecord, extractImagePixels } from './imageLoader';
import { fitImageToStage } from '../canvas/coordUtils';
import { detectRegions } from '../detect/autoDetect';
import { createSlice, withPolygonPoints } from '../slices/sliceOps';
import { clampPolyPoint } from '../canvas/polyGeometry';
import { carryOverSliceGroups } from '../slices/sliceGroups';
import { createGridParams, generateGridSlices } from '../detect/gridSplit';
import { translateGridAfterCrop, translateSlicesAfterCrop } from '../detect/cropImage';
import { useCutoutActions } from './useCutoutActions';
import { applyWorkflowCutoutToBuffer } from '../detect/workflowCutout';

interface UseToolActionsParams {
  activeTab: FileTab | undefined;
  activeImg: HTMLImageElement | undefined;
  latestTabsRef: React.MutableRefObject<FileTab[]>;
  imageMapRef: React.MutableRefObject<Map<string, HTMLImageElement>>;
  stageSizeRef: React.MutableRefObject<{ w: number; h: number }>;
  dispatch: React.Dispatch<EditorAction>;
  notifyImageAdded: () => void;
  setStatusMessage: (msg: string) => void;
  setErrorMessage: (msg: string | null) => void;
}

export function useToolActions({
  activeTab,
  activeImg,
  latestTabsRef,
  imageMapRef,
  stageSizeRef,
  dispatch,
  notifyImageAdded,
  setStatusMessage,
  setErrorMessage,
}: UseToolActionsParams) {
  const detectTimerRef = useRef<number | null>(null);
  const cutout = useCutoutActions({
    activeTab,
    activeImg,
    imageMapRef,
    dispatch,
    notifyImageAdded,
    setStatusMessage,
    setErrorMessage,
  });
  const { cutoutConfigRef, updateCutoutConfig } = cutout;

  const detectAndCommit = useCallback(
    (tab: FileTab, img: HTMLImageElement, params: AutoDetectParams) => {
      const { data, width, height, ratioX, ratioY } = extractImagePixels(img);
      const regions = detectRegions(data, width, height, {
        ...params,
        minArea: Math.max(1, Math.round(params.minArea / (ratioX * ratioY))),
        padding: Math.max(0, Math.round(params.padding / Math.max(ratioX, ratioY))),
      });
      const detectedSlices = regions.map((region, idx) => {
        const rect = {
          x: Math.round(region.rect.x * ratioX),
          y: Math.round(region.rect.y * ratioY),
          w: Math.round(region.rect.w * ratioX),
          h: Math.round(region.rect.h * ratioY),
        };
        const base = createSlice(rect, idx + 1, tab.width, tab.height, 'detected');
        if (params.outline && region.outline && region.outline.length >= 3) {
          const points = region.outline.map((p) =>
            clampPolyPoint(p.x * ratioX, p.y * ratioY, tab.width, tab.height)
          );
          return withPolygonPoints(base, points);
        }
        return base;
      });
      // 重新检测会生成全新切片：按位置把旧切片的分组带到新切片上
      const nextSlices = carryOverSliceGroups(tab.slices, detectedSlices);
      const groupedCount = nextSlices.filter((s) => s.groupId).length;
      dispatch({ type: 'COMMIT_SLICES', tabId: tab.id, slices: nextSlices, selectedIds: [] });
      setStatusMessage(
        `自动检测完成，共识别 ${detectedSlices.length} 个切片${groupedCount ? `，其中 ${groupedCount} 个保留在原分组` : ''}`
      );
    },
    [dispatch, setStatusMessage]
  );

  const runWholeWorkflowCutout = useCallback(
    async (tab: FileTab, img: HTMLImageElement, params: AutoDetectParams) => {
      try {
        setStatusMessage('整图工作流抠图中…');
        const result = await applyWorkflowCutoutToBuffer({
          img,
          rects: [{ x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }],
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
          tabId: tab.id,
          slices: tab.slices,
          selectedIds: tab.selectedIds,
          newImageId: record.imageId,
          thumbnailUrl: record.thumbnailUrl,
        });
        setStatusMessage('整图抠图完成，正在按透明通道检测切片…');
        detectAndCommit(tab, record.element, { ...params, method: 'alpha' });
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : '整图工作流抠图失败');
      }
    },
    [detectAndCommit, dispatch, imageMapRef, notifyImageAdded, setStatusMessage, setErrorMessage]
  );

  const runDetectionForTab = useCallback(
    (tabId: string, overrideParams?: AutoDetectParams, imageOverride?: HTMLImageElement) => {
      const tab = latestTabsRef.current.find((t) => t.id === tabId);
      if (!tab) return;
      const img = imageOverride ?? imageMapRef.current.get(tab.imageId);
      if (!img) return;
      const params = overrideParams ?? tab.detectParams;
      if (params.method === 'workflow') {
        void runWholeWorkflowCutout(tab, img, params);
        return;
      }
      detectAndCommit(tab, img, params);
    },
    [latestTabsRef, imageMapRef, detectAndCommit, runWholeWorkflowCutout]
  );

  const selectTool = useCallback(
    (tool: ToolMode) => {
      if (!activeTab) return;
      if (tool === 'grid' && activeTab.assetMode === 'ui') return;
      if (tool === 'detect') {
        updateCutoutConfig({ scopeMode: 'whole' });
      }
      dispatch({ type: 'SET_TOOL', tabId: activeTab.id, tool });
      if (tool === 'detect' && activeTab.slices.length === 0 && activeTab.detectParams.method !== 'workflow') {
        window.setTimeout(() => runDetectionForTab(activeTab.id), 20);
      } else if (tool === 'grid' && activeTab.slices.length === 0) {
        const gridSlices = generateGridSlices(activeTab.width, activeTab.height, activeTab.gridParams);
        dispatch({
          type: 'COMMIT_SLICES',
          tabId: activeTab.id,
          slices: gridSlices,
          selectedIds: [],
          gridParams: activeTab.gridParams,
        });
        setStatusMessage(
          `已按 ${activeTab.gridParams.rows} × ${activeTab.gridParams.cols} 网格生成 ${gridSlices.length} 个切片`
        );
      }
    },
    [activeTab, dispatch, runDetectionForTab, setStatusMessage, updateCutoutConfig]
  );

  const updateDetectParams = useCallback(
    (patch: Partial<AutoDetectParams>) => {
      if (!activeTab) return;
      const merged = { ...activeTab.detectParams, ...patch };
      dispatch({ type: 'SET_DETECT_PARAMS', tabId: activeTab.id, params: patch });
      if (cutoutConfigRef.current.scopeMode !== 'whole') return;
      if (merged.method === 'workflow') return;
      if (detectTimerRef.current !== null) window.clearTimeout(detectTimerRef.current);
      detectTimerRef.current = window.setTimeout(() => {
        runDetectionForTab(activeTab.id, merged);
      }, 300);
    },
    [activeTab, cutoutConfigRef, dispatch, runDetectionForTab]
  );

  const updateGridDimensions = useCallback(
    (rows: number, cols: number) => {
      if (!activeTab) return;
      const nextGrid = createGridParams(activeTab.width, activeTab.height, rows, cols, activeTab.gridParams.fps);
      const nextSlices = generateGridSlices(activeTab.width, activeTab.height, nextGrid);
      dispatch({
        type: 'COMMIT_SLICES',
        tabId: activeTab.id,
        slices: nextSlices,
        selectedIds: [],
        gridParams: nextGrid,
      });
      setStatusMessage(`已重切 ${nextGrid.rows} × ${nextGrid.cols} 网格，共 ${nextSlices.length} 个切片`);
    },
    [activeTab, dispatch, setStatusMessage]
  );

  const applyCrop = useCallback(async () => {
    if (!activeTab || !activeTab.cropRect || !activeImg) return;
    try {
      const rect = activeTab.cropRect;
      const cropped = await cropHtmlImage(activeImg, rect);
      imageMapRef.current.set(cropped.imageId, cropped.element);
      await putImageBlob(cropped.imageId, cropped.blob);
      notifyImageAdded();
      const nextSlices = translateSlicesAfterCrop(activeTab.slices, rect);
      dispatch({
        type: 'COMMIT_CROP',
        tabId: activeTab.id,
        newImageId: cropped.imageId,
        width: cropped.width,
        height: cropped.height,
        thumbnailUrl: cropped.thumbnailUrl,
        slices: nextSlices,
        gridParams: translateGridAfterCrop(activeTab.gridParams, rect),
        viewport: fitImageToStage(cropped.width, cropped.height, stageSizeRef.current.w, stageSizeRef.current.h),
      });
      setStatusMessage(`已裁切为 ${cropped.width} × ${cropped.height} px，保留 ${nextSlices.length} 个切片`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '裁切失败');
    }
  }, [activeTab, activeImg, imageMapRef, notifyImageAdded, dispatch, stageSizeRef, setStatusMessage, setErrorMessage]);

  return {
    cutoutConfig: cutout.cutoutConfig,
    detectPopoverVersion: cutout.detectPopoverVersion,
    updateCutoutConfig: cutout.updateCutoutConfig,
    openSingleCutout: cutout.openSingleCutout,
    openBatchCutout: cutout.openBatchCutout,
    runSecondaryCutout: cutout.runSecondaryCutout,
    runDetectionForTab,
    selectTool,
    updateDetectParams,
    updateGridDimensions,
    applyCrop,
  };
}
