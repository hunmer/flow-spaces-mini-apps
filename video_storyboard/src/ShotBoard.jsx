import { useEffect, useMemo, useState } from 'react';
import { Button, Modal, Thumb } from './ui.jsx';
import { download, openMedia, upload } from './media.js';
import { generationDuration } from './model.js';
import { sameSource, timed } from './story.js';
import { source } from './sample.js';
import { boardDescription, boardSlots, composeBoard, splitBoard } from './shotBoard.js';

const columnsFor = count => Math.max(1, count >= 4 && count <= 10 && count % 2 === 0 ? count / 2 : Math.ceil(Math.sqrt(count)));

async function renderBoard(clip, cells, columns, ratio, name) {
  const first = cells.find(s => s.asset)?.asset;
  const sample = ratio === 'auto' && first && await openMedia(first);
  const [w, h] = (ratio === 'auto' ? clip.resolution : ratio).split(/[x:]/).map(Number);
  const aspect = sample ? sample.naturalWidth / sample.naturalHeight : w / h;
  if (!(aspect >= 0.2 && aspect <= 5)) throw Error('请手动选择单格比例');
  return composeBoard(cells, columns, aspect, name + '-' + cells.length + '格',
    a => sample && a.id === first.id ? sample : openMedia(a));
}

function BoardCards({ slots, picked, pick, images, columns, video = false }) {
  return <div className="board-cards" style={{ gridTemplateColumns: 'repeat(' + Math.min(columns, video ? 2 : 4) + ',minmax(0,1fr))' }}>
    {slots.map((s, i) => {
      const asset = images.find(a => a.id === picked[i]);
      return <div key={s.from}>
        <div className="board-thumb">{asset ? <Thumb asset={asset}/> : video ? '文字补镜' : s.label.replace(/\D/g, '')}</div>
        <label>{s.label} <small>{s.start}–{s.end} 秒</small>
          <select value={picked[i]} onChange={e => pick(i, e.target.value)}>
            <option value="">{video ? '仅文字' : '数字占位'}</option>
            {s.items.map(({ asset: a }, j) => <option key={j} value={a.id}>图 {j + 1} · {a.name}</option>)}
            <optgroup label="素材库">{images.filter(a => !s.items.some(item => item.asset.id === a.id)).map(a =>
              <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>
          </select>
        </label>
      </div>;
    })}
  </div>;
}

export default function ShotBoard({ mode, clip, index, project, finish, close }) {
  const images = project.assets.filter(a => a.type === 'image');
  const slots = useMemo(() => boardSlots(clip, project.assets), [clip, project.assets]);
  const [picked, pick] = useState(() => slots.map(s => s.items[0]?.asset.id || ''));
  const [board, setBoard] = useState(images.find(a => a.shotGrid?.clipId === clip.id)?.id || images[0]?.id || '');
  const [file, setFile] = useState(null);
  const [local, setLocal] = useState('');
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const [targets, setTargets] = useState(null);
  const [cols, setCols] = useState(0);
  const [lines, setLines] = useState(0);
  const [ratio, setRatio] = useState('auto');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const split = mode === 'import';
  const cells = slots.map((s, i) => ({ ...s, asset: images.find(a => a.id === picked[i]) }));
  const sourceImage = file ? { type: 'image', url: local, name: file.name } : images.find(a => a.id === board);
  const saved = split && sourceImage?.shotGrid?.clipId === clip.id ? sourceImage.shotGrid : null;
  const columns = cols || saved?.columns || columnsFor(cells.length);
  const rows = split && lines || Math.max(1, Math.ceil((saved?.times.length || cells.length) / columns));
  const cellsByTime = new Map(slots.map(s => [s.start, clip.storyboard?.cells.find(c =>
    c.sources.length === 1 && sameSource(s, c.sources[0]))]));
  const available = slots.filter(s => !cellsByTime.get(s.start)?.locked);
  const defaults = (saved?.times || slots.map(s => s.start)).map(t => available.some(s => s.start === t) ? t : '');
  const grid = split ? Array.from({ length: columns * rows }, (_, i) => (targets || defaults)[i] ?? '') : [];
  function resetGrid() { setCols(0); setLines(0); setTargets(null); setError(''); }
  const assigned = grid.filter(t => t !== '');
  const name = '片段' + (index + 1) + '-故事板';
  const options = n => Array.from({ length: n }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>);
  async function run() {
    setPending(true);
    setError('');
    try {
      if (split) {
        if (new Set(assigned).size !== assigned.length) throw Error('一个镜头只能对应一格，请检查网格下方的分配');
        const image = await openMedia(sourceImage);
        const files = await splitBoard(image, grid.map(t => slots.find(s => s.start === t)), columns, rows, name);
        const items = [];
        const entries = [];
        if (file) items.push({ ...await upload(file), imageCategory: 'storyboard' });
        for (const [i, f] of files.entries()) {
          if (!f) continue;
          const item = await upload(f);
          item.imageCategory = 'shot';
          items.push(item);
          entries.push({ clipId: clip.id, time: grid[i], outputIds: [item.id], adoptCell: cellsByTime.get(grid[i])?.id });
        }
        finish(items, entries);
      } else {
        const png = await renderBoard(clip, cells, columns, ratio, name);
        const item = await upload(png);
        item.shotGrid = { clipId: clip.id, columns, times: cells.map(s => s.asset ? s.start : null) };
        finish([item], []);
        download(png, png.name);
      }
    } catch (e) { setError(e.message); setPending(false); }
  }
  return <Modal title={(split ? '导入故事板' : '导出故事板') + ' · 片段 ' + (index + 1)} className="shot-board" close={() => !pending && close()}>
    <fieldset disabled={pending}>
      <div className="bar">
        <label>列数 <select value={cols ? columns : 0} onChange={e => setCols(+e.target.value)}><option value={0}>自动 ({columns})</option>{options(Math.max(8, cells.length, columns))}</select></label>
        {split ? <label>行数 <select value={lines} onChange={e => setLines(+e.target.value)}><option value={0}>自动 ({rows})</option>{options(Math.max(8, slots.length, rows))}</select></label>
          : <label>单格比例 <select value={ratio} onChange={e => setRatio(e.target.value)}><option value="auto">跟随首图</option>
            {['16:9','4:3','1:1','3:4','9:16'].map(r => <option key={r}>{r}</option>)}</select></label>}
        <small>{split ? '按从左到右、从上到下分配，可跳过空格。' : '缺图位置保留镜头编号，图片等比居中。'}</small>
      </div>
      {split ? <>
        <div className="bar">
          <select aria-label="素材库故事板" value={file ? '' : board} onChange={e => { setFile(null); setBoard(e.target.value); resetGrid(); }}>
            <option value="">选择素材库图片</option>{images.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <label className="file">{file?.name || '上传故事板'}<input hidden type="file" accept="image/*" onChange={e => {
            if (e.target.files[0]) { setLocal(''); setFile(e.target.files[0]); resetGrid(); }
            e.target.value = '';
          }}/></label>
        </div>
        {sourceImage?.url && <div className="board-preview">
          <img src={source(sourceImage.url)} alt="切分预览"/>
          <div style={{ gridTemplateColumns: 'repeat(' + columns + ',1fr)', gridTemplateRows: 'repeat(' + rows + ',1fr)' }}>
            {grid.map((t, i) => <span key={i}>{i + 1}</span>)}
          </div>
        </div>}
        <div className="board-mapping">{grid.map((t, i) => <label key={i}>{i + 1} →
          <select value={t} onChange={e => { const next = [...grid]; next[i] = e.target.value === '' ? '' : +e.target.value; setTargets(next); }}>
            <option value="">跳过</option>{available.map(s => <option key={s.from} value={s.start}>{s.label}</option>)}
          </select></label>)}</div>
      </> : <BoardCards {...{ slots, picked, images, columns }} pick={(i, id) => pick(picked.map((v, j) => i === j ? id : v))}/>}
      {error && <div role="alert">{error}</div>}
      <div className="bar"><small>{split ? '自动采用切片，保留原图，跳过锁定镜头。' : '下载 PNG 并保存到当前项目素材库。'}</small>
        <Button className="primary" disabled={split && (!sourceImage?.url || !assigned.length)} onClick={run}>
          {pending ? '处理中…' : split ? '回填 ' + assigned.length + ' 张' : '导出故事板'}</Button></div>
    </fieldset>
  </Modal>;
}

// 预览只持有本地 PNG。切换镜头或取消时丢弃旧异步结果，提交时复用同一份文件。
export function useVideoBoard(clip, index, assets, initialStory) {
  const [settings, setSettings] = useState(() => initialStory ? {
    [clip.id]: { enabled: true, ratio: initialStory.ratio, story: initialStory },
  } : {});
  const [preview, setPreview] = useState(null);
  const state = settings[clip.id] || {};
  const change = patch => setSettings(all => ({ ...all, [clip.id]: { ...all[clip.id], ...patch } }));
  const slots = useMemo(() => boardSlots(clip, assets), [clip.videoPrompt.prompt, clip.shotImages, assets]);
  const enabled = !!state.enabled;
  const images = useMemo(() => assets.filter(a => a.type === 'image'), [assets]);
  const story = state.story?.cells.length === slots.length &&
    slots.every((s,i) => sameSource(s, state.story.cells[i].sources[0])) ? state.story : null;
  const picked = slots.map((s,i) => state.choices?.[s.start] ?? story?.cells[i].selected ?? s.items[0]?.asset.id ?? '');
  const cells = slots.map((s, i) => ({ ...s, asset: images.find(a => a.id === picked[i]) })).filter(s => s.asset);
  const times = cells.map(s => s.start);
  const columns = Math.min(state.cols || columnsFor(cells.length), cells.length);
  const ratio = state.ratio || 'auto';
  const timing = story && timed(story.cells, Number(generationDuration(clip)));
  const automatic = boardDescription(slots, times, columns) + (timing && times.length
    ? '\n成片按以下时间拍摄，剧本中的段内、原片时间和时长仅供定位。' + timing.map((c,i) => slots[i].label + ' ' + c.start + '–' + c.end + ' 秒').join('，') : '');
  const description = state.text ?? automatic;
  const key = enabled && cells.length ? JSON.stringify([clip.id, index, clip.resolution, columns, ratio,
    cells.map(s => [s.start, s.asset.id, s.asset.url])]) : '';
  const current = key && preview?.key === key ? preview : null;
  useEffect(() => {
    if (!key) { setPreview(null); return; }
    let stale = false, url;
    setPreview(null);
    const timer = setTimeout(async () => {
      try {
        const file = await renderBoard(clip, cells, columns, ratio, '片段' + (index + 1) + '-故事板');
        if (stale) return;
        url = URL.createObjectURL(file);
        setPreview({ key, file, url });
      } catch (e) { if (!stale) setPreview({ key, error: e.message }); }
    }, 100);
    return () => { stale = true; clearTimeout(timer); if (url) URL.revokeObjectURL(url); };
  }, [key]);
  const ready = !!current?.file && !!description.trim();
  const field = <div className="video-board">
    <label className="board-toggle"><input type="checkbox" checked={enabled}
      disabled={!slots.length && !enabled} onChange={e => change({ enabled: e.target.checked })}/>使用故事板
      <small>{!slots.length ? '未识别到镜头' : enabled ? cells.length + ' 图 / ' + slots.length + ' 镜' : ''}</small>
    </label>
    {enabled && <div className="board-content">
      {current?.url ? <details className="board-zoom"><summary title="点击放大或收起">
        <img src={current.url} alt="合并的故事板预览"/></summary></details>
        : <small role="status">{!cells.length ? '至少选择一张分镜图，可从下方素材库选取。' : current?.error || '正在合成故事板…'}</small>}
      <details className="board-options" open={!!state.expanded}
        onToggle={e => { if (e.currentTarget.open !== !!state.expanded) change({ expanded: e.currentTarget.open }); }}>
        <summary>调整分镜和排版</summary>
        <div className="bar">
          <label>列数 <select value={state.cols ? columns : 0} onChange={e => change({ cols: +e.target.value })}>
            <option value={0}>自动</option>{cells.map((s,i) => <option key={i} value={i+1}>{i+1}</option>)}
          </select></label>
          <label>单格比例 <select value={ratio} onChange={e => change({ ratio: e.target.value })}>
            <option value="auto">跟随首图</option>{['16:9','4:3','1:1','3:4','9:16'].map(r => <option key={r}>{r}</option>)}
          </select></label>
        </div>
        {state.expanded && <BoardCards video {...{ slots, picked, images }} columns={2}
          pick={(i,id) => change({ choices: { ...state.choices, [slots[i].start]: id } })}/>}
      </details>
      <div className="bar"><strong>故事板附加提示词</strong>
        <Button className="secondary" disabled={state.text == null} onClick={() => change({ text: undefined })}>恢复自动</Button>
      </div>
      <textarea aria-label="故事板附加提示词" rows={5} value={description}
        onChange={e => change({ text: e.target.value, original: automatic })}/>
      {state.text != null && state.original !== automatic && <small>分镜已变更，请核对自定义说明或恢复自动。</small>}
      <small>{description.trim() ? '故事板作为 Mixed 1，附加提示词放在原剧本前，仅用于本次生成。' : '请填写附加提示词或恢复自动。'}</small>
    </div>}
  </div>;
  return { field, enabled, blocked: enabled && !ready,
    board: enabled && ready ? { file: current.file, slots, times, columns, description, picked, story } : undefined };
}
