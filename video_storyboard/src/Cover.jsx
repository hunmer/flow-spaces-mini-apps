import { useId, useRef, useState } from 'react';
import { Button, Icon, Modal } from './ui.jsx';
import { AssetButton } from './AssetCard.jsx';
import { coverHistory, coverPresets } from './images.js';
import { boardDirectory } from './filmstrip.js';

export function PresetLibrary({ onUse, busy, close }) {
  const id = useId();
  return <Modal title="预设库" className="preset-library" close={close}>
    <div className="tabs" role="tablist" aria-label="预设分类">
      <button className="active" role="tab" id={id} aria-selected="true" aria-controls={id + '-panel'}>封面</button>
    </div>
    <div role="tabpanel" id={id + '-panel'} aria-labelledby={id}>
      {coverPresets.map(form => <section key={form.title}>
        <div className="bar">
          <strong>{form.title}</strong>
          <small>{form.mode === 'text_to_image' ? '文生图' : '图生图'} · {form.ratio}</small>
        </div>
        <div className="preset-preview" tabIndex={0}>{form.prompt}</div>
        <div className="bar">
          <small>套用后可编辑人物、标题和场景</small>
          <Button icon="spark" className="primary" disabled={busy} onClick={() => onUse(form)}>
            {busy ? '封面处理中…' : '使用预设'}
          </Button>
        </div>
      </section>)}
    </div>
  </Modal>;
}

export function ProjectCover({ project, records, onEdit, version, changeCover, onDownload, generate, generating, uploading }) {
  const input = useRef(null);
  const [preview, setPreview] = useState(false);
  const { versions, currentId, form } = coverHistory(version, records, project);
  const src = version && window.AgentSpaces.dataFileUrl(boardDirectory(project.boardId) + '/cover.webp') + '&v=' + encodeURIComponent(version);
  const busy = !!uploading || generating;
  return <div className="project-cover">
    {src ? <div className="cover-thumb">
      <button className="cover-open" title="预览封面" aria-label="预览封面" onClick={() => setPreview(true)}>
        <img src={src} alt="视频封面"/>
      </button>
      {form && <Button className="cover-edit" icon="edit" title="编辑封面" disabled={busy} onClick={() => onEdit(form)}/>}
    </div> : <div className="cover-empty"><Icon name="image" size={24}/></div>}
    <div className="cover-actions">
      <div className="field-title">视频封面</div>
      <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp,image/avif" onChange={e => {
        const file = e.target.files[0];
        e.target.value = '';
        if (file) changeCover({ file });
      }}/>
      <div className="cover-tools" role="group" aria-label="封面操作">
        <Button className="secondary" icon="import" title="上传封面" disabled={busy} onClick={() => input.current.click()}/>
        <Button className="secondary" icon="spark" title="智能生成封面" disabled={busy} onClick={generate}/>
        <Button className="secondary" icon="download" title="下载封面" disabled={!src || uploading === 'cover'}
          onClick={() => onDownload({ type: 'image', name: project.title + '-封面', url: src })}/>
      </div>
      {(generating || uploading === 'cover') && <small role="status">{generating ? '封面生成中…' : '正在保存封面…'}</small>}
    </div>
    {!!versions.length && <div className="cover-history" role="group" aria-label="封面历史版本">
      <div className="field-title">历史版本 <small>{versions.length}</small></div>
      <div className="cover-versions">
        {versions.map((asset, i) => {
          const current = asset.id === currentId;
          const label = '封面 ' + (versions.length - i) + (current ? ' · 当前' : ' · 设为当前封面');
          return <AssetButton key={asset.id} asset={asset} side="left" aria-label={label} aria-pressed={current}
            disabled={busy} onClick={() => { if (!current) changeCover({ imageId: asset.id }); }}>
            {current && <span><Icon name="check" size={13}/></span>}
          </AssetButton>;
        })}
      </div>
    </div>}
    {preview && <Modal title="视频封面" className="cover-preview" close={() => setPreview(false)}>
      <img alt="视频封面大图" src={src}/>
    </Modal>}
  </div>;
}
