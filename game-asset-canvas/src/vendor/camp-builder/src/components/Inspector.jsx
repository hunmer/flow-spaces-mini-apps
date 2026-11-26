import React from 'react';

function NumField({ label, value, onChange, step = 1, min, max }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        value={Math.round(value)}
        step={step}
        min={min}
        max={max}
        onChange={(e) => onChange(+e.target.value || 0)}
      />
    </label>
  );
}

function Slider({ label, value, onChange, min, max, step = 1, fmt }) {
  return (
    <label className="field slider">
      <span>
        {label} <em>{fmt ? fmt(value) : value}</em>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
      />
    </label>
  );
}

function FxGroup({ title, on, onToggle, children }) {
  return (
    <div className={`fx-group${on ? '' : ' off'}`}>
      <label className="fx-head">
        <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} />
        {title}
      </label>
      <div className="fx-body">{children}</div>
    </div>
  );
}

/** 右侧属性检查器：选中精灵/区域的参数与特效。 */
export default function Inspector({
  selObj,
  selRegion,
  asset,
  levels,
  updateObject,
  updateRegion,
  deleteSelected,
  duplicateSelected,
}) {
  if (!selObj && !selRegion) {
    return (
      <div className="inspector empty">
        <p>未选中元素</p>
        <p className="dim">单击舞台上的精灵或区域查看属性；从左侧素材库拖入新物件。</p>
      </div>
    );
  }

  if (selObj) {
    const fx = selObj.fx || (selObj.fx = {});
    const setFx = (patch) => updateObject(selObj.uid, { fx: { ...fx, ...patch } });
    return (
      <div className="inspector">
        <div className="insp-head">
          <img className="insp-thumb" src={asset?.src} alt="" />
          <div>
            <div className="insp-name">{asset?.name || selObj.id}</div>
            <div className="insp-sub">底部中心锚点 · 高度 = {Math.round(selObj.w / (asset?.ratio || 1))}px</div>
          </div>
        </div>

        <div className="insp-row">
          <NumField label="X" value={selObj.x} onChange={(x) => updateObject(selObj.uid, { x })} />
          <NumField label="Y" value={selObj.y} onChange={(y) => updateObject(selObj.uid, { y })} />
        </div>
        <NumField label="宽度 W" value={selObj.w} min={24} onChange={(w) => updateObject(selObj.uid, { w: Math.max(24, w) })} />
        <label className="field">
          <span>遮挡等级</span>
          <select value={selObj.level} onChange={(e) => updateObject(selObj.uid, { level: +e.target.value })}>
            {levels.map((l) => (
              <option key={l.v} value={l.v}>{l.name}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>水平翻转</span>
          <input type="checkbox" checked={!!selObj.flip} onChange={(e) => updateObject(selObj.uid, { flip: e.target.checked })} />
        </label>

        <div className="insp-sep">特效</div>

        <FxGroup title="投影（斜射阴影）" on={!!fx.sh} onToggle={(on) => setFx({ sh: on })}>
          <label className="field">
            <span>翻转（换光照方向）</span>
            <input type="checkbox" checked={!!fx.shFlip} onChange={(e) => setFx({ shFlip: e.target.checked })} />
          </label>
          <Slider label="不透明度" value={fx.shOp ?? 0.35} min={0} max={1} step={0.05} fmt={(v) => v.toFixed(2)} onChange={(v) => setFx({ shOp: v })} />
          <Slider label="模糊" value={fx.shBlur ?? 10} min={0} max={40} onChange={(v) => setFx({ shBlur: v })} />
          <Slider label="倾斜角" value={fx.shSkew ?? 40} min={0} max={80} onChange={(v) => setFx({ shSkew: v })} />
          <Slider label="压扁比例" value={fx.shScale ?? 0.4} min={0.1} max={1} step={0.05} fmt={(v) => v.toFixed(2)} onChange={(v) => setFx({ shScale: v })} />
          <Slider label="偏移 X" value={fx.shX ?? 0} min={-200} max={200} onChange={(v) => setFx({ shX: v })} />
          <Slider label="偏移 Y" value={fx.shY ?? 0} min={-100} max={100} onChange={(v) => setFx({ shY: v })} />
        </FxGroup>

        <FxGroup title="接地阴影（脚下椭圆）" on={!!fx.ct} onToggle={(on) => setFx({ ct: on })}>
          <Slider label="不透明度" value={fx.ctOp ?? 0.45} min={0} max={1} step={0.05} fmt={(v) => v.toFixed(2)} onChange={(v) => setFx({ ctOp: v })} />
          <Slider label="大小" value={fx.ctSize ?? 0.75} min={0.2} max={1.5} step={0.05} fmt={(v) => v.toFixed(2)} onChange={(v) => setFx({ ctSize: v })} />
          <Slider label="偏移 Y" value={fx.ctY ?? 0} min={-50} max={50} onChange={(v) => setFx({ ctY: v })} />
        </FxGroup>

        <FxGroup title="边缘虚化" on={(fx.fe ?? 0) > 0} onToggle={(on) => setFx({ fe: on ? 3 : 0 })}>
          <Slider label="虚化半径 px" value={fx.fe ?? 0} min={0} max={12} step={0.5} onChange={(v) => setFx({ fe: v })} />
        </FxGroup>

        <div className="insp-actions">
          <button onClick={duplicateSelected}>复制 (Ctrl+D)</button>
          <button onClick={() => updateObject(selObj.uid, { flip: !selObj.flip })}>翻转 (F)</button>
          <button className="danger" onClick={deleteSelected}>删除</button>
        </div>
      </div>
    );
  }

  // 区域
  return (
    <div className="inspector">
      <div className="insp-head">
        <div className="insp-thumb region-icon">⬡</div>
        <div>
          <div className="insp-name">{selRegion.name}</div>
          <div className="insp-sub">遮挡区域 · {selRegion.points.length} 个顶点</div>
        </div>
      </div>
      <label className="field">
        <span>名称</span>
        <input type="text" value={selRegion.name} onChange={(e) => updateRegion(selRegion.uid, { name: e.target.value })} />
      </label>
      <label className="field">
        <span>遮挡等级</span>
        <select value={selRegion.level} onChange={(e) => updateRegion(selRegion.uid, { level: +e.target.value })}>
          {levels.map((l) => (
            <option key={l.v} value={l.v}>{l.name}</option>
          ))}
        </select>
      </label>
      <NumField label="排序基线 Y" value={selRegion.baseY} onChange={(baseY) => updateRegion(selRegion.uid, { baseY })} />
      <p className="dim small">
        区域 = 从背景图裁出的多边形，按等级与基线参与遮挡排序。选中后可在舞台上拖动顶点（右键删除）、双击边插点、拖右侧橙色手柄调基线。
      </p>
      <div className="insp-actions">
        <button onClick={duplicateSelected}>复制</button>
        <button className="danger" onClick={deleteSelected}>删除</button>
      </div>
    </div>
  );
}
