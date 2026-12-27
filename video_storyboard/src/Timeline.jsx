import { useEffect, useRef, useState } from 'react';
import { boundary, end, insert, number, remove, reorderClips, timecode } from './model.js';
import { Button, Icon, Thumb } from './ui.jsx';
import { progressOf, timelineJobs } from './queueView.js';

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
  const label = image && status === 'running' ? '出图中' : image && status === 'completed' ? '已出图' : text;
  const percent = status === 'running' && job.progress?.total ? progressOf([job]) + '%' : '';
  const title = [job && (image ? '参考图' : '视频'), label, percent, job?.error].filter(Boolean).join(' · ');
  return { status, icon, label, percent, title };
}

export default function Timeline({ project, update, selected, selection, batch, select, time, seek, music, pause, replace, records, preparing }) {
  const { assets, clips, tracks } = project;
  const jobs = timelineJobs(records, preparing);
  const [ratio, setRatio] = useState(null);
  const [target, setTarget] = useState(null);
  const [slot, setSlot] = useState(null);
  const clipType = 'application/x-storyboard-clip';
  const assetType = 'application/x-storyboard-asset';
  const total = end(clips.at(-1));
  const [width, setWidth] = useState(500);
  const [zoom, setZoom] = useState(1);
  const [menu, setMenu] = useState(null);
  const [drag, setDrag] = useState(null);
  const viewport = useRef(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [menu]);
  const scale = drag?.scale ?? Math.max(width / (total || 15), 12) * zoom;
  const length = Math.max(width, total * scale);
  const interval = Math.max([0.5, 1, 2, 5, 10].find(n => n * scale > 47), Math.floor(total / 1000));
  const position = c => ({ left: c.start * scale, width: c.duration * scale });
  function add(index) {
    const next = insert(project, index);
    update({ clips: next });
    select(next[index]);
    setMenu(null);
  }
  function cut(index) {
    const next = remove(clips, index);
    update({ clips: next });
    select(next[Math.min(index, next.length - 1)]);
    setMenu(null);
  }
  function scrub(event) {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    seek(Math.max(0, Math.min(x / scale, total)));
  }
  return <div className="timeline" onPointerDownCapture={e => {
    if (!e.target.closest('.handle.ratio')) setRatio(null);
  }} onKeyDown={e => { if (e.key === 'Escape') setRatio(null); }}>
    <div className="bar">
      <strong><Icon name="timeline" />时间线</strong>
      <small>{clips.length} 个片段</small>
      <Button icon="spark" className="batch-open" disabled={!clips.length} onClick={batch}>批量生成{selection.length > 1 && ' · ' + selection.length}</Button>
      <div className="spacer" />
      <Button title="缩小" icon="minus" disabled={zoom <= 1} onClick={() => setZoom(zoom / 2)} />
      <button className="zoom" onClick={() => setZoom(1)} title="适应时间线">{zoom * 100}%</button>
      <Button title="放大" icon="plus" disabled={zoom >= 64} onClick={() => setZoom(zoom * 2)} />
      <Button className="secondary" icon="plus" onClick={() => add(clips.length)}>片段</Button>
    </div>
    <div className="lanes">
      <div className="tracknames">
        <div className="ruler" />
        {[['subtitles', 'caption', '字幕'], ['video', 'film', '视频'], ['music', 'audio', '音乐']].map(([key, cls, label]) =>
          <div className={cls} key={key}>
            <Button icon={tracks[key] ? 'eye' : 'hidden'} title={(tracks[key] ? '隐藏' : '显示') + label + '轨'}
              aria-pressed={tracks[key]} onClick={() => update({ tracks: { ...tracks, [key]: !tracks[key] } })} />
            {label}
          </div>)}
      </div>
      <div className="viewport" ref={viewport} onScroll={() => setMenu(null)}>
        <div style={{ width: length, position: 'relative' }} onClick={e => {
          if (e.target === e.currentTarget || e.target.classList.contains('track')) select(null);
        }}>
          <div className="ruler" onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId);
            select(null);
            scrub(e);
          }} onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e); }}>
            {Array.from({ length: Math.ceil(length / scale / interval) }, (_, i) =>
              <span key={i} style={{ left: i * interval * scale }}>{timecode(i * interval).slice(0, interval < 1 ? 7 : 5)}</span>)}
          </div>
          <div className="track caption" data-muted={!tracks.subtitles}>{clips.map(c => <button key={c.id} style={position(c)} onClick={e => select(c, e)}>
            {c.subtitle || '＋ 字幕'}</button>)}</div>
          <div className="track film" data-muted={!tracks.video}
            onDragOver={e => {
              if (!e.dataTransfer.types.includes(clipType)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              const t = (e.clientX - e.currentTarget.getBoundingClientRect().left) / scale;
              const index = clips.findIndex(c => t < c.start + c.duration / 2);
              setSlot(index < 0 ? clips.length : index);
            }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setSlot(null); }}
            onDrop={e => {
              if (!e.dataTransfer.types.includes(clipType)) return;
              e.preventDefault();
              const id = e.dataTransfer.getData(clipType);
              const next = reorderClips(clips, id, slot);
              setSlot(null);
              if (next === clips) return;
              update({ clips: next });
              select(next.find(c => c.id === id));
            }}>{clips.map((c, i) => {
            const asset = assets.find(a => a.id === c.sourceId);
            const { status, icon, label, percent, title } = shotStatus(jobs.get(c.id), asset);
            const next = clips[i + 1];
            const paired = next && ratio === c.id;
            const adjusting = paired ? null : next && selected === next.id ? next.id : c.id;
            return <div className={'shot' + (selection.includes(c.id) ? ' chosen' : '') + (target === c.id ? ' dropping' : '')}
              key={c.id} style={position(c)} onDragOver={e => {
                if (!e.dataTransfer.types.includes(assetType)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                setTarget(c.id);
              }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setTarget(null); }}
              onDrop={e => {
                e.preventDefault();
                setTarget(null);
                const picked = assets.find(a => a.id === e.dataTransfer.getData(assetType));
                if (picked) { setRatio(null); replace(c, picked); select(c); }
              }}>
              <button className="shot-body" data-status={status} aria-busy={status === 'running'}
                aria-label={'片段 ' + number(i) + '，' + c.duration + ' 秒，' + title} draggable onDragStart={e => {
                pause();
                setMenu(null);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData(clipType, c.id);
              }} onDragEnd={() => setSlot(null)} title={'片段 ' + number(i) + ' · ' + title} aria-pressed={selection.includes(c.id)}
                onClick={e => select(selected === c.id && selection.length === 1 && !e.shiftKey ? null : c, e)}>
                {asset && <Thumb asset={asset} />}
                <b>{number(i)}</b><span className="shot-duration">{c.duration}s</span>
                <span className="shot-status" aria-hidden="true">
                  {icon ? <Icon name={icon} size={12}/> : <i className="shot-loader" />}
                  <span className="shot-label">{label}</span>
                  {percent && <span className="shot-percent">{percent}</span>}
                </span>
              </button>
              <Button icon="more" className="actions" title={'片段 ' + number(i) + ' 菜单'} onClick={e => {
                const rect = e.currentTarget.getBoundingClientRect();
                setMenu({ i, x: rect.right - 115, y: rect.top - 115 });
              }} />
              <button className={'handle' + (paired ? ' ratio' : '')} aria-pressed={!!paired}
                title={paired ? '调整相邻片段时长比例，双击退出' : next ? '拖动调时，双击调整相邻片段比例' : '调整末段时长'}
                onDoubleClick={() => { if (next) setRatio(paired ? null : c.id); }}
                onPointerDown={e => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  pause();
                  setDrag({ clips, scale, x: e.clientX, i, group: Symbol() });
                }}
                onPointerMove={e => {
                  if (drag?.i !== i || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const delta = Math.round((e.clientX - drag.x) / drag.scale * 10) / 10;
                  update({ clips: boundary(drag.clips, i, adjusting, delta) }, drag.group);
                }}
                onLostPointerCapture={() => setDrag(null)}
                onKeyDown={e => {
                  if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
                  e.preventDefault();
                  update({ clips: boundary(clips, i, adjusting, e.key === 'ArrowLeft' ? -.1 : .1) });
                }} />
            </div>;
          })}
            {slot !== null && <div className="shot-insert" style={{ left: Math.min(length - 3, (clips[slot]?.start ?? total) * scale) }}/>}
          </div>
          <div className="track audio" data-muted={!tracks.music}>
            <button onClick={music}><Icon name={project.music ? 'music' : 'plus'} />{project.music?.name || '上传音乐'}</button>
            {project.music && <Button icon="close" title="移除音乐" onClick={() => update({ music: null })} />}
          </div>
          <div className="playhead" style={{ left: time * scale }} />
        </div>
      </div>
    </div>
    <div className="hint">{ratio ? '比例调节 · 拖动描边手柄分配两段时长，双击退出' : '拖动片段排序 · ⌘ / Ctrl 多选 · Shift 连选 · 双击手柄调整比例'}</div>
    {menu && <div className="shot-menu" style={{ left: menu.x, top: menu.y }} onPointerDown={e => e.stopPropagation()}>
      <button onClick={() => add(menu.i)}>向前插入</button>
      <button onClick={() => add(menu.i + 1)}>向后插入</button>
      <button className="danger" onClick={() => cut(menu.i)}>删除</button>
    </div>}
  </div>;
}
