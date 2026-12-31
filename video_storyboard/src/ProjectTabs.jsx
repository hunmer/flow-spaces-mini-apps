import { useEffect, useRef, useState } from 'react';
import { blank } from './storage.js';
import { ActionMenu, Button, SelectDialog, Size } from './ui.jsx';

export function ProjectActions({ navigate, open, disabled }) {
  return <>
    <Button icon="plus" disabled={disabled} onClick={() => navigate()}>新建项目</Button>
    <Button icon="import" disabled={disabled} onClick={() => open('import')}>从 JSON 导入</Button>
    <Button icon="board" disabled={disabled} onClick={() => open('history')}>打开历史项目</Button>
  </>;
}

export function ProjectTabs({ project, tabs, disabled, navigate, open }) {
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
          <ActionMenu className="project-menu" title={'项目操作 · ' + name} disabled={disabled} width={144}>
            <Button icon="edit" onClick={() => navigate(tab.id, 'edit')}>编辑</Button>
            <Button icon="download" onClick={() => navigate(tab.id, 'json')}>导出 JSON</Button>
          </ActionMenu>
          <Button icon="close" title={'关闭标签 · ' + name} disabled={disabled} onClick={() => navigate(tab.id, 'close')} />
        </div>;
      })}
    </div>
    <ActionMenu icon="plus" className="project-menu" title="添加项目" disabled={disabled} width={144}>
      <ProjectActions {...{ navigate, open, disabled }}/>
    </ActionMenu>
  </div>;
}

export function ProjectEditor({ project = blank, save, close }) {
  const creating = project === blank;
  const [collaborative, setCollaborative] = useState(false);
  const [members, setMembers] = useState([]);
  const [users, setUsers] = useState(null);
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (!collaborative) return;
    let live = true;
    setError('');
    window.AgentSpaces.collaboration.users().then(list => { if (live) setUsers(list); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [collaborative]);
  const [title, setTitle] = useState(project.title);
  const [notes, setNotes] = useState(project.notes || '');
  const [size, setSize] = useState(project.resolution);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (busy || !title.trim() || (collaborative && !members.length)) return;
    setBusy(true);
    try { await save({ title: title.trim(), notes, resolution: size }, collaborative ? members : []); close(); }
    catch (e) { setError(e.message); setBusy(false); }
  }
  return <SelectDialog title={creating ? "新建项目" : "编辑项目"} close={close} busy={busy}>
    <form className="project-edit" onSubmit={submit}>
      <label>项目标题<input maxLength={creating ? 160 : undefined} autoFocus value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label>注释<textarea rows={4} value={notes} onChange={e => setNotes(e.target.value)} /></label>
      <Size value={size} onChange={setSize}/>
      {creating && <label><input type="checkbox" checked={collaborative} disabled={busy}
        onChange={e => setCollaborative(e.target.checked)}/> 协同项目</label>}
      {collaborative && <div>
        <small>邀请已有应用权限的成员实时同步编辑、在线状态和鼠标。同一字段以后保存的内容为准，项目权限不变。</small>
        <input type="search" placeholder="搜索姓名或账号" aria-label="搜索协同成员" value={search} onChange={e => setSearch(e.target.value)}/>
        <div className="collaboration-users">
          {users?.filter(u => (u.name + " " + u.id).toLowerCase().includes(search.trim().toLowerCase())).map(u =>
            <label key={u.id}><input type="checkbox" checked={members.includes(u.id)} disabled={busy}
              onChange={e => setMembers(e.target.checked ? [...members, u.id] : members.filter(id => id !== u.id))}/> {u.name} {u.name !== u.id && <small>@{u.id}</small>}</label>)}
          {!users?.length && !error && <small>{users ? "暂无可选成员，请先分享应用给其他账号" : "正在读取成员…"}</small>}
        </div>
        <small>已选 {members.length} 人</small>
      </div>}
      {error && <small role="alert" className="danger">{error}</small>}
      <div className="bar"><Button disabled={busy} onClick={close}>取消</Button>
        <button type="submit" className="primary" disabled={busy || !title.trim() || (collaborative && !members.length)}>{creating ? "创建" : "保存"}</button></div>
    </form>
  </SelectDialog>;
}
