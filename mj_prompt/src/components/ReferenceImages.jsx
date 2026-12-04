// 参考图条带：提示词输入框下方一行三列（Attach to prompt / Style reference / Image Prompts）
// 每列 = FileUpload 上传入口 + 缩略图行；悬停缩略图用宿主 HoverCard 弹出（参考强度等选项）。
//
// 条目结构（由父组件持有）：
//   { id, kind: 'local' | 'url', name, path(本机路径), httpPath, preview(缩略), publicUrl, use: 'image'|'sref'|'edit' }
// kind:'url' 条目无 File 对象，publicUrl 直接取用户输入，可参与历史序列化恢复。
import { uploadToPublic, localRefPath, usableRefPath } from '../utils/upload';
import { svAllowedIn } from '../utils/params.js';

const {
  FileUpload, Input, Button, Badge, Slider, Link2, X, Loader2, Copy, Check,
  HoverCard, HoverCardTrigger, HoverCardContent,
} = window.AgentSpacesUI;

const uid = (p) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

// 三列定义：use 决定条目归属；strength 控制点击缩略图 popover 里的全局参数
const COLUMNS = [
  { use: 'edit', title: 'Attach to prompt', cn: '编辑/角色一致性', param: '--edit', max: 4, strength: 'none' },
  { use: 'sref', title: 'Style reference', cn: '风格参考', param: '--sref · --sw/--sv', max: 8, strength: 'sref' },
  { use: 'image', title: 'Image Prompts', cn: '图片提示', param: '前置 URL · --iw', max: 8, strength: 'iw' },
];

