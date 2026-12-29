import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { dragReferenceVideo, syncReferenceVideo } from './media.js';
import { Button, Icon } from './ui.jsx';

export default function ReferenceVideo({ file, time, playing, close }) {
  const video = useRef(null);
  const layer = useRef(null);
  const drag = useRef(null);
  const [position, setPosition] = useState({ x: 100, y: 100 });
  const [ratio, setRatio] = useState(null);
  const [muted, setMuted] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const node = video.current;
    const url = URL.createObjectURL(file);
    setError('');
    setRatio(null);
    node.src = url;
    return () => {
      node.pause();
      node.removeAttribute('src');
      node.load();
      URL.revokeObjectURL(url);
    };
  }, [file]);

  function sync() {
    const node = video.current;
    if (error || !node.readyState) return;
    if (!node.videoWidth) return setError('请选择含画面的视频文件');
    const url = node.src;
    syncReferenceVideo(node, time, playing)?.catch(e => {
      if (e.name !== 'AbortError' && node.src === url) setError('参考视频播放失败');
    });
  }
  useEffect(sync, [time, playing]);

  // 小窗口下工作区可整体滚动，浮窗仍相对可见区域定位。
  useLayoutEffect(() => {
    const overlay = layer.current;
    const app = overlay.closest('.vs-app');
    function align() {
      overlay.style.translate = document.fullscreenElement ? '' : app.scrollLeft + 'px ' + app.scrollTop + 'px';
    }
    align();
    app.addEventListener('scroll', align);
    document.addEventListener('fullscreenchange', align);
    return () => {
      app.removeEventListener('scroll', align);
      document.removeEventListener('fullscreenchange', align);
    };
  }, []);

  function start(e) {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('button')) return;
    const corner = e.target.dataset.corner;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, corner, box: e.currentTarget.getBoundingClientRect() };
    (corner ? e.target : e.currentTarget).setPointerCapture(e.pointerId);
  }
  function move(e) {
    const origin = drag.current;
    if (origin?.id !== e.pointerId) return;
    const next = dragReferenceVideo(origin.box, layer.current.getBoundingClientRect(), origin.corner,
      ratio, e.clientX - origin.x, e.clientY - origin.y);
    setPosition(prev => ({ ...prev, ...next }));
  }
  const { x, y, width } = position;
  return <div className="reference-layer" ref={layer}>
    <section aria-label="参考视频" className="reference-window"
      style={{ width, '--ratio': ratio || 16 / 9, left: x + '%', top: y + '%', transform: 'translate(-' + x + '%, -' + y + '%)' }}
      onPointerDown={start} onPointerMove={move} onLostPointerCapture={() => { drag.current = null; }}>
      <div className="reference-title">
        <Icon name="video"/><strong>参考视频</strong><small title={file.name}>{file.name}</small>
        <Button icon={muted ? 'muted' : 'volume'} title={muted ? '取消静音' : '静音'} onClick={() => setMuted(!muted)}/>
        <Button icon="close" title="关闭参考视频" onClick={close}/>
      </div>
      <video ref={video} muted={muted} playsInline preload="auto" hidden={!!error} disablePictureInPicture
        onLoadedMetadata={({ currentTarget: node }) => {
          if (node.videoHeight) setRatio(node.videoWidth / node.videoHeight);
          sync();
        }} onError={() => setError('无法读取参考视频，请更换文件或格式')}/>
      {ratio && !error && ['nw', 'ne', 'sw', 'se'].map(corner =>
        <span key={corner} className="reference-corner" data-corner={corner} title="拖动调整大小"/>)}
      {error && <div role="alert">{error}</div>}
    </section>
  </div>;
}
