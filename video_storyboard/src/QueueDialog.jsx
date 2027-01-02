import { useEffect, useState } from 'react';
import { imageModels } from './images.js';
import { generationOptions, videoModelGroups } from './model.js';
import { Button, GroupedSelect, Icon, ImageModelSelect, Modal, SelectDialog } from './ui.jsx';
import { queueLabels } from './queueView.js';

const filters = { all: '全部', running: '生成中', queued: '排队中', paused: '已暂停', failed: '失败', completed: '已完成', cancelled: '已取消' };
const storyLabels = { grid: '故事板', cell: '分镜图片', repair: '分镜返修', video: '故事板视频' };
function stepLabel(step) {
  if (step.shot) return '分镜图片';
  if (step.story) return storyLabels[step.story.type];
  if (step.kind === 'audio') return '音频';
  if (step.kind === 'image') return step.clip ? '参考图' : '图片';
  return '视频';
}
const queueType = 'application/x-storyboard-task';

export function QueueSettings({ requireStoryboard, concurrency, defaultModels, notifications, save, close }) {
  const [required, setRequired] = useState(requireStoryboard !== false);
  const [alerts, setAlerts] = useState(notifications);
  const [models, setModels] = useState(defaultModels);
  const [images, setImages] = useState(null);
  const [parallel, setParallel] = useState(concurrency !== null);
  useEffect(() => {
    let live = true;
    Promise.all(['text_to_image', 'image_to_image'].map(mode => imageModels(mode).catch(() => [])))
      .then(lists => { if (live) setImages([...new Set(lists.flat())]); });
    setModels(prev => ({
      image: generationOptions.imageModels.includes(prev.image) ? prev.image : '',
      video: generationOptions.videoModels.includes(prev.video) ? prev.video : generationOptions.videoModels[0],
    }));
    return () => { live = false; };
  }, [generationOptions]);
  const [limits, setLimits] = useState(concurrency || { image: 5, video: 3 });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const valid = Object.values(limits).every(n => Number.isSafeInteger(n) && n > 0);
  async function apply(value) {
    setPending(true);
    try { await save({ requireStoryboard: required, concurrency: value, defaultModels: models, notifications: alerts }); }
    catch (e) { setError(e.message); setPending(false); }
  }
  return <SelectDialog title="设置" className="queue-settings" close={close} busy={pending}>
    <div className="bar"><strong>默认模型</strong><small>所有项目共用</small></div>
    <div className="model-defaults">
      <ImageModelSelect label="默认图片模型" models={images} value={models.image} disabled={pending}
        automatic={images === null ? '正在加载…' : images.length ? '自动（按工作流）' : '未读取到图片模型'}
        onChange={image => setModels({ ...models, image })}/>
      <GroupedSelect label="默认视频模型" groups={videoModelGroups} value={models.video} disabled={pending}
        onChange={video => setModels({ ...models, video })}/>
    </div>
    <small>图片模型不可用时自动选择可用模型。项目未设置默认视频模型或该模型不可用时，使用此处的视频模型。</small>
    <label className="bar"><input className="reference-switch" type="checkbox" role="switch" checked={required}
      disabled={pending} onChange={e => setRequired(e.target.checked)}/>生成视频前需要故事板</label>
    <small>开启后跳过未生成过整板图片的片段，无需拆分或采用。</small>
    <div className="bar"><strong>完成通知</strong>
      {[['export', '导出完成通知'], ['video', '视频生成完毕通知'], ['grid', '故事板图片生成完毕通知']].map(([key, label]) =>
        <label key={key}><input type="checkbox" checked={alerts?.[key] !== false} disabled={pending}
          onChange={e => setAlerts({ ...alerts, [key]: e.target.checked })}/>{label}</label>)}
    </div>
    <div className="bar"><strong>生成队列并发数</strong>
      <label><input type="checkbox" checked={parallel} disabled={pending} onChange={e => setParallel(e.target.checked)}/>图片和视频并行</label>
    </div>
    {[['image', '图片生成', '文生图、图生图和分镜参考图'], ['video', '视频生成', '单个片段和批量生成的视频']].map(([key, title, note]) =>
      <label className="queue-limit" key={key}>
        <Icon name={key} size={20}/>
        <span>{title}<small>{note}</small></span>
        <input type="number" aria-label={title + '并发数'} min="1" step="1" disabled={pending} value={limits[key]}
          onChange={e => { setParallel(true); setLimits({ ...limits, [key]: e.target.value === '' ? '' : Number(e.target.value) }); setError(''); }}/>
      </label>)}
    <small>{parallel ? '音频单独排队，每次生成一条。降低并发数不会中断进行中的任务。' : '当前逐个执行，修改并发数将开启并行。'}</small>
    {(!valid || error) && <div className="danger" role="alert">{error || '并发数必须是正整数'}</div>}
    <div className="bar">
      {parallel && <Button disabled={pending} onClick={() => apply(null)}>恢复串行执行</Button>}
      <div className="spacer"/>
      <Button disabled={pending} onClick={close}>取消</Button>
      <Button className="primary" disabled={pending || !valid} onClick={() => apply(parallel ? limits : null)}>{pending ? '保存中…' : '保存'}</Button>
    </div>
  </SelectDialog>;
}

