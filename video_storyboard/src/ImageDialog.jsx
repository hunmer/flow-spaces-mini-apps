import { useEffect, useState } from 'react';
import { Button, Modal, Thumb } from './ui.jsx';
import { imageModels, imageRatios, imageSizes, presetFields } from './images.js';
import { imagePresetLabels } from './model.js';

export default function ImageDialog({ project, clip, imageId, preset, close, submit, defaultModel }) {
  const [mode, setMode] = useState(imageId ? 'image_to_image' : 'text_to_image');
  const [replaceOriginal, setReplaceOriginal] = useState(false);
  const [models, setModels] = useState([]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const pictures = project.assets.filter(a => a.type === 'image');
  const presets = !clip && !imageId ? (project.assetPrompts || []).filter(p => p.type !== 'voice') : [];
  if (imageId) pictures.sort((a, b) => Number(b.id === imageId) - Number(a.id === imageId));
  const [width, height] = (clip || project).resolution.split('x').map(Number);
  const [form, setForm] = useState(() => ({
    title: '', prompt: clip?.imagePrompt || '', negativePrompt: '', model: defaultModel, resolution: '2k',
    ratio: clip?.videoPrompt.aspect || (width === height ? '1:1' : width > height ? '16:9' : '9:16'),
    assetIds: imageId ? [imageId] : (clip?.videoPrompt.assetIds || []).filter(id => pictures.some(a => a.id === id)).slice(0, 4),
    ...(preset && presetFields(preset)),
  }));
  const change = patch => setForm(prev => ({ ...prev, ...patch }));
  useEffect(() => {
    let live = true;
    setError('');
    setModels([]);
    imageModels(mode).then(values => { if (live) setModels(values); })
      .catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [mode, attempt]);
  const model = models.includes(form.model) ? form.model : models[0] || '';
  const sizes = imageSizes(model);
  const ratios = imageRatios(mode, model);
  const ratio = ratios.includes(form.ratio) ? form.ratio : ratios[0];
  const resolution = sizes.includes(form.resolution) ? form.resolution : sizes[0];
  const edit = mode === 'image_to_image';
  const target = edit && pictures.find(a => a.id === (imageId || form.assetIds[0]) && form.assetIds.includes(a.id));
  const replace = !!target && replaceOriginal;
  function toggle(id) {
    if (id === target?.id) setReplaceOriginal(false);
    const ids = form.assetIds;
    change({ assetIds: ids.includes(id) ? ids.filter(v => v !== id) : [...ids, id] });
  }
  async function generate() {
    setPending(true);
    setError('');
    try {
      await submit({ ...form, mode, model, ratio, resolution, editId: target?.id, replace,
        assetIds: edit ? form.assetIds : [] }, clip);
      close();
    } catch (e) { setError(e.message); setPending(false); }
  }
  return <Modal title={clip ? '生成片段参考图' : 'AI 生成图片'} close={() => { if (!pending) close(); }}>
    <div className="image-modes">
      <button disabled={pending} className={!edit ? 'active' : ''} onClick={() => setMode('text_to_image')}>文生图</button>
      <button disabled={pending} className={edit ? 'active' : ''} onClick={() => setMode('image_to_image')}>图生图</button>
    </div>
    <fieldset className="image-form" disabled={pending}>
      {!!presets.length && <label>资产提示词
        <select value={form.promptId || ''} onChange={e => {
          change(presetFields(presets.find(p => p.id === e.target.value)));
        }}>
          <option value="">自定义图片</option>
          {presets.map(p => <option key={p.id} value={p.id}>{imagePresetLabels[p.type]} · {p.name}</option>)}
        </select>
      </label>}
      <label>标题<input name="title" placeholder="留空时自动命名" value={form.title}
        onChange={e => change({ title: e.target.value })}/></label>
      {form.promptId && !replace && <small>首次生成将为关联片段添加参考图，跳过首尾帧模式。再次生成只存入素材库。</small>}
      <label>模型<select value={model} onChange={e => change({ model: e.target.value })}>
        {!model && <option>{error ? '加载失败' : '正在读取工作流模型…'}</option>}
        {models.map(v => <option key={v}>{v}</option>)}
      </select></label>
      {edit && <div>
        <div className="field-title">参考图片 · {form.assetIds.length} / 4</div>
        <div className="image-options">
          {!pictures.length && <small>请先在素材库上传图片</small>}
          {pictures.map(a => {
            const index = form.assetIds.indexOf(a.id);
            return <button key={a.id} title={a.name} aria-pressed={index >= 0}
              disabled={index < 0 && form.assetIds.length >= 4} onClick={() => toggle(a.id)}>
              <Thumb asset={a}/>{index >= 0 && <b>{index + 1}</b>}
            </button>;
          })}
        </div>
        {!preset && <label className="replace-original">
          <input type="checkbox" disabled={!target} checked={replace} onChange={e => setReplaceOriginal(e.target.checked)} />
          替换原图{target ? ' · ' + target.name : imageId ? '（请选中原图）' : '（请先选择参考图）'}
        </label>}
        <small>提交时，所选参考图片将转存到公网供模型读取。</small>
      </div>}
      <label>图片提示词<textarea rows={4} placeholder="描述主体、构图、风格和光线…" value={form.prompt}
        onChange={e => change({ prompt: e.target.value })}/></label>
      <label>反向提示词<input placeholder="选填，描述需要避免的内容" value={form.negativePrompt}
        onChange={e => change({ negativePrompt: e.target.value })}/></label>
      <div className="fields">
        <label>比例<select value={ratio} onChange={e => change({ ratio: e.target.value })}>
          {ratios.map(v => <option key={v}>{v}</option>)}
        </select></label>
        <label>分辨率<select value={resolution} onChange={e => change({ resolution: e.target.value })}>
          {sizes.map(v => <option key={v}>{v}</option>)}
        </select></label>
      </div>
    </fieldset>
    {error && <div className="danger">{error} {!models.length && <button onClick={() => setAttempt(n => n + 1)}>重试</button>}</div>}
    <small>{replace ? '第一张结果将替换原图，所有引用同步更新，可撤销。' : clip ? '生成后加入素材库和当前片段的参考素材，保留现有画面。' : '结果将保存到素材库的生成历史。'} 提交可能产生费用。</small>
    <Button className="primary" icon="spark" onClick={generate}
      disabled={pending || !model || !form.prompt.trim() || (edit && !form.assetIds.length)}>
      {pending ? '提交中，请勿关闭…' : '生成图片'}
    </Button>
  </Modal>;
}
