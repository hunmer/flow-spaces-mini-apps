import React, { useState } from 'react';
import { host } from '../host.js';
import WorkspacePicker from './WorkspacePicker.jsx';

/**
 * 顶栏：仅保留工作区切换（点标题弹 WorkspacePicker）与关闭。
 * 全部工具按钮已移至底部工具条 ToolDock.jsx。
 */
export default function Toolbar({
  workspaceName,
  workspaces,
  activeId,
  onSwitchWorkspace,
  onCreateWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
}) {
  const [showWs, setShowWs] = useState(false);

  return (
    <header className="toolbar">
      <div className="tb-group">
        <button
          className={`tb-btn ws-btn${showWs ? ' on' : ''}`}
          title="切换 / 管理工作区"
          onClick={() => setShowWs((s) => !s)}
        >
          <span className="logo">🏗️</span>
          <span className="ws-name" title={workspaceName}>{workspaceName}</span>
          <span className="ws-caret">▾</span>
        </button>
      </div>

      <div className="tb-group spacer" />

      <div className="tb-group">
        <button className="tb-btn" onClick={() => host.close()}>✕ 关闭</button>
      </div>

      {showWs && (
        <WorkspacePicker
          workspaces={workspaces}
          activeId={activeId}
          onSwitch={(id) => { onSwitchWorkspace(id); setShowWs(false); }}
          onCreate={onCreateWorkspace}
          onRename={onRenameWorkspace}
          onDelete={onDeleteWorkspace}
          onClose={() => setShowWs(false)}
        />
      )}
    </header>
  );
}
