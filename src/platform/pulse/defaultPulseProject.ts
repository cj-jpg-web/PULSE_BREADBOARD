import {
  BB_ROW_GRID_Y,
  PITCH_PX,
  getDefaultBreadboardProfile,
  reconcileProjectMounts,
} from '../editor/geometry';
import { defaultRegistry } from '../registry';
import {
  PROJECT_SCHEMA_VERSION,
  type CircuitProjectV1,
  type PlacedComponentV1,
  type WireConnectionV1,
} from '../schema/types';

function holeXY(boardX: number, boardY: number, row: string, col: number): { x: number; y: number } {
  return {
    x: boardX + (col + 1) * PITCH_PX,
    y: boardY + (BB_ROW_GRID_Y[row] ?? 0) * PITCH_PX,
  };
}

function makeWire(
  id: string,
  fromComp: string,
  fromPin: string,
  toComp: string,
  toPin: string,
  color: string,
  resistanceOhms = 0.02,
  waypoints?: { x: number; y: number }[]
): WireConnectionV1 {
  return {
    id,
    from: { componentInstanceId: fromComp, pinId: fromPin },
    to: { componentInstanceId: toComp, pinId: toPin },
    color,
    wireKind: 'resistive',
    resistanceOhms,
    waypoints,
  };
}

export const PULSE_ZONE_BOXES = [
  {
    id: 'zone1',
    title: 'ZONE 1 · HV AC ENTRY & ISOLATION',
    x: 0,
    y: 48,
    w: 792,
    h: 414,
    stroke: '#dc2626',
    fill: '#fef2f2',
  },
  {
    id: 'zone2',
    title: 'ZONE 2 · 12V AVIDUS UPS & BB1 PROTECTION',
    x: 0,
    y: 486,
    w: 1170,
    h: 594,
    stroke: '#0284c7',
    fill: '#f0f9ff',
  },
  {
    id: 'core',
    title: 'CORE · DITRONIX IPEM PLUS (REV 1.2606.104P — LEGACY UNVERIFIED)',
    x: 828,
    y: 48,
    w: 558,
    h: 810,
    stroke: '#059669',
    fill: '#ecfdf5',
  },
  {
    id: 'ui',
    title: 'UI & I²C SUBSYSTEM · BB2 & BB3',
    x: 1422,
    y: 48,
    w: 846,
    h: 810,
    stroke: '#7c3aed',
    fill: '#f5f3ff',
  },
  {
    id: 'stage3',
    title: 'STAGE 3 · TRS JACKS, CTs & 230V UTILITY LOADS',
    x: 1242,
    y: 864,
    w: 1026,
    h: 342,
    stroke: '#d97706',
    fill: '#fffbeb',
  },
] as const;

export const PULSE_VIEWPORT_PRESETS = [
  { id: 'all', label: 'All Bench', box: { x: -20, y: 20, w: 2320, h: 1220 } },
  { id: 'hv', label: 'HV Entry', box: { x: -10, y: 36, w: 820, h: 440 } },
  { id: 'bb1', label: 'UPS + BB1', box: { x: -10, y: 472, w: 1190, h: 610 } },
  { id: 'ipem', label: 'IPEM PCB', box: { x: 810, y: 36, w: 600, h: 830 } },
  { id: 'ui', label: 'BB2 + BB3', box: { x: 1408, y: 36, w: 880, h: 830 } },
  { id: 'cts', label: 'Stage 3 CTs', box: { x: 1224, y: 850, w: 1060, h: 370 } },
] as const;

export function isPulseV4Project(project: CircuitProjectV1): boolean {
  return project.components.some((c) => c.definitionId.startsWith('pulse.'));
}

