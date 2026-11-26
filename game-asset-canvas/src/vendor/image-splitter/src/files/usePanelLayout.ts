import { useCallback, useState } from 'react';
import type React from 'react';

export function usePanelLayout() {
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [rightWidth, setRightWidth] = useState(288);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const startResizeRight = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const initialW = rightWidth;
      const onMove = (ev: PointerEvent) => {
        const next = Math.max(240, Math.min(440, initialW - (ev.clientX - startX)));
        setRightWidth(next);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [rightWidth]
  );

  return {
    rightCollapsed,
    setRightCollapsed,
    rightWidth,
    mobileDrawerOpen,
    setMobileDrawerOpen,
    startResizeRight,
  };
}
