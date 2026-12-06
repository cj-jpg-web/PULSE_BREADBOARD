import { DiagnosticEvent, SimFaultState } from './types';

export interface BenchWire {
  id: string;
  from: string;
  to: string;
  color: string;
  width?: number;
  parts?: string[];
  kind?: 'power' | 'signal' | 'hv' | 'ct';
  /** Optional clean intermediate bends (world SVG coords) for tidy pre-dressed bench layout */
  waypoints?: { x: number; y: number }[];
}

export const BOARD_ORIGINS = {
  bb1: { ox: 550, oy: 720 },
  bb2: { ox: 1485, oy: 98 },
  bb3: { ox: 1485, oy: 480 },
} as const;

export const IPEM_RECT = { x: 890, y: 175, w: 494, h: 380 } as const;

class UnionFind {
  private parent = new Map<string, string>();

  find(x: string): string {
    if (!this.parent.has(x)) {
      this.parent.set(x, x);
      return x;
    }
    let root = x;
    while (this.parent.get(root) !== root) {
      root = this.parent.get(root)!;
    }
    let cur = x;
    while (cur !== root) {
      const nxt = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = nxt;
    }
    return root;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }

  connected(a: string, b: string): boolean {
    return this.find(a) === this.find(b);
  }
}

/**
 * Builds canonical breadboard strip/rail equivalence for any socket id like 'bb1:j:4' or 'bb2:T+:17'.
 * Non-breadboard terminals (e.g. 'ipem:DC+', 'avidus:pos') return themselves.
 */
export function resolveBoardInternalGroup(id: string): string {
  const parts = id.split(':');
  if (parts.length !== 3) return id;
  const [board, row, col] = parts;
  if (board !== 'bb1' && board !== 'bb2' && board !== 'bb3') return id;
  if (row === 'T+' || row === 'T-' || row === 'B+' || row === 'B-') {
    return `${board}:rail:${row}`;
  }
  if (row === 'j' || row === 'i' || row === 'h' || row === 'g' || row === 'f') {
    return `${board}:top:${col}`;
  }
  if (row === 'e' || row === 'd' || row === 'c' || row === 'b' || row === 'a') {
    return `${board}:bot:${col}`;
  }
  return id;
}

