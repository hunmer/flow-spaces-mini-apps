import { Plus, X } from 'lucide-react';
import type { FileTab } from '../types/editor';

interface TabBarProps {
  tabs: FileTab[];
  activeTabId: string | null;
  onSelectTab: (tabId: string) => void;
  onRequestCloseTab: (tabId: string) => void;
  onAddFiles: () => void;
}

export function TabBar({
  tabs,
  activeTabId,
  onSelectTab,
  onRequestCloseTab,
  onAddFiles,
}: TabBarProps) {
  if (tabs.length === 0) return null;

  return (
    <div
      role="tablist"
      aria-label="已打开文件列表"
      className="flex items-center gap-1 h-10 px-2 border-b border-[var(--border)] bg-[var(--surface)] overflow-x-auto shrink-0"
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            tabIndex={0}
            onClick={() => onSelectTab(tab.id)}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                onRequestCloseTab(tab.id);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectTab(tab.id);
              }
            }}
            className={`group flex items-center gap-2 h-8 pl-2 pr-1.5 rounded-md border text-xs cursor-pointer transition-colors shrink-0 max-w-[240px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
              isActive
                ? 'bg-[var(--background)] border-[var(--border)] text-[var(--foreground)] font-medium'
                : 'border-transparent text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--background)]/60'
            }`}
          >
            <img
              src={tab.thumbnailUrl}
              alt={tab.fileName}
              referrerPolicy="no-referrer"
              className="w-4 h-4 object-contain rounded-xs bg-[var(--surface)] shrink-0"
            />
            <span className="truncate max-w-[120px]" title={tab.fileName}>
              {tab.fileName}
            </span>
            <span className="text-[var(--muted-foreground)] tabular-nums shrink-0" aria-label={`切片数 ${tab.slices.length}`}>
              · {tab.slices.length}
            </span>
            {tab.dirty && (
              <span
                title="存在未保存或未导出的修改"
                aria-label="未保存修改"
                className="w-1.5 h-1.5 rounded-full bg-[var(--primary)] shrink-0"
              />
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRequestCloseTab(tab.id);
              }}
              title={`关闭 ${tab.fileName}`}
              aria-label={`关闭 ${tab.fileName}`}
              className="inline-flex items-center justify-center w-5 h-5 rounded hover:bg-[var(--accent)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
        );
      })}

      <button
        type="button"
        onClick={onAddFiles}
        title="添加图片文件"
        aria-label="添加图片文件"
        className="inline-flex items-center justify-center w-8 h-8 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--background)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
      >
        <Plus className="w-4 h-4" strokeWidth={1.75} />
      </button>
    </div>
  );
}
