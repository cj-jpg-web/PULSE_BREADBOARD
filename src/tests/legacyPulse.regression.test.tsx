import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../platform/sim/wasmBridge', () => ({
  getWasmEngineStatus: vi.fn().mockRejectedValue(new Error('WASM Worker mocked in jsdom')),
  validateProjectViaWasm: vi.fn(),
  sharedSimClient: {},
}));

import { App } from '../App';
import { LegacyPulseApp } from '../LegacyPulseApp';
import { createDefaultWires, resolveWiresToCircuit } from '../engine/netlist';
import { DEFAULT_SIM_STATE, evaluateCircuit } from '../engine/solver';

afterEach(() => {
  cleanup();
});

describe('Legacy PULSE v4 engine regression checks', () => {
  it('evaluates nominal default bench cleanly', () => {
    const wires = createDefaultWires();
    const resolved = resolveWiresToCircuit(DEFAULT_SIM_STATE, wires);
    const { result, damagePatch } = evaluateCircuit(resolved.effectiveState, 1, false);

    expect(resolved.shortedDc).toBe(false);
    expect(resolved.openBb1Pos).toBe(false);
    expect(resolved.openBb1Gnd).toBe(false);
    expect(resolved.wireDiagnostics).toHaveLength(0);
    expect(Object.keys(damagePatch)).toHaveLength(0);

    expect(result.overallHealth).toBe('nominal');
    expect(result.ipemPowered).toBe(true);
    expect(result.v3v3Rail).toBe(3.3);
    expect(result.measuredWTotal).toBe(1250);
    expect(result.hotPlugD17PeakA).toBeLessThan(5.0);
    expect(result.holdUpMs).toBeGreaterThan(16.7);
  });

  it('triggers D17 surge burn when R_lim is 0 ohm shorted', () => {
    const wires = createDefaultWires();
    const resolved = resolveWiresToCircuit(
      { ...DEFAULT_SIM_STATE, rLimMode: '0r_short' },
      wires
    );
    const { result, damagePatch } = evaluateCircuit(resolved.effectiveState, 1, false);

    expect(result.hotPlugD17PeakA).toBeGreaterThan(5.0);
    expect(damagePatch.burnedD17).toBe(true);
    expect(result.overallHealth).toBe('destroyed');
  });

  it('detects SPST plug-flip 230V hazard when switch is open', () => {
    const wires = createDefaultWires();
    const resolved = resolveWiresToCircuit(
      {
        ...DEFAULT_SIM_STATE,
        switchType: 'spst',
        switchClosed: false,
        plugFlipped: true,
      },
      wires
    );
    const { result } = evaluateCircuit(resolved.effectiveState, 1, false);

    expect(result.hvBayLiveToEarth).toBe(true);
    expect(result.diagnostics.some((d) => d.id === 'hv_spst_trap')).toBe(true);
  });

  it('detects open positive DC feeder when w-bb1-out-pos is removed', () => {
    const wires = createDefaultWires().filter((w) => w.id !== 'w-bb1-out-pos');
    const resolved = resolveWiresToCircuit(DEFAULT_SIM_STATE, wires);

    expect(resolved.openBb1Pos).toBe(true);
    expect(resolved.effectiveState.bb1OutputConnected).toBe(false);
  });
});

describe('Legacy PULSE v4 UI & Mode Switcher', () => {
  it('renders LegacyPulseApp directly without runtime errors', () => {
    render(<LegacyPulseApp />);
    expect(screen.getByText('PULSE v4 Interactive Bench')).toBeInTheDocument();
  });

  it('switches cleanly between Circuit Studio and Legacy PULSE v4', () => {
    render(<App initialMode="studio" />);

    expect(
      screen.getByText('Circuit Studio — Universal Electronics Platform')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Legacy PULSE v4$/i }));
    expect(screen.getByText('PULSE v4 Interactive Bench')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Circuit Studio$/i }));
    expect(
      screen.getByText('Circuit Studio — Universal Electronics Platform')
    ).toBeInTheDocument();
  });
});
