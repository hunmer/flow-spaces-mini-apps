// 参考图管理：FileUpload 本地上传（server 落盘）+ 手动公网 URL + 用途标记 + 一键转公网
//
// 条目结构（由父组件持有）：
//   { id, kind: 'local' | 'url', name, path(本机路径), httpPath, preview(缩略), publicUrl, use: 'image'|'sref'|'edit' }
// kind:'url' 条目无 File 对象，publicUrl 直接取用户输入，可参与历史序列化恢复。
import { USE_OPTIONS } from '../utils/params';
import { uploadToPublic, localRefPath } from '../utils/upload';

const {
  FileUpload, Input, Button, Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
  Badge, Link2, ImagePlus, X, Loader2, Trash2,
} = window.AgentSpacesUI;

const uid = (p) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export default function ReferenceImages({
  references, onChange, disabled, workflowId, onNeedWorkflow,
}) {
  const AS = window.AgentSpaces;
  const [urlInput, setUrlInput] = React.useState('');
  const [uploading, setUploading] = React.useState(false);
  const [convertingIds, setConvertingIds] = React.useState(() => []);
  const [convertingAll, setConvertingAll] = React.useState(false);
  const [error, setError] = React.useState('');

  const localItems = references.filter((r) => r.kind === 'local');
  const pendingCount = localItems.filter((r) => !r.publicUrl && (r.path || r.httpPath)).length;

  // FileUpload onChange：按 id diff 合并（WrappedFileUpload 会 mutate 同一 file 并重复回调）
  function handleFilesChange(files) {
    const list = Array.isArray(files) ? files : [];
    const byId = new Map(list.map((f) => [f.id, f]));
    const kept = references.filter((r) => r.kind !== 'local' || byId.has(r.id));
    const existing = new Set(kept.map((r) => r.id));
    for (const f of list) {
      if (existing.has(f.id)) {
        const idx = kept.findIndex((r) => r.id === f.id);
        kept[idx] = {
          ...kept[idx],
          file: f.file || kept[idx].file,
          name: f.file?.name || kept[idx].name,
          path: localRefPath(f.file) || kept[idx].path,
          httpPath: f.file?.uploadedHttpPath || f.file?.httpPath || kept[idx].httpPath,
          preview: f.preview || kept[idx].preview,
        };
      } else {
        kept.push({
          id: f.id,
          kind: 'local',
          file: f.file,
          name: f.file?.name || '参考图',
          path: localRefPath(f.file),
          httpPath: f.file?.uploadedHttpPath || f.file?.httpPath || '',
          preview: f.preview || '',
          publicUrl: '',
          use: 'image',
        });
      }
    }
    onChange(kept);
  }

  function addUrl() {
    const v = urlInput.trim();
    if (!v) return;
    if (!/^https?:\/\//i.test(v)) {
      setError('请输入 http(s):// 开头的图片地址');
      return;
    }
    setError('');
    onChange([...references, {
      id: uid('url'),
      kind: 'url',
      name: v.split('/').pop() || v,
      path: '',
      httpPath: v,
      preview: '',
      publicUrl: v,
      use: 'sref',
    }]);
    setUrlInput('');
  }

  function remove(id) {
    onChange(references.filter((r) => r.id !== id));
  }

  function setUse(id, use) {
    onChange(references.map((r) => (r.id === id ? { ...r, use } : r)));
  }

  // 批量 / 单条转公网：工作流输出 urls 与输入同序，按序回填 publicUrl
  async function convert(ids) {
    const targets = references.filter((r) => ids.includes(r.id) && (r.path || r.httpPath));
    if (!targets.length) return;
    if (!workflowId) {
      onNeedWorkflow?.();
      return;
    }
    const isAll = ids.length > 1;
    if (isAll) setConvertingAll(true);
    else setConvertingIds((s) => [...s, ...ids]);
    setError('');
    try {
      const urls = await uploadToPublic(AS, {
        urls: targets.map((r) => r.path || r.httpPath),
        workflowId,
      });
      const patch = new Map(targets.map((r, i) => [r.id, urls[i] || '']));
      onChange(references.map((r) => (patch.has(r.id) ? { ...r, publicUrl: patch.get(r.id) } : r)));
    } catch (e) {
      setError(e?.message || String(e));
    } finally {
      if (isAll) setConvertingAll(false);
      else setConvertingIds((s) => s.filter((x) => !ids.includes(x)));
    }
  }

  return (
    <div className="mjp-refs">
      <FileUpload
        value={localItems.filter((r) => r.file).map((r) => ({ id: r.id, file: r.file }))}
        onChange={handleFilesChange}
        onUploadStatusChange={(s) => setUploading(!!s?.uploading)}
        accept="image/*"
        multiple
      />
      <div className="mjp-refs-add">
        <Input
          placeholder="粘贴公网图片 URL 直接作为参考"
          value={urlInput}
          disabled={disabled}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addUrl(); } }}
        />
        <Button size="sm" variant="outline" disabled={disabled || !urlInput.trim()} onClick={addUrl}>
          <Link2 size={14} /> 添加 URL
        </Button>
      </div>

      <div className="mjp-refs-toolbar">
        <span className="mjp-muted">
          {uploading ? '文件上传中…'
            : `${localItems.length} 张本地图 · ${references.filter((r) => r.kind === 'url').length} 条 URL`}
        </span>
        <Button
          size="sm"
          variant="outline"
          className="mjp-convert-btn"
          disabled={disabled || uploading || convertingAll || !pendingCount}
          onClick={() => convert(localItems.filter((r) => !r.publicUrl).map((r) => r.id))}
        >
          {convertingAll ? <Loader2 size={14} className="mjp-spin" /> : <ImagePlus size={14} />}
          一键转公网{pendingCount ? `（${pendingCount}）` : ''}
        </Button>
      </div>

      {error ? <div className="mjp-error">{error}</div> : null}

      {references.length ? (
        <div className="mjp-ref-grid">
          {references.map((r) => {
            const converting = convertingIds.includes(r.id);
            return (
              <div key={r.id} className={`mjp-ref-card${converting ? ' is-busy' : ''}`}>
                <div className="mjp-ref-thumb">
                  {r.preview ? <img src={r.preview} alt={r.name} /> : <Link2 size={18} />}
                  <button
                    type="button" className="mjp-ref-remove" title="移除"
                    disabled={disabled}
                    onClick={() => remove(r.id)}
                  ><X size={12} /></button>
                </div>
                <div className="mjp-ref-meta">
                  <div className="mjp-ref-name" title={r.name}>{r.name}</div>
                  <div className="mjp-ref-status">
                    {r.kind === 'url' ? <Badge variant="secondary">URL</Badge>
                      : r.publicUrl ? <Badge className="mjp-badge-ok">公网就绪</Badge>
                        : <Badge variant="outline" className="mjp-badge-wait">待转存</Badge>}
                  </div>
                </div>
                <div className="mjp-ref-foot">
                  <Select value={r.use} disabled={disabled} onValueChange={(v) => setUse(r.id, v)}>
                    <SelectTrigger className="mjp-select" size="sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {USE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {r.kind === 'local' && !r.publicUrl ? (
                    <button
                      type="button" className="mjp-icon-btn" title="转存公网"
                      disabled={disabled || uploading || converting}
                      onClick={() => convert([r.id])}
                    >{converting ? <Loader2 size={13} className="mjp-spin" /> : <Link2 size={13} />}</button>
                  ) : r.publicUrl ? (
                    <a className="mjp-icon-btn" title="打开公网地址" href={r.publicUrl} target="_blank" rel="noreferrer">
                      <Link2 size={13} />
                    </a>
                  ) : (
                    <button type="button" className="mjp-icon-btn" title="等待上传" disabled>
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="mjp-muted mjp-refs-empty">
          上传本地图片（自动经工作流转存公网）或直接粘贴 URL；用途决定拼装方式：图片提示→前置 URL，sref→--sref，edit→--edit
        </div>
      )}
    </div>
  );
}
