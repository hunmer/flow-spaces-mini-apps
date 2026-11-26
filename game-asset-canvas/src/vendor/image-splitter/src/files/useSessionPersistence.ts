import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { CanvasBgSettings, FileTab, ThemeMode } from '../types/editor';
import type { EditorAction, EditorState } from './fileModel';
import {
  applyThemeToDom,
  getImageBlob,
  loadCanvasBgSettings,
  loadSavedTheme,
  loadSessionMetadata,
  saveCanvasBgSettings,
  saveSessionMetadata,
  saveTheme,
} from './storage';
import { decodeBlobToImage, makeSmallThumbnail } from './imageLoader';
import { isEmbeddedInHost } from '../host/hostBridge';

export function useSessionPersistence(
  state: EditorState,
  dispatch: React.Dispatch<EditorAction>,
  imageMapRef: React.MutableRefObject<Map<string, HTMLImageElement>>,
  onHydratedMessage: (msg: string) => void
) {
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadSavedTheme());
  const [effectiveTheme, setEffectiveTheme] = useState<'light' | 'dark'>(() =>
    applyThemeToDom(loadSavedTheme())
  );
  const [canvasBg, setCanvasBg] = useState<CanvasBgSettings>(() => loadCanvasBgSettings());
  const [, bumpImages] = useState(0);
  const hydratedRef = useRef(false);

  const activeTab = state.tabs.find((t) => t.id === state.activeTabId);

  useEffect(() => {
    setEffectiveTheme(applyThemeToDom(themeMode));
    saveTheme(themeMode);
    if (themeMode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setEffectiveTheme(applyThemeToDom('system'));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [themeMode]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = loadSessionMetadata();
      // 嵌入宿主（game-asset-canvas iframe）时跳过上次会话恢复：
      // 输入图由宿主注入，恢复宿主外独立使用的现场只会混入无关标签页
      if (isEmbeddedInHost()) {
        hydratedRef.current = true;
        return;
      }
      if (!saved || saved.tabs.length === 0) {
        hydratedRef.current = true;
        return;
      }
      const restoredTabs: FileTab[] = [];
      for (const item of saved.tabs) {
        try {
          const blob = await getImageBlob(item.imageId);
          if (!blob) continue;
          const img = await decodeBlobToImage(blob);
          imageMapRef.current.set(item.imageId, img);
          restoredTabs.push({
            ...item,
            assetMode: item.assetMode === 'sprite' ? 'sprite' : 'ui',
            thumbnailUrl: makeSmallThumbnail(img),
            hoveredId: null,
            undoStack: [],
            redoStack: [],
          });
        } catch {
          // Skip unrecoverable cached entry
        }
      }
      if (cancelled) return;
      hydratedRef.current = true;
      if (restoredTabs.length > 0) {
        const validActive = restoredTabs.some((t) => t.id === saved.activeTabId)
          ? saved.activeTabId
          : restoredTabs[0].id;
        bumpImages((n) => n + 1);
        dispatch({ type: 'RESTORE_SESSION', tabs: restoredTabs, activeTabId: validActive });
        const cur = restoredTabs.find((t) => t.id === validActive) ?? restoredTabs[0];
        onHydratedMessage(
          `已恢复会话，共 ${restoredTabs.length} 个文件 · 当前 ${cur.slices.length} 个切片`
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dispatch, imageMapRef, onHydratedMessage]);

  useEffect(() => {
    if (!hydratedRef.current || isEmbeddedInHost()) return;
    const id = window.setTimeout(() => {
      saveSessionMetadata(state.tabs, state.activeTabId);
    }, 250);
    return () => window.clearTimeout(id);
  }, [state.tabs, state.activeTabId]);

  useEffect(() => {
    if (!activeTab || imageMapRef.current.has(activeTab.imageId)) return;
    let cancelled = false;
    getImageBlob(activeTab.imageId).then(async (blob) => {
      if (!blob || cancelled) return;
      const img = await decodeBlobToImage(blob);
      imageMapRef.current.set(activeTab.imageId, img);
      bumpImages((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, imageMapRef]);

  useEffect(() => {
    saveCanvasBgSettings(canvasBg);
  }, [canvasBg]);

  return {
    themeMode,
    setThemeMode,
    effectiveTheme,
    canvasBg,
    setCanvasBg,
    notifyImageAdded: () => bumpImages((n) => n + 1),
  };
}
