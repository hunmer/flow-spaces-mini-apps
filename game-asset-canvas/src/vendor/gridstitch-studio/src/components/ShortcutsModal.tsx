import React from 'react';
import { X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

const SHORTCUT_ITEMS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Enter'], label: '导出' },
  { keys: ['Esc'], label: '关闭 / 取消' },
  { keys: ['Delete'], label: '排除选中帧' },
  { keys: ['Ctrl', 'Z'], label: '撤销' },
  { keys: ['Ctrl', 'Shift', 'Z'], label: '重做' },
  { keys: ['Ctrl', 'V'], label: '粘贴图片' },
  { keys: ['←', '→', '↑', '↓'], label: '移动帧位' },
  { keys: ['Home', 'End'], label: '移至首尾' },
  { keys: ['Ctrl', '滚轮'], label: '缩放画布' },
  { keys: ['空格', '拖拽'], label: '平移画布' },
  { keys: ['Ctrl', '拖拽'], label: '格内移动画面' },
  { keys: ['?'], label: '快捷键' },
];

export const ShortcutsModal: React.FC = () => {
  const { modals, openShortcutsModal } = useAppStore();

  if (!modals.shortcuts) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) openShortcutsModal(false);
      }}
    >
      <div
        className="modal-dialog modal-dialog--sm"
        role="dialog"
        aria-modal="true"
        aria-label="快捷键"
      >
        <div className="modal-header">
          <h2 className="modal-title">快捷键</h2>
          <button
            type="button"
            className="btn-icon btn-sm"
            onClick={() => openShortcutsModal(false)}
            title="关闭"
            aria-label="关闭"
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body" style={{ gap: 6 }}>
          {SHORTCUT_ITEMS.map((item) => (
            <div
              key={item.label}
              className="panel-row"
              style={{
                padding: '5px 2px',
                borderBottom: '1px solid var(--border)',
              }}
            >
              <span style={{ color: 'var(--ink-secondary)', fontSize: 12 }}>
                {item.label}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {item.keys.map((k) => (
                  <kbd key={k} className="kbd">
                    {k}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
