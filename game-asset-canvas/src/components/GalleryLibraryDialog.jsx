import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Masonry, toast } from '@flow-spaces/ui';
import { Check, Search, X } from '@flow-spaces/ui';

/**
 * 通用图库编辑器弹窗（由服装库泛化）：分类浏览 + 关键词搜索 + 多选缩略图。
 * library 形如 { TITLE, COUNT, ITEMS: [id,分类,关键词][], CATEGORIES: [{name,count}], thumbUrl, rawUrl }。
 * 选择状态在弹窗内本地维护，关闭时经 onApply 一次性写回节点 data（浏览状态），
 * 「应用输出」额外写入 status/output.images；「导入画布」直接调 onExportImages 建图片展示节点。
 */
const PAGE_SIZE = 120;

export default function GalleryLibraryDialog({
  open,
  library,
  initialCategory,
  initialKeyword,
  initialSelectedIds,
  onApply,
  onClose,
  onExportImages,
}) {
  const [category, setCategory] = useState('');
  const [keyword, setKeyword] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const scrollRef = useRef(null);

  // 每次打开时从节点 data 同步浏览/选择状态
  useEffect(() => {
    if (!open) return;
    setCategory(typeof initialCategory === 'string' ? initialCategory : '');
    setKeyword(typeof initialKeyword === 'string' ? initialKeyword : '');
    setSelectedIds(Array.isArray(initialSelectedIds) ? [...initialSelectedIds] : []);
    setVisibleCount(PAGE_SIZE);
  }, [open, initialCategory, initialKeyword, initialSelectedIds]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return library.ITEMS.filter(([cid, cat, kws]) => {
      if (category && cat !== category) return false;
      if (!kw) return true;
      return cid.toLowerCase().includes(kw) || kws.toLowerCase().includes(kw);
    });
  }, [library, category, keyword]);

  const visible = filtered.slice(0, visibleCount);

  const toggleSelect = (cid) => {
    setSelectedIds((prev) => (prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid]));
  };

  const selectAllFiltered = () => {
    setSelectedIds((prev) => [...new Set([...prev, ...filtered.map((it) => it[0])])]);
  };

  const handleClose = () => {
    // 任何关闭方式都先保存浏览/选择状态，避免误点遮罩丢选择
    onApply?.({ category, keyword, selectedIds });
    onClose?.();
  };

  const handleApply = () => {
    onApply?.({
      category,
      keyword,
      selectedIds,
      status: selectedIds.length ? 'done' : 'idle',
      output: { images: selectedIds.map(library.rawUrl) },
    });
    onClose?.();
  };

  const handleExportToCanvas = () => {
    if (!selectedIds.length) return;
    onExportImages?.(selectedIds.map(library.rawUrl));
    toast(`已导入 ${selectedIds.length} 张到画布`);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) handleClose(); }}>
      <DialogContent
        className="flex flex-col gap-0 overflow-hidden p-0"
        style={{ width: '76vw', maxWidth: '76vw', maxHeight: '86vh', height: '86vh' }}
      >
        <DialogHeader className="flex-row items-center justify-between border-b border-border px-4 py-3">
          <DialogTitle className="text-sm">
            {library.TITLE}（{library.COUNT} 张）
          </DialogTitle>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">已选 {selectedIds.length} 张</span>
            <button
              type="button"
              title="关闭"
              onClick={handleClose}
              className="rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </DialogHeader>

        {/* 工具行：分类 chips + 搜索 */}
        <div className="flex flex-col gap-2 border-b border-border px-4 py-2.5">
          <div className="flex flex-wrap gap-1">
            {[{ name: '全部', count: library.COUNT }, ...library.CATEGORIES].map((cat) => {
              const active = (category || '全部') === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => { setCategory(cat.name === '全部' ? '' : cat.name); setVisibleCount(PAGE_SIZE); }}
                  className={`rounded-full px-2.5 py-1 text-xs transition ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:bg-primary/10 hover:text-primary'
                  }`}
                >
                  {cat.name} {cat.count}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <div className="flex flex-1 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1.5 focus-within:border-primary">
              <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
              <input
                value={keyword}
                onChange={(e) => { setKeyword(e.target.value); setVisibleCount(PAGE_SIZE); }}
                placeholder="搜索 ID / 关键词"
                className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
              />
              {keyword && (
                <button
                  type="button"
                  title="清空搜索"
                  onClick={() => { setKeyword(''); setVisibleCount(PAGE_SIZE); }}
                  className="shrink-0 text-muted-foreground transition hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <span className="shrink-0 text-xs text-muted-foreground">
              {filtered.length} 张
            </span>
            <button
              type="button"
              onClick={selectAllFiltered}
              disabled={!filtered.length}
              className="shrink-0 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition hover:border-primary/50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              全选结果
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              disabled={!selectedIds.length}
              className="shrink-0 rounded-md border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition hover:border-primary/50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              清空已选
            </button>
          </div>
        </div>

        {/* 缩略图瀑布流（滚动区，滚到底自动加载更多） */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3">
          {filtered.length ? (
            <Masonry
              data={visible}
              getKey={(it) => it[0]}
              getMeta={() => ({ aspect: '3:4', lazy: true })}
              columns={{ base: 4, md: 6, xl: 8 }}
              gap={8}
              enterAnimation={false}
              exitAnimation={false}
              hasMore={filtered.length > visible.length}
              onLoadMore={() => setVisibleCount((n) => n + PAGE_SIZE)}
              scrollContainerRef={scrollRef}
              loader={<span className="text-xs text-muted-foreground">加载中…</span>}
              renderItem={([cid, cat, kws]) => {
                const isSelected = selectedSet.has(cid);
                return (
                  <button
                    type="button"
                    title={`${cid} · ${cat} · ${kws}`}
                    onClick={() => toggleSelect(cid)}
                    className={`group relative block h-full w-full overflow-hidden rounded-md border transition ${
                      isSelected
                        ? 'border-primary ring-2 ring-primary/60'
                        : 'border-border hover:border-primary/50'
                    }`}
                  >
                    <img
                      src={library.thumbUrl(cid)}
                      alt={kws}
                      loading="lazy"
                      draggable={false}
                      className="h-full w-full bg-muted object-cover"
                    />
                    {isSelected && (
                      <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground shadow">
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                    <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1 py-0.5 text-[9px] leading-tight text-white opacity-0 transition group-hover:opacity-100">
                      {cid}
                    </span>
                  </button>
                );
              }}
            />
          ) : (
            <div className="rounded-md border border-dashed border-border py-16 text-center text-sm text-muted-foreground">
              无匹配结果，换个关键词试试
            </div>
          )}
        </div>

        {/* 底部操作 */}
        <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <Button variant="outline" size="sm" onClick={handleClose}>
            关闭
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportToCanvas}
            disabled={!selectedIds.length}
          >
            导入画布（{selectedIds.length}）
          </Button>
          <Button size="sm" onClick={handleApply} disabled={!selectedIds.length}>
            应用为输出
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
