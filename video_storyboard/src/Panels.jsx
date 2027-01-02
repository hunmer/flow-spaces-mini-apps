import { createContext, memo, useContext, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger, Masonry } from '@flow-spaces/ui';
import { assetGeneration, canvasAspects, clipSizeOptions, exportSize, clipVideoHistory, editVideoForm, end, generationDuration, imagePresetLabels, isLocalVideo, libraryByType, number, references, referenceSlots, removeShotImage, reorderReferences, resize, timecode, versionGroups, versionRoot } from './model.js';
import { videoHistoryLinks } from './libtv.js';
import { queueLabels, regeneratingAssetIds } from './queueView.js';
import { imageDescription, presetFailures, presetJob, presetKey } from './batch.js';
import { openProjectFolder } from './storage.js';
import { downloadAssets } from './media.js';
import Prompt, { ShotImagePreview, VideoSettings } from './Prompt.jsx';
import { removeMention } from './mentions.js';
import { switchMovie } from './story.js';
import { shotImageDraft, shotPreviews, shotScript } from './shotTimes.js';
import { ExportHistory } from './Exports.jsx';
import { ActionMenu, Button, Choices, GroupedSelect, Icon, Loader, Modal, openContextMenu, Size, Thumb } from './ui.jsx';
import AssetCard, { AssetButton } from './AssetCard.jsx';

const assetType = 'application/x-storyboard-asset';

const presetStatus = { preparing: '提交中', queued: '排队中', running: '生成中' };

export function ShotImageList({ clip, project, jobs, createImage, change, openBoard }) {
  const { assets, assetPrompts } = project;
  const hoverLayer = useRef(null);
  const [hovered, setHovered] = useState(null);
  const shots = useMemo(() => shotPreviews(clip.videoPrompt.prompt, clip.shotImages, assets).sort((a, b) => a.start - b.start),
    [clip.videoPrompt.prompt, clip.shotImages, assets]);
  if (!shots.length) return <div className="shot-images"><div className="bar">分镜图
    <Button className="secondary" onClick={() => openBoard(clip, 'edit')}>编辑故事板</Button></div></div>;
  const added = [], available = [];
  for (const shot of shots) {
    const job = jobs.find(j => j.shot?.clipId === clip.id && j.shot.time >= shot.start && j.shot.time < shot.end &&
      !clip.detachedShotJobs?.includes(j.id));
    const range = shot.start + '–' + shot.end + ' 秒';
    if (shot.row || job) added.push({ shot, range, job });
    else available.push({ shot, range });
  }
  function open(shot) {
    setHovered(null);
    createImage({ clip, shot: shotImageDraft(clip, shot, assets, assetPrompts) });
  }
  function choose(event, shot) {
    // HoverCard 可能拦截点击冒泡，在打开表单之前主动关闭原生菜单。
    event.currentTarget.closest('[popover]').hidePopover();
    open(shot);
  }
  return <div className="shot-images">
    <div className="bar">
      <div className="field-title">分镜图 <small>{added.length}</small></div>
      <Button className="secondary" onClick={() => openBoard(clip, 'edit')}>编辑故事板</Button>
      <Button className="secondary" onClick={() => openBoard(clip, 'import')}>导入故事板</Button>
      <Button className="secondary" onClick={() => openBoard(clip, 'export')}>导出故事板</Button>
      <ActionMenu key={clip.id} className="shot-add" icon="plus" width={208} disabled={!available.length} closeOnClick={false}
        title={available.length ? '添加分镜图' : '所有镜头均已添加'}>
        {available.map(({ shot, range }) => <HoverCard key={shot.from} open={hovered === shot} closeDelay={180}
          onOpenChange={value => setHovered(prev => value ? shot : prev === shot ? null : prev)}>
          <HoverCardTrigger render={<button type="button" onClick={e => choose(e, shot)}
            onKeyDownCapture={e => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              e.stopPropagation();
              choose(e, shot);
            }}/>}>
            {shot.label}<small>段内 {range}</small>
          </HoverCardTrigger>
          {hovered === shot && <HoverCardContent side="left" sideOffset={12} className="shot-script"
            UNSTABLE_portalContainer={hoverLayer.current} onClick={e => e.stopPropagation()}>
            <strong>{shot.label} · 段内 {range}</strong>
            <div>{shotScript(clip, shot, assets, assetPrompts) || '暂无剧本内容'}</div>
          </HoverCardContent>}
        </HoverCard>)}
        <div className="shot-script-layer" ref={hoverLayer}/>
      </ActionMenu>
    </div>
    {!!added.length && <div className="shot-image-list">{added.map(({ shot, job, range }) => {
      const { label, items } = shot;
      return <div key={shot.from}>
        <ShotImagePreview shot={shot} hovered={hovered} setHovered={setHovered}>
          <button type="button" aria-disabled={!!job} aria-label={'生成分镜图 ' + label + ' ' + range}
            onClick={() => { if (!job) open(shot); }}>
            <span>{items.length ? <Thumb asset={items[0].asset}/> : <Icon name="image" size={22}/>}
              {job && <b>{queueLabels[job.status]}</b>}</span>
            {label}<small>{range}</small>
          </button>
        </ShotImagePreview>
        <Button className="shot-remove" icon="trash" title={'移除' + label + '的分镜图，保留素材库图片'}
          onClick={() => change(removeShotImage(clip, shot, job))}/>
      </div>;
    })}</div>}
  </div>;
}

