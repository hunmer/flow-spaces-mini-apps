interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        className="w-full max-w-sm rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] overflow-hidden"
      >
        <div className="p-4 flex flex-col gap-2">
          <h2 id="confirm-dialog-title" className="text-sm font-semibold">
            {title}
          </h2>
          <p className="text-xs text-[var(--muted-foreground)] leading-relaxed">{message}</p>
        </div>
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-[var(--border)] bg-[var(--surface)]">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 px-3.5 rounded-md border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--accent)] text-[var(--foreground)] text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="h-8 px-3.5 rounded-md bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
