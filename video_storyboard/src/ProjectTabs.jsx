import { Checkbox } from '@flow-spaces/ui';
import { useEffect, useRef, useState } from 'react';
import { blank } from './storage.js';
import { videoModelGroups, videoModels } from './model.js';
import { ActionMenu, Button, GroupedSelect, SelectDialog, Size } from './ui.jsx';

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
    <div className="tab-strip" data-cursor-scroll="tabs" role="tablist" aria-label="已打开的项目">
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

export function ProjectEditor({ project = blank, creating = project === blank, collaborationState, save, close }) {
  const [video, setVideo] = useState(!creating && videoModels.includes(project.defaultVideoModel) ? project.defaultVideoModel : '');
  const existing = collaborationState?.userIds;
  const readOnly = collaborationState === 'member';
  const canInvite = creating ? !!window.AgentSpaces.collaboration : !!existing || collaborationState === 'owner';
  const [collaborative, setCollaborative] = useState(!!existing);
  const [members, setMembers] = useState(existing || []);
  const [users, setUsers] = useState(null);
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (!collaborative) return;
    let live = true;
    setError('');
    window.AgentSpaces.collaboration.users().then(list => {
      if (!live) return;
      const missing = (existing || []).filter(id => !list.some(user => user.id === id));
      setUsers([...list, ...missing.map(id => ({ id, name: id, unavailable: true }))]);
    })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [collaborative, existing]);
  const [title, setTitle] = useState(project.title);
  const [notes, setNotes] = useState(project.notes || '');
  const [size, setSize] = useState(project.resolution);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const invalid = busy || !title.trim() || ((creating || video) && !videoModels.includes(video)) || (collaborative && (!members.length || members.length > 100 || title.trim().length > 160));
  async function submit(e) {
    e.preventDefault();
    if (invalid) return;
    setBusy(true);
    try { await save({ title: title.trim(), notes, resolution: size, ...(video && { defaultVideoModel: video }) }, collaborative ? members : []); close(); }
    catch (e) { setError(e.message); setBusy(false); }
  }
  return <SelectDialog title={creating ? "新建项目" : "编辑项目"} close={close} busy={busy}>
    <form className="project-edit" onSubmit={submit}>
      <label>项目标题<input maxLength={creating || collaborative ? 160 : undefined} autoFocus value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label>注释<textarea rows={4} value={notes} onChange={e => setNotes(e.target.value)} /></label>
      <Size value={size} onChange={setSize}/>
      <GroupedSelect label="默认视频模型" groups={videoModelGroups} value={video}
        placeholder={!videoModels.length ? '暂无可用视频模型' : creating ? '请选择视频模型（必选）' : '使用全局默认模型'}
        disabled={busy} onChange={setVideo}/>
      {!creating && <small>修改后仅对新增片段生效，已有片段的模型保持不变。</small>}
      <Checkbox checked={readOnly || collaborative} isDisabled={busy || !canInvite}
        onCheckedChange={setCollaborative}>协同项目</Checkbox>
      {!canInvite && !readOnly && <small>{collaborationState === 'other' ? '仅项目创建者可开启协同' : '当前无法开启协同'}</small>}
      {existing && !collaborative && <small>保存后所有成员将退出协同，项目内容和工作区权限保留。</small>}
      {collaborative && <div>
        <small>邀请已有应用权限的成员实时同步编辑、在线状态和鼠标。同一字段以后保存的内容为准，项目权限不变。</small>
        <input type="search" placeholder="搜索姓名或账号" aria-label="搜索协同成员" value={search} onChange={e => setSearch(e.target.value)}/>
        <div className="collaboration-users">
          {users?.filter(u => (u.name + " " + u.id).toLowerCase().includes(search.trim().toLowerCase())).map(u =>
            <Checkbox key={u.id} checked={members.includes(u.id)} isDisabled={busy || (u.unavailable && !members.includes(u.id))}
              onCheckedChange={checked => setMembers(checked ? [...members, u.id] : members.filter(id => id !== u.id))}>
              {u.name} {u.unavailable && <small>已无应用权限，请移除</small>} {u.name !== u.id && <small>@{u.id}</small>}
            </Checkbox>)}
          {!users?.length && !error && <small>{users ? "暂无可选成员，请先分享应用给其他账号" : "正在读取成员…"}</small>}
        </div>
        <small>已选 {members.length} 人（限 1 至 100 人）</small>
      </div>}
      {error && <small role="alert" className="danger">{error}</small>}
      <div className="bar"><Button disabled={busy} onClick={close}>取消</Button>
        <button type="submit" className="primary" disabled={invalid}>{creating ? "创建" : "保存"}</button></div>
    </form>
  </SelectDialog>;
}
