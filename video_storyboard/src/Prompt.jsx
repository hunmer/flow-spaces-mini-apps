import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { EditorContent, HoverCard, HoverCardContent, HoverCardTrigger, Mention, Placeholder, StarterKit, useEditor } from '@flow-spaces/ui';
import { generationForm, aspects, attachPreset, clipIndexAt, editVideoForm, generationDuration, number, qualities, references, regenerationNote, round, videoDurations, videoModelGroups, withClipDuration } from './model.js';
import { editPrompt, filterMentions, imageMentionOptions, mentionAction, mentionCategories, mentionOptions, promptDocument } from './mentions.js';
import { Button, Choices, GroupedSelect, Icon, Modal, SelectDialog, Thumb, usePortalTheme } from './ui.jsx';
import AssetCard, { AssetButton, AssetPreview } from './AssetCard.jsx';
import { PlaybackContext } from './ReferenceVideo.jsx';
import { centerPlaybackBlock, highlightShots, playbackBlocks, shotImageDraft, shotPreviews } from './shotTimes.js';
import { useVideoBoard } from './ShotBoard.jsx';
import { videoSubmitState } from './queueView.js';

const extensions = placeholder => [
  StarterKit.configure({ bold: false, italic: false, underline: false, strike: false, code: false, link: false,
    heading: false, blockquote: false, horizontalRule: false, bulletList: false, orderedList: false, listItem: false,
    listKeymap: false, codeBlock: false, trailingNode: false, hardBreak: false }),
  Placeholder.configure({ placeholder }),
  Mention.extend({
    addAttributes() {
      return { ...this.parent(), kind: { default: '' }, pending: { default: false } };
    },
    addProseMirrorPlugins() { return []; }, // 沿用素材选择器，允许紧接中文输入 @。
    renderHTML({ node }) {
      const { id, label, kind, pending } = node.attrs;
      const title = (pending ? '生成' : '预览') + ' · ' + label;
      return ['span', { 'data-type': 'mention', 'data-id': id, 'data-label': label,
        'data-kind': kind, 'data-pending': String(pending), role: 'button', tabindex: 0,
        'aria-label': title }, '@' + label];
    },
  }).configure({ deleteTriggerWithBackspace: true }),
];

const videoExtensions = extensions('描述画面、动作和运镜，输入 @ 引用素材');
const noteExtensions = extensions('描述修改意见，输入 @ 引用图片');
const imageExtensions = extensions('描述主体、构图、风格和光线，输入 @ 引用图片');

// @ 标签由 Tiptap 创建，直接以原节点定位浮层，不在可编辑文档中插入触发按钮。
function PromptBody({ editor, options, side, previews, openShot }) {
  const theme = usePortalTheme();
  const anchor = useRef(null);
  const timer = useRef(null);
  const [id, setId] = useState('');
  const item = options.get(id);
  function close() {
    clearTimeout(timer.current);
    setId('');
  }
  function hover(event) {
    const node = event.target.closest('[data-type=mention]');
    if (!node || event.buttons || event.pointerType === 'touch') return;
    timer.current = setTimeout(() => {
      if (!node.isConnected || !node.matches(':hover')) return;
      anchor.current = node;
      setId(node.dataset.id);
    }, 300);
  }
  useEffect(() => {
    if (!editor) return;
    editor.on('update', close);
    return () => { editor.off('update', close); clearTimeout(timer.current); };
  }, [editor]);
  return <>
    <div className={'prompt-body' + (previews.length ? ' has-shots' : '')}
      style={previews.length ? { '--shot-inset': 40 + 25 * Math.max(...previews.map(p => p.column)) + 'px' } : undefined}>
      <EditorContent className="prompt-content" editor={editor} onPointerOver={hover} onPointerOut={close}
        onPointerDownCapture={close} onKeyDownCapture={close} onScrollCapture={id ? close : undefined}/>
      {!!previews.length && editor && <ShotIcons editor={editor} previews={previews} side={side} openShot={openShot}/>}
    </div>
    {item && <HoverCard open onOpenChange={open => { if (!open) close(); }}>
      <HoverCardContent triggerRef={anchor} side={side} sideOffset={10} className={'vs-asset-preview ' + theme}>
        {item.asset ? <AssetPreview key={item.asset.url} asset={item.asset}/> : <>
          <div className="vs-preset-prompt">{item.preset.prompt}</div>
          <div className="vs-preview-info"><b>{item.attrs.label}</b><small>待生成</small></div>
        </>}
      </HoverCardContent>
    </HoverCard>}
  </>;
}

