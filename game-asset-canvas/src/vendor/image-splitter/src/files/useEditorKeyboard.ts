import { useEffect, useRef, useState } from 'react';
import type { ToolMode } from '../types/editor';

interface KeyboardHandlers {
  disabled: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onDeleteSelected: () => void;
  onOpenFiles: () => void;
  onExportShortcut: () => void;
  onAiDetectShortcut: () => void;
  onCycleTab: () => void;
  onFitWindow: () => void;
  onZoomOriginal: () => void;
  onSelectTool: (tool: ToolMode) => void;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function useEditorKeyboard(handlers: KeyboardHandlers): boolean {
  const [spacePressed, setSpacePressed] = useState(false);
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const h = ref.current;
      if (h.disabled) return;
      const inInput = isEditableElement(e.target);
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.code === 'Space' && !inInput) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }
      if (mod && key === 'o') {
        e.preventDefault();
        h.onOpenFiles();
        return;
      }
      if (mod && key === 'e') {
        e.preventDefault();
        h.onExportShortcut();
        return;
      }
      if (mod && key === 'i') {
        e.preventDefault();
        h.onAiDetectShortcut();
        return;
      }
      if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault();
        h.onCycleTab();
        return;
      }
      if (inInput) return;

      // Ctrl/Cmd+G 编组，Ctrl/Cmd+Shift+G 取消编组（与 PS 一致；不带修饰键的 G 仍是网格工具）
      if (mod && key === 'g') {
        e.preventDefault();
        if (e.shiftKey) h.onUngroupSelected();
        else h.onGroupSelected();
        return;
      }

      if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        h.onUndo();
        return;
      }
      if ((mod && key === 'y') || (mod && key === 'z' && e.shiftKey)) {
        e.preventDefault();
        h.onRedo();
        return;
      }
      if (mod && key === '0') {
        e.preventDefault();
        h.onFitWindow();
        return;
      }
      if (mod && key === '1') {
        e.preventDefault();
        h.onZoomOriginal();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        h.onDeleteSelected();
        return;
      }
      if (!mod && !e.altKey) {
        if (key === 'v') h.onSelectTool('select');
        else if (key === 'p') h.onSelectTool('pen');
        else if (key === 'h') h.onSelectTool('pan');
        else if (key === 'a') h.onSelectTool('detect');
        else if (key === 'g') h.onSelectTool('grid');
        else if (key === 'c') h.onSelectTool('crop');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    const onBlur = () => setSpacePressed(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  return spacePressed;
}
