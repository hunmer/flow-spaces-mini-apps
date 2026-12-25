import { useEffect, useState } from 'react';
import { DEFAULT_MODELS, MODES } from '../utils/providers';
import useUI from '../hooks/useUI';

export default function SettingsDialog({ modelsByMode, refreshModels, modelError, open, onOpenChange, visibleModels, onModelsChange, creatorName, onCreatorChange }) {
  const UI = useUI();
  const firstVisit = !creatorName;
  const [name, setName] = useState(creatorName);
  const [notify, setNotify] = useState(false);
  const [models, setModels] = useState(visibleModels);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || firstVisit) return;
    let active = true;
    setSearch('');
    setRefreshing(true);
    refreshModels().finally(() => { if (active) setRefreshing(false); });
    return () => { active = false; };
  }, [open, firstVisit, refreshModels]);

  useEffect(() => {
    if (!open) return;
    setError('');
    setName(creatorName);
    if (firstVisit) return;
    setNotify(!!window.AgentSpaces?.getUserSetting?.('notification', 'enabled', false));
  }, [open, creatorName, firstVisit]);

  useEffect(() => { setModels(visibleModels); }, [open, visibleModels]);

  if (!UI) return null;

  const {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
    Button, Input, Label, Switch,
  } = UI;

  const options = [...new Set(Object.values(modelsByMode || {}).flat())];
  const defaults = DEFAULT_MODELS.filter(id => options.includes(id));
  const filtered = options.filter(id => id.toLowerCase().includes(search.trim().toLowerCase()));
  const disabled = saving || !name.trim() || (!firstVisit && (refreshing || !models.length || !!modelError));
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

        <style>{`
          .ai-image-settings-body {
            position: relative;
            display: flex;
            flex-direction: column;
            min-height: 0;
          }
          .ai-image-settings-models { min-height: 0; }
          .ai-image-settings-options {
            position: relative;
            overflow-y: auto;
            overscroll-behavior: contain;
            max-height: 36dvh;
          }
          @media (max-height: 600px) {
            .ai-image-settings-body { display: block; overflow-y: auto; overscroll-behavior: contain; }
            .ai-image-settings-options { max-height: none; overflow: visible; }
          }
        `}</style>
        <div className="ai-image-settings-body">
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
                <Label style={styles.label}>任务结束时发送桌面通知</Label>
                <Switch aria-label="桌面通知" checked={notify} onCheckedChange={setNotify} />
              </div>

              <p style={styles.hint}>同组任务全部结束后只通知一次，汇总成功和失败张数。未分组任务逐张通知。</p>

              <div className="ai-image-settings-models" style={styles.section}>
                <div style={styles.switchRow}>
                  <Label style={styles.label}>展示模型（已选 {models.length}，至少选择一个）</Label>
                  <Button type="button" variant="ghost" size="sm"
                    disabled={saving || refreshing || !!modelError || !defaults.length}
                    onClick={() => { setSearch(''); setModels(defaults); }}>
                    恢复默认
                  </Button>
                </div>
                {modelError && <div role="alert">{modelError} <Button variant="ghost" onClick={refreshModels}>重试</Button></div>}
                <Input aria-label="搜索模型" placeholder="搜索插件或模型" value={search} onChange={e => setSearch(e.target.value)} />
                <div className="ai-image-settings-options">
                  {refreshing ? <p>正在读取工作流模型…</p> : filtered.map(value => (
                    <div key={value} style={styles.modelRow}>
                      <span>{value}
                        <small style={styles.hint}> {MODES.filter(m => modelsByMode[m.id].includes(value)).map(m => m.label).join(' / ')}</small>
                      </span>
                      <Switch
                        aria-label={value}
                        checked={models.includes(value)}
                        onCheckedChange={(checked) => setModels((prev) =>
                          checked ? [...prev, value] : prev.filter((id) => id !== value)
                        )}
                      />
                    </div>
                  ))}
                  {!refreshing && !modelError && !filtered.length && <p>没有匹配的模型</p>}
                </div>
              </div>
            </>
          )}
          {error && <div role="alert">{error}</div>}
        </div>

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
    maxHeight: 'min(90dvh, calc(100dvh - 56px))',
    overflow: 'hidden',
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
    position: 'relative',
    padding: '5px 0',
    display: 'flex',
    justifyContent: 'space-between',
    overflowWrap: 'anywhere',
    gap: '8px',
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

