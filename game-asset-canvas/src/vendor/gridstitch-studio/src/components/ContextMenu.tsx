import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Combine,
  Crop,
  Eye,
  EyeOff,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  ImagePlus,
  ImageUp,
  Trash2,
  Ungroup,
} from 'lucide-react';
import type { Frame } from '../types';

export interface ContextMenuProps {
  x: number;
  y: number;
  frame?: Frame | null;
  onClose: () => void;
  onCrop?: () => void;
  onReplaceFile?: (file: File) => void;
  onImportImage?: (file: File) => void;
  onImportVideo?: (file: File) => void;
  onToggleExclude?: () => void;
  onFlipH?: () => void;
  onFlipV?: () => void;
  onDelete?: () => void;
  canMerge?: boolean;
  mergeLabel?: string;
  onMerge?: () => void;
  canUnmerge?: boolean;
  onUnmerge?: () => void;
}

type PickingKind = 'replace' | 'image' | 'video' | null;

export const ContextMenu: React.FC<ContextMenuProps> = ({
  x,
  y,
  frame,
  onClose,
  onCrop,
  onReplaceFile,
  onImportImage,
  onImportVideo,
  onToggleExclude,
  onFlipH,
  onFlipV,
  onDelete,
  canMerge,
  mergeLabel,
  onMerge,
  canUnmerge,
  onUnmerge,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });
  const [pickingKind, setPickingKind] = useState<PickingKind>(null);

  const hasMergeActions = Boolean((canMerge && onMerge) || (canUnmerge && onUnmerge));
  const hasFrameActions = Boolean(frame);
  const hasImportActions = Boolean(!frame && (onImportImage || onImportVideo));

  // Keep menu inside viewport
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setPos({
      left: Math.min(Math.max(pad, x), maxLeft),
      top: Math.min(Math.max(pad, y), maxTop),
    });
  }, [x, y, hasMergeActions, hasFrameActions, hasImportActions]);

  // Close on outside click or Escape
  useEffect(() => {
    if (pickingKind !== null) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    const handleScroll = () => onClose();

    window.addEventListener('mousedown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('blur', handleScroll);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('blur', handleScroll);
    };
  }, [onClose, pickingKind]);

  // Handle native file dialog cancel for whichever hidden input is active
  useEffect(() => {
    if (!pickingKind) return;
    const activeInput =
      pickingKind === 'replace'
        ? replaceInputRef.current
        : pickingKind === 'image'
          ? imageInputRef.current
          : videoInputRef.current;
    if (!activeInput) return;

    const handleCancel = () => {
      setPickingKind(null);
      onClose();
    };
    const handleWindowFocus = () => {
      window.setTimeout(() => {
        if (!activeInput.files || activeInput.files.length === 0) {
          setPickingKind(null);
          onClose();
        }
      }, 250);
    };

    activeInput.addEventListener('cancel', handleCancel);
    window.addEventListener('focus', handleWindowFocus, { once: true });
    return () => {
      activeInput.removeEventListener('cancel', handleCancel);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [pickingKind, onClose]);

  if (!hasMergeActions && !hasFrameActions && !hasImportActions) {
    return null;
  }

  const triggerPicker = (kind: Exclude<PickingKind, null>) => {
    setPickingKind(kind);
    if (kind === 'replace') replaceInputRef.current?.click();
    else if (kind === 'image') imageInputRef.current?.click();
    else videoInputRef.current?.click();
  };

  const handleFileChange =
    (cb?: (file: File) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      setPickingKind(null);
      if (file && cb) {
        cb(file);
      }
      onClose();
    };

  return (
    <>
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*,video/*,.mp4,.webm,.mov"
        style={{ display: 'none' }}
        onChange={handleFileChange(onReplaceFile)}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleFileChange(onImportImage)}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*,.mp4,.webm,.mov"
        style={{ display: 'none' }}
        onChange={handleFileChange(onImportVideo)}
      />

      {pickingKind === null && (
        <div
          ref={menuRef}
          className="menu-popover"
          style={{ left: pos.left, top: pos.top }}
          role="menu"
          onContextMenu={(e) => e.preventDefault()}
        >
          {/* Empty slot media import actions */}
          {!frame && onImportImage && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => triggerPicker('image')}
            >
              <ImagePlus size={14} />
              <span>导入图片</span>
            </button>
          )}

          {!frame && onImportVideo && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => triggerPicker('video')}
            >
              <Film size={14} />
              <span>导入视频</span>
            </button>
          )}

          {hasImportActions && hasMergeActions && <div className="menu-separator" />}

          {/* Merge / Unmerge actions */}
          {canMerge && onMerge && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => {
                onMerge();
                onClose();
              }}
            >
              <Combine size={14} />
              <span>{mergeLabel ?? '合并网格'}</span>
            </button>
          )}

          {canUnmerge && onUnmerge && (
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => {
                onUnmerge();
                onClose();
              }}
            >
              <Ungroup size={14} />
              <span>拆分网格</span>
            </button>
          )}

          {hasMergeActions && hasFrameActions && <div className="menu-separator" />}

          {/* Occupied frame actions */}
          {frame && (
            <>
              {onCrop && (
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    onCrop();
                    onClose();
                  }}
                >
                  <Crop size={14} />
                  <span>裁切</span>
                </button>
              )}

              {onReplaceFile && (
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => triggerPicker('replace')}
                >
                  <ImageUp size={14} />
                  <span>替换此格</span>
                </button>
              )}

              {onToggleExclude && (
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    onToggleExclude();
                    onClose();
                  }}
                >
                  {frame.excluded ? <Eye size={14} /> : <EyeOff size={14} />}
                  <span>{frame.excluded ? '恢复' : '排除'}</span>
                </button>
              )}

              {(onFlipH || onFlipV) && <div className="menu-separator" />}

              {onFlipH && (
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    onFlipH();
                    onClose();
                  }}
                >
                  <FlipHorizontal2 size={14} />
                  <span>水平翻转</span>
                </button>
              )}

              {onFlipV && (
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    onFlipV();
                    onClose();
                  }}
                >
                  <FlipVertical2 size={14} />
                  <span>垂直翻转</span>
                </button>
              )}

              {onDelete && (
                <>
                  <div className="menu-separator" />
                  <button
                    type="button"
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      onDelete();
                      onClose();
                    }}
                  >
                    <Trash2 size={14} />
                    <span>删除</span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
};
