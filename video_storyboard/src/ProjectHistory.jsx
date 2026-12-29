import { useEffect, useState } from 'react';
import { timecode } from './model.js';
import { Button, GroupedSelect, Icon, SelectDialog } from './ui.jsx';

const initial = { creator: '', modified: false, from: '', to: '', page: 1 };
const stamp = value => value == null ? '未记录' : new Date(value).toLocaleString('zh-CN', { hour12: false });
const creatorLabel = id => id === ':all' ? '全部创建人' : id === ':unknown' ? '未记录' : id;

export default function ProjectHistory({ current, list, choose, close }) {
  const [query, setQuery] = useState(initial);
  const [creators, setCreators] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { creator, modified, from, to, page } = query;
  const filtered = !!(creator || from || to);
  function change(patch) {
    setQuery({ ...query, page: 1, ...patch });
  }
  useEffect(() => {
    let live = true;
    setResult(null);
    setError('');
    list({ ...query, loadCreators: !creators }).then(data => {
      if (!live) return;
      if (data.creators) setCreators(data.creators);
      setResult(data);
    }).catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [query]);

  async function load(id) {
    setBusy(true);
    setError('');
    try { await choose(id); }
    catch (e) { setError(e.message); setBusy(false); }
  }

  return <SelectDialog title="历史项目" className="project-history" close={close} busy={busy}>
    <div className="history-filters">
      <GroupedSelect label="创建人" groups={{ 账号: [':all', ...(creators || [])] }} value={creator || ':all'}
        format={creatorLabel} disabled={busy} onChange={id => change({ creator: id === ':all' ? '' : id })}/>
      <GroupedSelect label="筛选依据" groups={{ 时间: ['创建时间', '修改时间'] }} value={modified ? '修改时间' : '创建时间'}
        disabled={busy} onChange={value => change({ modified: value === '修改时间' })}/>
      <label>开始日期<input type="date" disabled={busy} value={from} onChange={e => change({ from: e.target.value })}/></label>
      <label>结束日期<input type="date" disabled={busy} value={to} onChange={e => change({ to: e.target.value })}/></label>
      <Button disabled={busy || (!filtered && !modified)} onClick={() => setQuery(initial)}>重置</Button>
    </div>
    <div className="bar">
      <small role="status">{result ? result.total + ' 个项目 · 按最近修改排序' : !error && '正在读取项目…'}</small>
      <Button icon="plus" className="secondary" disabled={busy} onClick={() => load()}>新建项目</Button>
    </div>
    {error && <div role="alert" className="bar danger">
      {error}
      {!result && !(from && to && from > to) && <Button onClick={() => change({ page })}>重试</Button>}
    </div>}
    {result?.total === 0 && <div className="empty">{filtered ? '没有符合筛选条件的项目' : '暂无历史项目，导入或编辑后会自动保存。'}</div>}
    {result && <div className="project-list">
      {result.rows.map(row => <button key={row.id} aria-current={row.id === current} disabled={busy}
        title={row.id} onClick={() => row.id === current ? close() : load(row.id)}>
        <Icon name="board" size={20}/>
        <span>
          <strong>{row.title || '未命名项目'}</strong>
          <small>创建人　<bdi>{row.createdBy || '未记录'}</bdi> · 创建于 {stamp(row.createdAt)}</small>
          <small>{row.clipCount} 个片段 · {timecode(row.duration)} · {row.resolution} · {row.assetCount} 份素材</small>
          <small>ID　{row.id}</small>
        </span>
        <span>{row.id === current ? '当前项目' : '打开'}<small>修改于 {stamp(row.updatedAt)}</small></span>
      </button>)}
    </div>}
    {result?.pages > 1 && <div className="bar">
      <Button className="secondary" disabled={busy || page <= 1} onClick={() => change({ page: page - 1 })}>上一页</Button>
      <small>第 {page} / {result.pages} 页</small>
      <Button className="secondary" disabled={busy || page >= result.pages} onClick={() => change({ page: page + 1 })}>下一页</Button>
    </div>}
  </SelectDialog>;
}
