import { useEffect, useState } from 'react';
import { generationDuration, imagePresetLabels, number, uid } from './model.js';
import { imageModels, imageSizes } from './images.js';
import { batchOptions, batchPlan, imageDescription, prepareBatch, presetBatch, presetKey } from './batch.js';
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
  }, [images]);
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

export default function BatchDialog({ project, selection, jobs, ready, submit, close, defaultModel }) {
  const { clips, assets } = project;
  const [batchId] = useState(uid);
  const { busy, available, missing } = batchOptions(project, jobs);
  const [action, setAction] = useState(() => clips.some(c =>
    missing.includes(c.id) && c.videoPrompt.mode === 'frames2video') ? 'video' : 'both');
  const [mode, setMode] = useState('text_to_image');
  const [models, setModels] = useState([]);
  const [choice, setChoice] = useState(defaultModel);
  const [size, setSize] = useState('2k');
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  const [prompts, setPrompts] = useState(() => Object.fromEntries(clips.map(c => [c.id, imageDescription(c, assets)])));
  const [picked, setPicked] = useState(null);
  const image = action !== 'video';
  const video = action !== 'image';
  const defaults = video ? missing : selection.length ? selection : available;
  const selected = available.filter(id => (picked ?? defaults).includes(id));
  const model = models.includes(choice) ? choice : models[0];
  const sizes = imageSizes(model);
  const resolution = sizes.includes(size) ? size : sizes[0];
  useEffect(() => {
    if (!image) return;
    let live = true;
    setModels([]);
    imageModels(mode).then(list => { if (live) setModels(list); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [image, mode]);
  function toggle(id) {
    setError('');
    setPicked(selected.includes(id) ? selected.filter(v => v !== id) : [...selected, id]);
  }
  async function start() {
    setError('');
    try {
      const rows = batchPlan(project, selected, { action, mode, model, resolution, prompts });
      const items = await prepareBatch(rows, assets, name => setPending('准备' + name + '…'));
      setPending('正在提交…');
      await submit(batchId, items);
      close();
    } catch (e) { setError(e.message); setPending(''); }
  }
  return <SelectDialog className="batch" title="批量生成分镜" close={close} busy={!!pending}>
    <fieldset disabled={!!pending}>
      <div className="image-modes">
        {[['both', '参考图 → 视频'], ['image', '仅生成参考图'], ['video', '仅生成视频']].map(([key, label]) =>
          <button key={key} aria-pressed={action === key} className={action === key ? 'active' : ''}
            onClick={() => { setAction(key); setError(''); }}>{label}</button>)}
      </div>
      {image && <div className="batch-settings">
        <label>生图方式<select value={mode} onChange={e => { setMode(e.target.value); setError(''); }}>
          <option value="text_to_image">文生图</option><option value="image_to_image">图生图</option>
        </select></label>
        <ImageModelSelect label="图片模型" models={models} value={model} onChange={setChoice}
          disabled={!!pending} placeholder={error ? '加载失败' : '读取模型中…'}/>
        <label>分辨率<select value={resolution} onChange={e => setSize(e.target.value)}>
          {sizes.map(v => <option key={v}>{v}</option>)}
        </select></label>
      </div>}
      {image && mode === 'image_to_image' && <small>每段使用自己的 1 至 4 张参考图片，提交时会将这些图片转存至公网。</small>}
      <div className="bar">
        <strong>已选 {selected.length} / {clips.length} 段</strong>
        <div className="spacer"/>
        {video && <button onClick={() => setPicked(null)}>仅选未生成</button>}
        {!!selection.length && <button onClick={() => setPicked(selection)}>时间线所选</button>}
        <button onClick={() => setPicked(available)}>全选</button>
        <button onClick={() => setPicked([])}>清空</button>
      </div>
      <div className="batch-rows">
        {clips.map((clip, i) => {
          const id = clip.id, checked = selected.includes(id), locked = busy.has(id);
          const asset = assets.find(a => a.id === clip.sourceId);
          const form = clip.videoPrompt;
          return <div key={id} className="batch-row" data-checked={checked}>
            <div className="batch-choice">
              <input id={'batch-' + id} type="checkbox" checked={checked} disabled={locked} onChange={() => toggle(id)}
                aria-label={'选择片段 ' + number(i)}/>
              {asset && <AssetButton asset={asset} disabled={locked} aria-pressed={checked} onClick={() => toggle(id)}/>}
              <label htmlFor={'batch-' + id}><b>{number(i)}</b></label>
            </div>
            <div>
              {image && checked && <textarea rows={2} aria-label={'片段 ' + number(i) + ' 参考图提示词'}
                placeholder="输入参考图提示词" value={prompts[id]} onChange={e => setPrompts({ ...prompts, [id]: e.target.value })}/>}
              {(!image || !checked) && <p>{form.prompt || clip.subtitle || '未填写提示词'}</p>}
              <small>{locked ? '已在生成队列中' : video ? form.model + ' · ' + generationDuration(clip) + ' 秒' : clip.resolution}
                {!locked && ' · ' + form.assetIds.length + ' 份参考素材'}</small>
            </div>
          </div>;
        })}
      </div>
    </fieldset>
    <small>{image && '可逐段修改参考图提示词，新图自动加入对应片段。'}{action === 'both' && '出图失败会跳过该段视频。'}
      {video && '视频沿用各片段的视频表单。'} 提交可能产生费用。</small>
    {error && <div role="alert" className="danger">{error}</div>}
    <div className="bar">
      <span>{[image && selected.length + ' 个生图任务', video && selected.length + ' 个视频任务'].filter(Boolean).join(' + ')}</span>
      <Button icon="spark" className="primary" disabled={!ready || !!pending || !selected.length || (image && !model)}
        onClick={start}>{pending || '加入后台队列'}</Button>
    </div>
  </SelectDialog>;
}
