import { describe, expect, it } from 'vitest';
import {
  CORE_M1_COMPONENTS,
  ComponentRegistry,
  PULSE_V4_COMPONENTS,
  SEMICONDUCTORS_M2_COMPONENTS,
  createDefaultRegistry,
} from '../platform/registry';

describe('Universal Component Registry', () => {
  it('registers all M1, M2.2, and PULSE v4 components cleanly with valid fidelity metadata', () => {
    const reg = createDefaultRegistry();
    expect(CORE_M1_COMPONENTS).toHaveLength(13);
    expect(SEMICONDUCTORS_M2_COMPONENTS).toHaveLength(6);
    expect(PULSE_V4_COMPONENTS).toHaveLength(23);
    expect(reg.list()).toHaveLength(
      CORE_M1_COMPONENTS.length +
        SEMICONDUCTORS_M2_COMPONENTS.length +
        PULSE_V4_COMPONENTS.length
    );

    for (const def of reg.list()) {
      expect(def.identity.productName.length).toBeGreaterThan(0);
      expect(def.electrical.limitations.length).toBeGreaterThan(0);
      expect(def.electrical.fidelityClass).toBeTruthy();
    }
  });

  it('rejects duplicate component ids', () => {
    const reg = createDefaultRegistry();
    expect(() => reg.register(CORE_M1_COMPONENTS[0])).toThrow(/Duplicate component/);
  });

  it('detects missing pins on electrical components', () => {
    const reg = new ComponentRegistry();
    expect(() =>
      reg.register({
        id: 'bad.resistor',
        packId: 'test',
        category: 'Passive Components',
        identity: {
          productName: 'Broken Resistor',
          datasheetRefs: [],
          schematicRefs: [],
          verificationStatus: 'generic_ideal',
        },
        footprint: { width: 4, height: 2, pins: [] },
        visual: { rendererId: 'resistor' },
        parameters: [],
        electrical: {
          fidelityClass: 'ideal',
          supportedAnalyses: { dc: true, transient: true, ac: false, spice: false },
          primitiveKind: 'resistor',
          limitations: ['test'],
        },
      })
    ).toThrow(/at least one physical pin/);
  });

  it('validates parameter bounds before simulation', () => {
    const reg = createDefaultRegistry();
    expect(reg.validateParameters('core.resistor', { resistanceOhms: 220 }).ok).toBe(true);
    expect(reg.validateParameters('core.resistor', { resistanceOhms: -5 }).ok).toBe(false);
    expect(reg.validateParameters('core.potentiometer', { wiperPosition: 1.5 }).ok).toBe(false);
    expect(reg.validateParameters('core.capacitor', { capacitanceF: 0 }).ok).toBe(false);
  });
});
