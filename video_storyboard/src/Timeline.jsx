import { useEffect, useRef, useState } from 'react';
import { boundary, end, insert, number, remove, timecode } from './model.js';
import { Button, Icon, Thumb } from './ui.jsx';

export default function Timeline({ project, update, selected, select, time, seek, music, pause }) {
  const { assets, clips } = project;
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
  return <div className="timeline">
    <div className="bar">
      <strong><Icon name="timeline" />时间线</strong>
      <small>{clips.length} 个片段</small>
      <div className="spacer" />
      <Button title="缩小" icon="minus" disabled={zoom <= 1} onClick={() => setZoom(zoom / 2)} />
      <button className="zoom" onClick={() => setZoom(1)} title="适应时间线">{zoom * 100}%</button>
      <Button title="放大" icon="plus" disabled={zoom >= 64} onClick={() => setZoom(zoom * 2)} />
      <Button className="secondary" icon="plus" onClick={() => add(clips.length)}>片段</Button>
    </div>
    <div className="lanes">
      <div className="tracknames">
        <div className="ruler" />
        <div className="caption"><Icon name="text" />字幕</div>
        <div className="film"><Icon name="video" />视频</div>
        <div className="audio"><Icon name="music" />音乐</div>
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
          <div className="track caption">{clips.map(c => <button key={c.id} style={position(c)} onClick={() => select(c)}>
            {c.subtitle || '＋ 字幕'}</button>)}</div>
          <div className="track film">{clips.map((c, i) => {
            const asset = assets.find(a => a.id === c.sourceId);
            const next = clips[i + 1];
            const single = selected === c.id || selected === next?.id || !next;
            return <div className={'shot' + (selected === c.id ? ' chosen' : '')} key={c.id} style={position(c)}>
              <button className="shot-body" title={'片段 ' + number(i)} onClick={() => select(selected === c.id ? null : c)}>
                {asset && <Thumb asset={asset} />}
                <b>{number(i)}</b><span>{c.duration}s</span>
              </button>
              <Button icon="more" className="actions" title={'片段 ' + number(i) + ' 菜单'} onClick={e => {
                const rect = e.currentTarget.getBoundingClientRect();
                setMenu({ i, x: rect.right - 115, y: rect.top - 115 });
              }} />
              <button className="handle" title={single ? '调整单个片段时长' : '调整相邻片段时长比例'}
                onPointerDown={e => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  pause();
                  setDrag({ clips, scale, x: e.clientX, i });
                }}
                onPointerMove={e => {
                  if (drag?.i !== i || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const delta = Math.round((e.clientX - drag.x) / drag.scale * 10) / 10;
                  update({ clips: boundary(drag.clips, i, selected, delta) });
                }}
                onLostPointerCapture={() => setDrag(null)}
                onKeyDown={e => {
                  if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
                  e.preventDefault();
                  update({ clips: boundary(clips, i, selected, e.key === 'ArrowLeft' ? -.1 : .1) });
                }} />
            </div>;
          })}</div>
          <div className="track audio">
            <button onClick={music}><Icon name={project.music ? 'music' : 'plus'} />{project.music?.name || '上传音乐'}</button>
            {project.music && <Button icon="close" title="移除音乐" onClick={() => update({ music: null })} />}
          </div>
          <div className="playhead" style={{ left: time * scale }} />
        </div>
      </div>
    </div>
    <div className="hint">{selected ? '拖动边界调整选中片段 · 再次点击取消选择' : '拖动边界分配相邻片段时长 · 选中片段可单独调整'}</div>
    {menu && <div className="shot-menu" style={{ left: menu.x, top: menu.y }} onPointerDown={e => e.stopPropagation()}>
      <button onClick={() => add(menu.i)}>向前插入</button>
      <button onClick={() => add(menu.i + 1)}>向后插入</button>
      <button className="danger" onClick={() => cut(menu.i)}>删除</button>
    </div>}
  </div>;
}
