import { BOARD_ORIGINS, IPEM_RECT } from '../engine/netlist';
import { BbRail, BbRow, bbHoleXY, RAIL_COLS, TOP_ROWS, BOT_ROWS } from './BreadboardSvg';

export interface SocketInfo {
  id: string;
  x: number;
  y: number;
  label: string;
  board?: 'bb1' | 'bb2' | 'bb3' | 'module';
}

const LX = IPEM_RECT.x + IPEM_RECT.w * 0.048;
const RX = IPEM_RECT.x + IPEM_RECT.w * 0.955;
const JP4_X = IPEM_RECT.x + IPEM_RECT.w * 0.211;

export const MODULE_SOCKETS: Record<string, SocketInfo> = {
  'avidus:pos': { id: 'avidus:pos', x: 500, y: 784, label: 'AVIDUS +12.6V OUT', board: 'module' },
  'avidus:neg': { id: 'avidus:neg', x: 500, y: 812, label: 'AVIDUS GND (-)', board: 'module' },

  'tx3w:p1': { id: 'tx3w:p1', x: 606, y: 134, label: '3W Tx 230V PRI (L)', board: 'module' },
  'tx3w:p2': { id: 'tx3w:p2', x: 606, y: 176, label: '3W Tx 230V PRI (N)', board: 'module' },
  'tx3w:s1': { id: 'tx3w:s1', x: 822, y: 148, label: '3W Tx 12V SEC 1', board: 'module' },
  'tx3w:s2': { id: 'tx3w:s2', x: 822, y: 174, label: '3W Tx 12V SEC 2', board: 'module' },

  'ipem:AC1': { id: 'ipem:AC1', x: LX, y: IPEM_RECT.y + IPEM_RECT.h * 0.688, label: 'IPEM TB11 AC_V1', board: 'module' },
  'ipem:AC2': { id: 'ipem:AC2', x: LX, y: IPEM_RECT.y + IPEM_RECT.h * 0.768, label: 'IPEM TB11 GND(AC)', board: 'module' },
  'ipem:DC+': { id: 'ipem:DC+', x: LX, y: IPEM_RECT.y + IPEM_RECT.h * 0.855, label: 'IPEM TB6 DC+ (12V)', board: 'module' },
  'ipem:DCGND': { id: 'ipem:DCGND', x: LX, y: IPEM_RECT.y + IPEM_RECT.h * 0.938, label: 'IPEM TB6 GND(DC)', board: 'module' },

  'ipem:JP4_SDA': { id: 'ipem:JP4_SDA', x: JP4_X, y: IPEM_RECT.y + IPEM_RECT.h * 0.436, label: 'JP4 Pin4 SDA (GP2)', board: 'module' },
  'ipem:JP4_SCL': { id: 'ipem:JP4_SCL', x: JP4_X, y: IPEM_RECT.y + IPEM_RECT.h * 0.473, label: 'JP4 Pin3 SCL (GP3)', board: 'module' },
  'ipem:JP4_3V3': { id: 'ipem:JP4_3V3', x: JP4_X, y: IPEM_RECT.y + IPEM_RECT.h * 0.511, label: 'JP4 Pin2 +3V3', board: 'module' },
  'ipem:JP4_GND': { id: 'ipem:JP4_GND', x: JP4_X, y: IPEM_RECT.y + IPEM_RECT.h * 0.550, label: 'JP4 Pin1 GND', board: 'module' },

  'ipem:CT3N': { id: 'ipem:CT3N', x: RX, y: IPEM_RECT.y + IPEM_RECT.h * 0.370, label: 'TB8 CT3N (3N)', board: 'module' },
  'ipem:CT3P': { id: 'ipem:CT3P', x: RX, y: IPEM_RECT.y + IPEM_RECT.h * 0.450, label: 'TB8 CT3P (3P)', board: 'module' },
  'ipem:CT2N': { id: 'ipem:CT2N', x: RX, y: IPEM_RECT.y + IPEM_RECT.h * 0.530, label: 'TB9 CT2N (2N)', board: 'module' },
  'ipem:CT2P': { id: 'ipem:CT2P', x: RX, y: IPEM_RECT.y + IPEM_RECT.h * 0.610, label: 'TB9 CT2P (2P)', board: 'module' },
  'ipem:CT1N': { id: 'ipem:CT1N', x: RX, y: IPEM_RECT.y + IPEM_RECT.h * 0.690, label: 'TB10 CT1N (1N)', board: 'module' },
  'ipem:CT1P': { id: 'ipem:CT1P', x: RX, y: IPEM_RECT.y + IPEM_RECT.h * 0.770, label: 'TB10 CT1P (1P)', board: 'module' },
};

/**
 * Resolves any wire endpoint ID (e.g. 'bb1:j:4', 'bb2:T+:17', 'ipem:DC+') to exact world SVG coordinates.
 */
export function getSocketXY(id: string): { x: number; y: number } {
  if (MODULE_SOCKETS[id]) {
    return { x: MODULE_SOCKETS[id].x, y: MODULE_SOCKETS[id].y };
  }
  const parts = id.split(':');
  if (parts.length === 3) {
    const [board, row, colStr] = parts;
    const col = Number(colStr);
    if (board === 'bb1' || board === 'bb2' || board === 'bb3') {
      const origin = BOARD_ORIGINS[board];
      const local = bbHoleXY(row as BbRow | BbRail, col);
      return { x: origin.ox + local.x, y: origin.oy + local.y };
    }
  }
  return { x: 0, y: 0 };
}

export function getSocketLabel(id: string): string {
  if (MODULE_SOCKETS[id]) return MODULE_SOCKETS[id].label;
  const parts = id.split(':');
  if (parts.length === 3) {
    return `${parts[0].toUpperCase()} • ${parts[2]}${parts[1]}`;
  }
  return id;
}

export function getAllBreadboardSockets(board: 'bb1' | 'bb2' | 'bb3'): SocketInfo[] {
  const res: SocketInfo[] = [];
  const origin = BOARD_ORIGINS[board];
  for (const r of ['T-', 'T+', 'B+', 'B-'] as BbRail[]) {
    for (const c of RAIL_COLS) {
      const local = bbHoleXY(r, c);
      res.push({
        id: `${board}:${r}:${c}`,
        x: origin.ox + local.x,
        y: origin.oy + local.y,
        label: `${board.toUpperCase()} Rail ${r} (Col ${c})`,
        board,
      });
    }
  }
  for (let c = 1; c <= 30; c++) {
    for (const r of [...TOP_ROWS, ...BOT_ROWS]) {
      const local = bbHoleXY(r, c);
      res.push({
        id: `${board}:${r}:${c}`,
        x: origin.ox + local.x,
        y: origin.oy + local.y,
        label: `${board.toUpperCase()} Pin ${c}${r}`,
        board,
      });
    }
  }
  return res;
}
