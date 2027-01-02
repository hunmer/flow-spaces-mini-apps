import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { boundary, insert, number, remove, reorderClips, timecode } from './model.js';
import { ActionMenu, openContextMenu, Button, Icon, Loader, Thumb } from './ui.jsx';
import { fillEmptySubtitles } from './shotTimes.js';
import { progressOf, timelineJobs } from './queueView.js';
import { drawFilmstrip } from './filmstrip.js';
import { edgeScroller, timelineWindow, trackX } from './timelineScroll.js';

const projectBadges = {
  draft: ['clock', '添加片段后保存'],
  saved: ['check', '已保存'], saving: ['clock', '保存中'], failed: ['warning', '保存失败'],
  uploading: ['export', '正在上传…'], submitting: ['clock', '提交中，请勿关闭'],
};

const badges = {
  idle: ['image', '待生成'], ready: ['video', '已就绪'], preparing: ['clock', '提交中'],
  queued: ['clock', '排队中'], running: [null, '生成中'], pausing: ['pause', '暂停中'],
  paused: ['pause', '已暂停'], failed: ['warning', '失败'], cancelled: ['close', '已取消'],
  completed: ['check', '已完成'],
};

function shotStatus(job, asset) {
  const status = job?.status || (asset?.type === 'video' ? 'ready' : 'idle');
  const image = job?.kind === 'image';
  const [icon, text] = badges[status];
  const grid = job?.story?.type === 'grid';
  const label = grid && status === 'running' ? '故事板生成中' : job?.edit && ['preparing', 'queued', 'running'].includes(status) ? '片段修改中'
    : job?.edit && status === 'completed' ? '修改完成' : image && status === 'running' ? '出图中' : image && status === 'completed' ? '已出图' : text;
  const percent = status === 'running' && job.progress?.total ? progressOf([job]) + '%' : '';
  const title = [job && (grid ? '故事板' : image ? '参考图' : '视频'), label, percent, job?.error].filter(Boolean).join(' · ');
  return { status, icon, label, percent, title };
}

function TimelineHelp() {
  const id = useId();
  const [open, setOpen] = useState(false);
  return <div className="timeline-help" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
    <Button icon="help" aria-label="时间线快捷键和操作说明" aria-describedby={id}
      onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
      onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }} />
    {open && <div id={id} role="tooltip">
      <strong>时间线快捷键和操作</strong>
      <b>播放</b><span>空格播放或暂停，← / → 快退或快进 1 秒</span>
      <b>标记</b><span>M 编辑片段 Mark，右键打开片段菜单</span>
      <b>导出选区</b><span>I 设置起点，O 设置终点，Esc 清除选区</span>
      <b>缩放</b><span>Ctrl + 滚轮或双指缩放，点击顶部百分比复位</span>
      <b>多选</b><span>⌘ / Ctrl + 点击多选，Shift + 点击连选</span>
      <b>定位</b><span>点击时间尺跳转到对应位置</span>
      <b>排序</b><span>拖动视频片段到插入线处</span>
      <b>调时</b><span>选中片段后拖动手柄，单独调整时长</span>
      <b>调比例</b><span>双击手柄后拖动，分配相邻两段时长。再次双击或按 Esc 退出</span>
      <b>撤销</b><span>⌘ / Ctrl + Z</span>
      <b>重做</b><span>⌘ / Ctrl + Shift + Z 或 Ctrl + Y</span>
    </div>}
  </div>;
}

const clampZoom = value => Math.max(1, Math.min(64, value));

