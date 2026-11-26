import React from 'react';
import {
  Download,
  Film,
  HelpCircle,
  ImagePlus,
  Moon,
  PanelLeft,
  PanelRight,
  Redo2,
  Sun,
  Undo2,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export interface ToolbarProps {
  onOpenImagePicker: () => void;
  onOpenVideoPicker: () => void;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  onOpenImagePicker,
  onOpenVideoPicker,
  leftCollapsed,
  rightCollapsed,
  onToggleLeft,
  onToggleRight,
}) => {
  const {
    frames,
    theme,
    canUndo,
    canRedo,
    undo,
    redo,
    toggleTheme,
    openShortcutsModal,
    openExportModal,
  } = useAppStore();

  const activeFrameCount = frames.reduce(
    (acc, f) => acc + (f.excluded ? 0 : 1),
    0
  );

  return (
    <header className="studio-toolbar">
      <div className="studio-toolbar-group">
        <button
          type="button"
          className={`btn-icon ${!leftCollapsed ? 'btn-icon--active' : ''}`}
          onClick={onToggleLeft}
          title={leftCollapsed ? '展开左侧栏' : '折叠左侧栏'}
          aria-label="切换左侧栏"
        >
          <PanelLeft size={16} />
        </button>

        <div className="studio-divider-v" />

        <button
          type="button"
          className="btn"
          onClick={onOpenImagePicker}
          title="导入图片"
        >
          <ImagePlus size={14} />
          <span>导入图片</span>
        </button>

        <button
          type="button"
          className="btn"
          onClick={onOpenVideoPicker}
          title="导入视频"
        >
          <Film size={14} />
          <span>导入视频</span>
        </button>
      </div>

      <div className="studio-toolbar-group">
        <button
          type="button"
          className="btn-icon"
          disabled={!canUndo}
          onClick={undo}
          title="撤销 (Ctrl+Z)"
          aria-label="撤销"
        >
          <Undo2 size={16} />
        </button>

        <button
          type="button"
          className="btn-icon"
          disabled={!canRedo}
          onClick={redo}
          title="重做 (Ctrl+Shift+Z)"
          aria-label="重做"
        >
          <Redo2 size={16} />
        </button>

        <div className="studio-divider-v" />

        <button
          type="button"
          className="btn-icon"
          onClick={toggleTheme}
          title={theme === 'light' ? '暗色模式' : '亮色模式'}
          aria-label="切换主题"
        >
          {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
        </button>

        <button
          type="button"
          className="btn-icon"
          onClick={() => openShortcutsModal(true)}
          title="快捷键 (?)"
          aria-label="快捷键"
        >
          <HelpCircle size={16} />
        </button>

        <button
          type="button"
          className={`btn-icon ${!rightCollapsed ? 'btn-icon--active' : ''}`}
          onClick={onToggleRight}
          title={rightCollapsed ? '展开右侧栏' : '折叠右侧栏'}
          aria-label="切换右侧栏"
        >
          <PanelRight size={16} />
        </button>

        <div className="studio-divider-v" />

        <button
          type="button"
          className="btn btn-primary"
          disabled={activeFrameCount === 0}
          onClick={() => openExportModal(true)}
          title="导出 (Enter)"
        >
          <Download size={14} />
          <span>导出</span>
        </button>
      </div>
    </header>
  );
};
