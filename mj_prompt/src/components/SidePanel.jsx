// 右侧面板：最终提示词预览 + 一键复制 + 历史/收藏/媒体列表
// 媒体 tab：历史参考图网格（双击看大图；hover 右下角菜单选择应用用途）
import { summarizeForm, USE_OPTIONS, splitArgSegments } from '../utils/params';
import { hashUrl } from '../utils/upload';

const {
  Button, Badge, Tabs, TabsList, TabsTrigger, TabsContent,
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, Masonry, openMediaGallery,
  Copy, Check, Star, Trash2, RotateCcw, History, Loader2, ChevronDown, CornerDownLeft, Plus, Images,
} = window.AgentSpacesUI;

function fmtTime(t) {
  if (!t) return '';
  try { return new Date(t).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}

// 参数详情表的字段中文名（仅展示非默认值）
const FIELD_LABELS = [
  ['prompt', '提示词主体'],
  ['ar', '宽高比 --ar'], ['stylize', '风格化 --s'], ['raw', '原生模式 --raw'],
  ['chaos', '多样性 --c'], ['weird', '怪异度 --w'], ['no', '排除元素 --no'], ['seed', '种子 --seed'],
  ['tile', '无缝平铺 --tile'], ['quality', '画质'], ['exp', '实验美学 --exp'], ['version', '模型版本'],
  ['srefManual', '手动风格参考'], ['sw', '风格权重 --sw'], ['sv', '风格算法 --sv'], ['iw', '图片权重 --iw'],
  ['profile', '个性化 --p'], ['repeat', '重复次数 --r'], ['draft', '草稿模式 --draft'],
  ['speed', '速度模式'], ['stealth', '隐身模式 --stealth'],
];

function detailRows(entry) {
  const f = entry?.form || {};
  const rows = [];
  for (const [key, label] of FIELD_LABELS) {
    const v = f[key];
    if (v === '' || v == null || v === false) continue;
    rows.push([key, label, String(v)]);
  }
  const styles = Array.isArray(f.styles) ? f.styles : [];
  if (styles.length) rows.push(['styles', '风格预设', styles.map((s) => s?.name).filter(Boolean).join('、')]);
  const vars = f.vars && typeof f.vars === 'object' ? f.vars : {};
  const varKeys = Object.keys(vars).filter((k) => String(vars[k] ?? '').trim());
  if (varKeys.length) rows.push(['vars', '模板变量', varKeys.map((k) => `{${k}} = ${vars[k]}`).join('；')]);
  const refs = Array.isArray(entry?.references) ? entry.references : [];
  if (refs.length) {
    const byUse = { image: 0, sref: 0, edit: 0 };
    for (const r of refs) if (r?.use && byUse[r.use] != null) byUse[r.use] += 1;
    const parts = Object.entries(byUse).filter(([, n]) => n > 0).map(([u, n]) => `${u}×${n}`);
    if (parts.length) rows.push(['references', '参考图', parts.join('、')]);
  }
  return rows;
}

// 历史详情对话框：左=完整提示词（可选中复制），右=参数明细（hover 单项应用）；底部复制/应用
function HistDetailDialog({ entry, onClose, onCopy, onApply, onApplyField }) {
  if (!entry) return null;
  const rows = detailRows(entry);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-2xl mjp-hist-dialog">
        <DialogHeader>
          <DialogTitle>参数详情</DialogTitle>
          <span className="mjp-hist-dlg-time">{fmtTime(entry.createdAt)} 生成</span>
        </DialogHeader>
        <div className="mjp-hist-cols">
          <div className="mjp-hist-col">
            <div className="mjp-hist-col-title">提示词</div>
            <pre className="mjp-hist-full">{entry.prompt}</pre>
          </div>
          <div className="mjp-hist-col">
            <div className="mjp-hist-col-title">参数明细</div>
            {rows.length ? (
              <div className="mjp-detail-table">
                {rows.map(([key, label, value]) => (
                  <div key={label} className="mjp-detail-row">
                    <span className="mjp-detail-k">{label}</span>
                    <span className="mjp-detail-v" title={value}>{value}</span>
                    <button
                      type="button"
                      className="mjp-detail-apply"
                      title={`应用「${label}」到当前表单`}
                      onClick={() => onApplyField(entry, key, label)}
                    >
                      <CornerDownLeft size={12} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mjp-empty">无附加参数（仅提示词主体）。</div>
            )}
          </div>
        </div>
        <DialogFooter className="mjp-hist-dlg-foot">
          <Button size="sm" variant="outline" onClick={() => onCopy(entry)}>
            <Copy size={13} /> 复制提示词
          </Button>
          <Button size="sm" onClick={() => { onApply(entry); onClose(); }}>
            <RotateCcw size={13} /> 应用到表单
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// 从历史条目收集参考图（按 URL 去重，最新在前；thumb=入库时生成的服务端缩略图）
function collectMedia(history) {
  const seen = new Set();
  const out = [];
  for (const e of history) {
    const refs = Array.isArray(e.references) ? e.references : [];
    for (const r of refs) {
      const url = r?.publicUrl || r?.httpPath || '';
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push({
        id: `m-${out.length}-${url}`, url, use: r.use || 'sref', name: r?.name || '', at: e.createdAt,
        thumb: r?.thumbHttpPath || '',
      });
    }
  }
  return out;
}

// 媒体瀑布流（宿主 Masonry）：异步探测真实宽高比 → 按原比例排布不裁切；
// 网格展示缩略图（历史自带 thumb，存量条目懒生成服务端缩略图并缓存于内存），
// 双击唤起宿主全屏画廊（原图：缩放/下载/缩略图条/左右切换）；hover ⊕ → 应用到参考图
function MediaGrid({ history, onAddReference, onRemoveMedia, onClearMedia }) {
  const AS = window.AgentSpaces;
  const items = React.useMemo(() => collectMedia(history), [history]);
  const [aspects, setAspects] = React.useState({});
  // 存量历史无 thumb 的条目：会话内懒生成的缩略图 URL 缓存（原图 URL → 缩略图 URL）
  const [thumbCache, setThumbCache] = React.useState({});
  const [menuFor, setMenuFor] = React.useState(null);
  const [mediaClearConfirm, setMediaClearConfirm] = React.useState(false);
  const scrollRef = React.useRef(null);

  // 懒生成缩略图（sharp fit:inside 保持比例；target 按 URL 哈希覆盖写，不累积垃圾文件）
  React.useEffect(() => {
    let alive = true;
    for (const m of items) {
      if (m.thumb || thumbCache[m.url]) continue;
      if (typeof AS?.generateThumbnail !== 'function') break;
      const hash = hashUrl(m.url);
      AS.generateThumbnail({ url: m.url, target: `thumbs/mj-${hash}.jpg`, width: 320, fit: 'inside' })
        .then((t) => {
          if (alive && t?.httpUrl) setThumbCache((prev) => ({ ...prev, [m.url]: t.httpUrl }));
        })
        .catch(() => { /* 生成失败继续用原图 */ });
    }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // 展示地址：缩略图优先（大幅省流量），画廊大图仍用原图
  const displayUrlOf = (m) => thumbCache[m.url] || m.thumb || m.url;

  // 探测每张图的自然尺寸，更新 Masonry 的 aspect 占位（先 1:1 兜底，探测完成后重排）
  React.useEffect(() => {
    let alive = true;
    for (const m of items) {
      const src = displayUrlOf(m);
      if (aspects[src]) continue;
      const img = new Image();
      img.onload = () => {
        if (alive && img.naturalWidth && img.naturalHeight) {
          const ratio = `${img.naturalWidth}:${img.naturalHeight}`;
          setAspects((prev) => (prev[src] === ratio ? prev : { ...prev, [src]: ratio }));
        }
      };
      img.src = src;
    }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, thumbCache]);

  // 双击 → 全屏画廊打开整个媒体库（原图，从当前图开始，可左右切换）
  const openGallery = (m) => {
    const idx = items.findIndex((x) => x.id === m.id);
    openMediaGallery(
      items.map((x) => ({ src: x.url, thumb: displayUrlOf(x), alt: x.name || '', fileName: x.name || undefined })),
      Math.max(0, idx),
    );
  };

  const renderCard = React.useCallback((m) => {
    return (
      <div
        className={`mjp-media-item${menuFor === m.id ? ' is-menu' : ''}`}
        title={`${m.name || '图片'}（双击全屏查看）`}
        onDoubleClick={() => openGallery(m)}
      >
        <img src={displayUrlOf(m)} alt={m.name || ''} loading="lazy" />
        <button
          type="button"
          className="mjp-media-del"
          title="从历史中删除这张图"
          onClick={(ev) => { ev.stopPropagation(); onRemoveMedia(m); }}
        >
          <Trash2 size={11} />
        </button>
        <button
          type="button"
          className="mjp-media-act"
          title="应用到参考图"
          onClick={(ev) => { ev.stopPropagation(); setMenuFor(menuFor === m.id ? null : m.id); }}
        >
          <Plus size={13} />
        </button>
        {menuFor === m.id && (
          <React.Fragment>
            <div className="mjp-media-mask" onClick={() => setMenuFor(null)} />
            <div className="mjp-media-menu">
              <div className="mjp-media-menu-title">应用到</div>
              {USE_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  className={`mjp-media-opt${m.use === o.value ? ' is-cur' : ''}`}
                  onClick={() => { setMenuFor(null); onAddReference(m, o.value); }}
                >
                  {o.label}
                  {m.use === o.value ? <span className="mjp-media-cur">上次</span> : null}
                </button>
              ))}
            </div>
          </React.Fragment>
        )}
      </div>
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuFor, onAddReference, onRemoveMedia, items, thumbCache]);

  if (!items.length) {
    return <div className="mjp-empty">暂无历史图片。上传参考图并复制提示词后，图片会记录在这里。</div>;
  }
  return (
    <div className="mjp-media-wrap">
      <div className="mjp-media-bar">
        <span className="mjp-media-count">{items.length} 张 · 双击放大 · ⊕ 应用到参考图</span>
        <button
          type="button"
          className="mjp-media-clear"
          onClick={() => {
            if (mediaClearConfirm) { setMediaClearConfirm(false); onClearMedia(); }
            else { setMediaClearConfirm(true); setTimeout(() => setMediaClearConfirm(false), 2500); }
          }}
          onMouseLeave={() => setMediaClearConfirm(false)}
        >
          {mediaClearConfirm ? '确认清空全部媒体？' : '清空媒体'}
        </button>
      </div>
      <div className="mjp-media-scroll" ref={scrollRef}>
        <Masonry
          data={items}
          renderItem={renderCard}
          getKey={(m) => m.id}
          getMeta={(m) => ({ aspect: aspects[displayUrlOf(m)] || '1:1', lazy: true })}
          columns={{ base: 2, sm: 3, md: 3, lg: 3, xl: 3 }}
          gap={8}
          enterAnimation={false}
          exitAnimation={false}
          layoutTransition={false}
          scrollContainerRef={scrollRef}
        />
      </div>
    </div>
  );
}

function HistoryItem({ entry, onApply, onToggleFavorite, onRemove, onCopy, onShowDetail }) {  const chips = summarizeForm(entry.form);
  return (
    <div className="mjp-hist-item">
      <div className="mjp-hist-main">
        <div className="mjp-hist-prompt" title="点击查看参数详情" onClick={() => onShowDetail(entry)}>{entry.prompt}</div>
        <div className="mjp-hist-chips">
          {chips.slice(0, 6).map((c) => <Badge key={c} variant="secondary" className="mjp-chip-badge">{c}</Badge>)}
          {chips.length > 6 ? <span className="mjp-muted">+{chips.length - 6}</span> : null}
        </div>
        <div className="mjp-hist-foot">
          <div className="mjp-hist-actions">
            <button type="button" className="mjp-icon-btn" title="复制提示词" onClick={() => onCopy(entry)}>
              <Copy size={13} />
            </button>
            <button type="button" className="mjp-icon-btn" title="应用到表单" onClick={() => onApply(entry)}>
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              className={`mjp-icon-btn${entry.favorite ? ' is-fav' : ''}`}
              title={entry.favorite ? '取消收藏' : '收藏'}
              onClick={() => onToggleFavorite(entry.id)}
            >
              <Star size={13} fill={entry.favorite ? 'currentColor' : 'none'} />
            </button>
            <button type="button" className="mjp-icon-btn" title="删除" onClick={() => onRemove(entry.id)}>
              <Trash2 size={13} />
            </button>
          </div>
          <span className="mjp-hist-time">{fmtTime(entry.createdAt)}</span>
        </div>
      </div>
    </div>
  );
}

export default function SidePanel({
  prompt, history, onCopyMain, onCopy, onApply, onApplyField, onToggleFavorite, onRemove, onClear, copyState,
  copyMode = 'plain', onChooseCopyMode = () => {}, onAddReference, onRemoveMedia, onClearMedia,
}) {
  const [confirmingClear, setConfirmingClear] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [detail, setDetail] = React.useState(null);
  const favorites = history.filter((x) => x.favorite);
  const copying = copyState === 'pending';

  return (
    <div className="mjp-side">
      <div className="mjp-preview-card">
        <div className="mjp-preview-head">
          <span className="mjp-preview-title">最终提示词</span>
          <div className="mjp-copy-group" data-open={menuOpen ? '1' : undefined}>
            <Button
              size="sm"
              className="mjp-copy-btn"
              disabled={!prompt || copying}
              onClick={() => onCopyMain()}
            >
              {copyState === 'done' ? <Check size={14} /> : copying ? <Loader2 size={14} className="mjp-spin" /> : <Copy size={14} />}
              {copyState === 'done' ? '已复制' : copying ? '复制中…' : copyMode === 'mj' ? '复制 MJ 指令' : '一键复制'}
            </Button>
            <button
              type="button"
              className="mjp-copy-dd"
              title="选择复制格式"
              disabled={!prompt || copying}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <ChevronDown size={13} />
            </button>
            {menuOpen && (
              <React.Fragment>
                <div className="mjp-copy-mask" onClick={() => setMenuOpen(false)} />
                <div className="mjp-copy-pop">
                  <button type="button" className={`mjp-copy-opt${copyMode === 'plain' ? ' is-on' : ''}`}
                    onClick={() => { setMenuOpen(false); onChooseCopyMode('plain'); }}>
                    <span className="mjp-copy-opt-name">纯文本</span>
                    <span className="mjp-copy-opt-desc">仅提示词本体</span>
                  </button>
                  <button type="button" className={`mjp-copy-opt${copyMode === 'mj' ? ' is-on' : ''}`}
                    onClick={() => { setMenuOpen(false); onChooseCopyMode('mj'); }}>
                    <span className="mjp-copy-opt-name">MJ 指令</span>
                    <span className="mjp-copy-opt-desc">前缀 /imagine prompt:</span>
                  </button>
                </div>
              </React.Fragment>
            )}
          </div>
        </div>
        <pre className="mjp-preview">{(() => {
          if (!prompt) return '（填写左侧表单后在此预览）';
          // 按参数类别分色高亮：模型/构图/风格/参考/技术 各一色
          return splitArgSegments(prompt).map((s, i) =>
            s.cls ? <span key={i} className={`mjp-arg mjp-${s.cls}`}>{s.text}</span> : <span key={i}>{s.text}</span>
          );
        })()}</pre>
      </div>

      <Tabs defaultValue="history" className="mjp-tabs">
        <div className="mjp-tabs-row">
          <TabsList>
            <TabsTrigger value="history"><History size={13} /> 历史 ({history.length})</TabsTrigger>
            <TabsTrigger value="favorites"><Star size={13} /> 收藏 ({favorites.length})</TabsTrigger>
            <TabsTrigger value="media"><Images size={13} /> 媒体</TabsTrigger>
          </TabsList>
          <div />
        </div>

        <TabsContent value="history" className="mjp-tab-content">
          {history.length ? (
            <>
              <div className="mjp-hist-toolbar">
                <span className="mjp-muted">按提示词去重，最新在前</span>
                <button
                  type="button"
                  className="mjp-icon-btn"
                  title={confirmingClear ? '再点一次确认清空' : '清空历史'}
                  onClick={() => {
                    if (confirmingClear) { setConfirmingClear(false); onClear(); } else setConfirmingClear(true);
                  }}
                  onMouseLeave={() => setConfirmingClear(false)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
              {history.map((e) => (
                <HistoryItem key={e.id} entry={e} onApply={onApply}
                  onToggleFavorite={onToggleFavorite} onRemove={onRemove} onCopy={onCopy} onShowDetail={setDetail} />
              ))}
            </>
          ) : (
            <div className="mjp-empty">暂无复制历史。点击「一键复制」后自动记录，含完整参数与参考图。</div>
          )}
        </TabsContent>

        <TabsContent value="favorites" className="mjp-tab-content">
          {favorites.length ? favorites.map((e) => (
            <HistoryItem key={e.id} entry={e} onApply={onApply}
              onToggleFavorite={onToggleFavorite} onRemove={onRemove} onCopy={onCopy} onShowDetail={setDetail} />
          )) : (
            <div className="mjp-empty">暂无收藏。点击历史条目底部的 ★ 即可收藏常用提示词。</div>
          )}
        </TabsContent>

        <TabsContent value="media" className="mjp-tab-content">
          <MediaGrid history={history} onAddReference={onAddReference} onRemoveMedia={onRemoveMedia} onClearMedia={onClearMedia} />
        </TabsContent>
      </Tabs>

      <HistDetailDialog entry={detail} onClose={() => setDetail(null)} onCopy={onCopy} onApply={onApply}
        onApplyField={onApplyField} />
    </div>
  );
}
