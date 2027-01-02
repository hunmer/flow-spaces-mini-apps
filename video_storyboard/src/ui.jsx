import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@flow-spaces/ui';
import { metadata } from './media.js';
import { source, thumbnailSource } from './sample.js';

// 主界面继承预览容器的 color-scheme，挂到 body 的浮层需要单独传递。
export const StoryboardTheme = createContext();
export const ThumbnailBoard = createContext();
export function usePortalTheme() {
  const mode = useContext(StoryboardTheme);
  return mode === 'light' ? 'vs-light' : mode === 'dark' ? 'vs-dark' : '';
}

const paths = {
  folder: 'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
  stats: 'M4 3v17h17M9 15v-4m5 4V5m5 10V8',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14M12 17v.2',
  exit: 'M10 4H4v16h6M9 12h12m-5-5 5 5-5 5',
  pointer: 'M4 3l16 9-7 1-3 7Z',
  rectangle: 'M5 5h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Z',
  lasso: 'M8 16C-1 12 3 4 12 4s14 9 4 12q-2 1-5 1M11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0M9 19q1 4 5 2',
  eraser: 'M9 20 3 14l11-11 7 7-10 10H9Zm-2-10 7 7m-4 3h11',
  edit: 'M4 16 16 4l4 4L8 20l-5 1zM13 7l4 4',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  markIn: 'M10 3H5v18h5M21 12H9m5-5-5 5 5 5',
  markOut: 'M14 3h5v18h-5M3 12h12m-5-5 5 5-5 5',
  clearRange: 'M7 4H3v16h4M17 4h4v16h-4M9 9l6 6m0-6-6 6',
  undo: 'M9 4 3 10l6 6M3 10h11a6 6 0 0 1 6 6v3',
  redo: 'M15 4l6 6-6 6m6-6H10a6 6 0 0 0-6 6v3',
  eye: 'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hidden: 'M3 3l18 18M2 12q3-5 5-5m4-2q6-1 11 7l-3 4M2 12q7 10 14 6',
  board: 'M3 10h18v10H3z M3 10 2 5l18-3 1 5z M6 5l4 4m2-5 4 4',
  plus: 'M12 4v16M4 12h16', minus: 'M4 12h16', close: 'M6 6l12 12M6 18 18 6',
  import: 'M5 3h10l4 4v5M5 3v18h14v-3M11 15h10m-6-4-4 4 4 4',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  download: 'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
  external: 'M14 3h7v7m0-7L10 14M10 5H4v15h15v-6',
  export: 'M4 15v5h16v-5M12 15V3M7 8l5-5 5 5',
  play: 'M7 4v16l13-8Z', pause: 'M7 4h3v16H7zM15 4h3v16h-3z',
  back: 'M5 5v14M19 5 8 12l11 7Z', next: 'M19 5v14M5 5l11 7-11 7Z',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  music: 'M9 17V6l11-3v12M9 17a3 3 0 1 1-3-3h3m11 1a3 3 0 1 1-3-3h3',
  volume: 'M3 9h4l5-5v16l-5-5H3ZM16 8q4 4 0 8M19 5q7 7 0 14',
  muted: 'M3 9h4l5-5v16l-5-5H3ZM16 9l6 6m0-6-6 6',
  character: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  scene: 'M2 20 9 7l7 13ZM13 14l3-5 6 11h-6M19 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  prop: 'M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5M12 12v10',
  voice: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3',
  video: 'M3 5h13v14H3zM16 10l6-3v10l-6-3',
  image: 'M3 4h18v16H3zM4 17l5-5 4 4 3-3 5 5M16 9a1 1 0 1 0 0 .01',
  text: 'M5 8V5h14v3m-7-3v14m-4 0h8',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  masonry: 'M3 3h7v11H3zM3 18h7v3H3zM14 3h7v4h-7zM14 11h7v10h-7z',
  filter: 'M3 4h18l-7 8v7l-4 2v-9z',
  sort: 'M7 20V4L3 8m4-4 4 4m6-4v16l-4-4m4 4 4-4',
  up: 'M6 15l6-6 6 6',
  timeline: 'M3 6h7v5H3zM14 6h7v5h-7zM3 15h18v3H3zM12 3v18',
  more: 'M5 12h.2m6.7 0h.2m6.7 0h.2',
  spark: 'M10 4Q10 14 2 14Q10 14 10 22Q10 14 18 14Q10 14 10 4ZM18 2v7m-3.5-3.5h7',
  warning: 'M12 3 2 21h20ZM12 9v5m0 3v.3', check: 'M4 12l5 5L20 6', clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
};
export function Icon({ name, size = 16 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={['play','pause'].includes(name) ? 'currentColor' : 'none'}
    stroke="currentColor" strokeWidth={name === 'more' ? 3.5 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
export function Loader() {
  return <svg className="shot-loader" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"
    width="64" height="8" viewBox="0 14 32 4" fill="hsl(228, 97%, 42%)" preserveAspectRatio="none">
    {[0.8, 0.5, 0.25].map((opacity, i) =>
      <path key={opacity} opacity={opacity} transform="translate(0 0)" d={i ? 'M0 14 V18 H8 V14z' : 'M2 14 V18 H6 V14z'}>
        <animateTransform attributeName="transform" type="translate" values="0 0; 24 0; 0 0" dur="2s"
          begin={['0', '0.1s', '0.2s'][i]} repeatCount="indefinite"
          keySplines="0.2 0.2 0.4 0.8;0.2 0.2 0.4 0.8" calcMode="spline"/>
      </path>)}
  </svg>;
}

export function Button({ icon, title, children, ...props }) {
  return <button type="button" title={title} aria-label={title} {...props}>{icon && <Icon name={icon} />}{children}</button>;
}

export function Choices({ label, values, value, change, labels, disabled }) {
  return <div className="generation-choices">
    <small>{label}</small>
    <div role="group" aria-label={label}>
      {values.map(v => <Button key={v} disabled={disabled} aria-pressed={v === value}
        onClick={() => change(v)}>{labels?.[v] || v || '自动'}</Button>)}
    </div>
  </div>;
}
// 使用浏览器顶层弹出菜单，避免被素材库和时间线的滚动区域裁切。
function positionMenu(menu, { top, bottom, right }) {
  const above = top > window.innerHeight / 2;
  const width = parseFloat(menu.style.width);
  Object.assign(menu.style, {
    maxHeight: (above ? top : window.innerHeight - bottom) - 10 + 'px',
    left: Math.max(6, Math.min(right - width, window.innerWidth - width - 6)) + 'px',
    top: above ? 'auto' : bottom + 4 + 'px',
    bottom: above ? window.innerHeight - top + 4 + 'px' : 'auto',
  });
}

export function openContextMenu(e) {
  const menu = e.currentTarget.querySelector('.shot-menu');
  if (!menu) return;
  e.preventDefault();
  e.stopPropagation();
  const { clientX: x, clientY: y } = e;
  const width = parseFloat(menu.style.width);
  positionMenu(menu, { top: y, bottom: y, right: x + width <= window.innerWidth - 6 ? x + width : x });
  // macOS 在按下右键时触发 contextmenu，提前打开会在松开时被浏览器关闭。
  if (e.buttons & 2) {
    window.addEventListener('pointerup', () => {
      if (menu.isConnected) menu.showPopover();
    }, { once: true });
  } else menu.showPopover();
}

export function ActionMenu({ title, children, icon = 'more', className = 'actions', disabled, width = 116, label, closeOnClick = true }) {
  const id = useId();
  const menu = useRef(null);
  return <>
    <Button icon={icon} className={className} disabled={disabled} title={title} popoverTarget={id}
      onClick={e => positionMenu(menu.current, e.currentTarget.getBoundingClientRect())}>{label}</Button>
    <div id={id} ref={menu} popover="auto" className="shot-menu" style={{ width }} onClick={closeOnClick ? e => e.currentTarget.hidePopover() : undefined}>
      {children}
    </div>
  </>;
}

export function Thumb({ asset, onInfo, onError, loading }) {
  const [missing, setMissing] = useState(null);
  const thumb = thumbnailSource(asset, useContext(ThumbnailBoard));
  // 命中缩略图时不挂载原视频，也不把缩略图尺寸写回原素材。
  if (thumb && thumb !== missing) return <img key={thumb} src={thumb} alt={asset.name} draggable={false}
    loading={loading} onError={() => setMissing(thumb)}/>;
  const info = e => onInfo?.(asset, metadata(e.currentTarget));
  const props = { draggable: false, src: source(asset.url), onError };
  if (asset.type === 'audio') return <><Icon name="music" size={26}/><audio {...props} preload="metadata" onLoadedMetadata={info}/></>;
  return asset.type === 'video'
    ? <video {...props} muted playsInline preload="metadata" onLoadedMetadata={info} />
    : <img {...props} loading={loading} alt={asset.name} onLoad={info} />;
}
const videoSizes = {
  '16:9': ['854x480', '1280x720', '1920x1080', '2560x1440', '3840x2160'],
  '9:16': ['480x854', '720x1280', '1080x1920', '1440x2560', '2160x3840'],
  '1:1': ['480x480', '720x720', '1080x1080'],
  '4:3': ['640x480', '960x720', '1440x1080'],
  '3:4': ['480x640', '720x960', '1080x1440'],
};

export function GroupedSelect({ label, groups, value, onChange, disabled, format = v => v, placeholder, children }) {
  return <Select className="grouped-select" value={value} onValueChange={onChange} disabled={disabled}>
    <SelectLabel>{label}</SelectLabel>
    <SelectTrigger size="sm"><SelectValue placeholder={placeholder}/></SelectTrigger>
    <SelectContent className={usePortalTheme()}>
      {children}
      {Object.entries(groups).map(([name, options]) =>
        <SelectGroup key={name} aria-label={name} className="vs-select-group">
          {options.map(option => <SelectItem key={option} value={option}>{format(option)}</SelectItem>)}
        </SelectGroup>)}
    </SelectContent>
  </Select>;
}

export function Size({ label = '项目分辨率', value, onChange }) {
  const preset = Object.values(videoSizes).some(sizes => sizes.includes(value));
  const format = size => size.replace('x', ' × ');
  return <GroupedSelect label={label} groups={videoSizes} value={value} format={format} onChange={onChange}>
    {!preset && <SelectItem value={value}>{format(value)}</SelectItem>}
  </GroupedSelect>;
}

export function ImageModelSelect({ models, value, automatic, disabled, ...props }) {
  const groups = Object.groupBy(models || [], model => model.split('+')[0]);
  return <GroupedSelect {...props} groups={groups} value={value} disabled={disabled || !models?.length}>
    {automatic && <SelectItem value="">{automatic}</SelectItem>}
    {value && !models?.includes(value) && <SelectItem value={value}>{value}</SelectItem>}
  </GroupedSelect>;
}

// 分组菜单挂在页面根节点，原生 showModal 会阻止菜单接收点击和键盘焦点。
export function SelectDialog({ title, actions, close, children, className = '', busy }) {
  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
    <DialogContent className={'vs-app vs-select-dialog ' + usePortalTheme() + ' ' + className} showCloseButton={false} bottomStickOnMobile={false}>
      <div className="bar">
        <DialogTitle>{title}</DialogTitle>
        {actions}
        <Button title="关闭" icon="close" disabled={busy} onClick={close}/>
      </div>
      {children}
    </DialogContent>
  </Dialog>;
}
export function Modal({ title, actions, close, children, className }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog className={className} ref={dialog} onCancel={e => { e.preventDefault(); e.stopPropagation(); close(); }}>
    <div className="bar"><strong>{title}</strong>{actions}<Button title="关闭" icon="close" onClick={close} /></div>
    {children}
  </dialog>;
}
