import { useEffect } from 'react';
import { useEditorStore } from '../store/editorStore';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    target.isContentEditable
  );
}

export function KeyboardManager() {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const state = useEditorStore.getState();
      const inInput = isEditableElement(e.target);

      if (e.key === 'Escape') {
        if (state.isPickingCutoutColor) {
          state.setCutoutSettings({ isPickingCutoutColor: false });
          return;
        }
        if (state.editingTextLayerId) {
          state.setEditingTextLayerId(null);
          return;
        }
        if (state.activeTool === 'crop') {
          state.setActiveTool('select');
          return;
        }
        state.selectLayer(null);
        return;
      }

      if (inInput) return;

      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      // Spacebar hold for canvas panning
      if (e.code === 'Space' && !mod) {
        e.preventDefault();
        if (!state.isSpacePanning) {
          state.setSpacePanning(true);
        }
        return;
      }

      // Undo / Redo
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          state.redo();
        } else {
          state.undo();
        }
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        state.redo();
        return;
      }

      // Copy / Paste / Cut
      if (mod && key === 'c') {
        e.preventDefault();
        state.copySelectedLayer();
        return;
      }
      if (mod && key === 'v') {
        // Allow native paste event to fire as well in case an OS image is on clipboard,
        // if internal layer clipboard exists and no files in paste, pasteLayer handles it
        if (state.clipboard) {
          e.preventDefault();
          state.pasteLayer();
        }
        return;
      }
      if (mod && key === 'x') {
        e.preventDefault();
        state.cutSelectedLayer();
        return;
      }

      // Zoom shortcuts: Ctrl/Cmd + + or -
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        state.zoomStep(1.18);
        return;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        state.zoomStep(1 / 1.18);
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        const doc = state.documents.find((d) => d.id === state.activeDocId);
        if (doc) {
          state.setViewport(1, 80, 60);
        }
        return;
      }

      // Delete / Backspace
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        state.deleteLayer();
        return;
      }

      // Single-key tool shortcuts: V / H / T / B / C / S
      if (!mod && !e.altKey) {
        if (key === 'v') {
          e.preventDefault();
          state.setActiveTool('select');
        } else if (key === 'h') {
          e.preventDefault();
          state.setActiveTool('hand');
        } else if (key === 't') {
          e.preventDefault();
          state.setActiveTool('text');
        } else if (key === 'b') {
          e.preventDefault();
          state.setActiveTool('draw');
        } else if (key === 'c') {
          e.preventDefault();
          state.setActiveTool('crop');
        } else if (key === 's') {
          e.preventDefault();
          state.setActiveTool('shape');
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        useEditorStore.getState().setSpacePanning(false);
      }
    };

    const handleBlur = () => {
      useEditorStore.getState().setSpacePanning(false);
    };

    const handlePaste = (e: ClipboardEvent) => {
      if (isEditableElement(e.target)) return;
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            const reader = new FileReader();
            reader.onload = () => {
              const dataUrl = reader.result as string;
              const img = new Image();
              img.onload = () => {
                useEditorStore
                  .getState()
                  .addImageLayerToActiveDoc(
                    file.name || '粘贴图片.png',
                    dataUrl,
                    img.naturalWidth,
                    img.naturalHeight
                  );
              };
              img.src = dataUrl;
            };
            reader.readAsDataURL(file);
            return;
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('paste', handlePaste);
    };
  }, []);

  return null;
}
