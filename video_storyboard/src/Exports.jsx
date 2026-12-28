import { startExport } from './agentExport.js';
import { useMemo, useEffect, useRef, useState } from 'react';
import { exportQueue, hasFFmpeg } from './ffmpeg.js';
import { download, mediaFilename } from './media.js';
import { timecode } from './model.js';
import { Button } from './ui.jsx';

const labels = { preparing: '准备中', saving: '保存中', queued: '排队中', running: '编码中', cancelling: '取消中', completed: '已完成', failed: '失败', cancelled: '已取消' };
const active = job => ['queued', 'running', 'cancelling'].includes(job.status);

export function useExports() {
  const [state, setState] = useState({ ready: null, jobs: [], error: '' });
  const [local, setLocal] = useState([]);
  const jobs = useMemo(() => [...local, ...state.jobs], [local, state.jobs]);
  function report(id, patch) {
    setLocal(prev => {
      if (!patch) return prev.filter(j => j.id !== id);
      if (patch.id) return [patch, ...prev];
      return prev.map(j => j.id === id ? { ...j, ...patch } : j);
    });
  }
  function start(project, range, input) {
    if (state.ready === null) throw Error('正在检测导出方式，请稍后再试');
    return startExport(project, range, input, state.ready, report, receive);
  }
  const counter = useRef(0);
  const current = state.jobs.find(job => job.status === 'running') || state.jobs.find(active);
  function receive(jobs) {
    counter.current++;
    setState({ jobs, ready: true, error: '' });
  }
  async function refresh() {
    const ticket = counter.current;
    try {
      const jobs = await exportQueue();
      if (ticket === counter.current) receive(jobs);
    } catch (e) {
      if (ticket === counter.current) setState(prev => ({ ...prev, ready: false, error: e.message }));
    }
  }
  useEffect(() => {
    let live = true;
    hasFFmpeg().then(enabled => {
      if (!live) return;
      if (enabled) refresh();
      else setState(prev => ({ ...prev, ready: false }));
    });
    return () => { live = false; counter.current++; };
  }, []);
  useEffect(() => {
    if (!state.ready && !current && !state.error) return;
    window.addEventListener('focus', refresh);
    const timer = current && setTimeout(refresh, 750);
    return () => { window.removeEventListener('focus', refresh); clearTimeout(timer); };
  }, [state]);
  async function cancel(id) {
    const task = local.find(job => job.id === id);
    if (task) task.controller?.abort();
    else receive(await exportQueue('cancel', { id }));
  }
  return { ...state, jobs, start, cancel, receive, refresh };
}

export function ExportHistory({ exports, boardId }) {
  const jobs = exports.jobs.filter(job => job.boardId === boardId);
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  async function act(job) {
    setError('');
    setPending(job.id);
    try {
      if (active(job)) await exports.cancel(job.id);
      else {
        const url = window.AgentSpaces.dataFileUrl(job.file);
        const response = await fetch(url);
        if (!response.ok) throw Error('无法读取成片');
        const blob = await response.blob();
        if (!blob.size || /^(text\/|application\/json)/i.test(blob.type)) throw Error('未获取到有效的成片');
        download(blob, mediaFilename({ type: 'video', name: job.title, url: job.file }, 'video/mp4'));
      }
    } catch (e) { setError(e.message); }
    finally { setPending(''); }
  }
  return <section className="export-history" aria-label="导出历史">
    <div className="bar"><strong>导出历史</strong>
      {(exports.ready || exports.error) && <Button onClick={exports.refresh}>刷新</Button>}
    </div>
    {(error || exports.error) && <div className="danger" role="alert">{error || exports.error}</div>}
    {!jobs.length && !exports.error && <small>{exports.ready === false ? '启用桌面版 FFmpeg 插件后可查看后台导出历史。' :
      exports.ready ? '当前项目暂无后台导出记录' : '正在读取导出记录…'}</small>}
    {jobs.map(job => <div key={job.id} className="export-row">
        <div className="bar"><b>{job.title || '未命名项目'}</b><span>{labels[job.status]}{active(job) && ' · ' + job.progress + '%'}</span></div>
        <small>{new Date(job.createdAt).toLocaleString('zh-CN')}　{job.width} × {job.height}　{timecode(job.duration)}</small>
        {job.status === 'preparing' && <small>{job.stage}</small>}
        {active(job) && <progress max="100" value={job.progress} aria-label="编码进度"/>}
        {job.error && <small className="danger">{job.error}</small>}
        {(active(job) || job.file) && <Button className="secondary" disabled={!!pending || job.status === 'cancelling'}
          icon={job.file ? 'download' : 'close'} onClick={() => act(job)}>{job.file ? '下载' : '取消任务'}</Button>}
    </div>)}
  </section>;
}
