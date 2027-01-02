import { useEffect, useRef, useState } from 'react';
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

function boardPosition([x, y, w, h], layout) {
  return {
    left: (x / layout.width) * 100 + '%',
    top: (y / layout.height) * 100 + '%',
    width: (w / layout.width) * 100 + '%',
    height: (h / layout.height) * 100 + '%',
  };
}

export function RegionEditor({ url, preview, index, choose, regions, setRegions, editing, onRegion }) {
  const { layout, imageRects } = preview;
  const rect = imageRects[index];
  const image = useRef(),
    frame = useRef(),
    stroke = useRef();
  const [drawing, draw] = useState(null);
  const target = drawing?.index ?? index;
  const [tool, setTool] = useState('矩形');
  const [zoom, scale] = useState(1),
    [offset, pan] = useState([0, 0]);
  const [width, setWidth] = useState(0);
  // 放大时向当前镜头中心靠拢，避免边角的镜头移出可视区域。
  const [x, y, w, h] = rect || layout.rects[index].rect;
  const focus = (Math.min(1, Math.max(0, zoom - 1)) * width * zoom) / layout.width;
  const dx = offset[0] + (layout.width / 2 - x - w / 2) * focus;
  const dy = offset[1] + (layout.height / 2 - y - h / 2) * focus;
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const el = image.current;
      if (el.naturalWidth)
        setWidth(Math.min(frame.current.clientWidth, (frame.current.clientHeight * el.naturalWidth) / el.naturalHeight));
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  function cancel() {
    stroke.current = null;
    draw(null);
  }
  function start(e) {
    if (e.button !== 0 || !e.isPrimary) return;
    const k = Number(e.target.dataset.index);
    if (tool !== '平移' && !layout.rects[k]) return;
    const bounds = image.current.getBoundingClientRect();
    const scale = bounds.width / layout.width;
    const [x, y, w, h] = imageRects[k] || [];
    const box = imageRects[k] && {
      left: bounds.left + x * scale,
      top: bounds.top + y * scale,
      width: w * scale,
      height: h * scale,
    };
    const p = box && pointInImage(e.clientX, e.clientY, box);
    stroke.current = { pointer: e.pointerId, index: k, x: e.clientX, y: e.clientY, offset, box, points: p ? [p] : [] };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    const s = stroke.current;
    if (s?.pointer !== e.pointerId) return;
    const dx = e.clientX - s.x,
      dy = e.clientY - s.y;
    // 只在松手时判定单击，拖动一旦开始便不再触发切镜。
    if (!s.dragging && Math.hypot(dx, dy) < 5) return;
    s.dragging = true;
    if (tool === '平移') return pan([s.offset[0] + dx, s.offset[1] + dy]);
    const p = s.box && pointInImage(e.clientX, e.clientY, s.box);
    if (!p || !s.points.length) return cancel();
    const [x, y] = s.points[0];
    s.points = tool === '矩形' ? [[x, y], [p[0], y], p, [x, p[1]]] : [...s.points, p];
    draw({ index: s.index, points: s.points });
  }
  function end(e) {
    move(e);
    const s = stroke.current;
    if (s?.pointer !== e.pointerId) return;
    cancel();
    if (tool === '平移') return;
    if (!s.dragging) return choose(layout.rects[s.index].id);
    if (validRegion({ points: s.points, instruction: 'ok' })) onRegion(s.index, { points: s.points, instruction: '' });
  }
  return (
    <>
      {editing && (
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
      )}
      <div
        ref={frame}
        className={editing ? 'sb-frame' : 'sb-frame sb-sheet'}
        style={{ cursor: tool === '平移' ? 'move' : 'crosshair' }}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      >
        <div
          style={{
            position: 'relative',
            flex: 'none',
            width: width * zoom,
            transform: 'translate(' + dx + 'px,' + dy + 'px)',
          }}
        >
          <img
            ref={image}
            draggable={false}
            style={{ display: 'block', width: '100%' }}
            src={url}
            alt={editing ? '整板圈选' : '整板预览'}
            onLoad={({ target }) =>
              setWidth(
                Math.min(frame.current.clientWidth, (frame.current.clientHeight * target.naturalWidth) / target.naturalHeight)
              )
            }
          />
          {tool !== '平移' &&
            layout.rects.map(({ id, rect }, k) => (
              <button
                key={id}
                data-index={k}
                aria-label={'查看第 ' + (k + 1) + ' 格'}
                aria-pressed={k === index}
                style={boardPosition(rect, layout)}
                onClick={(e) => {
                  if (e.detail === 0) choose(id);
                }}
              />
            ))}
          {imageRects[target] && (
            <svg
              className="sb-region"
              style={boardPosition(imageRects[target], layout)}
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
            >
              {[...(target === index ? regions : []), ...(drawing ? [drawing] : [])].map(({ points }, i) => (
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
          )}
        </div>
      </div>
    </>
  );
}

export function RegionControls({ locked, regions, setRegions, proceed }) {
  return (
    <div className="sb-stack">
      <strong>局部修改 · {regions.length} 个区域</strong>
      <small>在绿框内圈选，点击其他画面切换镜头。只修改圈内像素。</small>
      {regions.map((r, i) => (
        <textarea
          key={i}
          rows="3"
          placeholder={'区域 ' + (i + 1) + ' 修改意见'}
          value={r.instruction}
          onChange={(e) => setRegions(regions.map((v) => (v === r ? { ...r, instruction: e.target.value } : v)))}
        />
      ))}
      <button className="primary" disabled={locked || !regions.length || !regions.every(validRegion)} onClick={proceed}>
        {locked ? '请先解锁' : '生成修改版'}
      </button>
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
