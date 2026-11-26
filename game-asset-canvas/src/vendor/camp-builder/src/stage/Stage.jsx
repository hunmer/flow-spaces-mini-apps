import React, { useCallback, useEffect, useRef, useState } from 'react';
import SpriteItem from './SpriteItem.jsx';
import RegionLayer from './RegionLayer.jsx';
import Overlay from './Overlay.jsx';

export const zOf = (o) => 10 + (o.level || 0) * 100000 + Math.round(o.kind === 'sprite' ? o.y : o.baseY);

/**
 * 舞台：视口 + 平移/缩放 + 对象拖动 + 区域绘制 + 素材拖放。
 * 交互语义与原版一致：点击加点 / 按住套索 / 回起点闭合 / 双击或 Enter 完成 / Esc 取消 / Backspace 撤点。
 */
export default function Stage({ state, actions }) {
  const { map, assets, objects, regions, selection, tool, draft, view, diffPrev, diffAlpha, diffBusy, diffPost } = state;
  const viewportRef = useRef(null);
  const planeRef = useRef(null);
  const scaleRef = useRef(view.scale);
  scaleRef.current = view.scale;
  const panRef = useRef(view.pan);
  panRef.current = view.pan;

  const [cursor, setCursor] = useState(null); // 地图坐标，橡皮线用
  const dragRef = useRef(null); // { kind: 'pan'|'obj'|'region'|'vertex'|'base', ... }
  const [panning, setPanning] = useState(false);
  const diffBarRef = useRef(null); // 差异预览控制条（拦截滚轮冒泡到视口缩放）

  // 原生 wheel 拦截：viewport 的滚轮缩放是原生监听（React 合成事件在 root 分发、
  // 晚于 viewport 原生监听），必须用原生 bubble 监听在 diff-bar 上提前拦截
  useEffect(() => {
    const bar = diffBarRef.current;
    if (!bar) return undefined;
    const stop = (e) => e.stopPropagation();
    bar.addEventListener('wheel', stop);
    return () => bar.removeEventListener('wheel', stop);
  }, [diffPrev]);

  const toStage = useCallback((ev) => {
    const r = planeRef.current.getBoundingClientRect();
    const s = scaleRef.current;
    return { x: (ev.clientX - r.left) / s, y: (ev.clientY - r.top) / s };
  }, []);

  const selObj = objects.find((o) => o.uid === selection) || null;
  const selRegion = regions.find((r) => r.uid === selection) || null;

  // ---------- 全局拖动（对象/区域/顶点/基线/平移） ----------
  useEffect(() => {
    const move = (e) => {
      const d = dragRef.current;
      if (!d) return;
      if (d.kind === 'pan') {
        actions.setView((v) => ({
          ...v,
          pan: { x: d.origPan.x + (e.clientX - d.startClient.x), y: d.origPan.y + (e.clientY - d.startClient.y) },
        }));
        return;
      }
      const p = toStage(e);
      if (d.kind === 'obj') {
        actions.updateObject(d.uid, { x: d.orig.x + (p.x - d.start.x), y: d.orig.y + (p.y - d.start.y) });
      } else if (d.kind === 'region') {
        actions.updateRegion(d.uid, {
          points: d.orig.points.map((q) => [q[0] + (p.x - d.start.x), q[1] + (p.y - d.start.y)]),
          baseY: d.orig.baseY + (p.y - d.start.y),
        });
      } else if (d.kind === 'vertex') {
        const pts = d.orig.points.map((q, i) => (i === d.index ? [p.x, p.y] : [...q]));
        actions.updateRegion(d.uid, { points: pts });
      } else if (d.kind === 'base') {
        actions.updateRegion(d.uid, { baseY: p.y });
      }
    };
    const up = () => {
      if (dragRef.current?.kind === 'pan') setPanning(false);
      dragRef.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [actions, toStage]);

  // ---------- 滚轮：sprite 上=调选中宽度；空白=以光标为中心缩放视图 ----------
  useEffect(() => {
    const vp = viewportRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      const spriteEl = e.target.closest?.('.sprite');
      if (spriteEl && selObj && String(selObj.uid) === spriteEl.dataset.uid) {
        const k = Math.exp(-e.deltaY * 0.0015);
        actions.updateObject(selObj.uid, { w: Math.max(24, Math.min(4000, Math.round(selObj.w * k))) });
        return;
      }
      const r = vp.getBoundingClientRect();
      const cx = e.clientX - r.left;
      const cy = e.clientY - r.top;
      actions.setView((v) => {
        const k = Math.exp(-e.deltaY * 0.0015);
        const scale = Math.max(0.04, Math.min(2.5, v.scale * k));
        const kk = scale / v.scale;
        return { ...v, scale, pan: { x: cx - (cx - v.pan.x) * kk, y: cy - (cy - v.pan.y) * kk } };
      });
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [actions, selObj]);

  // ---------- 素材拖放 ----------
  const onDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDrop = (e) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/asset-id');
    if (!id) return;
    const p = toStage(e);
    actions.addSpriteAt(id, p.x, p.y);
  };

  // ---------- 绘制交互 ----------
  const drawing = tool === 'draw';
  const lassoRef = useRef(false);

  const onStagePointerDown = (e) => {
    if (!drawing) return;
    const p = toStage(e);
    lassoRef.current = false;
    actions.stagePointerDown(p);
    e.preventDefault();
  };
  const onStagePointerMove = (e) => {
    if (!drawing) return;
    const p = toStage(e);
    setCursor(p);
    if (e.buttons & 1) {
      const d = draft || [];
      const last = d[d.length - 1];
      if (!last || Math.hypot(p.x - last[0], p.y - last[1]) > 14 / scaleRef.current) {
        actions.addDraftPoint(p);
      }
    }
  };
  const onStageDoubleClick = () => {
    if (drawing) actions.finishDraw();
  };

  // ---------- 对象/区域按下 ----------
  const objPointerDown = (e, obj) => {
    if (drawing) return; // 绘制模式下对象不可交互
    e.stopPropagation();
    actions.select(obj.uid);
    const start = toStage(e);
    dragRef.current = { kind: 'obj', uid: obj.uid, start, orig: { x: obj.x, y: obj.y } };
  };
  const regionPointerDown = (e, region) => {
    if (drawing) return;
    e.stopPropagation();
    actions.select(region.uid);
    const start = toStage(e);
    dragRef.current = {
      kind: 'region',
      uid: region.uid,
      start,
      orig: { points: region.points.map((p) => [...p]), baseY: region.baseY },
    };
  };
  const bgPointerDown = (e) => {
    if (drawing) return; // 绘制模式由 overlay 承接
    if (e.button !== 0 && e.button !== 1) return;
    actions.select(null);
    dragRef.current = {
      kind: 'pan',
      startClient: { x: e.clientX, y: e.clientY },
      origPan: { ...panRef.current },
    };
    setPanning(true);
  };

  const onVertexPointerDown = (e, region, index, isContext) => {
    if (isContext) {
      e.preventDefault();
      actions.deleteRegionVertex(region.uid, index);
      return;
    }
    e.stopPropagation();
    dragRef.current = { kind: 'vertex', uid: region.uid, index, orig: { points: region.points.map((p) => [...p]) } };
  };
  const onBaseHandlePointerDown = (e, region) => {
    e.stopPropagation();
    dragRef.current = { kind: 'base', uid: region.uid };
  };
  const onEdgeDoubleClick = (e, edgeIndex) => {
    const p = toStage(e);
    actions.insertRegionVertex(selRegion.uid, edgeIndex, p);
  };

  // ---------- 排序渲染 ----------
  const items = [
    ...objects.map((o) => ({ type: 'obj', o, z: zOf(o) })),
    ...regions.map((r) => ({ type: 'region', r, z: zOf(r) })),
  ].sort((a, b) => a.z - b.z);

  return (
    <div
      ref={viewportRef}
      className={`stage-viewport${panning ? ' panning' : ''}`}
      onPointerDown={bgPointerDown}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {/* 差异提取预览控制条（十九改）：悬浮在视口顶部，不随平移缩放。
          交互隔离：拖滑条/点按钮的 pointer 与滚轮事件不得冒泡到视口——
          否则会触发画布平移（bgPointerDown 启动 pan）与滚轮缩放（viewport 原生 wheel 监听） */}
      {diffPrev && (
        <div
          className="diff-bar"
          ref={diffBarRef}
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          <span className="diff-bar-title">⚡ 差异提取预览</span>
          <label className="diff-bar-row">
            <span>容差 {diffPrev.tol}</span>
            <input
              type="range" min={0} max={120} step={2}
              value={diffPrev.tol}
              onChange={(e) => actions.onDiffTol(Number(e.target.value))}
            />
          </label>
          <label className="diff-bar-row">
            <span>透明 {diffAlpha}%</span>
            <input
              type="range" min={10} max={100} step={5}
              value={diffAlpha}
              onChange={(e) => actions.setDiffAlpha(Number(e.target.value))}
            />
          </label>
          <label className="diff-bar-check" title="透明像素若被不透明区域包围（内部孔洞）则填回不透明">
            <input
              type="checkbox"
              checked={diffPrev.fill !== false}
              onChange={(e) => actions.onDiffFill(e.target.checked)}
            />
            <span>闭合</span>
          </label>
          <label className="diff-bar-check" title="过滤小碎片（杂草/阴影/噪点），只保留大块建筑">
            <input
              type="checkbox"
              checked={!!diffPrev.buildingsOnly}
              onChange={(e) => actions.onDiffBuildingsOnly(e.target.checked)}
            />
            <span>只显示建筑</span>
          </label>
          <span className="diff-bar-meta">
            {diffBusy ? '重算中…' : `差异 ${(diffPrev.diffRatio * 100).toFixed(1)}%`}
          </span>
          <button
            className="diff-bar-btn primary"
            onClick={actions.confirmDiff}
            disabled={diffBusy || diffPost}
          >
            {diffPost ? '入库中…' : '✔ 确认添加'}
          </button>
          <button className="diff-bar-btn" onClick={actions.cancelDiff} disabled={diffPost}>取消</button>
        </div>
      )}
      <div
        className="stage-pan"
        style={{ transform: `translate(${view.pan.x}px, ${view.pan.y}px)` }}
      >
        <div
          ref={planeRef}
          className="stage-plane"
          style={{
            width: map.width,
            height: map.height,
            transform: `scale(${view.scale})`,
            transformOrigin: '0 0',
          }}
        >
          {map.src ? (
            <img className="bg" src={map.src} alt="" draggable={false} />
          ) : (
            <div className="stage-empty">
              <div className="stage-empty-card">
                <div className="stage-empty-ico">🗺️</div>
                <p>当前工作区还没有地图背景</p>
                <p>
                  在右侧「生成」面板<b>上传参考图</b>或<b>生成空地图</b>，
                  <br />
                  应用结果后即可开始摆放素材。
                </p>
              </div>
            </div>
          )}
          {/* 差异提取预览叠加层（十九改）：铺在背景地图上、摆放物之下，透明度可调 */}
          {diffPrev && map.src && (
            <img
              className="diff-overlay"
              src={diffPrev.dataUrl}
              alt=""
              draggable={false}
              style={{ opacity: diffAlpha / 100 }}
            />
          )}
          {view.showRef && (
            <img
              className="ref"
              src={view.refSrc}
              alt=""
              draggable={false}
              style={{ opacity: view.refOpacity }}
            />
          )}
          {/* feather 滤镜池 */}
          <svg className="fxdefs" width="0" height="0" style={{ position: 'absolute' }}>
            <defs>
              {objects
                .filter((o) => o.fx?.fe > 0)
                .map((o) => (
                  <filter
                    key={o.uid}
                    id={`fe-${o.uid}`}
                    x="-10%"
                    y="-10%"
                    width="120%"
                    height="120%"
                    colorInterpolationFilters="sRGB"
                  >
                    <feGaussianBlur in="SourceAlpha" result="b" stdDeviation={o.fx.fe} />
                    <feComposite in="SourceGraphic" in2="b" operator="in" />
                  </filter>
                ))}
            </defs>
          </svg>
          {items.map((it) =>
            it.type === 'obj' ? (
              <SpriteItem
                key={it.o.uid}
                obj={it.o}
                asset={assets.find((a) => a.id === it.o.id) || { ratio: 1, src: '', name: '?' }}
                selected={selection === it.o.uid}
                z={it.z}
                showAnchors={view.showAnchors}
                onPointerDown={objPointerDown}
              />
            ) : (
              <RegionLayer
                key={it.r.uid}
                region={it.r}
                map={map}
                z={it.z}
                selected={selection === it.r.uid}
                showRegions={view.showRegions}
                onPointerDown={regionPointerDown}
              />
            ),
          )}
          <Overlay
            map={map}
            tool={tool}
            draft={draft}
            cursor={cursor}
            selRegion={selRegion}
            scale={view.scale}
            showRegions={view.showRegions}
            onStagePointerDown={onStagePointerDown}
            onStagePointerMove={onStagePointerMove}
            onStageDoubleClick={onStageDoubleClick}
            onVertexPointerDown={onVertexPointerDown}
            onEdgeDoubleClick={onEdgeDoubleClick}
            onBaseHandlePointerDown={onBaseHandlePointerDown}
          />
        </div>
      </div>
    </div>
  );
}
