import { useEffect, useMemo, useState } from 'react';
import { Button, Modal, Thumb } from './ui.jsx';
import { openMedia, upload } from './media.js';
import { source } from './sample.js';
import { boardSlots, composeBoard, splitBoard, videoBoardDraft } from './shotBoard.js';

const modes = { full: '合成故事板', split: '拆分到分镜', video: '拼板生成视频' };
const columnsFor = count => Math.max(1, count >= 4 && count <= 10 && count % 2 === 0 ? count / 2 : Math.ceil(Math.sqrt(count)));

export default function ShotBoard({ clip, index, project, finish, close }) {
  const images = project.assets.filter(a => a.type === 'image');
  const slots = useMemo(() => boardSlots(clip, project.assets), [clip, project.assets]);
  const [mode, setMode] = useState('full');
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
  const split = mode === 'split', video = mode === 'video';
  const cells = slots.map((s, i) => ({ ...s, asset: images.find(a => a.id === picked[i]) }))
    .filter(s => !video || s.asset);
  const sourceImage = file ? { type: 'image', url: local, name: file.name } : images.find(a => a.id === board);
  const saved = split && sourceImage?.shotGrid?.clipId === clip.id ? sourceImage.shotGrid : null;
  const columns = (video ? Math.min(cols, cells.length) : cols) || saved?.columns || columnsFor(cells.length);
  const rows = split && lines || Math.max(1, Math.ceil((saved?.times.length || cells.length) / columns));
  const defaults = saved ? saved.times.map(t => slots.some(s => s.start === t) ? t : '') : slots.map(s => s.start);
  const grid = split ? Array.from({ length: columns * rows }, (_, i) => (targets || defaults)[i] ?? '') : [];
  function resetGrid() { setCols(0); setLines(0); setTargets(null); setError(''); }
  const assigned = grid.filter(t => t !== '');
  const name = '片段' + (index + 1) + '-故事板';
  const count = picked.filter(Boolean).length;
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
        if (file) items.push(await upload(file));
        for (const [i, f] of files.entries()) {
          if (!f) continue;
          const item = await upload(f);
          items.push(item);
          entries.push({ clipId: clip.id, time: grid[i], outputIds: [item.id] });
        }
        finish(items, entries);
      } else {
        const first = cells.find(s => s.asset)?.asset;
        const sample = ratio === 'auto' && first && await openMedia(first);
        const [w, h] = (ratio === 'auto' ? clip.resolution : ratio).split(/[x:]/).map(Number);
        const aspect = sample ? sample.naturalWidth / sample.naturalHeight : w / h;
        if (!(aspect >= 0.2 && aspect <= 5)) throw Error('请手动选择单格比例');
        const png = await composeBoard(cells, columns, aspect, name + '-' + cells.length + '格',
          a => sample && a.id === first.id ? sample : openMedia(a));
        const item = await upload(png);
        item.shotGrid = { clipId: clip.id, columns, times: cells.map(s => s.asset ? s.start : null) };
        finish([item], [], video && videoBoardDraft(clip, slots, cells.map(s => s.start), columns, item.id));
      }
    } catch (e) { setError(e.message); setPending(false); }
  }
  return <Modal title={'故事板 · 片段 ' + (index + 1)} className="shot-board" close={() => !pending && close()}>
    <fieldset disabled={pending}>
      <div className="bar">{Object.entries(modes).map(([key, label]) =>
        <Button key={key} aria-pressed={mode === key} className={mode === key ? 'primary' : 'secondary'}
          onClick={() => { setMode(key); resetGrid(); }}>{label}</Button>)}</div>
      <div className="bar">
        <label>列数 <select value={cols ? columns : 0} onChange={e => setCols(+e.target.value)}><option value={0}>自动 ({columns})</option>{options(video ? cells.length : Math.max(8, cells.length, columns))}</select></label>
        {split ? <label>行数 <select value={lines} onChange={e => setLines(+e.target.value)}><option value={0}>自动 ({rows})</option>{options(Math.max(8, slots.length, rows))}</select></label>
          : <label>单格比例 <select value={ratio} onChange={e => setRatio(e.target.value)}><option value="auto">跟随首图</option>
            {['16:9','4:3','1:1','3:4','9:16'].map(r => <option key={r}>{r}</option>)}</select></label>}
        <small>{split ? '按从左到右、从上到下分配，可跳过空格。' : video ? count + ' 图 / ' + slots.length + ' 镜 · 未选图的镜头沿用剧本文字' : '缺图位置保留镜头编号，图片等比居中。'}</small>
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
            <option value="">跳过</option>{slots.map(s => <option key={s.from} value={s.start}>{s.label}</option>)}
          </select></label>)}</div>
      </> : <div className="board-cards" style={{ gridTemplateColumns: 'repeat(' + Math.min(columns, 4) + ',minmax(0,1fr))' }}>
        {slots.map((s, i) => {
          const asset = images.find(a => a.id === picked[i]);
          return <div key={s.from}>
            <div className="board-thumb">{asset ? <Thumb asset={asset}/> : video ? '文字补镜' : s.label.replace(/\D/g, '')}</div>
            <label>{s.label} <small>{s.start}–{s.end} 秒</small>
              <select value={picked[i]} onChange={e => pick(picked.map((v, j) => i === j ? e.target.value : v))}>
                <option value="">{video ? '仅文字' : '数字占位'}</option>
                {s.items.map(({ asset: a }, j) => <option key={j} value={a.id}>图 {j + 1} · {a.name}</option>)}
                <optgroup label="素材库">{images.filter(a => !s.items.some(item => item.asset.id === a.id)).map(a =>
                  <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>
              </select>
            </label>
          </div>;
        })}
      </div>}
      {error && <div role="alert">{error}</div>}
      <div className="bar"><small>{video ? '将打开视频草稿，确认后才提交。' : split ? '新图优先显示，保留原图。' : '保存 PNG 到当前项目素材库。'}</small>
        <Button className="primary" disabled={split ? !sourceImage?.url || !assigned.length : video && !count} onClick={run}>
          {pending ? '处理中…' : split ? '回填 ' + assigned.length + ' 张' : video ? '拼接并打开视频对话框' : '合成并入库'}</Button></div>
    </fieldset>
  </Modal>;
}
