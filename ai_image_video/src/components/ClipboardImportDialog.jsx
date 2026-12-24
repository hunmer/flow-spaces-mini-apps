import { useState } from 'react';
import useUI from '../hooks/useUI';

export default function ClipboardImportDialog({ draft, batchDisabled, onClose, onParse, onApply, onBatch }) {
  const [input, setInput] = useState(draft.text || '');
  const UI = useUI();
  if (!UI) return null;
  const { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, Button, Textarea } = UI;
  const { entries, structured, error } = draft;

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent style={{ maxWidth: 520, maxHeight: '90vh', overflowY: 'auto' }}>
        <DialogHeader><DialogTitle>剪贴板导入</DialogTitle></DialogHeader>
        {entries ? (
          <>
            <p style={styles.hint}>
              共 {entries.length} 条。点击一条填入表单，或批量提交。未指定的参数沿用当前表单。
            </p>
            <div style={styles.preview}>
              {entries.map((entry, index) => (
                <button type="button" key={index} style={styles.row} onClick={() => onApply(entry)}>
                  <strong>#{index + 1} {entry.title}</strong>
                  <span style={styles.prompt}>{entry.prompt}</span>
                  {structured && <span style={styles.hint}>
                    {[entry.model, entry.ratio, entry.resolution, entry.n != null && '数量 ' + entry.n].filter(Boolean).join(' · ')}
                  </span>}
                </button>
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
              {!structured && <Button variant="outline" onClick={() => onApply({
                prompt: entries.map(entry => entry.prompt).join('\n'),
              })}>合并为单条</Button>}
              <Button onClick={() => onBatch(entries)} disabled={batchDisabled}>
                {batchDisabled ? '缺少生成条件' : '批量生成 ' + entries.length + ' 个任务'}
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
  row: {
    display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 4,
    width: '100%', padding: 10, textAlign: 'left', color: 'inherit', fontSize: 13,
    background: 'transparent', border: 0, borderBottom: '1px solid #8884', cursor: 'pointer',
  },
  prompt: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
};
