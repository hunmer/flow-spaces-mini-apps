import { shotObjects, withoutShotObjects } from './shotObjects.js';
import { number, round, withClipDuration } from './model.js';

const header = /(镜头\s*\d+)\s*[｜|]\s*(段内\s*(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)\s*秒)\s*[｜|]\s*(原片\s*(\d+(?:\.\d+)?)\s*[–—-]\s*(\d+(?:\.\d+)?)\s*秒)/gd;

function* validHeaders(text) {
  for (const match of text.matchAll(header)) {
    if (+match[3] < +match[4] && +match[6] < +match[7]) yield match;
  }
}

export function shotTimes(text) {
  const spans = [];
  for (const match of validHeaders(text)) {
    const local = Number(match[3]), original = Number(match[6]);
    for (const [kind, i] of [['number', 1], ['local', 2], ['original', 5]]) {
      const [from, to] = match.indices[i];
      spans.push({ kind, from, to, local, localEnd: Number(match[4]), original });
    }
  }
  return spans;
}

// promptDocument 每行对应一个段落。行号从 1 起，直接用于 CSS 和滚动定位。
export function playbackBlocks(text) {
  const lines = text.split('\n');
  const blocks = [];
  for (const [i, line] of lines.entries()) {
    const [shot] = shotTimes(line);
    if (!shot) continue;
    if (blocks.length) blocks.at(-1).last = i;
    blocks.push({ start: shot.local, end: shot.localEnd, first: i + 1, last: lines.length });
  }
  return blocks.length ? blocks : [{ start: 0, end: Infinity, first: 1, last: lines.length }];
}

// 面板和编辑器共用标题识别。未提交的占位只从提示词派生，不写入项目。
export function shotPreviews(text, rows = [], assets) {
  const images = new Map();
  if (rows.length) for (const a of assets) if (a.type === 'image') images.set(a.id, a);
  const previews = [];
  let offset = 0;
  text.split('\n').forEach((line, index) => {
    let column = 0;
    for (const match of validHeaders(line)) {
      const start = +match[3], end = +match[4];
      const matches = rows.filter(row => row.time >= start && row.time < end).sort((a, b) => a.time - b.time);
      const items = matches.flatMap(row => row.outputIds.map(id => ({ name: row.name, time: row.time, asset: images.get(id) })))
        .filter(entry => entry.asset);
      const from = offset + match.index;
      previews.push({ index, column: column++, from, to: from + match[0].length, label: match[1],
        start, end, items, row: matches.find(row => row.time === items[0]?.time) || matches[0] });
    }
    offset += line.length + 1;
  });
  previews.forEach((shot, i) => {
    shot.body = text.slice(shot.to, previews[i + 1]?.from).replace(/^\s*】|【\s*$/g, '').trim();
  });
  return previews;
}

export function shotScript(clip, shot, assets, presets = [], mentioned = []) {
  return withoutShotObjects(shot.body).replace(/@\[([^\]]+)\]|\{\{\s*Mixed(\d+)\s*\}\}/g, (token, id, n) => {
    const preset = n && presets.find(p => p.id === clip.promptIds?.[n - 1]);
    const asset = assets.find(a => id ? a.id === id : preset && a.promptId === preset.id && clip.videoPrompt.assetIds.includes(a.id));
    if (asset?.type === 'image') mentioned.push(asset.id);
    return asset?.name || preset?.name || token;
  });
}

export function shotImageDraft(clip, shot, assets, presets = []) {
  const { row, label, start } = shot;
  const mentioned = [];
  const prompt = shotScript(clip, shot, assets, presets, mentioned);
  const objects = shotObjects(clip, shot.body, assets);
  const refs = objects?.objectImageIds ?? [...new Set([...mentioned, ...clip.videoPrompt.assetIds])].filter(id => assets.some(a => a.id === id && a.type === 'image'));
  const saved = row?.form;
  return { ...objects, time: row?.time ?? start, name: row?.name || label,
    form: { ...saved, title: saved?.title || row?.name || label, prompt: saved?.prompt || prompt || clip.imagePrompt || '',
      assetIds: (saved?.assetIds.length ? saved.assetIds : refs).slice(0, 4) } };
}

// 只滚动编辑区。整段放不下时保留标题和顶部留白，首尾由滚动容器限制。
export function centerPlaybackBlock(body, block) {
  const first = body.children[block.first - 1];
  const last = body.children[block.last - 1];
  if (!first || !last) return;
  const top = first.getBoundingClientRect().top;
  const height = last.getBoundingClientRect().bottom - top;
  const inset = Math.max(16, (body.clientHeight - height) / 2);
  body.scrollTop += top - body.getBoundingClientRect().top - inset;
}

// 单层花括号标记台词，双层花括号留给素材引用。
export function dialogueSpans(text) {
  const spans = [];
  for (const match of text.matchAll(/(?<!\{)\{([^{}\r\n]+)\}(?!\})/g)) {
    if (match[1].trim()) spans.push({ kind: 'dialogue', from: match.index, to: match.index + match[0].length });
  }
  return spans;
}

export function dialogueSubtitle(prompt) {
  return dialogueSpans(prompt).map(({ from, to }) => prompt.slice(from + 1, to - 1).trim()).join('\n');
}

