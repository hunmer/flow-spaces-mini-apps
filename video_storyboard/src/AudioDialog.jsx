import { source } from './sample.js';
import { useState } from 'react';
import { Button, Modal } from './ui.jsx';
import { audioModels, sampleModel, supportsVoicePrompt, voiceDescription } from './audio.js';
import { regenerationNote } from './model.js';

const services = { libtv: 'LibTV', minimax: 'MiniMax', 'fish-audio': 'Fish Audio', qianyin: '千音' };

export default function AudioDialog({ initialPrompt = '', initialVoicePrompt, voice, referenceTarget, close, submit }) {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [voicePrompt, setVoicePrompt] = useState(() => voiceDescription(initialVoicePrompt ?? voice?.description));
  const [plugin, setPlugin] = useState('libtv');
  const [model, setModel] = useState(voice ? sampleModel : audioModels.libtv[0]);
  const [voiceId, setVoiceId] = useState('');
  const [bind, setBind] = useState(!!voice);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const supportsStyle = supportsVoicePrompt(plugin, model);
  const sample = bind && voice;
  async function generate() {
    setPending(true);
    try {
      await submit({ prompt, voicePrompt, plugin, model, voiceId, speakerId: bind ? voice?.id : undefined }, referenceTarget);
      close();
    } catch (e) { setError(e.message); setPending(false); }
  }
  return <Modal title={sample ? '生成角色音色样本 · ' + voice.name : 'AI 生成音频'} close={() => { if (!pending) close(); }}>
    <fieldset className="image-form" disabled={pending}>
      <label>{sample ? '试音短句' : '语音文本'}<textarea autoFocus name="prompt" rows={sample ? 2 : 3} placeholder="输入要朗读的内容"
        value={prompt} onChange={e => setPrompt(e.target.value)}/></label>
      <div>
        <label>音频提示词 <small>（选填）</small>
          <textarea name="voicePrompt" rows={3} disabled={!supportsStyle} placeholder="例如，成年男声，嗓音低沉，语速缓慢，句末收轻"
            value={voicePrompt} onChange={e => setVoicePrompt(e.target.value)}/>
        </label>
        <small>{sample && plugin === 'libtv' ? '截取或补齐为 2 秒干声样本。视频生成时只参考声线，实际对白来自片段提示词。'
          : supportsStyle ? 'Seed Audio 会将音色、语气描述和台词合成一条提示词。' : '当前模型仅提交语音文本。切换到 LibTV Seed Audio 可使用音频提示词。'}</small>
      </div>
      {voice && !referenceTarget && <label className="replace-original">
        <input type="checkbox" checked={bind} onChange={e => setBind(e.target.checked)}/>
        设为「{voice.name}」的角色音色，自动关联发声片段
      </label>}
      <details className="voice-settings">
        <summary>语音设置 · {services[plugin]}{model && ' · ' + model}</summary>
        <div role="group" aria-label="语音服务">
          {Object.entries(services).map(([id, label]) => <Button key={id} aria-pressed={id === plugin} onClick={() => {
            if (id === plugin) return;
            setPlugin(id); setModel(sample && id === 'libtv' ? sampleModel : audioModels[id][0]); setVoiceId('');
          }}>{label}</Button>)}
        </div>
        {model && <div role="group" aria-label="语音模型">
          {audioModels[plugin].map(m => <Button key={m} aria-pressed={m === model} onClick={() => setModel(m)}>{m}</Button>)}
        </div>}
        <label>音色 ID<input value={voiceId} placeholder="选填，留空使用服务默认音色" onChange={e => setVoiceId(e.target.value)}/></label>
      </details>
    </fieldset>
    {error && <div role="alert" className="danger">{error}</div>}
    <small>通过 text_to_voice 生成，可能产生费用。{referenceTarget && sample ? '生成后同步替换所有已引用「' + voice.name + '」音色的片段，旧版保留在生成历史。'
      : referenceTarget ? regenerationNote(referenceTarget)
      : sample ? '已有音色引用会保留。试听后可点「应用角色音色」统一更新。' : '完成后可在素材库试听、下载或设为配乐。'}</small>
    <Button icon="music" className="primary" disabled={pending || !prompt.trim()} onClick={generate}>
      {pending ? '提交中…' : sample ? '生成音色样本' : '生成音频'}
    </Button>
  </Modal>;
}

export function AudioPreview({ asset, project, apply, close }) {
  const voices = (project.assetPrompts || []).filter(p => p.type === 'voice' && (!asset.promptId || p.id === asset.promptId));
  const [id, setId] = useState(asset.promptId || '');
  return <Modal title={asset.name} close={close}>
    <audio src={source(asset.url)} controls/>
    {!!voices.length && <>
      <label>角色音色<select value={id} onChange={e => setId(e.target.value)}>
        <option value="">选择发音人</option>
        {voices.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
      <small>更新该角色所有发声片段的音色参考，跳过首尾帧。可撤销。</small>
      <Button className="primary" disabled={!id} onClick={() => apply(id)}>应用角色音色</Button>
    </>}
    <Button className="secondary" onClick={() => apply()}>用作配乐</Button>
  </Modal>;
}