function useTimelineZoom(timeline, viewport, cancelDrag) {
  const [zoom, setZoom] = useState(1);
  const anchor = useRef(null);
  const pinch = useRef(null);

  // 记录指针下的时间位置，在轨道宽度更新后补偿滚动距离。
  useLayoutEffect(() => {
    if (!anchor.current) return;
    const view = viewport.current;
    const rect = view.firstElementChild.getBoundingClientRect();
    const { fraction, x } = anchor.current;
    view.scrollLeft += rect.left + fraction * rect.width - x;
    anchor.current = null;
  }, [zoom]);

  useEffect(() => {
    const panel = timeline.current, view = viewport.current;
    function scaleAt(factor, x, previousX = x) {
      const rect = view.firstElementChild.getBoundingClientRect();
      if (!rect.width) return;
      anchor.current = { fraction: (previousX - rect.left) / rect.width, x };
      setZoom(z => clampZoom(z * factor));
    }
    function wheel(e) {
      if (!e.ctrlKey || !e.deltaY) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? view.clientWidth : 1;
      scaleAt(Math.exp(-e.deltaY * unit * 0.003), e.clientX);
    }
    function touch(e) {
      if (e.touches.length !== 2) {
        if (!e.touches.length) pinch.current = null;
        return;
      }
      e.preventDefault();
      if (e.type === 'touchstart') cancelDrag();
      const [a, b] = e.touches;
      const distance = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      const x = (a.clientX + b.clientX) / 2;
      const last = pinch.current;
      if (e.type === 'touchmove' && last?.distance && distance) scaleAt(distance / last.distance, x, last.x);
      pinch.current = { distance, x };
    }
    const events = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
    panel.addEventListener('wheel', wheel, { passive: false });
    for (const type of events) view.addEventListener(type, touch, { passive: false });
    return () => {
      panel.removeEventListener('wheel', wheel);
      for (const type of events) view.removeEventListener(type, touch);
    };
  }, []);
  function changeZoom(value) {
    anchor.current = null;
    setZoom(clampZoom(value));
  }
  return { zoom, changeZoom, pinch };
}

function ReferenceStrip({ clip, byId, asset }) {
  const refs = clip.videoPrompt.assetIds.map(id => byId.get(id)).filter(a => a && a.type !== 'audio');
  if (asset?.type === 'image' && !refs.includes(asset)) refs.unshift(asset);
  if (!refs.length) return asset ? <Thumb asset={asset}/> : null;
  return <span className="shot-references" aria-hidden="true">
    {refs.map(a => <Thumb key={a.id} asset={a}/>)}
  </span>;
}

export function VideoStrip({ boardId, asset, duration, load, children }) {
  const canvas = useRef(null);
  const [strip, setStrip] = useState(null);
  useEffect(() => {
    let live = true;
    load(boardId, asset, () => live).then(result => { if (live) setStrip(result); })
      .catch(() => { if (live) setStrip(false); });
    return () => { live = false; };
  }, [boardId, asset.url, load]);
  useLayoutEffect(() => {
    if (!strip) return;
    const el = canvas.current;
    const paint = () => drawFilmstrip(el, strip, duration);
    const observer = new ResizeObserver(paint);
    observer.observe(el);
    return () => observer.disconnect();
  }, [strip, duration]);
  if (strip === false) return <Thumb asset={asset}/>;
  return strip ? <canvas ref={canvas} className="shot-filmstrip" aria-hidden="true"/> : children;
}

function Playhead({ clock, scale, viewport, scrubbing, scrubTime, drag, pinch }) {
  const time = useSyncExternalStore(clock.subscribe, clock.getTime, clock.getTime);
  useEffect(() => {
    // 最后一帧的 seek 可能在松手后才渲染，保留指针落点，避免再次补滚。
    if (scrubbing.current) return;
    if (time !== scrubTime.current && !drag && !pinch.current) clock.timeline.follow(viewport.current, time * scale);
    scrubTime.current = null;
  }, [time]);
  return <div className="playhead" style={{ transform: 'translateX(' + time * scale + 'px)' }}/>;
}

function RangeButtons({ clock, mark, total, disabled }) {
  const edge = () => clock.getTime() <= 0 ? -1 : clock.getTime() >= total ? 1 : 0;
  const position = useSyncExternalStore(clock.subscribe, edge, edge);
  return <>
    <Button title="设置起点 (I)" icon="markIn" disabled={disabled || position === 1} onClick={() => mark('i')} />
    <Button title="设置终点 (O)" icon="markOut" disabled={disabled || position === -1} onClick={() => mark('o')} />
  </>;
}

