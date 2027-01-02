import { useEffect, useRef, useState } from 'react';
/*! Fabric.js
MIT License

Copyright (c) 2008-2015 Printio (Juriy Zaytsev, Maxim Chernyak)
Copyright (c) 2016-present Andrea Bogazzi, Shachar Nen and Fabric.js contributors (https://github.com/fabricjs/fabric.js/graphs/contributors)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import { Canvas, FabricImage, Point, Polygon, Rect } from 'fabric';
import { uid } from './model.js';
import { png } from './shotBoard.js';
import { download } from './media.js';

const clamp = (n, max) => Math.max(0, Math.min(n, max));

// 对象变换后的顶点始终使用整板原始像素，和屏幕缩放、平移无关。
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

export default function BoardCanvas({ url, focusRect, preview, marks, setMarks, exportBoard, onError }) {
  const host = useRef(null),
    api = useRef(null);
  const [tool, setTool] = useState('矩形');
  const [zoom, setZoom] = useState(1);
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
      pan,
      offset = [0, 0],
      factor = 1;
    const state = {
      canvas,
      center: (rect) => {
        if (!rect) return;
        const [x, y, w, h] = rect;
        offset = [(width / 2 - x - w / 2) * factor, (height / 2 - y - h / 2) * factor];
        resize();
      },
      tool: '矩形',
      zoom: 1,
      resize,
      remove,
    };
    api.current = state;
    function resize(reset = false) {
      if (reset) offset = [0, 0];
      factor = Math.min(frame.clientWidth / width, frame.clientHeight / height) * state.zoom;
      if (!factor) return;
      canvas.setDimensions({ width: width * factor + 'px', height: height * factor + 'px' }, { cssOnly: true });
      canvas.wrapperEl.style.transform = 'translate(' + offset[0] + 'px,' + offset[1] + 'px)';
      for (const obj of canvas.getObjects()) {
        obj.set({ cornerSize: 11 / factor, touchCornerSize: 22 / factor });
        obj.setCoords();
      }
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
      exportBoard.current = async () => {
        // Fabric 在导出时排除选中边框和控制点，保留背景及全部标注对象。
        const file = await png(canvas.toCanvasElement(), '标注故事板');
        download(file, preview.file.name);
      };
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
      canvas.discardActiveObject();
      canvas.remove(...objects);
      setMarks((all) => all.filter((m) => !objects.some((obj) => obj.id === m.id)));
    }
    canvas.on('selection:created', () => select(true));
    canvas.on('selection:cleared', () => select(false));
    canvas.on('object:modified', ({ target }) => {
      const points = vertices(target);
      setMarks((all) => all.map((m) => (m.id === target.id ? { ...m, points } : m)));
    });
    canvas.on('mouse:down', ({ e, target, scenePoint }) => {
      if (e.button > 0 || !canvas.backgroundImage) return;
      if (state.tool === '平移') {
        pan = [e.clientX - offset[0], e.clientY - offset[1]];
      } else if (!target && state.tool !== '选择') {
        start = scenePoint;
      }
    });
    canvas.on('mouse:move', ({ e, scenePoint }) => {
      if (pan) {
        offset = [e.clientX - pan[0], e.clientY - pan[1]];
        canvas.wrapperEl.style.transform = 'translate(' + offset[0] + 'px,' + offset[1] + 'px)';
        return;
      }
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
      start = pan = null;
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
    canvas.skipTargetFind = next === '平移';
    if (canvas.skipTargetFind) canvas.discardActiveObject();
    canvas.defaultCursor = next === '平移' ? 'grab' : next === '选择' ? 'default' : 'crosshair';
    canvas.requestRenderAll();
  }
  function scale(value, reset = false) {
    setZoom(value);
    api.current.zoom = value;
    api.current.resize(reset);
    if (value > 1 && focusRect) api.current.center(focusRect);
  }
  function remove(which) {
    const { canvas, remove } = api.current;
    const objects = canvas.getObjects();
    remove(which === 'all' ? objects : which === 'last' ? objects.slice(-1) : canvas.getActiveObjects());
  }
  return (
    <>
      <div className="bar sb-canvas-tools">
        {['选择', '矩形', '自由圈选', '平移'].map((v) => (
          <button key={v} aria-pressed={tool === v} onClick={() => changeTool(v)}>
            {v}
          </button>
        ))}
        <input type="range" aria-label="缩放" min=".5" max="6" step=".1" value={zoom} onChange={(e) => scale(+e.target.value)} />
        <button onClick={() => scale(1, true)}>{Math.round(zoom * 100)}% · 复位</button>
        <button disabled={!selected} onClick={() => remove('active')}>
          删除选中
        </button>
        <button disabled={!marks.length} onClick={() => remove('last')}>
          撤销上一笔
        </button>
        <button disabled={!marks.length} onClick={() => remove('all')}>
          清空
        </button>
      </div>
      <div className="sb-frame" ref={host} />
    </>
  );
}