export function createPulseV4DefaultProject(): CircuitProjectV1 {
  const bb1Pos = { x: 558, y: 702 };
  const bb2Pos = { x: 1494, y: 90 };
  const bb3Pos = { x: 1494, y: 486 };
  const ipemPos = { x: 882, y: 162 };

  const f1XY = holeXY(bb1Pos.x, bb1Pos.y, 'g', 4);
  const rlimXY = holeXY(bb1Pos.x, bb1Pos.y, 'h', 9);
  const tvsXY = holeXY(bb1Pos.x, bb1Pos.y, 'f', 18);
  const c1XY = holeXY(bb1Pos.x, bb1Pos.y, 'g', 24);

  const c4XY = holeXY(bb2Pos.x, bb2Pos.y, 'g', 8);
  const oledXY = holeXY(bb2Pos.x, bb2Pos.y, 'f', 8);
  const c5XY = holeXY(bb2Pos.x, bb2Pos.y, 'h', 16);
  const pcfXY = holeXY(bb2Pos.x, bb2Pos.y, 'f', 17);

  const r1XY = holeXY(bb3Pos.x, bb3Pos.y, 'T+', 4);
  const r2XY = holeXY(bb3Pos.x, bb3Pos.y, 'T+', 15);
  const r3XY = holeXY(bb3Pos.x, bb3Pos.y, 'T+', 22);
  const c6XY = holeXY(bb3Pos.x, bb3Pos.y, 'i', 4);
  const c7XY = holeXY(bb3Pos.x, bb3Pos.y, 'i', 15);
  const c8XY = holeXY(bb3Pos.x, bb3Pos.y, 'i', 22);
  const swUpXY = holeXY(bb3Pos.x, bb3Pos.y, 'f', 4);
  const swSelXY = holeXY(bb3Pos.x, bb3Pos.y, 'f', 15);
  const swDownXY = holeXY(bb3Pos.x, bb3Pos.y, 'f', 22);

  const components: PlacedComponentV1[] = [
    // ==================== ZONE 1: HV AC ENTRY & ISOLATION ====================
    {
      instanceId: 'wall_outlet',
      definitionId: 'pulse.wall_outlet',
      label: 'PH 230V',
      x: 18,
      y: 90,
      rotationDeg: 0,
      parameters: { wallAcOn: true, plugFlipped: false, gridVoltageVrms: 230, freqHz: 60 },
    },
    {
      instanceId: 'pg9',
      definitionId: 'pulse.pg9_gland',
      label: 'PG9',
      x: 198,
      y: 108,
      rotationDeg: 0,
      parameters: { pg9Present: true },
    },
    {
      instanceId: 'main_sw',
      definitionId: 'pulse.main_switch',
      label: 'DPST SW',
      x: 270,
      y: 108,
      rotationDeg: 0,
      parameters: { switchType: 'dpst', closed: true },
    },
    {
      instanceId: 'f_main_l',
      definitionId: 'pulse.fuse_hv',
      label: 'F_MAIN_L',
      x: 396,
      y: 108,
      rotationDeg: 0,
      parameters: { labelText: 'F_MAIN_L 2A', ratingA: 2.0, i2tMeltA2s: 12.0, intact: true, blown: false },
    },
    {
      instanceId: 'f_main_n',
      definitionId: 'pulse.fuse_hv',
      label: 'F_MAIN_N',
      x: 396,
      y: 162,
      rotationDeg: 0,
      parameters: { labelText: 'F_MAIN_N 2A', ratingA: 2.0, i2tMeltA2s: 12.0, intact: true, blown: false },
    },
    {
      instanceId: 'wago_l',
      definitionId: 'pulse.wago_221_413',
      label: 'WAGO L',
      x: 486,
      y: 108,
      rotationDeg: 0,
      parameters: { pole: 'line', connected: true },
    },
    {
      instanceId: 'wago_n',
      definitionId: 'pulse.wago_221_413',
      label: 'WAGO N',
      x: 486,
      y: 162,
      rotationDeg: 0,
      parameters: { pole: 'neutral', connected: true },
    },
    {
      instanceId: 'f_ac',
      definitionId: 'pulse.fuse_hv',
      label: 'F_AC 500mA',
      x: 612,
      y: 108,
      rotationDeg: 0,
      parameters: { labelText: 'F_AC 500mA', ratingA: 0.5, i2tMeltA2s: 0.8, intact: true, blown: false },
    },
    {
      instanceId: 'tx3w',
      definitionId: 'pulse.tx_3w_ei',
      label: '3W 230/12V',
      x: 702,
      y: 90,
      rotationDeg: 0,
      parameters: { txMode: '12vac' },
    },
    {
      instanceId: 'int_outlet',
      definitionId: 'pulse.internal_outlet',
      label: 'INT 230V',
      x: 450,
      y: 396,
      rotationDeg: 0,
      parameters: {},
    },

    // ==================== ZONE 2: AVIDUS UPS & BB1 PROTECTION ====================
    {
      instanceId: 'avidus',
      definitionId: 'pulse.avidus_ups',
      label: 'AVIDUS 12V',
      x: 288,
      y: 720,
      rotationDeg: 0,
      parameters: { connected: true, voltageV: 12.6, internalResistanceOhms: 0.25 },
    },
    {
      instanceId: 'bb1',
      definitionId: 'core.breadboard_400',
      label: 'BB1 • 12V Protection Rail',
      x: bb1Pos.x,
      y: bb1Pos.y,
      rotationDeg: 0,
      parameters: { railMode: 'continuous' },
      breadboardProfile: getDefaultBreadboardProfile('core.breadboard_400', 'continuous'),
    },
    {
      instanceId: 'f1_bb1',
      definitionId: 'pulse.fuse_bb1',
      label: 'F1 T1A',
      x: f1XY.x,
      y: f1XY.y,
      rotationDeg: 0,
      parameters: { ratingA: 1.0, i2tMeltA2s: 6.73, intact: true, blown: false },
    },
    {
      instanceId: 'r_lim',
      definitionId: 'pulse.r_lim',
      label: 'R_lim 2.2Ω',
      x: rlimXY.x,
      y: rlimXY.y,
      rotationDeg: 0,
      parameters: { rLimMode: '2r2', resistanceOhms: 2.2 },
    },
    {
      instanceId: 'd1_tvs',
      definitionId: 'pulse.tvs_p6ke15a',
      label: 'P6KE15A',
      x: tvsXY.x,
      y: tvsXY.y,
      rotationDeg: 0,
      parameters: { tvsMode: 'p6ke15a', bvV: 15.0 },
    },
    {
      instanceId: 'c1_bb1',
      definitionId: 'pulse.cap_c1',
      label: 'C1 470µF',
      x: c1XY.x,
      y: c1XY.y,
      rotationDeg: 0,
      parameters: { cap1Mode: '470uf', capacitanceF: 470e-6, initialVoltageV: 0 },
    },

    // ==================== CORE: DITRONIX IPEM PLUS ====================
    {
      instanceId: 'ipem',
      definitionId: 'pulse.ipem_plus',
      label: 'IPEM Plus Rev 1.2606.104P',
      x: ipemPos.x,
      y: ipemPos.y,
      rotationDeg: 0,
      parameters: { cr2032Installed: true, wifiTxPeak: false, burnedD17: false, burnedAp63203: false },
    },

    // ==================== ZONE UI: BB2 & BB3 ====================
    {
      instanceId: 'bb2',
      definitionId: 'core.breadboard_400',
      label: 'BB2 • OLED + PCF8574T',
      x: bb2Pos.x,
      y: bb2Pos.y,
      rotationDeg: 0,
      parameters: { railMode: 'continuous' },
      breadboardProfile: getDefaultBreadboardProfile('core.breadboard_400', 'continuous'),
    },
    {
      instanceId: 'c4',
      definitionId: 'pulse.cap_ceramic_104',
      label: 'C4 (104)',
      x: c4XY.x,
      y: c4XY.y,
      rotationDeg: 0,
      parameters: { present: true, capacitanceF: 100e-9, roleLabel: 'C4 (104)' },
    },
    {
      instanceId: 'oled1',
      definitionId: 'pulse.sh1106_oled',
      label: 'SH1106 0x3C',
      x: oledXY.x,
      y: oledXY.y,
      rotationDeg: 0,
      parameters: { installed: true, pinSwapped: false, burnedOled: false },
    },
    {
      instanceId: 'c5',
      definitionId: 'pulse.cap_ceramic_104',
      label: 'C5 (104)',
      x: c5XY.x,
      y: c5XY.y,
      rotationDeg: 0,
      parameters: { present: true, capacitanceF: 100e-9, roleLabel: 'C5 (104)' },
    },
    {
      instanceId: 'pcf1',
      definitionId: 'pulse.pcf8574',
      label: 'PCF8574T',
      x: pcfXY.x,
      y: pcfXY.y,
      rotationDeg: 0,
      parameters: { variant: 'pcf8574t_0x20' },
    },
    {
      instanceId: 'bb3',
      definitionId: 'core.breadboard_400',
      label: 'BB3 • Debounced Navigation Buttons',
      x: bb3Pos.x,
      y: bb3Pos.y,
      rotationDeg: 0,
      parameters: { railMode: 'continuous' },
      breadboardProfile: getDefaultBreadboardProfile('core.breadboard_400', 'continuous'),
    },
    {
      instanceId: 'r1',
      definitionId: 'core.resistor',
      label: 'R1 10kΩ',
      x: r1XY.x,
      y: r1XY.y,
      rotationDeg: 90,
      parameters: { resistanceOhms: 10_000 },
    },
    {
      instanceId: 'r2',
      definitionId: 'core.resistor',
      label: 'R2 10kΩ',
      x: r2XY.x,
      y: r2XY.y,
      rotationDeg: 90,
      parameters: { resistanceOhms: 10_000 },
    },
    {
      instanceId: 'r3',
      definitionId: 'core.resistor',
      label: 'R3 10kΩ',
      x: r3XY.x,
      y: r3XY.y,
      rotationDeg: 90,
      parameters: { resistanceOhms: 10_000 },
    },
    {
      instanceId: 'c6',
      definitionId: 'pulse.cap_ceramic_104',
      label: 'C6 (104)',
      x: c6XY.x,
      y: c6XY.y,
      rotationDeg: 0,
      parameters: { present: true, capacitanceF: 100e-9, roleLabel: 'C6 (104)' },
    },
    {
      instanceId: 'c7',
      definitionId: 'pulse.cap_ceramic_104',
      label: 'C7 (104)',
      x: c7XY.x,
      y: c7XY.y,
      rotationDeg: 0,
      parameters: { present: true, capacitanceF: 100e-9, roleLabel: 'C7 (104)' },
    },
    {
      instanceId: 'c8',
      definitionId: 'pulse.cap_ceramic_104',
      label: 'C8 (104)',
      x: c8XY.x,
      y: c8XY.y,
      rotationDeg: 0,
      parameters: { present: true, capacitanceF: 100e-9, roleLabel: 'C8 (104)' },
    },
    {
      instanceId: 'sw_up',
      definitionId: 'pulse.tactile_btn',
      label: 'SW1 UP',
      x: swUpXY.x,
      y: swUpXY.y,
      rotationDeg: 0,
      parameters: { pressed: false, buttonRole: 'up', rOnOhms: 0.05 },
    },
    {
      instanceId: 'sw_sel',
      definitionId: 'pulse.tactile_btn',
      label: 'SW2 SEL',
      x: swSelXY.x,
      y: swSelXY.y,
      rotationDeg: 0,
      parameters: { pressed: false, buttonRole: 'select', rOnOhms: 0.05 },
    },
    {
      instanceId: 'sw_down',
      definitionId: 'pulse.tactile_btn',
      label: 'SW3 DOWN',
      x: swDownXY.x,
      y: swDownXY.y,
      rotationDeg: 0,
      parameters: { pressed: false, buttonRole: 'down', rOnOhms: 0.05 },
    },

    // ==================== STAGE 3: UTILITY, TRS, BREAKERS, CTs & LOADS ====================
    {
      instanceId: 'trs_bank',
      definitionId: 'pulse.trs_jack_bank',
      label: '3.5mm TRS Jacks',
      x: 1278,
      y: 882,
      rotationDeg: 0,
      parameters: { sleevesIsolated: true },
    },
    {
      instanceId: 'util_feed',
      definitionId: 'pulse.utility_feeder',
      label: 'Utility 230V',
      x: 1476,
      y: 882,
      rotationDeg: 0,
      parameters: { energized: true, gridVoltageVrms: 230, freqHz: 60 },
    },
    {
      instanceId: 'ct1',
      definitionId: 'pulse.ct_clamp',
      label: 'CT1 MAIN',
      x: 1602,
      y: 882,
      rotationDeg: 0,
      parameters: { channelLabel: 'CT1 MAIN', ctType: 'sct_013_000', clampWiring: 'l_only' },
    },
    {
      instanceId: 'cb1',
      definitionId: 'pulse.mcb_breaker',
      label: 'CB1 10A',
      x: 1728,
      y: 900,
      rotationDeg: 0,
      parameters: { ratingA: 10, closed: true },
    },
    {
      instanceId: 'ct2',
      definitionId: 'pulse.ct_clamp',
      label: 'CT2 CB1',
      x: 1854,
      y: 882,
      rotationDeg: 0,
      parameters: { channelLabel: 'CT2 CB1', ctType: 'sct_013_000', clampWiring: 'l_only' },
    },
    {
      instanceId: 'fan1',
      definitionId: 'pulse.appliance_fan',
      label: 'Fan (CB1)',
      x: 1980,
      y: 882,
      rotationDeg: 0,
      parameters: { enabled: true },
    },
    {
      instanceId: 'cb2',
      definitionId: 'pulse.mcb_breaker',
      label: 'CB2 20A',
      x: 1728,
      y: 1026,
      rotationDeg: 0,
      parameters: { ratingA: 20, closed: true },
    },
    {
      instanceId: 'ct3',
      definitionId: 'pulse.ct_clamp',
      label: 'CT3 CB2',
      x: 1854,
      y: 1008,
      rotationDeg: 0,
      parameters: { channelLabel: 'CT3 CB2', ctType: 'sct_013_000', clampWiring: 'l_only' },
    },
    {
      instanceId: 'kettle1',
      definitionId: 'pulse.appliance_kettle',
      label: 'Kettle (CB2)',
      x: 1980,
      y: 1008,
      rotationDeg: 0,
      parameters: { enabled: true },
    },
  ];

  const connections: WireConnectionV1[] = [
    // ==================== ZONE 1: HV AC ENTRY WIRES ====================
    makeWire('w-hv-l1', 'wall_outlet', 'L', 'pg9', 'l_in', '#dc2626', 0.005),
    makeWire('w-hv-n1', 'wall_outlet', 'N', 'pg9', 'n_in', '#2563eb', 0.005),
    makeWire('w-hv-l2', 'pg9', 'l_out', 'main_sw', 'l_in', '#dc2626', 0.005),
    makeWire('w-hv-n2', 'pg9', 'n_out', 'main_sw', 'n_in', '#2563eb', 0.005),
    makeWire('w-hv-l3', 'main_sw', 'l_out', 'f_main_l', 'a', '#dc2626', 0.005),
    makeWire('w-hv-n3', 'main_sw', 'n_out', 'f_main_n', 'a', '#2563eb', 0.005),
    makeWire('w-hv-l4', 'f_main_l', 'b', 'wago_l', 'p1', '#dc2626', 0.005),
    makeWire('w-hv-n4', 'f_main_n', 'b', 'wago_n', 'p1', '#2563eb', 0.005),
    makeWire('w-hv-l5', 'wago_l', 'p2', 'f_ac', 'a', '#dc2626', 0.005),
    makeWire('w-hv-l6', 'f_ac', 'b', 'tx3w', 'p1', '#dc2626', 0.005),
    makeWire('w-hv-n5', 'wago_n', 'p2', 'tx3w', 'p2', '#2563eb', 0.005, [
      { x: 684, y: 198 },
      { x: 684, y: 162 },
    ]),
    makeWire('w-hv-ups-l', 'wago_l', 'p3', 'int_outlet', 'l_in', '#dc2626', 0.005, [
      { x: 600, y: 144 },
      { x: 600, y: 342 },
      { x: 486, y: 342 },
    ]),
    makeWire('w-hv-ups-n', 'wago_n', 'p3', 'int_outlet', 'n_in', '#2563eb', 0.005, [
      { x: 612, y: 216 },
      { x: 612, y: 360 },
      { x: 522, y: 360 },
    ]),
    makeWire('w-ups-ac-l', 'int_outlet', 'ac_l_out', 'avidus', 'ac_l', '#334155', 0.01, [
      { x: 486, y: 612 },
      { x: 360, y: 612 },
    ]),
    makeWire('w-ups-ac-n', 'int_outlet', 'ac_n_out', 'avidus', 'ac_n', '#475569', 0.01, [
      { x: 522, y: 630 },
      { x: 396, y: 630 },
    ]),

    // ==================== 3W Tx -> IPEM TB11 (AC_V1) ====================
    makeWire('w-tx-ac1', 'tx3w', 's1', 'ipem', 'AC1', '#d97706', 0.02, [
      { x: 846, y: 126 },
      { x: 846, y: 414 },
    ]),
    makeWire('w-tx-ac2', 'tx3w', 's2', 'ipem', 'AC2', '#b45309', 0.02, [
      { x: 860, y: 162 },
      { x: 860, y: 450 },
    ]),

    // ==================== ZONE 2: AVIDUS -> BB1 -> IPEM TB6 ====================
    makeWire('w-av-pos', 'avidus', 'pos', 'bb1', 'j:4', '#dc2626', 0.015),
    makeWire('w-av-neg', 'avidus', 'neg', 'bb1', 'T-:4', '#1e293b', 0.015, [
      { x: 522, y: 792 },
      { x: 522, y: 720 },
    ]),
    makeWire('w-bb1-gnd-tie', 'bb1', 'T-:2', 'bb1', 'B-:2', '#1e293b', 0.01),
    makeWire('w-bb1-14j-tp', 'bb1', 'j:14', 'bb1', 'T+:14', '#dc2626', 0.01),
    makeWire('w-bb1-tvs-tp', 'bb1', 'T+:18', 'bb1', 'j:18', '#dc2626', 0.01),
    makeWire('w-bb1-tvs-bm', 'bb1', 'a:18', 'bb1', 'B-:18', '#1e293b', 0.01),
    makeWire('w-bb1-c1-tp', 'bb1', 'T+:24', 'bb1', 'j:24', '#dc2626', 0.01),
    makeWire('w-bb1-c1-tm', 'bb1', 'j:26', 'bb1', 'T-:26', '#1e293b', 0.01),
    makeWire('w-bb1-out-pos', 'bb1', 'T+:30', 'ipem', 'DC+', '#dc2626', 0.015, [
      { x: 1134, y: 630 },
      { x: 846, y: 630 },
      { x: 846, y: 486 },
    ]),
    makeWire('w-bb1-out-neg', 'bb1', 'T-:29', 'ipem', 'DCGND', '#1e293b', 0.015, [
      { x: 1116, y: 648 },
      { x: 864, y: 648 },
      { x: 864, y: 522 },
    ]),

    // ==================== IPEM JP4 -> BB2 (I2C + 3.3V) ====================
    makeWire('w-jp4-gnd', 'ipem', 'JP4_GND', 'bb2', 'T-:8', '#1e293b', 0.02, [
      { x: 936, y: 72 },
      { x: 1656, y: 72 },
    ]),
    makeWire('w-jp4-3v3', 'ipem', 'JP4_3V3', 'bb2', 'T+:9', '#dc2626', 0.02, [
      { x: 960, y: 58 },
      { x: 1674, y: 58 },
    ]),
    makeWire('w-jp4-scl', 'ipem', 'JP4_SCL', 'bb2', 'j:10', '#0284c7', 0.02, [
      { x: 978, y: 44 },
      { x: 1692, y: 44 },
    ]),
    makeWire('w-jp4-sda', 'ipem', 'JP4_SDA', 'bb2', 'j:11', '#9333ea', 0.02, [
      { x: 996, y: 30 },
      { x: 1710, y: 30 },
    ]),

    // ==================== BB2 INTERNAL WIRING ====================
    makeWire('w-bb2-gnd-tie', 'bb2', 'T-:2', 'bb2', 'B-:2', '#1e293b', 0.01),
    makeWire('w-bb2-oled-gnd', 'bb2', 'T-:8', 'bb2', 'i:8', '#1e293b', 0.01),
    makeWire('w-bb2-oled-vcc', 'bb2', 'T+:9', 'bb2', 'i:9', '#dc2626', 0.01),
    makeWire('w-bb2-scl', 'bb2', 'i:10', 'bb2', 'i:19', '#0284c7', 0.01),
    makeWire('w-bb2-sda', 'bb2', 'g:11', 'bb2', 'g:18', '#9333ea', 0.01),
    makeWire('w-bb2-pcf-vcc', 'bb2', 'j:17', 'bb2', 'T+:17', '#dc2626', 0.01),
    makeWire('w-bb2-c5-gnd', 'bb2', 'j:16', 'bb2', 'T-:16', '#1e293b', 0.01),
    makeWire('w-bb2-pcf-a0', 'bb2', 'a:17', 'bb2', 'B-:17', '#1e293b', 0.01),
    makeWire('w-bb2-pcf-a1', 'bb2', 'a:18', 'bb2', 'B-:18', '#1e293b', 0.01),
    makeWire('w-bb2-pcf-a2', 'bb2', 'b:19', 'bb2', 'B-:19', '#1e293b', 0.01),
    makeWire('w-bb2-pcf-vss', 'bb2', 'a:24', 'bb2', 'B-:24', '#1e293b', 0.01),

    // ==================== BB2 -> BB3 INTER-BOARD & BUTTON JUMPERS ====================
    makeWire('w-bb23-gnd', 'bb2', 'B-:2', 'bb3', 'T-:2', '#1e293b', 0.015),
    makeWire('w-bb23-3v3', 'bb2', 'T+:30', 'bb3', 'T+:30', '#dc2626', 0.015, [
      { x: 2106, y: 126 },
      { x: 2106, y: 522 },
    ]),
    makeWire('w-bb23-p0', 'bb2', 'a:20', 'bb3', 'j:4', '#059669', 0.02, [
      { x: 1872, y: 468 },
      { x: 1584, y: 468 },
    ]),
    makeWire('w-bb23-p1', 'bb2', 'a:21', 'bb3', 'j:15', '#ea580c', 0.02, [
      { x: 1890, y: 458 },
      { x: 1782, y: 458 },
    ]),
    makeWire('w-bb23-p2', 'bb2', 'a:22', 'bb3', 'j:22', '#4f46e5', 0.02),
    makeWire('w-bb3-gnd-tie', 'bb3', 'T-:2', 'bb3', 'B-:2', '#1e293b', 0.01),
    makeWire('w-bb3-c6-g', 'bb3', 'j:5', 'bb3', 'T-:5', '#1e293b', 0.01),
    makeWire('w-bb3-sw1-g', 'bb3', 'a:6', 'bb3', 'B-:6', '#1e293b', 0.01),
    makeWire('w-bb3-c7-g', 'bb3', 'j:16', 'bb3', 'T-:16', '#1e293b', 0.01),
    makeWire('w-bb3-sw2-g', 'bb3', 'a:17', 'bb3', 'B-:17', '#1e293b', 0.01),
    makeWire('w-bb3-c8-g', 'bb3', 'j:23', 'bb3', 'T-:23', '#1e293b', 0.01),
    makeWire('w-bb3-sw3-g', 'bb3', 'a:24', 'bb3', 'B-:24', '#1e293b', 0.01),

    // ==================== STAGE 3: IPEM CT TERMINALS -> TRS JACKS -> CTs ====================
    makeWire('w-ipem-ct1p', 'ipem', 'CT1P', 'trs_bank', 'ch1_p', '#0f766e', 0.02, [
      { x: 1404, y: 486 },
      { x: 1404, y: 864 },
      { x: 1242, y: 864 },
      { x: 1242, y: 918 },
    ]),
    makeWire('w-ipem-ct1n', 'ipem', 'CT1N', 'trs_bank', 'ch1_n', '#64748b', 0.02, [
      { x: 1418, y: 450 },
      { x: 1418, y: 874 },
      { x: 1252, y: 874 },
      { x: 1252, y: 936 },
    ]),
    makeWire('w-ipem-ct2p', 'ipem', 'CT2P', 'trs_bank', 'ch2_p', '#0f766e', 0.02, [
      { x: 1432, y: 414 },
      { x: 1432, y: 1008 },
    ]),
    makeWire('w-ipem-ct2n', 'ipem', 'CT2N', 'trs_bank', 'ch2_n', '#64748b', 0.02, [
      { x: 1446, y: 378 },
      { x: 1446, y: 1026 },
    ]),
    makeWire('w-ipem-ct3p', 'ipem', 'CT3P', 'trs_bank', 'ch3_p', '#0f766e', 0.02, [
      { x: 1460, y: 342 },
      { x: 1460, y: 1098 },
    ]),
    makeWire('w-ipem-ct3n', 'ipem', 'CT3N', 'trs_bank', 'ch3_n', '#64748b', 0.02, [
      { x: 1474, y: 306 },
      { x: 1474, y: 1116 },
    ]),

    // TRS -> CT Sensors
    makeWire('w-trs-ct1p', 'trs_bank', 'ct1_p', 'ct1', 'sec_p', '#0f766e', 0.02, [
      { x: 1440, y: 918 },
      { x: 1440, y: 864 },
      { x: 1620, y: 864 },
    ]),
    makeWire('w-trs-ct1n', 'trs_bank', 'ct1_n', 'ct1', 'sec_n', '#64748b', 0.02, [
      { x: 1450, y: 936 },
      { x: 1450, y: 874 },
      { x: 1656, y: 874 },
    ]),
    makeWire('w-trs-ct2p', 'trs_bank', 'ct2_p', 'ct2', 'sec_p', '#0f766e', 0.02, [
      { x: 1566, y: 1008 },
      { x: 1566, y: 850 },
      { x: 1872, y: 850 },
    ]),
    makeWire('w-trs-ct2n', 'trs_bank', 'ct2_n', 'ct2', 'sec_n', '#64748b', 0.02, [
      { x: 1578, y: 1026 },
      { x: 1578, y: 860 },
      { x: 1908, y: 860 },
    ]),
    makeWire('w-trs-ct3p', 'trs_bank', 'ct3_p', 'ct3', 'sec_p', '#0f766e', 0.02, [
      { x: 1590, y: 1098 },
      { x: 1590, y: 1170 },
      { x: 1872, y: 1170 },
    ]),
    makeWire('w-trs-ct3n', 'trs_bank', 'ct3_n', 'ct3', 'sec_n', '#64748b', 0.02, [
      { x: 1602, y: 1116 },
      { x: 1602, y: 1182 },
      { x: 1908, y: 1182 },
    ]),

    // ==================== STAGE 3: UTILITY -> CT1 -> CB1/CB2 -> CT2/CT3 -> LOADS ====================
    makeWire('w-s3-main-l', 'util_feed', 'L', 'ct1', 'line_in', '#dc2626', 0.005),
    makeWire('w-s3-cb1-in', 'ct1', 'line_out', 'cb1', 'in', '#dc2626', 0.005),
    makeWire('w-s3-cb2-in', 'ct1', 'line_out', 'cb2', 'in', '#dc2626', 0.005, [
      { x: 1700, y: 918 },
      { x: 1700, y: 1044 },
    ]),
    makeWire('w-s3-cb1-ct2', 'cb1', 'out', 'ct2', 'line_in', '#dc2626', 0.005),
    makeWire('w-s3-ct2-fan', 'ct2', 'line_out', 'fan1', 'L', '#dc2626', 0.005),
    makeWire('w-s3-cb2-ct3', 'cb2', 'out', 'ct3', 'line_in', '#dc2626', 0.005),
    makeWire('w-s3-ct3-ket', 'ct3', 'line_out', 'kettle1', 'L', '#dc2626', 0.005),
    makeWire('w-s3-n-fan', 'util_feed', 'N', 'fan1', 'N', '#2563eb', 0.005, [
      { x: 1962, y: 1116 },
      { x: 1962, y: 936 },
    ]),
    makeWire('w-s3-n-ket', 'util_feed', 'N', 'kettle1', 'N', '#2563eb', 0.005, [
      { x: 1962, y: 1116 },
      { x: 1962, y: 1062 },
    ]),
  ];

  const baseProject: CircuitProjectV1 = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: 'pulse-v4-ipem-bench',
    name: 'PULSE v4 — DitroniX IPEM Plus Interactive Bench',
    description:
      'Complete 5-zone PULSE v4 hardware bench: Zone 1 HV AC Entry, Zone 2 AVIDUS 12V UPS + BB1 Surge/Inrush Protection, Core IPEM Plus Rev 1.2606.104P, BB2/BB3 I2C OLED/PCF8574T/Buttons, and Stage 3 Utility/TRS/CTs/Loads.',
    components,
    connections,
    simulationSettings: {
      mode: 'transient',
      timestepUs: 500,
      integrationMethod: 'backward_euler',
    },
    firmware: {
      targetBoard: 'DitroniX IPEM Plus (ESP32-C5)',
      framework: 'behavioral',
    },
  };

  return reconcileProjectMounts(baseProject, defaultRegistry);
}
