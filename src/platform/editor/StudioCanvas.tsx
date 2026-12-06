import React, { useMemo, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import type {
  CircuitProjectV1,
  PlacedComponentV1,
  WireConnectionV1,
} from '../schema/types';
import type { ComponentRegistry } from '../registry/ComponentRegistry';
import type { ComponentOperatingStateData } from '../sim/protocol';
import {
  PITCH_PX,
  getComponentPinWorldXY,
  isBreadboardDefinition,
  snapToGridPx,
} from './geometry';
import { ComponentSvgRenderer } from './renderers/ComponentSvgRenderer';
import { StudioBreadboardSvg } from './renderers/StudioBreadboardSvg';
import type { StudioToolMode } from './StudioToolbar';
import { useSvgViewport } from './useSvgViewport';

export interface TerminalEndpoint {
  componentInstanceId: string;
  pinId: string;
}

interface StudioCanvasProps {
  project: CircuitProjectV1;
  registry: ComponentRegistry;
  toolMode: StudioToolMode;
  wireColor: string;
  wireStart: TerminalEndpoint | null;
  selectedComponentId: string | null;
  selectedWireId: string | null;
  operatingStates: Record<string, ComponentOperatingStateData>;
  onSelectComponent: (id: string | null) => void;
  onSelectWire: (id: string | null) => void;
  onDropNewComponent: (definitionId: string, worldX: number, worldY: number) => void;
  onMoveComponent: (instanceId: string, x: number, y: number) => void;
  onTerminalClick: (endpoint: TerminalEndpoint) => void;
  onUpdateWireWaypoints: (wireId: string, waypoints: { x: number; y: number }[]) => void;
  onToggleInteractive: (instanceId: string) => void;
}

const INITIAL_VIEWBOX = { x: -40, y: -40, w: 1200, h: 720 };

function endpointKey(ep: TerminalEndpoint): string {
  return `${ep.componentInstanceId}:${ep.pinId}`;
}

export const StudioCanvas: React.FC<StudioCanvasProps> = ({
  project,
  registry,
  toolMode,
  wireColor,
  wireStart,
  selectedComponentId,
  selectedWireId,
  operatingStates,
  onSelectComponent,
  onSelectWire,
  onDropNewComponent,
  onMoveComponent,
  onTerminalClick,
  onUpdateWireWaypoints,
  onToggleInteractive,
}) => {
  const {
    vb,
    svgRef,
    toWorldXY,
    zoomAt,
    resetView,
    startPan,
    updatePan,
    endPan,
    zoomPct,
  } = useSvgViewport(INITIAL_VIEWBOX);

  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);
  const [hoveredTerminal, setHoveredTerminal] = useState<TerminalEndpoint | null>(null);
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number } | null>(null);

  const [dragState, setDragState] = useState<
    | {
        kind: 'component';
        instanceId: string;
        startWorldX: number;
        startWorldY: number;
        origX: number;
        origY: number;
      }
    | {
        kind: 'wire_waypoint';
        wireId: string;
      }
    | null
  >(null);

  const compMap = useMemo(() => {
    const m = new Map<string, PlacedComponentV1>();
    for (const c of project.components) m.set(c.instanceId, c);
    return m;
  }, [project.components]);

  const breadboards = useMemo(
    () => project.components.filter((c) => isBreadboardDefinition(c.definitionId)),
    [project.components]
  );
  const regularComponents = useMemo(
    () => project.components.filter((c) => !isBreadboardDefinition(c.definitionId)),
    [project.components]
  );

  const resolveEndpointXY = (ep: TerminalEndpoint): { x: number; y: number } | null => {
    const comp = compMap.get(ep.componentInstanceId);
    if (!comp) return null;
    const def = registry.get(comp.definitionId);
    if (!def) return null;
    return getComponentPinWorldXY(comp, def, ep.pinId);
  };

  const buildWireSvgPath = (
    w: WireConnectionV1
  ): { d: string; mid: { x: number; y: number } } | null => {
    const p0 = resolveEndpointXY(w.from);
    const p1 = resolveEndpointXY(w.to);
    if (!p0 || !p1) return null;
    if (w.waypoints && w.waypoints.length > 0) {
      const segs = [
        `M ${p0.x} ${p0.y}`,
        ...w.waypoints.map((pt) => `L ${pt.x} ${pt.y}`),
        `L ${p1.x} ${p1.y}`,
      ];
      return {
        d: segs.join(' '),
        mid: w.waypoints[0],
      };
    }
    const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    if (dist < 18) {
      return {
        d: `M ${p0.x} ${p0.y} L ${p1.x} ${p1.y}`,
        mid: { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 },
      };
    }
    const mx = (p0.x + p1.x) / 2;
    const my = (p0.y + p1.y) / 2 - Math.min(28, dist * 0.14);
    return {
      d: `M ${p0.x} ${p0.y} Q ${mx} ${my} ${p1.x} ${p1.y}`,
      mid: {
        x: 0.25 * p0.x + 0.5 * mx + 0.25 * p1.x,
        y: 0.25 * p0.y + 0.5 * my + 0.25 * p1.y,
      },
    };
  };

  const wireStartKey = wireStart ? endpointKey(wireStart) : null;
  const hoveredTerminalKey = hoveredTerminal ? endpointKey(hoveredTerminal) : null;

  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    startPan(e);
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const world = toWorldXY(e.clientX, e.clientY);
    setCursorWorld(world);

    if (dragState?.kind === 'component') {
      const dx = snapToGridPx(world.x - dragState.startWorldX);
      const dy = snapToGridPx(world.y - dragState.startWorldY);
      onMoveComponent(dragState.instanceId, dragState.origX + dx, dragState.origY + dy);
      return;
    }

    if (dragState?.kind === 'wire_waypoint') {
      onUpdateWireWaypoints(dragState.wireId, [
        { x: snapToGridPx(world.x), y: snapToGridPx(world.y) },
      ]);
      return;
    }

    updatePan(e);
  };

  const handleSvgMouseUp = () => {
    if (dragState) {
      setDragState(null);
      return;
    }
    endPan();
  };

  return (
    <div
      className="relative flex-1 overflow-hidden bg-white"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-pulse-component')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        const defId = e.dataTransfer.getData('application/x-pulse-component');
        if (!defId) return;
        e.preventDefault();
        const world = toWorldXY(e.clientX, e.clientY);
        onDropNewComponent(defId, snapToGridPx(world.x), snapToGridPx(world.y));
      }}
    >
      <svg
        ref={svgRef}
        data-studio-canvas="true"
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        className={`cad-grid h-full w-full touch-none select-none ${
          toolMode === 'wire' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
        onMouseDown={handleSvgMouseDown}
        onMouseMove={handleSvgMouseMove}
        onMouseUp={handleSvgMouseUp}
        onClick={() => {
          const moved = endPan();
          if (moved) return;
          onSelectComponent(null);
          onSelectWire(null);
        }}
      >
        {/* Subtle 2.54 mm grid pattern aligned to PITCH_PX = 18 */}
        <defs>
          <pattern
            id="studio-pitch-grid"
            width={PITCH_PX}
            height={PITCH_PX}
            patternUnits="userSpaceOnUse"
          >
            <circle cx={0} cy={0} r={0.8} fill="#cbd5e1" opacity={0.75} />
          </pattern>
        </defs>
        <rect x={-4000} y={-4000} width={10000} height={10000} fill="url(#studio-pitch-grid)" />

        {/* Layer 1: Breadboards */}
        {breadboards.map((board) => (
          <StudioBreadboardSvg
            key={board.instanceId}
            board={board}
            selected={selectedComponentId === board.instanceId}
            hoveredGroupId={hoveredGroupId}
            hoveredTerminalKey={hoveredTerminalKey}
            wireStartKey={wireStartKey}
            onSelectBoard={() => {
              onSelectWire(null);
              onSelectComponent(board.instanceId);
            }}
            onStartDragBoard={(e) => {
              if (toolMode !== 'select' || e.button !== 0) return;
              e.stopPropagation();
              const world = toWorldXY(e.clientX, e.clientY);
              onSelectWire(null);
              onSelectComponent(board.instanceId);
              setDragState({
                kind: 'component',
                instanceId: board.instanceId,
                startWorldX: world.x,
                startWorldY: world.y,
                origX: board.x,
                origY: board.y,
              });
            }}
            onHoverHole={(holeId, grp) => {
              setHoveredGroupId(grp);
              setHoveredTerminal(
                holeId ? { componentInstanceId: board.instanceId, pinId: holeId } : null
              );
            }}
            onClickHole={(holeId) => {
              onTerminalClick({ componentInstanceId: board.instanceId, pinId: holeId });
            }}
          />
        ))}

        {/* Layer 2: Placed Electronic Components */}
        {regularComponents.map((comp) => {
          const def = registry.get(comp.definitionId);
          if (!def) return null;
          return (
            <ComponentSvgRenderer
              key={comp.instanceId}
              instance={comp}
              definition={def}
              selected={selectedComponentId === comp.instanceId}
              operatingState={operatingStates[comp.instanceId]}
              hoveredTerminalKey={hoveredTerminalKey}
              wireStartKey={wireStartKey}
              onSelect={() => {
                onSelectWire(null);
                onSelectComponent(comp.instanceId);
              }}
              onStartDrag={(e) => {
                if (toolMode !== 'select' || e.button !== 0) return;
                e.stopPropagation();
                const world = toWorldXY(e.clientX, e.clientY);
                onSelectWire(null);
                onSelectComponent(comp.instanceId);
                setDragState({
                  kind: 'component',
                  instanceId: comp.instanceId,
                  startWorldX: world.x,
                  startWorldY: world.y,
                  origX: comp.x,
                  origY: comp.y,
                });
              }}
              onToggleInteractive={() => onToggleInteractive(comp.instanceId)}
              onHoverPin={(pinId) => {
                setHoveredTerminal(
                  pinId ? { componentInstanceId: comp.instanceId, pinId } : null
                );
              }}
              onClickPin={(pinId) => {
                onTerminalClick({ componentInstanceId: comp.instanceId, pinId });
              }}
            />
          );
        })}

        {/* Layer 3: Committed Wires (non-blocking in Wire mode so multi-branch pin/hole clicks always hit terminals) */}
        {project.connections.map((w) => {
          const geom = buildWireSvgPath(w);
          if (!geom) return null;
          const isSelected = selectedWireId === w.id;
          return (
            <g
              key={w.id}
              data-wire-id={w.id}
              style={{
                pointerEvents: toolMode === 'wire' || wireStart ? 'none' : 'auto',
              }}
              className="cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                onSelectComponent(null);
                onSelectWire(isSelected ? null : w.id);
              }}
            >
              <path
                d={geom.d}
                fill="none"
                stroke="transparent"
                strokeWidth={12}
                strokeLinecap="round"
              />
              <path
                d={geom.d}
                fill="none"
                stroke={isSelected ? '#38bdf8' : '#ffffff'}
                strokeWidth={isSelected ? 7.5 : 5.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={geom.d}
                fill="none"
                stroke={w.color}
                strokeWidth={3.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={w.wireKind === 'resistive' ? '6 3' : undefined}
              />
              {isSelected && (
                <circle
                  cx={geom.mid.x}
                  cy={geom.mid.y}
                  r={6}
                  fill="#0284c7"
                  stroke="#ffffff"
                  strokeWidth={2}
                  className="cursor-move"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setDragState({ kind: 'wire_waypoint', wireId: w.id });
                  }}
                />
              )}
            </g>
          );
        })}

        {/* Layer 4: Live Rubber-Band Wire Drawing Preview */}
        {wireStart &&
          (() => {
            const p0 = resolveEndpointXY(wireStart);
            const p1 = hoveredTerminal
              ? resolveEndpointXY(hoveredTerminal)
              : cursorWorld;
            if (!p0 || !p1) return null;
            const isSelf =
              hoveredTerminal !== null &&
              endpointKey(hoveredTerminal) === endpointKey(wireStart);
            const isSnapValid = hoveredTerminal !== null && !isSelf;
            const previewColor = isSelf
              ? '#dc2626'
              : isSnapValid
                ? '#16a34a'
                : wireColor;
            const d = `M ${p0.x} ${p0.y} L ${p1.x} ${p1.y}`;
            return (
              <g style={{ pointerEvents: 'none' }}>
                <path
                  d={d}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={5.5}
                  strokeLinecap="round"
                />
                <path
                  d={d}
                  fill="none"
                  stroke={previewColor}
                  strokeWidth={3}
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                />
                <circle
                  cx={p1.x}
                  cy={p1.y}
                  r={5}
                  fill={previewColor}
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
              </g>
            );
          })()}

        {/* Floating Terminal Tooltip */}
        {hoveredTerminal && cursorWorld && (
          <g
            transform={`translate(${cursorWorld.x + 14}, ${cursorWorld.y - 24})`}
            style={{ pointerEvents: 'none' }}
          >
            <rect x={0} y={0} width={168} height={22} rx={5} fill="#0f172a" opacity={0.9} />
            <text
              x={8}
              y={14.5}
              fill="#ffffff"
              fontSize="9.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {hoveredTerminal.componentInstanceId}:{hoveredTerminal.pinId}
            </text>
          </g>
        )}
      </svg>

      {/* Bottom-left Wire Drawing Hint */}
      {wireStart && (
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg border border-sky-200 bg-white/95 px-3 py-1.5 text-xs font-semibold text-sky-900 shadow-md">
          Wiring from <code className="font-mono">{wireStart.componentInstanceId}:{wireStart.pinId}</code> → click destination pin/hole (Esc to cancel)
        </div>
      )}

      {/* Bottom-right Zoom Controls */}
      <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-md">
        <button
          type="button"
          onClick={() => zoomAt(0.78)}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
          title="Zoom In"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={resetView}
          className="min-w-[44px] rounded-md px-1.5 py-1 font-mono text-[11px] font-bold text-slate-700 hover:bg-slate-100"
          title="Reset Zoom"
        >
          {zoomPct}%
        </button>
        <button
          type="button"
          onClick={() => zoomAt(1.28)}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
          title="Zoom Out"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={resetView}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          title="Fit Canvas"
        >
          <Maximize2 className="h-3 w-3" /> Fit
        </button>
      </div>
    </div>
  );
};
