import { useCallback, useRef, useState } from 'react';
import type React from 'react';
import type { FileTab } from '../types/editor';
import type { EditorAction } from '../files/fileModel';
import { fetchHostAiStatus, loadSavedAiPrompt, requestAiUiDetection } from './aiClient';
import { parseAiWidgetsResponse } from './parseAiWidgets';

interface UseAiRecognitionParams {
  activeTab: FileTab | undefined;
  activeImg: HTMLImageElement | undefined;
  dispatch: React.Dispatch<EditorAction>;
  setStatusMessage: (msg: string) => void;
  setErrorMessage: (msg: string | null) => void;
}

export function useAiRecognition({
  activeTab,
  activeImg,
  dispatch,
  setStatusMessage,
  setErrorMessage,
}: UseAiRecognitionParams) {
  const [aiPrompt] = useState<string>(() => loadSavedAiPrompt());
  const [aiLoading, setAiLoading] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const cancelAiRecognition = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setAiLoading(false);
    setStatusMessage('已取消 AI 识别');
  }, [setStatusMessage]);

  const executeRecognition = useCallback(async () => {
    if (!activeTab || !activeImg) return;
    if (!aiPrompt.trim()) {
      setErrorMessage('识别 Prompt 不能为空');
      return;
    }

    const tabId = activeTab.id;
    const imgW = activeTab.width;
    const imgH = activeTab.height;

    const controller = new AbortController();
    abortRef.current = controller;
    setAiLoading(true);
    setErrorMessage(null);
    setStatusMessage('识别中');

    const outcome = await requestAiUiDetection({
      img: activeImg,
      prompt: aiPrompt,
      userSignal: controller.signal,
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
    }
    setAiLoading(false);

    if (outcome.kind === 'cancelled') {
      setStatusMessage('已取消 AI 识别');
      return;
    }

    if (outcome.kind === 'missing_key') {
      setErrorMessage(outcome.message);
      return;
    }

    if (outcome.kind === 'timeout' || outcome.kind === 'error') {
      setErrorMessage(outcome.message);
      return;
    }

    const parsed = parseAiWidgetsResponse(outcome.rawText, imgW, imgH);
    if (!parsed.ok) {
      setErrorMessage(`${parsed.error}：${parsed.rawPreview.slice(0, 200)}`);
      return;
    }
    dispatch({ type: 'SET_TOOL', tabId, tool: 'select' });
    dispatch({
      type: 'COMMIT_SLICES',
      tabId,
      slices: parsed.slices,
      selectedIds: parsed.slices.map((s) => s.id),
    });
    setStatusMessage(`识别到 ${parsed.slices.length} 个控件`);
  }, [activeTab, activeImg, aiPrompt, dispatch, setErrorMessage, setStatusMessage]);

  const triggerAiRecognition = useCallback(async () => {
    if (!activeTab || !activeImg) return;
    if (aiLoading) {
      cancelAiRecognition();
      return;
    }

    const status = await fetchHostAiStatus();
    if (!status.ok) {
      const msg = status.message ?? '尚未配置 BBox 检测 Agent，请在 game-asset-canvas 设置 → BBox 检测器 中配置';
      setErrorMessage(msg);
      return;
    }

    await executeRecognition();
  }, [
    activeTab,
    activeImg,
    aiLoading,
    cancelAiRecognition,
    executeRecognition,
    setErrorMessage,
  ]);

  return {
    aiPrompt,
    aiLoading,
    triggerAiRecognition,
    cancelAiRecognition,
  };
}
