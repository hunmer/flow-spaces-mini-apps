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
  // 五格整板有时会生成三行等高的 2+2+1，最后一格跨整行。
  const defaults = rows.join('+') === '2+2+1' ? { y0: 1 / 3, y1: 2 / 3 } : {};
  let layout;
  try {
    layout = layoutFor(cells, ratio, w, h, { ...defaults, ...cuts }, rows);
  } catch {}
  if (w < Math.max(...rows) || h < rows.length) return <p>整板太小，无法切分。{reject}</p>;
  const initial = layoutFor(cells, ratio, w, h, defaults, rows);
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
            if (!regenerate) check([]);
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
    latestApply.current?.({
      ...job,
      story: { ...job.story, type: 'split', layout, cuts, gridImageId: job.images[0].id },
      images,
    });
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
        {!targets.length ? (
          <b>当前没有可拆分的镜头，请检查镜头顺序、锁定状态和进行中的任务。</b>
        ) : (
          job.story.originalJobId && <small>重新拆分只新增候选，保留当前采用的分镜图。</small>
        )}
        {regenerate && (
          <>
            <strong>整张分镜已生成</strong>
            <small>检查分割线和切片。确认后，勾选的分镜将采用新版本，原图保留在候选中。已锁定的分镜保持不变。</small>
            <button className="primary" disabled={busy || !checked.length || !layout} onClick={() => run(finish)}>
              满意，拆分并应用 {checked.length} 格
            </button>
            {reject}
          </>
        )}
        <strong>
          校正分割线 · {w} × {h}
        </strong>
        {cells.length === 5 && (
          <label>
            每行格数
            <select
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
          </label>
        )}
        {initial.rects.map(({ row, col, rect: [x, y, r, b] }) => (
          <div key={row + '-' + col}>
            {!col && row < initial.rows.length - 1 && slider('y' + row, (y + b) / h, '横线 ' + (row + 1))}
            {col < initial.rows[row] - 1 && slider(row + 'x' + col, (x + r) / w, '第 ' + (row + 1) + ' 行 · 竖线 ' + (col + 1))}
          </div>
        ))}
        <button
          onClick={() => {
            setCuts({});
            if (!regenerate) check([]);
          }}
        >
          重置分割线
        </button>
        {!regenerate && (
          <small>
            请勾选无残留编号、无混格的完整切片。锁定格不切分。
            {job.story.fillOnly && '整板补图仅回填当前仍缺图的格子，已有分镜和候选保持不变。'}
          </small>
        )}
        {!layout && <b>分割线交叉，请调整</b>}
        {!regenerate && (
          <button className="primary" disabled={busy || !checked.length || !layout} onClick={() => run(finish)}>
            回填 {checked.length} 格为候选
          </button>
        )}
      </aside>
    </div>
  );
}
