import { useMemo, useCallback, useRef, useState, useEffect } from 'react';
import { MODES, ALL_MODELS, RATIO_OPTIONS } from '../utils/providers';
import useUI from '../hooks/useUI';
import GenerationPlaceholders from './GenerationPlaceholders';
import UploadSettingsDialog from './UploadSettingsDialog';

const COLUMN_WIDTH = 220;
const COLUMN_GAP = 12;

const FILTERS = [
  ['creatorName', '创作者'],
  ['ratio', '比例'],
  ['model', '模型'],
  ['date', '日期'],
];
const MODEL_NAMES = new Map(ALL_MODELS.map(option => [option.value, option.label]));

// 旧记录没有生成参数，图片加载后仅在本地推断比例。允许像素取整造成的小幅偏差。
function imageRatio(width, height) {
  const known = RATIO_OPTIONS.jimeng.text_to_image.find(({ value }) => {
    const [w, h] = value.split(':').map(Number);
    return Math.abs(width * h / (height * w) - 1) < 0.02;
  });
  if (known) return known.value;
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  const divisor = gcd(width, height);
  return width / divisor + ':' + height / divisor;
}

function filterValue(item, key) {
  if (key !== 'date') return item[key] || '';
  const parts = String(item.createdAt || '').match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  return parts ? [parts[1], parts[2].padStart(2, '0'), parts[3].padStart(2, '0')].join('-') : '';
}

function filterLabel(key, value) {
  if (!value) return '未记录';
  return key === 'model' ? MODEL_NAMES.get(value) || value : value;
}

