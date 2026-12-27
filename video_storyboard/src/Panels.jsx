import { useState } from 'react';
import { aspects, end, generation, number, qualities, references, resize, timecode, videoDurations, videoModels } from './model.js';
import { progressOf, queueLabels } from './queueView.js';
import Prompt from './Prompt.jsx';
import { ActionMenu, Button, Icon, Size, Thumb } from './ui.jsx';

export function Library({ project, selected, jobs, failures, retry, dismiss, upload, useAsset, onInfo, select, createImage, onDownload }) {
  const [filter, setFilter] = useState('全部');
  const { assets, clips } = project;
  const shown = assets.filter(a => filter === '全部' || (filter === '生成历史' ? a.generated : jobs.some(j => j.refs.includes(a.id))));
  return <aside className="library">
    <div className="bar"><strong><Icon name="grid" />素材库</strong><small>{assets.length}</small><div className="spacer"/>
      <Button icon="plus" className="secondary" onClick={upload}>上传</Button>
    </div>
    <Button icon="spark" className="image-create" onClick={() => { setFilter('全部'); createImage(); }}>AI 生成图片</Button>
    <div className="filters">{['全部', '生成历史', '队列'].map(label => <button key={label} className={filter === label ? 'active' : ''}
      onClick={() => setFilter(label)}>{label}{label === '队列' && ' ' + jobs.length}</button>)}</div>
    <div className="library-body" onScroll={e => e.currentTarget.querySelector('.shot-menu:popover-open')?.hidePopover()}>
      {filter !== '生成历史' && jobs.map(job => <div className="job" key={job.id}>
        <Icon name="clock"/>{job.name} · {job.status === 'queued' && jobs.some(j => j.id === job.dependsOn) ? '等待参考图' :
          queueLabels[job.status]}{job.progress && ' · ' + progressOf([job]) + '%'}
      </div>)}
      {filter !== '生成历史' && failures.map(job => <div className="job danger" key={job.id}>
        <span>{job.name} 生成失败 · {job.error}</span>
        {(job.input || job.kind !== 'image') && <Button className="batch-open" onClick={() => retry(job)}>重试</Button>}
        <Button title="关闭失败记录" icon="close" onClick={() => dismiss(job.id)}/>
      </div>)}
      <div className="asset-grid">{shown.map(a => {
        const queued = jobs.some(j => j.refs.includes(a.id));
        const used = clips.map((c, i) => c.videoPrompt.assetIds.includes(a.id) || a.id === c.sourceId ? i : -1).filter(i => i >= 0);
        return <div key={a.id} className={'asset' + (selected?.sourceId === a.id ? ' used' : '')}>
          <button className="cover" draggable onDragStart={e => {
            e.dataTransfer.effectAllowed = 'copy';
            e.dataTransfer.setData('application/x-storyboard-asset', a.id);
          }} title={selected ? '用作选中片段的画面' : '查看素材'} onClick={() => useAsset(a)}>
            <Thumb asset={a} onInfo={onInfo} />
            <span><Icon name={a.type} size={13}/>{a.duration > 0 && a.duration + 's'}</span>
            {queued && <em>队列中</em>}
          </button>
          <ActionMenu title={a.name + ' 素材菜单'}>
            <Button icon="download" onClick={() => onDownload(a)}>下载</Button>
          </ActionMenu>
          <b title={a.name}>{a.name}</b>
          <small>{a.resolution?.replace('x',' × ') || '读取尺寸中'}</small>
          <div className="refs">{used.length ? used.map(i => <button key={i} title={'定位片段 ' + number(i)}
            onClick={() => select(clips[i])}>#{number(i)}</button>) : '未引用'}</div>
        </div>;
      })}</div>
      {!shown.length && (filter === '生成历史' || (!jobs.length && !failures.length)) && <p className="empty">{filter === '全部' ? '上传图片或视频作为分镜素材' : filter === '队列' ? '暂无生成任务' : '生成的图片和视频将保存在这里'}</p>}
    </div>
    <div className="hint">{selected ? '点击替换当前画面，或拖到其他片段' : '拖动素材到视频轨替换片段画面'}</div>
  </aside>;
}

function Duration({ value, change }) {
  const [draft, setDraft] = useState(null);
  return <input type="number" min=".1" step=".1" value={draft ?? value}
    onChange={e => setDraft(e.target.value)}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    onBlur={() => { if (Number(draft) > 0 && Number.isFinite(+draft)) change(+draft); setDraft(null); }} />;
}

export function Inspector({ project, selected, tab, setTab, update, error, submit, busy, select, createImage }) {
  const { clips, assets } = project;
  const i = clips.indexOf(selected);
  const form = selected?.videoPrompt;
  const change = (patch, group) => update({ clips: clips.map(c => c.id === selected.id ? { ...c, ...patch } : c) },
    group || ('subtitle' in patch ? 'subtitle-' + selected.id : undefined));
  const changeForm = patch => change({ videoPrompt: { ...form, ...patch } }, 'prompt' in patch ? 'prompt-' + selected.id : undefined);
  const refs = selected ? references(selected, assets) : [];
  return <aside className="inspector">
    <div className="tabs">{['项目信息','片段信息'].map((name, i) =>
      <button className={tab === i ? 'active' : ''} key={name} onClick={() => setTab(i)}>{name}</button>)}</div>
    {tab === 0 ? <div className="form">
      <label>项目标题<input value={project.title} onChange={e => update({ title: e.target.value }, 'title')}/></label>
      <label>注释<textarea rows={4} value={project.notes} onChange={e => update({ notes: e.target.value }, 'notes')}/></label>
      <label>导出分辨率<Size value={project.resolution} onChange={resolution => update({ resolution })} error={error}/></label>
      <div className="bar"><small>总时长</small><b>{timecode(end(clips.at(-1)))}</b></div>
      <div className="bar"><small>片段</small><b>{clips.length}</b><small>素材</small><b>{assets.length}</b></div>
      <small>生成工作流 · video_generator</small>
    </div> : !selected ? <div className="empty">在时间线上选择片段{clips.length > 0 && <button onClick={() => select(clips[0])}>选择第一个片段</button>}</div>
      : <><div className="form" key={selected.id}>
        <div className="bar"><strong>片段 {number(i)}</strong><small>{timecode(selected.start)} – {timecode(end(selected))}</small></div>
        <div className="fields">
          <label>时长（秒）<Duration value={selected.duration} change={v => update({ clips: resize(clips, i, v) })} /></label>
          <label>分辨率<Size value={selected.resolution} onChange={resolution => change({ resolution })} error={error}/></label>
        </div>
        <div><div className="field-title">视频提示词</div><Prompt clip={form} assets={assets} change={changeForm} /></div>
        <div><div className="bar"><span className="field-title">参考素材 <small>{refs.length}</small></span>
          <Button icon="spark" className="ai-link" onClick={() => createImage(selected)}>生成参考图</Button></div>
          <div className="ref-list">{refs.map((a, j) => <div key={a.id} title={a.name}>
            <Thumb asset={a} /><span>Mixed {j + 1}</span>
            <Button icon="close" title="移除引用" onClick={() => changeForm({
              assetIds: form.assetIds.filter(id => id !== a.id),
              prompt: form.prompt.replaceAll('@[' + a.id + ']', ''),
            })} />
          </div>)}{!refs.length && <small>在提示词中输入 @ 选择素材</small>}</div>
        </div>
        <details className="video-settings">
          <summary>视频生成参数</summary>
          <label>LibTV 模型<select value={form.model} onChange={e => changeForm({ model: e.target.value })}>
            {videoModels.map(v => <option key={v}>{v}</option>)}
          </select></label>
          <label>参考模式<select value={form.mode || ''} onChange={e => changeForm({ mode: e.target.value })}>
            <option value="">自动</option><option value="frames2video">首尾帧（按引用顺序）</option>
          </select></label>
          <div className="fields">{[['aspect','比例',aspects], ['quality','清晰度',qualities], ['duration','生成秒数',videoDurations],
            ['enableSound','生成原声',['off','on']]].map(([key,label,choices]) =>
            <label key={key}>{label}<select value={form[key]} onChange={e => changeForm({ [key]: e.target.value })}>
              {key !== 'enableSound' && <option value="">自动</option>}
              {choices.map(v => <option key={v} value={v}>{{off:'关闭',on:'开启'}[v] || v}</option>)}
            </select></label>)}</div>
        </details>
        <label>字幕<textarea rows={3} placeholder="输入当前片段的字幕" value={selected.subtitle} onChange={e => change({ subtitle: e.target.value })}/></label>
        <label>片段画面<select value={selected.sourceId} onChange={e => change({ sourceId: e.target.value })}>
          <option value="">暂无画面</option>{assets.map(a => <option value={a.id} key={a.id}>{a.name}</option>)}
        </select></label>
      </div>
      <div className="generate">
        <small>LibTV · {form.model}　/　{form.duration || (selected.duration <= 5 ? 5 : 10)} 秒</small>
        <Button className="primary" icon="spark" disabled={!form.prompt.trim() || busy} onClick={() => {
          try { generation(selected, assets); submit(selected, i); } catch (e) { error(e.message); }
        }}>{busy ? '生成队列中' : '生成视频'}</Button>
      </div></>}
  </aside>;
}
