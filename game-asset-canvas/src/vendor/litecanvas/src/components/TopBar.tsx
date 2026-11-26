import React, { useRef, useState } from 'react';
import {
  Download,
  FilePlus2,
  FolderOpen,
  ImagePlus,
  Layers,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Plus,
  Redo2,
  Save,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore';
import { ExportFormat, ExportOptions } from '../types/editor';
import { exportToParent, isEmbedded } from '../services/hostBridge';

interface TopBarProps {
  onExport: (options: ExportOptions) => void;
}

export function TopBar({ onExport }: TopBarProps) {
  const {
    theme,
    toggleTheme,
    documents,
    activeDocId,
    setActiveDoc,
    closeDocument,
    renameDocument,
    createBlankDocument,
    openImageAsDocument,
    addImageLayerToActiveDoc,
    undo,
    redo,
    rightPanelOpen,
    setRightPanelOpen,
  } = useEditorStore();

  const activeDoc = documents.find((d) => d.id === activeDocId) || null;
  const canUndo = !!activeDoc && activeDoc.historyIndex > 0;
  const canRedo =
    !!activeDoc && activeDoc.historyIndex < activeDoc.history.length - 1;

  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTabName, setEditingTabName] = useState('');
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const [exportFormat, setExportFormat] = useState<ExportFormat>('png');
  const [exportQuality, setExportQuality] = useState<number>(0.92);
  const [exportScale, setExportScale] = useState<number>(1);
  const embedded = isEmbedded();

  const fileInputNewTabRef = useRef<HTMLInputElement>(null);
  const fileInputLayerRef = useRef<HTMLInputElement>(null);

  const handleFilesToNewTabs = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      if (!file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        const src = reader.result as string;
        const img = new Image();
        img.onload = () => {
          openImageAsDocument(file.name, src, img.naturalWidth, img.naturalHeight);
        };
        img.src = src;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleFileToLayer = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const src = reader.result as string;
      const img = new Image();
      img.onload = () => {
        addImageLayerToActiveDoc(
          file.name,
          src,
          img.naturalWidth,
          img.naturalHeight
        );
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  };

  const startTabRename = (docId: string, currentName: string) => {
    setEditingTabId(docId);
    setEditingTabName(currentName);
  };

  const commitTabRename = () => {
    if (editingTabId && editingTabName.trim()) {
      renameDocument(editingTabId, editingTabName.trim());
    }
    setEditingTabId(null);
  };

  return (
    <header className="h-12 flex items-center justify-between gap-3 px-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0 z-30">
      {/* Hidden File Inputs */}
      <input
        ref={fileInputNewTabRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        className="hidden"
        aria-label="上传本地图片为新标签页"
        onChange={(e) => {
          handleFilesToNewTabs(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputLayerRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        aria-label="置入图片图层"
        onChange={(e) => {
          handleFileToLayer(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Left: Brand + Multi-Tab Bar */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <div className="flex items-center gap-2 pr-2 border-r border-slate-200 dark:border-slate-800 shrink-0">
          <div className="w-7 h-7 rounded-md bg-[#2563EB] flex items-center justify-center text-white">
            <Layers className="w-4 h-4" strokeWidth={2} />
          </div>
          <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            LiteCanvas
          </span>
        </div>

        {/* File Tabs — stretches across all available header width */}
        <div
          role="tablist"
          aria-label="打开的文件标签"
          className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto py-1"
        >
          {documents.map((doc) => {
            const isActive = doc.id === activeDocId;
            const isEditing = editingTabId === doc.id;

            return (
              <div
                key={doc.id}
                role="tab"
                aria-selected={isActive}
                className={`group flex-1 basis-0 min-w-[120px] flex items-center justify-between gap-1.5 h-8 pl-3 pr-1.5 rounded-md text-xs font-medium transition-colors border ${
                  isActive
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-slate-300 dark:border-slate-700'
                    : 'bg-slate-50/60 dark:bg-slate-800/30 text-slate-500 dark:text-slate-400 border-slate-200/70 dark:border-slate-800 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {isEditing ? (
                  <input
                    type="text"
                    value={editingTabName}
                    aria-label="重命名文件标签"
                    autoFocus
                    onChange={(e) => setEditingTabName(e.target.value)}
                    onBlur={commitTabRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitTabRename();
                      if (e.key === 'Escape') setEditingTabId(null);
                    }}
                    className="flex-1 min-w-0 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-1.5 py-0.5 rounded border border-[#2563EB] text-xs focus:outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveDoc(doc.id)}
                    onDoubleClick={() => startTabRename(doc.id, doc.name)}
                    className="flex-1 min-w-0 truncate text-left whitespace-nowrap focus:outline-none"
                    title={`${doc.name} (${doc.width}×${doc.height})`}
                  >
                    {doc.name}
                  </button>
                )}

                <div className="flex items-center gap-0.5 shrink-0">
                  {!isEditing && isActive && (
                    <button
                      type="button"
                      aria-label={`重命名 ${doc.name}`}
                      onClick={() => startTabRename(doc.id, doc.name)}
                      className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label={`关闭 ${doc.name}`}
                    onClick={() => closeDocument(doc.id)}
                    className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* New Tab Dropdown Trigger (outside overflow-x-auto so menu never clips) */}
        <div className="relative shrink-0">
          <button
            type="button"
            aria-label="新建或打开图片"
            aria-expanded={newMenuOpen}
            onClick={() => {
              setNewMenuOpen((v) => !v);
              setExportOpen(false);
            }}
            className="w-8 h-8 flex items-center justify-center rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>

          {newMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setNewMenuOpen(false)}
              />
              <div className="absolute right-0 top-9 w-48 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg z-40">
                <button
                  type="button"
                  onClick={() => {
                    setNewMenuOpen(false);
                    fileInputNewTabRef.current?.click();
                  }}
                  className="w-full px-3 py-2 text-xs text-left flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
                  <span>打开本地图片</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewMenuOpen(false);
                    createBlankDocument(
                      `画布 ${documents.length + 1}.png`,
                      1080,
                      720,
                      '#FFFFFF'
                    );
                  }}
                  className="w-full px-3 py-2 text-xs text-left flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-slate-500" />
                  <span>新建空白画布</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Right: Actions (Upload Layer, Undo/Redo, Theme, Panel Toggle, Primary Export) */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => fileInputNewTabRef.current?.click()}
          className="h-8 px-2.5 rounded-md text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">打开</span>
        </button>

        {activeDoc && (
          <button
            type="button"
            onClick={() => fileInputLayerRef.current?.click()}
            className="h-8 px-2.5 rounded-md text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">置入图层</span>
          </button>
        )}

        <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-0.5" />

        <button
          type="button"
          aria-label="撤销"
          disabled={!canUndo}
          onClick={undo}
          className="w-8 h-8 flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          title="撤销 (Ctrl+Z)"
        >
          <Undo2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          aria-label="重做"
          disabled={!canRedo}
          onClick={redo}
          className="w-8 h-8 flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          title="重做 (Ctrl+Shift+Z)"
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-0.5" />

        <button
          type="button"
          aria-label={theme === 'light' ? '切换深色主题' : '切换浅色主题'}
          onClick={toggleTheme}
          className="w-8 h-8 flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {theme === 'light' ? (
            <Moon className="w-4 h-4" />
          ) : (
            <Sun className="w-4 h-4" />
          )}
        </button>

        <button
          type="button"
          aria-label={rightPanelOpen ? '收起右侧面板' : '展开右侧面板'}
          onClick={() => setRightPanelOpen(!rightPanelOpen)}
          className="w-8 h-8 flex items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {rightPanelOpen ? (
            <PanelRightClose className="w-4 h-4" />
          ) : (
            <PanelRightOpen className="w-4 h-4" />
          )}
        </button>

        {/* Primary Export Button + Popover */}
        <div className="relative ml-1">
          <button
            type="button"
            disabled={!activeDoc}
            aria-expanded={exportOpen}
            onClick={() => {
              setExportOpen((v) => !v);
              setNewMenuOpen(false);
            }}
            className="h-8 px-3.5 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-medium flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap"
          >
            {embedded ? (
              <Save className="w-3.5 h-3.5" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{embedded ? '保存到画布' : '导出'}</span>
          </button>

          {exportOpen && activeDoc && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setExportOpen(false)}
              />
              <div className="absolute right-0 top-10 w-64 p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl z-40 space-y-3.5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    格式
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800">
                    {(['png', 'jpg', 'webp'] as ExportFormat[]).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setExportFormat(fmt)}
                        className={`py-1.5 text-xs font-medium rounded uppercase transition-colors ${
                          exportFormat === fmt
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>

                {exportFormat !== 'png' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label
                        htmlFor="export-quality"
                        className="font-medium text-slate-700 dark:text-slate-300"
                      >
                        画质
                      </label>
                      <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                        {Math.round(exportQuality * 100)}%
                      </span>
                    </div>
                    <input
                      id="export-quality"
                      type="range"
                      min={0.2}
                      max={1}
                      step={0.02}
                      value={exportQuality}
                      onChange={(e) => setExportQuality(Number(e.target.value))}
                      className="w-full accent-[#2563EB]"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      倍率
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      {Math.round(activeDoc.width * exportScale)} ×{' '}
                      {Math.round(activeDoc.height * exportScale)} px
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800">
                    {[1, 2].map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => setExportScale(sc)}
                        className={`py-1 text-xs font-medium rounded tabular-nums transition-colors ${
                          exportScale === sc
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {sc}x
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const options = {
                      format: exportFormat,
                      quality: exportQuality,
                      scale: exportScale,
                    };
                    if (isEmbedded()) {
                      exportToParent({ all: true, ...options });
                    } else {
                      onExport(options);
                    }
                    setExportOpen(false);
                  }}
                  className="w-full py-2 px-4 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  {embedded ? <Save className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                  <span>{embedded ? '保存' : '下载'} {exportFormat.toUpperCase()}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
