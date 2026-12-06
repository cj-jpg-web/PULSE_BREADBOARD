import { describe, expect, it } from 'vitest';
import {
  computeCapacitorDisplay,
  computeCurrentAnimation,
  formatResistanceCompact,
  voltageToColor,
} from '../platform/editor/vizMath';
import { WaveformRingBuffer } from '../platform/sim/waveformBuffer';

describe('Physics-driven visualization math (vizMath)', () => {
  it('never animates ideal wires and accurately reflects zero, positive, and negative currents', () => {
    const ideal = computeCurrentAnimation(
      { id: 'w1', wireKind: 'ideal' },
      { w1: 0.05 }
    );
    expect(ideal.identifiable).toBe(false);
    expect(ideal.active).toBe(false);
    expect(ideal.direction).toBe(0);

    const zeroProbe = computeCurrentAnimation(
      { id: 'w_probe', wireKind: 'current_probe' },
      { w_probe: 0 }
    );
    expect(zeroProbe.identifiable).toBe(true);
    expect(zeroProbe.active).toBe(false);
    expect(zeroProbe.direction).toBe(0);

    const posProbe = computeCurrentAnimation(
      { id: 'w_probe', wireKind: 'current_probe' },
      { w_probe: 0.0141 }
    );
    expect(posProbe.identifiable).toBe(true);
    expect(posProbe.active).toBe(true);
    expect(posProbe.direction).toBe(1);

    const revRes = computeCurrentAnimation(
      { id: 'w_res', wireKind: 'resistive' },
      { w_res: -0.003 }
    );
    expect(revRes.identifiable).toBe(true);
    expect(revRes.active).toBe(true);
    expect(revRes.direction).toBe(-1);
    expect(posProbe.speedPxPerSec).toBeGreaterThan(revRes.speedPxPerSec);
  });

  it('computes accurate Q = C*V, initial voltage, reversed polarity, and charging/discharging states', () => {
    const chg = computeCapacitorDisplay(100e-6, 0, 3.1606, 0.00184);
    expect(chg.chargeCoulombs).toBeCloseTo(3.1606e-4, 8);
    expect(chg.reversedPolarity).toBe(false);
    expect(chg.activity).toBe('charging');
    expect(chg.activityLabel).toBe('CHG ↑');

    const dis = computeCapacitorDisplay(100e-6, 5.0, 1.8394, -0.001839);
    expect(dis.chargeCoulombs).toBeCloseTo(1.8394e-4, 8);
    expect(dis.activity).toBe('discharging');
    expect(dis.activityLabel).toBe('DIS ↓');

    const rev = computeCapacitorDisplay(10e-6, 0, -2.5, 0);
    expect(rev.reversedPolarity).toBe(true);
    expect(rev.activity).toBe('holding');

    const unstarted = computeCapacitorDisplay(100e-6, 4.2, null, null);
    expect(unstarted.voltageV).toBeCloseTo(4.2, 6);
  });

  it('distinguishes UNDEF vs 0V vs 3.3V vs 5V colors and formats resistances', () => {
    expect(voltageToColor(undefined)).toBe('#64748b');
    expect(voltageToColor(0)).toBe('#38bdf8');
    expect(voltageToColor(5.0)).not.toBe(voltageToColor(0));
    expect(formatResistanceCompact(220)).toBe('220.00 Ω');
    expect(formatResistanceCompact(4700)).toBe('4.700 kΩ');
    expect(formatResistanceCompact(Infinity)).toBe('OL');
  });
});

describe('Oscilloscope WaveformRingBuffer', () => {
  it('bounds sample count to capacity and preserves min/max extremes when decimated', () => {
    const buf = new WaveformRingBuffer(50);
    for (let i = 0; i < 200; i += 1) {
      const t = i * 0.001;
      const spike = i === 180 ? 9.75 : 2.5 + Math.sin(i * 0.15);
      buf.push({ timeS: t, ch1V: spike, ch2V: 5.0 });
    }
    expect(buf.length).toBe(50);
    expect(buf.totalSamplesSeen).toBe(200);
    expect(buf.retainedFraction).toBeCloseTo(0.25, 5);

    const decimated = buf.getWindowDecimated('ch1', 0.15, 0.2, 5);
    expect(decimated.length).toBeGreaterThan(0);
    const maxSeen = Math.max(...decimated.map((b) => b.maxV));
    expect(maxSeen).toBeCloseTo(9.75, 4);

    const nearest = buf.findNearest(0.1802);
    expect(nearest?.timeS).toBeCloseTo(0.18, 4);
    expect(nearest?.ch1V).toBeCloseTo(9.75, 4);
  });
});
