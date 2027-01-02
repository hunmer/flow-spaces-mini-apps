import { useEffect, useRef, useState } from 'react';
import { source } from './sample.js';
import { openMedia, upload } from './media.js';
import { layoutFor } from './story.js';
import { splitBoard } from './shotBoard.js';
import { inspectTile, pointInImage, validRegion } from './storyCanvas.js';

export function useFile(file) {
  const [url, set] = useState('');
  useEffect(() => {
    if (!file) {
      set('');
      return;
    }
    const url = URL.createObjectURL(file);
    set(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return url;
}

export function Choice({ label, value, values, change }) {
  return (
    <label>
      {label}
      <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
        {!values.includes(value) && (
          <option value={value} disabled>
            {value ? value + '（不可用）' : '请选择'}
          </option>
        )}
        {values.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
}

export function References({ ids, change, assets, audio = false }) {
  const available = assets.filter((a) => a.type === 'image' || (audio && a.type === 'audio'));
  return (
    <div className="sb-stack">
      {ids.map((id, i) => {
        const a = available.find((a) => a.id === id);
        return (
          <div className="bar" key={id}>
            {i + 1}
            {a?.type === 'image' ? <img width="48" height="36" src={source(a.url)} /> : a && '音色'}
            <span className="sb-name">
              {a?.speakerName || a?.promptName} {a?.name || '失效参考'}
            </span>
            <button
              disabled={!i}
              onClick={() => {
                const next = [...ids];
                next.splice(i - 1, 0, ...next.splice(i, 1));
                change(next);
              }}
            >
              上移
            </button>
            <button onClick={() => change(ids.filter((v) => v !== id))}>移除</button>
          </div>
        );
      })}
      <select aria-label="添加参考" value="" onChange={(e) => change([...ids, e.target.value])}>
        <option value="" disabled>
          ＋ 添加人物、场景{audio && '或音色'}参考
        </option>
        {available
          .filter((a) => !ids.includes(a.id))
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.type === 'audio' ? '音色 · ' : ''}
              {a.speakerName || a.promptName} {a.name}
            </option>
          ))}
      </select>
    </div>
  );
}

export function RegionEditor({ asset, locked, regions, setRegions, proceed, children }) {
  const image = useRef(),
    frame = useRef(),
    stroke = useRef();
  const [drawing, draw] = useState([]);
  const [tool, setTool] = useState('矩形');
  const [zoom, scale] = useState(1),
    [offset, pan] = useState([0, 0]);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const el = image.current;
      if (el.naturalWidth)
        setWidth(Math.min(frame.current.clientWidth, (frame.current.clientHeight * el.naturalWidth) / el.naturalHeight));
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  function point(e) {
    return pointInImage(e.clientX, e.clientY, image.current.getBoundingClientRect());
  }
  function start(e) {
    if (e.button !== 0) return;
    const p = point(e);
    if (!p && tool !== '平移') return;
    stroke.current = { x: e.clientX, y: e.clientY, offset, points: [p] };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    const s = stroke.current;
    if (!s) return;
    if (tool === '平移') return pan([s.offset[0] + e.clientX - s.x, s.offset[1] + e.clientY - s.y]);
    const p = point(e);
    if (!p) {
      stroke.current = null;
      draw([]);
      return;
    }
    const [x, y] = s.points[0];
    s.points = tool === '矩形' ? [[x, y], [p[0], y], p, [x, p[1]]] : [...s.points, p];
    draw(s.points);
  }
  function end(e) {
    move(e);
    const points = stroke.current?.points;
    if (tool !== '平移' && points && validRegion({ points, instruction: 'ok' }))
      setRegions([...regions, { points, instruction: '' }]);
    draw([]);
    stroke.current = null;
  }
  return (
    <div className="sb-columns">
      <div className="sb-stack">
        <div className="bar">
          {['矩形', '自由圈选', '平移'].map((v) => (
            <button key={v} aria-pressed={tool === v} onClick={() => setTool(v)}>
              {v}
            </button>
          ))}
          <input
            type="range"
            aria-label="缩放"
            min=".5"
            max="6"
            step=".1"
            value={zoom}
            onChange={(e) => scale(+e.target.value)}
          />
          <button
            onClick={() => {
              scale(1);
              pan([0, 0]);
            }}
          >
            {Math.round(zoom * 100)}% · 复位
          </button>
          <button onClick={() => setRegions(regions.slice(0, -1))}>撤销上一笔</button>
          <button onClick={() => setRegions([])}>清空</button>
        </div>
        <div
          ref={frame}
          className="sb-frame"
          style={{ cursor: tool === '平移' ? 'move' : 'crosshair' }}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={() => {
            draw([]);
            stroke.current = null;
          }}
        >
          <div
            style={{
              position: 'relative',
              flex: 'none',
              width: width * zoom,
              transform: 'translate(' + offset[0] + 'px,' + offset[1] + 'px)',
            }}
          >
            <img
              ref={image}
              draggable={false}
              style={{ display: 'block', width: '100%' }}
              src={source(asset.url)}
              onLoad={({ target }) =>
                setWidth(
                  Math.min(frame.current.clientWidth, (frame.current.clientHeight * target.naturalWidth) / target.naturalHeight)
                )
              }
            />
            <svg
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
            >
              {[...regions, { points: drawing }].map(({ points }, i) => (
                <polygon
                  key={i}
                  points={points.map((p) => p.join(',')).join(' ')}
                  fill="#ff3a361a"
                  stroke="#ff4336"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
          </div>
        </div>
      </div>
      <aside className="sb-stack">
        <strong>局部修改 · {regions.length} 个区域</strong>
        <small>从原图截取上下文，按选区贴回。红线只供预览，圈外保留原像素。</small>
        {regions.map((r, i) => (
          <textarea
            key={i}
            rows="3"
            placeholder={'区域 ' + (i + 1) + ' 修改意见'}
            value={r.instruction}
            onChange={(e) => setRegions(regions.map((v) => (v === r ? { ...r, instruction: e.target.value } : v)))}
          />
        ))}
        {children}
        <button className="primary" disabled={locked || !regions.length || !regions.every(validRegion)} onClick={proceed}>
          {locked ? '请先解锁' : '生成修改版'}
        </button>
      </aside>
    </div>
  );
}

export function GridReview({ job, apply, run, busy }) {
  const [image, setImage] = useState(),
    [cuts, setCuts] = useState({}),
    [checked, check] = useState([]);
  const [error, setError] = useState('');
  const { cells, ratio, targets } = job.story;
  useEffect(() => {
    openMedia(job.images[0]).then(setImage, (e) => setError(e.message));
  }, [job]);
  if (!image) return <p>{error || '读取整板…'}</p>;
  const { naturalWidth: w, naturalHeight: h } = image;
  let layout;
  try {
    layout = layoutFor(cells, ratio, w, h, cuts);
  } catch {}
  if (w < Math.max(...job.story.layout.rows) || h < job.story.layout.rows.length) return <p>整板太小，无法切分，请逐格补图。</p>;
  const initial = layoutFor(cells, ratio, w, h);
  function slider(key, value, label) {
    return (
      <label key={key}>
        {label}
        <input
          type="range"
          step=".0001"
          min=".001"
          max=".999"
          value={cuts[key] ?? value}
          onChange={(e) => {
            check([]);
            setCuts({ ...cuts, [key]: +e.target.value });
          }}
        />
        {Math.round((cuts[key] ?? value) * 1000) / 10}%
      </label>
    );
  }
  async function finish() {
    const files = await splitBoard(
      image,
      cells.map((c, i) => checked.includes(c.id) && { label: i + 1 }),
      0,
      0,
      '分镜',
      layout
    );
    const images = [];
    for (const [i, file] of files.entries())
      if (file) images.push({ ...(await upload(file)), cellId: cells[i].id, generatedAt: Date.now() });
    apply({ ...job, story: { ...job.story, type: 'split', layout }, images });
  }
  return (
    <div className="sb-columns">
      <div className="sb-scroll">
        <div style={{ position: 'relative' }}>
          <img width="100%" style={{ display: 'block' }} src={image.src} />
          {layout?.rects.map(({ id, rect: [x, y, r, b] }) => (
            <div
              key={id}
              style={{
                position: 'absolute',
                outline: '1px solid #9f5',
                left: (x / w) * 100 + '%',
                top: (y / h) * 100 + '%',
                width: (r / w) * 100 + '%',
                height: (b / h) * 100 + '%',
              }}
            />
          ))}
        </div>
        <div className="sb-tiles">
          {layout?.rects.map(
            ({ id, rect: [x, y, r, b] }, i) =>
              targets.includes(id) && (
                <label key={id}>
                  <div
                    style={{
                      width: 125,
                      aspectRatio: r / b,
                      backgroundImage: 'url("' + image.src + '")',
                      backgroundSize: (w / r) * 100 + '% ' + (h / b) * 100 + '%',
                      backgroundPosition: (x / (w - r || 1)) * 100 + '% ' + (y / (h - b || 1)) * 100 + '%',
                    }}
                  />
                  <input
                    type="checkbox"
                    checked={checked.includes(id)}
                    onChange={(e) => check(e.target.checked ? [...checked, id] : checked.filter((v) => v !== id))}
                  />
                  第 {i + 1} 格 · {inspectTile(image, [x, y, r, b])}
                </label>
              )
          )}
        </div>
      </div>
      <aside className="sb-stack">
        <strong>
          校正分割线 · {w} × {h}
        </strong>
        {initial.rects.map(({ row, col, rect: [x, y, r, b] }) => (
          <div key={row + '-' + col}>
            {!col && row < initial.rows.length - 1 && slider('y' + row, (y + b) / h, '横线 ' + (row + 1))}
            {col < initial.rows[row] - 1 && slider(row + 'x' + col, (x + r) / w, '第 ' + (row + 1) + ' 行 · 竖线 ' + (col + 1))}
          </div>
        ))}
        <button
          onClick={() => {
            setCuts({});
            check([]);
          }}
        >
          重置分割线
        </button>
        <small>请逐格勾选无残留编号、无混格且完整的切片。未勾选格保留待处理，可逐格补图。锁定帧不切分。</small>
        {!layout && <b>分割线交叉，请调整</b>}
        <button className="primary" disabled={busy || !checked.length || !layout} onClick={() => run(finish)}>
          回填 {checked.length} 格为候选
        </button>
      </aside>
    </div>
  );
}
