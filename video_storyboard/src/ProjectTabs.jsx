import { useEffect, useRef, useState } from 'react';
import { Button, Modal } from './ui.jsx';
import { resolution } from './model.js';

export function ProjectTabs({ project, tabs, disabled, navigate, edit, close }) {
  const current = useRef(null);
  useEffect(() => {
    current.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [project.boardId, tabs.length]);
  return <div className="project-tabs">
    <div className="tab-strip" role="tablist" aria-label="已打开的项目">
      {tabs.map(tab => {
        const active = tab.id === project.boardId;
        const name = (active ? project.title : tab.title) || '未命名项目';
        return <div className="project-tab" key={tab.id} ref={active ? current : null} data-active={active}>
          <button role="tab" aria-selected={active} disabled={disabled} title={name}
            onClick={() => { if (!active) navigate(tab.id); }}>{name}</button>
          <Button icon="edit" title={'编辑项目 · ' + name} disabled={disabled} onClick={() => edit(tab.id)} />
          <Button icon="close" title={'关闭标签 · ' + name} disabled={disabled} onClick={() => close(tab.id)} />
        </div>;
      })}
    </div>
    <Button icon="plus" title="新建项目" disabled={disabled} onClick={() => navigate()} />
  </div>;
}

export function ProjectEditor({ project, save, close }) {
  const [title, setTitle] = useState(project.title);
  const [notes, setNotes] = useState(project.notes);
  const [size, setSize] = useState(project.resolution);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try { await save({ title: title.trim(), notes, resolution: resolution(size) }); close(); }
    catch (e) { setError(e.message); setBusy(false); }
  }
  return <Modal title="编辑项目" close={() => { if (!busy) close(); }}>
    <form className="project-edit" onSubmit={submit}>
      <label>项目标题<input autoFocus value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label>注释<textarea rows={4} value={notes} onChange={e => setNotes(e.target.value)} /></label>
      <label>导出分辨率<input value={size} onChange={e => setSize(e.target.value)} placeholder="1920x1080" /></label>
      {error && <small role="alert" className="danger">{error}</small>}
      <div className="bar"><Button disabled={busy} onClick={close}>取消</Button>
        <button type="submit" className="primary" disabled={busy || !title.trim()}>保存</button></div>
    </form>
  </Modal>;
}
