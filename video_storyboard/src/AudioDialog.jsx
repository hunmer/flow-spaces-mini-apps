import { useState } from 'react';
import { Button, Modal } from './ui.jsx';
import { audioModels, audioPresets } from './audio.js';

export default function AudioDialog({ project, clip, close, submit }) {
  const presets = audioPresets(project, clip);
  const [choice, setChoice] = useState('');
  const [prompt, setPrompt] = useState('');
  const [plugin, setPlugin] = useState('libtv');
  const [model, setModel] = useState(audioModels.libtv[0]);
  const [voiceId, setVoiceId] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function generate() {
    setPending(true);
    try {
      await submit({ prompt, plugin, model, voiceId, name: presets[choice]?.label });
      close();
    } catch (e) { setError(e.message); setPending(false); }
  }
  return <Modal title="AI 生成音频" close={() => { if (!pending) close(); }}>
    <fieldset className="image-form" disabled={pending}>
      {!!presets.length && <label>导入台词或音色样句
        <select value={choice} onChange={e => {
          setChoice(e.target.value);
          setPrompt(presets[e.target.value]?.prompt || '');
        }}>
          <option value="">自定义文本</option>
          {presets.map((p, i) => <option key={i} value={i}>{p.label}</option>)}
        </select>
      </label>}
      {presets[choice]?.description && <small>音色备注（不朗读） · {presets[choice].description}</small>}
      <label>语音文本<textarea rows={4} placeholder="输入要朗读的内容" value={prompt} onChange={e => setPrompt(e.target.value)}/></label>
      <div className="fields">
        <label>语音服务<select value={plugin} onChange={e => {
          setPlugin(e.target.value);
          setModel(audioModels[e.target.value][0]);
          setVoiceId('');
        }}>
          <option value="libtv">LibTV</option><option value="minimax">MiniMax</option>
          <option value="fish-audio">Fish Audio</option><option value="qianyin">千音</option>
        </select></label>
        <label>模型<select value={model} disabled={plugin === 'qianyin'} onChange={e => setModel(e.target.value)}>
          {audioModels[plugin].map(m => <option key={m} value={m}>{m || '默认'}</option>)}
        </select></label>
      </div>
      <label>音色 ID<input value={voiceId} placeholder="选填，留空使用服务默认音色" onChange={e => setVoiceId(e.target.value)}/></label>
    </fieldset>
    {error && <div role="alert" className="danger">{error}</div>}
    <small>通过 text_to_voice 生成，可能产生费用。完成后可在素材库试听、下载或设为配乐。</small>
    <Button icon="music" className="primary" disabled={pending || !prompt.trim()} onClick={generate}>
      {pending ? '提交中…' : '生成音频'}
    </Button>
  </Modal>;
}
