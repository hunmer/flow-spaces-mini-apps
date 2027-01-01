import { useEffect, useImperativeHandle, useState } from 'react';
import { boardDirectory } from './filmstrip.js';
import { timecode } from './model.js';
import { Button, GroupedSelect, Icon, SelectDialog } from './ui.jsx';

const initial = { creator: ':me', title: '', modified: false, from: '', to: '', page: 1 };
const stamp = value => value == null ? '未记录' : new Date(value).toLocaleString('zh-CN', { hour12: false });
const creatorLabels = new Map([[':me', '我创建的'], [':all', '全部创建人'], [':unknown', '未记录']]);

function ProjectThumbnail({ id, version }) {
  const [failed, setFailed] = useState(false);
  return <div className="history-cover">
    {version && !failed ? <img loading="lazy" alt="" onError={() => setFailed(true)}
      src={window.AgentSpaces.dataFileUrl(boardDirectory(id) + '/cover.webp') + '&v=' + encodeURIComponent(version)}/>
      : <Icon name="board" size={24}/>}
  </div>;
}

export default function ProjectHistory({ historyRef, covers, current, list, remove, restore, purge, emptyTrash, choose, close }) {
  const defaultCreator = window.AgentSpaces?.shared ? ':all' : initial.creator;
  const [admin, setAdmin] = useState(false);
  const [showDates, setShowDates] = useState(false);
  const [confirming, setConfirming] = useState(null);
  const [query, setQuery] = useState({ ...initial, creator: defaultCreator });
  const [creators, setCreators] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { creator, title, modified, from, to, page, trash = false } = query;
  const defaults = { ...initial, trash, creator: trash ? ':all' : defaultCreator };
  const filtered = creator !== defaults.creator || !!(title || from || to);
  function change(patch) {
    setQuery({ ...query, page: 1, ...patch });
  }
  useEffect(() => {
    setConfirming(null);
    let live = true;
    setLoading(true);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const data = await list({ ...query, loadCreators: !creators });
        if (!live) return;
        setAdmin(data.admin);
        if (data.creators) setCreators(data.creators.filter(id => id !== data.creatorId));
        setResult({ ...data, page });
      } catch (e) {
        if (live) { setResult(null); setError(e.message); }
      } finally { if (live) setLoading(false); }
    }, title && page === 1 ? 200 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [query]);

  // 浏览历史时可由工具新建项目，确认删除或正在切换时仍保持互斥。
  useImperativeHandle(historyRef, () => busy || confirming ? null : async create => {
    setBusy(true);
    try { return await create(); }
    finally { setBusy(false); }
  }, [busy, confirming]);

  async function load(id) {
    setBusy(true);
    setError('');
    try { await choose(id); }
    catch (e) { setError(e.message); setBusy(false); }
  }

  async function applyAction(action, row) {
    setBusy(true);
    setError('');
    try {
      if (row) await action(row.id, row.deletedAt);
      else await action(result.trashSummary);
      setCreators(null);
      setResult(null);
      if (!row) setQuery(defaults);
      else change({ page: result.rows.length === 1 && page > 1 ? page - 1 : page });
    } catch (e) { setError(e.message); }
    finally { setBusy(false); setConfirming(null); }
  }

  function toggleTrash() {
    setCreators(null);
    setResult(null);
    setQuery({ ...initial, trash: !trash, creator: trash ? defaultCreator : ':all' });
  }

  const clearing = confirming === 'all';
  const confirmTitle = clearing ? '清空回收站' : trash ? '永久删除项目' : '删除项目';
  const actions = <div className="history-actions">
    {admin && <Button icon={trash ? undefined : 'trash'} disabled={busy} onClick={toggleTrash}>{trash ? '返回历史项目' : '回收站'}</Button>}
    {trash && admin && <Button className="danger" icon="trash" disabled={busy || loading || !result?.trashSummary?.total}
      onClick={() => setConfirming('all')}>清空回收站</Button>}
  </div>;

  return <SelectDialog title={trash ? '回收站' : '历史项目'} actions={actions} className="project-history" close={close} busy={busy || !!confirming}>
    <div className="history-search">
      <input type="search" aria-label="搜索项目名称" placeholder="搜索项目名称" value={title} disabled={busy}
        onChange={e => change({ title: e.target.value })}/>
      <GroupedSelect label="创建人" groups={{ 账号: [':me', ':all', ...(creators || [])] }} value={creator}
        format={id => creatorLabels.get(id) || id} disabled={busy} onChange={creator => change({ creator })}/>
      <Button icon="filter" className="secondary" aria-expanded={showDates} disabled={busy}
        onClick={() => setShowDates(!showDates)}>{from || to ? '已筛选日期' : '日期筛选'}</Button>
      <Button disabled={busy || (!filtered && !modified)} onClick={() => setQuery(defaults)}>重置</Button>
    </div>
    {showDates && <div className="history-filters">
      <GroupedSelect label="筛选依据" groups={{ 时间: ['创建时间', '修改时间'] }} value={modified ? '修改时间' : '创建时间'}
        disabled={busy} onChange={value => change({ modified: value === '修改时间' })}/>
      <label>开始日期<input type="date" disabled={busy} value={from} onChange={e => change({ from: e.target.value })}/></label>
      <label>结束日期<input type="date" disabled={busy} value={to} onChange={e => change({ to: e.target.value })}/></label>
    </div>}
    <small role="status">{loading ? '正在读取项目…' : result && result.total + (trash ? ' 个项目 · 按删除时间排序' : ' 个项目 · 按最近修改排序')}</small>
    {error && <div role="alert" className="bar danger">
      {error}
      {!(from && to && from > to) && <Button onClick={() => change({ page: 1 })}>刷新列表</Button>}
    </div>}
    {!loading && result?.total === 0 && <div className="empty">{filtered ? '没有符合筛选条件的项目' : trash ? '回收站为空' : '你还没有创建项目，可切换到「全部创建人」查看其他项目。'}</div>}
    {result && <div className="project-list" key={result.page} aria-busy={loading}>
      {result.rows.map(row => <div key={row.id} className="project-row" data-current={row.id === current}>
        <ProjectThumbnail key={covers?.[row.id]} id={row.id} version={covers?.[row.id]}/>
        <div className="project-summary">
          <strong title={row.title}>{row.title || '未命名项目'}</strong>
          <small><bdi>{row.createdBy || '未记录'}</bdi> · {row.clipCount} 个片段 · {timecode(row.duration)} · {row.resolution} · {row.assetCount} 份素材</small>
          <small>创建于 {stamp(row.createdAt)} · {trash ? '删除于 ' + stamp(row.deletedAt) : '修改于 ' + stamp(row.updatedAt)}</small>
          <small title={row.id}>ID　{row.id}</small>
        </div>
        <div className="project-buttons">
          {trash ? admin && <>
            <Button className="secondary" disabled={busy || loading} onClick={() => applyAction(restore, row)}>恢复</Button>
            <Button className="danger" disabled={busy || loading} onClick={() => setConfirming(row)}>永久删除</Button>
          </> : <>
            {row.id === current ? <span aria-current="true">当前项目</span>
              : <Button className="secondary" disabled={busy || loading} onClick={() => load(row.id)}>打开</Button>}
            {(admin || (result.creatorId && row.createdBy === result.creatorId)) &&
              <Button icon="trash" className="danger" disabled={busy || loading} onClick={() => setConfirming(row)}>删除</Button>}
          </>}
        </div>
      </div>)}
    </div>}
    {(!trash || result?.pages > 1) && <div className="history-footer">
      {result?.pages > 1 && <div className="bar">
        <Button className="secondary" disabled={busy || loading || page <= 1} onClick={() => change({ page: page - 1 })}>上一页</Button>
        <small>第 {result.page} / {result.pages} 页</small>
        <Button className="secondary" disabled={busy || loading || page >= result.pages} onClick={() => change({ page: page + 1 })}>下一页</Button>
      </div>}
      {!trash && <Button icon="plus" className="primary" disabled={busy} onClick={() => load()}>新建项目</Button>}
    </div>}
    {confirming && <SelectDialog title={confirmTitle} className="history-confirm" busy={busy} close={() => setConfirming(null)}>
      {clearing ? <div>确定永久删除回收站中的全部 <b>{result.trashSummary.total}</b> 个项目？此操作包含所有分页和当前筛选以外的项目。</div>
        : <div>确定{trash ? '永久删除' : '将'}「<bdi>{confirming.title || '未命名项目'}</bdi>」{!trash && '移入回收站'}？
          <small>ID　{confirming.id}</small></div>}
      {trash ? <div className="danger">删除后无法恢复。独立素材和导出文件将保留。</div> : <small>移入回收站后，仅管理员可以恢复。</small>}
      <div className="history-actions">
        <Button className="secondary" disabled={busy} onClick={() => setConfirming(null)}>取消</Button>
        <Button className="confirm-delete" disabled={busy} onClick={() => clearing ? applyAction(emptyTrash) : applyAction(trash ? purge : remove, confirming)}>
          {clearing ? '确认清空' : trash ? '确认永久删除' : '确认移入回收站'}
        </Button>
      </div>
    </SelectDialog>}
  </SelectDialog>;
}
