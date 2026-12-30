import { useEffect, useMemo, useRef, useState } from 'react';
import { generationDuration, generationForm, generationOptions, imagePresetLabels, number, uid } from './model.js';
import { imageModels } from './images.js';
import { batchOptions, batchPlan, prepareBatch, presetBatch, presetKey } from './batch.js';
import { libtvVoiceGroups, sampleModel, supportsVoicePrompt, voiceDescription } from './audio.js';
import { Button, GroupedSelect, ImageModelSelect, SelectDialog } from './ui.jsx';
import { AssetButton } from './AssetCard.jsx';

export function PresetBatchDialog({ presets, defaultModel, submit, close, ready }) {
  const [batchId] = useState(uid);
  const [models, setModels] = useState([]);
  const [choice, setChoice] = useState(defaultModel);
  const [voiceModel, setVoiceModel] = useState(sampleModel);
  const [voiceIds, setVoiceIds] = useState(new Map());
  const [voicePrompts, setVoicePrompts] = useState(new Map());
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const voices = presets.filter(p => p.type === 'voice').length;
  const images = presets.length - voices;
  const model = models.includes(choice) ? choice : models[0];
  useEffect(() => {
    if (!images) return;
    let live = true;
    imageModels('text_to_image').then(list => { if (live) setModels(list); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [images, generationOptions]);
  async function start() {
    setPending(true);
    try {
      await submit(batchId, presetBatch(presets, { model, voiceModel, voiceIds, voicePrompts }));
      close();
    } catch (e) { setError(e.message); setPending(false); }
  }
  return <SelectDialog className="batch" title="批量生成素材" close={close} busy={!!pending}>
    <fieldset disabled={pending}>
      <div className="model-defaults">
        {!!images && <ImageModelSelect label="文生图模型" models={models} value={model} onChange={setChoice}
          disabled={pending} placeholder={error ? '加载失败' : '读取模型中…'}/>}
        {!!voices && <GroupedSelect label="LibTV 音色样本 · 2 秒" groups={libtvVoiceGroups}
          value={voiceModel} onChange={setVoiceModel} disabled={pending}/>}
      </div>
      <div className="batch-rows">
        {presets.map(p => <div key={presetKey(p)} className="batch-row">
          <div><small>{p.type === 'voice' ? '音色' : imagePresetLabels[p.type] || '参考图'}</small><p title={p.name}>{p.name}</p></div>
          <div><p title={p.prompt}>{p.prompt}</p>
            {p.type === 'voice' && <>
              {supportsVoicePrompt('libtv', voiceModel) ? <>
                <small>音频提示词（选填）</small>
                <textarea aria-label={p.name + '音频提示词'} rows={2} placeholder="描述音色、语气和语速"
                  value={voicePrompts.get(p.id) ?? voiceDescription(p.description)}
                  onChange={e => setVoicePrompts(new Map(voicePrompts).set(p.id, e.target.value))}/>
              </> : <small>当前模型只提交语音文本</small>}
              <input aria-label={p.name + '音色 ID'} placeholder="音色 ID，留空用模型默认音色"
                value={voiceIds.get(p.id) || ''} onChange={e => setVoiceIds(new Map(voiceIds).set(p.id, e.target.value))}/>
            </>}
          </div>
        </div>)}
      </div>
    </fieldset>
    <small>完成后自动关联对应片段，跳过首尾帧和已有同一设定的引用。提交可能产生费用。</small>
    {error && <div role="alert" className="danger">{error}</div>}
    <div className="bar">
      <span>{images} 个图片任务 · {voices} 个音色任务</span>
      <Button className="primary" icon="spark" disabled={!ready || pending || !presets.length || (!!images && !model)}
        onClick={start}>{pending ? '正在提交…' : '加入后台队列'}</Button>
    </div>
  </SelectDialog>;
}

export default function BatchDialog({ project, selection, jobs, ready, submit, close }) {
  const { clips, assets } = project;
  const [batchId] = useState(uid);
  const { busy, available, missing } = useMemo(() => batchOptions(project, jobs), [project, jobs]);
  const byId = useMemo(() => new Map(assets.map(a => [a.id, a])), [assets]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  const [picked, setPicked] = useState(null);
  const [seconds, setSeconds] = useState(5);
  const submitting = useRef(false);
  useEffect(() => {
    const deadline = performance.now() + 5000;
    let timer;
    function tick() {
      const remaining = Math.max(0, deadline - performance.now());
      const count = Math.ceil(remaining / 1000);
      setSeconds(count);
      if (count) timer = setTimeout(tick, remaining - (count - 1) * 1000);
    }
    tick();
    return () => clearTimeout(timer);
  }, []);
  const checkedIds = new Set(picked ?? missing);
  const selected = available.filter(id => checkedIds.has(id));
  const canSubmit = seconds === 0 && ready && !pending && selected.length > 0;
  function toggle(id) {
    setError('');
    setPicked(checkedIds.has(id) ? selected.filter(v => v !== id) : [...selected, id]);
  }
  async function start() {
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    setError('');
    try {
      const rows = batchPlan(project, selected, { action: 'video' });
      const items = await prepareBatch(rows, assets, name => setPending('准备' + name + '…'));
      setPending('正在提交…');
      await submit(batchId, items);
      close();
    } catch (e) {
      submitting.current = false;
      setError(e.message);
      setPending('');
    }
  }
  return <SelectDialog className="batch" title="批量生成视频" close={close} busy={!!pending}>
    <fieldset disabled={!!pending}>
      <div className="bar">
        <strong>已选 {selected.length} / {clips.length} 段</strong>
        <div className="spacer"/>
        <button onClick={() => setPicked(null)}>仅选未生成</button>
        {!!selection.length && <button onClick={() => setPicked(selection)}>时间线所选</button>}
        <button onClick={() => setPicked(available)}>全选</button>
        <button onClick={() => setPicked([])}>清空</button>
      </div>
      <div className="batch-rows">
        {clips.map((clip, i) => {
          const id = clip.id, locked = busy.has(id), checked = !locked && checkedIds.has(id);
          const asset = byId.get(clip.sourceId);
          const form = generationForm(clip.videoPrompt);
          return <div key={id} className="batch-row" data-checked={checked}>
            <div className="batch-choice">
              <input id={'batch-' + id} type="checkbox" checked={checked} disabled={locked} onChange={() => toggle(id)}
                aria-label={'选择片段 ' + number(i)}/>
              {asset && <AssetButton asset={asset} disabled={locked} aria-pressed={checked} onClick={() => toggle(id)}/>}
              <label htmlFor={'batch-' + id}><b>{number(i)}</b></label>
            </div>
            <div>
              <p>{form.prompt || clip.subtitle || '未填写提示词'}</p>
              <small>{locked ? '已在生成队列中' : form.model + ' · ' + generationDuration(clip) + ' 秒 · ' + form.assetIds.length + ' 份参考素材'}</small>
            </div>
          </div>;
        })}
      </div>
    </fieldset>
    <strong>已确认所选片段的所有参考素材都可用吗？</strong>
    <small>每段沿用各自的视频提示词、生成参数和参考素材。提交可能产生费用。</small>
    {error && <div role="alert" className="danger">{error}</div>}
    <div className="bar">
      <span>{selected.length} 个视频任务</span>
      <div className="spacer"/>
      <Button disabled={!!pending} onClick={close}>取消</Button>
      <Button icon="spark" className="primary" disabled={!canSubmit} onClick={start}>
        {pending || (seconds ? '确认并提交（' + seconds + 's）' : '确认并提交')}
      </Button>
    </div>
  </SelectDialog>;
}