function ResultFilters({ results, filters, onChange, UI }) {
  const { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } = UI;
  const options = useMemo(() => FILTERS.map(([key, label]) => {
    const values = [...new Set(results.map(item => filterValue(item, key)))].sort();
    if (key === 'date') values.reverse();
    return { key, label, values };
  }), [results]);

  return (
    <div style={styles.filters}>
      {options.map(({ key, label, values }) => (
        <Select key={key} aria-label={label} value={filters[key] == null ? 'all' : 'v:' + filters[key]}
          onValueChange={value => onChange({ ...filters, [key]: value === 'all' ? undefined : value.slice(2) })}>
          <SelectTrigger size="sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{'全部' + label}</SelectItem>
            {values.map(value => (
              <SelectItem key={value} value={'v:' + value}>{filterLabel(key, value)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
    </div>
  );
}

/** 根据容器宽度动态计算列数 */
function useColumnCount(containerRef) {
  const [colCount, setColCount] = useState(2);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      const width = el.clientWidth;
      const count = Math.max(1, Math.floor((width + COLUMN_GAP) / (COLUMN_WIDTH + COLUMN_GAP)));
      setColCount(count);
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [containerRef]);

  return colCount;
}

/** 将 items 轮询分配到 N 列 */
function distributeToColumns(items, colCount) {
  const cols = Array.from({ length: colCount }, () => []);
  items.forEach((item, i) => cols[i % colCount].push({ item, originalIndex: i }));
  return cols;
}

async function downloadMedia(item) {
  const response = await fetch(item.url).catch((error) => {
    const proxy = window.AgentSpaces?.proxyImageUrl?.(item.url);
    if (!proxy || proxy === item.url || error.name === 'AbortError') throw error;
    return fetch(proxy);
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  if (!blob.size || /^(text\/|application\/json)/i.test(blob.type)) throw new Error('未获取到媒体文件');

  const mime = blob.type.split(';')[0];
  const extension = { 'image/jpeg': 'jpg', 'video/quicktime': 'mov' }[mime]
    || mime.match(/^(?:image|video)\/([a-z0-9]+)$/i)?.[1]
    || item.url.match(/\.(png|jpe?g|webp|gif|avif|mp4|webm|mov)(?:[?#]|$)/i)?.[1]
    || (item.type === 'video' ? 'mp4' : 'png');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `AI-${item.id || Date.now()}.${extension}`;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
}

/** 单个媒体卡片（懒加载：进入视口后才挂载真实资源，避免一次性请求全部图片/视频） */
function MediaCard({ item, index, onImageSize, onMediaClick, onUseAsSource, onDelete, UI }) {
  const {
    Card, CardContent, Skeleton,
    DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
    DropdownMenuItem, DropdownMenuSeparator,
  } = UI;
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError('');
    try {
      await downloadMedia(item);
    } catch (err) {
      if (err.name !== 'AbortError') setDownloadError('下载失败，' + err.message);
    } finally {
      setDownloading(false);
    }
  };
  const wrapRef = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            io.disconnect();
            break;
          }
        }
      },
      { rootMargin: '300px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const isVideo = item.type === 'video';
  const caption = item.title || item.prompt;

  return (
    <Card style={styles.mediaCard}>
      <CardContent style={styles.mediaCardContent}>
        <div
          ref={wrapRef}
          style={styles.mediaWrapper}
          onClick={() => onMediaClick(index)}
          title="点击查看大图"
        >
          {!visible ? (
            <Skeleton style={styles.mediaPlaceholder} />
          ) : isVideo ? (
            <video
              src={item.url}
              preload="metadata"
              style={styles.mediaPreview}
              onError={(e) => { e.target.style.background = '#1a1a2e'; }}
            />
          ) : (
            <img
              src={item.url}
              alt={item.prompt || ''}
              loading="lazy"
              onLoad={item.ratio ? undefined : e => {
                const { naturalWidth, naturalHeight } = e.currentTarget;
                if (naturalWidth && naturalHeight) onImageSize(item.url, imageRatio(naturalWidth, naturalHeight));
              }}
              style={styles.mediaPreview}
              onError={(e) => {
                e.target.alt = '加载失败';
                e.target.style.background = '#f5f5f5';
              }}
            />
          )}
          <div style={styles.hoverOverlay}>
            <span style={styles.zoomIcon}>🔍</span>
          </div>
        </div>
        <div style={styles.metadata} title={item.createdAt}>
          <span style={styles.creator}>{item.creatorName || '未记录'}</span>
          <span>{[filterLabel('model', item.model), item.ratio, filterValue(item, 'date')].filter(Boolean).join(' · ')}</span>
        </div>
        <div style={styles.mediaActions}>
          {downloading ? <span style={styles.mediaPrompt}>下载中…</span> : caption && (
            <span style={styles.mediaPrompt} title={item.prompt}>
              {caption.length > 30 ? caption.slice(0, 30) + '...' : caption}
            </span>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" style={styles.moreBtn} title="更多操作">
                ⋮
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" style={{ minWidth: '140px' }}>
              <DropdownMenuItem disabled={downloading} onClick={handleDownload}>
                ⬇ 下载
              </DropdownMenuItem>
              {MODES.some((m) => m.id === item.mode) && (
                <DropdownMenuItem onClick={() => onUseAsSource(item, item.mode)}>
                  🔄 重新生成
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => onDelete?.(item.id)} style={{ color: '#dc2626' }}>
                删除
              </DropdownMenuItem>
              {item.type === 'image' && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => onUseAsSource(item, 'image_to_image')}>
                    🎨 图生图
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {downloadError && <div role="alert" style={{ padding: '0 8px 8px', fontSize: 12 }}>{downloadError}</div>}
      </CardContent>
    </Card>
  );
}

/** 瀑布流布局：Flex 行包含 N 个纵向列 */
function MasonryGrid({ items, colCount, onImageSize, onMediaClick, onUseAsSource, onDelete, UI }) {
  const columns = useMemo(() => distributeToColumns(items, colCount), [items, colCount]);

  return (
    <div style={styles.masonryRow}>
      {columns.map((col, ci) => (
        <div key={ci} style={styles.masonryCol}>
          {col.map(({ item, originalIndex }) => (
            <MediaCard
              key={item.id}
              item={item}
              index={originalIndex}
              onImageSize={onImageSize}
              onMediaClick={onMediaClick}
              onUseAsSource={onUseAsSource}
              onDelete={onDelete}
              UI={UI}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export default function RightPanel({ results, creatorName, onCreatorChange, taskQueue, retryTask, dismissTask, onClear, onDelete, onUseAsSource, visibleModels, onModelsChange }) {
  const UI = useUI();
  const containerRef = useRef(null);
  const colCount = useColumnCount(containerRef);
  const pending = taskQueue.filter((task) => task.status === 'running' || task.status === 'failed');
  const [ratios, setRatios] = useState(() => new Map());
  const rememberRatio = useCallback((url, ratio) => {
    setRatios(prev => prev.has(url) ? prev : new Map(prev).set(url, ratio));
  }, []);
  const gallery = useMemo(() => results.map(item =>
    !item.ratio && ratios.has(item.url) ? { ...item, ratio: ratios.get(item.url) } : item
  ), [results, ratios]);
  const [filters, setFilters] = useState({});
  const filtering = FILTERS.some(([key]) => filters[key] != null);
  const filtered = useMemo(() => gallery.filter(item => FILTERS.every(([key]) =>
    filters[key] == null || filterValue(item, key) === filters[key]
  )), [gallery, filters]);

  useEffect(() => {
    if (!results.length) setFilters({});
  }, [results]);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const handleMediaClick = useCallback((index) => {
    const openFn = window.AgentSpacesUI?.openMediaGallery;
    if (!openFn) {
      console.warn('openMediaGallery 不可用');
      return;
    }
    const items = filtered.map((item) => ({
      src: item.url,
      type: item.type === 'video' ? 'video' : 'image',
      alt: item.prompt || '',
    }));
    openFn(items, index);
  }, [filtered]);

  // 任务完成/失败时发送桌面通知（仅自己发起的任务 + 通知开关开启时）
  useEffect(() => {
    const AS = window.AgentSpaces;
    if (!AS?.onTaskEvent || !AS?.sendNotifiction || !AS?.getUserSetting) return;
    const myId = AS.getExecutorId?.() || '';
    const unsubscribe = AS.onTaskEvent((event, data) => {
      if (event !== 'miniApp.taskFinished' && event !== 'miniApp.taskFailed') return;
      if (!data || data.executorId !== myId) return;
      if (!AS.getUserSetting('notification', 'enabled', false)) return;
      const ok = event === 'miniApp.taskFinished';
      const meta = data.meta || {};
      AS.sendNotifiction(
        ok ? '生成完成 ✅' : '生成失败 ❌',
        ok
          ? `${meta.modeLabel || meta.mode || '任务'} 已完成`
          : data.error || '请查看详情',
      ).catch(() => {});
    });
    return () => { try { unsubscribe(); } catch {} };
  }, []);

  if (!UI) return null;

  const {
    Button,
    Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle,
  } = UI;

  return (
    <div ref={containerRef} style={styles.root}>
      <div style={styles.toolbar}>
        <span style={styles.resultCount}>
          {filtering ? filtered.length + ' / ' + results.length : '共 ' + results.length} 个结果
        </span>
        <div style={styles.toolbarActions}>
          <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)} style={{ fontSize: '12px' }}>
            ⚙ 设置
          </Button>
          {filtering ? (
            <Button variant="ghost" size="sm" onClick={() => setFilters({})}>重置筛选</Button>
          ) : results.length > 0 && (
            <Button variant="ghost" size="sm" onClick={onClear} style={{ fontSize: '12px' }}>
              清空全部
            </Button>
          )}
        </div>
      </div>

      {results.length > 0 && (
        <ResultFilters results={gallery} filters={filters} onChange={setFilters} UI={UI} />
      )}

      {!results.length && !pending.length && (
        <>
          <div style={styles.emptyRoot}>
            <Empty>
              <EmptyHeader>
                <EmptyTitle style={{ fontSize: '18px' }}>🎨 AI 创作空间</EmptyTitle>
                <EmptyDescription>在左侧填写提示词并点击生成，结果将在此展示</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <div style={styles.emptyHint}>
                  <span>支持 文生图 · 图生图</span>
                  <span style={{ opacity: 0.5, fontSize: '12px' }}>
                    即梦 · AI 图片生成与编辑
                  </span>
                </div>
              </EmptyContent>
            </Empty>
          </div>
        </>
      )}

      {results.length > 0 && (
        <div role="region" aria-label="生成结果" tabIndex={0} style={styles.scrollArea}>
          {filtered.length ? (
            <MasonryGrid items={filtered} colCount={colCount} onImageSize={rememberRatio} onMediaClick={handleMediaClick}
              onUseAsSource={onUseAsSource} onDelete={onDelete} UI={UI} />
          ) : (
            <div style={styles.emptyHint}>没有符合条件的图片</div>
          )}
        </div>
      )}

      {pending.length > 0 && (
        <div style={results.length ? styles.taskTray : styles.taskGrid}>
          <GenerationPlaceholders tasks={pending} retryTask={retryTask} dismissTask={dismissTask}
            columns={results.length ? undefined : colCount}
            Skeleton={UI.Skeleton} />
        </div>
      )}

      <UploadSettingsDialog visibleModels={visibleModels} onModelsChange={onModelsChange}
        creatorName={creatorName} onCreatorChange={onCreatorChange}
        open={!creatorName || settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}

const styles = {
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    width: '100%',
    overflow: 'hidden',
    boxSizing: 'border-box',
  },
  emptyRoot: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    padding: '32px',
  },
  emptyHint: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '8px',
    padding: '20px',
    color: '#888',
    fontSize: '14px',
  },
  /* 瀑布流：横向 Flex 行 */
  masonryRow: {
    display: 'flex',
    gap: `${COLUMN_GAP}px`,
    padding: '0 4px 12px 4px',
    alignItems: 'flex-start',
  },
  /* 每列：纵向 Flex 列 */
  masonryCol: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: `${COLUMN_GAP}px`,
  },
  toolbar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0 4px 8px 4px',
    flexShrink: 0,
  },
  toolbarActions: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  resultCount: {
    fontSize: '13px',
    color: '#888',
  },
  scrollArea: {
    flex: 1,
    minHeight: 0,
    overflowY: 'auto',
    scrollbarGutter: 'stable',
  },
  filters: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 124px), 1fr))',
    gap: 6,
    padding: '0 4px 10px',
    flexShrink: 0,
  },
  metadata: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 4,
    padding: '8px 8px 0',
    fontSize: 11,
    opacity: 0.75,
    overflowWrap: 'anywhere',
  },
  creator: { fontWeight: 600 },
  taskTray: {
    flexShrink: 0,
    maxHeight: '32%',
    overflowY: 'auto',
    borderTop: '1px solid #8884',
  },
  taskGrid: { flex: 1, minHeight: 0, overflowY: 'auto' },
  mediaCard: {
    overflow: 'hidden',
    padding: 0,
    borderRadius: '8px',
    border: '1px solid #e5e7eb',
    transition: 'box-shadow 0.2s',
  },
  mediaCardContent: {
    padding: '0',
    display: 'flex',
    flexDirection: 'column',
  },
  mediaWrapper: {
    position: 'relative',
    cursor: 'pointer',
    overflow: 'hidden',
  },
  mediaPreview: {
    width: '100%',
    display: 'block',
    backgroundColor: '#f9fafb',
    transition: 'transform 0.2s ease',
  },
  mediaPlaceholder: {
    width: '100%',
    height: '220px',
    display: 'block',
  },
  hoverOverlay: {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0)',
    transition: 'background-color 0.2s ease',
    pointerEvents: 'none',
  },
  zoomIcon: {
    fontSize: '24px',
    opacity: 0,
    transform: 'scale(0.8)',
    transition: 'all 0.2s ease',
    filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.5))',
  },
  mediaActions: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '6px 8px',
    gap: '4px',
  },
  mediaPrompt: {
    fontSize: '11px',
    color: '#6b7280',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    flex: 1,
    minWidth: 0,
  },
  moreBtn: {
    flexShrink: 0,
    width: '24px',
    height: '24px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '6px',
    border: 'none',
    background: 'transparent',
    color: '#9ca3af',
    fontSize: '18px',
    lineHeight: 1,
    cursor: 'pointer',
    padding: 0,
  },
};
