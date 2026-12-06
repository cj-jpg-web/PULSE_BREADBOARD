import React, { useState } from 'react';

export type BbRow = 'j' | 'i' | 'h' | 'g' | 'f' | 'e' | 'd' | 'c' | 'b' | 'a';
export type BbRail = 'T-' | 'T+' | 'B+' | 'B-';

export const BB_W = 636;
export const BB_H = 314;
export const BB_X0 = 42;
export const BB_PITCH = 19;

export const RAIL_GROUPS: readonly (readonly number[])[] = [
  [2, 3, 4, 5, 6],
  [8, 9, 10, 11, 12],
  [14, 15, 16, 17, 18],
  [20, 21, 22, 23, 24],
  [26, 27, 28, 29, 30],
];

export const RAIL_COLS: readonly number[] = RAIL_GROUPS.flat();

export const TOP_ROWS: readonly BbRow[] = ['j', 'i', 'h', 'g', 'f'];
export const BOT_ROWS: readonly BbRow[] = ['e', 'd', 'c', 'b', 'a'];

const ROW_Y: Record<BbRow | BbRail, number> = {
  'T-': 20,
  'T+': 37,
  j: 66,
  i: 84,
  h: 102,
  g: 120,
  f: 138,
  e: 176,
  d: 194,
  c: 212,
  b: 230,
  a: 248,
  'B+': 277,
  'B-': 294,
};

/**
 * Computes exact SVG hole center (x, y) on the 400-tie-point breadboard.
 * For rails ('T-', 'T+', 'B+', 'B-'), pass the exact column number from RAIL_COLS (2..6, 8..12, 14..18, 20..24, 26..30).
 */
export function bbHoleXY(rowOrRail: BbRow | BbRail, col: number): { x: number; y: number } {
  const clamped = Math.max(1, Math.min(30, col));
  return {
    x: BB_X0 + (clamped - 1) * BB_PITCH,
    y: ROW_Y[rowOrRail],
  };
}

interface BreadboardGroupProps {
  idPrefix: string;
  label: string;
  subtitle?: string;
  ox?: number;
  oy?: number;
  highlightCols?: number[];
  highlightRails?: BbRail[];
  showContinuity?: boolean;
  bodyOpacity?: number;
  labelX?: number;
  subtitleX?: number;
  wireStart?: string | null;
  hoveredSocket?: string | null;
  onHoverSocket?: (socketId: string | null) => void;
  onClickSocket?: (socketId: string, e: React.MouseEvent) => void;
  children?: React.ReactNode;
}

