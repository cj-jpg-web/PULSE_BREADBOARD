import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { BenchWire, BOARD_ORIGINS, IPEM_RECT } from '../engine/netlist';
import { SimFaultState, SimResult } from '../engine/types';
import { BreadboardGroup, BB_W, BB_H, bbHoleXY } from './BreadboardSvg';
import { PartId } from './ComponentPopover';
import {
  AvidusUpsVector,
  IpemPlusVectorPcb,
  Stage3UtilityAndLoads,
  TerminalSocket,
  TransformerVector,
  WallOutletAndPlug,
} from './HardwareVectors';
import { getSocketLabel, getSocketXY, MODULE_SOCKETS } from './sockets';

export type ZoomZone = 'all' | 'hv' | 'bb1' | 'ipem' | 'ui' | 'cts';

export interface ViewOptions {
  showSideControls: boolean;
  showDiagnostics: boolean;
  showLabels: boolean;
  showContinuity: boolean;
}

interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ZONE_BOXES: Record<ZoomZone, ViewBoxRect> = {
  all: { x: 0, y: 0, w: 2380, h: 1220 },
  hv: { x: 8, y: 12, w: 865, h: 625 },
  bb1: { x: 225, y: 650, w: 1015, h: 465 },
  ipem: { x: 805, y: 25, w: 635, h: 585 },
  ui: { x: 1410, y: 18, w: 770, h: 825 },
  cts: { x: 1245, y: 780, w: 1110, h: 430 },
};

function buildWirePath(w: BenchWire): string {
  const p0 = getSocketXY(w.from);
  const p1 = getSocketXY(w.to);
  if (w.waypoints && w.waypoints.length > 0) {
    const segs = [
      `M ${p0.x} ${p0.y}`,
      ...w.waypoints.map((pt) => `L ${pt.x} ${pt.y}`),
      `L ${p1.x} ${p1.y}`,
    ];
    return segs.join(' ');
  }
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 22) {
    return `M ${p0.x} ${p0.y} L ${p1.x} ${p1.y}`;
  }
  const mx = (p0.x + p1.x) / 2;
  const my = (p0.y + p1.y) / 2 - Math.min(34, dist * 0.14);
  return `M ${p0.x} ${p0.y} Q ${mx} ${my} ${p1.x} ${p1.y}`;
}

interface WireProps {
  d: string;
  color: string;
  width?: number;
  pulse?: boolean;
  connectedParts?: PartId[];
  selectedPart?: PartId | null;
  selectedWire?: boolean;
  dashed?: boolean;
  onClick?: (e: React.MouseEvent) => void;
}

