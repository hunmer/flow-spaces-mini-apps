import { useEffect, useRef, useState } from 'react';
import { openMedia, upload } from './media.js';
import { layoutFor } from './story.js';
import { splitBoard } from './shotBoard.js';
import { inspectTile, validRegion } from './storyCanvas.js';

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

export function RegionControls({ locked, regions, proceed }) {
  return (
    <div className="sb-stack">
      <strong>局部修改 · {regions.length} 个区域</strong>
      <small>整板标注可跨镜头导出。局部返修仅支持当前镜头内的选区。</small>
      {regions.some((r) => !validRegion({ ...r, instruction: 'check' })) && (
        <small className="danger">请把标注移到当前镜头内再返修</small>
      )}
      <button className="primary" disabled={locked || !regions.length || !regions.every(validRegion)} onClick={proceed}>
        {locked ? '请先解锁' : '生成修改版'}
      </button>
    </div>
  );
}

// 用原图像素编辑，拖拽和导出共用 layoutFor 的整数边界。
function GridLine({ name, vertical, style, value, before, after, size, disabled, change, onDrag }) {
  const drag = useRef(null);
  const gap = Math.max(1, Math.min(Math.round(size * 0.02), Math.floor((after - before) / 3)));
  const min = before + gap,
    max = after - gap;
  const move = (n) => change(Math.max(min, Math.min(max, Math.round(n))) / size);
  const position = (e) => (vertical ? e.clientX : e.clientY);
  return (
    <div
      className="sb-cut"
      role="separator"
      aria-label={name}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={disabled ? -1 : 0}
      style={style}
      onPointerDown={(e) => {
        if (disabled || !e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        const line = e.currentTarget;
        const bounds = line.parentElement.getBoundingClientRect();
        drag.current = { start: position(e), value, scale: size / (vertical ? bounds.width : bounds.height) };
        line.setPointerCapture(e.pointerId);
        onDrag(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d && e.currentTarget.hasPointerCapture(e.pointerId)) move(d.value + (position(e) - d.start) * d.scale);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
        onDrag(false);
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        const keys = vertical ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
        if (!keys.includes(e.key)) return;
        e.preventDefault();
        move(value + (e.key === keys[0] ? -1 : 1) * (e.shiftKey ? 10 : 1));
      }}
    />
  );
}

export function GridReview({ job, saved, apply, run, busy, revise }) {
  const { cells, ratio, targets, regenerate } = job.story;
  // 上传切片期间项目可能更新，使用最新版本检查并回填。
  const latestApply = useRef(apply);
  useEffect(() => {
    latestApply.current = apply;
    return () => {
      latestApply.current = null;
    };
  }, [apply]);
  const [image, setImage] = useState(),
    [rows, setRows] = useState(saved?.rows || job.story.layout.rows),
    [cuts, setCuts] = useState(saved?.cuts || {}),
    [checked, check] = useState(regenerate ? targets : []);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    openMedia(job.images[0]).then(setImage, (e) => setError(e.message));
  }, [job]);
  const reject = regenerate && (
    <button disabled={busy} onClick={revise}>
      不满意，返回标注
    </button>
  );
  if (!image)
    return (
      <p>
        {error || '读取整板…'}
        {error && reject}
      </p>
    );
  const { naturalWidth: w, naturalHeight: h } = image;
  // 历史底图可能不等高，按原排布重拆时沿用当时的行界。
  const original = job.story.layout;
  const defaults = {};
  if (original.height && original.rows.join('+') === rows.join('+')) {
    for (const { row, col, rect } of original.rects || []) {
      if (col === 0 && row > 0) defaults['y' + (row - 1)] = rect[1] / original.height;
    }
  }
  let layout;
  try {
    layout = layoutFor(cells, ratio, w, h, { ...defaults, ...cuts }, rows);
  } catch {}
  if (w < Math.max(...rows) || h < rows.length) return <p>整板太小，无法切分。{reject}</p>;
  const left = (x) => (x / w) * 100 + '%';
  const top = (y) => (y / h) * 100 + '%';
  const setCut = (key, value) => setCuts((prev) => ({ ...prev, [key]: value }));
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
      if (file) images.push({ ...(await upload(file)), imageCategory: 'shot', cellId: cells[i].id, generatedAt: Date.now() });
    latestApply.current?.({
      ...job,
      story: { ...job.story, type: 'split', layout, cuts, gridImageId: job.images[0].id },
      images,
    });
  }
  return (
    <>
      <div className="bar sb-actions sb-cut-actions">
        <strong>校正分割线</strong>
        <small>
          {w} × {h}
        </small>
        {cells.length === 5 && (
          <select
            aria-label="每行格数"
            title="每行格数"
            disabled={busy}
            value={rows.join('+')}
            onChange={(e) => {
              setRows(e.target.value.split('+').map(Number));
              setCuts({});
              if (!regenerate) check([]);
            }}
          >
            {['2+3', '3+2', '2+2+1'].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        )}
        <button disabled={busy} onClick={() => setCuts({})}>
          重置分割线
        </button>
        <small>
          {!layout
            ? '分割线无效，请重置'
            : !targets.length
              ? '当前没有可回填的分镜'
              : '拖动分割线，点击画面勾选' + (job.story.fillOnly ? '缺图格' : '分镜')}
        </small>
        <span className="spacer" />
        {reject}
        <button className="primary" disabled={busy || !checked.length || !layout} onClick={() => run(finish)}>
          {regenerate ? '满意，拆分并应用 ' + checked.length + ' 格' : '拆分并采用 ' + checked.length + ' 格'}
        </button>
      </div>
      <div className="sb-cut-area">
        <div className="sb-cut-image" style={{ aspectRatio: w / h, width: 'min(100%, ' + (100 * w) / h + 'cqh)' }}>
          <img src={image.src} draggable={false} alt="待拆分的整板原图" />
          {layout?.rects.map(
            ({ id, rect: [x, y, width, height] }, i) =>
              targets.includes(id) && (
                <label
                  key={id}
                  className="sb-pick"
                  style={{ left: left(x), top: top(y), width: left(width), height: top(height) }}
                  title={dragging ? undefined : inspectTile(image, [x, y, width, height])}
                >
                  <span>
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={checked.includes(id)}
                      onChange={(e) => check(e.target.checked ? [...checked, id] : checked.filter((v) => v !== id))}
                    />
                    第 {i + 1} 格
                  </span>
                </label>
              )
          )}
          {layout?.rects.map(({ row, col, rect: [x, y, width, height] }, i) => {
            if (col === rows[row] - 1) return null;
            const key = row + 'x' + col;
            const next = layout.rects[i + 1].rect;
            return (
              <GridLine
                key={key}
                name={'第 ' + (row + 1) + ' 行 · 竖线 ' + (col + 1)}
                vertical
                style={{ left: left(x + width), top: top(y), height: top(height) }}
                value={x + width}
                before={x}
                after={next[0] + next[2]}
                size={w}
                disabled={busy}
                change={(v) => setCut(key, v)}
                onDrag={setDragging}
              />
            );
          })}
          {layout?.rects.map(({ row, col, rect: [, y, , height] }, i) => {
            if (col || row === rows.length - 1) return null;
            const key = 'y' + row;
            const next = layout.rects[i + rows[row]].rect;
            return (
              <GridLine
                key={key}
                name={'横线 ' + (row + 1)}
                style={{ top: top(y + height) }}
                value={y + height}
                before={y}
                after={next[1] + next[3]}
                size={h}
                disabled={busy}
                change={(v) => setCut(key, v)}
                onDrag={setDragging}
              />
            );
          })}
        </div>
      </div>
    </>
  );
}
