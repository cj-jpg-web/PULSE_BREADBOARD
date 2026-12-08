import type { WireConnectionV1 } from '../schema/types';

export interface CurrentAnimationSpec {
  identifiable: boolean;
  active: boolean;
  direction: 1 | -1 | 0;
  currentA: number | null;
  speedPxPerSec: number;
  label: string;
}

export interface CapacitorDisplayState {
  voltageV: number;
  absVoltageV: number;
  capacitanceF: number;
  chargeCoulombs: number;
  energyJoules: number;
  fillRatio: number;
  reversedPolarity: boolean;
  activity: 'charging' | 'discharging' | 'holding';
  activityLabel: string;
}

const ZERO_CURRENT_EPS_A = 1e-6;

/**
 * Computes physically honest current visualization metadata for a wire.
 * Ideal wires (`Union-Find` merged nodes) NEVER animate invented branch currents unless
 * explicitly modeled as `resistive` or `current_probe`.
 */
export function computeCurrentAnimation(
  wire: Pick<WireConnectionV1, 'id' | 'wireKind'>,
  wireCurrents?: Record<string, number> | null
): CurrentAnimationSpec {
  const kind = wire.wireKind ?? 'ideal';
  if (kind === 'ideal') {
    return {
      identifiable: false,
      active: false,
      direction: 0,
      currentA: null,
      speedPxPerSec: 0,
      label: 'Ideal node wire (branch current unidentifiable without probe/R)',
    };
  }

  const rawI = wireCurrents?.[wire.id];
  if (typeof rawI !== 'number' || !Number.isFinite(rawI)) {
    return {
      identifiable: false,
      active: false,
      direction: 0,
      currentA: null,
      speedPxPerSec: 0,
      label: 'Current awaiting solve',
    };
  }

  const mag = Math.abs(rawI);
  if (mag <= ZERO_CURRENT_EPS_A) {
    return {
      identifiable: true,
      active: false,
      direction: 0,
      currentA: rawI,
      speedPxPerSec: 0,
      label: '0.000 mA',
    };
  }

  // Logarithmic speed mapping: 10uA..500mA -> 18..96 px/sec, clamped cleanly
  const logScaled = Math.max(0, (Math.log10(mag) + 5) / 4);
  const speedPxPerSec = Math.min(110, 18 + logScaled * 78);
  return {
    identifiable: true,
    active: true,
    direction: rawI > 0 ? 1 : -1,
    currentA: rawI,
    speedPxPerSec,
    label: formatCurrentCompact(rawI),
  };
}

/** Smooth scientific color scale mapping node voltages [-5V .. 0V .. +5V .. +12V] to CSS hex. */
export function voltageToColor(voltageV: number | undefined | null): string {
  if (typeof voltageV !== 'number' || !Number.isFinite(voltageV)) {
    return '#64748b'; // Neutral slate for UNDEF / floating
  }
  if (Math.abs(voltageV) < 0.05) {
    return '#38bdf8'; // 0V / GND cool cyan-blue
  }
  if (voltageV < 0) {
    const t = Math.min(1, Math.abs(voltageV) / 5);
    const r = Math.round(56 + t * 112);
    const g = Math.round(189 - t * 104);
    const b = Math.round(248 - t * 2);
    return `rgb(${r}, ${g}, ${b})`; // Negative: cyan -> violet
  }
  if (voltageV <= 3.3) {
    const t = voltageV / 3.3;
    const r = Math.round(56 - t * 22);
    const g = Math.round(189 + t * 8);
    const b = Math.round(248 - t * 154);
    return `rgb(${r}, ${g}, ${b})`; // 0..3.3V: cyan -> emerald green
  }
  if (voltageV <= 6.0) {
    const t = (voltageV - 3.3) / 2.7;
    const r = Math.round(34 + t * 211);
    const g = Math.round(197 - t * 39);
    const b = Math.round(94 - t * 83);
    return `rgb(${r}, ${g}, ${b})`; // 3.3..6V: green -> amber
  }
  const t = Math.min(1, (voltageV - 6.0) / 6.0);
  const r = Math.round(245 - t * 6);
  const g = Math.round(158 - t * 90);
  const b = Math.round(11 + t * 57);
  return `rgb(${r}, ${g}, ${b})`; // 6..12V+: amber -> red
}

/** Derives real-time physical capacitor display state directly from solver output & capacitance. */
export function computeCapacitorDisplay(
  capacitanceF: number,
  initialVoltageV: number,
  solvedVoltageV?: number | null,
  solvedCurrentA?: number | null
): CapacitorDisplayState {
  const safeC = Number.isFinite(capacitanceF) && capacitanceF > 0 ? capacitanceF : 1e-6;
  const voltageV =
    typeof solvedVoltageV === 'number' && Number.isFinite(solvedVoltageV)
      ? solvedVoltageV
      : Number.isFinite(initialVoltageV)
        ? initialVoltageV
        : 0;
  const absV = Math.abs(voltageV);
  const chargeC = safeC * voltageV;
  const energyJ = 0.5 * safeC * voltageV * voltageV;
  // Smooth normalized charge bar relative to 5V reference (clamped 0..1)
  const fillRatio = Math.max(0, Math.min(1, absV / 5.0));

  const i = typeof solvedCurrentA === 'number' && Number.isFinite(solvedCurrentA) ? solvedCurrentA : 0;
  let activity: CapacitorDisplayState['activity'] = 'holding';
  let activityLabel = 'HOLD';
  if (Math.abs(i) > 1e-7) {
    // Power flowing into capacitor: P = V * I (> 0 means charging/magnitude increasing, < 0 discharging)
    // At V = 0, any nonzero current magnitude increases |V| -> charging.
    const dEnergyRate = Math.abs(voltageV) < 1e-4 ? Math.abs(i) : voltageV * i;
    if (dEnergyRate >= 0) {
      activity = 'charging';
      activityLabel = 'CHG ↑';
    } else {
      activity = 'discharging';
      activityLabel = 'DIS ↓';
    }
  }

  return {
    voltageV,
    absVoltageV: absV,
    capacitanceF: safeC,
    chargeCoulombs: chargeC,
    energyJoules: energyJ,
    fillRatio,
    reversedPolarity: voltageV < -1e-3,
    activity,
    activityLabel,
  };
}

export function formatCurrentCompact(currentA: number): string {
  const abs = Math.abs(currentA);
  if (abs >= 1) return `${currentA.toFixed(3)} A`;
  if (abs >= 1e-3) return `${(currentA * 1e3).toFixed(2)} mA`;
  if (abs >= 1e-6) return `${(currentA * 1e6).toFixed(1)} µA`;
  return `${(currentA * 1e9).toFixed(1)} nA`;
}

export function formatChargeCompact(coulombs: number): string {
  const abs = Math.abs(coulombs);
  if (abs >= 1) return `${coulombs.toFixed(3)} C`;
  if (abs >= 1e-3) return `${(coulombs * 1e3).toFixed(2)} mC`;
  if (abs >= 1e-6) return `${(coulombs * 1e6).toFixed(1)} µC`;
  if (abs >= 1e-9) return `${(coulombs * 1e9).toFixed(1)} nC`;
  return `0.0 µC`;
}

export function formatResistanceCompact(ohms: number): string {
  if (!Number.isFinite(ohms)) return 'OL';
  if (ohms >= 1e6) return `${(ohms / 1e6).toFixed(3)} MΩ`;
  if (ohms >= 1e3) return `${(ohms / 1e3).toFixed(3)} kΩ`;
  return `${ohms.toFixed(2)} Ω`;
}