function PresetLabel({ type, job, size, children }) {
  return <small title={job && queueLabels[job.status]}>
    <Icon name={type || 'image'} size={size}/>
    {job ? presetStatus[job.status] || queueLabels[job.status] : children}
  </small>;
}

function useFileDrop(upload, dropAsset) {
  const accepts = e => e.dataTransfer.types.includes('Files') || (dropAsset && e.dataTransfer.types.includes(assetType));
  const [over, setOver] = useState(false);
  return {
    'data-file-over': over || undefined,
    onDragOver(e) {
      if (!accepts(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setOver(true);
    },
    onDragLeave(e) {
      if (!e.currentTarget.contains(e.relatedTarget)) setOver(false);
    },
    onDrop(e) {
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(false);
      const frame = e.target.closest('[data-frame]')?.dataset.frame;
      const slot = frame == null ? undefined : Number(frame);
      if (dropAsset && e.dataTransfer.types.includes(assetType)) dropAsset(e.dataTransfer.getData(assetType), slot);
      else upload(Array.from(e.dataTransfer.files), slot);
    },
  };
}

function RadioList({ label, options, value, change }) {
  const name = useId();
  return <div className="asset-options" role="radiogroup" aria-label={label}>
    <small>{label}</small>
    {options.map(([key, text]) => <label key={key}>
      <input type="radio" name={name} value={key} checked={value === key} onChange={() => change(key)}/>
      {text}
    </label>)}
  </div>;
}

const cardKey = ({ asset, preset }) => asset ? 'asset-' + asset.id : presetKey(preset);

// 宿主瀑布流会为所有位置调用 renderItem。布局只依赖顺序、比例和实测高度，
// 用上下文让已挂载的卡片拿到最新内容及操作，输入字幕、拖动调时时无需重建整列。
const CardContext = createContext(null);

function CardContent({ index, id, cardRef }) {
  const { cards, renderCard } = useContext(CardContext);
  const row = cards[index];
  return row && cardKey(row) === id ? renderCard(row, cardRef) : null;
}

function LibraryMasonry({ cards, highlight, renderCard }) {
  const layout = useMemo(() => cards.map(row => ({ key: cardKey(row), aspect: row.asset?.resolution })), [cards]);
  return <CardContext.Provider value={{ cards, renderCard }}>
    <CardLayout layout={layout} highlight={highlight}/>
  </CardContext.Provider>;
}

const CardLayout = memo(function CardLayout({ layout, highlight }) {
  const [heights, setHeights] = useState(() => new Map());
  const card = useRef(null);
  // 除了媒体比例，引用状态和占位卡的多选状态也会改变整卡高度。
  const measure = useMemo(() => {
    const observer = new ResizeObserver(entries => {
      setHeights(previous => {
        const next = new Map(previous);
        for (const { target, contentRect } of entries) next.set(target.dataset.cardKey, contentRect.height);
        return next;
      });
    });
    return node => {
      observer.observe(node);
      return () => observer.unobserve(node);
    };
  }, []);
  useEffect(() => {
    const node = card.current;
    if (!highlight || !node) return;
    // 远距离定位直接跳过中间素材，避免沿途的懒加载反复改变卡片高度、重启滚动。
    const view = node.closest('.library-body').getBoundingClientRect();
    const distance = node.getBoundingClientRect().top - view.top;
    const far = distance < -view.height || distance > 2 * view.height;
    node.scrollIntoView({ behavior: far ? 'instant' : 'smooth', block: 'center' });
  }, [highlight, heights]);
  const located = highlight && 'asset-' + highlight.id;
  return <Masonry className="asset-grid" data={layout} columns={2} gap={10} getKey={row => row.key}
    enterAnimation={false} exitAnimation={false} layoutTransition={false}
    getMeta={({ key, aspect }) => ({ height: heights.get(key), aspect, lazy: key !== located, cursorAnchor: 'card-' + key })}
    renderItem={({ key }, index) => <div ref={measure} data-card-key={key} style={{ visibility: heights.has(key) ? undefined : 'hidden' }}>
      <CardContent index={index} id={key} cardRef={key === located ? card : null}/>
    </div>}/>;
}, (prev, next) => prev.highlight === next.highlight && prev.layout.length === next.layout.length &&
  (prev.layout === next.layout || prev.layout.every(({ key, aspect }, i) =>
    key === next.layout[i].key && aspect === next.layout[i].aspect)));

export function Library({ locateRef, replaceImage, project, selected, canApply, jobs, records, openQueue, upload, useAsset, applyVersion, previewMedia, onInfo, select, createImage, createAudio, createVideo, regenerateAsset, busy, generatePresets, onDownload, confirmDelete, error }) {
  const failed = useMemo(() => presetFailures(records), [records]);
  const [filter, setFilter] = useState('全部');
  const { clips } = project;
  const [type, setType] = useState('');
  const [usage, setUsage] = useState('');
  const [status, setStatus] = useState('');
  const [origin, setOrigin] = useState('');
  const [sort, setSort] = useState('time');
  const [direction, setDirection] = useState('desc');
  const filtered = type || usage || status || origin;
  const history = filter === '生成历史';
  const groups = useMemo(() => versionGroups(project.assets), [project.assets]);
  const otherVersions = new Set();
  const sources = [...groups.values()].filter(g => g.hasHistory);
  const names = new Map();
  for (const g of sources) names.set(g.name, (names.get(g.name) || 0) + 1);
  useEffect(() => {
    if (origin && !groups.get(origin)?.hasHistory) setOrigin('');
  }, [origin, groups]);
  const [selection, setSelection] = useState(null);
  const picked = selection?.ids;
  const generating = selection?.mode === 'generate';
  const managing = selection?.mode === 'manage';
  function setPicked(ids) {
    setSelection({ ...selection, ids });
  }
  const [progress, setProgress] = useState('');
  const editing = new Set(jobs.filter(j => j.editId && j.status !== 'paused').map(j => j.editId));
  const regenerating = regeneratingAssetIds(jobs);
  const queuedIds = new Set(jobs.filter(j => j.kind === 'image').flatMap(j => j.refs));
  const { media: shown, pending: presets, usedBy, rows } = useMemo(() => libraryByType(project, type, {
    status, usage, history, origin, groups, sort, direction,
  }), [project, type, status, usage, history, origin, groups, sort, direction]);
  const cards = useMemo(() => rows ?? shown.map(asset => ({ asset })).concat(presets.map(preset => ({ preset }))),
    [rows, shown, presets]);
  if (history) {
    const ids = new Set(selected ? [selected.sourceId, ...selected.videoPrompt.assetIds] : []);
    for (const a of project.assets) {
      const root = versionRoot(a);
      if (groups.get(root).current !== a.id && (ids.has(a.id) || (a.promptId && usedBy.has(a.id)))) otherVersions.add(root);
    }
  }
  function clearFilters() {
    setType(''); setUsage(''); setStatus(''); setOrigin('');
  }
  function resetFilters() {
    clearFilters(); setFilter('全部'); setSelection(null);
  }
  const [highlight, setHighlight] = useState(null);
  function showHistory(asset) {
    resetFilters();
    setFilter('生成历史');
    setOrigin(versionRoot(asset));
    setHighlight({ id: asset.id });
  }
  useImperativeHandle(locateRef, () => id => {
    if (!shown.some(a => a.id === id)) {
      const asset = project.assets.find(a => a.id === id);
      if (asset && groups.get(versionRoot(asset)).current !== id) return showHistory(asset);
      resetFilters();
    }
    setHighlight({ id });
  });
  useEffect(() => {
    if (!highlight) return;
    const timer = setTimeout(() => setHighlight(null), 1600);
    return () => clearTimeout(timer);
  }, [highlight]);
  const available = presets.filter(p => !presetJob(p, jobs));
  const chosen = managing ? shown.filter(a => picked.has('asset-' + a.id)) : [];
  const toGenerate = generating ? available.filter(p => picked.has(presetKey(p))) : [];
  const count = chosen.length + toGenerate.length;
  const total = generating ? available.length : shown.length;
  const all = count > 0 && count === total;
  function toggle(id) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }
  function changeFilter(set, value) {
    set(value);
    if (generating && (set === setStatus || (set === setFilter && value === '生成历史'))) setSelection(null);
    else if (picked) setPicked(new Set());
  }
  async function archive() {
    try { await downloadAssets(chosen, setProgress, project.title); }
    catch (e) { error('批量下载失败 · ' + e.message); }
    finally { setProgress(''); }
  }
  function renderPreset(p) {
    const audio = p.type === 'voice';
    const job = presetJob(p, jobs);
    const key = presetKey(p);
    const statusJob = job || failed.get(key);
    const action = audio ? '生成音色' : '生成' + (imagePresetLabels[p.type] || '参考') + '图';
    return <div className="preset-card" key={key}>
      <button className="ref-preset" data-type={p.type} data-status={statusJob?.status}
        title={statusJob?.error || p.prompt} disabled={!!job || managing} aria-busy={job && job.status === 'running'}
        aria-label={(statusJob ? queueLabels[statusJob.status] : action) + ' · ' + p.name}
        aria-pressed={generating ? picked.has(key) : undefined}
        onClick={() => generating ? toggle(key) : audio ? createAudio(p)
          : createImage({ clip: p.clip, preset: p.clip ? undefined : p, initialPrompt: p.prompt })}>
        {job?.status === 'running' && <Loader/>}
        <PresetLabel type={p.type} job={statusJob} size={16}>{action}</PresetLabel>
        <b>{p.name}</b>
      </button>
      {generating && !job && <input type="checkbox" aria-label={'选择' + action.slice(2) + ' · ' + p.name}
        checked={picked.has(key)} onChange={() => toggle(key)}/>}
    </div>;
  }
  return <aside className="library" data-cursor-anchor="library" {...useFileDrop(upload)}>
    <div className="bar"><strong><Icon name="grid" />素材库</strong><small>{shown.length + presets.length}</small><div className="spacer"/>
      <Button icon="plus" className="secondary" onClick={() => upload()}>上传</Button>
    </div>
    <div className="filters">
      {['全部', '生成历史'].map(label => <button key={label} className={filter === label ? 'active' : ''}
        onClick={() => {
          if (label === '生成历史') setStatus('');
          else setOrigin('');
          changeFilter(setFilter, label);
        }}>{label}</button>)}
      <ActionMenu icon="filter" title="筛选素材" className={filtered ? 'filtered' : ''} width={212} closeOnClick={false}>
        <div className="filter-header">
          <b>筛选素材</b>
          <Button disabled={!filtered} onClick={() => {
            clearFilters();
            if (generating) setSelection(null);
            else if (picked) setPicked(new Set());
          }}>清空筛选</Button>
        </div>
        <RadioList label="素材类型" value={type} change={v => changeFilter(setType, v)}
          options={[['', '全部类型'], ['image', '图片'], ['video', '视频'], ['audio', '音频'], ...Object.entries(imagePresetLabels)]}/>
        <RadioList label="引用状态" value={usage} change={v => changeFilter(setUsage, v)}
          options={[['', '全部引用'], ['used', '已引用'], ['unused', '未引用']]}/>
        {history ? <RadioList label="来源素材" value={origin} change={v => changeFilter(setOrigin, v)}
          options={[['', '全部来源'], ...sources.map(g => [g.id, g.name + (names.get(g.name) > 1 ? ' · ' + g.id.slice(-8) : '') + '（' + g.count + '）'])]}/>
          : <RadioList label="生成状态" value={status} change={v => changeFilter(setStatus, v)}
            options={[['', '全部状态'], ['pending', '未生成'], ['ready', '已有素材']]}/>}
      </ActionMenu>
      <ActionMenu icon="sort" title="素材排序" className={sort !== 'time' || direction !== 'desc' ? 'filtered' : ''} width={160} closeOnClick={false}>
        <RadioList label="排序依据" value={sort} change={setSort}
          options={[['time', '生成时间'], ['name', '名称'], ['clip', '片段顺序']]}/>
        <RadioList label="排序方向" value={direction} change={setDirection} options={[['asc', '递增'], ['desc', '递减']]}/>
      </ActionMenu>
    </div>
    <div className="library-body" data-cursor-scroll="assets" onScroll={e => e.currentTarget.querySelector('.shot-menu:popover-open')?.hidePopover()}>
      <LibraryMasonry cards={cards} highlight={highlight} renderCard={({ asset: a, preset: p }, cardRef) => {
        if (p) return renderPreset(p);
        const used = usedBy.get(a.id) || [];
        const audio = a.type === 'audio';
        const group = groups.get(versionRoot(a));
        const { initialPrompt } = assetGeneration(a, project.assetPrompts);
        const key = 'asset-' + a.id;
        const active = picked ? picked.has(key) : selected?.sourceId === a.id;
        const inProgress = regenerating.has(a.id);
        return <AssetCard key={key} asset={a} cardRef={cardRef} onContextMenu={openContextMenu}
          className={'asset' + (cardRef ? ' located' : '') + (active ? ' used' : '')}
          onInfo={onInfo} editing={editing.has(a.id)} queued={!inProgress && queuedIds.has(a.id)}
          button={{
            style: { aspectRatio: !audio && a.resolution ? a.resolution.replace('x', ' / ') : undefined },
            draggable: !picked,
            onDragStart(e) {
              e.dataTransfer.effectAllowed = 'copy';
              e.dataTransfer.setData(assetType, a.id);
            },
            'aria-label': (picked ? '切换选择 ' : audio ? '试听音频 ' : a.type === 'video' ? '全屏播放视频 ' : '全屏查看图片 ') + a.name,
            onClick: () => picked ? toggle(key) : audio ? useAsset(a) : previewMedia(shown, a),
          }}
          footer={<>
            <small>{history && group.count > 1 && (group.current === a.id ? '当前 · ' : '历史 · ')}
              {audio ? '音频' : a.resolution?.replace('x',' × ') || '读取尺寸中'}</small>
            <div className="refs">
              {project.music?.id === a.id ? '音乐轨' : !used.length ? '未引用' :
                <ActionMenu className="ref-count" icon={null} width={168} title={a.name + ' · 查看引用片段'}
                  label={<>引用 {used.length}<Icon name="up" size={12}/></>}>
                  {used.map(i => <Button key={clips[i].id} onClick={() => select(clips[i])}>
                    片段 #{number(i)} <small>{timecode(clips[i].start)}</small>
                  </Button>)}
                </ActionMenu>}
            </div>
          </>}>
          {inProgress && <button type="button" className="regeneration-status" title="打开队列管理" onClick={openQueue}>正在重新生成</button>}
          {picked && <input type="checkbox" aria-label={'选择 ' + a.name} checked={active} onChange={() => toggle(key)}/>}
          <ActionMenu title={a.name + ' 素材菜单'} width={144}>
            {initialPrompt.trim() && <Button icon="spark" onClick={() => regenerateAsset(a)}>重新生成</Button>}
            {history && <Button icon="check" disabled={group.current === a.id && !otherVersions.has(group.id)}
              onClick={() => applyVersion(a)}>设为当前版本</Button>}
            <Button icon="clock" disabled={!group.hasHistory} onClick={() => showHistory(a)}>查看历史版本</Button>
            {!audio && canApply && !picked && <Button icon={a.type} onClick={() => useAsset(a)}>用作片段画面</Button>}
            {a.type === 'image' && <>
              <Button icon="import" onClick={() => replaceImage(a.id)}>替换图片</Button>
              <Button icon="edit" onClick={() => createImage({ imageId: a.id, initialPrompt })}>编辑图片</Button>
            </>}
            <Button icon="download" onClick={() => onDownload(a)}>下载</Button>
            <Button icon="trash" className="danger" disabled={!!progress}
              onClick={() => confirmDelete([a.id], () => { if (picked?.has(key)) toggle(key); })}>删除</Button>
          </ActionMenu>
        </AssetCard>;
      }}/>
      {!shown.length && !presets.length && <p className="empty">{filtered ? '没有符合条件的素材' : filter === '全部' ? '拖入图片、视频或音频上传' : '生成的素材将保存在这里'}</p>}
    </div>
    <div className="asset-batch" data-manage={managing || undefined}>
      {picked ? <label className="bar selection-count">
        <input type="checkbox" aria-label="全选" title={all ? '取消全选' : '全选'} disabled={!total} checked={all}
          ref={el => { if (el) el.indeterminate = count > 0 && !all; }}
          onChange={() => setPicked(new Set(all ? [] : generating
            ? available.map(presetKey) : shown.map(a => 'asset-' + a.id)))}/>
        <small aria-live="polite">{progress || <>已选 {count} / {total}</>}</small>
      </label> : <small>{presets.length && !shown.length ? '点击占位卡片填写生成参数' : '拖到片段或参考区添加引用'}</small>}
      <div className="bar">
        {generating ? <Button className="primary" icon="spark" disabled={!!progress || !toGenerate.length}
          onClick={() => generatePresets(toGenerate, () => { setSelection(null); setStatus(''); })}>
          批量生成 ({toGenerate.length})
        </Button> : managing ? <>
          <Button className="batch-download" icon="download" title="批量下载" disabled={!chosen.length || !!progress} onClick={archive}/>
          <Button className="danger" icon="trash" title="删除" disabled={!chosen.length || !!progress}
            onClick={() => confirmDelete(chosen.map(a => a.id), () => setPicked(new Set()))}/>
        </> : <ActionMenu icon="spark" className="primary" title="AI 生成" label={<>AI 生成<Icon name="up"/></>} width={164}>
          <Button icon="image" onClick={() => { resetFilters(); createImage(); }}>AI生图</Button>
          <Button icon="video" disabled={!selected || busy} title={selected ? '为当前片段生成视频' : '请先选择片段'}
            aria-label="AI生视频" onClick={() => createVideo(selected)}>AI生视频</Button>
          <Button icon="music" onClick={() => { resetFilters(); createAudio(); }}>AI生音频</Button>
          <Button icon="spark" disabled={!available.length} onClick={() => {
            setStatus('pending');
            setSelection({ mode: 'generate', ids: new Set(available.map(presetKey)) });
          }}>AI批量生成</Button>
        </ActionMenu>}
        {picked ? <Button className="secondary cancel-selection" icon="close" title="取消" onClick={() => {
          if (generating) setStatus('');
          setSelection(null);
        }}/> : <Button className="secondary" disabled={!total}
          onClick={() => setSelection({ mode: 'manage', ids: new Set() })}>多选</Button>}
      </div>
    </div>
  </aside>;
}

function Duration({ value, change }) {
  const [draft, setDraft] = useState(null);
  return <input type="number" min=".1" step=".1" value={draft ?? value}
    onChange={e => setDraft(e.target.value)}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    onBlur={() => { if (Number(draft) > 0 && Number.isFinite(+draft)) change(+draft); setDraft(null); }} />;
}

const referenceType = 'application/x-storyboard-reference';

function CopyProjectInfo({ copy, error, share }) {
  const [status, setStatus] = useState('');
  const label = share ? '工程地址' : '项目信息';
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = setTimeout(() => setStatus(''), 1800);
    return () => clearTimeout(timer);
  }, [status]);
  async function handleCopy() {
    setStatus('copying');
    try { await copy(); setStatus('copied'); }
    catch (e) { setStatus(''); error('复制' + label + '失败 · ' + e.message); }
  }
  return <Button className="secondary" disabled={status === 'copying'} onClick={handleCopy}
    icon={status === 'copied' ? 'check' : share ? 'external' : 'copy'} aria-live="polite">
    {status === 'copied' ? '已复制' + label : status === 'copying' ? '正在复制…' : share ? '分享工程地址' : '复制项目信息'}
  </Button>;
}