export function ShotImagePreview({ shot, side = 'left', hovered, setHovered, children }) {
  const theme = usePortalTheme();
  if (!shot.items.length) return children;
  return <HoverCard open={hovered === shot}
    onOpenChange={value => setHovered(prev => value ? shot : prev === shot ? null : prev)}>
    <HoverCardTrigger render={children} onKeyDownCapture={e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.click();
    }}/>
    {hovered === shot && <HoverCardContent side={side} sideOffset={6} className={'vs-asset-preview vs-shot-gallery ' + theme}>
      {shot.items.map(({ asset, name, time }, i) => <div key={i}>
        <AssetPreview asset={{ ...asset, name: (name || asset.name) + ' · ' + time + ' 秒' }}/>
      </div>)}
    </HoverCardContent>}
  </HoverCard>;
}

// 图标独立于可编辑文档，按段落实际高度定位，换行、缩放和滚动时跟随标题。
function ShotIcons({ editor, previews, side, openShot }) {
  const layer = useRef(null);
  const [open, setOpen] = useState(null);
  useLayoutEffect(() => {
    if (editor.isDestroyed) return;
    const body = editor.view.dom;
    function position() {
      previews.forEach(({ index }, i) => {
        const line = body.children[index];
        layer.current.children[i].style.top = (line ? line.offsetTop - body.scrollTop : -100) + 'px';
      });
      setOpen(null);
    }
    position();
    const observer = new ResizeObserver(position);
    observer.observe(body);
    body.addEventListener('scroll', position);
    function refresh({ transaction }) {
      if (transaction.docChanged) position();
    }
    editor.on('transaction', refresh);
    return () => {
      observer.disconnect();
      body.removeEventListener('scroll', position);
      editor.off('transaction', refresh);
    };
  }, [editor, previews]);
  return <div className="shot-icons" ref={layer}>
    {previews.map(shot => {
      const { from, column, items, label } = shot;
      const button = <button type="button" aria-label={label + ' · 编辑分镜图' + (items.length ? '，共 ' + items.length + ' 张' : '')}
        onMouseDown={e => e.preventDefault()} onClick={() => { setOpen(null); openShot(shot); }}>
        {items.length ? <Thumb asset={items[0].asset}/> : <Icon name="image"/>}
      </button>;
      return <div key={from} style={{ right: column * 25 }}>
        <ShotImagePreview shot={shot} side={side} hovered={open} setHovered={setOpen}>{button}</ShotImagePreview>
      </div>;
    })}
  </div>;
}

