import React, { memo } from 'react';

/** 单个精灵。obj.x/y = 底部中心锚点；h = w / asset.ratio（原版语义）。 */
const SpriteItem = memo(function SpriteItem({
  obj,
  asset,
  selected,
  z,
  showAnchors,
  onSelect,
  onPointerDown,
}) {
  const h = obj.w / (asset.ratio || 1);
  const f = obj.fx || {};
  const featherId = f.fe > 0 ? `fe-${obj.uid}` : null;
  return (
    <div
      className={`sprite${selected ? ' sel' : ''}`}
      data-uid={obj.uid}
      style={{
        left: obj.x - obj.w / 2,
        top: obj.y - h,
        width: obj.w,
        zIndex: z,
      }}
      onPointerDown={(e) => {
        if (onPointerDown) onPointerDown(e, obj);
        else onSelect(obj.uid);
      }}
    >
      {f.ct && (
        <div
          className="contact"
          style={{
            width: obj.w * (f.ctSize ?? 0.75),
            height: obj.w * (f.ctSize ?? 0.75) * 0.28,
            top: `calc(100% + ${f.ctY ?? 0}px)`,
            opacity: f.ctOp ?? 0.45,
          }}
        />
      )}
      {f.sh && (() => {
        // 投影镜像 = 精灵翻转 XOR 投影翻转（fx.shFlip）：镜像时倾斜方向同步取反
        const mirror = (obj.flip ? 1 : 0) ^ (f.shFlip ? 1 : 0);
        const skewDeg = mirror ? (f.shSkew ?? 40) : -(f.shSkew ?? 40);
        return (
          <img
            className="shadow"
            src={asset.src}
            alt=""
            draggable={false}
            style={{
              opacity: f.shOp ?? 0.35,
              filter: `brightness(0) blur(${f.shBlur ?? 10}px)`,
              transform: `translate(${f.shX ?? 0}px, ${f.shY ?? 0}px) skewX(${skewDeg}deg) scaleY(${f.shScale ?? 0.4})${mirror ? ' scaleX(-1)' : ''}`,
            }}
          />
        );
      })()}
      <img
        className="main"
        src={asset.src}
        alt={asset.name}
        draggable={false}
        style={{
          transform: obj.flip ? 'scaleX(-1)' : '',
          filter: featherId ? `url(#${featherId})` : '',
        }}
      />
      {showAnchors && <div className="anchor" />}
      <div className="lvtag">
        L{obj.level} · y{Math.round(obj.y)}
      </div>
    </div>
  );
});

export default SpriteItem;
