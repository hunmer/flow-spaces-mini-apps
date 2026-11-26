import React, { useEffect, useRef, useState } from 'react';

/**
 * 工作区选择器（Toolbar 弹出浮层）：
 *  - 列表：点击切换；hover 出 重命名 / 删除（最后一个不可删）
 *  - 新建：底部输入行，Enter 确认
 *  - 点外部 / Esc 关闭
 */
export default function WorkspacePicker({
  workspaces,
  activeId,
  onSwitch,
  onCreate,
  onRename,
  onDelete,
  onClose,
}) {
  const [renamingId, setRenamingId] = useState(null);
  const [renameText, setRenameText] = useState('');
  const [creating, setCreating] = useState(false);
  const [createText, setCreateText] = useState('');
  const rootRef = useRef(null);
  const renameInputRef = useRef(null);
  const createInputRef = useRef(null);

  useEffect(() => {
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) onClose?.();
    };
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  useEffect(() => { if (renamingId) renameInputRef.current?.focus(); }, [renamingId]);
  useEffect(() => { if (creating) createInputRef.current?.focus(); }, [creating]);

  const commitRename = (ws) => {
    const name = renameText.trim();
    if (name && name !== ws.name) onRename?.(ws.id, name);
    setRenamingId(null);
  };

  const commitCreate = () => {
    const name = createText.trim() || `工作区 ${workspaces.length + 1}`;
    onCreate?.(name);
    setCreating(false);
    setCreateText('');
  };

  return (
    <div className="ws-pop" ref={rootRef}>
      <div className="ws-pop-title">工作区</div>
      <div className="ws-list">
        {workspaces.map((ws) => (
          <div
            key={ws.id}
            className={`ws-item${ws.id === activeId ? ' active' : ''}${renamingId === ws.id ? ' editing' : ''}`}
            onClick={() => { if (renamingId !== ws.id) onSwitch?.(ws.id); }}
            title={ws.name}
          >
            {renamingId === ws.id ? (
              <input
                ref={renameInputRef}
                className="ws-rename-input"
                value={renameText}
                onChange={(e) => setRenameText(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename(ws);
                  else if (e.key === 'Escape') setRenamingId(null);
                }}
                onBlur={() => commitRename(ws)}
              />
            ) : (
              <>
                <span className="ws-item-name">
                  {ws.id === activeId && <span className="ws-dot" />}
                  {ws.name}
                </span>
                <span className="ws-item-meta">
                  {ws.objects?.length || 0} 件 · {ws.assets?.length || 0} 素材
                </span>
                <span className="ws-item-ops" onClick={(e) => e.stopPropagation()}>
                  <button
                    className="ws-op"
                    title="重命名"
                    onClick={() => { setRenamingId(ws.id); setRenameText(ws.name); }}
                  >✏️</button>
                  <button
                    className="ws-op danger"
                    title="删除工作区"
                    disabled={workspaces.length <= 1}
                    onClick={() => {
                      if (workspaces.length <= 1) return;
                      if (window.confirm(`删除工作区「${ws.name}」？其摆放 / 区域 / 素材将一并移除。`)) {
                        onDelete?.(ws.id);
                      }
                    }}
                  >🗑️</button>
                </span>
              </>
            )}
          </div>
        ))}
      </div>
      {creating ? (
        <div className="ws-create-row">
          <input
            ref={createInputRef}
            className="ws-rename-input"
            placeholder="工作区名称"
            value={createText}
            onChange={(e) => setCreateText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitCreate();
              else if (e.key === 'Escape') setCreating(false);
            }}
            onBlur={() => { if (createText.trim()) commitCreate(); else setCreating(false); }}
          />
        </div>
      ) : (
        <button className="ws-create" onClick={() => setCreating(true)}>＋ 新建工作区</button>
      )}
    </div>
  );
}