export default function Prompt({ noteLabel, image = false, clip, clips = [], clipIndex, singleShot = false, select, assets, presets, change, saveDrafts, onError, onMention, dialog = false, disabled = false }) {
  const [fullscreen, setFullscreen] = useState(false);
  const { layer: reference, playShot, promptEdits, savePrompts, followPrompt, setFollowPrompt, clock, playing } = useContext(PlaybackContext);
  const playingIndex = useSyncExternalStore(clock.subscribe,
    () => fullscreen && followPrompt && playing ? clipIndexAt(clips, clock.getTime()) : -1);
  const [saveError, setSaveError] = useState('');
  const [shotPage, setShotPage] = useState(null);
  const autoPage = useRef(false);
  const shots = useRef(null);
  // 将现有浮窗放到对话框上方，保留视频节点、播放进度和拖动位置。
  useLayoutEffect(() => {
    const layer = reference?.current;
    if (!fullscreen || !layer) return;
    layer.popover = 'manual';
    layer.showPopover();
    return () => layer.removeAttribute('popover');
  }, [fullscreen, reference]);
  const restoreFocus = useRef(false);
  const [menu, setMenu] = useState(null);
  const [index, setIndex] = useState(0);
  const active = useRef(null);
  const imageLimit = noteLabel ? 3 : 4;
  const options = useMemo(() => image ? imageMentionOptions(clip.videoPrompt, assets, presets, imageLimit)
    : mentionOptions(clip, assets, presets), [image, clip, assets, presets, imageLimit]);
  const content = useMemo(() => promptDocument(clip, options), [clip, options]);
  const previews = useMemo(() => image ? [] : shotPreviews(clip.videoPrompt.prompt, clip.shotImages, assets),
    [image, clip.videoPrompt.prompt, clip.shotImages, assets]);
  const imageOnly = image || clip.videoPrompt.mode === 'frames2video';
  const items = menu ? filterMentions(options, menu.category, menu.query) : [];
  function suggest({ editor }) {
    const { empty, $from, from } = editor.state.selection;
    const before = $from.parent.textBetween(0, $from.parentOffset, '', '\uFFFC');
    const match = empty && before.match(/@([^@\s\[\uFFFC]*)$/);
    const start = match && from - match[0].length;
    setMenu(previous => match ? { from: start, to: from, query: match[1],
      category: previous?.from === start ? previous.category : 'character' } : null);
    setIndex(0);
  }
  function pick(item) {
    editor.chain().focus().insertContentAt({ from: menu.from, to: menu.to },
      { type: 'mention', attrs: item.attrs }).run();
    setMenu(null);
  }
  function activate(event) {
    const shot = !disabled && event.type === 'click' && shots.current?.at(event);
    if (shot && editor.state.selection.empty) {
      event.preventDefault();
      event.stopPropagation();
      setMenu(null);
      const target = playShot(clip, shot);
      if (fullscreen && followPrompt) setShotPage(target);
      return true;
    }
    const node = event.target.closest('[data-type="mention"]');
    const item = node && options.get(node.dataset.id);
    if (!item || disabled) return false;
    event.preventDefault();
    event.stopPropagation();
    setMenu(null);
    setFullscreen(false);
    onMention(mentionAction(item, clip));
    return true;
  }
  const [composition, finishComposition] = useState(0);
  const editorOptions = {
    extensions: noteLabel ? noteExtensions : image ? imageExtensions : videoExtensions, content, autofocus: dialog && !singleShot && !fullscreen ? 'end' : false, editable: !disabled, injectCSS: false,
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': noteLabel || (image && singleShot ? '画面分镜提示词' : image ? '图片提示词' : singleShot ? '分镜文本' : '视频提示词'), spellcheck: 'false' },
      handleDOMEvents: {
        click: (_, event) => activate(event),
        compositionend() {
          if (noteLabel || (image && singleShot)) requestAnimationFrame(() => finishComposition(n => n + 1));
          return false;
        },
        mousemove(view, event) {
          const shot = !disabled && shots.current?.at(event);
          view.dom.style.cursor = shot ? 'pointer' : '';
        },
      },
      handleKeyDown(_, e) {
        if (e.isComposing) return false;
        if ((e.key === 'Enter' || e.key === ' ') && activate(e)) return true;
        if (menu) {
          if (e.key === 'Escape') { setMenu(null); e.stopPropagation(); return true; }
          if (items.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
            setIndex(i => (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
            return true;
          }
          if (items[index] && e.key === 'Enter') { pick(items[index]); return true; }
        }
        if (e.key === 'Enter' && e.shiftKey) return editor.commands.splitBlock();
        return false;
      },
    },
    onUpdate({ editor }) {
      try {
        const patch = editPrompt(clip, editor.getJSON(), options, assets);
        if (!dialog && !promptEdits.current.has(clip.id)) promptEdits.current.set(clip.id, clip.videoPrompt.prompt);
        setSaveError('');
        change(patch);
      } catch (error) {
        editor.commands.setContent(content, { emitUpdate: false });
        onError(error.message);
      }
    },
    onSelectionUpdate: suggest,
    onBlur() { setMenu(null); },
  };
  // 片段之间隔离撤销历史，切换全屏时沿用同一实例。带依赖的 useEditor 需同步事件回调。
  const editor = useEditor(editorOptions, [clip.id]);
  useLayoutEffect(() => {
    if (editor && !editor.isDestroyed) editor.setOptions({ editorProps: editorOptions.editorProps, editable: !disabled });
  });
  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (image) return;
    shots.current = highlightShots(editor);
    return () => shots.current.destroy();
  }, [editor, fullscreen, image]);
  useEffect(() => {
    if (!editor || editor.isDestroyed || editor.view.composing) return;
    const doc = editor.schema.nodeFromJSON(content);
    if (doc.eq(editor.state.doc)) return;
    let { from, to } = editor.state.selection;
    // 自动在名称后插入标签时，让光标跟随原文，继续输入在标签之后。
    if (noteLabel || (image && singleShot)) {
      const start = editor.state.doc.content.findDiffStart(doc.content);
      const end = editor.state.doc.content.findDiffEnd(doc.content);
      if (start != null && end && from >= start) {
        const delta = end.b - end.a;
        from += delta;
        to += delta;
      }
    }
    editor.chain().setContent(content, { emitUpdate: false }).setTextSelection({ from, to })
      .setMeta('addToHistory', false).run();
  }, [editor, content, composition]);
  useEffect(() => { active.current?.scrollIntoView({ block: 'nearest' }); }, [index, menu]);
  useEffect(() => {
    if (editor && !editor.isDestroyed && !autoPage.current && (fullscreen || restoreFocus.current)) {
      editor.commands.focus(undefined, { scrollIntoView: !(fullscreen && followPrompt && playingIndex >= 0) });
    }
    restoreFocus.current = false;
    autoPage.current = false;
  }, [fullscreen, editor]);
  useEffect(() => {
    // 点击原片可能跳到其他片段。保留当前页，直到播放跨过这次跳转的目标片段。
    if (!fullscreen || !followPrompt || !clips[clipIndex]) {
      if (shotPage) setShotPage(null);
      return;
    }
    if (playingIndex < 0 || playingIndex === shotPage?.index) return;
    if (shotPage) setShotPage(null);
    if (playingIndex === clipIndex || !editor || editor.isDestroyed || editor.view.composing) return;
    setMenu(null);
    autoPage.current = true;
    select(clips[playingIndex], undefined, 'follow');
  }, [fullscreen, followPrompt, playingIndex, clipIndex, clips, editor, select, shotPage]);
  const pinned = shotPage && playingIndex === shotPage.index;
  const following = fullscreen && followPrompt && clipIndex >= 0 && playingIndex >= 0 && (playingIndex === clipIndex || pinned);
  const text = following ? clip.videoPrompt.prompt : null;
  const blocks = useMemo(() => text == null ? [] : playbackBlocks(text), [text]);
  const start = pinned ? shotPage.start : clips[clipIndex]?.start ?? 0;
  const block = useSyncExternalStore(clock.subscribe, () => {
    const time = clock.getTime();
    return blocks.find(b => time >= round(start + b.start) && time < round(start + b.end));
  });
  useLayoutEffect(() => {
    if (!block || !editor || editor.isDestroyed) return;
    centerPlaybackBlock(editor.view.dom, block);
  }, [editor, fullscreen, block?.first, block?.last]);
  function closeEditor() {
    restoreFocus.current = true;
    setMenu(null);
    setFullscreen(false);
  }
  function save() {
    try {
      if (saveDrafts) saveDrafts();
      else savePrompts();
      setSaveError('');
      if (fullscreen) closeEditor();
    } catch (error) { setSaveError(error.message); }
  }
  // 两种布局只挂载一份 EditorContent，沿用同一份选区和撤销历史。
  const field = <div className={'prompt' + (dialog ? ' expanded' : '')}>
    {block && <style>{`
      .vs-app.prompt-dialog .tiptap > p:nth-child(n+${block.first}):nth-child(-n+${block.last}) {
        background:#c0f4771a; box-shadow:-3px 0 var(--accent);
      }
    `}</style>}
    <PromptBody key={clip.id} editor={editor} options={options} previews={previews} side={fullscreen ? 'right' : dialog ? 'bottom' : 'left'}
      openShot={shot => {
        if (disabled) return;
        if (!clip.id) return onError('请从时间线上的片段设置分镜图');
        setMenu(null);
        setFullscreen(false);
        onMention({ type: 'createImage', clip, shot: shotImageDraft(clip, shot, assets, presets) });
      }}/>
    {saveError && <div className="prompt-error danger" role="alert">{saveError}</div>}
    {!noteLabel && <div className="prompt-tools">
      <button type="button" className="mention-add" disabled={disabled} onMouseDown={e => e.preventDefault()}
        onClick={() => editor?.chain().focus().insertContent('@').run()}>@ 引用素材</button>
      <span className="spacer"/>
      {clipIndex >= 0 && <Button icon="check" className={fullscreen && !dialog ? 'primary' : ''} disabled={disabled}
        title={dialog ? '保存提示词和引用到片段，并按时长调整时间线' : '保存提示词并按时长调整时间线'}
        aria-label={dialog ? '保存到片段' : '保存'} onClick={save}>{dialog ? '保存到片段' : '保存'}</Button>}
      {fullscreen && dialog && <Button className="primary" onClick={closeEditor}>完成</Button>}
      {!fullscreen && <Button icon="expand" title="全屏编辑" aria-haspopup="dialog" disabled={disabled}
        onClick={() => { setMenu(null); setFullscreen(true); }}/>}
    </div>}
    {menu && <div className="picker">
      <div className="picker-filters" role="group" aria-label="引用分类">
        {Object.entries(mentionCategories).map(([key, label]) =>
          imageOnly && ['audio', 'voice', 'video'].includes(key) ? null :
          <button type="button" key={key} aria-pressed={menu.category === key}
            onMouseDown={e => e.preventDefault()} onClick={() => {
              setIndex(0);
              setMenu({ ...menu, category: key });
            }}>{label}</button>)}
      </div>
      <div className="picker-items" key={menu.category}>
      {!items.length && <small>{image && clip.videoPrompt.assetIds.length + (clip.videoPrompt.promptIds?.length || 0) >= imageLimit ? '已选满 ' + imageLimit + ' 张参考图，请先移除一张' : '暂无匹配的素材'}</small>}
      {items.map((item, i) => <AssetButton key={item.attrs.id} asset={item.asset} side="left"
        className={i === index ? 'active' : ''} onMouseDown={e => e.preventDefault()} onClick={() => pick(item)}>
        {!item.asset && <Icon name={item.attrs.kind}/>}
        <span ref={i === index ? active : null}>{item.attrs.label}</span>{item.attrs.pending && <small>待生成</small>}
      </AssetButton>)}
      </div>
    </div>}
  </div>;
  const navigation = fullscreen && clipIndex >= 0 && <div className="prompt-nav" role="group" aria-label="切换片段">
    <Button icon="timeline" title="跟随播放" aria-pressed={followPrompt}
      onClick={() => setFollowPrompt(value => !value)}>跟随播放</Button>
    <Button icon="back" title="上一片段" disabled={clipIndex === 0} onClick={() => select(clips[clipIndex - 1])}/>
    <small aria-live="polite">片段 {number(clipIndex)} / {clips.length}</small>
    <Button icon="next" title="下一片段" disabled={clipIndex === clips.length - 1} onClick={() => select(clips[clipIndex + 1])}/>
  </div>;
  // 故事板是原生模态框，挂在页面根部的全屏编辑器会被它挡住。
  if (fullscreen && singleShot) return <Modal className="vs-app prompt-dialog" title={image ? '编辑画面分镜提示词' : '编辑分镜文本'} close={closeEditor}>{field}</Modal>;
  return fullscreen ? <SelectDialog className="prompt-dialog" title={image ? '编辑图片提示词' : '编辑视频提示词'} actions={navigation} close={closeEditor}>
    {field}
  </SelectDialog> : field;
}