const Wire: React.FC<WireProps> = ({
  d,
  color,
  width = 3.6,
  pulse = false,
  connectedParts,
  selectedPart,
  selectedWire = false,
  dashed = false,
  onClick,
}) => {
  const lit = !selectedPart || !connectedParts || connectedParts.includes(selectedPart);
  return (
    <g
      style={{ opacity: lit ? 1 : 0.16, transition: 'opacity 200ms ease' }}
      onClick={onClick}
      className={onClick ? 'cursor-pointer' : undefined}
    >
      {/* Generous invisible click target */}
      {onClick && (
        <path d={d} fill="none" stroke="transparent" strokeWidth={12} strokeLinecap="round" />
      )}
      <path
        d={d}
        fill="none"
        stroke={selectedWire ? '#38bdf8' : '#ffffff'}
        strokeWidth={selectedWire ? width + 5 : width + 3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={dashed ? '6 5' : undefined}
      />
      {pulse && lit && (
        <circle r={Math.max(2.6, width * 0.68)} fill="#ffffff" stroke={color} strokeWidth={1.6}>
          <animateMotion dur="2.1s" repeatCount="indefinite" path={d} />
        </circle>
      )}
    </g>
  );
};

interface UnifiedCanvasProps {
  state: SimFaultState;
  res: SimResult;
  wires: BenchWire[];
  wireColor: string;
  wireStart: string | null;
  selectedWireId: string | null;
  zoomZone: ZoomZone;
  zoomResetSeq: number;
  selectedPart: PartId | null;
  viewOpts: ViewOptions;
  onSelectPart: (part: PartId | null) => void;
  onSelectWire: (wireId: string | null) => void;
  onStartOrFinishWire: (socketId: string) => void;
  onPressButton: (btn: 'up' | 'select' | 'down') => void;
  onToggleLoad: (target: 'fan' | 'kettle') => void;
}

export const UnifiedCanvas: React.FC<UnifiedCanvasProps> = ({
  state,
  res,
  wires,
  wireColor,
  wireStart,
  selectedWireId,
  zoomZone,
  zoomResetSeq,
  selectedPart,
  viewOpts,
  onSelectPart,
  onSelectWire,
  onStartOrFinishWire,
  onPressButton,
  onToggleLoad,
}) => {
  const [vb, setVb] = useState<ViewBoxRect>(ZONE_BOXES.all);
  const [hoveredSocket, setHoveredSocket] = useState<string | null>(null);
  const [cursorPt, setCursorPt] = useState<{ x: number; y: number } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startClientX: number;
    startClientY: number;
    startVb: ViewBoxRect;
  }>({ active: false, moved: false, startClientX: 0, startClientY: 0, startVb: ZONE_BOXES.all });

  const touchRef = useRef<{
    mode: 'none' | 'pan' | 'pinch';
    startX: number;
    startY: number;
    startDist: number;
    midWorldX: number;
    midWorldY: number;
    startVb: ViewBoxRect;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    startDist: 0,
    midWorldX: 0,
    midWorldY: 0,
    startVb: ZONE_BOXES.all,
  });

  useEffect(() => {
    setVb(ZONE_BOXES[zoomZone]);
  }, [zoomZone, zoomResetSeq]);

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
        x: vb.x + ((clientX - rect.left) / rect.width) * vb.w,
        y: vb.y + ((clientY - rect.top) / rect.height) * vb.h,
      };
    },
    [vb]
  );

  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const svg = svgRef.current;
    setVb((prev) => {
      const nw = Math.max(240, Math.min(3200, prev.w * factor));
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

  // Native non-passive wheel listener handles mouse wheel + laptop trackpad pinch reliably across all browsers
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

  // Keyboard shortcuts + / - / 0 for accessible zooming without scroll wheel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === '=' || e.key === '+') {
        zoomAt(0.78);
      } else if (e.key === '-' || e.key === '_') {
        zoomAt(1.28);
      } else if (e.key === '0') {
        setVb(ZONE_BOXES.all);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomAt]);

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    dragRef.current = {
      active: true,
      moved: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startVb: vb,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (wireStart || hoveredSocket) {
      setCursorPt(toWorldXY(e.clientX, e.clientY));
    }
    if (!dragRef.current.active || !svgRef.current) return;
    const dxPx = e.clientX - dragRef.current.startClientX;
    const dyPx = e.clientY - dragRef.current.startClientY;
    if (Math.abs(dxPx) > 4 || Math.abs(dyPx) > 4) {
      dragRef.current.moved = true;
    }
    const rect = svgRef.current.getBoundingClientRect();
    // Preserve exact SVG meet scaling so panning matches mouse 1:1 on any aspect ratio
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

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleTouchStart = (e: React.TouchEvent<SVGSVGElement>) => {
    if (e.touches.length === 1) {
      touchRef.current = {
        ...touchRef.current,
        mode: 'pan',
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        startVb: vb,
      };
    } else if (e.touches.length === 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const mid = toWorldXY((t1.clientX + t2.clientX) / 2, (t1.clientY + t2.clientY) / 2);
      touchRef.current = {
        ...touchRef.current,
        mode: 'pinch',
        startDist: Math.max(10, dist),
        midWorldX: mid.x,
        midWorldY: mid.y,
        startVb: vb,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (e.touches.length === 1 && touchRef.current.mode === 'pan') {
      const dxPx = e.touches[0].clientX - touchRef.current.startX;
      const dyPx = e.touches[0].clientY - touchRef.current.startY;
      const pxScale = Math.max(
        touchRef.current.startVb.w / Math.max(1, rect.width),
        touchRef.current.startVb.h / Math.max(1, rect.height)
      );
      setVb({
        ...touchRef.current.startVb,
        x: touchRef.current.startVb.x - dxPx * pxScale,
        y: touchRef.current.startVb.y - dyPx * pxScale,
      });
    } else if (e.touches.length === 2 && touchRef.current.mode === 'pinch') {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.max(10, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY));
      const scale = touchRef.current.startDist / dist;
      const nw = Math.max(240, Math.min(3200, touchRef.current.startVb.w * scale));
      const nh = touchRef.current.startVb.h * (nw / touchRef.current.startVb.w);
      const relX = (touchRef.current.midWorldX - touchRef.current.startVb.x) / touchRef.current.startVb.w;
      const relY = (touchRef.current.midWorldY - touchRef.current.startVb.y) / touchRef.current.startVb.h;
      setVb({
        x: touchRef.current.midWorldX - relX * nw,
        y: touchRef.current.midWorldY - relY * nh,
        w: nw,
        h: nh,
      });
    }
  };

  const handleTouchEnd = () => {
    touchRef.current.mode = 'none';
  };

  const pickPart = (part: PartId) => (e: React.MouseEvent) => {
    e.stopPropagation();
    if (dragRef.current.moved) return;
    onSelectWire(null);
    onSelectPart(selectedPart === part ? null : part);
  };

  const handleSocketClick = (socketId: string) => {
    if (dragRef.current.moved) return;
    onSelectPart(null);
    onSelectWire(null);
    onStartOrFinishWire(socketId);
  };

  const isLit = (parts: PartId[]) => !selectedPart || parts.includes(selectedPart);
  const litStyle = (parts: PartId[]): React.CSSProperties => ({
    opacity: isLit(parts) ? 1 : 0.16,
    transition: 'opacity 200ms ease',
  });
  const boardBodyOpacity = (parts: PartId[]) =>
    !selectedPart ? 1 : parts.includes(selectedPart) ? 0.52 : 0.14;

  // Live electrical flags
  const mainsLive = state.simRunning && state.wallAcOn;
  const flipped = state.plugFlipped;
  const lineColor = flipped ? '#2563eb' : '#dc2626';
  const neutColor = flipped ? '#dc2626' : '#2563eb';
  const fuseLGood = state.fMainLIntact && !state.blownFMainL;
  const fuseNGood = state.fMainNIntact && !state.blownFMainN;
  const spstLiveHazard = mainsLive && flipped && state.switchType === 'spst' && !state.switchClosed;

  const acAfterSwitchL =
    mainsLive && (state.switchClosed || (state.switchType === 'spst' && flipped));
  const acAfterSwitchN =
    mainsLive && (state.switchClosed || (state.switchType === 'spst' && !flipped));

  const wagoFed = mainsLive && state.switchClosed && fuseLGood && fuseNGood && state.wagoConnected;
  const fAcGood = state.fAcIntact && !state.blownFAc;
  const txFed = wagoFed && fAcGood && (state.txMode === '12vac' || state.txMode === '9vac');

  const dcSourceOk = state.simRunning && state.avidusConnected;
  const bb1F1Ok = state.f1Intact && !state.blownF1;
  const bb1RLimClosed = state.rLimMode === '2r2' || state.rLimMode === '0r_short' || state.rLimMode === '2k2_wrong';
  const bb1RailPowered =
    dcSourceOk && bb1F1Ok && bb1RLimClosed && state.tvsMode !== 'reversed' && state.cap1Mode !== 'reversed' && res.vProtected12 > 4.0;
  const dcToIpemPowered = bb1RailPowered && state.bb1OutputConnected && !state.burnedD17 && !state.burnedAp63203;
  const rail3v3Powered = res.ipemPowered && res.v3v3Rail >= 3.2;

  const { bb1, bb2, bb3 } = BOARD_ORIGINS;
  const { x: IPEM_X, y: IPEM_Y, w: IPEM_W, h: IPEM_H } = IPEM_RECT;
  const RX = IPEM_X + IPEM_W * 0.955;
  const ct3N = { x: RX, y: IPEM_Y + IPEM_H * 0.370 };
  const ct3P = { x: RX, y: IPEM_Y + IPEM_H * 0.450 };
  const ct2N = { x: RX, y: IPEM_Y + IPEM_H * 0.530 };
  const ct2P = { x: RX, y: IPEM_Y + IPEM_H * 0.610 };
  const ct1N = { x: RX, y: IPEM_Y + IPEM_H * 0.690 };
  const ct1P = { x: RX, y: IPEM_Y + IPEM_H * 0.770 };

  const wirePulseActive = (w: BenchWire): boolean => {
    if (!state.simRunning) return false;
    if (w.kind === 'hv') return txFed;
    if (w.from.startsWith('avidus:') || w.from.startsWith('bb1:')) {
      return w.color === '#dc2626' ? dcToIpemPowered || bb1RailPowered : false;
    }
    if (w.color === '#dc2626' || w.color === '#0284c7' || w.color === '#9333ea') {
      return rail3v3Powered;
    }
    return false;
  };

  const zoomPct = Math.round((ZONE_BOXES.all.w / vb.w) * 100);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <svg
        ref={svgRef}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        textRendering="geometricPrecision"
        className="cad-grid h-full w-full touch-none select-none cursor-grab active:cursor-grabbing"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >

      {/* Transparent click backdrop to exit Spotlight Focus or Wire Selection */}
      <rect
        x={-2000}
        y={-2000}
        width={8000}
        height={6000}
        fill="transparent"
        onClick={(e) => {
          e.stopPropagation();
          if (dragRef.current.moved) return;
          onSelectPart(null);
          onSelectWire(null);
        }}
      />

      {/* ==================== DRAFTING ZONE FRAMES ==================== */}
      <g style={{ opacity: selectedPart ? 0.25 : 1, transition: 'opacity 200ms ease', pointerEvents: 'none' }}>
        <rect x={14} y={20} width={836} height={602} rx={14} fill="rgba(248,250,252,0.5)" stroke="#e2e8f0" strokeWidth={1.2} />
        <text x={28} y={40} fill="#64748b" fontSize="11" fontWeight="700" letterSpacing="0.05em">
          ZONE 1 • PH WALL SAKSAKAN, PG9, FUSES, DUAL WAGO &amp; 3W Tx
        </text>

        <rect x={236} y={668} width={980} height={396} rx={14} fill="rgba(248,250,252,0.5)" stroke="#e2e8f0" strokeWidth={1.2} />
        <text x={250} y={690} fill="#64748b" fontSize="11" fontWeight="700" letterSpacing="0.05em">
          ZONE 2 • AVIDUS 12V UPS → BB1 SURGE / INRUSH / HOLD-UP PROTECTION
        </text>

        <rect x={864} y={20} width={546} height={585} rx={14} fill="rgba(248,250,252,0.5)" stroke="#e2e8f0" strokeWidth={1.2} />
        <text x={878} y={40} fill="#64748b" fontSize="11" fontWeight="700" letterSpacing="0.05em">
          CORE • DITRONIX IPEM PLUS REV 1.2606.104P
        </text>

        <rect x={1445} y={20} width={718} height={796} rx={14} fill="rgba(248,250,252,0.5)" stroke="#e2e8f0" strokeWidth={1.2} />
        <text x={1460} y={40} fill="#64748b" fontSize="11" fontWeight="700" letterSpacing="0.05em">
          UI • BB2 (SH1106 OLED + PCF8574T) &amp; BB3 (DEBOUNCED BUTTONS)
        </text>

        <rect x={1265} y={826} width={1088} height={374} rx={14} fill="rgba(248,250,252,0.5)" stroke="#e2e8f0" strokeWidth={1.2} />
        <text x={1485} y={848} fill="#64748b" fontSize="11" fontWeight="700" letterSpacing="0.05em">
          STAGE 3 • UTILITY FEED, TRS JACKS, PARALLEL BREAKERS &amp; CTs
        </text>
      </g>

      {/* ==================== ZONE 1: HV AC LANES ==================== */}
      <Wire d="M 142 148 L 200 148" color={lineColor} width={4} pulse={mainsLive} connectedParts={['plug', 'pg9', 'breaker']} selectedPart={selectedPart} />
      <Wire d="M 142 194 L 200 194" color={neutColor} width={4} pulse={mainsLive} connectedParts={['plug', 'pg9', 'breaker']} selectedPart={selectedPart} />
      <Wire d="M 294 148 L 318 148" color={lineColor} width={4} pulse={acAfterSwitchL} connectedParts={['breaker', 'f_main']} selectedPart={selectedPart} />
      <Wire d="M 294 194 L 318 194" color={neutColor} width={4} pulse={acAfterSwitchN} connectedParts={['breaker', 'f_main']} selectedPart={selectedPart} />
      <Wire d="M 372 148 L 398 148" color={lineColor} width={4} pulse={acAfterSwitchL && fuseLGood} connectedParts={['f_main', 'wago']} selectedPart={selectedPart} />
      <Wire d="M 372 194 L 398 194" color={neutColor} width={4} pulse={acAfterSwitchN && fuseNGood} connectedParts={['f_main', 'wago']} selectedPart={selectedPart} />
      <Wire d="M 488 134 L 524 134" color={lineColor} width={3.6} pulse={wagoFed} connectedParts={['wago', 'f_ac']} selectedPart={selectedPart} />
      <Wire d="M 578 134 L 606 134" color={lineColor} width={3.6} pulse={wagoFed && fAcGood} connectedParts={['f_ac', 'tx3w']} selectedPart={selectedPart} />
      <Wire d="M 488 194 L 586 194 L 586 176 L 606 176" color={neutColor} width={3.6} pulse={wagoFed} connectedParts={['wago', 'tx3w']} selectedPart={selectedPart} />

      <Wire d="M 488 154 L 510 154 L 510 342 L 402 342 L 402 435" color={lineColor} width={3.6} pulse={wagoFed} connectedParts={['wago', 'avidus']} selectedPart={selectedPart} />
      <Wire d="M 488 214 L 498 214 L 498 356 L 428 356 L 428 435" color={neutColor} width={3.6} pulse={wagoFed} connectedParts={['wago', 'avidus']} selectedPart={selectedPart} />
      <Wire d="M 415 510 L 415 742" color="#334155" width={4.6} pulse={wagoFed} connectedParts={['wago', 'avidus']} selectedPart={selectedPart} />

      {/* Detachable Wall Plug & Outlet Vector */}
      <g style={litStyle(['plug'])}>
        <WallOutletAndPlug
          state={state}
          lineColor={lineColor}
          neutColor={neutColor}
          mainsLive={mainsLive}
          selected={selectedPart === 'plug'}
          onClick={pickPart('plug')}
        />
      </g>

      {/* PG9 Enclosure Wall & Strain Relief */}
      <g style={litStyle(['pg9'])}>
        <line x1={166} y1={84} x2={166} y2={600} stroke="#94a3b8" strokeWidth={1.6} strokeDasharray="6 4" />
        <text x={166} y={76} textAnchor="middle" fill="#64748b" fontSize="9" fontWeight="700">
          ABS WALL
        </text>
        <g onClick={pickPart('pg9')} className="cursor-pointer">
          <rect
            x={151}
            y={132}
            width={30}
            height={78}
            rx={6}
            fill={state.pg9Present ? '#cbd5e1' : '#fee2e2'}
            stroke={selectedPart === 'pg9' ? '#0284c7' : state.pg9Present ? '#475569' : '#ef4444'}
            strokeWidth={selectedPart === 'pg9' ? 2.6 : 1.4}
          />
          <rect x={156} y={142} width={20} height={58} rx={3} fill={state.pg9Present ? '#94a3b8' : '#fecaca'} />
          <text x={166} y={225} textAnchor="middle" fill={state.pg9Present ? '#475569' : '#dc2626'} fontSize="9" fontWeight="700">
            {state.pg9Present ? 'PG9 GLAND' : 'NO PG9!'}
          </text>
        </g>
      </g>

      {/* DPST / SPST Rocker Switch */}
      <g onClick={pickPart('breaker')} className="cursor-pointer" style={litStyle(['breaker'])}>
        <rect
          x={200}
          y={112}
          width={94}
          height={116}
          rx={9}
          fill="#ffffff"
          stroke={selectedPart === 'breaker' ? '#0284c7' : spstLiveHazard ? '#dc2626' : '#cbd5e1'}
          strokeWidth={selectedPart === 'breaker' || spstLiveHazard ? 2.6 : 1.5}
        />
        <text x={247} y={129} textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="700">
          {state.switchType === 'dpst' ? 'DPST 2-POLE' : 'SPST 1-POLE'}
        </text>
        <circle cx={213} cy={148} r={3.5} fill="#334155" />
        <circle cx={281} cy={148} r={3.5} fill="#334155" />
        {state.switchType === 'spst' ? (
          <line x1={213} y1={148} x2={281} y2={148} stroke={lineColor} strokeWidth={3.2} />
        ) : (
          <line x1={213} y1={148} x2={281} y2={state.switchClosed ? 148 : 134} stroke="#0f172a" strokeWidth={3} strokeLinecap="round" />
        )}
        {state.switchType === 'dpst' && (
          <line x1={247} y1={state.switchClosed ? 148 : 141} x2={247} y2={state.switchClosed ? 194 : 187} stroke="#94a3b8" strokeDasharray="3 2" strokeWidth={1.5} />
        )}
        <circle cx={213} cy={194} r={3.5} fill="#334155" />
        <circle cx={281} cy={194} r={3.5} fill="#334155" />
        <line x1={213} y1={194} x2={281} y2={state.switchClosed ? 194 : 180} stroke="#0f172a" strokeWidth={3} strokeLinecap="round" />
        <text x={247} y={220} textAnchor="middle" fill={state.switchClosed ? '#15803d' : spstLiveHazard ? '#dc2626' : '#64748b'} fontSize="9" fontWeight="700">
          {state.switchClosed ? 'CLOSED (ON)' : spstLiveHazard ? '230V HAZARD!' : 'OPEN (SAFE)'}
        </text>
      </g>

      {/* Main Fuses */}
      <g onClick={pickPart('f_main')} className="cursor-pointer" style={litStyle(['f_main'])}>
        <rect x={318} y={138} width={54} height={20} rx={5} fill="#ffffff" stroke={selectedPart === 'f_main' ? '#0284c7' : fuseLGood ? '#64748b' : '#dc2626'} strokeWidth={selectedPart === 'f_main' ? 2.4 : 1.6} />
        <rect x={318} y={138} width={9} height={20} rx={2} fill="#cbd5e1" />
        <rect x={363} y={138} width={9} height={20} rx={2} fill="#cbd5e1" />
        {fuseLGood ? (
          <line x1={327} y1={148} x2={363} y2={148} stroke="#475569" strokeWidth={1.6} />
        ) : (
          <path d="M 327 148 L 338 143 M 352 153 L 363 148" stroke="#dc2626" strokeWidth={1.8} />
        )}
        <text x={345} y={132} textAnchor="middle" fill="#475569" fontSize="8.5" fontWeight="700">F_MAIN_L 2A</text>

        <rect x={318} y={184} width={54} height={20} rx={5} fill="#ffffff" stroke={selectedPart === 'f_main' ? '#0284c7' : fuseNGood ? '#64748b' : '#dc2626'} strokeWidth={selectedPart === 'f_main' ? 2.4 : 1.6} />
        <rect x={318} y={184} width={9} height={20} rx={2} fill="#cbd5e1" />
        <rect x={363} y={184} width={9} height={20} rx={2} fill="#cbd5e1" />
        {fuseNGood ? (
          <line x1={327} y1={194} x2={363} y2={194} stroke="#475569" strokeWidth={1.6} />
        ) : (
          <path d="M 327 194 L 338 189 M 352 199 L 363 194" stroke="#dc2626" strokeWidth={1.8} />
        )}
        <text x={345} y={217} textAnchor="middle" fill="#475569" fontSize="8.5" fontWeight="700">F_MAIN_N 2A</text>
      </g>

      {/* Dual WAGO 221-413 Split Blocks */}
      <g onClick={pickPart('wago')} className="cursor-pointer" style={litStyle(['wago'])}>
        <rect x={398} y={112} width={90} height={54} rx={7} fill="#ffffff" stroke={selectedPart === 'wago' ? '#0284c7' : state.wagoConnected ? '#ea580c' : '#dc2626'} strokeWidth={selectedPart === 'wago' ? 2.6 : 1.6} />
        <rect x={410} y={118} width={66} height={14} rx={3} fill={state.wagoConnected ? '#fb923c' : '#fecaca'} />
        <text x={443} y={128} textAnchor="middle" fill="#7c2d12" fontSize="8.5" fontWeight="800">WAGO L (3-WAY)</text>
        <text x={443} y={152} textAnchor="middle" fill="#334155" fontSize="8.5" fontFamily="monospace">221-413 • LINE</text>
        <circle cx={400} cy={148} r={3.5} fill={lineColor} />
        <circle cx={486} cy={134} r={3.5} fill={lineColor} />
        <circle cx={486} cy={154} r={3.5} fill={lineColor} />

        <rect x={398} y={178} width={90} height={54} rx={7} fill="#ffffff" stroke={selectedPart === 'wago' ? '#0284c7' : state.wagoConnected ? '#2563eb' : '#dc2626'} strokeWidth={selectedPart === 'wago' ? 2.6 : 1.6} />
        <rect x={410} y={184} width={66} height={14} rx={3} fill={state.wagoConnected ? '#60a5fa' : '#fecaca'} />
        <text x={443} y={194} textAnchor="middle" fill="#1e3a8a" fontSize="8.5" fontWeight="800">WAGO N (3-WAY)</text>
        <text x={443} y={218} textAnchor="middle" fill="#334155" fontSize="8.5" fontFamily="monospace">221-413 • NEUT</text>
        <circle cx={400} cy={194} r={3.5} fill={neutColor} />
        <circle cx={486} cy={194} r={3.5} fill={neutColor} />
        <circle cx={486} cy={214} r={3.5} fill={neutColor} />
      </g>

      {/* F_AC 500mA Fuse */}
      <g onClick={pickPart('f_ac')} className="cursor-pointer" style={litStyle(['f_ac'])}>
        <rect x={524} y={124} width={54} height={20} rx={5} fill="#ffffff" stroke={selectedPart === 'f_ac' ? '#0284c7' : fAcGood ? '#64748b' : '#dc2626'} strokeWidth={selectedPart === 'f_ac' ? 2.4 : 1.6} />
        <rect x={524} y={124} width={9} height={20} rx={2} fill="#cbd5e1" />
        <rect x={569} y={124} width={9} height={20} rx={2} fill="#cbd5e1" />
        {fAcGood ? (
          <line x1={533} y1={134} x2={569} y2={134} stroke="#475569" strokeWidth={1.5} />
        ) : (
          <path d="M 533 134 L 544 129 M 558 139 L 569 134" stroke="#dc2626" strokeWidth={1.8} />
        )}
        <text x={551} y={117} textAnchor="middle" fill="#475569" fontSize="8.5" fontWeight="700">F_AC 500mA</text>
      </g>

      {/* 3W Transformer Vector */}
      <g style={litStyle(['tx3w'])}>
        <TransformerVector state={state} res={res} selected={selectedPart === 'tx3w'} onClick={pickPart('tx3w')} />
      </g>

      {/* Internal 230V Outlet */}
      <g onClick={pickPart('wago')} className="cursor-pointer" style={litStyle(['wago', 'avidus'])}>
        <rect x={342} y={435} width={146} height={75} rx={8} fill="#ffffff" stroke="#cbd5e1" strokeWidth={1.4} />
        <text x={415} y={454} textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="700">INTERNAL 230V OUTLET</text>
        <text x={415} y={468} textAnchor="middle" fill={wagoFed ? '#15803d' : '#64748b'} fontSize="9" fontFamily="monospace">
          {wagoFed ? `${state.gridVoltage} Vrms FED` : '0 Vrms (BACKUP)'}
        </text>
        <rect x={390} y={476} width={18} height={24} rx={3} fill="#e2e8f0" stroke="#94a3b8" />
        <rect x={422} y={476} width={18} height={24} rx={3} fill="#e2e8f0" stroke="#94a3b8" />
      </g>

      {/* ==================== ZONE 2: AVIDUS & BB1 PROTECTION ==================== */}
      <g style={litStyle(['avidus'])}>
        <AvidusUpsVector state={state} wagoFed={wagoFed} selected={selectedPart === 'avidus'} onClick={pickPart('avidus')} />
      </g>

      {/* BB1 400-PT BREADBOARD */}
      <BreadboardGroup
        idPrefix="bb1"
        label="BB1 • 12V DC PROTECTION RAIL"
        subtitle={`I_peak=${res.hotPlugD17PeakA.toFixed(2)}A • Hold-Up=${res.holdUpMs.toFixed(1)}ms`}
        subtitleX={512}
        ox={bb1.ox}
        oy={bb1.oy}
        showContinuity={viewOpts.showContinuity}
        bodyOpacity={boardBodyOpacity(['avidus', 'f1_bb1', 'r_lim', 'tvs_bb1', 'c1_bb1', 'bb1_out'])}
        highlightRails={bb1RailPowered ? ['T+', 'T-'] : []}
        wireStart={wireStart}
        hoveredSocket={hoveredSocket}
        onHoverSocket={setHoveredSocket}
        onClickSocket={handleSocketClick}
      >
        <g onClick={pickPart('f1_bb1')} className="cursor-pointer" style={litStyle(['f1_bb1'])}>
          <line x1={bbHoleXY('g', 4).x} y1={bbHoleXY('g', 4).y} x2={bbHoleXY('g', 9).x} y2={bbHoleXY('g', 9).y} stroke="#475569" strokeWidth={2.5} />
          <rect
            x={bbHoleXY('g', 4).x + 12}
            y={bbHoleXY('g', 4).y - 10}
            width={bbHoleXY('g', 9).x - bbHoleXY('g', 4).x - 24}
            height={20}
            rx={5}
            fill={bb1F1Ok ? '#f8fafc' : '#fee2e2'}
            stroke={selectedPart === 'f1_bb1' ? '#0284c7' : bb1F1Ok ? '#475569' : '#dc2626'}
            strokeWidth={selectedPart === 'f1_bb1' ? 2.6 : 1.5}
          />
          {bb1F1Ok ? (
            <line x1={bbHoleXY('g', 4).x + 18} y1={bbHoleXY('g', 4).y} x2={bbHoleXY('g', 9).x - 18} y2={bbHoleXY('g', 4).y} stroke="#334155" strokeWidth={1.5} />
          ) : (
            <path d={`M ${bbHoleXY('g', 4).x + 20} ${bbHoleXY('g', 4).y} L ${bbHoleXY('g', 4).x + 36} ${bbHoleXY('g', 4).y - 5} M ${bbHoleXY('g', 9).x - 36} ${bbHoleXY('g', 4).y + 5} L ${bbHoleXY('g', 9).x - 20} ${bbHoleXY('g', 4).y}`} stroke="#dc2626" strokeWidth={1.8} />
          )}
          {viewOpts.showLabels && (
            <g>
              <rect x={(bbHoleXY('g', 4).x + bbHoleXY('g', 9).x) / 2 - 26} y={bbHoleXY('g', 4).y - 25} width={52} height={13} rx={3} fill="#ffffff" stroke="#e2e8f0" strokeWidth={0.7} />
              <text x={(bbHoleXY('g', 4).x + bbHoleXY('g', 9).x) / 2} y={bbHoleXY('g', 4).y - 16} textAnchor="middle" fill={bb1F1Ok ? '#0f172a' : '#dc2626'} fontSize="8.5" fontWeight="700">
                F1 T1A {bb1F1Ok ? '' : 'OPEN'}
              </text>
            </g>
          )}
        </g>

        <g onClick={pickPart('r_lim')} className="cursor-pointer" style={litStyle(['r_lim'])}>
          <line x1={bbHoleXY('h', 9).x} y1={bbHoleXY('h', 9).y} x2={bbHoleXY('h', 14).x} y2={bbHoleXY('h', 14).y} stroke="#475569" strokeWidth={2.5} />
          {state.rLimMode === '2r2' || state.rLimMode === '2k2_wrong' ? (
            <g>
              <rect
                x={bbHoleXY('h', 9).x + 14}
                y={bbHoleXY('h', 9).y - 9}
                width={bbHoleXY('h', 14).x - bbHoleXY('h', 9).x - 28}
                height={18}
                rx={6}
                fill={state.rLimMode === '2r2' ? '#fde68a' : '#93c5fd'}
                stroke={selectedPart === 'r_lim' ? '#0284c7' : '#92400e'}
                strokeWidth={selectedPart === 'r_lim' ? 2.6 : 1.3}
              />
              <rect x={bbHoleXY('h', 9).x + 24} y={bbHoleXY('h', 9).y - 9} width={5} height={18} fill="#dc2626" />
              <rect x={bbHoleXY('h', 9).x + 34} y={bbHoleXY('h', 9).y - 9} width={5} height={18} fill="#dc2626" />
              <rect x={bbHoleXY('h', 9).x + 44} y={bbHoleXY('h', 9).y - 9} width={5} height={18} fill={state.rLimMode === '2r2' ? '#b45309' : '#dc2626'} />
              <rect x={bbHoleXY('h', 9).x + 56} y={bbHoleXY('h', 9).y - 9} width={4} height={18} fill="#ca8a04" />
            </g>
          ) : state.rLimMode === '0r_short' ? (
            <line x1={bbHoleXY('h', 9).x} y1={bbHoleXY('h', 9).y} x2={bbHoleXY('h', 14).x} y2={bbHoleXY('h', 14).y} stroke="#dc2626" strokeWidth={4} />
          ) : (
            <rect x={bbHoleXY('h', 9).x + 14} y={bbHoleXY('h', 9).y - 9} width={bbHoleXY('h', 14).x - bbHoleXY('h', 9).x - 28} height={18} rx={5} fill="#fee2e2" stroke="#dc2626" strokeDasharray="3 2" />
          )}
          {viewOpts.showLabels && (
            <g>
              <rect x={(bbHoleXY('h', 9).x + bbHoleXY('h', 14).x) / 2 - 31} y={bbHoleXY('h', 9).y - 24} width={62} height={13} rx={3} fill="#ffffff" stroke="#e2e8f0" strokeWidth={0.7} />
              <text x={(bbHoleXY('h', 9).x + bbHoleXY('h', 14).x) / 2} y={bbHoleXY('h', 9).y - 15} textAnchor="middle" fill={state.rLimMode === '2r2' ? '#0f172a' : '#dc2626'} fontSize="8.5" fontWeight="700">
                {state.rLimMode === '2r2' ? 'R_lim 2.2Ω' : state.rLimMode === '0r_short' ? '0Ω SHORT!' : state.rLimMode === '2k2_wrong' ? '2.2kΩ!' : 'OPEN'}
              </text>
            </g>
          )}
        </g>

        <g onClick={pickPart('tvs_bb1')} className="cursor-pointer" style={litStyle(['tvs_bb1'])}>
          <line x1={bbHoleXY('f', 18).x} y1={bbHoleXY('f', 18).y} x2={bbHoleXY('e', 18).x} y2={bbHoleXY('e', 18).y} stroke="#475569" strokeWidth={2.2} />
          {state.tvsMode !== 'missing' ? (
            <g>
              <rect x={bbHoleXY('f', 18).x - 9} y={bbHoleXY('f', 18).y + 4} width={18} height={30} rx={4} fill={state.tvsMode === 'p6ke15a' ? '#1e293b' : '#991b1b'} stroke={selectedPart === 'tvs_bb1' ? '#0284c7' : '#0f172a'} strokeWidth={selectedPart === 'tvs_bb1' ? 2.6 : 1.2} />
              {state.tvsMode === 'p6ke15a' && (
                <rect x={bbHoleXY('f', 18).x - 9} y={bbHoleXY('f', 18).y + 8} width={18} height={3.5} fill="#cbd5e1" />
              )}
            </g>
          ) : (
            <rect x={bbHoleXY('f', 18).x - 9} y={bbHoleXY('f', 18).y + 4} width={18} height={30} rx={4} fill="#fef2f2" stroke="#dc2626" strokeDasharray="3 2" />
          )}
          {viewOpts.showLabels && (
            <g>
              <rect x={bbHoleXY('f', 18).x + 11} y={(bbHoleXY('f', 18).y + bbHoleXY('e', 18).y) / 2 - 7} width={52} height={14} rx={3} fill="#ffffff" stroke="#e2e8f0" strokeWidth={0.7} />
              <text x={bbHoleXY('f', 18).x + 14} y={(bbHoleXY('f', 18).y + bbHoleXY('e', 18).y) / 2 + 3} fill={state.tvsMode === 'p6ke15a' ? '#0f172a' : '#dc2626'} fontSize="8.5" fontWeight="700">
                {state.tvsMode === 'p6ke15a' ? 'P6KE15A' : state.tvsMode === 'missing' ? 'NO TVS!' : 'SHORT'}
              </text>
            </g>
          )}
        </g>

        <g onClick={pickPart('c1_bb1')} className="cursor-pointer" style={litStyle(['c1_bb1'])}>
          <line x1={bbHoleXY('g', 24).x} y1={bbHoleXY('g', 24).y} x2={bbHoleXY('g', 24).x + 6} y2={bbHoleXY('g', 24).y - 12} stroke="#475569" strokeWidth={2.2} />
          <line x1={bbHoleXY('g', 26).x} y1={bbHoleXY('g', 26).y} x2={bbHoleXY('g', 26).x - 6} y2={bbHoleXY('g', 26).y - 12} stroke="#475569" strokeWidth={2.2} />
          {state.cap1Mode !== 'missing' ? (
            <g>
              <circle cx={(bbHoleXY('g', 24).x + bbHoleXY('g', 26).x) / 2} cy={bbHoleXY('g', 24).y - 16} r={19} fill={state.cap1Mode === '470uf' ? '#1e3a8a' : '#991b1b'} stroke={selectedPart === 'c1_bb1' ? '#0284c7' : '#0f172a'} strokeWidth={selectedPart === 'c1_bb1' ? 2.6 : 1.4} />
              <path d={`M ${(bbHoleXY('g', 24).x + bbHoleXY('g', 26).x) / 2 + 10} ${bbHoleXY('g', 24).y - 31} A 19 19 0 0 1 ${(bbHoleXY('g', 24).x + bbHoleXY('g', 26).x) / 2 + 10} ${bbHoleXY('g', 24).y - 1} Z`} fill="#e2e8f0" />
              <text x={(bbHoleXY('g', 24).x + bbHoleXY('g', 26).x) / 2 - 2} y={bbHoleXY('g', 24).y - 13} textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="700">470µF</text>
            </g>
          ) : (
            <circle cx={(bbHoleXY('g', 24).x + bbHoleXY('g', 26).x) / 2} cy={bbHoleXY('g', 24).y - 16} r={18} fill="#fef2f2" stroke="#dc2626" strokeDasharray="3 2" />
          )}
          {viewOpts.showLabels && (
            <g>
              <rect x={(bbHoleXY('g', 24).x + bbHoleXY('g', 26).x) / 2 - 27} y={bbHoleXY('g', 24).y + 8} width={54} height={13} rx={3} fill="#ffffff" stroke="#e2e8f0" strokeWidth={0.7} />
              <text x={(bbHoleXY('g', 24).x + bbHoleXY('g', 26).x) / 2} y={bbHoleXY('g', 24).y + 17.5} textAnchor="middle" fill={state.cap1Mode === '470uf' ? '#0f172a' : '#dc2626'} fontSize="8.5" fontWeight="700">C1 470µF</text>
            </g>
          )}
        </g>
      </BreadboardGroup>

      {/* ==================== CORE: DITRONIX IPEM PLUS 1:1 VECTOR PCB ==================== */}
      <g style={litStyle(['ipem', 'cr2032', 'tx3w', 'bb1_out', 'jp4_bus'])}>
        <IpemPlusVectorPcb
          state={state}
          res={res}
          selectedIpem={selectedPart === 'ipem'}
          selectedCr2032={selectedPart === 'cr2032'}
          onClickIpem={pickPart('ipem')}
          onClickCr2032={pickPart('cr2032')}
        />
      </g>

      {/* ==================== BB2: SH1106 OLED + C4 + PCF8574T + C5 ==================== */}
      <BreadboardGroup
        idPrefix="bb2"
        label="BB2 • OLED + PCF8574T"
        labelX={276}
        subtitle={
          res.i2cBusHealthy
            ? 'I2C OK (0x20 / 0x3C)'
            : state.pcfVariant === 'pcf8574at_0x3c'
              ? 'CLASH @ 0x3C!'
              : 'Offline'
        }
        ox={bb2.ox}
        oy={bb2.oy}
        showContinuity={viewOpts.showContinuity}
        bodyOpacity={boardBodyOpacity(['jp4_bus', 'oled', 'c4_bb2', 'pcf_bb2', 'c5_bb2', 'bb3_btns'])}
        highlightRails={rail3v3Powered ? ['T+', 'T-', 'B-'] : []}
        wireStart={wireStart}
        hoveredSocket={hoveredSocket}
        onHoverSocket={setHoveredSocket}
        onClickSocket={handleSocketClick}
      >
        <g onClick={pickPart('c4_bb2')} className="cursor-pointer" style={litStyle(['c4_bb2'])}>
          <line x1={bbHoleXY('g', 8).x} y1={bbHoleXY('g', 8).y} x2={bbHoleXY('g', 9).x} y2={bbHoleXY('g', 9).y} stroke="#475569" strokeWidth={2.2} />
          {state.c4Present ? (
            <ellipse cx={(bbHoleXY('g', 8).x + bbHoleXY('g', 9).x) / 2} cy={bbHoleXY('g', 8).y - 6} rx={9} ry={7} fill="#eab308" stroke={selectedPart === 'c4_bb2' ? '#0284c7' : '#a16207'} strokeWidth={selectedPart === 'c4_bb2' ? 2.4 : 1.2} />
          ) : (
            <ellipse cx={(bbHoleXY('g', 8).x + bbHoleXY('g', 9).x) / 2} cy={bbHoleXY('g', 8).y - 6} rx={9} ry={7} fill="#fef2f2" stroke="#dc2626" strokeDasharray="2 2" />
          )}
          {viewOpts.showLabels && (
            <g>
              <rect x={bbHoleXY('g', 6).x - 46} y={bbHoleXY('g', 6).y - 7} width={45} height={13} rx={3} fill="#ffffff" stroke="#e2e8f0" strokeWidth={0.7} />
              <text x={bbHoleXY('g', 6).x - 4} y={bbHoleXY('g', 6).y + 2} textAnchor="end" fill={state.c4Present ? '#475569' : '#dc2626'} fontSize="8.5" fontWeight="700">C4 (104)</text>
            </g>
          )}
        </g>

        <g onClick={pickPart('oled')} className="cursor-pointer" style={litStyle(['oled'])}>
          {[8, 9, 10, 11].map((c) => (
            <rect key={`oled-pin-${c}`} x={bbHoleXY('f', c).x - 2.2} y={bbHoleXY('f', c).y - 2} width={4.4} height={12} rx={1} fill={state.oledInstalled ? '#ca8a04' : '#e2e8f0'} />
          ))}
          {state.oledInstalled && state.oledPinSwapped && (
            <path d={`M ${bbHoleXY('g', 8).x} ${bbHoleXY('g', 8).y} L ${bbHoleXY('f', 9).x} ${bbHoleXY('f', 9).y} M ${bbHoleXY('g', 9).x} ${bbHoleXY('g', 9).y} L ${bbHoleXY('f', 8).x} ${bbHoleXY('f', 8).y}`} stroke="#dc2626" strokeWidth={2.4} />
          )}
          {state.oledInstalled ? (
            <g>
              <rect x={bbHoleXY('f', 6).x - 4} y={bbHoleXY('f', 6).y + 10} width={136} height={104} rx={6} fill="#1d4ed8" stroke={selectedPart === 'oled' ? '#0284c7' : state.burnedOled ? '#dc2626' : '#1e3a8a'} strokeWidth={selectedPart === 'oled' || state.burnedOled ? 2.6 : 1.5} />
              <rect x={bbHoleXY('f', 6).x + 3} y={bbHoleXY('f', 6).y + 24} width={122} height={76} rx={3} fill={state.burnedOled ? '#450a0a' : res.oledPowered ? '#0f172a' : '#1e293b'} />
              {res.oledDisplayLines.map((ln, idx) => (
                <text key={`oled-ln-${idx}`} x={bbHoleXY('f', 6).x + 10} y={bbHoleXY('f', 6).y + 41 + idx * 16.5} fill={state.burnedOled ? '#fca5a5' : res.oledPowered ? '#38bdf8' : '#64748b'} fontSize="10" fontWeight="700" fontFamily="ui-monospace, monospace">{ln}</text>
              ))}
              <text x={bbHoleXY('f', 9).x + 12} y={bbHoleXY('f', 6).y + 20} textAnchor="middle" fill="#e0f2fe" fontSize="8" fontWeight="700">1.3&quot; SH1106 0x3C</text>
            </g>
          ) : (
            <rect x={bbHoleXY('f', 6).x} y={bbHoleXY('f', 6).y + 10} width={128} height={100} rx={6} fill="#fef2f2" stroke="#dc2626" strokeDasharray="4 3" />
          )}
        </g>

        <g onClick={pickPart('c5_bb2')} className="cursor-pointer" style={litStyle(['c5_bb2'])}>
          <line x1={bbHoleXY('h', 16).x} y1={bbHoleXY('h', 16).y} x2={bbHoleXY('h', 17).x} y2={bbHoleXY('h', 17).y} stroke="#475569" strokeWidth={2.2} />
          {state.c5Present ? (
            <ellipse cx={(bbHoleXY('h', 16).x + bbHoleXY('h', 17).x) / 2} cy={bbHoleXY('h', 16).y - 6} rx={9} ry={7} fill="#eab308" stroke={selectedPart === 'c5_bb2' ? '#0284c7' : '#a16207'} strokeWidth={selectedPart === 'c5_bb2' ? 2.4 : 1.2} />
          ) : (
            <ellipse cx={(bbHoleXY('h', 16).x + bbHoleXY('h', 17).x) / 2} cy={bbHoleXY('h', 16).y - 6} rx={9} ry={7} fill="#fef2f2" stroke="#dc2626" strokeDasharray="2 2" />
          )}
          {viewOpts.showLabels && (
            <g>
              <rect x={bbHoleXY('h', 15).x - 46} y={bbHoleXY('h', 15).y - 15} width={45} height={13} rx={3} fill="#ffffff" stroke="#e2e8f0" strokeWidth={0.7} />
              <text x={bbHoleXY('h', 15).x - 4} y={bbHoleXY('h', 15).y - 6} textAnchor="end" fill={state.c5Present ? '#475569' : '#dc2626'} fontSize="8.5" fontWeight="700">C5 (104)</text>
            </g>
          )}
        </g>

        <g onClick={pickPart('pcf_bb2')} className="cursor-pointer" style={litStyle(['pcf_bb2'])}>
          {[17, 18, 19, 20, 21, 22, 23, 24].map((c) => (
            <g key={`pcf-pin-${c}`}>
              <rect x={bbHoleXY('f', c).x - 2} y={bbHoleXY('f', c).y - 2} width={4} height={9} fill="#94a3b8" />
              <rect x={bbHoleXY('e', c).x - 2} y={bbHoleXY('e', c).y - 7} width={4} height={9} fill="#94a3b8" />
            </g>
          ))}
          {state.pcfVariant !== 'missing' ? (
            <g>
              <rect x={bbHoleXY('f', 17).x - 6} y={bbHoleXY('f', 17).y + 4} width={7 * 19 + 12} height={30} rx={3} fill={state.pcfVariant === 'pcf8574at_0x3c' ? '#7f1d1d' : '#1e293b'} stroke={selectedPart === 'pcf_bb2' ? '#0284c7' : '#0f172a'} strokeWidth={selectedPart === 'pcf_bb2' ? 2.6 : 1.2} />
              <path d={`M ${bbHoleXY('f', 17).x - 6} ${bbHoleXY('f', 17).y + 14} A 5 5 0 0 1 ${bbHoleXY('f', 17).x - 6} ${bbHoleXY('f', 17).y + 24}`} fill="#475569" />
              <text x={(bbHoleXY('f', 17).x + bbHoleXY('f', 24).x) / 2} y={bbHoleXY('f', 17).y + 22} textAnchor="middle" fill="#f8fafc" fontSize="9" fontWeight="700" fontFamily="monospace">
                {state.pcfVariant === 'pcf8574t_0x20' ? 'PCF8574T (0x20)' : 'PCF8574AT (0x3C CLASH!)'}
              </text>
            </g>
          ) : (
            <rect x={bbHoleXY('f', 17).x - 6} y={bbHoleXY('f', 17).y + 4} width={7 * 19 + 12} height={30} rx={3} fill="#fef2f2" stroke="#dc2626" strokeDasharray="3 2" />
          )}
        </g>
      </BreadboardGroup>

      {/* ==================== BB3: TACTILE BUTTONS + R1-R3 + C6-C8 ==================== */}
      <BreadboardGroup
        idPrefix="bb3"
        label=""
        ox={bb3.ox}
        oy={bb3.oy}
        showContinuity={viewOpts.showContinuity}
        bodyOpacity={boardBodyOpacity(['pcf_bb2', 'bb3_btns'])}
        highlightRails={rail3v3Powered ? ['T+', 'T-'] : []}
        wireStart={wireStart}
        hoveredSocket={hoveredSocket}
        onHoverSocket={setHoveredSocket}
        onClickSocket={handleSocketClick}
      >
        {(
          [
            { key: 'up', label: 'UP (P0)', vccCol: 3, sigCol: 4, capGndCol: 5, swGndCol: 6, color: '#059669' },
            { key: 'select', label: 'SELECT (P1)', vccCol: 14, sigCol: 15, capGndCol: 16, swGndCol: 17, color: '#ea580c' },
            { key: 'down', label: 'DOWN (P2)', vccCol: 21, sigCol: 22, capGndCol: 23, swGndCol: 24, color: '#4f46e5' },
          ] as const
        ).map((b, idx) => {
          const leftPin = bbHoleXY('f', b.sigCol);
          const rightPin = bbHoleXY('e', b.swGndCol);
          return (
            <g key={`btn-grp-${b.key}`} style={litStyle(['bb3_btns'])}>
              <g onClick={pickPart('bb3_btns')} className="cursor-pointer">
                <line x1={bbHoleXY('h', b.vccCol).x} y1={bbHoleXY('h', b.vccCol).y} x2={bbHoleXY('h', b.sigCol).x} y2={bbHoleXY('h', b.sigCol).y} stroke="#475569" strokeWidth={2.2} />
                {state.rPullupsPresent ? (
                  <rect x={bbHoleXY('h', b.vccCol).x + 2} y={bbHoleXY('h', b.vccCol).y - 5} width={15} height={10} rx={3} fill="#93c5fd" stroke="#1e40af" strokeWidth={1} />
                ) : (
                  <rect x={bbHoleXY('h', b.vccCol).x + 2} y={bbHoleXY('h', b.vccCol).y - 5} width={15} height={10} rx={3} fill="#fef2f2" stroke="#dc2626" strokeDasharray="2 2" />
                )}
                {viewOpts.showLabels && (
                  <text x={bbHoleXY('h', b.vccCol).x - 6} y={bbHoleXY('h', b.vccCol).y + 3} textAnchor="end" fill="#475569" fontSize="7.5" fontWeight="700">
                    R{idx + 1} 10k
                  </text>
                )}
              </g>

              <g onClick={pickPart('bb3_btns')} className="cursor-pointer">
                <line x1={bbHoleXY('i', b.sigCol).x} y1={bbHoleXY('i', b.sigCol).y} x2={bbHoleXY('i', b.capGndCol).x} y2={bbHoleXY('i', b.capGndCol).y} stroke="#475569" strokeWidth={2.2} />
                {state.cDebouncePresent ? (
                  <ellipse cx={(bbHoleXY('i', b.sigCol).x + bbHoleXY('i', b.capGndCol).x) / 2} cy={bbHoleXY('i', b.sigCol).y - 4} rx={8} ry={6} fill="#eab308" stroke="#a16207" strokeWidth={1} />
                ) : (
                  <ellipse cx={(bbHoleXY('i', b.sigCol).x + bbHoleXY('i', b.capGndCol).x) / 2} cy={bbHoleXY('i', b.sigCol).y - 4} rx={8} ry={6} fill="#fef2f2" stroke="#dc2626" strokeDasharray="2 2" />
                )}
              </g>

              <g
                onClick={(e) => {
                  e.stopPropagation();
                  onPressButton(b.key);
                }}
                className="cursor-pointer"
              >
                <rect x={leftPin.x - 4} y={leftPin.y - 3} width={rightPin.x - leftPin.x + 8} height={rightPin.y - leftPin.y + 6} rx={5} fill="#e2e8f0" stroke="#475569" strokeWidth={1.5} />
                <circle cx={(leftPin.x + rightPin.x) / 2} cy={(leftPin.y + rightPin.y) / 2} r={12} fill={b.color} stroke="#ffffff" strokeWidth={1.6} />
                <text x={(leftPin.x + rightPin.x) / 2} y={bbHoleXY('b', b.sigCol).y + 12} textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="700">{b.label}</text>
              </g>
            </g>
          );
        })}

        <text x={4} y={BB_H + 15} fill="#0f172a" fontSize="11.5" fontWeight="700">
          BB3 • TACTILE BUTTONS + R1–R3 (10kΩ) + C6–C8 (104)
        </text>
        <text x={BB_W - 4} y={BB_H + 15} textAnchor="end" fill="#64748b" fontSize="9.5" fontWeight="600" fontFamily="monospace">
          {!state.rPullupsPresent ? 'EMI FLOATING!' : !state.cDebouncePresent ? 'NO 104 CHATTER!' : 'Click UP/SEL/DOWN or R1–R3'}
        </text>
      </BreadboardGroup>

      {/* ==================== STAGE 3: UTILITY PANEL, TRS JACKS & PARALLEL BREAKER BRANCHES ==================== */}
      {[
        { p: ct1P, n: ct1N, jy: 910, xOff: 0 },
        { p: ct2P, n: ct2N, jy: 1005, xOff: 16 },
        { p: ct3P, n: ct3N, jy: 1100, xOff: 32 },
      ].map((tr, idx) => {
        const vx = 1396 + tr.xOff;
        return (
          <g key={`ct-pair-${idx}`}>
            <Wire d={`M ${tr.p.x} ${tr.p.y} L ${vx} ${tr.p.y} L ${vx} ${tr.jy - 6} L 1358 ${tr.jy - 6}`} color="#0f766e" width={2.6} connectedParts={['ipem', 'trs_jacks', 'ct_clamps']} selectedPart={selectedPart} />
            <Wire d={`M ${tr.n.x} ${tr.n.y} L ${vx - 6} ${tr.n.y} L ${vx - 6} ${tr.jy + 6} L 1358 ${tr.jy + 6}`} color="#64748b" width={2.4} connectedParts={['ipem', 'trs_jacks', 'ct_clamps']} selectedPart={selectedPart} />
          </g>
        );
      })}

      {/* 3x TRS Jacks */}
      <g onClick={pickPart('trs_jacks')} className="cursor-pointer" style={litStyle(['trs_jacks'])}>
        <rect x={1330} y={866} width={140} height={292} rx={10} fill="#ffffff" stroke={selectedPart === 'trs_jacks' ? '#0284c7' : !state.trsSleevesIsolated ? '#dc2626' : '#cbd5e1'} strokeWidth={selectedPart === 'trs_jacks' || !state.trsSleevesIsolated ? 2.6 : 1.4} />
        <text x={1400} y={886} textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="700">3.5mm TRS JACKS</text>
        {!state.trsSleevesIsolated && (
          <line x1={1408} y1={910} x2={1408} y2={1100} stroke="#dc2626" strokeWidth={5} opacity={0.75} />
        )}
        {[
          { y: 910, lbl: 'CH1 • CT1 MAIN' },
          { y: 1005, lbl: 'CH2 • CT2 CB1' },
          { y: 1100, lbl: 'CH3 • CT3 CB2' },
        ].map((jk, i) => (
          <g key={`jack-${i}`}>
            <rect x={1344} y={jk.y - 15} width={112} height={30} rx={6} fill="#f8fafc" stroke={state.trsSleevesIsolated ? '#94a3b8' : '#dc2626'} />
            <circle cx={1408} cy={jk.y} r={8.5} fill="#e2e8f0" stroke={state.trsSleevesIsolated ? '#334155' : '#dc2626'} strokeWidth={2} />
            <circle cx={1408} cy={jk.y} r={3.5} fill="#0f172a" />
            <text x={1400} y={jk.y + 26} textAnchor="middle" fill="#475569" fontSize="8.5" fontWeight="700" fontFamily="monospace">{jk.lbl}</text>
          </g>
        ))}
        {!state.trsSleevesIsolated && (
          <text x={1400} y={1149} textAnchor="middle" fill="#dc2626" fontSize="8.5" fontWeight="800">SLEEVES SHORTED (+367%)</text>
        )}
      </g>

      {/* Orthogonal CT Sensor Leads */}
      <Wire d="M 1470 910 L 1606 910" color="#0f766e" width={2.8} dashed={state.ctClampWiring === 'unplugged_live'} connectedParts={['trs_jacks', 'ct_clamps']} selectedPart={selectedPart} />
      <Wire d="M 1470 1005 L 1510 1005 L 1510 858 L 1900 858 L 1900 910" color="#0f766e" width={2.8} dashed={state.ctClampWiring === 'unplugged_live'} connectedParts={['trs_jacks', 'ct_clamps']} selectedPart={selectedPart} />
      <Wire d="M 1470 1100 L 1525 1100 L 1525 1178 L 1900 1178 L 1900 1060" color="#0f766e" width={2.8} dashed={state.ctClampWiring === 'unplugged_live'} connectedParts={['trs_jacks', 'ct_clamps']} selectedPart={selectedPart} />

      {/* Parallel Breaker Mains Bus & Neutral */}
      <Wire d="M 1554 910 L 1700 910" color="#dc2626" width={4.2} pulse={mainsLive} connectedParts={['ct_clamps', 'loads']} selectedPart={selectedPart} />
      <circle cx={1700} cy={910} r={5.5} fill="#dc2626" style={litStyle(['ct_clamps', 'loads'])} />
      <Wire d="M 1700 910 L 2040 910" color="#dc2626" width={3.8} pulse={mainsLive && (state.loadPreset === 'fan' || state.loadPreset === 'both')} connectedParts={['ct_clamps', 'loads']} selectedPart={selectedPart} />
      <Wire d="M 1700 910 L 1700 1050 L 2040 1050" color="#dc2626" width={3.8} pulse={mainsLive && (state.loadPreset === 'kettle' || state.loadPreset === 'both')} connectedParts={['ct_clamps', 'loads']} selectedPart={selectedPart} />

      {state.ctClampWiring === 'l_plus_n' ? (
        <Wire d="M 1554 924 L 1700 924 L 2040 924 M 1700 924 L 1700 1064 L 2040 1064" color="#2563eb" width={3} connectedParts={['ct_clamps', 'loads']} selectedPart={selectedPart} />
      ) : (
        <Wire d="M 1554 1152 L 2005 1152 L 2005 1064 L 2040 1064 M 2005 1152 L 2005 924 L 2040 924" color="#2563eb" width={3.2} connectedParts={['ct_clamps', 'loads']} selectedPart={selectedPart} />
      )}
      <text x={1650} y={1169} fill="#1d4ed8" fontSize="9.5" fontWeight="700" style={litStyle(['ct_clamps', 'loads'])}>
        MAIN NEUTRAL ({state.ctClampWiring === 'l_plus_n' ? 'LOOPED INSIDE CTs = 0W!' : 'OUTSIDE CTs'})
      </text>

      {/* DIN Breakers CB1 & CB2 */}
      <g style={litStyle(['loads'])}>
        <rect x={1740} y={880} width={76} height={58} rx={6} fill="#ffffff" stroke="#cbd5e1" strokeWidth={1.5} />
        <text x={1778} y={899} textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="800">CB1 10A</text>
        <rect x={1758} y={908} width={40} height={18} rx={3} fill={state.loadPreset === 'fan' || state.loadPreset === 'both' ? '#16a34a' : '#94a3b8'} />
        <text x={1778} y={920} textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="700">{state.loadPreset === 'fan' || state.loadPreset === 'both' ? 'ON' : 'OFF'}</text>

        <rect x={1740} y={1020} width={76} height={58} rx={6} fill="#ffffff" stroke="#cbd5e1" strokeWidth={1.5} />
        <text x={1778} y={1039} textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="800">CB2 20A</text>
        <rect x={1758} y={1048} width={40} height={18} rx={3} fill={state.loadPreset === 'kettle' || state.loadPreset === 'both' ? '#16a34a' : '#94a3b8'} />
        <text x={1778} y={1060} textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="700">{state.loadPreset === 'kettle' || state.loadPreset === 'both' ? 'ON' : 'OFF'}</text>
      </g>

      <g style={litStyle(['ct_clamps', 'loads'])}>
        <Stage3UtilityAndLoads
          state={state}
          res={res}
          mainsLive={mainsLive}
          selectedPart={selectedPart}
          onSelectPart={(p) => {
            onSelectWire(null);
            onSelectPart(selectedPart === p ? null : p);
          }}
          onToggleLoad={onToggleLoad}
        />
      </g>

      {/* ==================== ALL USER / NETLIST WIRES (CLICKABLE & EDITABLE) ==================== */}
      {wires.map((w) => (
        <Wire
          key={w.id}
          d={buildWirePath(w)}
          color={w.color}
          width={w.width ?? 3.2}
          pulse={wirePulseActive(w)}
          connectedParts={w.parts as PartId[] | undefined}
          selectedPart={selectedPart}
          selectedWire={selectedWireId === w.id}
          onClick={(e) => {
            e.stopPropagation();
            if (dragRef.current.moved) return;
            onSelectPart(null);
            onSelectWire(selectedWireId === w.id ? null : w.id);
          }}
        />
      ))}

      {/* ==================== CLICKABLE HARDWARE SOCKETS ON MODULES ==================== */}
      {Object.keys(MODULE_SOCKETS).map((sid) => (
        <TerminalSocket
          key={sid}
          socketId={sid}
          wireStart={wireStart}
          hoveredSocket={hoveredSocket}
          onHover={setHoveredSocket}
          onClick={(id) => handleSocketClick(id)}
        />
      ))}

      {/* ==================== LIVE RUBBER-BAND WIRE PREVIEW WHEN WIRING ==================== */}
      {wireStart && (cursorPt || hoveredSocket) && (
        <g style={{ pointerEvents: 'none' }}>
          {(() => {
            const p0 = getSocketXY(wireStart);
            const p1 = hoveredSocket ? getSocketXY(hoveredSocket) : cursorPt!;
            const mx = (p0.x + p1.x) / 2;
            const my = (p0.y + p1.y) / 2 - 22;
            const d = `M ${p0.x} ${p0.y} Q ${mx} ${my} ${p1.x} ${p1.y}`;
            return (
              <>
                <path d={d} fill="none" stroke="#ffffff" strokeWidth={6} strokeLinecap="round" opacity={0.9} />
                <path d={d} fill="none" stroke={wireColor} strokeWidth={3.5} strokeLinecap="round" strokeDasharray="6 4" />
                <circle cx={p1.x} cy={p1.y} r={5} fill={hoveredSocket ? '#16a34a' : wireColor} stroke="#ffffff" strokeWidth={1.5} />
              </>
            );
          })()}
        </g>
      )}

      {/* ==================== FLOATING PIN TOOLTIP ==================== */}
      {hoveredSocket && cursorPt && (
        <g transform={`translate(${cursorPt.x + 14}, ${cursorPt.y - 24})`} style={{ pointerEvents: 'none' }}>
          <rect x={0} y={0} width={148} height={22} rx={5} fill="#0f172a" opacity={0.9} />
          <text x={8} y={14.5} fill="#ffffff" fontSize="9.5" fontWeight="700" fontFamily="ui-monospace, monospace">
            {getSocketLabel(hoveredSocket)}
          </text>
        </g>
      )}
    </svg>

    {/* Crisp Always-Available Floating Zoom Controls (+ / - / Fit) */}
    <div className="pointer-events-auto absolute bottom-4 right-4 z-30 flex items-center gap-1 rounded-xl border border-slate-300 bg-white/95 p-1 shadow-lg backdrop-blur">
      <button
        onClick={() => zoomAt(0.76)}
        className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 hover:text-slate-900"
        title="Zoom In (+)"
        aria-label="Zoom In"
      >
        <Plus className="h-4 w-4" />
      </button>
      <button
        onClick={() => setVb(ZONE_BOXES.all)}
        className="min-w-[46px] rounded-md px-1.5 py-1 text-center font-mono text-[11px] font-bold text-slate-700 hover:bg-slate-100"
        title="Reset to 100% Fit All (0)"
      >
        {zoomPct}%
      </button>
      <button
        onClick={() => zoomAt(1.32)}
        className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 hover:text-slate-900"
        title="Zoom Out (-)"
        aria-label="Zoom Out"
      >
        <Minus className="h-4 w-4" />
      </button>
      <div className="mx-0.5 h-4 w-px bg-slate-200" />
      <button
        onClick={() => setVb(ZONE_BOXES.all)}
        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900"
        title="Fit whole circuit"
      >
        <Maximize2 className="h-3 w-3" /> Fit
      </button>
    </div>
  </div>
  );
};
