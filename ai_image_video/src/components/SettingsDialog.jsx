import { useEffect, useState } from 'react';
import { ALL_MODELS, isBuiltinModel } from '../utils/providers';
import useUI from '../hooks/useUI';

export default function SettingsDialog({ open, onOpenChange, visibleModels, onModelsChange, creatorName, onCreatorChange }) {
  const UI = useUI();
  const firstVisit = !creatorName;
  const [name, setName] = useState(creatorName);
  const [notify, setNotify] = useState(false);
  const [models, setModels] = useState(visibleModels);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    setName(creatorName);
    if (firstVisit) return;
    setNotify(!!window.AgentSpaces?.getUserSetting?.('notification', 'enabled', false));
    setModels(visibleModels);
  }, [open, visibleModels, creatorName, firstVisit]);

  if (!UI) return null;

  const {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
    Button, Input, Label, Switch, TagInput,
  } = UI;

  const customModels = models.filter(id => !isBuiltinModel(id));
  const disabled = saving || !name.trim() || (!firstVisit && !models.length);
  const handleSave = () => {
    if (disabled) return;
    setSaving(true);
    try {
      const host = window.AgentSpaces;
      if (!firstVisit) {
        host.setUserSetting('notification', 'enabled', notify);
        host.setUserSetting('visibleModels', models);
        onModelsChange(models);
      }
      host.setUserSetting('creatorName', name.trim());
      if (host.getUserSetting('creatorName') !== name.trim()) throw new Error('无法保存创作者名称，请检查本地存储');
      onCreatorChange(name.trim());
      onOpenChange(false);
    } catch (err) {
      setError(err?.message || '保存设置失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={next => { if (!firstVisit && !saving) onOpenChange(next); }}>
      <DialogContent showCloseButton={!firstVisit} style={styles.content}>
        <DialogHeader>
          <DialogTitle>{firstVisit ? '设置创作者名称' : '设置'}</DialogTitle>
        </DialogHeader>

        <div style={styles.section}>
          <Label style={styles.label} htmlFor="creator-name">创作者名称</Label>
          <Input id="creator-name" aria-label="创作者名称" autoFocus={firstVisit} maxLength={32}
            value={name} placeholder="请输入创作者名称" onChange={e => setName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSave();
              }
            }} />
          <p style={styles.hint}>名称保存在本机，将显示在新生成的图片卡片上。历史记录保持原署名。</p>
        </div>

        {!firstVisit && (
          <>
            <div style={styles.switchRow}>
              <Label style={styles.label}>任务完成或失败时发送桌面通知</Label>
              <Switch aria-label="桌面通知" checked={notify} onCheckedChange={setNotify} />
            </div>

            <div style={styles.section}>
              <Label style={styles.label}>展示模型（至少选择一个）</Label>
              {ALL_MODELS.map(({ value, label }) => (
                <div key={value} style={styles.modelRow}>
                  <span>{label}</span>
                  <Switch
                    aria-label={label}
                    checked={models.includes(value)}
                    isDisabled={models.length === 1 && models.includes(value)}
                    onCheckedChange={(checked) => setModels((prev) =>
                      checked ? [...prev, value] : prev.filter((id) => id !== value)
                    )}
                  />
                </div>
              ))}
            </div>
            <div style={styles.section}>
              <Label style={styles.label}>自定义模型</Label>
              <TagInput
                value={customModels}
                placeholder="输入模型 ID，按回车添加"
                addLabel="添加"
                onChange={tags => setModels(prev => [...new Set([...prev.filter(isBuiltinModel), ...tags])])}
              />
              <p style={styles.hint}>自定义模型使用 AI 图片生成与编辑服务。点击标签可修改模型 ID。</p>
            </div>
          </>
        )}
        {error && <div role="alert">{error}</div>}

        <DialogFooter>
          {!firstVisit && <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            取消
          </Button>}
          <Button onClick={handleSave} disabled={disabled}>
            {saving ? '保存中...' : '保存'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const styles = {
  content: {
    maxWidth: '460px',
    maxHeight: '90vh',
    overflowY: 'auto',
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
  modelRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontSize: '13px',
  },
  switchRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '16px',
    padding: '4px 0',
  },
  hint: {
    margin: '6px 0 0 0',
    fontSize: '12px',
    color: '#6b7280',
    lineHeight: 1.5,
  },
};

