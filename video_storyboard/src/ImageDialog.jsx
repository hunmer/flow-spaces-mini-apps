import { useEffect, useMemo, useState } from 'react';
import { Button, Choices, SelectDialog } from './ui.jsx';
import { AssetButton } from './AssetCard.jsx';
import { imageModels, imageRatios, imageSizes, presetFields } from './images.js';
import { coverCharacters, regenerationNote } from './model.js';

export default function ImageDialog({ coverPreset, project, clip, imageId, preset, initialPrompt = '', referenceTarget, close, submit, defaultModel }) {
  const [mode, setMode] = useState(coverPreset?.mode || (imageId ? 'image_to_image' : 'text_to_image'));
  const [replaceOriginal, setReplaceOriginal] = useState(false);
  const [models, setModels] = useState([]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const characters = useMemo(() => coverPreset ? coverCharacters(project) : [], [project, coverPreset]);
  const pictures = project.assets.filter(a => a.type === 'image');
  if (imageId) pictures.sort((a, b) => Number(b.id === imageId) - Number(a.id === imageId));
  const [width, height] = (clip || project).resolution.split('x').map(Number);
  const [form, setForm] = useState(() => ({
    title: '', negativePrompt: '', model: defaultModel, resolution: '2k',
    ratio: clip?.videoPrompt.aspect || (width === height ? '1:1' : width > height ? '16:9' : '9:16'),
    assetIds: coverPreset ? characters.slice(0, 4).map(a => a.id)
      : imageId ? [imageId] : (clip?.videoPrompt.assetIds || []).filter(id => pictures.some(a => a.id === id)).slice(0, 4),
    ...(preset && presetFields(preset)),
    prompt: initialPrompt,
    ...coverPreset,
  }));
  const change = patch => setForm(prev => ({ ...prev, ...patch }));
  const edit = mode === 'image_to_image';
  const roleMode = !!coverPreset && !edit;
  const options = roleMode ? characters : pictures;
  const assetIds = roleMode ? form.assetIds.filter(id => characters.some(a => a.id === id)) : edit ? form.assetIds : [];
  // 文生图工作流没有图片参数，有角色参考时按实际工作流读取模型并提交。
  const workflowMode = edit || assetIds.length ? 'image_to_image' : 'text_to_image';
  useEffect(() => {
    let live = true;
    setError('');
    setModels([]);
    imageModels(workflowMode).then(values => { if (live) setModels(values); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [workflowMode, attempt]);
  const model = models.includes(form.model) ? form.model : models[0] || '';
  const sizes = imageSizes(model);
  const ratios = imageRatios(workflowMode, model);
  const ratio = ratios.includes(form.ratio) ? form.ratio : ratios[0];
  const resolution = sizes.includes(form.resolution) ? form.resolution : sizes[0];
  const target = edit && pictures.find(a => a.id === (imageId || form.assetIds[0]) && form.assetIds.includes(a.id));
  const replace = !!target && replaceOriginal;
  function toggle(id) {
    if (id === target?.id) setReplaceOriginal(false);
    const ids = assetIds;
    change({ assetIds: ids.includes(id) ? ids.filter(v => v !== id) : [...ids, id] });
  }
  async function generate() {
    setPending(true);
    setError('');
    try {
      await submit({ ...form, cover: !!coverPreset, mode: workflowMode, model, ratio, resolution,
        editId: target?.id, replace, assetIds }, clip, referenceTarget);
      close();
    } catch (e) { setError(e.message); setPending(false); }
  }
  return <SelectDialog title={coverPreset ? '智能生成封面' : clip ? '生成片段参考图' : 'AI 生成图片'} close={close} busy={pending}>
    <div className="image-modes">
      <button disabled={pending} className={!edit ? 'active' : ''} onClick={() => setMode('text_to_image')}>文生图</button>
      <button disabled={pending} className={edit ? 'active' : ''} onClick={() => setMode('image_to_image')}>图生图</button>
    </div>
    <fieldset className="image-form" disabled={pending}>
      <label>标题<input name="title" placeholder="留空时自动命名" value={form.title}
        onChange={e => change({ title: e.target.value })}/></label>
      <label>图片提示词<textarea autoFocus name="prompt" rows={coverPreset ? 12 : 6} placeholder="描述主体、构图、风格和光线…" value={form.prompt}
        onChange={e => change({ prompt: e.target.value })}/></label>
      {form.promptId && !replace && !referenceTarget && <small>首次生成将为关联片段添加参考图，跳过首尾帧模式。再次生成只存入素材库。</small>}
      {(edit || (roleMode && characters.length > 0)) && <div>
        <div className="field-title">{roleMode ? '角色参考图' : '参考图片'} · {assetIds.length} / 4</div>
        <div className="image-options">
          {!pictures.length && <small>请先在素材库上传图片</small>}
          {options.map(a => {
            const index = assetIds.indexOf(a.id);
            return <AssetButton key={a.id} asset={a} aria-pressed={index >= 0}
              disabled={index < 0 && assetIds.length >= 4} onClick={() => toggle(a.id)}>
              {index >= 0 && <b>{index + 1}</b>}
            </AssetButton>;
          })}
        </div>
        {!coverPreset && !preset && !referenceTarget && <label className="replace-original">
          <input type="checkbox" disabled={!target} checked={replace} onChange={e => setReplaceOriginal(e.target.checked)} />
          替换原图{target ? ' · ' + target.name : imageId ? '（请选中原图）' : '（请先选择参考图）'}
        </label>}
        <small>{roleMode && !assetIds.length ? '未选择角色图，将仅使用文字生成。' : '提交时，所选参考图片将转存到公网供模型读取。'}</small>
      </div>}
      <details className="image-settings">
        <summary>图片设置 · {model || (error ? '加载失败' : '读取模型中…')} · {ratio} · {resolution}</summary>
        <Choices label="图片模型" values={models} value={model} change={model => change({ model })}/>
        <Choices label="比例" values={ratios} value={ratio} change={ratio => change({ ratio })}/>
        <Choices label="分辨率" values={sizes} value={resolution} change={resolution => change({ resolution })}/>
        <label>反向提示词<input placeholder="选填，描述需要避免的内容" value={form.negativePrompt}
          onChange={e => change({ negativePrompt: e.target.value })}/></label>
      </details>
    </fieldset>
    {error && <div className="danger">{error} {!models.length && <button onClick={() => setAttempt(n => n + 1)}>重试</button>}</div>}
    <small>{coverPreset ? '请替换提示词中的占位内容。第一张结果将自动设为视频封面，原图保留在素材库。'
      : referenceTarget && preset ? '第一张结果将同步替换所有片段中这张设定图的画面和引用，旧版保留在生成历史。'
      : referenceTarget ? regenerationNote(referenceTarget)
      : replace ? '第一张结果将替换原图，所有引用同步更新，可撤销。' : clip ? '生成后加入素材库和当前片段的参考素材，保留现有画面。' : '结果将保存到素材库的生成历史。'} 提交可能产生费用。</small>
    <Button className="primary" icon="spark" onClick={generate}
      disabled={pending || !model || !form.prompt.trim() || (edit && !form.assetIds.length)}>
      {pending ? '提交中，请勿关闭…' : coverPreset ? '生成封面' : '生成图片'}
    </Button>
  </SelectDialog>;
}
