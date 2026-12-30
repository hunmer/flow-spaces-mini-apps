import { useEffect, useMemo, useRef, useState } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger, Masonry } from '@flow-spaces/ui';
import { AssetPreview } from './AssetCard.jsx';
import { money } from './Stats.jsx';
import { ActionMenu, Button, Icon, Loader, Modal, Thumb } from './ui.jsx';
import { finishedMovies } from './ffmpeg.js';
import { boardDirectory } from './filmstrip.js';
import { source } from './sample.js';

const filters = { all: '全部', image: '图片', video: '视频', audio: '音频',
  character: '人物资产图', scene: '场景图', prop: '道具图', voice: '音色' };
const itemKey = row => JSON.stringify([row.boardId, row.id]);

function groupByProject(rows) {
  const items = [];
  let last;
  for (const row of rows) {
    if (last !== row.boardId) {
      items.push({ heading: row, key: 'project:' + row.boardId });
      last = row.boardId;
    }
    items.push({ ...row, key: itemKey(row) });
  }
  return items;
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', hour12: false });

function ProjectHeading({ project, costs, viewMovies }) {
  const { createdBy, createdAt, assetCount, images, videos, audios, clipCount, videoClips, imageClips } = project;
  const title = project.title || '未命名项目';
  const usage = costs.projects?.get(project.boardId);
  const hint = costs.error || '当前账号在本项目的历史累计预估花费，与生成统计口径一致。'
    + (usage?.unknown ? '有 ' + usage.unknown + ' 笔视频缺少时长，未计入合计。' : '');
  return <div className="asset-group">
    <div className="asset-owner">
      <h3 className="asset-project" title={title}>{title}</h3>
      <span title={createdBy}>创建人 <bdi>{createdBy || '未记录'}</bdi></span>
      <span>创建时间 {createdAt == null ? '未记录' : dateFormat.format(createdAt)}</span>
      <div className="asset-cost" title={hint}>我的预估花费
        <b>{costs.projects ? money(usage?.cost ?? 0) : costs.error ? '—' : '…'}</b>
        {usage?.unknown > 0 && <Icon name="warning" size={14}/>}
      </div>
    </div>
    <Button className="view-movies" title="查看成片" icon="play" onClick={viewMovies}/>
    <div className="asset-totals">
      <div><b>素材 {assetCount}</b><span>图片 {images}</span><span>视频 {videos}</span><span>音频 {audios}</span></div>
      <div><b>片段 {clipCount}</b><span>视频 {videoClips}</span><span>静帧 {imageClips}</span><span>无画面 {clipCount - videoClips - imageClips}</span></div>
    </div>
  </div>;
}

function AssetTile({ asset, preview, all, open, setHovered, hoverLayer, measure }) {
  const [duration, setDuration] = useState(asset.duration);
  const [failed, setFailed] = useState(false);
  const { type, name, url, title } = asset;
  const label = [all && (title || '未命名项目'), filters[asset.kind] || filters[type], name].filter(Boolean).join(' · ');
  const tile = <button type="button" className="asset-tile" aria-label={label} onClick={preview}
    onLoadCapture={measure} onLoadedMetadataCapture={measure}>
    {failed ? <small>无法加载</small> : type === 'audio' ?
      <svg viewBox="0 0 48 48" width="48" height="48" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" aria-hidden="true">
        <path d="M4 19v10M14 5v38M24 15v18M34 9v30M44 19v10"/>
      </svg> : <Thumb asset={asset} loading="lazy" onError={() => setFailed(true)}
        onInfo={(_, info) => setDuration(info.duration)}/>}
    {type === 'audio' && !duration && <audio preload="metadata" src={source(url)} onLoadedMetadata={e => setDuration(e.currentTarget.duration)}/>}
    {type !== 'image' && <span>{duration > 0 && Number.isFinite(duration) ? duration.toFixed(1) + 's' : <Icon name={type === 'audio' ? 'music' : 'play'}/>}</span>}
    <b>{name}</b>
  </button>;
  return <HoverCard open={open} closeDelay={0}
    onOpenChange={next => setHovered(key => next ? asset.key : key === asset.key ? null : key)}>
    <HoverCardTrigger render={tile}/>
    {open && <HoverCardContent side="right" sideOffset={10} className="vs-asset-preview"
      UNSTABLE_portalContainer={hoverLayer.current}>
      <AssetPreview asset={asset}/>
    </HoverCardContent>}
  </HoverCard>;
}

const movieDate = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });

