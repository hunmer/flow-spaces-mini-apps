import { useEffect, useState } from 'react';
import { Button, Icon, Loader, Modal } from './ui.jsx';

function localDay(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(v => String(v).padStart(2, '0')).join('-');
}

const name = user => user.displayName || user.username || user.id;
const kinds = { image: '图片', video: '视频', audio: '音频' };

export function AccountButton({ user, open }) {
  return <Button className="secondary" icon="stats" title={name(user) + ' · 我的生成统计'} onClick={() => open('stats')}>
    <bdi className="usage-user">{name(user)}</bdi>生成统计
  </Button>;
}

const money = value => value.toLocaleString('zh-CN', {
  style: 'currency', currency: 'CNY', minimumFractionDigits: 2, maximumFractionDigits: 3,
});

function CostEntry({ row, refresh }) {
  const [editing, edit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event) {
    event.preventDefault();
    const cost = event.currentTarget.elements.cost.valueAsNumber;
    setBusy(true);
    try {
      await window.AgentSpaces.invokeService('setCost', { id: row.id, cost });
      refresh();
      edit(false);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return editing ? <form onSubmit={save}>
    <input aria-label="本次任务花费（元）" name="cost" type="number" min="0" step="0.001" defaultValue={row.cost} required autoFocus/>
    <button disabled={busy} title="保存金额"><Icon name="check"/></button>
    <Button icon="close" title="取消" disabled={busy} onClick={() => edit(false)}/>
    {error && <small className="danger" role="alert">{error}</small>}
  </form> : <Button className="secondary" onClick={() => { edit(true); setError(''); }}>{row.manual ? '修改' : '补录金额'}</Button>;
}

export function Stats({ user, close, getSharedStats, lastGeneratedAt }) {
  const today = localDay();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const refresh = () => setVersion(v => v + 1);
  useEffect(() => {
    let active = true;
    setResult(null);
    setError('');
    const start = new Date(from + 'T00:00:00').getTime();
    const after = new Date(to + 'T00:00:00');
    const end = after.setDate(after.getDate() + 1);
    if (!(start < end)) { setError('请选择有效日期，开始日期不能晚于结束日期'); return; }
    const load = getSharedStats || (range => window.AgentSpaces.invokeService('getSharedStats', range));
    load({ start, end }).then(data => {
      if (data.owner !== user.id) throw Error('登录账号已变更，请刷新页面');
      if (active) setResult(data);
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [from, to, version, user.id, getSharedStats, lastGeneratedAt]);

  const title = '我的生成统计 · ' + name(user);
  const content = <>
    <div className="usage-range">
      {[1, 7, 30].map(n => <Button key={n} aria-pressed={from === localDay(1 - n) && to === today}
        onClick={() => { setFrom(localDay(1 - n)); setTo(localDay()); }}>{n === 1 ? '今天' : '近 ' + n + ' 天'}</Button>)}
      <input aria-label="开始日期" type="date" value={from} onChange={e => setFrom(e.target.value)}/>至
      <input aria-label="结束日期" type="date" value={to} onChange={e => setTo(e.target.value)}/>
      <Button onClick={refresh}>刷新</Button>
    </div>
    {error ? <span className="danger" role="alert">{error}</span> : !result ? <Loader/> : <>
      <div className="usage-summary">
        {Object.entries(kinds).map(([key, label]) => <div key={key}><small>{label}</small><strong>{result.counts[key]}</strong></div>)}
        <div><small>预估总花费</small><strong>{result.rows.length && result.unknown === result.rows.length ? '待核对' : money(result.cost)}</strong></div>
      </div>
      <small>按本地完成日期统计所有项目，只计成功任务。{result.unknown > 0 && <b>还有 {result.unknown} 笔任务待核对，未计入合计。</b>}</small>
      {!result.rows.length ? <p>所选日期内没有生成记录</p> :
        <div className="usage-list">{result.rows.map(row => <div key={row.id} className="usage-row">
          <Icon name={row.kind === 'audio' ? 'music' : row.kind}/>
          <div>
            {row.assets.map(asset => <div key={asset.id}>{asset.name || asset.id}</div>)}
            <small>{[new Date(row.generatedAt).toLocaleString(), row.title || row.boardId, row.model,
              row.quality, row.duration && row.duration + ' 秒'].filter(Boolean).join(' · ')}</small>
          </div>
          <div>
            {row.cost == null ? '待核对' : money(row.cost)}
            {row.manual && <small>手动补录</small>}
            {!getSharedStats && (row.cost == null || row.manual) && <CostEntry row={row} refresh={refresh}/>}
          </div>
        </div>)}</div>}
    </>}
  </>;
  return close ? <Modal className="usage" title={title} close={close}>{content}</Modal> :
    <section className="usage"><strong>{title}</strong>{content}</section>;
}
