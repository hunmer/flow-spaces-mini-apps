import { useEffect, useState } from 'react';
import { ALL_MODELS } from '../utils/providers';
import useUI from '../hooks/useUI';
import { readUploadSettings } from '../utils/upload';

const PROVIDER_OPTIONS = [
  { id: 'tencent', label: '腾讯云 COS', description: '默认选项，适合已有 COS 配置的本地转存' },
  { id: 'aliyun', label: '阿里云 OSS', description: '适合阿里云工作流统一走 OSS' },
];

export default function UploadSettingsDialog({ open, onOpenChange, visibleModels, onModelsChange, creatorName, onCreatorChange }) {
  const UI = useUI();
  const firstVisit = !creatorName;
  const [name, setName] = useState(creatorName);
  const [provider, setProvider] = useState('tencent');
  const [autoUpload, setAutoUpload] = useState(true);
  const [notify, setNotify] = useState(false);
  const [models, setModels] = useState(visibleModels);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setError('');
    setName(creatorName);
    if (firstVisit) return;
    setLoading(true);
    setNotify(!!window.AgentSpaces?.getUserSetting?.('notification', 'enabled', false));
    setModels(visibleModels);
    readUploadSettings().then((settings) => {
      if (!active) return;
      setLoading(false);
      setProvider(settings.provider || 'tencent');
      setAutoUpload(settings.autoUpload !== false);
    });
    return () => { active = false; };
  }, [open, visibleModels, creatorName, firstVisit]);

  if (!UI) return null;

  const {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
    Button, Input, Label, Switch,
  } = UI;

  const disabled = saving || !name.trim() || (!firstVisit && (loading || !models.length));
  const handleSave = async () => {
    if (disabled) return;
    setSaving(true);
    try {
      const host = window.AgentSpaces;
      if (!firstVisit) {
        await window.AgentSpacesUI.writeConfigJson('upload-settings.json', { provider, autoUpload });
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
            <div style={styles.section}>
              <Label style={styles.label}>云存储</Label>
              <div style={styles.providerGrid}>
                {PROVIDER_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    disabled={loading}
                    onClick={() => setProvider(option.id)}
                    style={{
                      ...styles.providerButton,
                      ...(provider === option.id ? styles.providerButtonActive : null),
                    }}
                  >
                    <span style={styles.providerName}>{option.label}</span>
                    <span style={styles.providerDesc}>{option.description}</span>
                  </button>
                ))}
              </div>
            </div>

            <div style={styles.switchRow}>
              <div>
                <Label style={styles.label}>提交时自动上传本地文件</Label>
                <p style={styles.hint}>开启后会先转存到公网 URL，再调用需要 URL 输入的生成工具。</p>
              </div>
              <Switch aria-label="自动上传" isDisabled={loading} checked={autoUpload} onCheckedChange={setAutoUpload} />
            </div>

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
  providerGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '8px',
  },
  providerButton: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    padding: '12px',
    borderRadius: '8px',
    border: '1px solid #d1d5db',
    backgroundColor: 'transparent',
    textAlign: 'left',
    cursor: 'pointer',
  },
  providerButtonActive: {
    borderColor: '#2563eb',
    backgroundColor: '#eff6ff',
  },
  providerName: {
    fontSize: '13px',
    fontWeight: 600,
    color: '#111827',
  },
  providerDesc: {
    fontSize: '11px',
    lineHeight: 1.5,
    color: '#6b7280',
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

