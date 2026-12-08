import { describe, expect, it } from 'vitest';
import { createPulseV4DefaultProject } from '../platform/pulse/defaultPulseProject';
import {
  INITIAL_PULSE_UI_STATE,
  evaluatePulsePeripherals,
} from '../platform/pulse/peripheralRuntime';
import type { TransientSampleData } from '../platform/sim/protocol';

function makeHealthyTerminalVoltages(): Record<string, number> {
  return {
    'ipem:DC+': 12.2,
    'ipem:DCGND': 0,
    'ipem:JP4_3V3': 3.3,
    'ipem:JP4_GND': 0,
    'ipem:JP4_SDA': 3.29,
    'ipem:JP4_SCL': 3.29,
    'oled1:vcc': 3.3,
    'oled1:gnd': 0,
    'pcf1:vdd': 3.3,
    'pcf1:vss': 0,
    'sw_up:a': 3.3,
    'sw_sel:a': 3.3,
    'sw_down:a': 3.3,
  };
}

function make60HzSamples(opts?: {
  ct1Scale?: number;
  ct2WattsScale?: number;
  ct3Scale?: number;
  acWrongDc?: boolean;
}): TransientSampleData[] {
  const ct1Scale = opts?.ct1Scale ?? 1;
  const ct2Scale = opts?.ct2WattsScale ?? 1;
  const ct3Scale = opts?.ct3Scale ?? 1;
  const steps = 32;
  const dt = 1 / 60 / steps;
  const out: TransientSampleData[] = [];

  for (let i = 0; i < steps; i += 1) {
    const t = i * dt;
    const th = 2 * Math.PI * 60 * t;
    const vAc = opts?.acWrongDc ? 12.0 : 12.0 * Math.SQRT2 * Math.sin(th);
    // Kettle = 1250W in phase (~5.43 Arms -> 5.43/2000 * 4.8 = 13.03 mVrms)
    const vCt3 = 0.01304 * Math.SQRT2 * Math.sin(th) * ct3Scale;
    // Fan = 65W @ PF 0.72 (~0.392 Arms lagging 43.9 deg -> 0.941 mVrms)
    const vCt2 = 0.000941 * Math.SQRT2 * Math.sin(th - 0.767) * ct2Scale;
    const vCt1 = (vCt2 + vCt3) * ct1Scale;

    out.push({
      timeS: t,
      nodeVoltages: {},
      terminalVoltages: {
        ...makeHealthyTerminalVoltages(),
        'ipem:AC1': vAc,
        'ipem:AC2': 0,
        'ipem:CT1P': vCt1,
        'ipem:CT1N': 0,
        'ipem:CT2P': vCt2,
        'ipem:CT2N': 0,
        'ipem:CT3P': vCt3,
        'ipem:CT3N': 0,
      },
      branchCurrents: {},
      wireCurrents: {},
      capacitorVoltages: {},
      componentStates: {},
      newtonIterations: 1,
      maxResidual: 0,
    });
  }
  return out;
}