export function createDefaultWires(): BenchWire[] {
  return [
    // ==================== BB1: AVIDUS -> BB1 -> IPEM TB6 ====================
    { id: 'w-av-pos', from: 'avidus:pos', to: 'bb1:j:4', color: '#dc2626', width: 3.8, kind: 'power', parts: ['avidus', 'f1_bb1'], waypoints: [{ x: 525, y: 784 }, { x: 525, y: 786 }] },
    { id: 'w-av-neg', from: 'avidus:neg', to: 'bb1:T-:4', color: '#1e293b', width: 3.8, kind: 'power', parts: ['avidus', 'f1_bb1', 'tvs_bb1', 'c1_bb1', 'bb1_out'], waypoints: [{ x: 516, y: 812 }, { x: 516, y: 740 }] },
    { id: 'w-bb1-gnd-tie', from: 'bb1:T-:2', to: 'bb1:B-:2', color: '#1e293b', width: 2.6, kind: 'power', parts: ['tvs_bb1', 'c1_bb1', 'bb1_out'] },
    { id: 'w-bb1-14j-tp', from: 'bb1:j:14', to: 'bb1:T+:14', color: '#dc2626', width: 3.0, kind: 'power', parts: ['r_lim', 'tvs_bb1', 'c1_bb1', 'bb1_out'] },
    { id: 'w-bb1-tvs-tp', from: 'bb1:T+:18', to: 'bb1:j:18', color: '#dc2626', width: 2.8, kind: 'power', parts: ['tvs_bb1'] },
    { id: 'w-bb1-tvs-bm', from: 'bb1:a:18', to: 'bb1:B-:18', color: '#1e293b', width: 2.8, kind: 'power', parts: ['tvs_bb1'] },
    { id: 'w-bb1-c1-tp', from: 'bb1:T+:24', to: 'bb1:j:24', color: '#dc2626', width: 2.8, kind: 'power', parts: ['c1_bb1'] },
    { id: 'w-bb1-c1-tm', from: 'bb1:j:26', to: 'bb1:T-:26', color: '#1e293b', width: 2.8, kind: 'power', parts: ['c1_bb1'] },
    {
      id: 'w-bb1-out-pos',
      from: 'bb1:T+:30',
      to: 'ipem:DC+',
      color: '#dc2626',
      width: 3.8,
      kind: 'power',
      parts: ['bb1_out', 'c1_bb1', 'ipem'],
      waypoints: [{ x: 1143, y: 632 }, { x: 856, y: 632 }, { x: 856, y: 500 }],
    },
    {
      id: 'w-bb1-out-neg',
      from: 'bb1:T-:29',
      to: 'ipem:DCGND',
      color: '#1e293b',
      width: 3.6,
      kind: 'power',
      parts: ['bb1_out', 'c1_bb1', 'ipem'],
      waypoints: [{ x: 1124, y: 648 }, { x: 870, y: 648 }, { x: 870, y: 531 }],
    },

    // ==================== 3W Tx -> IPEM AC_V1 ====================
    {
      id: 'w-tx-ac1',
      from: 'tx3w:s1',
      to: 'ipem:AC1',
      color: '#d97706',
      width: 3.6,
      kind: 'hv',
      parts: ['tx3w', 'ipem'],
      waypoints: [{ x: 840, y: 148 }, { x: 840, y: 436 }],
    },
    {
      id: 'w-tx-ac2',
      from: 'tx3w:s2',
      to: 'ipem:AC2',
      color: '#b45309',
      width: 3.6,
      kind: 'hv',
      parts: ['tx3w', 'ipem'],
      waypoints: [{ x: 854, y: 174 }, { x: 854, y: 467 }],
    },

    // ==================== IPEM JP4 -> BB2 (Direct Rail Entry for GND/+3V3, Strip for SCL/SDA!) ====================
    {
      id: 'w-jp4-gnd',
      from: 'ipem:JP4_GND',
      to: 'bb2:T-:8',
      color: '#1e293b',
      width: 3.0,
      kind: 'signal',
      parts: ['jp4_bus', 'ipem', 'oled'],
      waypoints: [{ x: 966, y: 384 }, { x: 966, y: 74 }, { x: 1660, y: 74 }],
    },
    {
      id: 'w-jp4-3v3',
      from: 'ipem:JP4_3V3',
      to: 'bb2:T+:9',
      color: '#dc2626',
      width: 3.0,
      kind: 'power',
      parts: ['jp4_bus', 'ipem', 'oled'],
      waypoints: [{ x: 956, y: 369 }, { x: 956, y: 64 }, { x: 1679, y: 64 }],
    },
    {
      id: 'w-jp4-scl',
      from: 'ipem:JP4_SCL',
      to: 'bb2:j:10',
      color: '#0284c7',
      width: 3.0,
      kind: 'signal',
      parts: ['jp4_bus', 'ipem', 'oled'],
      waypoints: [{ x: 946, y: 355 }, { x: 946, y: 54 }, { x: 1698, y: 54 }],
    },
    {
      id: 'w-jp4-sda',
      from: 'ipem:JP4_SDA',
      to: 'bb2:j:11',
      color: '#9333ea',
      width: 3.0,
      kind: 'signal',
      parts: ['jp4_bus', 'ipem', 'oled'],
      waypoints: [{ x: 936, y: 341 }, { x: 936, y: 44 }, { x: 1717, y: 44 }],
    },

    // ==================== BB2 INTERNAL WIRING ====================
    { id: 'w-bb2-gnd-tie', from: 'bb2:T-:2', to: 'bb2:B-:2', color: '#1e293b', width: 2.6, kind: 'power', parts: ['oled', 'pcf_bb2', 'bb3_btns'] },
    { id: 'w-bb2-oled-gnd', from: 'bb2:T-:8', to: 'bb2:i:8', color: '#1e293b', width: 2.6, kind: 'power', parts: ['jp4_bus', 'oled', 'c4_bb2'] },
    { id: 'w-bb2-oled-vcc', from: 'bb2:T+:9', to: 'bb2:i:9', color: '#dc2626', width: 2.6, kind: 'power', parts: ['jp4_bus', 'oled', 'c4_bb2'] },
    { id: 'w-bb2-scl', from: 'bb2:i:10', to: 'bb2:i:19', color: '#0284c7', width: 2.8, kind: 'signal', parts: ['oled', 'pcf_bb2'] },
    { id: 'w-bb2-sda', from: 'bb2:g:11', to: 'bb2:g:18', color: '#9333ea', width: 2.8, kind: 'signal', parts: ['oled', 'pcf_bb2'] },
    { id: 'w-bb2-pcf-vcc', from: 'bb2:j:17', to: 'bb2:T+:17', color: '#dc2626', width: 2.6, kind: 'power', parts: ['pcf_bb2', 'c5_bb2'] },
    { id: 'w-bb2-c5-gnd', from: 'bb2:j:16', to: 'bb2:T-:16', color: '#1e293b', width: 2.4, kind: 'power', parts: ['c5_bb2', 'pcf_bb2'] },
    { id: 'w-bb2-pcf-a0', from: 'bb2:a:17', to: 'bb2:B-:17', color: '#1e293b', width: 2.4, kind: 'signal', parts: ['pcf_bb2'] },
    { id: 'w-bb2-pcf-a1', from: 'bb2:a:18', to: 'bb2:B-:18', color: '#1e293b', width: 2.4, kind: 'signal', parts: ['pcf_bb2'] },
    { id: 'w-bb2-pcf-a2', from: 'bb2:c:19', to: 'bb2:b:24', color: '#1e293b', width: 2.4, kind: 'signal', parts: ['pcf_bb2'], waypoints: [{ x: 1869, y: 328 }] },
    { id: 'w-bb2-pcf-vss', from: 'bb2:a:24', to: 'bb2:B-:24', color: '#1e293b', width: 2.6, kind: 'power', parts: ['pcf_bb2'] },

    // ==================== BB2 -> BB3 INTER-BOARD BUS ====================
    { id: 'w-bb23-gnd', from: 'bb2:B-:2', to: 'bb3:T-:2', color: '#1e293b', width: 3.0, kind: 'power', parts: ['pcf_bb2', 'bb3_btns'] },
    {
      id: 'w-bb23-3v3',
      from: 'bb2:T+:30',
      to: 'bb3:T+:30',
      color: '#dc2626',
      width: 3.0,
      kind: 'power',
      parts: ['pcf_bb2', 'bb3_btns'],
      waypoints: [{ x: 2143, y: 135 }, { x: 2143, y: 517 }],
    },
    {
      id: 'w-bb23-p0',
      from: 'bb2:a:20',
      to: 'bb3:j:4',
      color: '#059669',
      width: 2.8,
      kind: 'signal',
      parts: ['pcf_bb2', 'bb3_btns'],
      waypoints: [{ x: 1888, y: 422 }, { x: 1584, y: 422 }],
    },
    {
      id: 'w-bb23-p1',
      from: 'bb2:a:21',
      to: 'bb3:j:15',
      color: '#ea580c',
      width: 2.8,
      kind: 'signal',
      parts: ['pcf_bb2', 'bb3_btns'],
      waypoints: [{ x: 1907, y: 434 }, { x: 1793, y: 434 }],
    },
    {
      id: 'w-bb23-p2',
      from: 'bb2:a:22',
      to: 'bb3:j:22',
      color: '#4f46e5',
      width: 2.8,
      kind: 'signal',
      parts: ['pcf_bb2', 'bb3_btns'],
      waypoints: [{ x: 1926, y: 446 }, { x: 1926, y: 446 }],
    },

    // ==================== BB3 INTERNAL BUTTON JUMPERS ====================
    { id: 'w-bb3-r1-v', from: 'bb3:j:3', to: 'bb3:T+:3', color: '#dc2626', width: 2.4, kind: 'power', parts: ['bb3_btns'] },
    { id: 'w-bb3-c6-g', from: 'bb3:j:5', to: 'bb3:T-:5', color: '#1e293b', width: 2.4, kind: 'power', parts: ['bb3_btns'] },
    { id: 'w-bb3-sw1-g', from: 'bb3:j:6', to: 'bb3:T-:6', color: '#1e293b', width: 2.4, kind: 'power', parts: ['bb3_btns'] },

    { id: 'w-bb3-r2-v', from: 'bb3:j:14', to: 'bb3:T+:14', color: '#dc2626', width: 2.4, kind: 'power', parts: ['bb3_btns'] },
    { id: 'w-bb3-c7-g', from: 'bb3:j:16', to: 'bb3:T-:16', color: '#1e293b', width: 2.4, kind: 'power', parts: ['bb3_btns'] },
    { id: 'w-bb3-sw2-g', from: 'bb3:j:17', to: 'bb3:T-:17', color: '#1e293b', width: 2.4, kind: 'power', parts: ['bb3_btns'] },

    { id: 'w-bb3-r3-v', from: 'bb3:j:21', to: 'bb3:T+:21', color: '#dc2626', width: 2.4, kind: 'power', parts: ['bb3_btns'] },
    { id: 'w-bb3-c8-g', from: 'bb3:j:23', to: 'bb3:T-:23', color: '#1e293b', width: 2.4, kind: 'power', parts: ['bb3_btns'] },
    { id: 'w-bb3-sw3-g', from: 'bb3:j:24', to: 'bb3:T-:24', color: '#1e293b', width: 2.4, kind: 'power', parts: ['bb3_btns'] },
  ];
}

