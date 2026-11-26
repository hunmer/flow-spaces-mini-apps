import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export const PresetSaveModal: React.FC = () => {
  const {
    modals,
    gridConfig,
    savePreset,
    applyPresetNow,
    openSavePresetModal,
    clearPendingPresetApply,
  } = useAppStore();

  const [name, setName] = useState('');
  const [includeCutout, setIncludeCutout] = useState(true);
  const [isDefault, setIsDefault] = useState(false);
  const [savingBeforeApply, setSavingBeforeApply] = useState(false);

  const isSaveOpen = modals.savePreset || savingBeforeApply;
  const pendingPreset = modals.pendingPresetApply;

  useEffect(() => {
    if (isSaveOpen) {
      setName(`${gridConfig.columns}列_${gridConfig.spacing}px`);
      setIncludeCutout(true);
      setIsDefault(false);
    }
  }, [isSaveOpen, gridConfig.columns, gridConfig.spacing]);

  useEffect(() => {
    if (!pendingPreset) {
      setSavingBeforeApply(false);
    }
  }, [pendingPreset]);

  const handleClose = () => {
    if (modals.savePreset) openSavePresetModal(false);
    if (savingBeforeApply) setSavingBeforeApply(false);
    if (pendingPreset) clearPendingPresetApply();
  };

  const handleSubmitSave = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = savePreset(name, includeCutout, isDefault);
    if (!saved) return;

    const toApply = savingBeforeApply ? pendingPreset : null;
    setSavingBeforeApply(false);
    openSavePresetModal(false);
    if (toApply) {
      applyPresetNow(toApply);
    }
  };

  if (isSaveOpen) {
    return (
      <div
        className="modal-backdrop"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) handleClose();
        }}
      >
        <form
          className="modal-dialog modal-dialog--sm"
          role="dialog"
          aria-modal="true"
          aria-label="保存预设"
          onSubmit={handleSubmitSave}
        >
          <div className="modal-header">
            <h2 className="modal-title">保存预设</h2>
            <button
              type="button"
              className="btn-icon btn-sm"
              onClick={handleClose}
              title="关闭"
              aria-label="关闭"
            >
              <X size={16} />
            </button>
          </div>
          <div className="modal-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label className="panel-label" htmlFor="preset-name-input">
                名称
              </label>
              <input
                id="preset-name-input"
                type="text"
                className="input input-full"
                value={name}
                maxLength={64}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setName(e.target.value)}
                placeholder="输入预设名称"
              />
            </div>

            <label
              className="panel-row"
              style={{ justifyContent: 'flex-start', cursor: 'pointer' }}
            >
              <input
                type="checkbox"
                className="checkbox"
                checked={includeCutout}
                onChange={(e) => setIncludeCutout(e.target.checked)}
              />
              <span>包含抠图参数</span>
            </label>

            <label
              className="panel-row"
              style={{ justifyContent: 'flex-start', cursor: 'pointer' }}
            >
              <input
                type="checkbox"
                className="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
              />
              <span>设为默认预设</span>
            </label>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn" onClick={handleClose}>
              取消
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!name.trim()}
            >
              保存
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (pendingPreset) {
    return (
      <div
        className="modal-backdrop"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) clearPendingPresetApply();
        }}
      >
        <div
          className="modal-dialog modal-dialog--sm"
          role="dialog"
          aria-modal="true"
          aria-label="应用预设"
        >
          <div className="modal-header">
            <h2 className="modal-title">应用「{pendingPreset.name}」</h2>
            <button
              type="button"
              className="btn-icon btn-sm"
              onClick={clearPendingPresetApply}
              title="关闭"
              aria-label="关闭"
            >
              <X size={16} />
            </button>
          </div>
          <div className="modal-body">
            <div style={{ color: 'var(--ink-secondary)', fontSize: 13 }}>
              当前配置尚未保存，是否先保存为新预设？
            </div>
          </div>
          <div className="modal-footer">
            <button
              type="button"
              className="btn"
              onClick={clearPendingPresetApply}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => applyPresetNow(pendingPreset)}
            >
              放弃修改并应用
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setSavingBeforeApply(true)}
            >
              保存为新预设
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};
