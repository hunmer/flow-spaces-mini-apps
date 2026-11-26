import React from 'react';

/**
 * 舞台顶层 SVG 覆盖层（zIndex 最高）：
 *  - 绘制模式：草稿多边形 + 橡皮线 + 回到起点闭合提示
 *  - 选中区域：顶点手柄（拖动）、双击边插点、基线 + 手柄调 baseY
 *  坐标系 = 地图坐标；stroke-width 按 scale 反向补偿保持屏幕恒定。
 */
export default function Overlay({
  map,
  tool,
  draft,
  cursor,
  selRegion,
  scale,
  showRegions,
  onStagePointerDown,
  onStagePointerMove,
  onStagePointerUp,
  onStageDoubleClick,
  onVertexPointerDown,
  onEdgeDoubleClick,
  onBaseHandlePointerDown,
}) {
  const sw = (n) => n / scale; // 屏幕像素 → 地图单位
  const drawing = tool === 'draw';
  const editing = !!selRegion && !drawing;
  const interactive = drawing || editing;

  const first = draft?.[0];
  const nearFirst =
    drawing && first && cursor && Math.hypot(cursor.x - first[0], cursor.y - first[1]) < 14 / scale;

  return (
    <svg
      className="overlay"
      width={map.width}
      height={map.height}
      viewBox={`0 0 ${map.width} ${map.height}`}
      style={{
        zIndex: 950000,
        pointerEvents: interactive ? 'auto' : 'none',
        cursor: drawing ? 'crosshair' : '',
      }}
      onPointerDown={onStagePointerDown}
      onPointerMove={onStagePointerMove}
      onPointerUp={onStagePointerUp}
      onDoubleClick={onStageDoubleClick}
    >
      {drawing && draft && draft.length > 0 && (
        <>
          <polyline
            className="draft"
            points={draft.map((p) => p.join(',')).join(' ') + (cursor ? ` ${cursor.x},${cursor.y}` : '')}
            fill="rgba(255,179,71,.12)"
            stroke="#ffb347"
            strokeWidth={sw(2)}
            strokeDasharray={`${sw(7)} ${sw(5)}`}
          />
          {draft.map((p, i) => (
            <circle key={i} className="dpt" cx={p[0]} cy={p[1]} r={i === 0 ? sw(7) : sw(4)} />
          ))}
          {nearFirst && (
            <circle className="dclose" cx={first[0]} cy={first[1]} r={sw(11)} fill="none" />
          )}
        </>
      )}

      {editing && selRegion && (
        <>
          {/* 边：双击插点 */}
          {selRegion.points.map((p, i) => {
            const q = selRegion.points[(i + 1) % selRegion.points.length];
            return (
              <line
                key={`e${i}`}
                className="edge"
                x1={p[0]}
                y1={p[1]}
                x2={q[0]}
                y2={q[1]}
                strokeWidth={sw(10)}
                stroke="transparent"
                style={{ pointerEvents: 'stroke' }}
                onDoubleClick={(e) => onEdgeDoubleClick?.(e, i)}
              />
            );
          })}
          {/* 基线 + 手柄 */}
          {showRegions && (
            <>
              <line
                className="baseline"
                x1={0}
                y1={selRegion.baseY}
                x2={map.width}
                y2={selRegion.baseY}
                strokeWidth={sw(3)}
              />
              <rect
                className="baseHandle"
                x={map.width - sw(60)}
                y={selRegion.baseY - sw(10)}
                width={sw(20)}
                height={sw(20)}
                onPointerDown={(e) => onBaseHandlePointerDown?.(e, selRegion)}
              />
            </>
          )}
          {/* 顶点手柄 */}
          {selRegion.points.map((p, i) => (
            <circle
              key={`v${i}`}
              className="vertex"
              cx={p[0]}
              cy={p[1]}
              r={sw(6)}
              onPointerDown={(e) => onVertexPointerDown?.(e, selRegion, i)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onVertexPointerDown?.(e, selRegion, i, true);
              }}
            />
          ))}
        </>
      )}
    </svg>
  );
}
