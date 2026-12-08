import React from 'react';
import type { BreadboardRailSegmentation, PlacedComponentV1 } from '../../schema/types';
import {
  BB_ALL_ROWS,
  BB_BOT_ROWS,
  BB_ROW_GRID_Y,
  BB_TOP_ROWS,
  PITCH_PX,
  getEffectiveBreadboardProfile,
  resolveBreadboardGroupId,
} from '../geometry';
import { voltageToColor } from '../vizMath';

interface StudioBreadboardSvgProps {
  board: PlacedComponentV1;
  selected: boolean;
  hoveredGroupId: string | null;
  hoveredTerminalKey: string | null;
  wireStartKey: string | null;
  showVoltageOverlay?: boolean;
  terminalVoltages?: Record<string, number> | null;
  onSelectBoard: (e: React.MouseEvent) => void;
  onStartDragBoard: (e: React.MouseEvent) => void;
  onHoverHole: (holeId: string | null, groupId: string | null) => void;
  onClickHole: (holeId: string, e: React.MouseEvent) => void;
}

function getRailSegments(
  seg: BreadboardRailSegmentation,
  cols: number
): [number, number][] {
  if (seg.kind === 'continuous') return [[1, cols]];
  if (seg.kind === 'center_split') {
    const split = seg.split_after_col ?? Math.floor(cols / 2);
    return [
      [1, split],
      [split + 1, cols],
    ];
  }
  return seg.ranges && seg.ranges.length > 0 ? seg.ranges : [[1, cols]];
}

