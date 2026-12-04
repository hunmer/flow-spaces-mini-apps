// 风格预设库浏览弹窗：分类筛选 + 搜索 + Masonry 瀑布流缩略图 + 多选应用/复制。
// 数据源 clio-style-preview gallery（414 风格 / 10 分类），生成见 scripts/build-style-presets.mjs。
// 布局用宿主 Masonry（apps/web/src/components/ui/masonry.tsx）：item 高度显式计算（aspect），
// 支持视窗懒加载（getMeta.lazy）与滚动加载更多（hasMore/onLoadMore + scrollContainerRef）。
import { STYLE_PRESETS, STYLE_CATEGORIES, GALLERY_BASE } from '../presets/stylePresets.js';

const { useMemo, useState, useEffect, useRef, useCallback } = React;

const { Dialog, DialogContent, DialogHeader, DialogTitle, Input, Button, Badge, Masonry } = window.AgentSpacesUI || {};
const { Search, Check, Copy, Palette, X } = window.AgentSpacesUI || {};

const PAGE_SIZE = 80;

export function thumbUrl(preset) {
  return GALLERY_BASE + String(preset.thumb || '').split('/').map(encodeURIComponent).join('/');
}

export default function StylePresets({ open, onOpenChange, selected, onApply, onCopyStyle, copyState }) {
  const appliedNames = useMemo(
    () => new Set((Array.isArray(selected) ? selected : []).map((s) => s?.name).filter(Boolean)),
    [selected],
  );
  const [picked, setPicked] = useState(() => new Set());
  const [cat, setCat] = useState('');
  const [query, setQuery] = useState('');
  const [synced, setSynced] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE); // 分批渲染数量
  const [loadingMore, setLoadingMore] = useState(false);
  const scrollRef = useRef(null);

  // 打开时以当前已应用风格为初始勾选
  useEffect(() => {
    if (open && !synced) {
      setPicked(new Set(appliedNames));
      setSynced(true);
    }
    if (!open) setSynced(false);
  }, [open, appliedNames, synced]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return STYLE_PRESETS.filter((p) => {
      if (cat && p.section !== cat) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [cat, query]);

  // 筛选条件变化时重置分批
  useEffect(() => {
    setVisible(PAGE_SIZE);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [cat, query]);

  const pickedCount = picked.size;
  const toggle = (name) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const byName = useMemo(() => {
    const m = new Map();
    for (const p of STYLE_PRESETS) m.set(p.name, p);
    return m;
  }, []);

  const apply = () => {
    const presets = [...picked].map((n) => byName.get(n)).filter(Boolean);
    onApply(presets);
    onOpenChange(false);
  };

  const loadMore = useCallback(() => {
    setLoadingMore(true);
    setVisible((v) => v + PAGE_SIZE);
    // 让 loading 标记至少停留一帧，避免同步刷屏时重复触发
    setTimeout(() => setLoadingMore(false), 200);
  }, []);

  const renderCard = useCallback(
    (p) => {
      const on = picked.has(p.name);
      return (
        <div
          className={`mjp-style-card${on ? ' is-on' : ''}`}
          onClick={() => toggle(p.name)}
          title={p.prompt}
        >
          <div className="mjp-style-thumb">
            <span className="mjp-style-fallback">{p.name.slice(0, 1)}</span>
            <img
              src={thumbUrl(p)}
              alt={p.name}
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
            {on && (
              <span className="mjp-style-check"><Check size={12} /></span>
            )}
          </div>
          <div className="mjp-style-meta">
            <span className="mjp-style-name" title={p.name}>{p.name}</span>
            <Badge variant="secondary" className="mjp-style-badge">{p.section}</Badge>
            <button
              type="button"
              className="mjp-style-copy"
              title="复制风格描述"
              onClick={(e) => { e.stopPropagation(); onCopyStyle(p); }}
            >
              <Copy size={12} />
            </button>
          </div>
        </div>
      );
    },
    [picked, toggle, onCopyStyle],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="mjp-style-dialog">
        <DialogHeader>
          <DialogTitle className="mjp-style-title">
            <Palette size={16} /> 风格预设库
            <span className="mjp-style-sub">{STYLE_PRESETS.length} 个风格 · 同种子预览 · 来自 Clio Style Preview</span>
          </DialogTitle>
        </DialogHeader>

        <div className="mjp-style-bar">
          <div className="relative flex-1 min-w-[180px]">
            <Search size={14} className="mjp-abs-left" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索风格名…"
              className="pl-7"
            />
          </div>
          {query && (
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setQuery('')} title="清除">
              <X size={13} />
            </Button>
          )}
        </div>

        <div className="mjp-style-cats">
          <button type="button" className={`mjp-chip${cat === '' ? ' is-on' : ''}`} onClick={() => setCat('')}>
            全部
          </button>
          {STYLE_CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              className={`mjp-chip${cat === c ? ' is-on' : ''}`}
              onClick={() => setCat(c)}
            >
              {c}
            </button>
          ))}
        </div>

        {list.length ? (
          <div className="mjp-style-scroll" ref={scrollRef}>
            <Masonry
              className="mjp-style-masonry"
              data={list.slice(0, visible)}
              renderItem={renderCard}
              getKey={(p) => p.name}
              getMeta={() => ({ aspect: '1:1.35', lazy: true })}
              columns={{ base: 3, sm: 4, md: 6, lg: 7, xl: 7 }}
              gap={10}
              enterAnimation={false}
              exitAnimation={false}
              layoutTransition={false}
              hasMore={visible < list.length}
              loading={loadingMore}
              onLoadMore={loadMore}
              scrollContainerRef={scrollRef}
              loader={<div className="mjp-style-more">加载更多…</div>}
            />
          </div>
        ) : (
          <div className="mjp-style-scroll"><div className="mjp-style-empty">没有匹配的风格</div></div>
        )}

        <div className="mjp-style-footer">
          <span className="mjp-style-count">
            {pickedCount ? `已选 ${pickedCount} 个风格（拼装时以逗号接在主体尾部）` : '点击卡片选择风格，可多选'}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>取消</Button>
            <Button size="sm" onClick={apply} disabled={!pickedCount}>
              <Check size={14} /> 应用到表单
            </Button>
          </div>
        </div>
        {copyState === 'style-done' && <div className="mjp-style-toast">风格描述已复制</div>}
      </DialogContent>
    </Dialog>
  );
}
