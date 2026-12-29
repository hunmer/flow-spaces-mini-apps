import { useRef, useState } from 'react';
import { generationDuration, round, videoModels } from './model.js';
import { queueLabels, progressOf } from './queueView.js';
import { source } from './sample.js';
import { Button, Modal } from './ui.jsx';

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

export function VideoEditDialog({ clip, asset, submit, close, busy }) {
  const player = useRef(null);
  const [start, setStart] = useState(0);
  const [stop, setStop] = useState(clip.duration);
  const [note, setNote] = useState('');
  const [model, setModel] = useState(clip.videoPrompt.model);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const duration = round(stop - start);
  const seconds = generationDuration({ duration, videoPrompt: { model } });
  function seek(t) {
    const video = player.current;
    video.pause();
    video.currentTime = Math.min(t, video.duration || t);
  }
  async function send() {
    setSending(true);
    try {
      await submit({ start, stop, note: note.trim(), model, duration: clip.duration });
      close();
    } catch (e) { setSending(false); setError(e.message); }
  }
  const step = Math.min(.01, clip.duration);
  return <Modal className="clip-editor" title="视频编辑" close={() => !sending && close()}>
    <video controls playsInline ref={player} src={source(asset.url)}
      onPlay={e => {
        const v = e.currentTarget;
        if (v.currentTime < start || v.currentTime >= stop) v.currentTime = start;
      }} onTimeUpdate={e => {
        const v = e.currentTarget;
        if (!v.paused && v.currentTime >= stop) seek(stop);
      }}/>
    <div>
      <div className="bar"><strong>{start} s — {stop} s</strong><small>选区 {duration} 秒 · 模型生成 {seconds} 秒</small></div>
      <div className="edit-range">
        <i style={{ left: start / clip.duration * 100 + '%', right: (1 - stop / clip.duration) * 100 + '%' }}/>
        <input type="range" min="0" max={clip.duration} step="any" value={start} aria-label="修改起点"
          onChange={e => { const t = round(Math.min(stop - step, +e.target.value)); setStart(t); seek(t); }}/>
        <input type="range" min="0" max={clip.duration} step="any" value={stop} aria-label="修改终点"
          onChange={e => { const t = round(Math.max(start + step, +e.target.value)); setStop(t); seek(t); }}/>
      </div>
      <small>拖动两端选择修改区间。FFmpeg 裁剪后只提交选区视频，应用时拼入生成视频的前 {duration} 秒。</small>
    </div>
    <label>修改意见<textarea rows={3} placeholder="描述选区内需要调整的画面或动作" value={note} onChange={e => setNote(e.target.value)}/></label>
    {error && <div className="danger" role="alert">{error}</div>}
    <div className="bar">
      <label>视频生成模型<select value={model} onChange={e => setModel(e.target.value)}>
        {videoModels.map(m => <option key={m}>{m}</option>)}
      </select></label>
      <Button className="primary" disabled={busy || sending || !note.trim()} onClick={send}>
        {sending ? '裁剪并提交中…' : busy ? '片段生成中' : '提交修改'}
      </Button>
    </div>
  </Modal>;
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