export const StudioBreadboardSvg: React.FC<StudioBreadboardSvgProps> = ({
  board,
  selected,
  hoveredGroupId,
  hoveredTerminalKey,
  wireStartKey,
  showVoltageOverlay = false,
  terminalVoltages,
  onSelectBoard,
  onStartDragBoard,
  onHoverHole,
  onClickHole,
}) => {
  const profile = getEffectiveBreadboardProfile(board);
  const cols = profile.columns;
  const width = (cols + 3) * PITCH_PX;
  const height = 20 * PITCH_PX;

  const trenchY = 9.5 * PITCH_PX;
  const railRows: { row: 'T-' | 'T+' | 'B+' | 'B-'; color: string; sign: string }[] = [
    { row: 'T-', color: '#2563eb', sign: '-' },
    { row: 'T+', color: '#dc2626', sign: '+' },
    { row: 'B+', color: '#dc2626', sign: '+' },
    { row: 'B-', color: '#2563eb', sign: '-' },
  ];

  return (
    <g
      transform={`translate(${board.x}, ${board.y}) rotate(${board.rotationDeg})`}
      data-component-id={board.instanceId}
    >
      {/* Breadboard outer body */}
      <rect
        x={2}
        y={2}
        width={width}
        height={height}
        rx={10}
        fill="#cbd5e1"
        opacity={0.45}
      />
      <rect
        x={0}
        y={0}
        width={width}
        height={height}
        rx={10}
        fill="#f8fafc"
        stroke={selected ? '#0284c7' : '#94a3b8'}
        strokeWidth={selected ? 2.8 : 1.5}
        className="cursor-move"
        onMouseDown={onStartDragBoard}
        onClick={(e) => {
          e.stopPropagation();
          onSelectBoard(e);
        }}
      />

      {/* Board header label */}
      <text
        x={width / 2}
        y={11}
        textAnchor="middle"
        fill="#475569"
        fontSize="8.5"
        fontWeight="800"
        fontFamily="ui-monospace, monospace"
        style={{ pointerEvents: 'none' }}
      >
        {board.label ?? board.instanceId} • {cols === 63 ? '830-PT' : '400-PT'} ({profile.railSegmentation.kind.replace('_', ' ').toUpperCase()})
      </text>

      {/* Center ravine trench */}
      <rect
        x={1.2 * PITCH_PX}
        y={trenchY - 9}
        width={(cols + 0.6) * PITCH_PX}
        height={18}
        rx={3}
        fill="#e2e8f0"
        stroke="#cbd5e1"
        strokeWidth={0.9}
        style={{ pointerEvents: 'none' }}
      />

      {/* Power rail guide lines reflecting exact segmentation */}
      {railRows.map(({ row, color, sign }) => {
        const y = BB_ROW_GRID_Y[row] * PITCH_PX;
        const seg = profile.railOverrides?.[row] ?? profile.railSegmentation;
        const ranges = getRailSegments(seg, cols);
        const lineY = row === 'T-' || row === 'B+' ? y - 9 : y + 9;
        return (
          <g key={`rail-guide-${row}`} style={{ pointerEvents: 'none' }}>
            <text
              x={14}
              y={y + 3}
              textAnchor="middle"
              fill={color}
              fontSize="10"
              fontWeight="800"
              fontFamily="ui-monospace, monospace"
            >
              {sign}
            </text>
            {ranges.map(([c1, c2], idx) => (
              <line
                key={`seg-${row}-${idx}`}
                x1={(c1 + 1) * PITCH_PX - 5}
                y1={lineY}
                x2={(c2 + 1) * PITCH_PX + 5}
                y2={lineY}
                stroke={color}
                strokeWidth={1.6}
                opacity={0.75}
              />
            ))}
            {showVoltageOverlay &&
              ranges.map(([c1, c2], idx) => {
                let segV: number | undefined;
                if (terminalVoltages) {
                  for (let c = c1; c <= c2; c += 1) {
                    const v = terminalVoltages[`${board.instanceId}:${row}:${c}`];
                    if (typeof v === 'number' && Number.isFinite(v)) {
                      segV = v;
                      break;
                    }
                  }
                }
                const midX = (((c1 + c2) / 2) + 1) * PITCH_PX;
                const colColor = voltageToColor(segV);
                const lbl = typeof segV === 'number' ? `${segV.toFixed(2)}V` : 'UNDEF';
                return (
                  <g
                    key={`rail-v-${row}-${idx}`}
                    transform={`translate(${midX - 28}, ${lineY - 6})`}
                    data-rail-voltage-badge={`${board.instanceId}:${row}:${idx}`}
                  >
                    <rect
                      x={0}
                      y={0}
                      width={56}
                      height={12}
                      rx={3}
                      fill="#0f172a"
                      opacity={0.88}
                      stroke={colColor}
                      strokeWidth={0.9}
                    />
                    <text
                      x={28}
                      y={8.5}
                      textAnchor="middle"
                      fill={colColor}
                      fontSize="7"
                      fontWeight="700"
                      fontFamily="ui-monospace, monospace"
                    >
                      {row} {lbl}
                    </text>
                  </g>
                );
              })}
          </g>
        );
      })}

      {/* Row labels */}
      {[...BB_TOP_ROWS, ...BB_BOT_ROWS].map((row) => (
        <g key={`row-lbl-${row}`} style={{ pointerEvents: 'none' }}>
          <text
            x={14}
            y={BB_ROW_GRID_Y[row] * PITCH_PX + 3}
            textAnchor="middle"
            fill="#64748b"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            {row}
          </text>
          <text
            x={width - 14}
            y={BB_ROW_GRID_Y[row] * PITCH_PX + 3}
            textAnchor="middle"
            fill="#64748b"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            {row}
          </text>
        </g>
      ))}

      {/* Column index numbers & conductive strip hover backdrops */}
      {Array.from({ length: cols }, (_, i) => i + 1).map((col) => {
        const cx = (col + 1) * PITCH_PX;
        const showNum = col === 1 || col % 5 === 0 || col === cols;
        const topGrp = `${board.instanceId}:top:${col}`;
        const botGrp = `${board.instanceId}:bot:${col}`;
        const topLit = hoveredGroupId === topGrp;
        const botLit = hoveredGroupId === botGrp;

        return (
          <g key={`col-${col}`}>
            {showNum && (
              <text
                x={cx}
                y={3.25 * PITCH_PX}
                textAnchor="middle"
                fill="#475569"
                fontSize="8"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
                style={{ pointerEvents: 'none' }}
              >
                {col}
              </text>
            )}
            {topLit && (
              <rect
                x={cx - 6}
                y={BB_ROW_GRID_Y.j * PITCH_PX - 6}
                width={12}
                height={(BB_ROW_GRID_Y.f - BB_ROW_GRID_Y.j) * PITCH_PX + 12}
                rx={4}
                fill="rgba(22,163,74,0.16)"
                stroke="#16a34a"
                strokeWidth={1.2}
                style={{ pointerEvents: 'none' }}
              />
            )}
            {botLit && (
              <rect
                x={cx - 6}
                y={BB_ROW_GRID_Y.e * PITCH_PX - 6}
                width={12}
                height={(BB_ROW_GRID_Y.a - BB_ROW_GRID_Y.e) * PITCH_PX + 12}
                rx={4}
                fill="rgba(22,163,74,0.16)"
                stroke="#16a34a"
                strokeWidth={1.2}
                style={{ pointerEvents: 'none' }}
              />
            )}
          </g>
        );
      })}

      {/* Interactive holes */}
      {BB_ALL_ROWS.map((row) =>
        Array.from({ length: cols }, (_, i) => i + 1).map((col) => {
          const holeId = `${row}:${col}`;
          const grp = resolveBreadboardGroupId(board.instanceId, profile, holeId);
          if (!grp) return null;
          const cx = (col + 1) * PITCH_PX;
          const cy = BB_ROW_GRID_Y[row] * PITCH_PX;
          const termKey = `${board.instanceId}:${holeId}`;
          const isPicked = wireStartKey === termKey;
          const isHovered = hoveredTerminalKey === termKey;
          const isGroupLit = hoveredGroupId === grp;

          return (
            <g
              key={holeId}
              data-terminal-key={termKey}
              onMouseEnter={() => onHoverHole(holeId, grp)}
              onMouseLeave={() => onHoverHole(null, null)}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onClickHole(holeId, e);
              }}
              className="cursor-crosshair"
            >
              <rect x={cx - 7} y={cy - 7} width={14} height={14} fill="transparent" />
              <rect
                x={cx - 3.2}
                y={cy - 3.2}
                width={6.4}
                height={6.4}
                rx={1.2}
                fill={
                  isPicked
                    ? '#0284c7'
                    : isHovered
                      ? '#16a34a'
                      : isGroupLit
                        ? '#15803d'
                        : '#1e293b'
                }
                stroke={
                  isPicked
                    ? '#0284c7'
                    : isHovered || isGroupLit
                      ? '#22c55e'
                      : '#cbd5e1'
                }
                strokeWidth={isPicked || isHovered ? 1.8 : 0.7}
              />
            </g>
          );
        })
      )}
    </g>
  );
};
