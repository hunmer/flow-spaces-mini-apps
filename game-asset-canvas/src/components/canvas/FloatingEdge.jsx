import { EdgeLabelRenderer, getBezierPath, getSmoothStepPath } from '@xyflow/react';
import { Image, Images, Plus, Power, PowerOff, Trash2 } from '@flow-spaces/ui';
import { isEdgeEnabled } from '../../utils/canvas-edges.js';

export default function FloatingEdge({
  id,
  sourceX, sourceY, sourcePosition,
  targetX, targetY, targetPosition,
  markerStart, markerEnd, style, className, interactionWidth, data, label,
  selected: edgeSelected, onSelect, onDelete,
}) {
  const [path, labelX, labelY] = getAutoEdgePath({
    sourceX: data?.groupSourcePosition?.x ?? sourceX,
    sourceY: data?.groupSourcePosition?.y ?? sourceY,
    sourcePosition: data?.groupSourcePosition ? 'right' : sourcePosition,
    targetX, targetY, targetPosition,
  });
  const selected = edgeSelected === true || data?.selected === true;
  const canEdit = data?.canEditEdge !== false;
  const outputAll = data?.outputAll === true;
  const enabled = isEdgeEnabled({ data });
  const relatedEdgeIds = Array.isArray(data?.relatedEdgeIds) ? data.relatedEdgeIds : [];
  const relatedEdgeEnabled = data?.relatedEdgeEnabled && typeof data.relatedEdgeEnabled === 'object'
    ? data.relatedEdgeEnabled : {};
  const hasRelatedEdges = relatedEdgeIds.length > 1;
  const hasOtherEnabledEdges = relatedEdgeIds.some((relatedEdgeId) => (
    relatedEdgeId !== id && relatedEdgeEnabled[relatedEdgeId] === true
  ));
  const isExclusiveEnabled = enabled && !hasOtherEnabledEdges;
  const shouldEnableOthers = !enabled || isExclusiveEnabled;
  // 所有可编辑连线都提供产出范围切换：全部产出 ↔ 当前单个产出。
  const dispatchEdgeAction = (type, extra = {}) => {
    window.dispatchEvent(new CustomEvent(type, {
      detail: {
        edgeId: id, source: data?.source, target: data?.target,
        sourceHandle: data?.sourceHandle, x: labelX, y: labelY,
        ...extra,
      },
    }));
  };
  const toggleOutputAll = () => {
    window.dispatchEvent(new CustomEvent('workflow:edge-toggle-output-all', {
      detail: { edgeId: id },
    }));
  };
  const toggleExclusive = () => {
    dispatchEdgeAction('workflow:edge-toggle-exclusive', {
      relatedEdgeIds, enableOthers: shouldEnableOthers,
    });
  };
  const labelWidth = Math.max(42, String(label || '').length * 12 + 10);
  return (
    <>
      <path
        id={id}
        d={path}
        fill="none"
        markerStart={markerStart}
        markerEnd={markerEnd}
        style={{ ...(withoutDash(style) || {}), strokeDasharray: !enabled || data?.lineStyle === 'dashed' ? '6 4' : 'none', opacity: enabled ? style?.opacity : 0.35 }}
        className={`react-flow__edge-path${className ? ` ${className}` : ''}`}
      />
      <path
        d={path}
        fill="none"
        strokeOpacity={0}
        strokeWidth={interactionWidth ?? 20}
        className="react-flow__edge-interaction nodrag nopan"
        style={{ pointerEvents: 'stroke' }}
        onPointerDown={onSelect ? (event) => event.stopPropagation() : undefined}
        onClick={(event) => {
          if (onSelect) {
            event.stopPropagation();
            onSelect(id);
            return;
          }
          window.dispatchEvent(new CustomEvent('workflow:select-edge', { detail: { edgeId: id } }));
        }}
      />
      {selected && canEdit && (
        <EdgeLabelRenderer>
          <div
            data-group-binding-edge={data?.bindingTargetGroupId}
            className="nodrag nopan flex items-center gap-1 rounded-md border border-border bg-background p-1 shadow-md"
            style={{ position: 'absolute', zIndex: 1000, transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, pointerEvents: 'all' }}
          >
            {!data?.bindingTargetGroupId && <>
              {hasRelatedEdges && (
                <button
                  type="button"
                  title={shouldEnableOthers ? '禁用此连接并启用其他相关连接' : '单独启用此连接（禁用其他相关连接）'}
                  aria-label={shouldEnableOthers ? '禁用此连接并启用其他相关连接' : '单独启用此连接'}
                  aria-pressed={!shouldEnableOthers}
                  className={`flex h-6 items-center gap-1 rounded px-1.5 text-xs hover:bg-accent ${shouldEnableOthers ? 'text-muted-foreground' : 'text-primary'}`}
                  onClick={(e) => { e.stopPropagation(); toggleExclusive(); }}
                >
                  {shouldEnableOthers ? <PowerOff className="h-3.5 w-3.5" /> : <Power className="h-3.5 w-3.5" />}
                  <span className="text-[10px] font-medium">{shouldEnableOthers ? '启用其他' : '单独启用'}</span>
                </button>
              )}
              <button
                type="button"
                title={enabled ? '连接已启用，点击禁用（停止向下游传递输入）' : '连接已禁用，点击启用'}
                aria-label={enabled ? '禁用连接' : '启用连接'}
                aria-pressed={enabled}
                className={`flex h-6 items-center gap-1 rounded px-1.5 text-xs hover:bg-accent ${enabled ? 'text-primary' : 'text-muted-foreground'}`}
                onClick={(e) => { e.stopPropagation(); dispatchEdgeAction('workflow:edge-toggle-enabled'); }}
              >
                {enabled ? <Power className="h-3.5 w-3.5" /> : <PowerOff className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                title={outputAll ? '当前传递全部产出，点击改为只传当前产出' : '当前只传当前产出，点击改为传递全部产出'}
                aria-label={outputAll ? '切换为只传当前产出' : '切换为传递全部产出'}
                aria-pressed={outputAll}
                className={`flex h-6 items-center gap-1 rounded px-1.5 text-xs hover:bg-accent ${outputAll ? 'text-primary' : 'text-muted-foreground'}`}
                onClick={(e) => { e.stopPropagation(); toggleOutputAll(); }}
              >
                {outputAll ? <Images className="h-3.5 w-3.5" /> : <Image className="h-3.5 w-3.5" />}
                <span className="text-[10px] font-medium">{outputAll ? '全部' : '单个'}</span>
              </button>
              <button type="button" title="添加中间节点" aria-label="添加中间节点" className="flex h-6 items-center gap-1 rounded px-1.5 text-xs hover:bg-accent" onClick={(e) => { e.stopPropagation(); dispatchEdgeAction('workflow:edge-insert-node'); }}>
                <Plus className="h-3.5 w-3.5" />
              </button>
            </>}
            <button type="button" title="删除连接" aria-label="删除连接" className="flex h-6 items-center gap-1 rounded px-1.5 text-xs text-destructive hover:bg-destructive/10" onClick={(e) => { e.stopPropagation(); if (onDelete) onDelete(id); else dispatchEdgeAction('workflow:delete-edge'); }}>
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </EdgeLabelRenderer>
      )}
      {label && (
        <g pointerEvents="none">
          <rect
            x={labelX - labelWidth / 2}
            y={labelY - 10}
            width={labelWidth}
            height={20}
            rx={4}
            fill="var(--background)"
            stroke={data?.highlightColor || 'var(--border)'}
          />
          <text
            x={labelX}
            y={labelY}
            dominantBaseline="central"
            textAnchor="middle"
            fill={data?.highlightColor || 'var(--foreground)'}
            fontSize={11}
            fontWeight={600}
          >
            {label}
          </text>
        </g>
      )}
    </>
  );
}

function withoutDash(style) {
  if (!style?.strokeDasharray && !style?.['stroke-dasharray']) return style;
  const next = { ...style };
  delete next.strokeDasharray;
  delete next['stroke-dasharray'];
  return next;
}

export function getAutoEdgePath({
  sourceX, sourceY, sourcePosition,
  targetX, targetY, targetPosition,
}) {
  const isDirect = Math.abs(sourceX - targetX) > 100
    && Math.abs(sourceY - targetY) > 80;
  const options = {
    sourceX, sourceY, sourcePosition,
    targetX, targetY, targetPosition,
  };
  return isDirect
    ? getSmoothStepPath({ ...options, borderRadius: 18 })
    : getBezierPath(options);
}
