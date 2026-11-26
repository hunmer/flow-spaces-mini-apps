import {
  Download,
  FolderOpen,
  Monitor,
  Moon,
  PanelRight,
  Redo2,
  Sun,
  Undo2,
} from 'lucide-react';
import type { ThemeMode } from '../types/editor';

interface TopBarProps {
  hasActiveTab: boolean;
  canUndo: boolean;
  canRedo: boolean;
  themeMode: ThemeMode;
  onOpenFiles: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  onOpenExportModal: () => void;
  onToggleRightDrawer: () => void;
}

export function TopBar({
  hasActiveTab,
  canUndo,
  canRedo,
  themeMode,
  onOpenFiles,
  onUndo,
  onRedo,
  onThemeChange,
  onOpenExportModal,
  onToggleRightDrawer,
}: TopBarProps) {
  const btnIcon =
    'inline-flex items-center justify-center w-8 h-8 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] hover:bg-[var(--accent)] disabled:opacity-40 disabled:pointer-events-none transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]';

  const nextThemeMap: Record<ThemeMode, ThemeMode> = {
    light: 'dark',
    dark: 'system',
    system: 'light',
  };
  const ThemeCycleIcon = themeMode === 'light' ? Sun : themeMode === 'dark' ? Moon : Monitor;

  return (
    <header className="flex items-center justify-between gap-2 h-12 px-3 sm:px-4 border-b border-[var(--border)] bg-[var(--background)] shrink-0">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <span className="text-xs sm:text-sm font-semibold tracking-tight text-[var(--foreground)] whitespace-nowrap shrink-0">
          图片拆分器
        </span>

        <div className="h-4 w-px bg-[var(--border)] shrink-0" />

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenFiles}
            title="打开图片文件 (Ctrl+O)"
            aria-label="打开图片文件"
            className={btnIcon}
          >
            <FolderOpen className="w-4 h-4" strokeWidth={1.75} />
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="撤销 (Ctrl+Z)"
              aria-label="撤销"
              className={btnIcon}
            >
              <Undo2 className="w-4 h-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="重做 (Ctrl+Y)"
              aria-label="重做"
              className={btnIcon}
            >
              <Redo2 className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        <button
          type="button"
          onClick={() => onThemeChange(nextThemeMap[themeMode])}
          title={`切换主题（当前：${themeMode === 'light' ? '浅色' : themeMode === 'dark' ? '深色' : '跟随系统'}）`}
          aria-label="切换主题"
          className={`${btnIcon} sm:hidden`}
        >
          <ThemeCycleIcon className="w-4 h-4" strokeWidth={1.75} />
        </button>

        <div
          role="group"
          aria-label="主题切换"
          className="hidden sm:inline-flex items-center h-8 p-0.5 rounded-md border border-[var(--border)] bg-[var(--surface)] shrink-0"
        >
          {(
            [
              { mode: 'light', label: '浅色主题', Icon: Sun },
              { mode: 'dark', label: '深色主题', Icon: Moon },
              { mode: 'system', label: '跟随系统主题', Icon: Monitor },
            ] as const
          ).map(({ mode, label, Icon }) => {
            const active = themeMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onThemeChange(mode)}
                title={label}
                aria-label={label}
                aria-pressed={active}
                className={`inline-flex items-center justify-center w-7 h-7 rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                  active
                    ? 'bg-[var(--background)] text-[var(--primary)] shadow-xs'
                    : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
                }`}
              >
                <Icon className="w-4 h-4" strokeWidth={1.75} />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onToggleRightDrawer}
          title="切换切片面板"
          aria-label="切换切片面板"
          className={`${btnIcon} lg:hidden`}
        >
          <PanelRight className="w-4 h-4" strokeWidth={1.75} />
        </button>

        <div className="hidden sm:block h-4 w-px bg-[var(--border)] shrink-0" />

        <button
          type="button"
          onClick={onOpenExportModal}
          disabled={!hasActiveTab}
          title="导出切片 (Ctrl+E)"
          aria-label="导出切片"
          className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] disabled:opacity-40 disabled:pointer-events-none transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-1"
        >
          <Download className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
}