/**
 * Evaluates actual copper wire topology using Union-Find across breadboard strips, rails,
 * and module pins. Translates missing wires, shorts, swapped OLED leads, or bypassed R_lim
 * directly into SimFaultState overrides + exact user-actionable diagnostics.
 */
export function resolveWiresToCircuit(
  baseState: SimFaultState,
  wires: BenchWire[]
): { effectiveState: SimFaultState; wireDiagnostics: DiagnosticEvent[]; shortedDc: boolean; openBb1Pos: boolean; openBb1Gnd: boolean } {
  const effective = { ...baseState };
  const wireDiagnostics: DiagnosticEvent[] = [];

  // Graph 1: Copper wires + breadboard internal strips (NO F1, NO R_lim, NO passive components)
  const copperUf = new UnionFind();
  for (const w of wires) {
    copperUf.union(resolveBoardInternalGroup(w.from), resolveBoardInternalGroup(w.to));
  }

  // Graph 2: Copper + F1 intact + R_lim intact (for full DC reachability checks)
  const dcUf = new UnionFind();
  for (const w of wires) {
    dcUf.union(resolveBoardInternalGroup(w.from), resolveBoardInternalGroup(w.to));
  }
  if (baseState.f1Intact && !baseState.blownF1) {
    dcUf.union('bb1:top:4', 'bb1:top:9');
  }
  if (baseState.rLimMode !== 'open') {
    dcUf.union('bb1:top:9', 'bb1:top:14');
  }

  // Check hard DC short across AVIDUS or BB1 outputs caused by custom mis-wiring
  const shortedAtSource = copperUf.connected('avidus:pos', 'avidus:neg');
  const shortedAtOutput = dcUf.connected('ipem:DC+', 'ipem:DCGND') || dcUf.connected('bb1:rail:T+', 'bb1:rail:T-');
  const shortedDc = shortedAtSource || shortedAtOutput;

  if (shortedDc && baseState.avidusConnected) {
    effective.blownF1 = true;
    wireDiagnostics.push({
      id: 'net_dc_short',
      severity: 'burn',
      module: 'dc',
      title: 'DIRECT SHORT CIRCUIT on 12V Rail!',
      detail: 'Custom wiring bridges +12V directly to GND on BB1 / IPEM TB6 — F1 blew open to protect AVIDUS UPS.',
      basisId: 'd17_inrush',
    });
  }

  // Check if R_lim is bypassed via pure copper jumper (avidus:pos reaches ipem:DC+ WITHOUT crossing R_lim!)
  const f1OnlyUf = new UnionFind();
  for (const w of wires) {
    f1OnlyUf.union(resolveBoardInternalGroup(w.from), resolveBoardInternalGroup(w.to));
  }
  if (baseState.f1Intact && !baseState.blownF1) {
    f1OnlyUf.union('bb1:top:4', 'bb1:top:9');
  }
  if (f1OnlyUf.connected('avidus:pos', 'ipem:DC+')) {
    effective.rLimMode = '0r_short';
    wireDiagnostics.push({
      id: 'net_rlim_bypassed',
      severity: 'burn',
      module: 'dc',
      title: 'R_lim Bypassed by Direct Jumper!',
      detail: 'Your copper jumper connects +12V to IPEM DC+ without going through R_lim (col 9 -> col 14).',
      basisId: 'd17_inrush',
    });
  }

  // Check BB1 DC connectivity from AVIDUS to IPEM TB6
  const avidusToBb1Pos = dcUf.connected('avidus:pos', 'ipem:DC+');
  const avidusToBb1Neg = dcUf.connected('avidus:neg', 'ipem:DCGND');
  const openBb1Pos = !avidusToBb1Pos;
  const openBb1Gnd = !avidusToBb1Neg;

  if (!baseState.avidusConnected) {
    // User toggle handles unplugged AVIDUS
  } else if (openBb1Pos || openBb1Gnd) {
    effective.bb1OutputConnected = false;
    wireDiagnostics.push({
      id: 'net_bb1_open',
      severity: 'warn',
      module: 'dc',
      title: openBb1Pos ? '12V Positive Path Incomplete to IPEM DC+' : 'GND Return Path Missing to IPEM GND',
      detail: openBb1Pos
        ? 'Check jumpers from AVIDUS+ -> BB1 4j -> F1 -> R_lim -> 14j/T+ -> BB1 T+30 -> IPEM DC+.'
        : 'Connect AVIDUS- to BB1 T- rail and bridge T-29 -> IPEM GND.',
      basisId: 'd17_inrush',
    });
  }

  // Check TVS (cols 18 top/bot) and C1 (cols 24/26) actual board connections
  if (!dcUf.connected('bb1:top:18', 'ipem:DC+') || !dcUf.connected('bb1:bot:18', 'ipem:DCGND')) {
    effective.tvsMode = 'missing';
  }
  if (!dcUf.connected('bb1:top:24', 'ipem:DC+') || !dcUf.connected('bb1:top:26', 'ipem:DCGND')) {
    effective.cap1Mode = 'missing';
  }

  // Check 3W Tx -> IPEM AC_V1 wires (only warn when an AC transformer is actually selected)
  if ((baseState.txMode === '12vac' || baseState.txMode === '9vac') && (!dcUf.connected('tx3w:s1', 'ipem:AC1') || !dcUf.connected('tx3w:s2', 'ipem:AC2'))) {
    effective.txMode = 'missing';
    wireDiagnostics.push({
      id: 'net_acv1_open',
      severity: 'warn',
      module: 'hv',
      title: '3W Tx Secondary Wire Missing to IPEM AC_V1',
      detail: 'Wire both tx3w outputs to IPEM AC_V1 and GND(AC) so Vrms and phase metrology work.',
      basisId: 'tx_ac_sense',
    });
  }

  // Check JP4 -> OLED (8f=GND, 9f=VCC, 10f=SCL, 11f=SDA)
  const jp4OledGndOk = dcUf.connected('ipem:JP4_GND', 'bb2:top:8');
  const jp4OledVccOk = dcUf.connected('ipem:JP4_3V3', 'bb2:top:9');
  const jp4OledSclOk = dcUf.connected('ipem:JP4_SCL', 'bb2:top:10');
  const jp4OledSdaOk = dcUf.connected('ipem:JP4_SDA', 'bb2:top:11');

  const oledReverseWired =
    dcUf.connected('ipem:JP4_3V3', 'bb2:top:8') && dcUf.connected('ipem:JP4_GND', 'bb2:top:9');

  if (oledReverseWired) {
    effective.oledPinSwapped = true;
  } else if (!jp4OledGndOk || !jp4OledVccOk || !jp4OledSclOk || !jp4OledSdaOk) {
    effective.jp4WireConnected = false;
    wireDiagnostics.push({
      id: 'net_jp4_open',
      severity: 'warn',
      module: 'ui',
      title: 'JP4 -> OLED Lead Incomplete',
      detail: 'Verify GND->col 8, +3V3->col 9, SCL->col 10, SDA->col 11 on BB2.',
      basisId: 'oled_pin_swap',
    });
  }

  // Check PCF8574T connections on BB2 (17top=+3V3, 18top=SDA, 19top=SCL, 24bot=GND)
  const pcfPowerOk =
    dcUf.connected('ipem:JP4_3V3', 'bb2:top:17') &&
    dcUf.connected('ipem:JP4_GND', 'bb2:bot:24');
  const pcfI2cOk =
    dcUf.connected('ipem:JP4_SCL', 'bb2:top:19') &&
    dcUf.connected('ipem:JP4_SDA', 'bb2:top:18');

  if (!pcfPowerOk || !pcfI2cOk) {
    effective.pcfVariant = 'missing';
    wireDiagnostics.push({
      id: 'net_pcf_open',
      severity: 'warn',
      module: 'ui',
      title: 'PCF8574T Unwired on BB2',
      detail: 'Bridge +3V3->17, SDA->18, SCL->19, GND->24bot on BB2 to enable UP/SELECT/DOWN buttons.',
      basisId: 'oled_pin_swap',
    });
  }

  // Check BB3 Pull-up Power Rail + Button Return Continuity to P0/P1/P2
  const bb3PullupPowerOk = dcUf.connected('ipem:JP4_3V3', 'bb3:top:3') && dcUf.connected('ipem:JP4_3V3', 'bb3:top:14') && dcUf.connected('ipem:JP4_3V3', 'bb3:top:21');
  const bb3BtnsToPcfOk =
    dcUf.connected('bb2:bot:20', 'bb3:top:4') &&
    dcUf.connected('bb2:bot:21', 'bb3:top:15') &&
    dcUf.connected('bb2:bot:22', 'bb3:top:22');
  const bb3GndOk =
    dcUf.connected('ipem:JP4_GND', 'bb3:top:6') &&
    dcUf.connected('ipem:JP4_GND', 'bb3:top:17') &&
    dcUf.connected('ipem:JP4_GND', 'bb3:top:24');

  if (!bb3PullupPowerOk) {
    effective.rPullupsPresent = false;
  }
  if (!bb3BtnsToPcfOk || !bb3GndOk) {
    wireDiagnostics.push({
      id: 'net_bb3_open',
      severity: 'warn',
      module: 'ui',
      title: 'BB3 Button Jumpers Incomplete',
      detail: 'Connect P0->BB3 col 4, P1->col 15, P2->col 22 and ground switch return legs via T- rail.',
      basisId: 'pullup_debounce',
    });
  }

  return {
    effectiveState: effective,
    wireDiagnostics,
    shortedDc,
    openBb1Pos,
    openBb1Gnd,
  };
}