export function QueueDialog({ summary, control, retry, retryAll, reorder, dismiss, refreshQueue, close, actions, renderResult, children }) {
  const [lookup, setLookup] = useState(null);
  const [picked, setPicked] = useState([]);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [drop, setDrop] = useState(null);
  const { rows, counts } = summary;
  const visible = rows.filter(row => filter === 'all' || row.status === filter);
  const selectable = row => ['queued', 'running', 'paused'].includes(row.status)
    && !(row.job.pendingSave && row.status === 'running');
  const active = visible.filter(selectable);
  const selected = active.filter(row => picked.includes(row.id));
  const first = rows.find(row => row.status === 'queued');
  const failedClips = rows.filter(row => row.status === 'failed' && row.job.clip);
  const count = selected.filter(row => row.status === 'paused').length;
  function select(ids) { setPicked(ids); setConfirming(false); }
  async function apply(action, job) {
    setPending(true);
    setError('');
    try {
      if (action === 'retryAll') {
        const skipped = await retryAll();
        if (skipped) setError(skipped + ' 项已有任务或缺少参数，请检查失败记录');
      } else if (action === 'query') {
        await control('query', [job.id], lookup?.id === job.id ? lookup : undefined);
        setLookup(null);
      } else if (action === 'retry') await retry(job);
      else if (action === 'dismiss') await dismiss(job.id);
      else if (action === 'move') await reorder(job.id, job.targetId, job.after);
      else await control(action, selected.map(row => row.id));
      if (action === 'cancel') select([]);
    } catch (e) { setError(e.message); }
    finally { setPending(false); setConfirming(false); }
  }
  return <Modal title="后台队列" className="queue-manager" close={close}
    actions={<><Button disabled={pending} onClick={refreshQueue}>刷新队列</Button>{actions}</>}>
    {children}
    <div className="queue-filters">
      {Object.entries(filters).map(([key, label]) => <Button key={key} aria-pressed={filter === key}
        disabled={pending} onClick={() => { setFilter(key); select([]); setError(''); }}>
        {label} {counts[key] ?? 0}
      </Button>)}
    </div>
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
        <Button className="batch-open" disabled={pending || !failedClips.length} onClick={() => apply('retryAll')}>重试全部失败片段 · {failedClips.length}</Button>
      </>}
    </div>
    <div className="queue-list">
      {!visible.length && <div className="empty">{filter === 'all' ? '暂无生成任务' : '当前状态下没有任务'}</div>}
      {visible.map(row => {
        const { id, job, name, steps, status, progress } = row;
        const failed = status === 'failed';
        const canQuery = job.kind === 'video' && job.input?.plugin === 'libtv' && !job.pendingSave && job.videoTask?.status !== 'not_submitted';
        const source = job.videoTask;
        const manual = source?.manual || !(source?.executionId || source?.nodeKey);
        const checked = selectable(row) && picked.includes(id);
        const movable = !pending && status === 'queued';
        return <div className="queue-row" data-checked={checked} data-status={status} key={id}
          draggable={movable} data-drop={drop?.targetId === id ? (drop.after ? 'after' : 'before') : undefined}
          onDragStart={e => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData(queueType, id);
          }}
          onDragOver={e => {
            if (!movable || !e.dataTransfer.types.includes(queueType)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const rect = e.currentTarget.getBoundingClientRect();
            setDrop({ targetId: id, after: e.clientY >= rect.top + rect.height / 2 });
          }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setDrop(null); }}
          onDragEnd={() => setDrop(null)}
          onDrop={e => {
            if (!movable || drop?.targetId !== id) return;
            e.preventDefault();
            const source = e.dataTransfer.getData(queueType);
            if (source && source !== id) apply('move', { id: source, ...drop });
            setDrop(null);
          }}>
          <label>
            {movable && <span className="queue-grip" title="拖动调整排队顺序">⠿</span>}
            {selectable(row) ? <input type="checkbox" aria-label={'选择' + name} disabled={pending} checked={checked}
              onChange={() => select(checked ? picked.filter(key => key !== id) : [...picked, id])}/> :
              <Icon name={job.kind === 'audio' ? 'music' : job.kind === 'image' ? 'image' : 'video'}/>}
            <span>{name}</span>
          </label>
          <div className="queue-steps">
            {steps.map((step, i) => <span key={step.id} data-status={step.status}>
              {i > 0 && ' → '}{stepLabel(step)} · {step.pendingSave && step.status === 'running' ? '正在保存到本地' : step.queryOnly && step.status === 'running' ? '正在回查' : queueLabels[step.status]}
            </span>)}
            <div className="queue-progress">
              <progress aria-label={name + '生成进度'} max="100" value={progress}/><small>{progress}%</small>
            </div>
            {job.progress && selectable(row) && <small>节点 {job.progress.done} / {job.progress.total}　{job.progress.label}</small>}
            {job.story && <small>任务 {job.videoTask?.taskId || job.executionId || job.id}</small>}
            {renderResult?.(job)}
            {failed && <div className="danger">{job.error}</div>}
            {failed && canQuery && (lookup?.id === job.id ? <div className="queue-lookup">
              <small>核对片段后取回原视频，不重新生成。旧版节点可粘贴完整的「工作流生成视频-…」名称。</small>
              <input type="text" aria-label="原视频任务" placeholder="工作流执行 ID 或视频节点 ID（v-…）" value={lookup.queryTask}
                onChange={e => setLookup({ ...lookup, queryTask: e.target.value })}/>
              <input type="text" aria-label="原画布" placeholder="画布链接或 ID，留空使用当前绑定" value={lookup.projectUuid}
                onChange={e => setLookup({ ...lookup, projectUuid: e.target.value })}/>
              <div className="bar">
                <Button disabled={pending} onClick={() => setLookup(null)}>取消</Button>
                <Button className="primary" disabled={pending || !lookup.queryTask.trim()} onClick={() => apply('query', job)}>查询并取回</Button>
              </div>
            </div> : <Button className="secondary" disabled={pending}
              aria-label="回查视频" title={manual ? '填写原任务标识，仅查询已有视频' : '原执行 ID ' + (source.executionId || source.nodeKey)}
              onClick={() => manual ? setLookup({ id: job.id, projectUuid: source?.projectUuid || '', queryTask: source?.manual || '' })
                : apply('query', job)}>回查视频</Button>)}
            {failed && job.dependsOn && <small>重试将复用已生成的参考图</small>}
          </div>
          {status === 'queued' && <Button className="secondary" disabled={!movable || row === first} onClick={() => apply('move', { id })}>置顶</Button>}
          {failed && <div>
            {job.uncertain ? <Button disabled={pending} onClick={refreshQueue}>回查原任务</Button> : job.input || job.kind !== 'image'
              ? <Button className="batch-open" disabled={pending} onClick={() => apply('retry', job)}>{job.pendingSave ? '重试保存' : canQuery ? '重新生成' : '重试'}</Button>
              : <small>旧任务请重新提交</small>}
            <Button disabled={pending} title="关闭失败记录" onClick={() => apply('dismiss', job)}>移除</Button>
          </div>}
        </div>;
      })}
    </div>
    {error && <div role="alert" className="danger">{error}</div>}
    <small>拖动排队中的任务可调整顺序。进度按已处理的工作流节点计算。暂停在当前节点结束后生效，已提交的请求仍可能计费。</small>
  </Modal>;
}