export function fillEmptySubtitles(clips) {
  let changed = false;
  const filled = clips.map(clip => {
    if (clip.subtitle.trim()) return clip;
    const subtitle = dialogueSubtitle(clip.videoPrompt.prompt);
    if (!subtitle) return clip;
    changed = true;
    return { ...clip, subtitle };
  });
  return changed ? filled : clips;
}

const fields = { 对象: 'objects', 场景: 'scene', 画面: 'visual', 运镜: 'camera', 音效: 'sound', 转场: 'transition', 时长: 'duration' };

export function promptSpans(text) {
  const dialogue = dialogueSpans(text);
  const spans = [...shotTimes(text), ...dialogue];
  let field;
  const tokens = /(?<![\p{L}\p{N}])(对象|场景|画面|运镜|音效|转场|时长)[ \t]*[：:]|<([^<>\r\n]*)>|[\r\n]/gu;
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

// 时长字段与段内区间均可改。仅修改正文时，不用旧提示词覆盖手动剪辑的时长。
function timing(text) {
  const shots = [...text.matchAll(header)];
  const lengths = promptSpans(text).filter(s => s.kind === 'duration').map(({ to }) => {
    const value = text.slice(to).match(/^[ \t]*(\d+(?:\.\d+)?)[ \t]*(?:秒|s\b|(?=$|[\r\n。，,；;！!]|[.](?!\d)))/id);
    return { from: to + (value?.indices[1][0] ?? 0), raw: value?.[1], seconds: Number(value?.[1]) };
  });
  return { shots, lengths };
}

function editedLengths(before, { shots, lengths }, label) {
  const old = timing(before);
  const fieldsChanged = lengths.length !== old.lengths.length ||
    lengths.some((v, i) => !Object.is(v.seconds, old.lengths[i]?.seconds));
  const rangesChanged = shots.length !== old.shots.length ||
    shots.some((m, i) => +m[3] !== +old.shots[i][3] || +m[4] !== +old.shots[i][4]);
  if (!fieldsChanged && !rangesChanged) return;
  if (!shots.length && !lengths.length) return;
  if (shots.length && lengths.length && (shots.length !== lengths.length ||
    lengths.some((v, i) => v.from < shots[i].index || v.from >= (shots[i + 1]?.index ?? Infinity)))) {
    throw Error(label + '请为每个镜头填写一处时长');
  }
  return Array.from({ length: shots.length || lengths.length }, (_, i) => {
    const shot = shots[i], previous = old.shots[i], field = lengths[i];
    const span = shot && round(shot[4] - shot[3]);
    const changed = shot && previous && (+shot[3] !== +previous[3] || +shot[4] !== +previous[4]);
    const useRange = !field || (changed && field.seconds === old.lengths[i]?.seconds);
    const seconds = useRange ? span : field.seconds;
    if (!Number.isSafeInteger(Math.round(seconds * 1000)) || round(seconds) <= 0 || (field && !field.raw)) {
      throw Error(label + '时长无效，请填写正数，例如「时长：2.5 秒」');
    }
    return round(seconds);
  });
}

// 一次保存可包含多页修改。用累计差值平移后续片段，保留原有空档和原片起点。
export function retimePrompts(clips, before) {
  let shift = 0;
  const result = clips.map((clip, i) => {
    const text = clip.videoPrompt.prompt;
    const edited = before.has(clip.id) && before.get(clip.id) !== text;
    if (!edited && !shift) return clip;
    const label = '片段 ' + number(i) + ' · ';
    const data = edited ? timing(text) : { shots: [...text.matchAll(header)] };
    const values = edited && editedLengths(before.get(clip.id), data, label);
    if (!values && !shift) return clip;
    const replacements = [];
    function replace(from, raw, value) {
      if (value < 0) throw Error(label + '原片时间不能早于 0 秒');
      if (+raw !== value) replacements.push({ from, to: from + raw.length, value });
    }
    const first = data.shots[0];
    const origin = first && round(+first[6] - first[3] + shift);
    let cursor = 0;
    for (const [j, shot] of data.shots.entries()) {
      const end = values ? round(cursor + values[j]) : +shot[4];
      if (values) {
        replace(shot.indices[3][0], shot[3], cursor);
        replace(shot.indices[4][0], shot[4], end);
        const field = data.lengths[j];
        if (field) replace(field.from, field.raw, values[j]);
      }
      replace(shot.indices[6][0], shot[6], values ? round(origin + cursor) : round(+shot[6] + shift));
      replace(shot.indices[7][0], shot[7], values ? round(origin + end) : round(+shot[7] + shift));
      cursor = end;
    }
    const duration = values ? round(values.reduce((sum, n) => sum + n, 0)) : clip.duration;
    if (duration < 0.1) throw Error(label + '片段时长不能短于 0.1 秒');
    const start = round(clip.start + shift);
    shift = round(shift + duration - clip.duration);
    if (!replacements.length && start === clip.start && duration === clip.duration) return clip;
    let prompt = text;
    for (const { from, to, value } of replacements.sort((a, b) => b.from - a.from)) {
      prompt = prompt.slice(0, from) + value + prompt.slice(to);
    }
    return withClipDuration({ ...clip, start, videoPrompt: { ...clip.videoPrompt, prompt } }, duration);
  });
  return result.some((c, i) => c !== clips[i]) ? result : clips;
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
