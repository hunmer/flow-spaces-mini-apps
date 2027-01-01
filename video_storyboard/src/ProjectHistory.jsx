import { useEffect, useState } from 'react';
import { timecode } from './model.js';
import { Button, GroupedSelect, Icon, SelectDialog } from './ui.jsx';

const initial = { creator: ':me', title: '', modified: false, from: '', to: '', page: 1 };
const stamp = value => value == null ? '未记录' : new Date(value).toLocaleString('zh-CN', { hour12: false });
const creatorLabels = new Map([[':me', '我创建的'], [':all', '全部创建人'], [':unknown', '未记录']]);

export default function ProjectHistory({ current, list, remove, restore, purge, choose, close }) {
  const defaultCreator = window.AgentSpaces?.shared ? ':all' : initial.creator;
  const [admin, setAdmin] = useState(false);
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
      await action(row.id, row.deletedAt);
      setCreators(null);
      setResult(null);
      change({ page: result.rows.length === 1 && page > 1 ? page - 1 : page });
    } catch (e) { setError(e.message); }
    finally { setBusy(false); setConfirming(null); }
  }

  function toggleTrash() {
    setCreators(null);
    setResult(null);
    setQuery({ ...initial, trash: !trash, creator: trash ? defaultCreator : ':all' });
  }

  return <SelectDialog title={trash ? '回收站' : '历史项目'} className="project-history" close={close} busy={busy}>
    <div className="history-filters">
      <GroupedSelect label="创建人" groups={{ 账号: [':me', ':all', ...(creators || [])] }} value={creator}
        format={id => creatorLabels.get(id) || id} disabled={busy} onChange={creator => change({ creator })}/>
      <GroupedSelect label="筛选依据" groups={{ 时间: ['创建时间', '修改时间'] }} value={modified ? '修改时间' : '创建时间'}
        disabled={busy} onChange={value => change({ modified: value === '修改时间' })}/>
      <label>开始日期<input type="date" disabled={busy} value={from} onChange={e => change({ from: e.target.value })}/></label>
      <label>结束日期<input type="date" disabled={busy} value={to} onChange={e => change({ to: e.target.value })}/></label>
      <Button disabled={busy || (!filtered && !modified)} onClick={() => setQuery(defaults)}>重置</Button>
    </div>
    <div className="bar" style={{ flexWrap: 'wrap' }}>
      <input type="search" aria-label="搜索项目名称" placeholder="搜索项目名称" value={title} disabled={busy}
        style={{ flex: '1 1 180px', margin: 0 }} onChange={e => change({ title: e.target.value })}/>
      <div className="bar" style={{ flex: '1 1 auto', flexWrap: 'wrap' }}>
        <small role="status">{loading ? '正在读取项目…' : result && result.total + (trash ? ' 个项目 · 按删除时间排序' : ' 个项目 · 按最近修改排序')}</small>
        {admin && <Button disabled={busy} onClick={toggleTrash}>{trash ? '返回历史项目' : '回收站'}</Button>}
        {!trash && <Button icon="plus" className="secondary" disabled={busy} onClick={() => load()}>新建项目</Button>}
      </div>
    </div>
    {error && <div role="alert" className="bar danger">
      {error}
      {!result && !(from && to && from > to) && <Button onClick={() => change({ page })}>重试</Button>}
    </div>}
    {!loading && result?.total === 0 && <div className="empty">{filtered ? '没有符合筛选条件的项目' : trash ? '回收站为空' : '你还没有创建项目，可切换到「全部创建人」查看其他项目。'}</div>}
    {result && <div className="project-list" key={result.page} aria-busy={loading}>
      {result.rows.map(row => <div key={row.id} className="bar" style={{ flexWrap: 'wrap' }}>
        <button className="project-summary" aria-current={row.id === current} disabled={trash || busy || loading}
          title={row.id} onClick={() => row.id === current ? close() : load(row.id)}>
          <Icon name="board" size={20}/>
          <span>
            <strong>{row.title || '未命名项目'}</strong>
            <small>创建人　<bdi>{row.createdBy || '未记录'}</bdi> · 创建于 {stamp(row.createdAt)}</small>
            <small>{row.clipCount} 个片段 · {timecode(row.duration)} · {row.resolution} · {row.assetCount} 份素材</small>
            <small>ID　{row.id}</small>
          </span>
          <span>{trash ? '删除于 ' + stamp(row.deletedAt) : row.id === current ? '当前项目' : '打开'}<small>修改于 {stamp(row.updatedAt)}</small></span>
        </button>
        {trash ? admin && (confirming === row.id ?
          <div className="bar" style={{ width: '100%', flexWrap: 'wrap' }}>
            <span role="alert" className="danger">永久删除后无法恢复，素材和导出文件将保留。</span>
            <Button disabled={busy} onClick={() => setConfirming(null)}>取消</Button>
            <Button className="danger" disabled={busy || loading} onClick={() => applyAction(purge, row)}>确认永久删除</Button>
          </div> : <>
            <Button disabled={busy || loading} onClick={() => applyAction(restore, row)}>恢复</Button>
            <Button className="danger" disabled={busy || loading} onClick={() => setConfirming(row.id)}>永久删除</Button>
          </>) : confirming === row.id ? <>
            <Button disabled={busy} onClick={() => setConfirming(null)}>取消</Button>
            <Button className="danger" disabled={busy || loading} onClick={() => applyAction(remove, row)}>确认移入回收站</Button>
          </> : (admin || (result.creatorId && row.createdBy === result.creatorId)) &&
            <Button className="danger" disabled={busy || loading} onClick={() => setConfirming(row.id)}>删除</Button>}
      </div>)}
    </div>}
    {result?.pages > 1 && <div className="bar">
      <Button className="secondary" disabled={busy || loading || page <= 1} onClick={() => change({ page: page - 1 })}>上一页</Button>
      <small>第 {result.page} / {result.pages} 页</small>
      <Button className="secondary" disabled={busy || loading || page >= result.pages} onClick={() => change({ page: page + 1 })}>下一页</Button>
    </div>}
  </SelectDialog>;
}
