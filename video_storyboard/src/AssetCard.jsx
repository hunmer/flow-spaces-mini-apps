import { useEffect, useRef, useState } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@flow-spaces/ui';
import { source } from './sample.js';
import { Icon, Loader, Thumb, usePortalTheme } from './ui.jsx';

export function AssetPreview({ asset }) {
  const media = useRef(null);
  const progress = useRef(null);
  const [message, setMessage] = useState('');
  const src = source(asset.url);
  useEffect(() => {
    const node = media.current;
    if (!node) return;
    let active = true;
    node.play().catch(error => {
      if (!active) return;
      if (error.name !== 'NotAllowedError') return setMessage('无法播放');
      if (asset.type === 'audio') return setMessage('点击页面后重新悬停试听');
      node.muted = true;
      setMessage('静音播放');
      return node.play();
    }).catch(() => { if (active) setMessage('无法播放'); });
    return () => { active = false; node.pause(); };
  }, [src, asset.type]);
  const playback = { src, ref: media, loop: true, onTimeUpdate: e => {
    const { duration, currentTime } = e.currentTarget;
    if (progress.current && duration > 0) progress.current.value = currentTime / duration;
  } };
  return <>
    {asset.type === 'image' ? <img src={src} alt={asset.name} onError={() => setMessage('图片加载失败')}/>
      : asset.type === 'video' ? <video {...playback} playsInline/>
      : <div className="vs-audio-preview"><Icon name="music" size={32}/><audio {...playback}/></div>}
    {asset.type !== 'image' && <progress ref={progress} value={0} aria-label="播放进度"/>}
    <div className="vs-preview-info"><b>{asset.name}</b>
      <small>{message || [asset.resolution?.replace('x', ' × '), asset.duration > 0 && asset.duration + 's'].filter(Boolean).join(' · ')}</small>
    </div>
  </>;
}

// 悬浮层随触发按钮关闭即卸载媒体，不等待浮层退场动画。
export function AssetButton({ asset, onInfo, side = 'right', portalRef, children, ...props }) {
  const theme = usePortalTheme();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  if (!asset) return <button type="button" {...props}>{children}</button>;
  return <HoverCard open={open} onOpenChange={setOpen} openDelay={300} closeDelay={0}>
    <HoverCardTrigger render={<button type="button" aria-label={asset.name} {...props}
      onPointerDownCapture={close} onDragStartCapture={close} onContextMenuCapture={close}/>}>
      <Thumb asset={asset} onInfo={onInfo}/>{children}
    </HoverCardTrigger>
    {open && <HoverCardContent UNSTABLE_portalContainer={portalRef?.current?.closest('dialog') || undefined} side={side} sideOffset={10} className={'vs-asset-preview ' + theme}>
      <AssetPreview key={asset.url} asset={asset}/>
    </HoverCardContent>}
  </HoverCard>;
}

export default function AssetCard({ asset, compact, cardRef, button, onInfo, editing, queued, children, footer, ...props }) {
  return <div ref={cardRef} className={compact ? 'ref-card' : 'asset'} {...props}>
    {compact ? <>
      <div className="ref-thumb">
        <AssetButton asset={asset} className="ref-preview" side="left" {...button}/>
        {children}
      </div>
      <small title={asset.name}>{asset.name}</small>
    </> : <>
      <AssetButton asset={asset} className="cover" onInfo={onInfo} {...button}>
        <span><Icon name={asset.type === 'audio' ? 'music' : asset.type} size={13}/>{asset.duration > 0 && asset.duration + 's'}</span>
        {editing ? <em className="editing" role="status"><Loader/>编辑中</em> : queued && <em>队列中</em>}
      </AssetButton>
      {children}
      <b title={asset.name}>{asset.name}</b>
      {footer}
    </>}
  </div>;
}
