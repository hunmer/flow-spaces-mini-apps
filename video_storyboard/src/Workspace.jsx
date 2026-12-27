import { useLayoutEffect, useRef, useState } from 'react';

export const layoutFile = 'layout.json';
const grip = 6;
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const ratio = (value, fallback) => Number.isFinite(value) && value > 0 && value < 1 ? value : fallback;

function Resizer({ label, horizontal, reverse, value, min, max, change }) {
  const drag = useRef(null);
  const axis = horizontal ? 'clientY' : 'clientX';
  const sign = reverse ? -1 : 1;
  function move(e, save) {
    const start = drag.current;
    if (start?.id !== e.pointerId) return;
    const next = clamp(start.value + sign * (e[axis] - start.pos), min, max);
    if (next !== value || (save && next !== start.value)) change(next, save);
  }
  return <div role="separator" className="resizer" tabIndex={0}
    aria-label={label} aria-orientation={horizontal ? 'horizontal' : 'vertical'}
    aria-valuemin={Math.round(min)} aria-valuemax={Math.round(max)} aria-valuenow={Math.round(value)}
    title={label + ' · 拖动或用方向键调整，双击复位'}
    onPointerDown={e => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: e.pointerId, pos: e[axis], value };
    }}
    onPointerMove={e => move(e, false)}
    onPointerUp={e => { move(e, true); drag.current = null; }}
    onLostPointerCapture={() => { drag.current = null; }}
    onDoubleClick={() => change(null, true)}
    onKeyDown={e => {
      const keys = horizontal ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      const delta = (e.key === keys[0] ? -1 : 1) * sign * (e.shiftKey ? 40 : 8);
      change(clamp(value + delta, min, max), true);
    }} />;
}

export default function Workspace({ initial, error, children }) {
  const [library, viewer, timeline, inspector] = children;
  const main = useRef(null);
  const saving = useRef(Promise.resolve());
  const [layout, setLayout] = useState(initial || {});
  const [size, setSize] = useState({ width: 920, height: 550 });
  useLayoutEffect(() => {
    const node = main.current;
    const measure = () => setSize({ width: node.clientWidth, height: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // 空间不足时只限制当前显示尺寸，窗口恢复后重新使用原比例。
  const w = Math.max(920, size.width) - grip * 2;
  const h = Math.max(550, size.height) - grip;
  const left = clamp(w * ratio(layout.left, Math.min(.21, 332 / w)), 220, w - 400 - 264);
  const right = clamp(w * ratio(layout.right, Math.min(.23, 356 / w)), 264, w - 400 - left);
  const bottom = clamp(h * ratio(layout.bottom, 270 / h), 240, h - 180);

  function change(side, pixels, save) {
    const next = { ...layout, [side]: pixels === null ? null : pixels / (side === 'bottom' ? h : w) };
    setLayout(next);
    if (save) {
      saving.current = saving.current.then(() => window.AgentSpaces.writeConfigJson(layoutFile, next))
        .catch(e => error('布局保存失败 · ' + e.message));
    }
  }

  return <main ref={main} style={{ gridTemplateColumns: left + 'px ' + grip + 'px 1fr ' + grip + 'px ' + right + 'px' }}>
    {library}
    <Resizer label="素材库宽度" value={left} min={220} max={w - 400 - right}
      change={(px, save) => change('left', px, save)} />
    <section className="middle">
      {viewer}
      <Resizer label="时间线高度" horizontal reverse value={bottom} min={240} max={h - 180}
        change={(px, save) => change('bottom', px, save)} />
      <div className="timeline-panel" style={{ height: bottom }}>{timeline}</div>
    </section>
    <Resizer label="信息栏宽度" reverse value={right} min={264} max={w - 400 - left}
      change={(px, save) => change('right', px, save)} />
    {inspector}
  </main>;
}