export function VideoInfo({ asset, label, close }) {
  const uploaded = !!asset.uploadedClipId;
  const { canvas, execution } = videoHistoryLinks(asset);
  const task = uploaded ? {} : asset.videoTask || {};
  const form = !uploaded && asset.videoPrompt;
  const settings = form && [form.model, form.quality && form.quality + 'P', form.aspect,
    form.duration && form.duration + ' 秒', form.enableSound && (form.enableSound === 'on' ? '原声开启' : '原声关闭')];
  const rows = [
    [uploaded ? '文件名' : '素材名称', asset.name],
    [asset.editSourceId ? '合并时间' : uploaded ? '上传时间' : '生成时间', asset.generatedAt && new Date(asset.generatedAt).toLocaleString('zh-CN', { hour12: false })],
    ['视频规格', [asset.resolution, asset.duration > 0 && asset.duration + ' 秒'].filter(Boolean).join(' · ')],
    ['生成服务', task.plugin === 'libtv' ? 'LibTV' : task.plugin],
    ['生成参数', settings && settings.filter(Boolean).join(' · ')],
    ['画布 UUID', task.projectUuid], ['任务 ID', task.taskId],
    ['节点 ID', task.nodeKey], ['节点名称', task.nodeName],
    ['工作流 ID', task.workflowId], ['执行 ID', task.executionId],
    ['本地路径', isLocalVideo(asset.url) && asset.url], ['远端地址', task.remoteUrl],
  ];
  return <Modal title={label + (uploaded ? ' · 文件信息' : ' · 生成信息')} className="video-info" close={close}>
    {(canvas || execution) && <div className="video-links">
      {canvas && <a href={canvas} target="_blank" rel="noopener noreferrer">打开 LibTV 画布 <Icon name="external"/></a>}
      {execution && <a href={execution} target="_blank" rel="noopener noreferrer">打开工作流执行记录 <Icon name="external"/></a>}
    </div>}
    {asset.editSourceId ? <small>由原视频和选区修改结果合并生成。</small> : uploaded ? <small>手动上传的成片，没有生成任务。</small>
      : !execution && !canvas ? <small>此版本未记录可打开的画布或工作流执行信息。</small>
      : !execution ? <small>此版本缺少工作流 ID 或原执行 ID。</small>
      : !canvas && task.plugin === 'libtv' && <small>此版本未记录有效的画布 UUID。</small>}
    <dl>{rows.filter(([, value]) => value).map(([name, value]) =>
      <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    {form?.prompt && <details><summary>生成提示词</summary><p>{form.prompt}</p></details>}
  </Modal>;
}

function ClipVideoHistory({ assets, clip, change, showVideoInfo, uploadClipVideo, uploading }) {
  const input = useRef(null);
  const versions = useMemo(() => clipVideoHistory(assets, clip.id), [assets, clip.id]);
  return <div className="clip-history" role="group" aria-label="历史版本">
    <div className="bar">
      <div className="field-title">历史版本 <small>{versions.length}</small></div>
      <input hidden type="file" accept=".mp4,.webm,.mov,.m4v" ref={input} onChange={e => {
        const file = e.target.files[0];
        e.target.value = '';
        if (file) uploadClipVideo(clip.id, file);
      }}/>
      <Button className="secondary" icon="import" disabled={!!uploading} onClick={() => input.current.click()}>
        {uploading === clip.id ? '上传中…' : '上传成片'}
      </Button>
    </div>
    {!versions.length && <small>此片段暂无成片</small>}
    {versions.map((asset, index) => {
      const current = asset.id === clip.sourceId;
      const label = (asset.editSourceId ? '修改 ' : asset.uploadedClipId ? '上传 ' : '版本 ') + number(versions.length - index - 1);
      const detail = asset.uploadedClipId || !asset.generatedAt ? asset.name
        : new Date(asset.generatedAt).toLocaleString('zh-CN', { hour12: false });
      const info = asset.uploadedClipId ? '文件信息' : '生成信息';
      return <div key={asset.id} className="clip-version">
        <AssetButton asset={asset} side="left" aria-pressed={current} aria-label={label + ' · ' + detail}
          onClick={() => { if (!current) change({ sourceId: asset.id }); }}>
          <span>
            <b>{label}{current && <em>当前</em>}</b>
            <small title={detail}>{detail}</small>
          </span>
          {asset.duration > 0 && <small>{asset.duration} 秒</small>}
        </AssetButton>
        <Button className="version-info" aria-haspopup="dialog" aria-label={label + ' ' + info}
          onClick={() => showVideoInfo(asset, label)}>{info}</Button>
      </div>;
    })}
  </div>;
}

export function Inspector({ openBoard, editQueue, cover, showVideoInfo, uploadClipVideo, uploading, copyProjectInfo, shareProject, unbindCanvas, subtitleFocus, dropReference, locateImage, upload, project, exports, previewMedia, onMention, selected, tab, setTab, update, sync, error, createVideo, busy, select, createImage, createAudio, regenerateAsset, jobs }) {
  const subtitleInput = useRef(null);
  useLayoutEffect(() => {
    const input = subtitleInput.current;
    if (!subtitleFocus || !input) return;
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [subtitleFocus]);
  const { clips, assets } = project;
  const drop = useFileDrop(upload, (id, slot) => {
    const asset = assets.find(a => a.id === id);
    if (asset && selected) dropReference(selected, asset, slot);
  });
  const i = clips.indexOf(selected);
  const form = selected?.videoPrompt;
  const change = patch => {
    const version = selected.storyboard?.versions.find(v => v.id === patch.sourceId);
    if (version) return update({ clips: switchMovie(clips, selected.id, version.id, version.duration, version.gridId) });
    const apply = p => ({ ...p, clips: p.clips.map(c => c.id === selected.id ? { ...c, ...patch } : c) });
    if ('videoPrompt' in patch || 'resolution' in patch) sync(apply);
    else update({ clips: apply(project).clips }, 'subtitle' in patch ? 'subtitle-' + selected.id : undefined);
  };
  const frames = form?.mode === 'frames2video';
  const changeForm = patch => {
    try { change({ videoPrompt: editVideoForm(form, patch, assets) }); }
    catch (e) { error(e.message); }
  };
  const [dropTarget, setDropTarget] = useState(null);
  const mixed = selected ? references(selected, assets) : [];
  const refs = form ? form.assetIds.map(id => mixed.find(a => a.id === id)) : [];
  const slots = selected ? referenceSlots(selected, project, refs, jobs) : [];
  const pendingCount = slots.filter(a => a?.pending).length;
  function regenerateButton(asset) {
    if (!assetGeneration(asset, project.assetPrompts).initialPrompt.trim()) return null;
    const pending = jobs.some(j => j.referenceTarget && (asset.promptId
      ? j.referenceTarget.versionRootId === versionRoot(asset)
      : j.referenceTarget.clipId === selected.id && (j.referenceTarget.refId ?? j.referenceTarget.assetId) === asset.id));
    return <Button className="ref-regenerate" icon="spark" title={pending ? '重新生成中' : '重新生成'}
      disabled={pending} onClick={() => regenerateAsset(asset, selected)}/>;
  }
  function placeholder({ pending: preset, job }) {
    const audio = preset.type === 'voice';
    const label = audio ? '音色' : imagePresetLabels[preset.type] || '图片';
    const action = audio ? '生成音频' : '生成片段参考图';
    return <div key={preset.id ? 'preset-' + preset.id : 'clip-prompt'} className="ref-card">
      <button className="ref-preset" data-type={preset.type} title={label + ' · ' + preset.name + '\n' + preset.prompt}
        aria-label={(job ? queueLabels[job.status] : action) + ' · ' + label + ' · ' + preset.name}
        disabled={!!job} aria-busy={job && job.status === 'running'}
        onClick={() => audio ? createAudio(preset)
          : createImage({ clip: selected, preset: preset.id ? preset : undefined, initialPrompt: preset.prompt })}>
        {job?.status === 'running' && <Loader/>}
        <PresetLabel type={preset.type} job={job} size={14}>{label}</PresetLabel>
      </button>
      <small title={preset.name}>{preset.name}</small>
    </div>;
  }
  const frameNames = ['首帧', '尾帧'];
  function referenceDrop(slot) {
    const target = slots[slot];
    return {
      className: (target ? 'ref-card' : 'ref-upload') + (dropTarget === slot ? ' ref-target' : ''),
      onDragOver(e) {
        if (!e.dataTransfer.types.includes(referenceType)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDropTarget(slot);
      },
      onDragLeave(e) {
        if (!e.currentTarget.contains(e.relatedTarget)) setDropTarget(null);
      },
      onDrop(e) {
        if (!e.dataTransfer.types.includes(referenceType)) return;
        e.preventDefault();
        e.stopPropagation();
        setDropTarget(null);
        const id = e.dataTransfer.getData(referenceType);
        if (!target) {
          if (frames && refs.length === 1 && refs[0].id === id) changeForm({ tailOnly: slot === 1 });
          return;
        }
        const assetIds = reorderReferences(form.assetIds, id, target.id);
        if (assetIds !== form.assetIds) changeForm({ assetIds });
      },
    };
  }
  return <aside className="inspector" data-cursor-anchor="inspector">
    <div className="tabs">{['项目信息','片段信息'].map((name, i) =>
      <button className={tab === i ? 'active' : ''} key={name} onClick={() => setTab(i)}>{name}</button>)}</div>
    {tab === 0 ? <div className="form" data-cursor-scroll="project-info">
      <label>项目标题<input value={project.title} onChange={e => update({ title: e.target.value }, 'title')}/></label>
      <CopyProjectInfo share copy={shareProject} error={error}/>
      {cover}
      <label>注释<textarea rows={4} value={project.notes} onChange={e => update({ notes: e.target.value }, 'notes')}/></label>
      <Size value={project.resolution} onChange={resolution => update({ resolution })}/>
      <Choices label="导出比例" values={['', ...canvasAspects]} value={project.exportAspect || ''}
        change={exportAspect => update({ exportAspect })}/>
      <div className="bar"><small>导出分辨率</small><b>{exportSize(project).join(' × ')}</b></div>
      <Choices label="画面适配方式" values={['contain', 'cover']} labels={{ contain: '等比留边', cover: '裁剪填充' }}
        value={project.frameFit || 'contain'} change={frameFit => update({ frameFit })}/>
      <div className="bar"><small>总时长</small><b>{timecode(end(clips.at(-1)))}</b></div>
      <div className="bar"><small>片段</small><b>{clips.length}</b><small>素材</small><b>{assets.length}</b></div>
      <CopyProjectInfo copy={() => copyProjectInfo(project)} error={error}/>
      {!window.AgentSpaces.shared && window.electronAPI?.isElectron && <Button className="secondary" icon="folder"
        onClick={() => openProjectFolder(project.boardId).catch(e => error('打开项目文件夹失败 · ' + e.message))}>
        打开项目文件夹
      </Button>}
      <small>生成工作流 · video_generator</small>
      {!window.AgentSpaces.shared && <div className="bar"><small>LibTV 画布</small>
        <Button className="secondary" onClick={unbindCanvas}>解除绑定</Button>
      </div>}
      <ExportHistory exports={exports} boardId={project.boardId} />
    </div> : !selected ? <div className="empty">在时间线上选择片段{clips.length > 0 && <button onClick={() => select(clips[0])}>选择第一个片段</button>}</div>
      : <><div className="form" data-cursor-scroll="clip-info">
        <div className="bar"><strong>片段 {number(i)}</strong><small>{timecode(selected.start)} – {timecode(end(selected))}</small></div>
        {editQueue}
        <div className="fields" key={selected.id}>
          <label>时长（秒）<Duration value={selected.duration} change={v => update({ clips: resize(clips, i, v) })} /></label>
          <GroupedSelect label="分辨率" {...clipSizeOptions(selected)} placeholder="选择分辨率"
            format={size => size.replace('x', ' × ')} onChange={resolution => {
              const quality = String(Math.min(...resolution.split('x').map(Number)));
              change({ resolution, videoPrompt: { ...form, quality } });
            }}/>
        </div>
        <div><div className="field-title">视频提示词</div><Prompt clip={selected} clips={clips} clipIndex={i} select={select}
          presets={project.assetPrompts} assets={assets} change={change} onError={error} onMention={onMention}/></div>
        <div {...drop}><div className="field-title">参考素材 <small>{refs.length}{pendingCount > 0 && ' · 待生成 ' + pendingCount}</small></div>
          <div className="ref-list">{slots.map((a, slot) => a?.pending ? placeholder(a) : !a ?
            <button key={'empty-' + slot} {...referenceDrop(slot)} data-frame={slot} title={'上传' + frameNames[slot]}
              onClick={() => upload(null, slot)}><Icon name="plus" />{frameNames[slot]}</button>
            : <AssetCard key={a.id} asset={a} compact {...referenceDrop(slot)}
              button={{
                'aria-label': (a.type === 'video' ? '全屏播放 ' : a.type === 'audio' ? '试听 ' : '在素材库定位 ') + a.name,
                'aria-description': frames ? '拖动互换首尾帧' : refs.length > 1 ? '拖拽排序' : undefined,
                onClick: () => a.type === 'image' ? locateImage(a.id) : previewMedia(refs, a),
              }}
              draggable={frames || refs.length > 1}
              onDragStart={e => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData(referenceType, a.id);
              }}
              onDragEnd={() => setDropTarget(null)}>
              {frames && slot < 2 ? <button className="frame-upload" title={'替换' + frameNames[slot]}
                onClick={() => upload(null, slot)}><Icon name="import" size={11}/>{frameNames[slot]}</button>
                : <span>Mixed {mixed.indexOf(a) + 1}</span>}
              {regenerateButton(a)}
              <Button icon="close" title="移除引用" onClick={() => changeForm({
                assetIds: form.assetIds.filter(id => id !== a.id),
                prompt: removeMention(selected, a),
              })} />
            </AssetCard>)}
            {(!frames || refs.length < 2) && <ActionMenu className="ref-upload" icon="plus" title="上传/新建" label="上传/新建" width={156}>
              <Button icon="import" onClick={() => upload(null, frames ? (form.tailOnly ? 0 : refs.length) : undefined)}>上传素材</Button>
              <Button icon="spark" onClick={() => createImage({ clip: selected, initialPrompt: imageDescription(selected, assets) })}>生成片段参考图</Button>
            </ActionMenu>}
            {!frames && !slots.length && <small>拖入文件或输入 @ 选择素材</small>}
          </div>
          {mixed.some(a => a.type === 'audio') && <small>原声已开启 · {mixed.map((a, i) => a.type === 'audio'
            ? 'Mixed ' + (i + 1) + ' ' + (a.speakerName || a.name) : null).filter(Boolean).join('、')}</small>}
        </div>
        <ShotImageList openBoard={openBoard} clip={selected} project={project} jobs={jobs} createImage={createImage} change={change}/>
        <VideoSettings key={'settings-' + selected.id} clip={selected} change={changeForm} hasAudio={mixed.some(a => a.type === 'audio')}/>
        <label>字幕<textarea ref={subtitleInput} rows={3} placeholder="输入当前片段的字幕" value={selected.subtitle} onChange={e => change({ subtitle: e.target.value })}/></label>
        <ClipVideoHistory showVideoInfo={showVideoInfo} assets={assets} clip={selected} change={change} uploadClipVideo={uploadClipVideo} uploading={uploading}/>
      </div>
      <div className="generate">
        <small>LibTV · {form.model}　/　剪辑 {selected.duration} 秒 · 生成 {generationDuration(selected)} 秒</small>
        <Button className="primary" icon="spark" disabled={busy} onClick={() => createVideo(selected)}>{busy ? '生成队列中' : '生成视频'}</Button>
      </div></>}
  </aside>;
}
