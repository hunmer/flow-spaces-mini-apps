// 右侧面板：最终提示词预览 + 一键复制 + 历史/收藏列表（应用回表单、收藏、删除）
import { summarizeForm } from '../utils/params';

const {
  Button, Badge, Tabs, TabsList, TabsTrigger, TabsContent,
  Copy, Check, Star, Trash2, RotateCcw, History, Loader2, ChevronDown,
} = window.AgentSpacesUI;

function fmtTime(t) {
  if (!t) return '';
  try { return new Date(t).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}

function HistoryItem({ entry, onApply, onToggleFavorite, onRemove, onCopy }) {
  const chips = summarizeForm(entry.form);
  return (
    <div className="mjp-hist-item">
      <div className="mjp-hist-main">
        <div className="mjp-hist-prompt" title={entry.prompt} onClick={() => onCopy(entry)}>{entry.prompt}</div>
        <div className="mjp-hist-chips">
          {chips.slice(0, 6).map((c) => <Badge key={c} variant="secondary" className="mjp-chip-badge">{c}</Badge>)}
          {chips.length > 6 ? <span className="mjp-muted">+{chips.length - 6}</span> : null}
          <span className="mjp-hist-time">{fmtTime(entry.createdAt)}</span>
        </div>
      </div>
      <div className="mjp-hist-actions">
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
    </div>
  );
}

export default function SidePanel({
  prompt, history, onCopyMain, onCopy, onApply, onToggleFavorite, onRemove, onClear, copyState,
  copyMode = 'plain', onChooseCopyMode = () => {},
}) {
  const [confirmingClear, setConfirmingClear] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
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
        <pre className="mjp-preview">{prompt || '（填写左侧表单后在此预览）'}</pre>
      </div>

      <Tabs defaultValue="history" className="mjp-tabs">
        <div className="mjp-tabs-row">
          <TabsList>
            <TabsTrigger value="history"><History size={13} /> 历史 ({history.length})</TabsTrigger>
            <TabsTrigger value="favorites"><Star size={13} /> 收藏 ({favorites.length})</TabsTrigger>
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
                  onToggleFavorite={onToggleFavorite} onRemove={onRemove} onCopy={onCopy} />
              ))}
            </>
          ) : (
            <div className="mjp-empty">暂无复制历史。点击「一键复制」后自动记录，含完整参数与参考图。</div>
          )}
        </TabsContent>

        <TabsContent value="favorites" className="mjp-tab-content">
          {favorites.length ? favorites.map((e) => (
            <HistoryItem key={e.id} entry={e} onApply={onApply}
              onToggleFavorite={onToggleFavorite} onRemove={onRemove} onCopy={onCopy} />
          )) : (
            <div className="mjp-empty">暂无收藏。点击历史条目的 ★ 即可收藏常用提示词。</div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
