import { useMemo, useCallback, useRef, useState, useEffect } from 'react';
import { MODES, RATIO_OPTIONS, parseWorkflowResult } from '../utils/providers';
import useHistory from '../hooks/useHistory';
import useUI from '../hooks/useUI';
import GenerationPlaceholder, { useTileAnimation } from './GenerationPlaceholders';
import BillingStats from './BillingStats';
import SettingsDialog from './SettingsDialog';

const COLUMN_WIDTH = 220;
const COLUMN_GAP = 12;

const FILTERS = [
  ['creatorName', '创作者'],
  ['group', '分组'],
  ['ratio', '比例'],
  ['model', '模型'],
  ['date', '日期'],
];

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

function filterLabel(key, value) {
  if (!value) return key === 'group' ? '未分组' : '未记录';
  return value;
}

function ResultFilters({ options, filters, onChange, disabled, UI }) {
  const { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } = UI;
  return (
    <div style={styles.filters}>
      {FILTERS.map(([key, label]) => (
        <Select disabled={disabled} key={key} aria-label={label} value={filters[key] == null ? 'all' : 'v:' + filters[key]}
          onValueChange={value => onChange({ ...filters, [key]: value === 'all' ? undefined : value.slice(2) })}>
          <SelectTrigger size="sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{'全部' + label}</SelectItem>
            {(options[key] || []).map(value => (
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
  let mediaIndex = 0;
  items.forEach((item, i) => cols[i % colCount].push({ item, originalIndex: item.task ? -1 : mediaIndex++ }));
  return cols;
}

function downloadName(item, extension) {
  const clean = String(item.title || '').trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.(png|jpe?g|webp|gif|avif|mp4|webm|mov)$/i, '');
  let name = Array.from(clean).slice(0, 70).join('').replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = '_' + name;
  if (name && item.batchSize > 1) name += '-' + (item.batchIndex + 1);
  return (name || 'AI-' + (item.id || Date.now())) + '.' + extension;
}

async function fetchMedia(item) {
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
  return { blob, filename: downloadName(item, extension) };
}

async function downloadMedia(item) {
  const { blob, filename } = await fetchMedia(item);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
}

async function downloadImages(ids, progress) {
  const files = [];
  const used = new Set();
  try {
    for (let start = 0; start < ids.length; start += 50) {
      const items = await window.AgentSpaces.invokeService('download_images', { ids: ids.slice(start, start + 50) });
      for (const item of items) {
        progress('下载中 ' + (files.length + 1) + '/' + ids.length);
        const { blob, filename } = await fetchMedia(item);
        let name = filename;
        let n = 2;
        while (used.has(name.toLowerCase())) name = filename.replace(/\.[^.]+$/, '-' + n++ + '$&');
        used.add(name.toLowerCase());
        files.push({ url: URL.createObjectURL(blob), filename: name });
      }
    }
    if (files.length !== ids.length) throw new Error('部分图片已被移除，请重新选择');
    progress('打包中…');
    const now = new Date();
    const pad = value => String(value).padStart(2, '0');
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(pad).join('');
    const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(pad).join('');
    await window.AgentSpaces.downloadZip(files, '生成图片_' + date + '_' + time + '.zip');
  } finally {
    files.forEach(file => URL.revokeObjectURL(file.url));
  }
}

function useSelection(filters, ratios) {
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [confirming, setConfirming] = useState(false);
  const reset = (next = null) => {
    setSelected(next);
    setMessage('');
    setConfirming(false);
  };
  const toggle = id => {
    if (busy) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    reset(next);
  };
  const run = async action => {
    if (busy) return;
    setMessage('');
    setConfirming(false);
    const ids = [...(selected || [])];
    try {
      if (action === 'all') {
        setBusy('选择中…');
        const matches = await window.AgentSpaces.invokeService('select_images', { filters, ratios });
        reset(new Set(matches));
      } else if (action === 'download') {
        setBusy('准备下载…');
        await downloadImages(ids, setBusy);
      } else if (action === 'delete') {
        setBusy('删除中…');
        await window.AgentSpaces.invokeService('remove_images', { ids, filters, ratios });
        reset();
      }
    } catch (e) {
      setMessage(e.message || '操作失败，请重试');
    } finally {
      setBusy('');
    }
  };
  return { selected, toggle, reset, busy, message, run, confirming, setConfirming };
}

/** 单个媒体卡片（懒加载：进入视口后才挂载真实资源，避免一次性请求全部图片/视频） */
function MediaCard({ item, index, onImageSize, onMediaClick, onUseAsSource, onDelete, retryTask, dismissTask, selection, UI }) {
  const {
    Card, CardContent, Skeleton, Badge,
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
  const { task } = item;
  const aspectRatio = (task || item.batchId) && item.ratio?.replace(':', '/');
  const previewStyle = aspectRatio ? { ...styles.mediaPreview, height: '100%', objectFit: 'contain' } : styles.mediaPreview;
  const selectable = selection.selected && !task && !isVideo;
  const checked = selectable && selection.selected.has(item.id);
  const caption = item.title || item.prompt;

  return (
    <Card style={styles.mediaCard}>
      <CardContent style={styles.mediaCardContent}>
        <div
          ref={wrapRef}
          style={{ ...styles.mediaWrapper, aspectRatio, cursor: task ? 'default' : 'pointer' }}
          onClick={task ? undefined : () => selectable ? selection.toggle(item.id) : onMediaClick(index)}
          title={task ? task.error : selectable ? '切换选择' : '点击查看大图'}
        >
          {task ? (
            <GenerationPlaceholder task={task} Skeleton={Skeleton} retryTask={retryTask} dismissTask={dismissTask} />
          ) : !visible ? (
            <Skeleton style={aspectRatio ? previewStyle : styles.mediaPlaceholder} />
          ) : isVideo ? (
            <video
              src={item.url}
              preload="metadata"
              style={previewStyle}
              onError={(e) => { e.target.style.background = '#1a1a2e'; }}
            />
          ) : (
            <img
              src={item.url}
              alt={item.prompt || ''}
              loading="lazy"
              onLoad={item.ratio ? undefined : e => {
                const { naturalWidth, naturalHeight } = e.currentTarget;
                if (naturalWidth && naturalHeight) onImageSize(item.id, imageRatio(naturalWidth, naturalHeight));
              }}
              style={previewStyle}
              onError={(e) => {
                e.target.alt = '加载失败';
                e.target.style.background = '#f5f5f5';
              }}
            />
          )}
          {selectable && (
            <input type="checkbox" aria-label={'选择 ' + (caption || item.id)} checked={checked}
              disabled={!!selection.busy} onClick={e => e.stopPropagation()} onChange={() => selection.toggle(item.id)}
              style={styles.checkbox} />
          )}
          {checked && <div style={styles.selectedBorder} />}
          {!task && !selectable && <div style={styles.hoverOverlay}>
            <span style={styles.zoomIcon}>🔍</span>
          </div>}
        </div>
        <div style={styles.metadata} title={item.createdAt}>
          {item.group && <Badge variant="secondary" title={item.group} style={{ maxWidth: '100%', fontSize: 11 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.group}</span>
          </Badge>}
          <span style={styles.creator}>{item.creatorName || '未记录'}</span>
          <span>{[filterLabel('model', item.model), item.ratio, item.date].filter(Boolean).join(' · ')}</span>
        </div>
        <div style={styles.mediaActions}>
          {downloading ? <span style={styles.mediaPrompt}>下载中…</span> : caption && (
            <span style={styles.mediaPrompt} title={item.prompt}>
              {caption.length > 30 ? caption.slice(0, 30) + '...' : caption}
            </span>
          )}
          {task || selectable ? <span style={{ height: 24 }} /> : <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" style={styles.moreBtn} title="更多操作">
                ⋮
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" style={{ minWidth: '140px' }}>
              <DropdownMenuItem disabled={downloading} onClick={handleDownload}>
                下载
              </DropdownMenuItem>
              {MODES.some((m) => m.id === item.mode) && (
                <DropdownMenuItem onClick={() => onUseAsSource(item, item.mode)}>
                  重新生成
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => onDelete?.(item.id)} style={{ color: '#dc2626' }}>
                删除
              </DropdownMenuItem>
              {item.type === 'image' && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => onUseAsSource(item, 'image_to_image')}>
                    图生图
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
        {downloadError && <div role="alert" style={{ padding: '0 8px 8px', fontSize: 12 }}>{downloadError}</div>}
      </CardContent>
    </Card>
  );
}

/** 瀑布流布局：Flex 行包含 N 个纵向列 */
function MasonryGrid({ items, colCount, onImageSize, onMediaClick, onUseAsSource, onDelete, retryTask, dismissTask, selection, UI }) {
  const grid = useRef(null);
  useTileAnimation(grid, items.some(item => item.task && item.task.status !== 'failed'));
  const columns = useMemo(() => distributeToColumns(items, colCount), [items, colCount]);

  return (
    <div ref={grid} style={styles.masonryRow}>
      {columns.map((col, ci) => (
        <div key={ci} style={styles.masonryCol}>
          {col.map(({ item, originalIndex }) => (
            <MediaCard
              key={item.id}
              item={item}
              selection={selection}
              index={originalIndex}
              retryTask={retryTask}
              dismissTask={dismissTask}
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

export default function RightPanel({ modelsByMode, refreshModels, modelError, creatorName, onCreatorChange, taskQueue, retryTask, dismissTask, onClear, onDelete, onUseAsSource, visibleModels, onModelsChange }) {
  const UI = useUI();
  const containerRef = useRef(null);
  const colCount = useColumnCount(containerRef);
  const { gallery, total, matched, options, filters, setFilters, ratios, rememberRatio,
    scroll, end, more, loading, error, retry } = useHistory(creatorName);
  const selection = useSelection(filters, ratios);
  const { selected, busy, confirming, setConfirming } = selection;
  const changeFilters = next => {
    if (busy) return;
    selection.reset();
    setFilters(next);
  };
  const filtering = FILTERS.some(([key]) => filters[key] != null);
  const tiles = useMemo(() => {
    // 保存回执和历史广播可能先后到达，同一批次只显示一次。
    const batches = new Set(gallery.map(item => item.batchId));
    const urls = new Set(gallery.map(item => item.url));
    const slots = taskQueue.flatMap(task => {
      if (filters.creatorName != null && (task.creatorName || '') !== filters.creatorName) return [];
      if (filters.group != null && (task.group || '') !== filters.group) return [];
      const batchId = task.batchId || task.id;
      if (batches.has(batchId) || task.outputUrls?.some(url => urls.has(url))) return [];
      return Array.from({ length: task.count || 1 }, (_, index) => ({
        id: batchId + '-' + index, task, submittedAt: task.submittedAt,
        title: task.title, group: task.group, prompt: task.prompt, creatorName: task.creatorName,
        model: task.model, ratio: task.ratio,
      }));
    });
    return [...slots, ...gallery].sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
  }, [taskQueue, gallery, filters.creatorName, filters.group]);
  const hasContent = total > 0 || tiles.length > 0 || filtering || loading || !!error;

  const [settingsOpen, setSettingsOpen] = useState(false);

  const handleMediaClick = useCallback((index) => {
    const openFn = window.AgentSpacesUI?.openMediaGallery;
    if (!openFn) {
      console.warn('openMediaGallery 不可用');
      return;
    }
    const items = gallery.map((item) => ({
      src: item.url,
      type: item.type === 'video' ? 'video' : 'image',
      alt: item.prompt || '',
    }));
    openFn(items, index);
  }, [gallery]);

  // 任务完成/失败时发送桌面通知（仅自己发起的任务 + 通知开关开启时）
  useEffect(() => {
    const AS = window.AgentSpaces;
    if (!AS?.onTaskEvent || !AS?.sendNotifiction || !AS?.getUserSetting) return;
    const myId = AS.getExecutorId?.() || '';
    const unsubscribe = AS.onTaskEvent((event, data) => {
      if (event !== 'miniApp.taskFinished' && event !== 'miniApp.taskFailed') return;
      if (!data || data.executorId !== myId) return;
      if (!AS.getUserSetting('notification', 'enabled', false)) return;
      const failure = event === 'miniApp.taskFinished' ? parseWorkflowResult(data.result).error : data.error || '生成失败';
      const ok = !failure;
      const meta = data.meta || {};
      AS.sendNotifiction(
        ok ? '生成完成 ✅' : '生成失败 ❌',
        ok
          ? `${meta.modeLabel || meta.mode || '任务'} 已完成`
          : String(failure),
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
          {filtering ? matched + ' / ' + total : '共 ' + total} 个结果
        </span>
        <div style={styles.toolbarActions}>
          <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)} style={{ fontSize: '12px' }}>
            设置
          </Button>
          {(total > 0 || selected) && <Button variant="ghost" size="sm" disabled={!!busy}
            onClick={() => selection.reset(selected ? null : new Set())}>{selected ? '退出多选' : '多选'}</Button>}
        </div>
      </div>

      {creatorName && <BillingStats key={creatorName} creatorName={creatorName} />}

      {hasContent && (
        <ResultFilters options={options} filters={filters} disabled={!!busy} onChange={changeFilters} UI={UI} />
      )}

      {selected && (
        <div style={styles.batchBar}>
          <span aria-live="polite">{busy || ('已选 ' + selected.size + ' 张')}</span>
          {confirming ? (
            <>
              <Button size="sm" variant="destructive" onClick={() => selection.run('delete')}>确认删除 {selected.size} 张</Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>取消</Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => selection.run('all')}>全选</Button>
              <Button size="sm" variant="ghost" disabled={!!busy || !selected.size} onClick={() => selection.reset(new Set())}>取消选择</Button>
              <Button size="sm" disabled={!!busy || !selected.size} onClick={() => selection.run('download')}>批量下载</Button>
              <Button size="sm" variant="destructive" disabled={!!busy || !selected.size} onClick={() => setConfirming(true)}>批量删除</Button>
            </>
          )}
          {selection.message && <span role="alert">{selection.message}</span>}
        </div>
      )}

      {!hasContent && (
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

      {hasContent && (
        <div ref={scroll} role="region" aria-label="生成结果" tabIndex={0} style={styles.scrollArea}>
          {tiles.length ? (
            <MasonryGrid selection={selection} items={tiles} retryTask={retryTask} dismissTask={dismissTask} colCount={colCount} onImageSize={rememberRatio} onMediaClick={handleMediaClick}
              onUseAsSource={onUseAsSource} onDelete={onDelete} UI={UI} />
          ) : !loading && !error && (
            <div style={styles.emptyHint}>没有符合条件的图片</div>
          )}
          {error && <div role="alert">{error} <Button size="sm" onClick={retry}>重试</Button></div>}
          {(loading || more) && !error && <div ref={end} style={styles.emptyHint}>{loading ? '加载中…' : '滚动加载更多'}</div>}
        </div>
      )}

      <SettingsDialog modelsByMode={modelsByMode} refreshModels={refreshModels} modelError={modelError}
        visibleModels={visibleModels} onModelsChange={onModelsChange}
        creatorName={creatorName} onCreatorChange={name => {
          if (name !== creatorName) changeFilters({ ...filters, creatorName: name });
          onCreatorChange(name);
        }}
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
  checkbox: {
    position: 'absolute', top: 8, left: 8, width: 20, height: 20, cursor: 'pointer',
    margin: 0, accentColor: '#2563eb', boxShadow: '0 1px 5px #0003',
  },
  selectedBorder: {
    position: 'absolute', inset: 0, pointerEvents: 'none', boxShadow: 'inset 0 0 0 3px #2563eb',
  },
  batchBar: {
    display: 'flex', alignItems: 'center', gap: 6, padding: '0 4px 10px', flexWrap: 'wrap', fontSize: 12,
  },
  toolbar: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '0 4px 8px 4px',
    flexShrink: 0,
  },
  toolbarActions: {
    display: 'flex',
    flexWrap: 'wrap',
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