export default function ReferenceStrip({
  references, onChange, disabled, workflowId, onNeedWorkflow, form, update,
}) {
  const AS = window.AgentSpaces;
  const [convertingIds, setConvertingIds] = React.useState(() => []);
  const [convertingAll, setConvertingAll] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [urlOpenFor, setUrlOpenFor] = React.useState(null); // 展开手动 URL 输入的列 use
  const [urlInput, setUrlInput] = React.useState('');
  const [copied, setCopied] = React.useState(false);

  const pendingCount = references.filter((r) => r.kind === 'local' && !r.publicUrl && (r.path || r.httpPath)).length;

  // FileUpload 受控：value 传该列条目（file 引用不变，uploadedPath 等 meta 挂在 File 对象上跨渲染持久）；
  // 内置 FileCard 列表用 CSS 隐藏（mjp-fu-shell），只留 dropzone 作为添加入口
  function colFiles(use) {
    return references
      .filter((r) => r.kind === 'local' && r.use === use && r.file)
      .map((r) => ({ id: r.id, file: r.file, preview: r.preview || undefined }));
  }

  function columnFilesChange(use, files) {
    const list = Array.isArray(files) ? files : [];
    const next = [...references];
    // 调试输出：定位「在 sref 列上传却进 edit 列」的串列来源
    console.log('[mj-prompt] refs.onChange', use, JSON.stringify({
      got: list.map((f) => ({ id: f.id, name: f.file?.name || '', kind: f.file?.constructor?.name })),
      refs: next.map((r) => ({ id: r.id, use: r.use, name: r.name })),
    }));
    for (const f of list) {
      // 防御：id 匹配必须同列，跨列同 id 绝不误更新（更新分支不改 use，串列即由此来）
      const idx = next.findIndex((r) => r.id === f.id && r.use === use);
      // 防御：同一 File 引用已在本列（FileUpload 换 id 重报）不重复 push
      const dup = idx < 0 && f.file && next.some((r) => r.use === use && r.file === f.file);
      if (idx >= 0) {
        next[idx] = {
          ...next[idx],
          file: f.file || next[idx].file,
          name: f.file?.name || next[idx].name,
          path: localRefPath(f.file) || next[idx].path,
          httpPath: f.file?.uploadedHttpPath || f.file?.httpPath || next[idx].httpPath,
          preview: f.preview || next[idx].preview,
        };
      } else if (!dup && next.filter((r) => r.use === use).length < (COLUMNS.find((c) => c.use === use)?.max || 8)) {
        next.push({
          id: f.id, kind: 'local', file: f.file,
          name: f.file?.name || '参考图',
          path: localRefPath(f.file),
          httpPath: f.file?.uploadedHttpPath || f.file?.httpPath || '',
          preview: f.preview || '', publicUrl: '', use,
        });
      }
    }
    if (list.length) onChange(next);
  }

  function addUrl(use) {
    const v = urlInput.trim();
    if (!v) return;
    if (!/^https?:\/\//i.test(v)) { setError('请输入 http(s):// 开头的图片地址'); return; }
    setError('');
    onChange([...references, {
      id: uid('url'), kind: 'url', name: v.split('/').pop() || v,
      path: '', httpPath: v, preview: '', publicUrl: v, use,
    }]);
    setUrlInput('');
    setUrlOpenFor(null);
  }

  function remove(id) {
    onChange(references.filter((r) => r.id !== id));
  }

  // 转公网：工作流输出 urls 与输入同序，按序回填 publicUrl（单条 / 全部）
  async function convert(ids, opts = {}) {
    const urlOf = (r) => usableRefPath(r.path) || usableRefPath(r.httpPath);
    const targets = references.filter((r) => ids.includes(r.id) && urlOf(r) && !r.file?.uploading);
    const skipped = references.filter((r) => ids.includes(r.id) && (!urlOf(r) || r.file?.uploading));
    const inputUrls = targets.map((r) => urlOf(r));
    console.log('[mj-prompt] 转公网开始', {
      自动: !!opts.auto,
      选中: ids.length,
      可转存: targets.length,
      跳过: skipped.map((r) => ({ id: r.id, name: r.name, kind: r.kind, path: r.path, httpPath: r.httpPath, 上传中: !!r.file?.uploading })),
      送入工作流: targets.map((r) => ({ id: r.id, url: urlOf(r) })),
      工作流: workflowId || '(未配置)',
    });
    if (!targets.length) {
      setError(skipped.filter((r) => r.file?.uploading).length
        ? '文件还在上传到服务器，请稍候再试'
        : skipped.length
          ? '所选图片没有可用的服务器路径（上传未完成或已失效），请删除后重新上传'
          : '没有需要转存的参考图');
      return;
    }
    if (!workflowId) {
      if (opts.auto) setError('未配置转存工作流，请在右上角设置中选择');
      else onNeedWorkflow?.();
      return;
    }
    const isAll = ids.length > 1;
    if (isAll) setConvertingAll(true);
    else setConvertingIds((s) => [...s, ...ids]);
    setError('');
    try {
      const urls = await uploadToPublic(AS, { urls: inputUrls, workflowId });
      console.log('[mj-prompt] 转公网结果', { 输入数: targets.length, 返回URLs: urls });
      const patch = new Map(targets.map((r, i) => [r.id, urls[i] || '']));
      onChange(references.map((r) => (patch.has(r.id) ? { ...r, publicUrl: patch.get(r.id) } : r)));
    } catch (e) {
      console.error('[mj-prompt] 转公网失败', {
        送入工作流: inputUrls,
        error: e,
      });
      setError(e?.message || String(e));
    } finally {
      if (isAll) setConvertingAll(false);
      else setConvertingIds((s) => s.filter((x) => !ids.includes(x)));
    }
  }

  // 自动转公网：上传到 server 完成（或草稿恢复）即自动发起，无需用户点「转公网」
  const autoTried = React.useRef(new Set());
  React.useEffect(() => {
    const ready = references.filter((r) => r.kind === 'local' && !r.publicUrl
      && !convertingIds.includes(r.id) && !r.file?.uploading
      && (usableRefPath(r.path) || usableRefPath(r.httpPath))
      && !autoTried.current.has(r.id));
    if (!ready.length) return;
    ready.forEach((r) => autoTried.current.add(r.id));
    convert(ready.map((r) => r.id), { auto: true }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [references]);

  async function copyUrl(url) {
    try { await AS.copyText(url); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* noop */ }
  }

  return (
    <div className="mjp-refstrip">
      {COLUMNS.map((col) => {
        const items = references.filter((r) => r.use === col.use);
        return (
          <div key={col.use} className="mjp-refcol">
            <div className="mjp-refcol-head">
              <span className="mjp-refcol-title" title={col.param}>{col.title}</span>
              <button type="button" className="mjp-refcol-url" title="添加公网 URL"
                disabled={disabled} onClick={() => { setUrlOpenFor(urlOpenFor === col.use ? null : col.use); setUrlInput(''); }}>
                <Link2 size={12} /> URL
              </button>
            </div>
            {urlOpenFor === col.use && (
              <div className="mjp-refcol-urlrow">
                <Input autoFocus placeholder="https://… 图片地址，回车添加" value={urlInput} disabled={disabled}
                  onChange={(e) => setUrlInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addUrl(col.use); } }} />
                <Button size="sm" variant="outline" disabled={disabled || !urlInput.trim()} onClick={() => addUrl(col.use)}>添加</Button>
              </div>
            )}
            <div className="mjp-refthumbs">
              {items.map((r) => {
                const converting = convertingIds.includes(r.id);
                // thumbHttpPath=服务端生成的缩略图（省流量）；httpPath/publicUrl 持久 URL 兜底；
                // preview 是宿主 blob URL（上传完成后可能被 revoke 导致裂图），仅最后兜底
                const thumbSrc = r.thumbHttpPath || (r.kind === 'url' ? (r.publicUrl || r.httpPath) : (r.httpPath || r.publicUrl || r.preview));
                return (
                  <HoverCard key={r.id} openDelay={120} closeDelay={150}>
                    <HoverCardTrigger
                      render={(
                        <button type="button"
                          className={`mjp-refthumb${converting ? ' is-busy' : ''}`}
                          title={r.name} disabled={disabled}
                        />
                      )}
                    >
                      {thumbSrc ? <img src={thumbSrc} alt={r.name} loading="lazy" /> : <Link2 size={15} />}
                      <span className={`mjp-refdot${converting ? ' is-busy' : r.publicUrl ? ' is-ok' : ' is-wait'}`}>
                        {converting ? <Loader2 size={9} className="mjp-spin" /> : null}
                      </span>
                    </HoverCardTrigger>
                    <HoverCardContent side="top" align="center" className="mjp-refpop">
                      <div className="mjp-refpop-head">
                        <div className="mjp-refpop-preview">
                          {thumbSrc ? <img src={thumbSrc} alt={r.name} /> : <Link2 size={22} />}
                        </div>
                        <div className="mjp-refpop-meta">
                          <div className="mjp-refpop-name" title={r.name}>{r.name}</div>
                          {r.kind === 'url' ? <Badge variant="secondary">URL</Badge>
                            : r.publicUrl ? <Badge className="mjp-badge-ok">公网就绪</Badge>
                              : <Badge variant="outline" className="mjp-badge-wait">待转存</Badge>}
                        </div>
                      </div>

                      {(() => {
                        const col = COLUMNS.find((c) => c.use === r.use);
                        if (col?.strength === 'iw') {
                          return (
                            <div className="mjp-refpop-row">
                              <div className="mjp-refpop-label">图片提示权重 --iw<span className="mjp-muted">（全局，0–3）</span></div>
                              <div className="mjp-refpop-ctrl">
                                <Slider value={Number(form?.iw ?? 1) || 1} min={0} max={3} step={0.1}
                                  onValueChange={(v) => update({ iw: String(Array.isArray(v) ? v[0] : v) })} />
                                <span className="mjp-refpop-val">{form?.iw || 1}</span>
                              </div>
                            </div>
                          );
                        }
                        if (col?.strength === 'sref') {
                          const svAllowed = svAllowedIn(form?.version);
                          const svHint = svAllowed.length === 1 ? `仅 ${svAllowed[0]}` : `${svAllowed[0]}–${svAllowed[svAllowed.length - 1]}`;
                          return (
                            <React.Fragment>
                              <div className="mjp-refpop-row">
                                <div className="mjp-refpop-label">风格权重 --sw<span className="mjp-muted">（全局，0–1000）</span></div>
                                <div className="mjp-refpop-ctrl">
                                  <Slider value={Number(form?.sw ?? 100) || 100} min={0} max={1000} step={10}
                                    onValueChange={(v) => update({ sw: String(Array.isArray(v) ? v[0] : v) })} />
                                  <span className="mjp-refpop-val">{form?.sw || 100}</span>
                                </div>
                              </div>
                              <div className="mjp-refpop-row">
                                <div className="mjp-refpop-label">风格算法 --sv<span className="mjp-muted">（{svHint}）</span></div>
                                <div className="mjp-refpop-chips">
                                  {[1, 2, 3, 4, 5, 6].map((n) => (
                                    <button key={n} type="button" disabled={!svAllowed.includes(n)}
                                      className={`mjp-chip${String(form?.sv ?? 4) === String(n) ? ' is-on' : ''}`}
                                      onClick={() => update({ sv: String(n) })}>{n}</button>
                                  ))}
                                </div>
                              </div>
                            </React.Fragment>
                          );
                        }
                        return <div className="mjp-refpop-row"><span className="mjp-muted">Edit Model 最多 4 张，无权重参数</span></div>;
                      })()}

                      <div className="mjp-refpop-actions">
                        {r.kind === 'local' && !r.publicUrl && (
                          <button type="button" className="mjp-refpop-act" disabled={disabled || uploading || convertingIds.includes(r.id)}
                            onClick={() => convert([r.id])}>
                            {convertingIds.includes(r.id) ? <Loader2 size={12} className="mjp-spin" /> : <Link2 size={12} />} 转公网
                          </button>
                        )}
                        {r.publicUrl && (
                          <button type="button" className="mjp-refpop-act" onClick={() => copyUrl(r.publicUrl)}>
                            {copied ? <Check size={12} /> : <Copy size={12} />} 复制 URL
                          </button>
                        )}
                        <button type="button" className="mjp-refpop-act is-danger" disabled={disabled} onClick={() => remove(r.id)}>
                          <X size={12} /> 删除
                        </button>
                      </div>
                    </HoverCardContent>
                  </HoverCard>
                );
              })}
              <div className="mjp-refdrop">
                <FileUpload
                  value={colFiles(col.use)}
                  autoUpload
                  className="mjp-fu-shell"
                  onChange={(files) => columnFilesChange(col.use, files)}
                  onUploadStatusChange={(s) => setUploading(!!s?.uploading)}
                  accept="image/*" multiple disabled={disabled}
                  placeholder={`拖拽 / 点击上传${col.use === 'edit' ? `（≤${col.max} 张）` : ''}`}
                />
              </div>
            </div>
            <div className="mjp-refcol-foot">
              <span className="mjp-muted">{items.length}/{col.max} · {col.cn}</span>
              {col.use === 'edit' && pendingCount > 0 && (
                <button type="button" className="mjp-refcol-convert" disabled={disabled || uploading || convertingAll}
                  onClick={() => convert(references.filter((r) => r.kind === 'local' && !r.publicUrl).map((r) => r.id))}>
                  {convertingAll ? <Loader2 size={11} className="mjp-spin" /> : null} 转公网（{pendingCount}）
                </button>
              )}
            </div>
          </div>
        );
      })}

      {uploading ? <div className="mjp-refstrip-uploading">文件上传中…</div> : null}
      {error ? <div className="mjp-refstrip-error">{error}</div> : null}

    </div>
  );
}
