import { useCallback, useEffect, useRef, useState } from 'react';

export interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function useSvgViewport(initialBox: ViewBoxRect) {
  const [vb, setVb] = useState<ViewBoxRect>(initialBox);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startClientX: number;
    startClientY: number;
    startVb: ViewBoxRect;
  }>({
    active: false,
    moved: false,
    startClientX: 0,
    startClientY: 0,
    startVb: initialBox,
  });

  const toWorldXY = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return { x: 0, y: 0 };
      const ctm = svg.getScreenCTM();
      if (ctm) {
        const pt = svg.createSVGPoint();
        pt.x = clientX;
        pt.y = clientY;
        const mapped = pt.matrixTransform(ctm.inverse());
        return { x: mapped.x, y: mapped.y };
      }
      const rect = svg.getBoundingClientRect();
      return {
        x: vb.x + ((clientX - rect.left) / Math.max(1, rect.width)) * vb.w,
        y: vb.y + ((clientY - rect.top) / Math.max(1, rect.height)) * vb.h,
      };
    },
    [vb]
  );

  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const svg = svgRef.current;
    setVb((prev) => {
      const nw = Math.max(180, Math.min(3600, prev.w * factor));
      const actualFactor = nw / prev.w;
      const nh = prev.h * actualFactor;

      let anchorX = prev.x + prev.w / 2;
      let anchorY = prev.y + prev.h / 2;

      if (svg && clientX !== undefined && clientY !== undefined) {
        const ctm = svg.getScreenCTM();
        if (ctm) {
          const pt = svg.createSVGPoint();
          pt.x = clientX;
          pt.y = clientY;
          const world = pt.matrixTransform(ctm.inverse());
          anchorX = world.x;
          anchorY = world.y;
        }
      }

      const relX = (anchorX - prev.x) / prev.w;
      const relY = (anchorY - prev.y) / prev.h;
      return {
        x: anchorX - relX * nw,
        y: anchorY - relY * nh,
        w: nw,
        h: nh,
      };
    });
  }, []);

  const resetView = useCallback(() => {
    setVb(initialBox);
  }, [initialBox]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (rawDelta === 0) return;
      const intensity = e.ctrlKey ? 0.012 : 0.0018;
      const step = Math.min(0.32, Math.abs(rawDelta) * intensity + 0.06);
      const factor = rawDelta > 0 ? 1 + step : 1 / (1 + step);
      zoomAt(factor, e.clientX, e.clientY);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const startPan = (e: React.MouseEvent<SVGSVGElement>) => {
    dragRef.current = {
      active: true,
      moved: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startVb: vb,
    };
  };

  const updatePan = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!dragRef.current.active || !svgRef.current) return;
    const dxPx = e.clientX - dragRef.current.startClientX;
    const dyPx = e.clientY - dragRef.current.startClientY;
    if (Math.abs(dxPx) > 3 || Math.abs(dyPx) > 3) {
      dragRef.current.moved = true;
    }
    const rect = svgRef.current.getBoundingClientRect();
    const pxScale = Math.max(
      dragRef.current.startVb.w / Math.max(1, rect.width),
      dragRef.current.startVb.h / Math.max(1, rect.height)
    );
    setVb({
      ...dragRef.current.startVb,
      x: dragRef.current.startVb.x - dxPx * pxScale,
      y: dragRef.current.startVb.y - dyPx * pxScale,
    });
  };

  const endPan = () => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    return wasMoved;
  };

  return {
    vb,
    setVb,
    svgRef,
    dragRef,
    toWorldXY,
    zoomAt,
    resetView,
    startPan,
    updatePan,
    endPan,
    zoomPct: Math.round((initialBox.w / vb.w) * 100),
  };
}
