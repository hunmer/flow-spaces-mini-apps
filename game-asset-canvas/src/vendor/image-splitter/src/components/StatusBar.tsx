import type { FileTab } from '../types/editor';

interface StatusBarProps {
  tab: FileTab | undefined;
  statusMessage: string;
  errorMessage: string | null;
  aiLoading?: boolean;
  onCancelAi?: () => void;
  onDismissError: () => void;
}

export function StatusBar({
  tab,
  statusMessage,
  errorMessage,
  aiLoading,
  onCancelAi,
  onDismissError,
}: StatusBarProps) {
  const includedCount = tab ? tab.slices.filter((s) => s.included).length : 0;

  return (
    <footer className="flex items-center justify-between gap-4 h-7 px-3 border-t border-[var(--border)] bg-[var(--background)] text-xs text-[var(--muted-foreground)] shrink-0">
      <div className="flex items-center gap-2 min-w-0 truncate">
        {errorMessage ? (
          <button
            type="button"
            onClick={onDismissError}
            title="点击关闭提示"
            className="text-[var(--destructive)] truncate text-left hover:underline focus-visible:outline-none"
          >
            {errorMessage}
          </button>
        ) : (
          <>
            <span className="truncate">{statusMessage}</span>
            {aiLoading && onCancelAi && (
              <button
                type="button"
                onClick={onCancelAi}
                className="text-[var(--primary)] hover:underline shrink-0 focus-visible:outline-none"
              >
                取消
              </button>
            )}
          </>
        )}
      </div>

      {tab && (
        <div className="flex items-center gap-2 tabular-nums shrink-0">
          <span>
            {tab.width} × {tab.height} px
          </span>
          <span aria-hidden="true">·</span>
          <span>
            纳入导出 {includedCount} / {tab.slices.length}
          </span>
        </div>
      )}
    </footer>
  );
}
