import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import Kit from '@tiptap/starter-kit';
import { Thumb } from './ui.jsx';

// 宿主仅提供 StarterKit 和 React 绑定。用套件内的行内节点派生不可拆分的素材引用。
const PromptKit = (Kit.default || Kit).extend({
  addExtensions() {
    const base = this.parent();
    const asset = base.find(ext => ext.name === 'text').extend({
      name: 'asset', inline: true, atom: true, selectable: true,
      addAttributes: () => ({ id: {}, label: {} }),
      renderHTML: ({ node }) => ['span', { class: 'vs-mention' }, '@' + node.attrs.label],
      renderText: ({ node }) => '@[' + node.attrs.id + ']',
    });
    return [...base, asset];
  },
}).configure({ link: false, heading: false, bulletList: false, orderedList: false, codeBlock: false, blockquote: false });

function documentFor(prompt, assets) {
  return { type: 'doc', content: prompt.split('\n').map(line => ({
    type: 'paragraph',
    content: line.split(/(@\[[^\]]+\])/g).filter(Boolean).map(part => {
      const asset = part.startsWith('@[') && assets.find(a => a.id === part.slice(2, -1));
      return asset ? { type: 'asset', attrs: { id: asset.id, label: asset.name } } : { type: 'text', text: part };
    }),
  })) };
}

function suggestion(editor) {
  const { $from, empty } = editor.state.selection;
  const match = empty && $from.parent.textBetween(0, $from.parentOffset, '', ' ').match(/@([^@\s\[]*)$/);
  return match ? { from: $from.pos - match[0].length, to: $from.pos, query: match[1] } : null;
}

export default function Prompt({ clip, assets, change }) {
  const [menu, setMenu] = useState(null);
  const [index, setIndex] = useState(0);
  const latest = useRef(null);
  const items = menu ? assets.filter(a => (clip.mode !== 'frames2video' || (a.type === 'image' && (clip.assetIds.length < 2 || clip.assetIds.includes(a.id))))
    && a.name.toLowerCase().includes(menu.query.toLowerCase())) : [];
  function updateMenu({ editor }) {
    setMenu(suggestion(editor));
    setIndex(0);
  }
  function pick(asset) {
    editor.chain().focus().insertContentAt({ from: menu.from, to: menu.to }, [
      { type: 'asset', attrs: { id: asset.id, label: asset.name } }, { type: 'text', text: ' ' },
    ]).run();
    setMenu(null);
  }
  latest.current = { clip, change, assets, key(e) {
    if (!menu || e.isComposing) return false;
    if (e.key === 'Escape') setMenu(null);
    else if (items.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
      setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (items.length && e.key === 'Enter') pick(items[index]);
    else return false;
    return true;
  } };
  const editor = useEditor({
    extensions: [PromptKit], content: documentFor(clip.prompt, assets),
    editorProps: { attributes: { 'aria-label': '视频提示词', role: 'textbox' },
      handleKeyDown: (_, e) => latest.current.key(e) },
    onUpdate(event) {
      const prompt = event.editor.getText({ blockSeparator: '\n' });
      const { clip, change } = latest.current;
      const mentioned = text => [...text.matchAll(/@\[([^\]]+)\]/g)].map(m => m[1]);
      const old = mentioned(clip.prompt), next = mentioned(prompt).filter(id => latest.current.assets.some(a => a.id === id));
      const ids = clip.assetIds.filter(id => !old.includes(id) || next.includes(id));
      change({ prompt, assetIds: [...new Set([...ids, ...next])] });
      updateMenu(event);
    },
    onSelectionUpdate: updateMenu,
    onBlur: () => setMenu(null),
  });
  useEffect(() => {
    if (editor && editor.getText({ blockSeparator: '\n' }) !== clip.prompt) {
      editor.commands.setContent(documentFor(clip.prompt, assets), { emitUpdate: false });
    }
  }, [editor, clip.prompt, assets]);
  return <div className="prompt">
    <EditorContent editor={editor} />
    <button className="mention-add" onMouseDown={e => e.preventDefault()} onClick={() => editor?.chain().focus().insertContent('@').run()}>@ 引用素材</button>
    {menu && <div className="picker">
      {!items.length && <small>暂无匹配的素材</small>}
      {items.map((a, i) => <button key={a.id} className={i === index ? 'active' : ''}
        onMouseDown={e => e.preventDefault()} onClick={() => pick(a)}><Thumb asset={a} />{a.name}</button>)}
    </div>}
  </div>;
}
