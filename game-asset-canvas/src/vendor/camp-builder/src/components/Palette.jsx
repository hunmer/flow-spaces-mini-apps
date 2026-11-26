import React from 'react';

/** 左侧素材库：单击或拖拽到舞台摆放（拖到具体位置 / 单击放到地图中心）；卡片悬停出现 ✕ 删除素材（连带其摆放）；标题行「清空」一键清空整个素材库（连带全部摆放，需确认）。 */
export default function Palette({ assets, empty, onAdd, onDelete, onClear }) {
  return (
    <aside className="palette">
      <div className="palette-head">
        <div className="panel-title">素材库</div>
        {typeof onClear === 'function' && !empty && (
          <button
            type="button"
            className="palette-clear"
            title="清空整个素材库（连带删除全部摆放，需确认）"
            onClick={onClear}
          >
            清空
          </button>
        )}
      </div>
      {empty ? (
        <div className="palette-empty">
          <div className="palette-empty-ico">📦</div>
          <p>当前工作区还没有素材。</p>
          <p>
            到右侧「生成」面板：<b>生成场景整图</b>后用<b>抠取素材</b>拆出建筑，
            或直接<b>上传参考图</b>开始。
          </p>
        </div>
      ) : (
        <div className="palette-grid">
          {assets.map((a) => (
            <div
              key={a.id}
              className="palette-item"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/asset-id', a.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => onAdd(a.id)}
              title={`${a.name} — 单击放中心，或拖到舞台指定位置`}
            >
              {typeof onDelete === 'function' && (
                <button
                  type="button"
                  className="palette-del"
                  title="删除该素材（连带删除使用它的摆放）"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(a.id);
                  }}
                >
                  ✕
                </button>
              )}
              <div className="thumb">
                <img src={a.src} alt={a.name} draggable={false} />
              </div>
              <div className="meta">
                <span className="name">{a.name}</span>
                <span className="w">{a.w}px</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
