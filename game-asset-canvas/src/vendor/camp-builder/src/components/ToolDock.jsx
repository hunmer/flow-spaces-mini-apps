import React, { useRef, useState } from 'react';

const HELP = [
  ['V / P', '切换 选择 / 绘制区域 工具'],
  ['点击 · 按住拖动', '绘制模式：加点 / 套索连点'],
  ['回到起点 · 双击 · Enter', '完成区域'],
  ['Esc / Backspace', '取消绘制 / 撤销上一个点'],
  ['拖动顶点 · 右键删 · 双击边插点', '编辑选中区域'],
  ['橙色手柄', '拖动调整区域排序基线 baseY'],
  ['F', '翻转选中精灵'],
  ['Ctrl+D', '复制选中元素'],
  ['Delete', '删除选中元素'],
  ['0 / 1 / 2 / 3', '设置遮挡等级'],
  ['方向键（Shift ×10）', '微调位置'],
  ['滚轮', '空白处缩放视图；悬停选中精灵调宽度'],
  ['0', '适应窗口'],
];

/**
 * 底部工具条（原顶栏的全部工具移到这里）：工具 / 显示开关 / 视图 / 数据 / 危险操作 / 帮助。
 * 顶栏（Toolbar.jsx）只保留工作区切换与关闭。
 */
export default function ToolDock({
  view,
  setView,
  tool,
  setTool,
  fitView,
  exportPng,
  exportJson,
  importJson,
  clearLayout,
  setInfo,
}) {
  const [showHelp, setShowHelp] = useState(false);
  const fileRef = useRef(null);

  const toggles = [
    { key: 'showRegions', label: '区域', on: view.showRegions },
    { key: 'showAnchors', label: '锚点', on: view.showAnchors },
    {
      key: 'showRef',
      label: '参考图',
      on: view.showRef,
      disabled: !view.refSrc,
      onChange: (on) => setView((v) => ({ ...v, showRef: on })),
    },
  ];

  return (
    <div className="tooldock">
      <div className="tb-group tools">
        <button
          className={`tb-btn tool${tool === 'select' ? ' on' : ''}`}
          title="选择/移动（V）"
          onClick={() => setTool('select')}
        >
          ↖ 选择
        </button>
        <button
          className={`tb-btn tool${tool === 'draw' ? ' on' : ''}`}
          title="绘制遮挡区域（P）"
          onClick={() => setTool('draw')}
        >
          ✎ 绘制区域
        </button>
      </div>

      <span className="dock-sep" />

      <div className="tb-group">
        {toggles.map((t) => (
          <label key={t.key} className={`tb-check${t.on ? ' on' : ''}${t.disabled ? ' disabled' : ''}`}>
            <input
              type="checkbox"
              checked={t.on}
              disabled={t.disabled}
              onChange={(e) =>
                t.onChange ? t.onChange(e.target.checked) : setView((v) => ({ ...v, [t.key]: e.target.checked }))
              }
            />
            {t.label}
          </label>
        ))}
      </div>

      <span className="dock-sep" />

      <div className="tb-group">
        <button className="tb-btn" title="适应窗口（0）" onClick={fitView}>
          ⤢ 适应
        </button>
        <span className="zoom-label">{Math.round(view.scale * 100)}%</span>
      </div>

      <span className="dock-sep" />

      <div className="tb-group">
        <button className="tb-btn primary" title="合成当前视图为 PNG 并写入节点输出" onClick={exportPng}>
          ⬇ 导出场景
        </button>
        <button className="tb-btn" onClick={exportJson}>存 JSON</button>
        <button className="tb-btn" onClick={() => fileRef.current?.click()}>导 JSON</button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importJson(f);
            e.target.value = '';
          }}
        />
      </div>

      <span className="dock-sep" />

      <div className="tb-group">
        <button
          className="tb-btn warn"
          onClick={() => {
            clearLayout();
            setInfo('已清空当前工作区摆放（区域保留）');
          }}
        >
          清空摆放
        </button>
      </div>

      <div className="tb-group spacer" />

      <div className="tb-group">
        <button className="tb-btn" title="快捷键与操作说明" onClick={() => setShowHelp((s) => !s)}>？</button>
      </div>

      {showHelp && (
        <div className="help-pop">
          <h3>快捷键与操作</h3>
          <table>
            <tbody>
              {HELP.map(([k, d]) => (
                <tr key={k}>
                  <td className="k">{k}</td>
                  <td>{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
