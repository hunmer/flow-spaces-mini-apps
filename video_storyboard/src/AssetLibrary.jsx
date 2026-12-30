import { useEffect, useMemo, useRef, useState } from 'react';
import { Masonry } from '@flow-spaces/ui';
import { ActionMenu, Button, Icon, Loader, Modal } from './ui.jsx';
import { source } from './sample.js';

const filters = { all: '全部', image: '图片', video: '视频', audio: '音频',
  character: '人物资产图', scene: '场景图', prop: '道具图', voice: '音色' };
const day = new Intl.DateTimeFormat('sv-SE');
const itemKey = row => JSON.stringify([row.boardId, row.id]);

function groupByDate(rows) {
  const items = [];
  let last;
  for (const row of rows) {
    const date = row.stamp != null && Number.isFinite(new Date(row.stamp).getTime()) ? day.format(row.stamp) : '未记录日期';
    if (last !== date) items.push({ date, key: date });
    last = date;
    items.push({ ...row, key: itemKey(row) });
  }
  return items;
}

function AssetTile({ asset, preview, all }) {
  const [duration, setDuration] = useState(asset.duration);
  const [failed, setFailed] = useState(false);
  const { type, name, url, title } = asset;
  const label = [all && (title || '未命名项目'), filters[asset.kind] || filters[type], name].filter(Boolean).join(' · ');
  return <button type="button" className="asset-tile" title={label} aria-label={label} onClick={preview}>
    {failed ? <small>无法加载</small> : type === 'audio' ?
      <svg viewBox="0 0 48 48" width="48" height="48" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" aria-hidden="true">
        <path d="M4 19v10M14 5v38M24 15v18M34 9v30M44 19v10"/>
      </svg> : type === 'video' ?
      <video muted playsInline preload="metadata" src={source(url)} onError={() => setFailed(true)}
        onLoadedMetadata={e => setDuration(e.currentTarget.duration)}/> :
      <img loading="lazy" alt="" src={source(url)} onError={() => setFailed(true)}/>}
    {type === 'audio' && !duration && <audio preload="metadata" src={source(url)} onLoadedMetadata={e => setDuration(e.currentTarget.duration)}/>}
    {type !== 'image' && <span>{duration > 0 && Number.isFinite(duration) ? duration.toFixed(1) + 's' : <Icon name={type === 'audio' ? 'music' : 'play'}/>}</span>}
    <b>{all && (title || '未命名项目') + ' · '}{name}</b>
  </button>;
}

function AssetPreview({ asset, close }) {
  const [failed, setFailed] = useState(false);
  const { name, type, title, url } = asset;
  const media = { src: source(url), onError: () => setFailed(true) };
  return <Modal className="library-preview" title={name} close={close}>
    {failed ? <div role="alert">无法加载此素材，请检查文件是否可访问</div> :
      type === 'audio' ? <audio {...media} controls autoPlay/> :
      type === 'video' ? <video {...media} controls autoPlay playsInline/> : <img {...media} alt={name}/>}
    <small>{title || '未命名项目'} · {filters[asset.kind] || filters[type]}</small>
  </Modal>;
}

export default function AssetLibrary({ project, list, close }) {
  const [query, setQuery] = useState({ all: false, type: 'all', oldest: false, creator: '', offset: 0 });
  const [rows, setRows] = useState([]);
  const [counts, setCounts] = useState({});
  const [creators, setCreators] = useState([]);
  const [density, setDensity] = useState(3);
  const [full, setFull] = useState(false);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState('');
  const scroll = useRef(null);
  const { all, type, oldest, creator, offset } = query;
  const data = useMemo(() => groupByDate(rows), [rows]);
  function change(patch) {
    scroll.current.scrollTop = 0;
    setRows([]);
    setLoading(true);
    setQuery({ ...query, ...patch, offset: 0 });
  }
  useEffect(() => {
    let live = true;
    setFailure('');
    setLoading(true);
    list(project, query).then(result => {
      if (!live) return;
      if (!offset) {
        setCounts(result.counts);
        setCreators(result.creators || []);
      }
      setRows(previous => offset ? previous.concat(result.rows) : result.rows);
    }).catch(e => { if (live) setFailure(e.message); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [query, project, list]);
  const scopes = <>
    {['本项目', '全部项目'].map((label, i) => <Button key={label} aria-pressed={all === !!i}
      onClick={() => change({ all: !!i, creator: '' })}>{label}</Button>)}
    <span className="spacer"/>
    <Button title={full ? '还原大小' : '全屏'} icon="expand" aria-pressed={full} onClick={() => setFull(!full)}/>
  </>;
  return <Modal className={'asset-library' + (full ? ' maximized' : '')} title={scopes} close={close}>
    <div className="asset-types" role="group" aria-label="资产类型">
      {Object.entries(filters).map(([key, label]) => <Button key={key} aria-pressed={type === key}
        onClick={() => change({ type: key })}>{label}<small>{counts[key] || 0}</small></Button>)}
      <span className="spacer"/>
      <ActionMenu title="资产视图设置" width={226} icon="settings" className="view-settings" closeOnClick={false}>
        <div className="asset-options">
          <small>视图密度</small>
          <label><Icon name="grid" size={18}/><input aria-label="视图密度" type="range" min="1" max="5" value={density}
            onChange={e => setDensity(+e.target.value)}/><Icon name="grid" size={12}/></label>
        </div>
        <div className="asset-options">
          <label>排序<select value={oldest ? 'asc' : 'desc'} onChange={e => change({ oldest: e.target.value === 'asc' })}>
            <option value="desc">时间倒序</option><option value="asc">时间正序</option>
          </select></label>
          {all && <label>项目创建人<select value={creator} onChange={e => change({ creator: e.target.value })}>
            <option value="">全部</option>{creators.map(id => <option key={id}>{id}</option>)}
          </select></label>}
        </div>
      </ActionMenu>
    </div>
    <div className="asset-scroll" ref={scroll} aria-busy={loading}>
      <Masonry data={data} columns={{ base: 2, sm: density + 1, md: density + 3, lg: density + 4, xl: density + 5 }}
        gap={12} getKey={item => item.key} getMeta={item => item.date ? { colSpan: 100, height: 34 } : { aspect: '1:1', lazy: true }}
        enterAnimation={false} exitAnimation={false} layoutTransition={false} scrollContainerRef={scroll}
        loading={loading} loader={<Loader/>} hasMore={!failure && rows.length > offset && rows.length < counts[type]}
        onLoadMore={() => { setLoading(true); setQuery({ ...query, offset: rows.length }); }}
        renderItem={item => item.date ? <div className="asset-date">{item.date}</div> :
          <AssetTile asset={item} all={all} preview={() => setPreview(item)}/>}/>
      {failure && <div role="alert">{failure} <Button onClick={() => setQuery({ ...query })}>重试</Button></div>}
      {!failure && !loading && !rows.length && <div className="empty">暂无{type === 'all' ? '资产' : filters[type]}</div>}
    </div>
    {preview && <AssetPreview asset={preview} close={() => setPreview(null)}/>}
  </Modal>;
}