function MovieTile({ movie, cover, measure, preview }) {
  const [failed, setFailed] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const { title, creator, createdAt, duration, boardId, file } = movie;
  const name = title || '未命名项目';
  const date = movieDate.format(createdAt);
  const seconds = Math.round(duration);
  const length = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  const author = creator || '未记录';
  const url = window.AgentSpaces.dataFileUrl(file);
  return <button type="button" className="movie-tile" title={name}
    aria-label={[name, author, date, length].join(' · ')}
    onClick={() => preview({ name, title: author + ' · ' + date, type: 'video', url })}>
    {cover && !failed ? <img alt="" src={window.AgentSpaces.dataFileUrl(boardDirectory(boardId) + '/cover.webp') + '&v=' + encodeURIComponent(cover)}
      onLoad={e => measure(e.currentTarget)} onError={() => setFailed(true)}/> :
      videoError ? '无法加载' : <video muted playsInline preload="metadata" src={url + '#t=0.001'} onError={() => setVideoError(true)}/>}
    <span>{length}</span>
    <small><bdi>{author}</bdi><time>{date}</time></small>
  </button>;
}

function MovieGrid({ movies, covers, density, preview }) {
  const [aspects, setAspects] = useState({});
  return <Masonry className="movie-grid" data={movies} columns={{ base: 2, sm: density, md: density + 1, lg: density + 2 }}
    gap={36} getKey={movie => movie.id} enterAnimation={false} exitAnimation={false} layoutTransition={false}
    getMeta={movie => ({ aspect: aspects[movie.boardId] || movie.width + ':' + movie.height, lazy: true })}
    renderItem={movie => <MovieTile movie={movie} cover={covers?.[movie.boardId]} preview={preview}
      measure={img => {
        const aspect = img.naturalWidth + ':' + img.naturalHeight;
        setAspects(prev => prev[movie.boardId] === aspect ? prev : { ...prev, [movie.boardId]: aspect });
      }}/>}/>;
}

