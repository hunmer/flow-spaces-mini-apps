import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { aspects, end, generation, generationDuration, imagePresetLabels, libraryByType, number, qualities, references, referenceSlots, reorderReferences, resize, timecode, videoDurations, videoModels } from './model.js';
import { queueLabels } from './queueView.js';
import { presetJob, presetKey } from './batch.js';
import { clipAudioPrompts } from './audio.js';
import { downloadAssets } from './media.js';
import Prompt from './Prompt.jsx';
import { ExportHistory } from './Exports.jsx';
import { ActionMenu, Button, Icon, Size, Thumb } from './ui.jsx';

const assetType = 'application/x-storyboard-asset';

function useFileDrop(upload, dropAsset) {
  const accepts = e => e.dataTransfer.types.includes('Files') || (dropAsset && e.dataTransfer.types.includes(assetType));
  const [over, setOver] = useState(false);
  return {
    'data-file-over': over || undefined,
    onDragOver(e) {
      if (!accepts(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setOver(true);
    },
    onDragLeave(e) {
      if (!e.currentTarget.contains(e.relatedTarget)) setOver(false);
    },
    onDrop(e) {
      if (!accepts(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(false);
      const frame = e.target.closest('[data-frame]')?.dataset.frame;
      const slot = frame == null ? undefined : Number(frame);
      if (dropAsset && e.dataTransfer.types.includes(assetType)) dropAsset(e.dataTransfer.getData(assetType), slot);
      else upload(Array.from(e.dataTransfer.files), slot);
    },
  };
}

export function Library({ locateRef, replaceImage, project, selected, canApply, jobs, upload, useAsset, previewMedia, onInfo, select, createImage, createAudio, generatePresets, onDownload, confirmDelete, error }) {
  const [filter, setFilter] = useState('全部');
  const { clips } = project;
  const [type, setType] = useState('');
  const [usage, setUsage] = useState('');
  const [status, setStatus] = useState('');
  const [picked, setPicked] = useState(null);
  const [progress, setProgress] = useState('');
  const editing = new Set(jobs.filter(j => j.editId && j.status !== 'paused').map(j => j.editId));
  const queuedIds = new Set(jobs.flatMap(j => j.refs));
  const { media: shown, pending: presets, usedBy } = libraryByType(project, type, {
    status, usage, history: filter === '生成历史',
  });
  function resetFilters() {
    setFilter('全部'); setType(''); setUsage(''); setStatus(''); setPicked(null);
  }
  const [highlight, setHighlight] = useState(null);
  const card = useRef(null);
  useImperativeHandle(locateRef, () => id => {
    if (!shown.some(a => a.id === id)) resetFilters();
    setHighlight({ id });
  });
  useEffect(() => {
    if (!highlight) return;
    card.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const timer = setTimeout(() => setHighlight(null), 1600);
    return () => clearTimeout(timer);
  }, [highlight]);
  const available = presets.filter(p => !presetJob(p, jobs));
  const chosen = picked ? shown.filter(a => picked.has('asset-' + a.id)) : [];
  const toGenerate = picked ? available.filter(p => picked.has(presetKey(p))) : [];
  const count = chosen.length + toGenerate.length;
  const total = shown.length + available.length;
  const all = count > 0 && count === total;
  function toggle(id) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }
  function changeFilter(set, value) {
    set(value);
    if (picked) setPicked(new Set());
  }
  async function archive() {
    try { await downloadAssets(chosen, setProgress, project.title); }
    catch (e) { error('批量下载失败 · ' + e.message); }
    finally { setProgress(''); }
  }
  return <aside className="library" {...useFileDrop(upload)}>
    <div className="bar"><strong><Icon name="grid" />素材库</strong><small>{shown.length + presets.length}</small><div className="spacer"/>
      <Button icon="plus" className="secondary" onClick={() => upload()}>上传</Button>
    </div>
    <div className="creation">
      {[[createImage, 'spark', 'AI 生成图片'], [createAudio, 'music', 'AI 生成音频']].map(([create, icon, label]) =>
        <Button key={label} icon={icon} className="image-create" onClick={() => {
          resetFilters(); create();
        }}>{label}</Button>)}
      {!picked && !!available.length && <Button icon="spark" className="image-create" onClick={() => {
        setStatus('pending'); setPicked(new Set());
      }}>批量生成</Button>}
    </div>
    <div className="filters">{['全部', '生成历史'].map(label => <button key={label} className={filter === label ? 'active' : ''}
      onClick={() => {
        if (label === '生成历史' && status === 'pending') setStatus('');
        changeFilter(setFilter, label);
      }}>{label}</button>)}</div>
    <div className="asset-filters">
      <select aria-label="素材类型" value={type} onChange={e => changeFilter(setType, e.target.value)}>
        <option value="">全部类型</option><option value="image">图片</option><option value="video">视频</option><option value="audio">音频</option>
        {Object.entries(imagePresetLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <select aria-label="引用状态" value={usage} onChange={e => changeFilter(setUsage, e.target.value)}>
        <option value="">全部引用</option><option value="used">已引用</option><option value="unused">未引用</option>
      </select>
      <select aria-label="生成状态" value={status} onChange={e => {
        if (e.target.value === 'pending') setFilter('全部');
        changeFilter(setStatus, e.target.value);
      }}>
        <option value="">全部状态</option><option value="pending">未生成</option><option value="ready">已有素材</option>
      </select>
      <Button aria-pressed={!!picked} disabled={!picked && !total} onClick={() => setPicked(picked ? null : new Set())}>{picked ? '取消' : '多选'}</Button>
    </div>
    <div className="library-body" onScroll={e => e.currentTarget.querySelector('.shot-menu:popover-open')?.hidePopover()}>
      <div className="asset-grid">{shown.map(a => {
        const used = usedBy.get(a.id) || [];
        const audio = a.type === 'audio';
        const voice = audio && a.promptId && project.assetPrompts?.find(p => p.type === 'voice' && p.id === a.promptId);
        const key = 'asset-' + a.id;
        const active = picked ? picked.has(key) : selected?.sourceId === a.id;
        return <div key={key} ref={highlight?.id === a.id ? card : null} className={'asset' + (highlight?.id === a.id ? ' located' : '') + (active ? ' used' : '')}>
          <button className="cover" draggable={!picked} onDragStart={e => {
            e.dataTransfer.effectAllowed = 'copy';
            e.dataTransfer.setData(assetType, a.id);
          }} title={picked ? '切换选择' : audio ? '试听音频' : a.type === 'video' ? '全屏播放视频' : '全屏查看图片'}
            onClick={() => picked ? toggle(key) : audio ? useAsset(a) : previewMedia(shown, a)}>
            <Thumb asset={a} onInfo={onInfo} />
            <span><Icon name={audio ? 'music' : a.type} size={13}/>{a.duration > 0 && a.duration + 's'}</span>
            {editing.has(a.id) ? <em className="editing" role="status"><i className="shot-loader" />编辑中</em>
              : queuedIds.has(a.id) && <em>队列中</em>}
          </button>
          {picked && <input type="checkbox" aria-label={'选择 ' + a.name} checked={active} onChange={() => toggle(key)}/>}
          <ActionMenu title={a.name + ' 素材菜单'} width={144}>
            {voice && <Button icon="music" onClick={() => createAudio(voice.prompt, voice, true)}>重新生成音色</Button>}
            {!audio && canApply && !picked && <Button icon={a.type} onClick={() => useAsset(a)}>用作片段画面</Button>}
            {a.type === 'image' && <>
              <Button icon="import" onClick={() => replaceImage(a.id)}>替换图片</Button>
              <Button icon="edit" onClick={() => createImage(null, a.id)}>编辑图片</Button>
            </>}
            <Button icon="download" onClick={() => onDownload(a)}>下载</Button>
          </ActionMenu>
          <b title={a.name}>{a.name}</b>
          <small>{audio ? '音频' : a.resolution?.replace('x',' × ') || '读取尺寸中'}</small>
          <div className="refs">{project.music?.id === a.id ? '音乐轨' : used.length ? used.map(i => <button key={i} title={'定位片段 ' + number(i)}
            onClick={() => select(clips[i])}>#{number(i)}</button>) : '未引用'}</div>
        </div>;
      })}
      {presets.map(p => {
        const audio = p.type === 'voice';
        const job = presetJob(p, jobs);
        const key = presetKey(p);
        const action = audio ? '生成音色' : '生成' + (imagePresetLabels[p.type] || '参考') + '图';
        return <div className="preset-card" key={key}>
          <button className="ref-preset" title={p.prompt} disabled={!!job} aria-label={action + ' · ' + p.name}
            aria-pressed={picked ? picked.has(key) : undefined}
            onClick={() => picked ? toggle(key) : audio ? createAudio(p.prompt, p, true) : createImage(p.clip || null, null, p.clip ? undefined : p)}>
            <small>{job ? queueLabels[job.status] : <><Icon name={audio ? 'music' : 'spark'} size={13}/>{action}</>}</small>
            <b>{p.name}</b>
          </button>
          {picked && !job && <input type="checkbox" aria-label={'选择' + action.slice(2) + ' · ' + p.name}
            checked={picked.has(key)} onChange={() => toggle(key)}/>}
        </div>;
      })}</div>
      {!shown.length && !presets.length && <p className="empty">{type || usage || status ? '没有符合条件的素材' : filter === '全部' ? '拖入图片、视频或音频上传' : '生成的素材将保存在这里'}</p>}
    </div>
    {picked ? <div className="asset-batch">
      <div className="bar"><small aria-live="polite">已选 {count} / {total}</small><div className="spacer"/>
        <Button disabled={!total} onClick={() => setPicked(new Set(all ? [] : [
          ...shown.map(a => 'asset-' + a.id), ...available.map(presetKey),
        ]))}>{all ? '取消全选' : '全选'}</Button>
      </div>
      {!!presets.length && <div className="bar">
        <Button className="primary" icon="spark" disabled={!toGenerate.length || !!progress}
          onClick={() => generatePresets(toGenerate, () => { setPicked(null); setStatus(''); })}>批量生成 ({toGenerate.length})</Button>
      </div>}
      {!!shown.length && <div className="bar">
        <Button className="primary" icon="download" disabled={!chosen.length || !!progress} onClick={archive}>{progress || '批量下载'}</Button>
        <Button className="danger" disabled={!chosen.length || !!progress}
          onClick={() => confirmDelete(chosen.map(a => a.id), () => setPicked(new Set()))}>删除{chosen.length ? ' (' + chosen.length + ')' : ''}</Button>
      </div>}
    </div> : <div className="hint">{presets.length && !shown.length ? '点击占位卡片填写生成参数' : '拖到时间线片段或右侧参考素材区添加引用'}</div>}
  </aside>;
}

function Duration({ value, change }) {
  const [draft, setDraft] = useState(null);
  return <input type="number" min=".1" step=".1" value={draft ?? value}
    onChange={e => setDraft(e.target.value)}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    onBlur={() => { if (Number(draft) > 0 && Number.isFinite(+draft)) change(+draft); setDraft(null); }} />;
}

const referenceType = 'application/x-storyboard-reference';

export function Inspector({ dropReference, locateImage, upload, project, exports, previewMedia, selected, tab, setTab, update, sync, error, submit, busy, select, createImage, createAudio, jobs }) {
  const { clips, assets } = project;
  const visuals = assets.filter(a => a.type !== 'audio');
  const drop = useFileDrop(upload, (id, slot) => {
    const asset = assets.find(a => a.id === id);
    if (asset && selected) dropReference(selected, asset, slot);
  });
  const i = clips.indexOf(selected);
  const form = selected?.videoPrompt;
  const change = patch => {
    const apply = p => ({ ...p, clips: p.clips.map(c => c.id === selected.id ? { ...c, ...patch } : c) });
    if ('videoPrompt' in patch || 'resolution' in patch) sync(apply);
    else update({ clips: apply(project).clips }, 'subtitle' in patch ? 'subtitle-' + selected.id : undefined);
  };
  const frames = form?.mode === 'frames2video';
  const changeForm = patch => {
    const next = { ...form, ...patch };
    if (next.assetIds.some(id => assets.some(a => a.id === id && a.type === 'audio'))) next.enableSound = 'on';
    if (next.mode === 'frames2video') {
      if (next.assetIds.length > 2 || next.assetIds.some(id => visuals.find(a => a.id === id)?.type !== 'image')) {
        if (!frames || next.assetIds.length >= form.assetIds.length) return error('首尾帧仅支持最多两张图片，请先移除多余的引用');
      }
      if (frames && form.assetIds.length === 2 && next.assetIds[0] === form.assetIds[1] && next.assetIds.length === 1) next.tailOnly = true;
      if (form.tailOnly && next.assetIds.length === 2 && next.assetIds[0] === form.assetIds[0]) next.assetIds.reverse();
    }
    if (!next.tailOnly || next.mode !== 'frames2video' || next.assetIds.length !== 1) delete next.tailOnly;
    change({ videoPrompt: next });
  };
  const [dropTarget, setDropTarget] = useState(null);
  const mixed = selected ? references(selected, assets) : [];
  const refs = form ? form.assetIds.map(id => mixed.find(a => a.id === id)) : [];
  const slots = selected ? referenceSlots(selected, project, refs, jobs) : [];
  const pendingCount = slots.filter(a => a?.pending).length;
  const speech = clipAudioPrompts(project, selected);
  function placeholder({ pending: preset, job }) {
    const audio = preset.type === 'voice';
    const label = audio ? '音色' : imagePresetLabels[preset.type] || '图片';
    const action = audio ? '生成音频' : '生成片段参考图';
    return <button key={preset.id ? 'preset-' + preset.id : 'clip-prompt'} className="ref-preset"
      title={label + ' · ' + preset.name + '\n' + preset.prompt}
      aria-label={action + ' · ' + label + ' · ' + preset.name} disabled={!!job}
      onClick={() => audio ? createAudio(preset.prompt, preset, true) : createImage(selected, null, preset.id ? preset : undefined)}>
      <small>{job ? queueLabels[job.status] : <><Icon name={audio ? 'music' : 'spark'} size={12}/>{label}</>}</small>
      <b>{preset.name}</b>
    </button>;
  }
  const frameNames = ['首帧', '尾帧'];
  function referenceDrop(slot) {
    const target = slots[slot];
    return {
      className: (target ? '' : 'ref-upload') + (dropTarget === slot ? ' ref-target' : ''),
      onDragOver(e) {
        if (!e.dataTransfer.types.includes(referenceType)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDropTarget(slot);
      },
      onDragLeave(e) {
        if (!e.currentTarget.contains(e.relatedTarget)) setDropTarget(null);
      },
      onDrop(e) {
        if (!e.dataTransfer.types.includes(referenceType)) return;
        e.preventDefault();
        e.stopPropagation();
        setDropTarget(null);
        const id = e.dataTransfer.getData(referenceType);
        if (!target) {
          if (frames && refs.length === 1 && refs[0].id === id) changeForm({ tailOnly: slot === 1 });
          return;
        }
        const assetIds = reorderReferences(form.assetIds, id, target.id);
        if (assetIds !== form.assetIds) changeForm({ assetIds });
      },
    };
  }
  return <aside className="inspector">
    <div className="tabs">{['项目信息','片段信息'].map((name, i) =>
      <button className={tab === i ? 'active' : ''} key={name} onClick={() => setTab(i)}>{name}</button>)}</div>
    {tab === 0 ? <div className="form">
      <label>项目标题<input value={project.title} onChange={e => update({ title: e.target.value }, 'title')}/></label>
      <label>注释<textarea rows={4} value={project.notes} onChange={e => update({ notes: e.target.value }, 'notes')}/></label>
      <label>导出分辨率<Size value={project.resolution} onChange={resolution => update({ resolution })} /></label>
      <div className="bar"><small>总时长</small><b>{timecode(end(clips.at(-1)))}</b></div>
      <div className="bar"><small>片段</small><b>{clips.length}</b><small>素材</small><b>{assets.length}</b></div>
      <small>生成工作流 · video_generator</small>
      <ExportHistory exports={exports} boardId={project.boardId} />
    </div> : !selected ? <div className="empty">在时间线上选择片段{clips.length > 0 && <button onClick={() => select(clips[0])}>选择第一个片段</button>}</div>
      : <><div className="form" key={selected.id}>
        <div className="bar"><strong>片段 {number(i)}</strong><small>{timecode(selected.start)} – {timecode(end(selected))}</small></div>
        <div className="fields">
          <label>时长（秒）<Duration value={selected.duration} change={v => update({ clips: resize(clips, i, v) })} /></label>
          <label>分辨率<Size value={selected.resolution} onChange={resolution => change({ resolution })} /></label>
        </div>
        <div><div className="field-title">视频提示词</div><Prompt clip={form} assets={assets} change={changeForm} /></div>
        <div {...drop}><div className="field-title">参考素材 <small>{refs.length}{pendingCount > 0 && ' · 待生成 ' + pendingCount}</small></div>
          <div className="ref-list">{slots.map((a, slot) => a?.pending ? placeholder(a) : !a ?
            <button key={'empty-' + slot} {...referenceDrop(slot)} data-frame={slot} title={'上传' + frameNames[slot]}
              onClick={() => upload(null, slot)}><Icon name="plus" />{frameNames[slot]}</button>
            : <div key={a.id} {...referenceDrop(slot)} title={a.name + (frames ? ' · 拖动互换首尾帧' : refs.length > 1 ? ' · 拖拽排序' : '')}
              draggable={frames || refs.length > 1}
              onDragStart={e => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData(referenceType, a.id);
              }}
              onDragEnd={() => setDropTarget(null)}>
            <button className="ref-preview"
              aria-label={(a.type === 'video' ? '全屏播放 ' : a.type === 'audio' ? '试听 ' : '在素材库定位 ') + a.name}
              onClick={() => a.type === 'image' ? locateImage(a.id) : previewMedia(refs, a)}><Thumb asset={a} /></button>
            {frames && slot < 2 ? <button className="frame-upload" title={'替换' + frameNames[slot]}
              onClick={() => upload(null, slot)}><Icon name="import" size={11}/>{frameNames[slot]}</button>
              : <span>Mixed {mixed.indexOf(a) + 1}</span>}
            <Button icon="close" title="移除引用" onClick={() => changeForm({
              assetIds: form.assetIds.filter(id => id !== a.id),
              prompt: form.prompt.replaceAll('@[' + a.id + ']', ''),
            })} />
          </div>)}
            {(!frames || refs.length < 2) && <ActionMenu className="ref-upload" icon="plus" title="上传/新建" label="上传/新建" width={156}>
              <Button icon="import" onClick={() => upload(null, frames ? (form.tailOnly ? 0 : refs.length) : undefined)}>上传素材</Button>
              <Button icon="spark" onClick={() => createImage(selected)}>生成片段参考图</Button>
            </ActionMenu>}
            {!frames && !slots.length && <small>拖入文件或输入 @ 选择素材</small>}
          </div>
          {mixed.some(a => a.type === 'audio') && <small>原声已开启 · {mixed.map((a, i) => a.type === 'audio'
            ? 'Mixed ' + (i + 1) + ' ' + (a.speakerName || a.name) : null).filter(Boolean).join('、')}</small>}
        </div>
        <details className="video-settings">
          <summary>视频生成参数</summary>
          <label>LibTV 模型<select value={form.model} onChange={e => changeForm({ model: e.target.value })}>
            {videoModels.map(v => <option key={v}>{v}</option>)}
          </select></label>
          <label>参考模式<select value={form.mode || ''} onChange={e => changeForm({ mode: e.target.value })}>
            <option value="">自动</option><option value="frames2video">首尾帧（按引用顺序）</option>
          </select></label>
          <div className="fields">{[['aspect','比例',aspects], ['quality','清晰度',qualities],
            ['enableSound','生成原声',['off','on']]].map(([key,label,choices]) =>
            <label key={key}>{label}<select value={form[key]} disabled={key === 'enableSound' && mixed.some(a => a.type === 'audio')} onChange={e => changeForm({ [key]: e.target.value })}>
              {key !== 'enableSound' && <option value="">自动</option>}
              {choices.map(v => <option key={v} value={v}>{{off:'关闭',on:'开启'}[v] || v}</option>)}
            </select></label>)}
            <div className="generation-duration">
              <div>生成时长 <output>{generationDuration(selected)} 秒</output>
                <button type="button" aria-pressed={!form.duration} onClick={() => changeForm({ duration: '' })}>自动</button>
              </div>
              <input type="range" aria-label="生成时长（秒）" min={videoDurations[0]} max={videoDurations.at(-1)} step="1"
                value={generationDuration(selected)} onChange={e => changeForm({ duration: e.target.value })}/>
            </div>
          </div>
        </details>
        <label>字幕<textarea rows={3} placeholder="输入当前片段的字幕" value={selected.subtitle} onChange={e => change({ subtitle: e.target.value })}/></label>
        {!!speech.length && <div className="clip-speech">
          <div className="field-title">片段配音</div>
          {speech.map(({ prompt, voice, label }, index) => <Button key={index} icon="music"
            title={'生成音频 · ' + (voice ? voice.name + ' · ' : '') + label + ' · ' + prompt}
            onClick={() => createAudio(prompt, voice)}>
            <span>{voice && voice.name + ' · '}{label} · {prompt}</span>
          </Button>)}
        </div>}
        <label>片段画面<select value={selected.sourceId} onChange={e => change({ sourceId: e.target.value })}>
          <option value="">暂无画面</option>{visuals.map(a => <option value={a.id} key={a.id}>{a.name}</option>)}
        </select></label>
      </div>
      <div className="generate">
        <small>LibTV · {form.model}　/　{generationDuration(selected)} 秒</small>
        <Button className="primary" icon="spark" disabled={!form.prompt.trim() || busy} onClick={() => {
          try { generation(selected, assets); submit(selected, i); } catch (e) { error(e.message); }
        }}>{busy ? '生成队列中' : '生成视频'}</Button>
      </div></>}
  </aside>;
}
