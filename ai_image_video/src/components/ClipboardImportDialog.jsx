import { useState } from 'react';
import useUI from '../hooks/useUI';

export default function ClipboardImportDialog({ draft, batchDisabled, onClose, onParse, onApply, onBatch }) {
  const [input, setInput] = useState(draft.text || '');
  const [excluded, setExcluded] = useState(() => new Set());
  const UI = useUI();
  if (!UI) return null;
  const { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, Button, Textarea } = UI;
  const { entries, structured, error } = draft;
  const selected = entries?.filter(entry => !excluded.has(entry)) ?? [];
  const allSelected = selected.length === entries?.length;

  const toggleEntry = (entry) => {
    const next = new Set(excluded);
    if (next.has(entry)) next.delete(entry);
    else next.add(entry);
    setExcluded(next);
  };

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent style={{ maxWidth: 520, maxHeight: '90vh', overflowY: 'auto' }}>
        <DialogHeader><DialogTitle>剪贴板导入</DialogTitle></DialogHeader>
        {entries ? (
          <>
            <div style={styles.toolbar}>
              <span style={{ ...styles.hint, marginRight: 'auto' }}>已选 {selected.length} / {entries.length} 条</span>
              <Button size="sm" variant="outline" onClick={() => setExcluded(new Set(allSelected ? entries : []))}>
                {allSelected ? '取消全选' : '全选'}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setExcluded(new Set(selected))}>反选</Button>
            </div>
            <p style={styles.hint}>勾选要批量生成的条目，未指定的参数沿用当前表单。</p>
            <div style={styles.preview}>
              {entries.map((entry, index) => (
                <div key={index} style={styles.row}>
                  <label style={styles.choice}>
                    <input type="checkbox" checked={!excluded.has(entry)} onChange={() => toggleEntry(entry)} />
                    <span style={styles.details}>
                      <strong>#{index + 1} {entry.title}</strong>
                      <span style={styles.prompt}>{entry.prompt}</span>
                      {structured && <span style={styles.hint}>
                        {[entry.model, entry.ratio, entry.resolution, entry.n != null && '数量 ' + entry.n].filter(Boolean).join(' · ')}
                      </span>}
                    </span>
                  </label>
                  <Button size="sm" variant="ghost" onClick={() => onApply(entry)}>填入表单</Button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <p style={styles.hint}>请在下方粘贴文本或 JSON，支持多行、单个对象和数组。</p>
            <Textarea autoFocus aria-label="粘贴内容" rows={6} value={input}
              placeholder={'{"title":"日落","prompt":"海边日落","ratio":"16:9"}'}
              onChange={e => setInput(e.target.value)} />
            {error && <div role="alert" style={{ fontSize: 13 }}>{error}</div>}
          </>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          {!entries ? (
            <Button onClick={() => onParse(input)}>识别并导入</Button>
          ) : (
            <>
              {!structured && <Button variant="outline" disabled={!selected.length} onClick={() => onApply({
                prompt: selected.map(entry => entry.prompt).join('\n'),
              })}>合并为单条</Button>}
              <Button onClick={() => onBatch(selected)} disabled={batchDisabled || !selected.length}>
                {batchDisabled ? '缺少生成条件' : '批量生成 ' + selected.length + ' 个任务'}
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
  preview: { maxHeight: '45vh', overflowY: 'auto' },
  toolbar: { display: 'flex', alignItems: 'center', gap: 8 },
  row: { display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid #8884' },
  choice: { display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, padding: '10px 0', cursor: 'pointer' },
  details: { display: 'flex', flexDirection: 'column', minWidth: 0, gap: 4, fontSize: 13, overflowWrap: 'anywhere' },
  prompt: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
};