export default function Timeline({ loadStrip, editClip, mark, range, total, clearRange, project, byId, status, defaultModel, move, canUndo, canRedo, update, selected, selection, batch, chooseReference, reference, toggleReference, clearReference, select, clock, seek, music, pause, dropReference, records, preparing, onDownload }) {
  const { clips, tracks } = project;
  const subtitled = useMemo(() => fillEmptySubtitles(clips), [clips]);
  const chosen = useMemo(() => new Set(selection), [selection]);
  const [statusIcon, statusText] = projectBadges[status] || [];
  const jobs = useMemo(() => {
    const deleted = new Set(project.deletedAssetIds);
    return timelineJobs(records.filter(job => !deleted.has(job.video?.id)
      && !job.images?.every(image => deleted.has(image.id))), preparing);
  }, [project.deletedAssetIds, records, preparing]);
  const [ratio, setRatio] = useState(null);
  const [target, setTarget] = useState(null);
  const [slot, setSlot] = useState(null);
  const clipType = 'application/x-storyboard-clip';
  const assetType = 'application/x-storyboard-asset';
  const [width, setWidth] = useState(500);
  const [page, setPage] = useState(0);
  const [reordering, setReordering] = useState(null);
  const timeline = useRef(null);
  const [drag, setDrag] = useState(null);
  const lastDelta = useRef(0);
  const viewport = useRef(null);
  const scroller = useMemo(() => edgeScroller(), []);
  const scrubbing = useRef(false);
  const scrubTime = useRef(null);
  function cancelDrag() {
    scroller.stop();
    scrubbing.current = false;
    setDrag(null);
    setReordering(null);
    setSlot(null);
  }
  const { zoom, changeZoom, pinch } = useTimelineZoom(timeline, viewport, cancelDrag);
  useEffect(() => {
    window.addEventListener('blur', cancelDrag);
    return () => {
      window.removeEventListener('blur', cancelDrag);
      scroller.stop();
    };
  }, []);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(1, entry.contentRect.width)));
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  const zoomLabel = Math.round(zoom * 100) + '%';
  const scale = drag?.scale ?? Math.max(width / (total || 15), 12) * zoom;
  const length = Math.max(width, total * scale);
  function updatePage() {
    setPage(Math.floor(viewport.current.scrollLeft * 2 / width));
  }
  useLayoutEffect(() => {
    clock.timeline.sync(viewport.current);
    updatePage();
  }, [width, length, zoom]);
  const { indices, left, right } = timelineWindow(clips, width, scale, page, drag?.i ?? reordering);
  const interval = [0.5, 1, 2, 5, 10].find(n => n * scale > 47);
  const tick = interval * scale;
  const firstTick = Math.floor(left / tick);
  const tickCount = Math.max(0, Math.ceil(Math.min(length, right) / tick) - firstTick);
  const position = c => ({ left: c.start * scale, width: c.duration * scale });
  function add(index) {
    const next = insert(project, index, defaultModel);
    update({ clips: next });
    select(next[index]);
  }
  function cut(index) {
    const next = remove(clips, index);
    update({ clips: next });
    select(next[Math.min(index, next.length - 1)]);
  }
  function scrub(x) {
    scrubTime.current = Math.max(0, Math.min(x / scale, total));
    seek(scrubTime.current);
  }
  function insertionSlot(x) {
    const t = x / scale;
    const index = clips.findIndex(c => t < c.start + c.duration / 2);
    return index < 0 ? clips.length : index;
  }
  function dragClip(e) {
    if (!e.dataTransfer.types.includes(clipType)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    scroller.drag(viewport.current, e.clientX, x => setSlot(insertionSlot(x)));
  }
  function endReorder() {
    scroller.stop();
    setSlot(null);
  }
  return <div ref={timeline} className="timeline" data-cursor-anchor="timeline" tabIndex={-1} onPointerDownCapture={e => {
    if (!e.target.closest('button,input,textarea,select,[contenteditable=true]')) e.currentTarget.focus({ preventScroll: true });
    if (!e.target.closest('.handle.ratio')) setRatio(null);
  }} onKeyDown={e => {
    if (e.isComposing || e.altKey || e.metaKey || e.ctrlKey || e.target.closest('input,textarea,select,[contenteditable=true],.shot-menu')) return;
    const key = e.key.toLowerCase();
    if (key === 'escape') return ratio ? setRatio(null) : clearRange();
    if (!['i', 'o'].includes(key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) mark(key);
  }}>
    <div className="bar" data-cursor-anchor="timeline-actions">
      <strong><Icon name="timeline" />时间线</strong>
      <Button title="撤销时间线操作 (⌘/Ctrl+Z)" icon="undo" disabled={!canUndo} onClick={() => move('undo')} />
      <Button title="重做时间线操作 (⌘/Ctrl+Shift+Z)" icon="redo" disabled={!canRedo} onClick={() => move('redo')} />
      <RangeButtons {...{ clock, mark, total }} disabled={!clips.length}/>
      <Button title="取消选区 (Esc)" icon="clearRange" disabled={!range} onClick={clearRange} />
      <ActionMenu icon="spark" className="batch-open" title="批量生成" label="批量生成" width={250} disabled={!clips.length}>
        <Button icon="video" onClick={() => batch('batch')}>批量生成视频</Button>
        <Button icon="image" aria-label="批量生成故事板" onClick={() => batch('batch-grid')}>批量生成故事板（自动拆分并应用）</Button>
      </ActionMenu>
      <Button icon="video" className="reference-open" title={reference ? '替换参考视频 · ' + reference.file.name : '参考视频'}
        aria-label="参考视频" data-enabled={reference?.enabled} onClick={chooseReference}><span>参考视频</span></Button>
      {reference && <>
        <input className="reference-switch" type="checkbox" role="switch" aria-label="使用参考视频"
          title={reference.enabled ? '停用参考视频，保留文件' : '启用参考视频'}
          checked={reference.enabled} onChange={toggleReference}/>
        <Button className="reference-clear" icon="close" title="清空参考视频" onClick={clearReference}/>
      </>}
      <div className="spacer" />
      <Button title="缩小" icon="minus" disabled={zoom <= 1} onClick={() => changeZoom(zoom / 2)} />
      <button className="zoom" onClick={() => changeZoom(1)} title="适应时间线 · Ctrl + 滚轮或双指缩放">{zoomLabel}</button>
      <Button title="放大" icon="plus" disabled={zoom >= 64} onClick={() => changeZoom(zoom * 2)} />
      <Button className="secondary" icon="plus" onClick={() => add(clips.length)}>片段</Button>
    </div>
    <div className="lanes">
      <div className="tracknames" data-cursor-anchor="labels">
        <div className="ruler" />
        {[['subtitles', 'caption', '字幕'], ['video', 'film', '视频'], ['music', 'audio', '音乐']].map(([key, cls, label]) =>
          <div className={cls} key={key}>
            <Button icon={tracks[key] ? 'eye' : 'hidden'} title={(tracks[key] ? '隐藏' : '显示') + label + '轨'}
              aria-pressed={tracks[key]} onClick={() => update({ tracks: { ...tracks, [key]: !tracks[key] } })} />
            {label}
            {key === 'subtitles' && subtitled !== clips && <Button icon="spark" title="从台词补齐空字幕"
              onClick={() => update({ clips: subtitled })}/>}
          </div>)}
      </div>
      <div className="viewport" data-cursor-scroll="tracks" ref={viewport} onScroll={e => {
        if (scrubbing.current || drag || reordering != null) clock.timeline.sync(e.currentTarget);
        else clock.timeline.check(e.currentTarget);
        e.currentTarget.querySelector('.shot-menu:popover-open')?.hidePopover();
        updatePage();
      }}>
        <div style={{ width: length, position: 'relative' }} onClick={e => {
          if (e.target === e.currentTarget || e.target.classList.contains('track')) select(null);
        }}>
          <div className="ruler" data-cursor-anchor="ruler" onPointerDown={e => {
            if (!e.isPrimary || e.button !== 0 || pinch.current) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            scrubbing.current = true;
            select(null);
            scrub(trackX(viewport.current, e.clientX));
          }} onPointerMove={e => {
            if (scrubbing.current && e.isPrimary && e.currentTarget.hasPointerCapture(e.pointerId)) {
              scroller.drag(viewport.current, e.clientX, scrub);
            }
          }} onLostPointerCapture={cancelDrag}>
            {Array.from({ length: tickCount }, (_, i) =>
              <span key={firstTick + i} style={{ left: (firstTick + i) * tick }}>{timecode((firstTick + i) * interval).slice(0, interval < 1 ? 7 : 5)}</span>)}
          </div>
          <div className="track caption" data-cursor-anchor="captions" data-muted={!tracks.subtitles}>{indices.map(i => {
            const c = clips[i];
            return <button key={c.id} style={position(c)} title={c.subtitle || undefined} onClick={e => select(c, e, 'subtitle')}>
              {c.subtitle || '＋ 字幕'}</button>;
          })}</div>
          <div className="track film" data-cursor-anchor="film" data-muted={!tracks.video}
            onDragEnter={dragClip} onDragOver={dragClip}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) endReorder(); }}
            onDrop={e => {
              if (!e.dataTransfer.types.includes(clipType)) return;
              e.preventDefault();
              const id = e.dataTransfer.getData(clipType);
              const next = reorderClips(clips, id, insertionSlot(trackX(viewport.current, e.clientX)));
              endReorder();
              if (next === clips) return;
              update({ clips: next });
              select(next.find(c => c.id === id));
            }}>{indices.map(i => {
            const c = clips[i];
            const full = c.videoPrompt.mode === 'frames2video' && c.videoPrompt.assetIds.length >= 2;
            const asset = byId.get(c.sourceId);
            const references = <ReferenceStrip clip={c} byId={byId} asset={asset}/>;
            const { status, icon, label, percent, title } = shotStatus(jobs.get(c.id), asset);
            const next = clips[i + 1];
            const paired = next && ratio === c.id;
            const adjusting = paired ? null : next && selected === next.id ? next.id : c.id;
            return <div className={'shot' + (chosen.has(c.id) ? ' chosen' : '') + (!full && target === c.id ? ' dropping' : '')}
              key={c.id} style={position(c)} onContextMenu={openContextMenu} onDragOver={e => {
                if (full || !e.dataTransfer.types.includes(assetType)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                setTarget(c.id);
              }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setTarget(null); }}
              onDrop={e => {
                setTarget(null);
                if (full || !e.dataTransfer.types.includes(assetType)) return;
                e.preventDefault();
                const picked = byId.get(e.dataTransfer.getData(assetType));
                if (picked) { setRatio(null); if (dropReference(c, picked)) select(c); }
              }}>
              <button className="shot-body" data-status={status} aria-busy={status === 'running'}
                aria-label={'片段 ' + number(i) + '，' + c.duration + ' 秒，' + title} draggable onDragStart={e => {
                pause();
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData(clipType, c.id);
                setReordering(i);
              }} onDragEnd={() => { setReordering(null); endReorder(); }} title={'片段 ' + number(i) + ' · ' + title} aria-pressed={chosen.has(c.id)}
                onClick={e => select(selected === c.id && selection.length === 1 && !e.shiftKey ? null : c, e)}>
                {asset?.type === 'video'
                  ? <VideoStrip key={asset.url} boardId={project.boardId} asset={asset} duration={c.duration} load={loadStrip}>
                    {references}
                  </VideoStrip>
                  : references}
                <b>{number(i)}</b><span className="shot-duration">{c.duration}s</span>
                <span className="shot-status" aria-hidden="true">
                  {icon ? <Icon name={icon} size={12}/> : <Loader/>}
                  <span className="shot-label">{label}{percent && <span className="shot-percent"> {percent}</span>}</span>
                </span>
              </button>
              {c.mark && <button className="clip-mark" style={{ borderColor: c.mark.color }} title={c.mark.note || '编辑 Mark'}
                onClick={() => editClip(c, 'mark')}>{c.mark.note || 'Mark'}</button>}
              <ActionMenu width={148} title={'片段 ' + number(i) + ' 菜单'}>
                <button onClick={() => editClip(c, 'mark')}>{c.mark ? '编辑' : '添加'} Mark　M</button>
                <button disabled={asset?.type !== 'video'} onClick={() => editClip(c, 'videoEdit')}>视频编辑</button>
                <button onClick={() => add(i)}>向前插入</button>
                <button onClick={() => add(i + 1)}>向后插入</button>
                <Button icon="download" aria-label="下载视频" disabled={asset?.type !== 'video'}
                  title={asset?.type !== 'video' ? '当前片段没有视频' : undefined}
                  onClick={() => onDownload(asset, project.title + ' · 片段 ' + number(i))}>下载视频</Button>
                <button className="danger" onClick={() => cut(i)}>删除</button>
              </ActionMenu>
              <button className={'handle' + (paired ? ' ratio' : '')} aria-pressed={!!paired}
                title={paired ? '调整相邻片段时长比例，双击退出' : next ? '拖动调时，双击调整相邻片段比例' : '调整末段时长'}
                onDoubleClick={() => { if (next) setRatio(paired ? null : c.id); }}
                onPointerDown={e => {
                  if (!e.isPrimary || e.button !== 0 || pinch.current) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  pause();
                  const view = viewport.current;
                  lastDelta.current = 0;
                  // 固定原滚动上限，避免拖长末段时滚动范围随之无限增长。
                  setDrag({ clips, scale, x: e.clientX + view.scrollLeft, limit: view.scrollWidth - view.clientWidth, i, group: Symbol() });
                }}
                onPointerMove={e => {
                  if (pinch.current || !e.isPrimary || drag?.i !== i || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const view = viewport.current, x = e.clientX;
                  scroller.drag(view, x, () => {
                    // 手柄允许越过视口继续拉长末段，计算时计入滚动量。
                    const delta = Math.round((x + view.scrollLeft - drag.x) / drag.scale * 10) / 10;
                    if (delta === lastDelta.current) return;
                    lastDelta.current = delta;
                    update({ clips: boundary(drag.clips, i, adjusting, delta) }, drag.group);
                  }, drag.limit);
                }}
                onLostPointerCapture={cancelDrag}
                onKeyDown={e => {
                  if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
                  e.preventDefault();
                  update({ clips: boundary(clips, i, adjusting, e.key === 'ArrowLeft' ? -.1 : .1) });
                }} />
            </div>;
          })}
            {slot !== null && <div className="shot-insert" style={{ left: Math.min(length - 3, (clips[slot]?.start ?? total) * scale) }}/>}
          </div>
          <div className="track audio" data-cursor-anchor="audio" data-muted={!tracks.music}>
            <button onClick={music}><Icon name={project.music ? 'music' : 'plus'} />{project.music?.name || '上传音乐'}</button>
            {project.music && <Button icon="close" title="移除音乐" onClick={() => update({ music: null })} />}
          </div>
          {range && range.start > 0 && <div className="range-mask before" style={{ left: 0, width: range.start * scale }} />}
          {range && range.stop < total && <div className="range-mask after" style={{ left: range.stop * scale, right: 0 }} />}
          <Playhead {...{ clock, scale, viewport, scrubbing, scrubTime, drag, pinch }}/>
        </div>
      </div>
    </div>
    <div className="hint" data-cursor-anchor="stats">
      <TimelineHelp />
      <div className="timeline-stats">
        <span>{clips.length} 个片段</span>
        <span>总时长 {timecode(total)}</span>
        {range ? <button title="清除选区 (Esc)" onClick={clearRange}>I {timecode(range.start)} – O {timecode(range.stop)} ×</button> : <span>缩放 {zoomLabel}</span>}
      </div>
      {statusText && <span role="status" className="project-status" data-state={status}>
        <Icon name={statusIcon} size={13} />{statusText}
      </span>}
    </div>
  </div>;
}