describe('PULSE v4 Behavioral Peripheral & ATM90E36A Runtime', () => {
  it('detects healthy I2C bus ACKs, cycles 4 OLED pages on DOWN button, and integrates AC/CT power', () => {
    const proj = createPulseV4DefaultProject();
    const samples = make60HzSamples();
    const t0 = evaluatePulsePeripherals(
      proj,
      samples[samples.length - 1].terminalVoltages,
      {},
      samples,
      INITIAL_PULSE_UI_STATE
    );

    expect(t0.telemetry.ipemPowered3v3).toBe(true);
    expect(t0.telemetry.i2cBusHealthy).toBe(true);
    expect(t0.telemetry.addressConflict0x3c).toBe(false);
    expect(t0.telemetry.oled.powered).toBe(true);
    expect(t0.telemetry.oled.page).toBe(0);
    expect(t0.telemetry.i2cDevices.every((d) => d.ack)).toBe(true);

    // Real sample-integrated RMS & CT Watts
    expect(t0.telemetry.atm90.vrms).toBeGreaterThan(225);
    expect(t0.telemetry.atm90.vrms).toBeLessThan(235);
    expect(t0.telemetry.atm90.ct3.watts).toBeGreaterThan(1200);
    expect(t0.telemetry.atm90.ct2.watts).toBeGreaterThan(55);
    expect(t0.telemetry.atm90.ct2.powerFactor).toBeGreaterThan(0.65);
    expect(t0.telemetry.atm90.ct2.powerFactor).toBeLessThan(0.78);
    expect(t0.telemetry.atm90.ct1.watts).toBeGreaterThan(1270);

    // Press DOWN button on BB3 -> cycles page 0 -> 1
    const projDown = {
      ...proj,
      components: proj.components.map((c) =>
        c.instanceId === 'sw_down' ? { ...c, parameters: { ...c.parameters, pressed: true } } : c
      ),
    };
    const t1 = evaluatePulsePeripherals(
      projDown,
      { ...samples[samples.length - 1].terminalVoltages, 'sw_down:a': 0 },
      {},
      samples,
      t0.nextUiState
    );
    expect(t1.telemetry.oled.page).toBe(1);
  });

  it('detects 0x3C PCF8574AT address clash, OLED VCC/GND burn, missing BB3 pull-up, and CT faults', () => {
    const base = createPulseV4DefaultProject();
    const samples = make60HzSamples();

    // 1. 0x3C clash
    const clashProj = {
      ...base,
      components: base.components.map((c) =>
        c.instanceId === 'pcf1'
          ? { ...c, parameters: { ...c.parameters, variant: 'pcf8574at_0x3c' } }
          : c
      ),
    };
    const resClash = evaluatePulsePeripherals(
      clashProj,
      makeHealthyTerminalVoltages(),
      {},
      samples,
      INITIAL_PULSE_UI_STATE
    );
    expect(resClash.telemetry.addressConflict0x3c).toBe(true);
    expect(resClash.telemetry.i2cBusHealthy).toBe(false);
    expect(resClash.telemetry.oled.lines[0]).toContain('0x3C');

    // 2. OLED VCC/GND pin swap burn
    const swapProj = {
      ...base,
      components: base.components.map((c) =>
        c.instanceId === 'oled1'
          ? { ...c, parameters: { ...c.parameters, pinSwapped: true } }
          : c
      ),
    };
    const resBurn = evaluatePulsePeripherals(
      swapProj,
      makeHealthyTerminalVoltages(),
      {},
      samples,
      INITIAL_PULSE_UI_STATE
    );
    expect(resBurn.telemetry.oled.burned).toBe(true);
    expect(resBurn.telemetry.oled.powered).toBe(false);

    // 3. Missing R1 pull-up on BB3
    const noR1 = {
      ...base,
      components: base.components.filter((c) => c.instanceId !== 'r1'),
    };
    const resNoR1 = evaluatePulsePeripherals(
      noR1,
      makeHealthyTerminalVoltages(),
      {},
      samples,
      INITIAL_PULSE_UI_STATE
    );
    expect(resNoR1.telemetry.buttons.missingPullups).toContain('UP (R1)');

    // 4. Reversed CT1 + Unplugged live secondary + missing CR2032 + SPST flipped plug hazard
    const faultProj = {
      ...base,
      components: base.components.map((c) => {
        if (c.instanceId === 'ct1') {
          return { ...c, parameters: { ...c.parameters, clampWiring: 'reversed' } };
        }
        if (c.instanceId === 'ipem') {
          return { ...c, parameters: { ...c.parameters, cr2032Installed: false } };
        }
        if (c.instanceId === 'main_sw') {
          return { ...c, parameters: { ...c.parameters, switchType: 'spst', closed: false } };
        }
        if (c.instanceId === 'wall_outlet') {
          return { ...c, parameters: { ...c.parameters, plugFlipped: true } };
        }
        return c;
      }),
    };
    const revSamples = make60HzSamples({ ct1Scale: -1 });
    const resFault = evaluatePulsePeripherals(
      faultProj,
      makeHealthyTerminalVoltages(),
      {
        'ct2::__ct': {
          kind: 'current_transformer',
          i_pri_a: 0.4,
          i_sec_a: 0,
          v_sec_v: 140,
          turns_ratio: 2000,
          cancelled: false,
          open_secondary_hazard: true,
        },
      },
      revSamples,
      INITIAL_PULSE_UI_STATE
    );
    expect(resFault.telemetry.atm90.ct1.watts).toBeLessThan(-1200);
    expect(resFault.telemetry.atm90.ct2.openSecondaryHazard).toBe(true);
    expect(resFault.telemetry.cr2032Inserted).toBe(false);
    expect(resFault.telemetry.safetyAlerts.some((s) => s.includes('SPST'))).toBe(true);
    expect(resFault.telemetry.safetyAlerts.some((s) => /unplugged/i.test(s))).toBe(true);
    expect(resFault.telemetry.safetyAlerts.some((s) => s.includes('CR2032'))).toBe(true);
  });
});
