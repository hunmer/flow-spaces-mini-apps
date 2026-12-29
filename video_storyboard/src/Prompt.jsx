import { useRef, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@flow-spaces/ui';
import { aspects, editVideoForm, generationDuration, number, qualities, references, regenerationNote, videoDurations, videoModelGroups } from './model.js';
import { Button, Choices, Thumb } from './ui.jsx';

export default function Prompt({ clip, assets, change, dialog = false }) {
  const input = useRef(null);
  const [menu, setMenu] = useState(null);
  const [index, setIndex] = useState(0);
  const items = menu ? assets.filter(a => (clip.mode !== 'frames2video' || (a.type === 'image' && (clip.assetIds.length < 2 || clip.assetIds.includes(a.id))))
    && a.name.toLowerCase().includes(menu.query.toLowerCase())) : [];
  function suggest(el) {
    const { selectionStart: to, selectionEnd, value } = el;
    const match = to === selectionEnd && value.slice(0, to).match(/@([^@\s\[]*)$/);
    setMenu(match ? { from: to - match[0].length, to, query: match[1] } : null);
    setIndex(0);
  }
  function insert(text, from, to) {
    const el = input.current;
    const prompt = el.value.slice(0, from) + text + el.value.slice(to);
    change({ prompt });
    el.focus();
    const cursor = from + text.length;
    setMenu(text === '@' ? { from, to: cursor, query: '' } : null);
    setIndex(0);
    requestAnimationFrame(() => {
      if (el.value === prompt && document.activeElement === el) el.setSelectionRange(cursor, cursor);
    });
  }
  function pick(asset) {
    insert('@[' + asset.id + '] ', menu.from, menu.to);
  }
  function keydown(e) {
    if (!menu || e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') setMenu(null);
    else if (items.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (items[index] && e.key === 'Enter') pick(items[index]);
    else return;
    e.preventDefault();
  }
  return <div className="prompt">
    <textarea ref={input} autoFocus={dialog} aria-label="视频提示词" name="prompt" rows={dialog ? 9 : 5}
      value={clip.prompt} placeholder="描述画面、动作和运镜，输入 @ 引用素材"
      onChange={e => { change({ prompt: e.target.value }); suggest(e.target); }}
      onClick={e => suggest(e.currentTarget)} onKeyDown={keydown}
      onKeyUp={e => { if (['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) suggest(e.currentTarget); }}
      onBlur={() => setMenu(null)}/>
    <button className="mention-add" onMouseDown={e => e.preventDefault()}
      onClick={() => insert('@', input.current.selectionStart, input.current.selectionEnd)}>@ 引用素材</button>
    {menu && <div className="picker">
      {!items.length && <small>暂无匹配的素材</small>}
      {items.map((a, i) => <button key={a.id} className={i === index ? 'active' : ''}
        onMouseDown={e => e.preventDefault()} onClick={() => pick(a)}><Thumb asset={a} />{a.name}</button>)}
    </div>}
  </div>;
}

export function VideoSettings({ clip, change, hasAudio }) {
  const form = clip.videoPrompt;
  return <details className="video-settings">
    <summary>视频生成参数 · {form.model}</summary>
    <Select className="video-model" value={form.model} onValueChange={model => change({ model })}>
      <SelectLabel>LibTV 模型</SelectLabel>
      <SelectTrigger size="sm"><SelectValue/></SelectTrigger>
      <SelectContent>
        {Object.entries(videoModelGroups).map(([name, models]) =>
          <SelectGroup key={name} aria-label={name} className="vs-video-model-group">
            {models.map(model => <SelectItem key={model} value={model}>{model}</SelectItem>)}
          </SelectGroup>)}
      </SelectContent>
    </Select>
    <Choices label="参考模式" values={['', 'frames2video']} labels={{ frames2video: '首尾帧（按引用顺序）' }}
      value={form.mode || ''} change={mode => change({ mode })}/>
    <Choices label="比例" values={['', ...aspects]} value={form.aspect} change={aspect => change({ aspect })}/>
    <Choices label="清晰度" values={['', ...qualities]} value={form.quality} change={quality => change({ quality })}/>
    <Choices label="生成原声" values={['off','on']} labels={{ off: '关闭', on: '开启' }} disabled={hasAudio}
      value={form.enableSound} change={enableSound => change({ enableSound })}/>
    <div className="generation-duration">
      <div>生成时长 <output>{generationDuration(clip)} 秒</output>
        <button type="button" aria-pressed={!form.duration} onClick={() => change({ duration: '' })}>自动</button>
      </div>
      <input type="range" aria-label="生成时长（秒）" min={videoDurations[0]} max={videoDurations.at(-1)} step="1"
        value={generationDuration(clip)} onChange={e => change({ duration: e.target.value })}/>
    </div>
  </details>;
}

export function VideoDialog({ clip, index, assets, initialPrompt, referenceTarget, submit, close }) {
  const [form, setForm] = useState(() => ({ ...clip.videoPrompt, prompt: initialPrompt }));
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const draft = { ...clip, videoPrompt: form };
  const refs = references(draft, assets);
  function change(patch) {
    try { setForm(editVideoForm(form, patch, assets)); setError(''); }
    catch (e) { setError(e.message); }
  }
  async function generate() {
    setPending(true);
    try { await submit(draft, index, referenceTarget); close(); }
    catch (e) { setError(e.message); setPending(false); }
  }
  // 模型菜单挂在页面根节点，原生 showModal 会阻止菜单接收点击和键盘焦点。
  return <Dialog open onOpenChange={open => { if (!open && !pending) close(); }}>
    <DialogContent className="vs-app vs-video-dialog" showCloseButton={false} bottomStickOnMobile={false}>
      <div className="bar">
        <DialogTitle>{clip.regenerateId ? '重新生成视频' : 'AI 生成视频 · 片段 ' + number(index)}</DialogTitle>
        <Button title="关闭" icon="close" disabled={pending} onClick={close}/>
      </div>
      <fieldset className="image-form" disabled={pending}>
        <div><div className="field-title">视频提示词</div><Prompt dialog clip={form} assets={assets} change={change}/></div>
        {!!refs.length && <small>参考素材 · {refs.map(a => a.name).join('、')}</small>}
        <VideoSettings clip={draft} change={change} hasAudio={refs.some(a => a.type === 'audio')}/>
      </fieldset>
      {error && <div role="alert" className="danger">{error}</div>}
      <small>{referenceTarget ? regenerationNote(referenceTarget) : '本次修改仅用于这次生成，片段原提示词和参数会保留。'}提交可能产生费用。</small>
      <Button className="primary" icon="spark" disabled={pending || !form.prompt.trim()} onClick={generate}>
        {pending ? '提交中，请勿关闭…' : '生成视频 · ' + generationDuration(draft) + ' 秒'}
      </Button>
    </DialogContent>
  </Dialog>;
}
