import { useMemo, useCallback, useRef, useState, useEffect } from 'react';
import { MODES, PROVIDERS } from '../utils/providers';
import useUI from '../hooks/useUI';
import GenerationPlaceholders from './GenerationPlaceholders';
import UploadSettingsDialog from './UploadSettingsDialog';

const COLUMN_WIDTH = 220;
const COLUMN_GAP = 12;

// 已下线的模式/提供商（历史记录中可能仍存在，仅用于展示标签）
const LEGACY_MODE_LABELS = {
  image_to_video: '图生视频',
  image_outpainting: '扩图',
  video_editing: '视频编辑',
  video_retalk: '数字人',
};
const LEGACY_PROVIDER_LABELS = { minimax: 'MiniMax', openai: 'OpenAI' };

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

/**
 * 将结果按日期+模式+提供商分组
 */
function groupResults(results) {
  const modeLabel = (id) => MODES.find((m) => m.id === id)?.label || LEGACY_MODE_LABELS[id] || id;
  const providerLabel = (id) => PROVIDERS.find((p) => p.id === id)?.name || LEGACY_PROVIDER_LABELS[id] || id;

  const map = new Map();
  for (const item of results) {
    const date = item.createdAt?.split(' ')[0] || '未知日期';
    const key = `${date}|${item.mode}|${item.provider}`;

    if (!map.has(key)) {
      map.set(key, {
        key,
        date,
        mode: item.mode,
        modeLabel: modeLabel(item.mode),
        provider: item.provider,
        providerLabel: providerLabel(item.provider),
        items: [],
        prompts: [],
      });
    }
    const group = map.get(key);
    group.items.push(item);
    if (item.prompt && !group.prompts.includes(item.prompt)) {
      group.prompts.push(item.prompt);
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const timeA = a.items[0]?.createdAt || '';
    const timeB = b.items[0]?.createdAt || '';
    return timeB.localeCompare(timeA);
  });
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
function MediaCard({ item, group, index, onMediaClick, onUseAsSource, onDelete, UI }) {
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
          onClick={() => onMediaClick(group, index)}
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
function MasonryGrid({ items, colCount, group, onMediaClick, onUseAsSource, onDelete, UI }) {
  const columns = useMemo(() => distributeToColumns(items, colCount), [items, colCount]);

  return (
    <div style={styles.masonryRow}>
      {columns.map((col, ci) => (
        <div key={ci} style={styles.masonryCol}>
          {col.map(({ item, originalIndex }) => (
            <MediaCard
              key={item.id}
              item={item}
              group={group}
              index={originalIndex}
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

export default function RightPanel({ results, taskQueue, retryTask, dismissTask, onClear, onDelete, onUseAsSource, visibleModels, onModelsChange }) {
  const UI = useUI();
  const containerRef = useRef(null);
  const colCount = useColumnCount(containerRef);
  const pending = taskQueue.filter((task) => task.status === 'running' || task.status === 'failed');
  const hasContent = results.length > 0 || pending.length > 0;
  const groups = useMemo(() => groupResults(results), [results]);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const handleMediaClick = useCallback((group, index) => {
    const openFn = window.AgentSpacesUI?.openMediaGallery;
    if (!openFn) {
      console.warn('openMediaGallery 不可用');
      return;
    }
    const items = group.items.map((item) => ({
      src: item.url,
      type: item.type === 'video' ? 'video' : 'image',
      alt: item.prompt || '',
    }));
    openFn(items, index);
  }, []);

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
    Button, Badge, ScrollArea,
    Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle,
  } = UI;

  return (
    <div ref={containerRef} style={styles.root}>
      <div style={styles.toolbar}>
        <span style={styles.resultCount}>
          共 {results.length} 个结果
        </span>
        <div style={styles.toolbarActions}>
          <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)} style={{ fontSize: '12px' }}>
            ⚙ 设置
          </Button>
          {results.length > 0 && (
            <Button variant="ghost" size="sm" onClick={onClear} style={{ fontSize: '12px' }}>
              清空全部
            </Button>
          )}
        </div>
      </div>

      {/* ====== 空状态 ====== */}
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

      {/* ====== 分组平铺展示 ====== */}
      {hasContent && (
        <>
          <ScrollArea style={styles.scrollArea}>
            <div style={styles.accordion}>
              {pending.length > 0 && (
                <GenerationPlaceholders tasks={pending} retryTask={retryTask} dismissTask={dismissTask} columns={colCount} Skeleton={UI.Skeleton} />
              )}
              {groups.map((group) => (
                <div key={group.key} style={styles.accordionItem}>
                  <div style={styles.trigger}>
                    <div style={styles.triggerContent}>
                      <div style={styles.triggerLeft}>
                        <span style={styles.dateText}>{group.date}</span>
                      </div>
                      <span style={styles.countBadge}>{group.items.length} 张</span>
                    </div>
                  </div>
                  <div style={styles.accordionContent}>
                    <MasonryGrid
                      items={group.items}
                      colCount={colCount}
                      group={group}
                      onMediaClick={handleMediaClick}
                      onUseAsSource={onUseAsSource}
                      onDelete={onDelete}
                      UI={UI}
                    />
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        </>
      )}

      <UploadSettingsDialog visibleModels={visibleModels} onModelsChange={onModelsChange} open={settingsOpen} onOpenChange={setSettingsOpen} />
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
  },
  accordion: {
    width: '100%',
  },
  accordionItem: {
    borderBottom: '1px solid #f0f0f0',
  },
  trigger: {
    padding: '10px 4px',
    width: '100%',
    textAlign: 'left',
  },
  triggerContent: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    paddingRight: '8px',
  },
  triggerLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  dateText: {
    fontSize: '13px',
    fontWeight: 600,
    color: '#374151',
  },
  countBadge: {
    fontSize: '12px',
    color: '#9ca3af',
    backgroundColor: '#f3f4f6',
    padding: '2px 8px',
    borderRadius: '10px',
  },
  promptLine: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    marginTop: '4px',
    paddingRight: '8px',
    minWidth: 0,
  },
  promptLabel: {
    fontSize: '11px',
    color: '#9ca3af',
    backgroundColor: '#f3f4f6',
    padding: '1px 6px',
    borderRadius: '4px',
    flexShrink: 0,
  },
  promptText: {
    fontSize: '12px',
    color: '#4b5563',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    minWidth: 0,
    flex: 1,
  },
  accordionContent: {
    padding: '0 4px 12px 4px',
  },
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
