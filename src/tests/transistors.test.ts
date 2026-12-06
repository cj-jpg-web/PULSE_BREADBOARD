import { describe, expect, it } from 'vitest';
import { createDefaultRegistry } from '../platform/registry';
import { compileProjectToCircuitGraph } from '../platform/editor/graphCompiler';
import type { CircuitProjectV1 } from '../platform/schema/types';

describe('M2.2 BJT & MOSFET Registry & Graph Compiler', () => {
  it('registers npn_bjt, pnp_bjt, nmos, and pmos with honest nonlinear fidelity and validates parameters', () => {
    const reg = createDefaultRegistry();

    for (const id of ['core.npn_bjt', 'core.pnp_bjt', 'core.nmos', 'core.pmos']) {
      const def = reg.require(id);
      expect(def.electrical.fidelityClass).toBe('nonlinear_electrical');
      expect(def.identity.verificationStatus).toBe('generic_ideal');
      expect(def.electrical.limitations.length).toBeGreaterThan(0);
    }

    expect(reg.validateParameters('core.npn_bjt', { betaF: 0 }).ok).toBe(false);
    expect(reg.validateParameters('core.pnp_bjt', { betaR: -1 }).ok).toBe(false);
    expect(reg.validateParameters('core.nmos', { vthV: 0 }).ok).toBe(false);
    expect(reg.validateParameters('core.pmos', { kpAPerV2: -0.2 }).ok).toBe(false);
  });

  it('compiles BJT and 3-terminal body-tied MOSFET into authoritative Rust graph components', () => {
    const reg = createDefaultRegistry();
    const project: CircuitProjectV1 = {
      schemaVersion: 1,
      id: 'm2-2-compile',
      name: 'M2.2 Compile',
      components: [
        { instanceId: 'gnd1', definitionId: 'core.ground', x: 0, y: 0, rotationDeg: 0, parameters: {} },
        {
          instanceId: 'q1',
          definitionId: 'core.npn_bjt',
          x: 72,
          y: 0,
          rotationDeg: 0,
          parameters: reg.createDefaultParameters('core.npn_bjt'),
        },
        {
          instanceId: 'm1',
          definitionId: 'core.pmos',
          x: 180,
          y: 0,
          rotationDeg: 0,
          parameters: reg.createDefaultParameters('core.pmos'),
        },
      ],
      connections: [],
      simulationSettings: { mode: 'dc', timestepUs: 1000, integrationMethod: 'trapezoidal' },
    };

    const res = compileProjectToCircuitGraph(project, reg);
    expect(res.ok).toBe(true);
    const q = res.graph!.components.find((c) => c.id === 'q1');
    const m = res.graph!.components.find((c) => c.id === 'm1');
    expect(q?.kind.type).toBe('bjt');
    expect(m?.kind.type).toBe('mosfet');
    if (q?.kind.type === 'bjt') {
      expect(q.kind.params.polarity).toBe('npn');
      expect(q.kind.params.betaF).toBe(100);
    }
    if (m?.kind.type === 'mosfet') {
      expect(m.kind.params.polarity).toBe('pmos');
      expect(m.kind.params.bodyTiedToSource).toBe(true);
    }
  });
});