export const BreadboardGroup: React.FC<BreadboardGroupProps> = ({
  idPrefix,
  label,
  subtitle,
  ox = 0,
  oy = 0,
  highlightCols = [],
  highlightRails = [],
  showContinuity = true,
  bodyOpacity = 1,
  labelX = 4,
  subtitleX = BB_W - 4,
  wireStart,
  hoveredSocket,
  onHoverSocket,
  onClickSocket,
  children,
}) => {
  const [hoveredTarget, setHoveredTarget] = useState<{
    kind: 'strip';
    side: 'top' | 'bot';
    col: number;
  } | {
    kind: 'rail';
    rail: BbRail;
  } | null>(null);

  const isHighlightedCol = (side: 'top' | 'bot', col: number) =>
    showContinuity &&
    ((hoveredTarget?.kind === 'strip' && hoveredTarget.side === side && hoveredTarget.col === col) ||
      highlightCols.includes(col));

  const isHighlightedRail = (rail: BbRail) =>
    showContinuity &&
    ((hoveredTarget?.kind === 'rail' && hoveredTarget.rail === rail) ||
      highlightRails.includes(rail));

  const cols = Array.from({ length: 30 }, (_, i) => i + 1);

  return (
    <g transform={`translate(${ox}, ${oy})`} id={`${idPrefix}-board`}>
      <g style={{ opacity: bodyOpacity, transition: 'opacity 200ms ease' }}>
      {/* Crisp breadboard header badge above plastic body */}
      <g transform="translate(0, -10)">
        <text
          x={labelX}
          y={0}
          fill="#0f172a"
          fontSize="12"
          fontWeight="700"
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {label}
        </text>
        {subtitle && (
          <text
            x={subtitleX}
            y={0}
            textAnchor="end"
            fill="#64748b"
            fontSize="10"
            fontWeight="600"
            fontFamily="ui-monospace, monospace"
          >
            {subtitle}
          </text>
        )}
      </g>

      {/* White / Off-white ABS breadboard plastic shell */}
      <rect
        x={0}
        y={0}
        width={BB_W}
        height={BB_H}
        rx={10}
        fill="#f8fafc"
        stroke="#cbd5e1"
        strokeWidth={1.5}
      />
      <rect
        x={4}
        y={4}
        width={BB_W - 8}
        height={BB_H - 8}
        rx={7}
        fill="#ffffff"
        stroke="#e2e8f0"
        strokeWidth={1}
      />

      {/* Top Power Rails band */}
      <rect x={8} y={6} width={BB_W - 16} height={41} rx={4} fill="#f8fafc" />
      <line x1={22} y1={11} x2={BB_W - 22} y2={11} stroke="#2563eb" strokeWidth={1.8} opacity={0.75} />
      <line x1={22} y1={45} x2={BB_W - 22} y2={45} stroke="#dc2626" strokeWidth={1.8} opacity={0.75} />
      <text x={15} y={24} fill="#2563eb" fontSize="13" fontWeight="800" textAnchor="middle">
        -
      </text>
      <text x={15} y={41} fill="#dc2626" fontSize="12" fontWeight="800" textAnchor="middle">
        +
      </text>
      <text x={BB_W - 15} y={24} fill="#2563eb" fontSize="13" fontWeight="800" textAnchor="middle">
        -
      </text>
      <text x={BB_W - 15} y={41} fill="#dc2626" fontSize="12" fontWeight="800" textAnchor="middle">
        +
      </text>

      {/* Bottom Power Rails band */}
      <rect x={8} y={BB_H - 47} width={BB_W - 16} height={41} rx={4} fill="#f8fafc" />
      <line x1={22} y1={BB_H - 45} x2={BB_W - 22} y2={BB_H - 45} stroke="#dc2626" strokeWidth={1.8} opacity={0.75} />
      <line x1={22} y1={BB_H - 11} x2={BB_W - 22} y2={BB_H - 11} stroke="#2563eb" strokeWidth={1.8} opacity={0.75} />
      <text x={15} y={281} fill="#dc2626" fontSize="12" fontWeight="800" textAnchor="middle">
        +
      </text>
      <text x={15} y={298} fill="#2563eb" fontSize="13" fontWeight="800" textAnchor="middle">
        -
      </text>
      <text x={BB_W - 15} y={281} fill="#dc2626" fontSize="12" fontWeight="800" textAnchor="middle">
        +
      </text>
      <text x={BB_W - 15} y={298} fill="#2563eb" fontSize="13" fontWeight="800" textAnchor="middle">
        -
      </text>

      {/* Center DIP Channel / Ravine */}
      <rect x={12} y={149} width={BB_W - 24} height={16} rx={3} fill="#e2e8f0" stroke="#cbd5e1" strokeWidth={0.8} />
      <line x1={16} y1={157} x2={BB_W - 16} y2={157} stroke="#cbd5e1" strokeWidth={0.7} />

      {/* Rail Continuity Backlights */}
      {(['T-', 'T+', 'B+', 'B-'] as const).map((rail) =>
        isHighlightedRail(rail) ? (
          <rect
            key={`${idPrefix}-hl-${rail}`}
            x={BB_X0 + BB_PITCH - 8}
            y={ROW_Y[rail] - 6}
            width={28 * BB_PITCH + 16}
            height={12}
            rx={5}
            fill="rgba(22,163,74,0.16)"
            stroke="#16a34a"
            strokeWidth={1.2}
          />
        ) : null
      )}

      {/* Aligned Power Rail Holes (5 clusters of 5 matching columns 2..6 .. 26..30) */}
      {(['T-', 'T+', 'B+', 'B-'] as const).map((rail) =>
        RAIL_COLS.map((col) => {
          const { x, y } = bbHoleXY(rail, col);
          const sid = `${idPrefix}:${rail}:${col}`;
          const isPicked = wireStart === sid;
          const isHov = hoveredSocket === sid;
          const active = isHighlightedRail(rail) || isPicked || isHov;
          return (
            <g
              key={`${idPrefix}-${rail}-${col}`}
              onMouseEnter={() => {
                setHoveredTarget({ kind: 'rail', rail });
                onHoverSocket?.(sid);
              }}
              onMouseLeave={() => {
                setHoveredTarget(null);
                onHoverSocket?.(null);
              }}
              onClick={(e) => {
                if (onClickSocket) {
                  e.stopPropagation();
                  onClickSocket(sid, e);
                }
              }}
              className="cursor-crosshair"
            >
              <rect x={x - 5.5} y={y - 5.5} width={11} height={11} fill="transparent" />
              <rect
                x={x - 3.2}
                y={y - 3.2}
                width={6.4}
                height={6.4}
                rx={1.2}
                fill={isPicked ? '#0284c7' : isHov ? '#16a34a' : '#1e293b'}
                stroke={isPicked ? '#0284c7' : active ? '#16a34a' : '#cbd5e1'}
                strokeWidth={isPicked || isHov ? 1.8 : active ? 1.3 : 0.7}
              />
            </g>
          );
        })
      )}

      {/* Column Numbers + Vertical 5-Hole Strip Continuity */}
      {cols.map((col) => {
        const x = BB_X0 + (col - 1) * BB_PITCH;
        const isMajor = col === 1 || col % 5 === 0;
        const topActive = isHighlightedCol('top', col);
        const botActive = isHighlightedCol('bot', col);
        return (
          <g key={`${idPrefix}-col-${col}`}>
            <text
              x={x}
              y={56}
              textAnchor="middle"
              fill={isMajor ? '#334155' : '#94a3b8'}
              fontSize={isMajor ? '8.5' : '7'}
              fontWeight={isMajor ? '700' : '500'}
              fontFamily="ui-monospace, monospace"
            >
              {col}
            </text>
            <text
              x={x}
              y={263}
              textAnchor="middle"
              fill={isMajor ? '#334155' : '#94a3b8'}
              fontSize={isMajor ? '8.5' : '7'}
              fontWeight={isMajor ? '700' : '500'}
              fontFamily="ui-monospace, monospace"
            >
              {col}
            </text>

            {topActive && (
              <rect
                x={x - 6}
                y={ROW_Y.j - 6}
                width={12}
                height={ROW_Y.f - ROW_Y.j + 12}
                rx={4}
                fill="rgba(22,163,74,0.16)"
                stroke="#16a34a"
                strokeWidth={1.1}
              />
            )}
            {botActive && (
              <rect
                x={x - 6}
                y={ROW_Y.e - 6}
                width={12}
                height={ROW_Y.a - ROW_Y.e + 12}
                rx={4}
                fill="rgba(22,163,74,0.16)"
                stroke="#16a34a"
                strokeWidth={1.1}
              />
            )}

            {TOP_ROWS.map((row) => {
              const { y } = bbHoleXY(row, col);
              const sid = `${idPrefix}:${row}:${col}`;
              const isPicked = wireStart === sid;
              const isHov = hoveredSocket === sid;
              return (
                <g
                  key={`${idPrefix}-${row}${col}`}
                  onMouseEnter={() => {
                    setHoveredTarget({ kind: 'strip', side: 'top', col });
                    onHoverSocket?.(sid);
                  }}
                  onMouseLeave={() => {
                    setHoveredTarget(null);
                    onHoverSocket?.(null);
                  }}
                  onClick={(e) => {
                    if (onClickSocket) {
                      e.stopPropagation();
                      onClickSocket(sid, e);
                    }
                  }}
                  className="cursor-crosshair"
                >
                  <rect x={x - 5.5} y={y - 5.5} width={11} height={11} fill="transparent" />
                  <rect
                    x={x - 3.1}
                    y={y - 3.1}
                    width={6.2}
                    height={6.2}
                    rx={1.1}
                    fill={isPicked ? '#0284c7' : isHov ? '#16a34a' : '#1e293b'}
                    stroke={isPicked ? '#0284c7' : topActive || isHov ? '#16a34a' : '#cbd5e1'}
                    strokeWidth={isPicked || isHov ? 1.8 : topActive ? 1.2 : 0.7}
                  />
                </g>
              );
            })}

            {BOT_ROWS.map((row) => {
              const { y } = bbHoleXY(row, col);
              const sid = `${idPrefix}:${row}:${col}`;
              const isPicked = wireStart === sid;
              const isHov = hoveredSocket === sid;
              return (
                <g
                  key={`${idPrefix}-${row}${col}`}
                  onMouseEnter={() => {
                    setHoveredTarget({ kind: 'strip', side: 'bot', col });
                    onHoverSocket?.(sid);
                  }}
                  onMouseLeave={() => {
                    setHoveredTarget(null);
                    onHoverSocket?.(null);
                  }}
                  onClick={(e) => {
                    if (onClickSocket) {
                      e.stopPropagation();
                      onClickSocket(sid, e);
                    }
                  }}
                  className="cursor-crosshair"
                >
                  <rect x={x - 5.5} y={y - 5.5} width={11} height={11} fill="transparent" />
                  <rect
                    x={x - 3.1}
                    y={y - 3.1}
                    width={6.2}
                    height={6.2}
                    rx={1.1}
                    fill={isPicked ? '#0284c7' : isHov ? '#16a34a' : '#1e293b'}
                    stroke={isPicked ? '#0284c7' : botActive || isHov ? '#16a34a' : '#cbd5e1'}
                    strokeWidth={isPicked || isHov ? 1.8 : botActive ? 1.2 : 0.7}
                  />
                </g>
              );
            })}
          </g>
        );
      })}

      {/* Row Letters Left & Right */}
      {[...TOP_ROWS, ...BOT_ROWS].map((row) => {
        const y = ROW_Y[row];
        return (
          <g key={`${idPrefix}-lbl-${row}`}>
            <text
              x={19}
              y={y + 3}
              textAnchor="middle"
              fill="#64748b"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {row}
            </text>
            <text
              x={BB_W - 19}
              y={y + 3}
              textAnchor="middle"
              fill="#64748b"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {row}
            </text>
          </g>
        );
      })}
      </g>

      {/* Seated Components & Wires Layer */}
      {children}
    </g>
  );
};
