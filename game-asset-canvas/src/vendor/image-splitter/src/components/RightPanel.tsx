import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type React from 'react';
import type { FileTab, Slice } from '../types/editor';
import { PropertyForm } from './PropertyForm';
import { SpritePreview } from './SpritePreview';
import { SliceList } from './SliceList';
import type { SliceGroupActions } from '../files/useSliceGroupActions';
import { GridSplitSection } from './GridSplitSection';

interface RightPanelProps {
  tab: FileTab | undefined;
  img: HTMLImageElement | undefined;
  thumbnails: Record<string, string>;
  collapsed: boolean;
  width: number;
  mobileDrawerOpen: boolean;
  onToggleCollapse: () => void;
  onCloseMobileDrawer: () => void;
  onStartResize: (e: React.PointerEvent<HTMLDivElement>) => void;
  onUpdateSlice: (sliceId: string, patch: Partial<Slice>, recordHistory: boolean) => void;
  onBatchIncluded: (ids: string[], included: boolean) => void;
  onOpenBatchCutout: (preferredTarget?: 'all' | 'selected') => void;
  onOpenSingleCutout: (slice: Slice) => void;
  onDeleteSelected: () => void;
  onDownloadSingle: (slice: Slice) => void;
  onFpsChange: (fps: number) => void;
  onFilterChange: (typeFilter?: string, searchQuery?: string) => void;
  onSelectSlice: (slice: Slice, additive: boolean) => void;
  onFocusSlice: (slice: Slice) => void;
  onHoverSlice: (id: string | null) => void;
  onClearAll: () => void;
  onMergeGroup: (ids: string[]) => void;
  onMergeAll: () => void;
  sliceGroupActions: SliceGroupActions;
  onSelectTool: (tool: 'grid' | 'select') => void;
  onGridDimensionsChange: (rows: number, cols: number) => void;
  onGridFpsChange: (fps: number) => void;
}

export function RightPanel({
  tab,
  img,
  thumbnails,
  collapsed,
  width,
  mobileDrawerOpen,
  onToggleCollapse,
  onCloseMobileDrawer,
  onStartResize,
  onUpdateSlice,
  onBatchIncluded,
  onOpenBatchCutout,
  onOpenSingleCutout,
  onDeleteSelected,
  onDownloadSingle,
  onFpsChange,
  onFilterChange,
  onSelectSlice,
  onFocusSlice,
  onHoverSlice,
  onClearAll,
  onMergeGroup,
  onMergeAll,
  sliceGroupActions,
  onSelectTool,
  onGridDimensionsChange,
  onGridFpsChange,
}: RightPanelProps) {
  const handleBatchCutout = (preferredTarget?: 'all' | 'selected') => {
    onOpenBatchCutout(preferredTarget);
    if (mobileDrawerOpen) onCloseMobileDrawer();
  };

  const handleSingleCutout = (slice: Slice) => {
    onOpenSingleCutout(slice);
    if (mobileDrawerOpen) onCloseMobileDrawer();
  };

  const innerContent = !tab ? (
    <div className="p-4 text-xs text-[var(--muted-foreground)]">打开图片后查看切片列表与属性</div>
  ) : (
    <>
      <PropertyForm
        slices={tab.slices}
        selectedIds={tab.selectedIds}
        maxW={tab.width}
        maxH={tab.height}
        onUpdateSlice={onUpdateSlice}
        onBatchIncluded={onBatchIncluded}
        onOpenBatchCutout={() => handleBatchCutout('selected')}
        onOpenSingleCutout={handleSingleCutout}
        onDeleteSelected={onDeleteSelected}
        onDownloadSingle={onDownloadSingle}
      />
      {tab.assetMode === 'sprite' && (
        <GridSplitSection
          tab={tab}
          onSelectTool={onSelectTool}
          onGridDimensionsChange={onGridDimensionsChange}
          onGridFpsChange={onGridFpsChange}
        />
      )}
      {tab.assetMode === 'sprite' && (
        <SpritePreview
          key={tab.id}
          img={img}
          slices={tab.slices}
          fps={tab.gridParams.fps}
          defaultOpen={true}
          onFpsChange={onFpsChange}
        />
      )}
      <SliceList
        assetMode={tab.assetMode}
        slices={tab.slices}
        thumbnails={thumbnails}
        selectedIds={tab.selectedIds}
        hoveredId={tab.hoveredId}
        typeFilter={tab.typeFilter}
        searchQuery={tab.searchQuery}
        onFilterChange={onFilterChange}
        onSelectSlice={onSelectSlice}
        onFocusSlice={onFocusSlice}
        onHoverSlice={onHoverSlice}
        onToggleIncluded={(id, included) => onUpdateSlice(id, { included }, true)}
        onOpenBatchCutout={() => handleBatchCutout()}
        onOpenSingleCutout={handleSingleCutout}
        onDownloadSingle={onDownloadSingle}
        onClearAll={onClearAll}
        onMergeGroup={onMergeGroup}
        onMergeAll={onMergeAll}
        sliceGroupActions={sliceGroupActions}
      />
    </>
  );

  return (
    <>
      {collapsed ? (
        <aside
          aria-label="切片面板（已折叠）"
          className="hidden lg:flex flex-col items-center py-2 px-1.5 border-l border-[var(--border)] bg-[var(--background)] shrink-0"
        >
          <button
            type="button"
            onClick={onToggleCollapse}
            title="展开切片面板"
            aria-label="展开切片面板"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
          >
            <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </aside>
      ) : (
        <aside
          aria-label="属性与切片面板"
          style={{ width }}
          className="hidden lg:flex relative flex-col border-l border-[var(--border)] bg-[var(--background)] shrink-0 min-h-0"
        >
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="调整右侧面板宽度"
            onPointerDown={onStartResize}
            className="absolute top-0 left-0 w-1.5 h-full cursor-col-resize hover:bg-[var(--primary)]/30 transition-colors z-10"
          />
          <div className="flex items-center justify-between h-10 px-3 border-b border-[var(--border)] shrink-0">
            <span className="text-xs font-semibold text-[var(--foreground)]">属性与切片</span>
            <button
              type="button"
              onClick={onToggleCollapse}
              title="折叠切片面板"
              aria-label="折叠切片面板"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
          <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">{innerContent}</div>
        </aside>
      )}

      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-40 flex justify-end lg:hidden">
          <div
            onClick={onCloseMobileDrawer}
            className="fixed inset-0 bg-black/40"
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="属性与切片抽屉"
            className="relative z-10 flex flex-col w-80 max-w-[88vw] h-full bg-[var(--background)] border-l border-[var(--border)]"
          >
            <div className="flex items-center justify-between h-11 px-3 border-b border-[var(--border)] shrink-0">
              <span className="text-xs font-semibold text-[var(--foreground)]">属性与切片</span>
              <button
                type="button"
                onClick={onCloseMobileDrawer}
                title="关闭切片面板"
                aria-label="关闭切片面板"
                className="inline-flex items-center justify-center w-8 h-8 rounded-md text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
            <div className="flex-1 flex flex-col min-h-0 overflow-y-auto">{innerContent}</div>
          </aside>
        </div>
      )}
    </>
  );
}
