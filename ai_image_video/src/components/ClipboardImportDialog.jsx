import useUI from '../hooks/useUI';

/**
 * 剪切板多行导入确认弹窗。
 *
 * 剪切板文本按换行拆成多条提示词；多行时由用户选择：
 * - 「批量生成」：每行一个生成任务，直接用当前表单参数提交
 * - 「合并为单条」：整段文本填入提示词输入框，由用户确认后再生成
 */
export default function ClipboardImportDialog({ open, lines, batchDisabled, onClose, onBatch, onSingle }) {
  const UI = useUI();
  if (!UI || !open) return null;

  const {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
    Button, Label, ScrollArea,
  } = UI;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent style={styles.content}>
        <DialogHeader>
          <DialogTitle>剪切板导入</DialogTitle>
        </DialogHeader>

        <div style={styles.section}>
          <Label style={styles.label}>
            检测到剪切板有 {lines.length} 行文本，每行将作为一条独立提示词：
          </Label>
          <div style={styles.previewWrap}>
            <ScrollArea style={styles.preview}>
              {lines.map((line, index) => (
                <div key={index} style={styles.lineRow}>
                  <span style={styles.lineIndex}>#{index + 1}</span>
                  <span style={styles.lineText}>
                    {line.length > 80 ? `${line.slice(0, 80)}…` : line}
                  </span>
                </div>
              ))}
            </ScrollArea>
          </div>
          <p style={styles.hint}>
            「生成 {lines.length} 张图片」将使用当前表单参数（模型/尺寸/数量等）为每行各提交一个生成任务；
            「合并为单条」则把整段文本填入提示词输入框。
          </p>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button variant="outline" onClick={onSingle}>合并为单条</Button>
          <Button onClick={onBatch} disabled={batchDisabled}>
            {batchDisabled ? '缺少生成条件' : `生成 ${lines.length} 张图片`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const styles = {
  content: {
    maxWidth: '480px',
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  label: {
    fontSize: '13px',
    fontWeight: 600,
  },
  previewWrap: {
    border: '1px solid #e5e7eb',
    borderRadius: '8px',
    overflow: 'hidden',
  },
  preview: {
    height: '180px',
    padding: '8px 10px',
  },
  lineRow: {
    display: 'flex',
    gap: '8px',
    alignItems: 'baseline',
    padding: '3px 0',
    fontSize: '12px',
  },
  lineIndex: {
    flexShrink: 0,
    color: '#9ca3af',
    fontSize: '11px',
  },
  lineText: {
    color: '#111827',
    wordBreak: 'break-all',
  },
  hint: {
    margin: '6px 0 0 0',
    fontSize: '12px',
    color: '#6b7280',
    lineHeight: 1.5,
  },
};
