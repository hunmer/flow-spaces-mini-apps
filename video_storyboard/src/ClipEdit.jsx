import { useEffect, useRef, useState } from 'react';
import { generationForm, generationDuration, round, videoModelGroups } from './model.js';
import { queueLabels, progressOf } from './queueView.js';
import { source } from './sample.js';
import { Button, GroupedSelect, Modal, SelectDialog } from './ui.jsx';

export function MarkDialog({ clip, save, close }) {
  const [note, setNote] = useState(clip.mark?.note || '');
  const [color, setColor] = useState(clip.mark?.color || '#ffbd48');
  return <Modal className="mark-dialog" title="片段 Mark" close={close}>
    <label>Mark 备注<textarea autoFocus rows={3} value={note} onChange={e => setNote(e.target.value)}/></label>
    <div className="bar">
      <label>标记颜色<input type="color" value={color} onChange={e => setColor(e.target.value)}/></label>
      <span style={{ flex: 1 }}/>
      {clip.mark && <Button className="danger" onClick={() => save(null)}>删除标记</Button>}
      <Button className="primary" onClick={() => save({ note: note.trim(), color })}>保存</Button>
    </div>
  </Modal>;
}

export function VideoEditDialog({ clip, asset, filmstrip, submit, close, busy }) {
  const player = useRef(null);
  const cursor = useRef(null);
  const drag = useRef(null);
  const [looping, setLooping] = useState(false);
  const [start, setStart] = useState(0);
  const [stop, setStop] = useState(clip.duration);
  const [note, setNote] = useState('');
  const [choice, setModel] = useState(clip.videoPrompt.model);
  const model = generationForm({ model: choice }).model;
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const duration = round(stop - start);
  const seconds = generationDuration({ duration, videoPrompt: { model } });
  function showTime(t) {
    cursor.current.style.left = Math.min(100, t / clip.duration * 100) + '%';
  }
  function seek(t) {
    const video = player.current;
    setLooping(false);
    video.pause();
    video.currentTime = Math.min(t, Math.max(0, (video.duration || clip.duration) - .001));
    showTime(t);
  }
  function beginMove(e) {
    if (!e.isPrimary || e.button !== 0 || sending) return;
    const strip = e.currentTarget.parentElement.getBoundingClientRect();
    const scale = clip.duration / strip.width;
    const offset = Math.max(0, Math.min(duration - .001, (e.clientX - strip.left) * scale - start));
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, scale, start, duration, offset };
    seek(start + offset);
  }
  function moveRange(e) {
    const d = drag.current;
    if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    // 始终从按下时的区间计算，避免连续移动时累积舍入误差。
    const next = round(Math.max(0, Math.min(clip.duration - d.duration, d.start + (e.clientX - d.x) * d.scale)));
    setStart(next);
    setStop(round(next + d.duration));
    seek(next + d.offset);
  }
  function preview() {
    const video = player.current;
    if (looping) return seek(video.currentTime);
    if (start >= video.duration) return setError('选区起点已超出视频时长');
    setError('');
    setLooping(true);
    video.currentTime = start;
    video.play().catch(e => {
      if (e.name !== 'AbortError') { setLooping(false); setError(e.message); }
    });
  }
  // timeupdate 的间隔可达数百毫秒，短选区需要逐帧检查终点。
  useEffect(() => {
    if (!looping) return;
    const video = player.current;
    let frame;
    function tick() {
      if (!video.seeking && video.currentTime >= stop && !video.ended) video.currentTime = start;
      showTime(video.currentTime);
      frame = requestAnimationFrame(tick);
    }
    // 后台标签页会暂停动画帧，避免音频继续播放到选区外。
    function onVisibility() {
      if (document.hidden) { video.pause(); setLooping(false); }
    }
    document.addEventListener('visibilitychange', onVisibility);
    frame = requestAnimationFrame(tick);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      cancelAnimationFrame(frame);
    };
  }, [looping, start, stop]);
  async function send() {
    player.current.pause();
    setLooping(false);
    setSending(true);
    try {
      await submit({ start, stop, note: note.trim(), model, duration: clip.duration });
      close();
    } catch (e) { setSending(false); setError(e.message); }
  }
  const step = Math.min(.01, clip.duration);
  return <SelectDialog className="clip-editor" title="视频编辑" close={close} busy={sending}>
    <video className="edit-player" controls={!looping} playsInline ref={player} src={source(asset.url)}
      onPlay={e => {
        const v = e.currentTarget;
        if (v.currentTime < start || v.currentTime >= stop) v.currentTime = start;
      }} onTimeUpdate={e => {
        const v = e.currentTarget;
        if (!looping) {
          showTime(v.currentTime);
          if (!v.paused && v.currentTime >= stop) seek(stop);
        }
      }} onEnded={e => {
        if (looping) {
          e.currentTarget.currentTime = start;
          e.currentTarget.play().catch(() => setLooping(false));
        }
      }}/>
    <div>
      <div className="bar"><strong>{start} s — {stop} s</strong><small>选区 {duration} 秒 · 模型生成 {seconds} 秒</small>
        <Button className="secondary" icon={looping ? 'pause' : 'play'} disabled={sending} onClick={preview}>
          {looping ? '停止预览' : '预览选区'}
        </Button>
      </div>
      <div className="edit-range">
        <div className="edit-strip">
          {filmstrip}
          <i title="拖动平移选区" onPointerDown={beginMove} onPointerMove={moveRange}
            onLostPointerCapture={() => { drag.current = null; }}
            style={{ left: start / clip.duration * 100 + '%', right: (1 - stop / clip.duration) * 100 + '%' }}/>
          <span ref={cursor}/>
        </div>
        <input type="range" min="0" max={clip.duration} step="any" value={start} aria-label="修改起点"
          onChange={e => { const t = round(Math.min(stop - step, +e.target.value)); setStart(t); seek(t); }}/>
        <input type="range" min="0" max={clip.duration} step="any" value={stop} aria-label="修改终点"
          onChange={e => { const t = round(Math.max(start + step, +e.target.value)); setStop(t); seek(t - .001); }}/>
      </div>
      <small>拖动两端调节时长，拖动中间平移选区。{window.AgentSpaces.shared ? '请保持页面在前台，浏览器录制后' : 'FFmpeg 裁剪后'}只提交选区视频，应用时拼入生成视频的前 {duration} 秒。</small>
    </div>
    <label>修改意见<textarea rows={3} placeholder="描述选区内需要调整的画面或动作" value={note} onChange={e => setNote(e.target.value)}/></label>
    {error && <div className="danger" role="alert">{error}</div>}
    <div className="bar">
      <GroupedSelect label="视频生成模型" groups={videoModelGroups} value={model} onChange={setModel} disabled={sending}/>
      <Button className="primary" disabled={busy || sending || !note.trim()} onClick={send}>
        {sending ? '裁剪并提交中…' : busy ? '片段生成中' : '提交修改'}
      </Button>
    </div>
  </SelectDialog>;
}

