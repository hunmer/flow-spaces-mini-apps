import { useState } from 'react';
import { X } from 'lucide-react';
import type { ExportFormat, ExportOptions, ExportProgress, ExportScope, ExportTarget, FileTab } from '../types/editor';
import { resolveTabExportSlices } from '../export/exporter';
import { collectSliceGroups } from '../slices/sliceGroups';

interface ExportModalProps {
  open: boolean;
  tabs: FileTab[];
  activeTab: FileTab | undefined;
  progress: ExportProgress;
  onClose: () => void;
  onStartExport: (options: ExportOptions) => void;
  onCancelExport: () => void;
}

export function ExportModal({
  open,
  tabs,
  activeTab,
  progress,
  onClose,
  onStartExport,
  onCancelExport,
}: ExportModalProps) {
  const [scope, setScope] = useState<ExportScope>('included');
  const [format, setFormat] = useState<ExportFormat>('zip');
  const [target, setTarget] = useState<ExportTarget>('current');

  if (!open || !activeTab) return null;

  const targetTabs = target === 'all_tabs' ? tabs : [activeTab];
  const matchingCount = targetTabs.reduce(
    (sum, t) => sum + resolveTabExportSlices(t, scope).length,
    0
  );
  const groupFolderCount =
    format === 'zip'
      ? targetTabs.reduce((sum, t) => sum + collectSliceGroups(resolveTabExportSlices(t, scope)).length, 0)
      : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        className="w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] overflow-hidden"
      >
        <div className="flex items-center justify-between h-11 px-4 border-b border-[var(--border)]">
          <h2 id="export-modal-title" className="text-sm font-semibold">
            批量导出切片
          </h2>
          <button
            type="button"
            disabled={progress.running}
            onClick={onClose}
            title="关闭窗口"
            aria-label="关闭导出窗口"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex flex-col gap-4 p-4 text-xs">
          {tabs.length > 1 && (
            <label className="flex flex-col gap-1.5">
              <span className="text-[var(--muted-foreground)]">文件范围</span>
              <select
                disabled={progress.running}
                value={target}
                onChange={(e) => setTarget(e.target.value as ExportTarget)}
                className="h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              >
                <option value="current">仅当前文件 ({activeTab.fileName})</option>
                <option value="all_tabs">全部已打开文件（{tabs.length} 个，按文件名分目录）</option>
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="text-[var(--muted-foreground)]">切片范围</span>
            <select
              disabled={progress.running}
              value={scope}
              onChange={(e) => setScope(e.target.value as ExportScope)}
              className="h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <option value="included">仅勾选「纳入导出」的切片</option>
              <option value="all">全部切片</option>
              <option value="filtered">当前类型与搜索过滤后的可见集</option>
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[var(--muted-foreground)]">导出形式</span>
            <select
              disabled={progress.running}
              value={format}
              onChange={(e) => setFormat(e.target.value as ExportFormat)}
              className="h-8 px-2.5 rounded-md border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <option value="zip">打包单个 ZIP 压缩包</option>
              <option value="png">逐张下载原始像素 PNG</option>
            </select>
          </label>

          <div className="flex items-center justify-between py-2 px-3 rounded-md bg-[var(--surface)] border border-[var(--border)] tabular-nums">
            <span className="text-[var(--muted-foreground)]">待导出切片数</span>
            <span className="font-semibold text-[var(--foreground)]">{matchingCount} 张</span>
          </div>

          {format === 'zip' && groupFolderCount > 0 && (
            <p className="-mt-2 text-[11px] text-[var(--muted-foreground)]">
              ZIP 内按 {groupFolderCount} 个切片分组建立子文件夹，未分组切片放在其上层
            </p>
          )}

          {progress.running && (
            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-xs tabular-nums">
                <span className="text-[var(--muted-foreground)]">正在导出...</span>
                <span className="text-[var(--foreground)]">
                  已导出 {progress.completed} / {progress.total}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[var(--surface)] overflow-hidden border border-[var(--border)]">
                <div
                  className="h-full bg-[var(--primary)] transition-transform origin-left"
                  style={{
                    transform: `scaleX(${progress.total > 0 ? progress.completed / progress.total : 0})`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-[var(--border)] bg-[var(--surface)]">
          {progress.running ? (
            <button
              type="button"
              onClick={onCancelExport}
              className="h-8 px-3.5 rounded-md border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--accent)] text-[var(--destructive)] text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              取消导出
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3.5 rounded-md border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--accent)] text-[var(--foreground)] text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={matchingCount === 0}
                onClick={() => onStartExport({ scope, format, target })}
                className="h-8 px-4 rounded-md bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--primary-foreground)] disabled:opacity-40 disabled:pointer-events-none text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              >
                开始导出
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
