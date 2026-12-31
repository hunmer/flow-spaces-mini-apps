import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onHistoryChanged } from '../utils/historyEvents';

const EMPTY = { items: [], total: 0, matched: 0, options: {} };
const PAGE_SIZE = 24;

export default function useHistory(creatorName) {
  const [page, setPage] = useState(EMPTY);
  const [{ filters, ratios }, setQuery] = useState({ filters: creatorName ? { creatorName } : {}, ratios: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hints, setHints] = useState({});
  // 固定本次筛选使用的旧图比例，避免加载图片后改变分页偏移和全选范围。
  const setFilters = next => setQuery({ filters: next, ratios: hints });
  const request = useRef(0);
  const scroll = useRef(null);
  const end = useRef(null);

  const rememberRatio = useCallback((id, ratio) => {
    setHints(prev => prev[id] ? prev : { ...prev, [id]: ratio });
  }, []);

  const load = useCallback(async (offset = 0) => {
    const seq = ++request.current;
    setLoading(true);
    setError('');
    try {
      const data = await window.AgentSpaces.invokeService('list_results', {
        filters, ratios, offset, limit: PAGE_SIZE,
      });
      if (seq !== request.current) return;
      if (!Array.isArray(data?.items)) throw new Error('历史服务未返回有效分页');
      setPage(prev => offset ? {
        ...data, options: prev.options, items: [...prev.items, ...data.items],
      } : data);
      if (!offset && scroll.current) scroll.current.scrollTop = 0;
    } catch (err) {
      if (seq === request.current) setError(err.message || '加载历史失败');
    } finally {
      if (seq === request.current) setLoading(false);
    }
  }, [filters, ratios]);

  useEffect(() => {
    setPage(prev => ({ ...prev, items: [], matched: 0 }));
    load();
    const unsubscribe = onHistoryChanged(path => {
      if (path === 'generation-history.json') load();
    });
    return () => { request.current++; unsubscribe(); };
  }, [load]);

  const more = page.items.length < page.matched;
  useEffect(() => {
    if (!more || loading || error || !end.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        load(page.items.length);
      }
    }, { root: scroll.current, rootMargin: '0px 0px 240px' });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [more, loading, error, load, page.items.length]);

  const gallery = useMemo(() => page.items.map(item =>
    !item.ratio && hints[item.id] ? { ...item, ratio: hints[item.id] } : item
  ), [page.items, hints]);
  const options = useMemo(() => ({
    ...page.options,
    creatorName: [...new Set([...(creatorName ? [creatorName] : []), ...(page.options.creatorName || [])])],
    ratio: [...new Set([...(page.options.ratio || []), ...Object.values(hints)])].sort(),
  }), [page.options, hints, creatorName]);

  return {
    gallery, total: page.total, matched: page.matched, options, filters, setFilters,
    ratios, rememberRatio, scroll, end, more, loading, error, retry: () => load(),
  };
}