export function EditQueue({ records, busy, control, retry, apply, preview, error }) {
  const [pending, setPending] = useState(false);
  if (!records.length) return null;
  async function act(fn) {
    setPending(true);
    try { await fn(); } catch (e) { error(e.message); }
    finally { setPending(false); }
  }
  return <section className="edit-queue">
    <strong>视频修改队列 · {records.length}</strong>
    {records.map(job => {
      const { edit, status, video, id } = job;
      const active = ['queued', 'running', 'paused', 'pausing'].includes(status);
      return <div key={id}>
        <div className="bar"><b>{edit.start} – {edit.stop} s</b>
          <small>{queueLabels[status]} {job.progress && progressOf([job]) + '%'}</small></div>
        <small>{edit.model} · {edit.note}</small>
        {job.error && <div className="danger">{job.error}</div>}
        <div className="bar">
          {active ? <Button disabled={pending || (status === 'running' && !!job.pendingSave)} onClick={() => act(() => control('cancel', [id]))}>取消</Button> : <>
            {video && <>
              <Button onClick={() => preview([video], video)}>查看视频</Button>
              <Button className="primary" disabled={pending || busy} onClick={() => apply(job)}>应用</Button>
            </>}
            <Button disabled={pending || busy} onClick={() => act(() => retry(job))}>重试</Button>
            <Button className="danger" disabled={pending} onClick={() => act(() => control('deleteEdit', [id]))}>删除</Button>
          </>}
        </div>
      </div>;
    })}
  </section>;
}
