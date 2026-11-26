import React, { memo } from 'react';

/** 遮挡区域：全尺寸 SVG，clipPath 裁背景图再按 z 叠层（原版语义）。无地图时退化为半透明填充多边形。 */
const RegionLayer = memo(function RegionLayer({ region, map, z, selected, showRegions, onPointerDown }) {
  const pts = region.points.map((p) => p.join(',')).join(' ');
  const uid = region.uid;
  return (
    <svg
      className={`region${selected ? ' sel' : ''}`}
      style={{ zIndex: z, opacity: showRegions ? 1 : 0.001 }}
      onPointerDown={(e) => onPointerDown?.(e, region)}
    >
      <defs>
        <clipPath id={`clip-${uid}`}>
          <polygon points={pts} />
        </clipPath>
      </defs>
      {map.src ? (
        <image href={map.src} width={map.width} height={map.height} clipPath={`url(#clip-${uid})`} />
      ) : (
        <polygon className="nofill" points={pts} />
      )}
      <polygon className="hit" points={pts} />
    </svg>
  );
});

export default RegionLayer;