function PreviewDialog({ asset, close }) {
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

export default function AssetLibrary({ project, user, lastGeneratedAt, store, exports, covers, close }) {
  const list = store.assetPage;
  const [movieView, setMovieView] = useState(null);
  const [projects, setProjects] = useState([]);
  const [projectError, setProjectError] = useState('');
  const hasMovies = exports.jobs.some(job => job.status === 'completed' && job.file);
  useEffect(() => {
    if (!hasMovies) return;
    let live = true;
    store.list().then(rows => { if (live) setProjects(rows); })
      .catch(e => { if (live) setProjectError(e.message); });
    return () => { live = false; };
  }, [store, hasMovies]);
  const [query, setQuery] = useState({ all: true, type: 'all', oldest: false, creator: '', offset: 0 });
  const [rows, setRows] = useState([]);
  const [counts, setCounts] = useState({});
  const [creators, setCreators] = useState([]);
  const [costs, setCosts] = useState({});
  const [density, setDensity] = useState(3);
  const [masonry, setMasonry] = useState(false);
  const [full, setFull] = useState(false);
  const [preview, setPreview] = useState(null);
  const [hovered, setHovered] = useState(null);
  const hoverLayer = useRef(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState('');
  const scroll = useRef(null);
  const { all, type, oldest, creator, offset } = query;
  const boardId = movieView?.boardId || (!all && project?.boardId);
  const movies = useMemo(() => finishedMovies(exports.jobs, projects, { boardId, creator, oldest }),
    [exports.jobs, projects, boardId, creator, oldest]);
  function showMovies(scope) {
    setHovered(null);
    scroll.current.scrollTop = 0;
    setMovieView({ boardId: scope.boardId, title: scope.title });
  }
  const data = useMemo(() => groupByProject(rows), [rows]);
  useEffect(() => {
    let live = true;
    window.AgentSpaces.invokeService('getSharedStats', { start: 0, end: Number.MAX_SAFE_INTEGER, byProject: true })
      .then(result => {
        if (result.owner !== user.id) throw Error('登录账号已变更，请刷新页面');
        if (live) setCosts({ projects: new Map(result.projects.map(row => [row.boardId, row])) });
      }).catch(e => { if (live) setCosts({ error: e.message || '花费加载失败' }); });
    return () => { live = false; };
  }, [user.id, lastGeneratedAt]);
  // 缺少分辨率时只取已加载媒体的比例，缩略图尺寸不写回项目。
  function measure(item, media) {
    const width = media.naturalWidth || media.videoWidth;
    const height = media.naturalHeight || media.videoHeight;
    if (width && height) setRows(rows => rows.map(row => itemKey(row) === item.key
      ? { ...row, aspect: width + ':' + height } : row));
  }
  function change(patch) {
    setHovered(null);
    scroll.current.scrollTop = 0;
    if (patch.type) setMovieView(null);
    if ('all' in patch && movieView) setMovieView({});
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
    <Button aria-pressed={all && !movieView?.boardId} onClick={() => change({ all: true, creator: '' })}>全部项目</Button>
    {project && <Button aria-pressed={!all && !movieView?.boardId} onClick={() => change({ all: false, creator: '' })}>本项目</Button>}
    <span className="spacer"/>
    {movieView?.boardId && <Button className="movie-scope" title="取消项目筛选" icon="close" onClick={() => showMovies({})}><bdi>{movieView.title || '未命名项目'}</bdi></Button>}
    {!movieView && <span className="asset-views" role="group" aria-label="资产视图">
      <Button title="网格视图" icon="grid" aria-pressed={!masonry} onClick={() => setMasonry(false)}/>
      <Button title="瀑布流视图" icon="masonry" aria-pressed={masonry} onClick={() => setMasonry(true)}/>
    </span>}
    <Button title={full ? '还原大小' : '全屏'} icon="expand" aria-pressed={full} onClick={() => setFull(!full)}/>
  </>;
  return <Modal className={'asset-library' + (full ? ' maximized' : '')} title={scopes} close={close}>
    <div className="asset-types" role="group" aria-label="资产类型">
      {Object.entries(filters).map(([key, label]) => <Button key={key} aria-pressed={!movieView && type === key}
        onClick={() => change({ type: key })}>{label}<small>{counts[key] || 0}</small></Button>)}
      <span className="spacer"/>
      <Button aria-pressed={!!movieView} onClick={() => showMovies({})}>成片库<small>{movies.length}</small></Button>
      <ActionMenu title="资产视图设置" width={226} icon="settings" className="view-settings" closeOnClick={false}>
        <div className="asset-options">
          <small>视图密度</small>
          <label><Icon name="grid" size={18}/><input aria-label="视图密度" type="range" min="1" max="5" value={density}
            onChange={e => setDensity(+e.target.value)}/><Icon name="grid" size={12}/></label>
        </div>
        <div className="asset-options">
          <label>{movieView ? '成片排序' : '项目内排序'}<select value={oldest ? 'asc' : 'desc'} onChange={e => change({ oldest: e.target.value === 'asc' })}>
            <option value="desc">时间倒序</option><option value="asc">时间正序</option>
          </select></label>
          {all && !movieView?.boardId && <label>项目创建人<select value={creator} onChange={e => change({ creator: e.target.value })}>
            <option value="">全部</option>{creators.map(id => <option key={id}>{id}</option>)}
          </select></label>}
        </div>
      </ActionMenu>
    </div>
    <div className="asset-scroll" ref={scroll} aria-busy={loading} onScroll={() => setHovered(null)}>
      {movieView ? <>
        {(exports.error || projectError) && <div role="alert">{exports.error || projectError}</div>}
        <MovieGrid movies={movies} covers={covers} density={density} preview={setPreview}/>
        {!movies.length && <div className="empty">{exports.ready === null ? '正在读取导出记录…' :
          exports.ready === false ? '暂无成片，查看后台导出记录需启用桌面版 FFmpeg 插件' : '暂无成片'}</div>}
      </> : <>
        <Masonry data={data} columns={{ base: 2, sm: density + 1, md: density + 3, lg: density + 4, xl: density + 5 }}
          className={masonry ? 'asset-masonry' : undefined} gap={12} getKey={item => item.key}
          getMeta={item => item.heading ? { colSpan: 100, height: 72 } :
            { aspect: masonry && item.type !== 'audio' ? item.resolution || item.aspect || '1:1' : '1:1', lazy: true }}
          enterAnimation={false} exitAnimation={false} layoutTransition={false} scrollContainerRef={scroll}
          loading={loading} loader={<Loader/>} hasMore={!failure && rows.length > offset && rows.length < counts[type]}
          onLoadMore={() => { setLoading(true); setQuery({ ...query, offset: rows.length }); }}
          renderItem={item => item.heading ? <ProjectHeading project={item.heading} costs={costs} viewMovies={() => showMovies(item.heading)}/> :
            <AssetTile asset={item} all={all} open={!preview && hovered === item.key} setHovered={setHovered} hoverLayer={hoverLayer}
              measure={!item.resolution && !item.aspect && item.type !== 'audio' ? e => measure(item, e.target) : undefined}
              preview={() => { setHovered(null); setPreview(item); }}/>}/>
        {failure && <div role="alert">{failure} <Button onClick={() => setQuery({ ...query })}>重试</Button></div>}
        {!failure && !loading && !rows.length && <div className="empty">暂无{type === 'all' ? '资产' : filters[type]}</div>}
      </>}
    </div>
    {/* 原生模态框盖住 body 上的浮层，预览挂在弹窗内、滚动区外。 */}
    <div className="asset-hover-layer" ref={hoverLayer}/>
    {preview && <PreviewDialog asset={preview} close={() => setPreview(null)}/>}
  </Modal>;
}
