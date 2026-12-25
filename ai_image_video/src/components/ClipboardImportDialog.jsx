import { useState } from 'react';
import useUI from '../hooks/useUI';
import { configureEntry, referenceNames } from '../utils/clipboard';
import { MODES, getModelOptions, ratiosFor, resolutionsFor } from '../utils/providers';

function Parameter({ label, value, options, onChange, disabled }) {
  return (
    <label style={{ display: 'grid', gap: 3, fontSize: 12 }}>
      {label}
      <select disabled={disabled} value={value} onChange={e => onChange(e.target.value)}
        style={{ background: 'Canvas', color: 'CanvasText', border: '1px solid #8886', borderRadius: 5, padding: 5, maxWidth: '100%' }}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export default function ClipboardImportDialog({ draft, modelsByMode, initialFiles, accept, busy, submitError, batchDisabled, onClose, onParse, onApply, onBatch }) {
  const [input, setInput] = useState(draft.text || '');
  const [excluded, setExcluded] = useState(() => new Set());
  const [edits, setEdits] = useState(new Map());
  const [uploads, setUploads] = useState(new Map());
  const UI = useUI();
  if (!UI) return null;
  const { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, Button, Textarea } = UI;
  const { entries, structured, error } = draft;
  const rows = entries?.map(original => {
    const entry = edits.get(original) || original;
    const names = structured ? referenceNames(entry.prompt) : [];
    const needsImages = entry.mode === 'image_to_image';
    const slots = names.length ? names : needsImages ? [original] : [];
    const filesFor = key => uploads.get(key) ?? (key === original ? initialFiles : []);
    const files = slots.flatMap(filesFor);
    const missing = slots.some(key => !filesFor(key).length) || files.some(item => !item.file || item.file.uploadError || item.file.uploading);
    const update = patch => {
      const next = { ...entry, ...patch };
      setEdits(new Map(edits).set(original, configureEntry(next, next.mode, modelsByMode[next.mode])));
    };
    const prompt = entry.prompt.replace(/\{([^{}\r\n]+)\}/g, (match, name) =>
      names.length ? name.trim() + '（参考图' + (names.indexOf(name.trim()) + 1) + '）' : match);
    const task = structured ? { ...entry, prompt, files } : entry;
    return { entry, original, slots, names, filesFor, update, task, blocked: structured && (!entry.model || missing) };
  }) ?? [];
  const checked = rows.filter(row => !excluded.has(row.original));
  const selected = checked.map(row => row.task);
  const blocked = checked.some(row => row.blocked);
  const allSelected = selected.length === entries?.length;

  const toggleEntry = (entry) => {
    const next = new Set(excluded);
    if (next.has(entry)) next.delete(entry);
    else next.add(entry);
    setExcluded(next);
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <DialogContent style={{ maxWidth: structured ? 760 : 520, maxHeight: '90vh', overflowY: 'auto' }}>
        <DialogHeader><DialogTitle>剪贴板导入</DialogTitle></DialogHeader>
        {entries ? (
          <>
            <div style={styles.toolbar}>
              <span style={{ ...styles.hint, marginRight: 'auto' }}>已选 {selected.length} / {entries.length} 条</span>
              <Button size="sm" variant="outline" onClick={() => setExcluded(new Set(allSelected ? entries : []))}>
                {allSelected ? '取消全选' : '全选'}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setExcluded(new Set(checked.map(row => row.original)))}>反选</Button>
            </div>
            <p style={styles.hint}>{structured ? '按条调整参数。同名参考图共用，含占位符的条目固定为图生图。' : '勾选要批量生成的条目，未指定的参数沿用当前表单。'}</p>
            <div style={{ ...styles.preview, pointerEvents: busy ? 'none' : undefined }}>
              {rows.map(({ entry, original, slots, names, filesFor, update, task, blocked }, index) => (
                <div key={index} style={styles.row}>
                  <label style={styles.choice}>
                    <input type="checkbox" checked={!excluded.has(original)} onChange={() => toggleEntry(original)} />
                    <span style={styles.details}>
                      <strong>#{index + 1} {entry.title}</strong>
                      {entry.group && <span style={styles.hint}>分组 · {entry.group}</span>}
                      <span style={styles.prompt}>{entry.prompt}</span>
                    </span>
                  </label>
                  <Button size="sm" variant="ghost" disabled={blocked || busy} onClick={() => onApply(task)}>填入表单</Button>
                  {structured && <div style={styles.parameters}>
                    <Parameter label="模式" value={entry.mode} disabled={!!names.length}
                      options={MODES.map(m => ({ value: m.id, label: m.label }))} onChange={mode => update({ mode })} />
                    <Parameter label="模型" value={entry.model} options={getModelOptions(modelsByMode[entry.mode])}
                      onChange={model => update({ model })} />
                    <Parameter label="比例" value={entry.ratio} options={ratiosFor(entry.provider, entry.mode)}
                      onChange={ratio => update({ ratio })} />
                    <Parameter label="分辨率" value={entry.resolution} options={resolutionsFor(entry.model)}
                      onChange={resolution => update({ resolution })} />
                    {['openai', 'gemini'].includes(entry.provider) && <Parameter label="数量" value={entry.n}
                      options={Array.from({ length: 11 }, (_, value) => ({ value, label: value || '默认' }))}
                      onChange={n => update({ n: Number(n) })} />}
                    {!entry.model && <span role="alert">请在设置中启用对应模型</span>}
                  </div>}
                  {slots.map((key, i) => (
                    <div key={i} style={{ flex: '1 1 145px', minWidth: 0 }}>
                      <div style={styles.hint}>{names.length ? '参考图' + (i + 1) + ' · ' + key : '参考图（1–4 张）'}{!filesFor(key).length && ' · 必传'}</div>
                      <UI.FileUpload value={filesFor(key)} accept={accept} maxFiles={names.length ? 1 : 4}
                        autoUpload={false} maxSize={20 * 1024 * 1024} placeholder="点击上传参考图"
                        onChange={files => setUploads(prev => new Map(prev).set(key, files))} />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <p style={styles.hint}>请在下方粘贴文本或 JSON，支持多行、单个对象和数组。</p>
            <Textarea autoFocus aria-label="粘贴内容" rows={6} value={input}
              placeholder={'{"mode":"text_to_image","title":"日落","group":"海边","prompt":"海边日落","ratio":"16:9"}'}
              onChange={e => setInput(e.target.value)} />
            {error && <div role="alert" style={{ fontSize: 13 }}>{error}</div>}
          </>
        )}
        {submitError && <div role="alert">{submitError}</div>}
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>取消</Button>
          {!entries ? (
            <Button onClick={() => onParse(input)}>识别并导入</Button>
          ) : (
            <>
              {!structured && <Button variant="outline" disabled={!selected.length} onClick={() => onApply({
                prompt: selected.map(entry => entry.prompt).join('\n'),
              })}>合并为单条</Button>}
              <Button onClick={() => onBatch(selected)} disabled={busy || blocked || batchDisabled || !selected.length}>
                {busy ? '准备中…' : blocked ? '请补齐参考图或模型' : batchDisabled ? '缺少生成条件' : '批量生成 ' + selected.length + ' 个任务'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const styles = {
  hint: { margin: 0, fontSize: 12, opacity: 0.75, lineHeight: 1.6 },
  preview: { maxHeight: '55vh', overflowY: 'auto' },
  toolbar: { display: 'flex', alignItems: 'center', gap: 8 },
  parameters: { display: 'flex', flexWrap: 'wrap', gap: 8, flexBasis: '100%' },
  row: { paddingBottom: 12, flexWrap: 'wrap', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid #8884' },
  choice: { display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, padding: '10px 0', cursor: 'pointer' },
  details: { display: 'flex', flexDirection: 'column', minWidth: 0, gap: 4, fontSize: 13, overflowWrap: 'anywhere' },
  prompt: { maxHeight: 76, overflowY: 'auto', whiteSpace: 'pre-wrap' },
};
