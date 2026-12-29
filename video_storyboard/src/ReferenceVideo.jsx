import { createContext, useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { dragReferenceVideo, loadReferenceVolume, loadReferenceWindow, saveReferenceVolume, saveReferenceWindow, syncReferenceVideo } from './media.js';
import { ActionMenu, Button, Icon } from './ui.jsx';

export const PlaybackContext = createContext({});

export default function ReferenceVideo({ file, clock, offset, playing, onDuration, close }) {
  const video = useRef(null);
  const { layer, togglePlay } = useContext(PlaybackContext);
  const drag = useRef(null);
  const moved = useRef(false);
  const [position, setPosition] = useState(loadReferenceWindow);
  const [ratio, setRatio] = useState(null);
  const [initial] = useState(loadReferenceVolume);
  const [volume, setVolume] = useState(initial.volume);
  const lastVolume = useRef(initial.lastVolume);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    video.current.volume = volume / 100;
  }, [volume]);
  function changeVolume(next) {
    setVolume(next);
    saveReferenceVolume(next, lastVolume.current);
  }
  function rememberVolume() {
    if (volume) lastVolume.current = volume;
  }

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
    const time = clock.getTime() + offset;
    if (error || !node.readyState) return;
    if (!node.videoWidth) return setError('请选择含画面的视频文件');
    const url = node.src;
    syncReferenceVideo(node, Math.max(0, time), playing && time >= 0)?.catch(e => {
      if (e.name !== 'AbortError' && node.src === url) setError('参考视频播放失败');
    });
  }
  const tick = useEffectEvent(sync);
  useEffect(() => {
    tick();
    return clock.subscribe(tick);
  }, [clock, offset, playing]);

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
    if (!e.isPrimary || e.button !== 0 || e.target.closest('.reference-title button,[popover=auto]')) return;
    moved.current = false;
    const corner = e.target.dataset.corner;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, corner, box: e.currentTarget.getBoundingClientRect() };
    e.target.setPointerCapture(e.pointerId);
  }
  function move(e) {
    const origin = drag.current;
    if (origin?.id !== e.pointerId) return;
    if (!moved.current && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < 4) return;
    moved.current = true;
    const next = dragReferenceVideo(origin.box, layer.current.getBoundingClientRect(), origin.corner,
      ratio, e.clientX - origin.x, e.clientY - origin.y);
    origin.next = { ...position, ...next };
    setPosition(origin.next);
  }
  function finishDrag(e) {
    const origin = drag.current;
    if (origin?.id !== e.pointerId) return;
    drag.current = null;
    if (origin.next) saveReferenceWindow(origin.next);
  }
  const { x = 100, y = 100, width } = position;
  return <div className="reference-layer" ref={layer} data-react-aria-top-layer="">
    <section aria-label="参考视频" className="reference-window" data-initial={position.y == null || undefined}
      style={{ width, '--ratio': ratio || 16 / 9, left: x + '%', top: y + '%', transform: 'translate(-' + x + '%, -' + y + '%)' }}
      onPointerDown={start} onPointerMove={move} onLostPointerCapture={finishDrag}>
      <div className="reference-title">
        <Icon name="video"/><strong>参考视频</strong><small title={file.name}>{file.name}</small>
        <ActionMenu icon={volume ? 'volume' : 'muted'} className="volume-trigger" title="参考视频音量" width={50} closeOnClick={false}>
          <div className="volume-panel">
            <output>{volume}%</output>
            <input type="range" min={0} max={100} value={volume} aria-label="参考视频音量" aria-orientation="vertical"
              onPointerDown={rememberVolume} onKeyDown={rememberVolume}
              onChange={e => changeVolume(e.target.valueAsNumber)}/>
            <Button icon={volume ? 'volume' : 'muted'} title={volume ? '静音' : '取消静音'}
              onClick={() => { rememberVolume(); changeVolume(volume ? 0 : lastVolume.current); }}/>
          </div>
        </ActionMenu>
        <Button icon="close" title="关闭参考视频" onClick={close}/>
      </div>
      <video ref={video} muted={!volume} playsInline preload="auto" hidden={!!error} disablePictureInPicture
        onLoadedMetadata={({ currentTarget: node }) => {
          if (node.videoHeight) {
            setRatio(node.videoWidth / node.videoHeight);
            if (Number.isFinite(node.duration)) onDuration(node.duration);
          }
          sync();
        }} onError={() => setError('无法读取参考视频，请更换文件或格式')}/>
      {ratio && !error && <button type="button" className="reference-play" aria-label={playing ? '暂停参考视频' : '播放参考视频'}
        title="点击播放或暂停，左右键快退或快进 1 秒，拖动移动浮窗"
        onClick={e => { if (!e.detail || !moved.current) togglePlay(); }}>
        <Icon name={playing ? 'pause' : 'play'}/>
      </button>}
      {ratio && !error && ['nw', 'ne', 'sw', 'se'].map(corner =>
        <span key={corner} className="reference-corner" data-corner={corner} title="拖动调整大小"/>)}
      {error && <div role="alert">{error}</div>}
    </section>
  </div>;
}
