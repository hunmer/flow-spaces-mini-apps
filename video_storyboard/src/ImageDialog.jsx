import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Choices, SelectDialog } from './ui.jsx';
import { source } from './sample.js';
import Prompt from './Prompt.jsx';
import { removeMention, resolveImageMentions } from './mentions.js';
import { AssetButton } from './AssetCard.jsx';
import { imageModels, imageRatios, imageSizes, presetFields } from './images.js';
import { coverCharacters, generationOptions, regenerationNote } from './model.js';

export default function ImageDialog({ jobs = [], submitReference, ancestors = [], coverPreset, project, clip, shot: single, storyShots, fixedImage, imageId, preset, initialPrompt = '', referenceTarget, close, submit, defaultModel }) {
  const [creating, setCreating] = useState(null);
  const [preview, setPreview] = useState(null);
  const [index, setIndex] = useState(0);
  const shot = storyShots?.[index] || single;
  const multiple = storyShots?.length > 1;
  const submitting = useRef(false);
  const [mode, setMode] = useState(coverPreset?.mode || (shot || imageId ? 'image_to_image' : 'text_to_image'));
  const [replaceOriginal, setReplaceOriginal] = useState(false);
  const [models, setModels] = useState([]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const characters = useMemo(() => coverPreset ? coverCharacters(project) : [], [project, coverPreset]);
  const pictures = project.assets.filter(a => a.type === 'image');
  const objects = shot?.objectImageIds || [];
  if (objects.length) {
    const rank = new Map(objects.map((id, i) => [id, i]));
    pictures.sort((a, b) => (rank.get(a.id) ?? objects.length) - (rank.get(b.id) ?? objects.length));
  }
  if (fixedImage) pictures.unshift(fixedImage);
  if (imageId) pictures.sort((a, b) => Number(b.id === imageId) - Number(a.id === imageId));
  const [width, height] = (clip || project).resolution.split('x').map(Number);
  const [forms, setForms] = useState(() => (storyShots || [single]).map(item => ({
    title: '', negativePrompt: '', model: defaultModel, resolution: '2k',
    ratio: clip?.videoPrompt.aspect || (width === height ? '1:1' : width > height ? '16:9' : '9:16'),
    assetIds: coverPreset ? characters.slice(0, 4).map(a => a.id)
      : imageId ? [imageId] : (clip?.videoPrompt.assetIds || []).filter(id => pictures.some(a => a.id === id)).slice(0, 4),
    ...(preset && presetFields(preset)),
    prompt: initialPrompt,
    ...coverPreset,
    ...(item && Object.fromEntries(Object.entries(item.form).filter(([, value]) => value !== ''))),
  })));
  useEffect(() => {
    setForms(prev => prev.some(d => d.promptIds?.length)
      ? prev.map(d => resolveImageMentions(d, project.assets)) : prev);
  }, [project.assets]);
  const form = forms[index];
  const reserved = form.promptIds || [];
  const excluded = preset ? [...ancestors, preset.id] : ancestors;
  const presets = project.assetPrompts?.filter(p => !excluded.includes(p.id));
  const settings = forms[0];
  function change(patch) {
    const shared = 'ratio' in patch || 'model' in patch || 'resolution' in patch;
    setForms(prev => prev.map((d,i) => shared || index === i ? { ...d, ...patch } : d));
  }
  const edit = mode === 'image_to_image';
  const options = coverPreset ? [...new Set([...characters, ...pictures])] : pictures;
  const assetIds = edit ? form.assetIds : [];
  useEffect(() => {
    let live = true;
    setError('');
    setModels([]);
    imageModels(mode).then(values => { if (live) setModels(values); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [mode, attempt, generationOptions]);
  const model = models.includes(settings.model) ? settings.model : models[0] || '';
  const sizes = imageSizes(model);
  const ratios = imageRatios(mode, model);
  const ratio = ratios.includes(settings.ratio) ? settings.ratio : ratios[0];
  const resolution = sizes.includes(settings.resolution) ? settings.resolution : sizes[0];
  const target = edit && pictures.find(a => a.id === (imageId || form.assetIds[0]) && form.assetIds.includes(a.id));
  const replace = !!target && replaceOriginal;
  const draft = { id: String(index), videoPrompt: form, promptIds: reserved };
  function updatePrompt({ videoPrompt: next, promptIds }) {
    if (!fixedImage && next.assetIds.length + promptIds.length > 4) throw Error('最多选择 4 张参考图片');
    if (!edit && (promptIds.length > reserved.length || next.prompt.match(/@\[[^\]]+\]/g)?.some(tag => !form.prompt.includes(tag)))) setMode('image_to_image');
    if (target && !next.assetIds.includes(target.id)) setReplaceOriginal(false);
    change(resolveImageMentions({ prompt: next.prompt, assetIds: next.assetIds, promptIds }, project.assets));
  }
  function toggle(id) {
    if (id === target?.id) setReplaceOriginal(false);
    const ids = assetIds;
    change(ids.includes(id) ? { assetIds: ids.filter(v => v !== id), prompt: removeMention(draft, { id }) }
      : { assetIds: [...ids, id] });
  }
  const invalid = forms.findIndex(d => !d.prompt.trim() || d.promptIds?.length || (edit && !d.assetIds.length));
  async function generate() {
    if (submitting.current || invalid >= 0 || !model) return;
    submitting.current = true;
    setPending(true);
    setError('');
    try {
      const request = d => ({ ...d, cover: !!coverPreset, mode, model, ratio, resolution,
        editId: shot ? undefined : target?.id, replace, assetIds: edit ? d.assetIds : [] });
      if (storyShots) await submit(forms.map(request));
      else await submit(request(form), clip, referenceTarget, shot);
      close(true);
    } catch (e) { submitting.current = false; setError(e.message); setPending(false); }
  }
  if (creating) return <ImageDialog project={project} preset={creating} initialPrompt={creating.prompt}
    defaultModel={defaultModel} jobs={jobs} ancestors={excluded} submit={submitReference || submit} close={() => setCreating(null)}/>;
  const title = multiple ? '分镜图 · ' + forms.length + ' 个镜头' : shot ? '分镜图 · ' + shot.name
    : coverPreset ? '智能生成封面' : clip ? '生成片段参考图' : 'AI 生成图片';
  return <SelectDialog title={shot ? title + (edit ? ' · 图生图' : ' · 文生图') : title} close={close} busy={pending}>
    {(!shot || (storyShots && !fixedImage)) && <div className="image-modes">
      <button disabled={pending} className={!edit ? 'active' : ''} onClick={() => setMode('text_to_image')}>文生图</button>
      <button disabled={pending} className={edit ? 'active' : ''} onClick={() => setMode('image_to_image')}>图生图</button>
    </div>}
    <fieldset className="image-form" disabled={pending}>
      {multiple && <label>当前镜头<select aria-label="当前镜头" value={index} onChange={e => setIndex(+e.target.value)}>
        {storyShots.map((s,i) => <option key={i} value={i}>{s.name}</option>)}
      </select></label>}
      <label>标题<input name="title" placeholder="留空时自动命名" value={form.title}
        onChange={e => change({ title: e.target.value })}/></label>
      <div className={coverPreset ? 'cover-prompt' : 'image-prompt'}>
        <div className="field-title">图片提示词</div>
        <Prompt key={index} image imageLimit={fixedImage ? Infinity : 4} dialog disabled={pending} clip={draft} presets={presets}
          assets={options.filter(a => a.id !== fixedImage?.id)} change={updatePrompt} onError={setError}
          onMention={({ asset, preset }) => {
            if (asset) setPreview(asset);
            else if (!jobs.some(j => j.promptId === preset.id)) setCreating(preset);
          }}/>
        {!!reserved.length && <small>{reserved.map(id => {
          const name = presets?.find(p => p.id === id)?.name;
          return jobs.some(j => j.promptId === id) ? name + ' 生成中' : '点击 @' + name + ' 标签生成参考图';
        }).join(' · ')}</small>}
        {preview && <SelectDialog title={preview.name} close={() => setPreview(null)}><img src={source(preview.url)} alt={preview.name} style={{ width: '100%', maxHeight: '70vh', objectFit: 'contain' }}/></SelectDialog>}
      </div>
      {form.promptId && !replace && !referenceTarget && <small>首次生成将为关联片段添加参考图，跳过首尾帧模式。再次生成只存入素材库。</small>}
      {edit && <div>
        <div className="field-title">参考图片 · {fixedImage ? '底图 + ' + (assetIds.length - 1) + ' 张' : assetIds.length + ' / 4'}</div>
        <div key={index} className="image-options">
          {!pictures.length && <small>请先在素材库上传图片</small>}
          {options.map(a => {
            const index = assetIds.indexOf(a.id);
            const preset = objects.includes(a.id) && project.assetPrompts?.find(p => p.id === a.promptId);
            const object = objects.includes(a.id) && (preset?.name || a.name);
            return <AssetButton key={a.id} asset={a} aria-pressed={index >= 0}
              {...(object && { 'aria-label': '分镜对象 · ' + object, title: object, 'data-object': preset?.type || 'image' })}
              disabled={a.id === fixedImage?.id || (!fixedImage && index < 0 && assetIds.length + reserved.length >= 4)} onClick={() => toggle(a.id)}>
              {object && <span className="object-name">{object}</span>}
              {index >= 0 && <b>{index + 1}</b>}
            </AssetButton>;
          })}
        </div>
        {!shot && !coverPreset && !preset && !referenceTarget && <label className="replace-original">
          <input type="checkbox" disabled={!target} checked={replace} onChange={e => setReplaceOriginal(e.target.checked)} />
          替换原图{target ? ' · ' + target.name : imageId ? '（请选中原图）' : '（请先选择参考图）'}
        </label>}
        <small>提交时，所选参考图片将转存到公网供模型读取。</small>
      </div>}
      <details className="image-settings">
        <summary>图片设置 · {model || (error ? '加载失败' : '读取模型中…')} · {ratio} · {resolution}</summary>
        <Choices label="图片模型" values={models} value={model} change={model => change({ model })}/>
        <Choices label="比例" disabled={!!fixedImage} values={ratios} value={ratio} change={ratio => change({ ratio })}/>
        <Choices label="分辨率" values={sizes} value={resolution} change={resolution => change({ resolution })}/>
        <label>反向提示词<input placeholder="选填，描述需要避免的内容" value={form.negativePrompt}
          onChange={e => change({ negativePrompt: e.target.value })}/></label>
      </details>
    </fieldset>
    {error && <div className="danger">{error} {!models.length && <button onClick={() => setAttempt(n => n + 1)}>重试</button>}</div>}
    {multiple && invalid >= 0 && <button type="button" disabled={pending} onClick={() => setIndex(invalid)}>
      {storyShots[invalid].name} · {!forms[invalid].prompt.trim() ? '请填写图片提示词' : forms[invalid].promptIds?.length ? '请先生成引用对象' : '请选择参考图'}
    </button>}
    <small>{multiple ? '逐镜编辑提示词和参考图，共用图片设置。结果分别保存到对应镜头。'
      : fixedImage ? '第一张为固定底图，另选超过三张参考图时自动拼成一张。'
      : shot ? '生成结果将保存到素材库和该镜头的分镜图列表，保留原有视频参考素材。'
      : coverPreset ? '请替换提示词中的占位内容。第一张结果将自动设为视频封面，原图保留在素材库。'
      : referenceTarget && preset ? '第一张结果将同步替换所有片段中这张设定图的画面和引用，旧版保留在生成历史。'
      : referenceTarget ? regenerationNote(referenceTarget)
      : replace ? '第一张结果将替换原图，所有引用同步更新，可撤销。' : clip ? '生成后加入素材库和当前片段的参考素材，保留现有画面。' : '结果将保存到素材库的生成历史。'} 提交可能产生费用。</small>
    <Button className="primary" icon="spark" onClick={generate}
      disabled={pending || !model || invalid >= 0}>
      {pending ? '提交中，请勿关闭…' : multiple ? '生成 ' + forms.length + ' 个镜头' : shot ? '生成分镜图' : coverPreset ? '生成封面' : '生成图片'}
    </Button>
  </SelectDialog>;
}
