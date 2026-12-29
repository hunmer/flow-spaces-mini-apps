const header = /(镜头\s*\d+)\s*[｜|]\s*(段内\s*(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)\s*秒)\s*[｜|]\s*(原片\s*(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)\s*秒)/gd;

export function shotTimes(text) {
  const spans = [];
  for (const match of text.matchAll(header)) {
    const local = Number(match[3]), original = Number(match[6]);
    if (!(local < Number(match[4]) && original < Number(match[7]))) continue;
    for (const [kind, i] of [['number', 1], ['local', 2], ['original', 5]]) {
      const [from, to] = match.indices[i];
      spans.push({ kind, from, to, local, original });
    }
  }
  return spans;
}

// 单层花括号标记台词，双层花括号留给素材引用。
export function dialogueSpans(text) {
  const spans = [];
  for (const match of text.matchAll(/(?<!\{)\{([^{}\r\n]+)\}(?!\})/g)) {
    if (match[1].trim()) spans.push({ kind: 'dialogue', from: match.index, to: match.index + match[0].length });
  }
  return spans;
}

const fields = { 场景: 'scene', 画面: 'visual', 运镜: 'camera', 音效: 'sound', 转场: 'transition', 时长: 'duration' };

export function promptSpans(text) {
  const dialogue = dialogueSpans(text);
  const spans = [...shotTimes(text), ...dialogue];
  let field;
  const tokens = /(?<![\p{L}\p{N}])(场景|画面|运镜|音效|转场|时长)[ \t]*[：:]|<([^<>\r\n]*)>|[\r\n]/gu;
  for (const match of text.matchAll(tokens)) {
    const from = match.index, to = from + match[0].length;
    if (dialogue.some(s => from >= s.from && from < s.to)) continue;
    if (match[2] !== undefined) {
      if (field === 'sound' && match[2].trim()) spans.push({ kind: 'effect', from, to });
    } else {
      field = fields[match[1]];
      if (field) spans.push({ kind: field, from, to });
    }
  }
  return spans;
}

// 原片时间可以超出分镜时长，只调整参考视频的同步偏移。
export function shotPosition(start, shot, hasReference) {
  const time = start + shot.local;
  if (shot.kind !== 'original') return { time, offset: 0 };
  return hasReference ? { time, offset: shot.original - time } : { time: shot.original, offset: 0 };
}

// 使用浏览器高亮范围，不改写 Tiptap 文档、选区或撤销栈。
export function highlightShots(editor) {
  const ranges = [];
  function clear() {
    for (const { name, range } of ranges) CSS.highlights?.get(name)?.delete(range);
    ranges.length = 0;
  }
  function refresh() {
    clear();
    const { view } = editor;
    view.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return;
      // 按段落识别字段，@ 标签占一个文档位置，标签后的音效仍属于同一字段。
      const text = node.textBetween(0, node.content.size, '', '\uFFFC');
      for (const span of promptSpans(text)) {
        const start = view.domAtPos(pos + 1 + span.from, 1);
        const end = view.domAtPos(pos + 1 + span.to, -1);
        const range = document.createRange();
        range.setStart(start.node, start.offset);
        range.setEnd(end.node, end.offset);
        const name = 'vs-shot-' + span.kind;
        if (CSS.highlights) {
          if (!CSS.highlights.has(name)) CSS.highlights.set(name, new Highlight());
          CSS.highlights.get(name).add(range);
        }
        ranges.push({ ...span, name, range });
      }
      return false;
    });
  }
  function update({ transaction }) {
    if (transaction.docChanged) refresh();
  }
  refresh();
  editor.on('transaction', update);
  return {
    at(event) {
      const line = event.target.closest('p');
      if (!line) return;
      return ranges.find(({ kind, range }) => (kind === 'local' || kind === 'original') && line.contains(range.startContainer) &&
        [...range.getClientRects()].some(r => event.clientX >= r.left && event.clientX <= r.right &&
          event.clientY >= r.top && event.clientY <= r.bottom));
    },
    destroy() { editor.off('transaction', update); clear(); },
  };
}
