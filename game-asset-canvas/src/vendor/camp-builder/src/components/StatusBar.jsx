import React from 'react';

/** 底部状态栏：操作提示 + 选中详情 + 统计。 */
export default function StatusBar({ info, selObj, selRegion, asset, objects, regions, zOf }) {
  let detail = '';
  if (selObj && asset) {
    detail = `${asset.name}  x=${Math.round(selObj.x)} y=${Math.round(selObj.y)} w=${Math.round(selObj.w)}  L${selObj.level}${selObj.flip ? ' (翻转)' : ''}  z=${zOf(selObj)}`;
  } else if (selRegion) {
    detail = `${selRegion.name}  ${selRegion.points.length} 顶点  基线 y=${Math.round(selRegion.baseY)}  L${selRegion.level}  z=${zOf(selRegion)}`;
  }
  return (
    <footer className="statusbar">
      <span className="info">{info}</span>
      <span className="detail">{detail}</span>
      <span className="stats">
        摆放 {objects.length} · 区域 {regions.length}
      </span>
    </footer>
  );
}
