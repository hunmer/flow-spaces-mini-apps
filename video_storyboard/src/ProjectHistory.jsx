import { useEffect, useState } from 'react';
import { timecode } from './model.js';
import { Button, Icon, Modal } from './ui.jsx';

export default function ProjectHistory({ current, list, choose, close }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    list().then(items => { if (live) setRows(items); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []);

  async function load(id) {
    setBusy(true);
    setError('');
    try { await choose(id); }
    catch (e) { setError(e.message); setBusy(false); }
  }
  return <Modal title="历史项目" className="project-history" close={() => { if (!busy) close(); }}>
    <div className="bar">
      <small>{rows ? rows.length + ' 个项目 · 按最近修改排序' : '正在读取项目…'}</small>
      <Button icon="plus" className="secondary" disabled={busy || !rows} onClick={() => load()}>新建项目</Button>
    </div>
    {error && <div role="alert" className="danger">{error}</div>}
    {rows?.length === 0 && <div className="empty">暂无历史项目，导入或编辑后会自动保存。</div>}
    <div className="project-list">
      {rows?.map(row => <button key={row.id} aria-current={row.id === current} disabled={busy}
        title={row.id} onClick={() => row.id === current ? close() : load(row.id)}>
        <Icon name="board" size={20}/>
        <span>
          <strong>{row.title || '未命名项目'}</strong>
          <small>{row.clipCount} 个片段 · {timecode(row.duration)} · {row.resolution} · {row.assetCount} 份素材</small>
          <small>ID　{row.id}</small>
        </span>
        <span>{row.id === current ? '当前项目' : '打开'}<small>{new Date(row.updatedAt).toLocaleString('zh-CN', { hour12: false })}</small></span>
      </button>)}
    </div>
  </Modal>;
}