export function VideoSettings({ clip, change, hasAudio, usingBoard }) {
  const form = generationForm(clip.videoPrompt);
  return <details className="video-settings">
    <summary>视频生成参数 · {form.model}</summary>
    <GroupedSelect label="LibTV 模型" groups={videoModelGroups} value={form.model} onChange={model => change({ model })}/>
    <Choices label="参考模式" values={['', 'frames2video']} labels={{ frames2video: '首尾帧（按引用顺序）' }}
      disabled={usingBoard} value={usingBoard ? '' : form.mode || ''} change={mode => change({ mode })}/>
    <Choices label="比例" values={['', ...aspects]} value={form.aspect} change={aspect => change({ aspect })}/>
    <Choices label="清晰度" values={qualities} labels={Object.fromEntries(qualities.map(q => [q, q + 'p']))} value={form.quality} change={quality => change({ quality })}/>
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

export function VideoDialog({ boardClips, generationToast, clip, initialStory, clips, index, select, busy, job, control, assets, presets, referenceTarget, submit, close, onMention, hidden }) {
  const { savePrompts } = useContext(PlaybackContext);
  const [drafts, setDrafts] = useState([clip]);
  function saveDrafts() {
    const next = savePrompts(drafts);
    setDrafts(drafts.map(d => {
      const { start, duration, videoPrompt } = next.find(c => c.id === d.id);
      return withClipDuration({ ...d, start, videoPrompt: { ...d.videoPrompt, prompt: videoPrompt.prompt } }, duration);
    }));
  }
  const savedDraft = drafts.find(c => c.id === clip.id);
  const current = clips.find(c => c.id === clip.id);
  const draft = current && current.shotImages !== savedDraft.shotImages ? { ...savedDraft, shotImages: current.shotImages } : savedDraft;
  function setDraft(next) {
    setDrafts(current => current.map(c => c.id === next.id ? next : c));
  }
  function switchClip(next, event, field) {
    if (!drafts.some(c => c.id === next.id)) setDrafts([...drafts, next]);
    setError('');
    select(next, event, field);
  }
  const previous = useRef(assets);
  useEffect(() => {
    if (assets === previous.current) return;
    // 弹窗草稿独立于时间线，只补打开后完成的设定，保留临时编辑和手动移除。
    const known = new Set(previous.current.map(a => a.id));
    previous.current = assets;
    const fresh = assets.filter(a => a.promptId && !known.has(a.id));
    if (fresh.length) setDrafts(current => fresh.reduce((list, a) => attachPreset(list, assets, a), current));
  }, [assets]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [checked, setChecked] = useState(null);
  const requested = useRef(null);
  const { label, detail, query } = videoSubmitState(job, checked);
  useEffect(() => {
    if (job?.queryOnly) {
      requested.current = job.id;
      setChecked(prev => prev?.id === job.id && !prev.error ? prev : { id: job.id });
      return;
    }
    if (hidden || busy || !query || requested.current === query) return;
    requested.current = query;
    // 只查询一次。切换片段后，旧请求的返回不能影响当前按钮。
    const finish = error => {
      if (requested.current === query) setChecked({ id: query, error });
    };
    control('query', [query]).then(() => finish(), e => finish(e.message || String(e)));
  }, [job?.queryOnly, job?.id, query, busy, hidden, control]);
  const form = draft.videoPrompt;
  const story = useVideoBoard(draft, index, assets, initialStory);
  const clipId = draft.id || referenceTarget?.clipId || assets.find(a => a.id === draft.regenerateId)?.generatedClipId;
  const missingBoard = clipId && boardClips && !boardClips.has(clipId);
  const disabled = missingBoard || pending || busy || !!label || !form.prompt.trim() || story.blocked;
  const refs = references(draft, assets);
  function change(patch) {
    try { setDraft({ ...draft, videoPrompt: editVideoForm(form, patch, assets) }); setError(''); }
    catch (e) { setError(e.message); }
  }
  const submitting = useRef(false);
  async function generate() {
    if (disabled || submitting.current) return;
    submitting.current = true;
    setPending(true);
    try { await submit(draft, index, referenceTarget, story.board); close(true); }
    catch (e) { submitting.current = false; setError(e.message); setPending(false); }
  }
  if (hidden) return null;
  return <SelectDialog className="video-dialog" title={clip.regenerateId ? '重新生成视频' : 'AI 生成视频 · 片段 ' + number(index)} close={() => close(false)} busy={pending}>
    {generationToast}
    <fieldset className="image-form" disabled={pending}>
      <div className="video-column">
        <div><div className="field-title">视频提示词</div><Prompt dialog disabled={pending} clip={draft} assets={assets}
          clips={clips} clipIndex={index} select={switchClip} saveDrafts={saveDrafts}
          presets={presets} onMention={onMention} onError={setError} change={patch => setDraft({ ...draft, ...patch })}/></div>
        {!!refs.length && <div className="video-refs">
          <div className="field-title">参考素材 <small>{refs.length}</small></div>
          <div className="ref-list">{refs.map((asset, i) =>
            <AssetCard key={asset.id} asset={asset} compact button={{
              'aria-label': '预览 ' + asset.name, onClick: () => onMention(mentionAction({ asset }, draft)),
            }}>
              <span>{!story.enabled && form.mode === 'frames2video' ? (i || form.tailOnly ? '尾帧' : '首帧') : 'Mixed ' + (i + (story.enabled ? 2 : 1))}</span>
            </AssetCard>)}</div>
        </div>}
      </div>
      <div className="video-column">
        {story.field}
        <div className="video-submit">
          <VideoSettings clip={draft} usingBoard={story.enabled} change={change} hasAudio={refs.some(a => a.type === 'audio')}/>
          {error && <div role="alert" className="danger">{error}</div>}
          <small>{referenceTarget ? regenerationNote(referenceTarget) : clip.regenerateId ? '本次修改仅用于这次生成。' : '默认只用于本次生成。「保存到片段」会写回提示词和引用，并按修改后的时长调整时间线。'}提交可能产生费用。</small>
          {missingBoard && <small role="status">请先生成故事板整图，或在设置中关闭「生成视频前需要故事板」。</small>}
          {detail && <small role="status">{detail}</small>}
          <Button className="primary" icon="spark" disabled={disabled} onClick={generate} aria-live="polite">
            {pending ? '提交中，请勿关闭…' : label || (busy ? '生成队列中' : '生成视频 · ' + generationDuration(draft) + ' 秒')}
          </Button>
        </div>
      </div>
    </fieldset>
  </SelectDialog>;
}
