import { useState } from 'react';
import { Button, Icon, Modal } from './ui.jsx';

export const queueLabels = {
  preparing: '提交中，请勿关闭', queued: '后台排队中', running: '后台生成中',
  pausing: '暂停中', paused: '已暂停', failed: '生成失败', completed: '已完成', skipped: '已跳过',
};

export function QueueDialog({ records, control, retry, close }) {
  const [picked, setPicked] = useState([]);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const groups = new Map();
  for (const job of records) {
    const id = job.dependsOn || job.id;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(job);
  }
  const rows = [];
  for (const [id, steps] of groups) {
    const job = steps.find(j => !['completed', 'cancelled', 'skipped'].includes(j.status));
    if (!job) continue;
    const name = job.batchId ? job.name.replace(/ · (参考图|视频)$/, '') : job.name;
    rows.push({ id, name, job, steps });
  }
  const active = rows.filter(row => row.job.status !== 'failed');
  const selected = active.filter(row => picked.includes(row.id));
  const paused = row => ['paused', 'pausing'].includes(row.job.status);
  const count = selected.filter(paused).length;
  function select(ids) { setPicked(ids); setConfirming(false); }
  async function apply(action, job) {
    setPending(true);
    setError('');
    try {
      if (job) await retry(job);
      else await control(action, selected.map(row => row.id));
      if (action === 'cancel') select([]);
    } catch (e) { setError(e.message); }
    finally { setPending(false); setConfirming(false); }
  }
  return <Modal title="后台队列" className="queue-manager" close={close}>
    <div className="queue-tools">
      <Button disabled={pending || !active.length} onClick={() => select(active.map(row => row.id))}>全选</Button>
      <Button disabled={pending || !selected.length} onClick={() => select([])}>清空</Button>
      <small>已选 {selected.length} / {active.length}</small>
      <div className="spacer" />
      {confirming && selected.length ? <>
        <Button onClick={() => setConfirming(false)}>返回</Button>
        <Button className="secondary danger" disabled={pending} onClick={() => apply('cancel')}>确认取消 {selected.length} 项</Button>
      </> : <>
        <Button className="secondary" icon="pause" disabled={pending || count === selected.length} onClick={() => apply('pause')}>暂停</Button>
        <Button className="secondary" icon="play" disabled={pending || !count} onClick={() => apply('resume')}>继续</Button>
        <Button className="secondary danger" disabled={pending || !selected.length} onClick={() => setConfirming(true)}>取消任务</Button>
      </>}
    </div>
    <div className="queue-list">
      {!rows.length && <div className="empty">暂无待处理任务</div>}
      {rows.map(({ id, job, name, steps }) => {
        const failed = job.status === 'failed';
        const checked = !failed && picked.includes(id);
        return <div className="queue-row" data-checked={checked} key={id}>
          <label>
            {failed ? <Icon name={job.kind === 'image' ? 'image' : 'video'}/> :
              <input type="checkbox" aria-label={'选择' + name} disabled={pending} checked={checked}
                onChange={() => select(checked ? picked.filter(key => key !== id) : [...picked, id])}/>}
            <span>{name}</span>
          </label>
          <div className="queue-steps">
            {steps.map((step, i) => <span key={step.id} data-status={step.status}>
              {i > 0 && ' → '}{step.kind !== 'image' ? '视频' : step.clip ? '参考图' : '图片'} · {queueLabels[step.status]}
            </span>)}
            {failed && <div className="danger">{job.error}</div>}
            {failed && job.dependsOn && <small>重试将复用已生成的参考图</small>}
          </div>
          {failed && (job.input || job.kind !== 'image'
            ? <Button className="batch-open" disabled={pending} onClick={() => apply('retry', job)}>重试</Button>
            : <small>旧任务请重新提交</small>)}
        </div>;
      })}
    </div>
    {error && <div role="alert" className="danger">{error}</div>}
    <small>暂停在当前节点结束后生效。取消会终止所选任务的后续步骤，已提交的请求仍可能计费。</small>
  </Modal>;
}
