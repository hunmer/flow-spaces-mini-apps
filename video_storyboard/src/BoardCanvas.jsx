import { useEffect, useRef, useState } from 'react';
import { Canvas, FabricImage, Point, Polygon, Rect } from './fabric.js';
import { uid } from './model.js';
import { Button } from './ui.jsx';
import { png } from './shotBoard.js';

const clamp = (n, max) => Math.max(0, Math.min(n, max));

// 对象变换后的顶点始终使用整板原始像素，与显示尺寸无关。
function vertices(object) {
  const matrix = object.calcTransformMatrix();
  const w = object.width / 2,
    h = object.height / 2;
  const local =
    object instanceof Polygon
      ? object.points.map(({ x, y }) => new Point(x, y).subtract(object.pathOffset))
      : [new Point(-w, -h), new Point(w, -h), new Point(w, h), new Point(-w, h)];
  return local.map((p) => {
    const { x, y } = p.transform(matrix);
    return [x, y];
  });
}

export default function BoardCanvas({ url, preview, marks, setMarks, exportBoard, noteTags, onError, onExit, children }) {
  const host = useRef(null),
    api = useRef(null);
  const [tool, setTool] = useState('矩形');
  const [note, setNote] = useState(null);
  const mark = marks.find((m) => m.id === note?.id);
  const [selected, select] = useState(false);

  useEffect(() => {
    const frame = host.current;
    const { width, height } = preview.layout;
    const node = document.createElement('canvas');
    frame.appendChild(node);
    const canvas = new Canvas(node, {
      width,
      height,
      enablePointerEvents: true,
      enableRetinaScaling: false,
      selection: false,
      selectionKey: null,
      preserveObjectStacking: true,
      uniformScaling: false,
      altActionKey: null,
      defaultCursor: 'crosshair',
    });
    const style = {
      stroke: '#ff3838',
      strokeWidth: Math.max(3, Math.round(width / 430)),
      strokeUniform: true,
      fill: 'rgba(255,56,56,.10)',
      strokeLineJoin: 'round',
      objectCaching: false,
      lockScalingFlip: true,
      lockRotation: true,
      cornerColor: '#fff',
      cornerStrokeColor: '#2176ff',
      borderColor: '#2176ff',
      transparentCorners: false,
      cornerStyle: 'circle',
    };
    let draft,
      start,
      clicked,
      factor = 1;
    const state = { canvas, tool: '矩形', remove };
    api.current = state;
    function showNote(obj) {
      const box = obj.getBoundingRect();
      const w = frame.clientWidth,
        h = frame.clientHeight;
      const left = (w - width * factor) / 2 + box.left * factor;
      const right = left + box.width * factor;
      const top = (h - height * factor) / 2 + box.top * factor;
      const x = right + 300 <= w ? right + 12 : left >= 300 ? left - 300 : (left + right - 288) / 2;
      const y = right + 300 <= w || left >= 300 ? top : top + box.height * factor + 12;
      setNote({ id: obj.id, left: clamp(x, w - 288), top: clamp(y, h - 206) });
    }
    function resize() {
      factor = Math.min(frame.clientWidth / width, frame.clientHeight / height);
      if (!factor) return;
      canvas.setDimensions({ width: width * factor + 'px', height: height * factor + 'px' }, { cssOnly: true });
      for (const obj of canvas.getObjects()) {
        obj.set({ cornerSize: 11 / factor, touchCornerSize: 22 / factor });
        obj.setCoords();
      }
      const active = canvas.getActiveObject();
      if (active && frame.querySelector('.sb-note')) showNote(active);
      canvas.requestRenderAll();
    }
    const observer = new ResizeObserver(() => resize());
    observer.observe(frame);
    resize();
    const bg = new Image();
    bg.onload = () => {
      canvas.backgroundImage = new FabricImage(bg, { originX: 'left', originY: 'top', selectable: false, evented: false });
      canvas.renderAll();
      frame.dataset.ready = 'true';
      // 下载和图生图共用同一张 PNG，不包含控制点或意见浮层。
      exportBoard.current = () => png(canvas.toCanvasElement(), '标注故事板');
    };
    bg.onerror = () => onError('无法加载故事板底图');
    bg.src = url;
    function add(obj, id = uid()) {
      obj.id = id;
      obj.set({ cornerSize: 11 / factor, touchCornerSize: 22 / factor });
      obj.setControlsVisibility({ mtr: false });
      canvas.add(obj);
      return obj;
    }
    function rectangle(a, b) {
      return { left: (a.x + b.x) / 2, top: (a.y + b.y) / 2, width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
    }
    for (const { id, kind, points } of marks) {
      const coords = points.map(([x, y]) => new Point(x, y));
      add(kind === '矩形' ? new Rect({ ...style, ...rectangle(coords[0], coords[2]) }) : new Polygon(coords, style), id);
    }
    function remove(objects) {
      setNote(null);
      canvas.discardActiveObject();
      canvas.remove(...objects);
      setMarks((all) => all.filter((m) => !objects.some((obj) => obj.id === m.id)));
    }
    canvas.on('selection:created', () => select(true));
    canvas.on('selection:cleared', () => select(false));
    canvas.on('object:modified', ({ target }) => {
      clicked = null;
      const points = vertices(target);
      setMarks((all) => all.map((m) => (m.id === target.id ? { ...m, points } : m)));
    });
    canvas.on('mouse:down', ({ e, target, scenePoint }) => {
      if (e.button > 0 || !canvas.backgroundImage) return;
      setNote(null);
      clicked = target;
      if (!target && state.tool !== '选择') start = scenePoint;
    });
    canvas.on('mouse:move', ({ scenePoint }) => {
      if (!start) return;
      const p = new Point(clamp(scenePoint.x, width), clamp(scenePoint.y, height));
      if (!draft && start.distanceFrom(p) * factor < 4) return;
      if (state.tool === '矩形') {
        draft ??= add(new Rect(style));
        draft.set(rectangle(start, p));
      } else {
        draft ??= add(new Polygon([start], style));
        draft.points.push(p);
        draft.setBoundingBox(true);
      }
      canvas.requestRenderAll();
    });
    canvas.on('mouse:up', () => {
      start = null;
      if (clicked && clicked === canvas.getActiveObject()) showNote(clicked);
      clicked = null;
      if (!draft) return;
      const obj = draft;
      draft = null;
      if (Math.min(obj.width, obj.height) * factor < 3 || (obj instanceof Polygon && obj.points.length < 3)) {
        canvas.remove(obj);
        return;
      }
      obj.setCoords();
      canvas.setActiveObject(obj);
      canvas.requestRenderAll();
      const mark = { id: obj.id, kind: state.tool, points: vertices(obj), instruction: '' };
      setMarks((all) => [...all, mark]);
      showNote(obj);
    });
    return () => {
      delete frame.dataset.ready;
      observer.disconnect();
      bg.onload = bg.onerror = null;
      exportBoard.current = null;
      api.current = null;
      void canvas.dispose();
      node.remove();
    };
  }, [url]);

  function changeTool(next) {
    const state = api.current;
    state.tool = next;
    setTool(next);
    const { canvas } = state;
    setNote(null);
    canvas.defaultCursor = next === '选择' ? 'default' : 'crosshair';
    canvas.requestRenderAll();
  }
  function remove(which) {
    const { canvas, remove } = api.current;
    const objects = canvas.getObjects();
    remove(which === 'all' ? objects : which === 'last' ? objects.slice(-1) : canvas.getActiveObjects());
  }
  return (
    <>
      <div className="sb-canvas-tools" role="group" aria-label="整板标注工具">
        <Button icon="exit" title="退出编辑" onClick={onExit} />
        <span />
        {Object.entries({ 选择: 'pointer', 矩形: 'rectangle', 自由圈选: 'lasso' }).map(([name, icon]) => (
          <Button key={name} icon={icon} title={name} aria-pressed={tool === name} onClick={() => changeTool(name)} />
        ))}
        <span />
        <Button icon="trash" title="删除选中" disabled={!selected} onClick={() => remove('active')} />
        <Button icon="undo" title="撤销上一笔" disabled={!marks.length} onClick={() => remove('last')} />
        <Button icon="eraser" title="清空" disabled={!marks.length} onClick={() => remove('all')} />
        {children}
      </div>
      <div className="sb-frame" ref={host}>
        {mark && (
          <div
            className="sb-note sb-stack"
            key={mark.id}
            style={{ left: note.left, top: note.top }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                setNote(null);
              }
            }}
          >
            <div className="bar">
              <b>区域 {marks.indexOf(mark) + 1} · 修改意见</b>
              <button onClick={() => setNote(null)}>完成</button>
            </div>
            <textarea
              autoFocus
              rows="3"
              aria-label={'区域 ' + (marks.indexOf(mark) + 1) + ' 修改意见'}
              placeholder="描述这里需要修改的内容"
              value={mark.instruction}
              onChange={(e) => {
                const instruction = e.target.value;
                setMarks((all) => all.map((m) => (m.id === mark.id ? { ...m, instruction } : m)));
              }}
            />
            {noteTags(marks.indexOf(mark))}
          </div>
        )}
      </div>
    </>
  );
}
