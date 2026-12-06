export type ModuleTab = 'overview' | 'dc' | 'ui' | 'hv' | 'ct';

export type RLimMode = '2r2' | '0r_short' | '2k2_wrong' | 'open';
export type TvsMode = 'p6ke15a' | 'missing' | 'reversed';
export type Cap1Mode = '470uf' | 'missing' | 'reversed';
export type TxMode = '12vac' | '9vac' | 'missing' | 'wrong_dc';
export type SwitchType = 'dpst' | 'spst';
export type CtClampWiring = 'l_only' | 'l_plus_n' | 'reversed' | 'unplugged_live';
export type CtType = 'sct_50ma' | 'sct_1v_wrong';
export type LoadPreset = 'idle' | 'fan' | 'kettle' | 'both';

export interface SimFaultState {
  // Power master & environment
  simRunning: boolean;
  wallAcOn: boolean;
  gridVoltage: number;        // 195V - 260V AC (PH ERC 207-253V)
  plugFlipped: boolean;       // Reversible PH 2-prong wall outlet polarity
  switchType: SwitchType;     // DPST vs 1-pole SPST
  switchClosed: boolean;

  // Stage 1 HV Bay & 3W Tx
  fMainLIntact: boolean;
  fMainNIntact: boolean;
  fAcIntact: boolean;
  txMode: TxMode;
  wagoConnected: boolean;
  pg9Present: boolean;
  cr2032Installed: boolean;

  // Stage 1 DC Protection (BB1)
  avidusConnected: boolean;   // Battery / 12V Barrel Plug inserted
  avidusVoltage: number;      // 11.4V - 12.6V (or 28V/35V surge)
  f1Intact: boolean;
  rLimMode: RLimMode;
  tvsMode: TvsMode;
  cap1Mode: Cap1Mode;
  bb1OutputConnected: boolean;

  // Stage 2 I2C UI & Buttons (BB2 + BB3)
  jp4WireConnected: boolean;
  oledInstalled: boolean;
  oledPinSwapped: boolean;    // Swap VCC <-> GND Pin 1/2!
  c4Present: boolean;
  pcfVariant: 'pcf8574t_0x20' | 'pcf8574at_0x3c' | 'missing';
  c5Present: boolean;
  rPullupsPresent: boolean;   // 3x 10k pull-ups
  cDebouncePresent: boolean;  // 3x 100nF (104) debounce caps

  // Stage 3 CTs & Calibration
  ctType: CtType;
  ctClampWiring: CtClampWiring;
  trsSleevesIsolated: boolean; // ABS plastic wall vs shared metal ground
  sleeve600vPresent: boolean;
  phiCalibrated: boolean;
  loadPreset: LoadPreset;

  // Persistent Latched Hardware Damage (requires "Repair / Replace"!)
  burnedD17: boolean;
  burnedAp63203: boolean;
  burnedOled: boolean;
  blownF1: boolean;
  blownFAc: boolean;
  blownFMainL: boolean;
  blownFMainN: boolean;
}

export interface DiagnosticEvent {
  id: string;
  severity: 'ok' | 'warn' | 'crit' | 'burn';
  module: ModuleTab;
  title: string;
  detail: string;
  basisId: string;
}

export interface SimResult {
  // Node voltages & currents
  hvBayLiveToEarth: boolean;
  hvBayVolts: number;
  txSecondaryVrms: number;
  txFluxRatio: number;

  vRaw12: number;
  vProtected12: number;
  rLimDropV: number;
  rLimPowerMw: number;
  hotPlugTotalPeakA: number;
  hotPlugD17PeakA: number;
  f1I2t: number;
  d17I2t: number;
  holdUpMs: number;
  waveformInrush: { tMs: number; iD17: number; iTot: number; vCap: number }[];

  v3v3Rail: number;
  ipemPowered: boolean;
  oledPowered: boolean;
  oledDisplayLines: [string, string, string, string];
  i2cBusHealthy: boolean;
  buttonsReliable: boolean;
  rtcTimestamp: string;

  // Metrology CT channels
  trueTotalW: number;
  trueTotalA: number;
  truePf: number;
  measuredVrms: number;
  measuredI1: number;
  measuredI2: number;
  measuredI3: number;
  measuredWTotal: number;
  measuredPf: number;
  crosstalkErrorPct: number;
  phaseErrorPct: number;

  // Active warnings & failures
  diagnostics: DiagnosticEvent[];
  overallHealth: 'nominal' | 'warning' | 'fault' | 'destroyed';
}

export interface BasisEntry {
  id: string;
  title: string;
  category: 'DitroniX Schematic' | 'Datasheet Limit' | 'Physics / ODE' | 'PEC 2017 / ERC Standard';
  source: string;
  formulaOrSpec: string;
  explanation: string;
}
